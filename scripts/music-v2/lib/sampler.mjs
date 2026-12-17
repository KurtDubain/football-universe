// SFZ 采样器：按 note/velocity 选 region，变调重采样、ADSR 包络、loop、choke 组，
// 分块渲染进立体声总线。本机没有 fluidsynth/ffmpeg，这是自带的最小实现。

import { basename } from 'node:path';
import { readWav, toMono, peakOf } from './wav.mjs';
import { parseSfz } from './sfz.mjs';
import { dbToGain, loudnessPeak, catmullRom, panGains, balanceGains } from './dsp.mjs';
import { mulberry32 } from './score.mjs';

function resolveLoop(region, sample) {
  const mode = region.loopMode;
  if (mode !== 'loop_continuous' && mode !== 'loop_sustain' && mode !== 'loop_backward') return null;
  let start = region.loopStart;
  let end = region.loopEnd;
  if (start === null || end === null) {
    const loops = sample.smpl?.loops ?? [];
    const loop = loops.find((l) => l.type === 0) ?? loops[0];
    if (!loop) return null;
    start = loop.start;
    end = loop.end;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (!(end > start) || end >= sample.frameCount) return null;
  return { start, end };
}

/** 一个 SFZ 乐器：懒加载采样并做响度归一化。 */
export class Instrument {
  constructor(sfzPath, options = {}) {
    const parsed = parseSfz(sfzPath);
    this.sfzPath = sfzPath;
    this.regions = parsed.regions;
    this.options = {
      normalize: 'loudness', // 'loudness' | 'peak' | 'none'
      targetDb: -18,
      velocityCurve: 1.5,
      seed: 20261218,
      tuningBySample: {},
      keyGainDb: {},
      chokeMap: {},
      ...options,
    };
    this.samples = new Map();
    this.seqCounters = new Map();
    this.rand = mulberry32(this.options.seed);
  }

  sample(path) {
    let entry = this.samples.get(path);
    if (entry) return entry;
    const w = readWav(path);
    const mono = w.channelCount === 1 ? w.channels[0] : toMono(w);
    let gain = 1;
    const target = dbToGain(this.options.targetDb);
    if (this.options.normalize === 'loudness') {
      gain = target / Math.max(1e-9, loudnessPeak(mono, w.sampleRate));
    } else if (this.options.normalize === 'peak') {
      gain = target / Math.max(1e-9, peakOf(mono));
    }
    entry = {
      channels: w.channels,
      channelCount: w.channelCount,
      sampleRate: w.sampleRate,
      frameCount: w.frameCount,
      gain,
      smpl: w.smpl,
    };
    this.samples.set(path, entry);
    return entry;
  }

  /** 返回该 note/velocity 命中的 region；有 lorand 时随机选变体，有 seq_length 时轮转。 */
  regionsFor(note, vel) {
    const matches = this.regions.filter(
      (r) => note >= r.lokey && note <= r.hikey && vel >= r.lovel && vel <= r.hivel,
    );
    if (matches.length <= 1) return matches;

    // lorand/hirand：按随机数落点选一个变体（避免把多个变体叠在一起播放）
    const random = matches.filter((m) => m.loRand !== null && m.hiRand !== null);
    if (random.length) {
      const r = this.rand();
      const picked = random.filter((m) => r >= m.loRand && r < m.hiRand);
      return picked.length ? picked : [random[0]];
    }

    const seqLength = matches[0].seqLength;
    if (seqLength > 1) {
      const key = `${matches[0].lokey}:${matches[0].hikey}:${matches[0].lovel}:${matches[0].hivel}`;
      const n = this.seqCounters.get(key) ?? 0;
      this.seqCounters.set(key, n + 1);
      const position = (n % seqLength) + 1;
      const picked = matches.filter((m) => m.seqPosition === position);
      return picked.length ? picked : [matches[0]];
    }
    return matches;
  }
}

class Voice {
  constructor(ev, sampleRate) {
    const { inst, region } = ev;
    this.sample = inst.sample(region.samplePath);
    this.region = region;
    this.sampleRate = sampleRate;
    this.startSample = ev.startSample;
    this.note = ev.note;
    // one_shot 的采样必须播完，note-off 不能截断
    this.offSample = region.loopMode === 'one_shot' ? Infinity : ev.offSample;
    this.pos = 0;
    this.done = false;
    this.outIndex = ev.startSample;

    const semitones = ev.note - region.pitchKeycenter + region.transpose + (region.tune + ev.tuning) / 100;
    this.ratio = Math.pow(2, semitones / 12) * (this.sample.sampleRate / sampleRate);
    this.exact = Math.abs(this.ratio - 1) < 1e-9;

    const velGain = Math.pow(Math.max(0, Math.min(127, ev.vel)) / 127, inst.options.velocityCurve);
    const keyGain = dbToGain(inst.options.keyGainDb?.[ev.note] ?? 0);
    this.gain = ev.gain * this.sample.gain * velGain * dbToGain(region.volume) * keyGain;

    const pan = Math.max(-1, Math.min(1, ev.pan + region.pan / 100));
    this.panGains = this.sample.channelCount === 1 ? panGains(pan) : balanceGains(pan);

    this.delayN = Math.round(region.delay * sampleRate);
    this.attackN = Math.max(1, Math.round(region.attack * sampleRate));
    this.holdN = Math.round(region.hold * sampleRate);
    this.decayN = Math.round(region.decay * sampleRate);
    this.releaseN = Math.max(1, Math.round(region.release * sampleRate));
    this.chokeN = Math.max(8, Math.round(0.004 * sampleRate));
    this.chokeAt = -1;
    this.chokeLevel = 0;
    this.releaseAt = -1;
    this.releaseLevel = 0;
    this.loop = resolveLoop(region, this.sample);
  }

  levelAt(idx) {
    if (idx < this.delayN) return 0;
    let t = idx - this.delayN;
    if (t < this.attackN) return t / this.attackN;
    t -= this.attackN;
    if (t < this.holdN) return 1;
    t -= this.holdN;
    const s = this.region.sustain;
    if (this.decayN <= 0) return s;
    if (t < this.decayN) return s + (1 - s) * Math.exp((-5 * t) / this.decayN);
    return s;
  }

  envelope(idx) {
    if (this.chokeAt >= 0 && idx >= this.chokeAt) {
      const k = (idx - this.chokeAt) / this.chokeN;
      if (k >= 1) {
        this.done = true;
        return 0;
      }
      return this.chokeLevel * (1 - k) * (1 - k);
    }
    if (idx >= this.offSample) {
      if (this.releaseAt < 0) {
        this.releaseAt = idx;
        this.releaseLevel = this.levelAt(this.offSample - this.startSample);
      }
      const k = (idx - this.releaseAt) / this.releaseN;
      if (k >= 1) {
        this.done = true;
        return 0;
      }
      return this.releaseLevel * Math.exp(-6.9 * k);
    }
    return this.levelAt(idx);
  }

  choke(atSample) {
    if (this.chokeAt >= 0) return;
    const at = Math.max(atSample, this.startSample);
    const level = this.envelope(at - this.startSample);
    this.chokeAt = at;
    this.chokeLevel = level;
  }

  render(left, right, from, to) {
    const s = this.sample;
    const chs = s.channels;
    const total = s.frameCount;
    const [gl, gr] = this.panGains;
    const end = Math.min(to, left.length);
    for (let i = Math.max(from, this.outIndex); i < end; i++) {
      const amp = this.envelope(i - this.startSample);
      if (this.done) break;
      const p = this.pos;
      const i0 = Math.floor(p);
      if (i0 >= total - 1) {
        this.done = true;
        break;
      }
      const g = amp * this.gain;
      if (chs.length > 1) {
        // 立体声采样：左右声道各自走平衡增益
        if (this.exact) {
          left[i] += chs[0][i0] * g * gl;
          right[i] += chs[1][i0] * g * gr;
        } else {
          const frac = p - i0;
          const i1 = i0 + 1;
          const i2 = i0 + 2 < total ? i0 + 2 : total - 1;
          const i0m = i0 > 0 ? i0 - 1 : 0;
          left[i] += catmullRom(chs[0][i0m], chs[0][i0], chs[0][i1], chs[0][i2], frac) * g * gl;
          right[i] += catmullRom(chs[1][i0m], chs[1][i0], chs[1][i1], chs[1][i2], frac) * g * gr;
        }
      } else if (this.exact) {
        const v = chs[0][i0] * g;
        left[i] += v * gl;
        right[i] += v * gr;
      } else {
        const frac = p - i0;
        const i1 = i0 + 1;
        const i2 = i0 + 2 < total ? i0 + 2 : total - 1;
        const i0m = i0 > 0 ? i0 - 1 : 0;
        const v = catmullRom(chs[0][i0m], chs[0][i0], chs[0][i1], chs[0][i2], frac) * g;
        left[i] += v * gl;
        right[i] += v * gr;
      }
      this.pos += this.ratio;
      if (this.loop && this.pos >= this.loop.end) {
        this.pos -= this.loop.end - this.loop.start;
      }
    }
    this.outIndex = Math.max(this.outIndex, end);
  }
}

/** 多乐器采样总线：排音符、按时间顺序分块渲染、处理 choke 组。 */
export class Sampler {
  constructor(sampleRate = 44100) {
    this.sampleRate = sampleRate;
    this.instruments = new Map();
    this.notes = [];
    this.missing = [];
  }

  addInstrument(name, instrument) {
    this.instruments.set(name, instrument);
    return this;
  }

  /**
   * 排一个音。start / dur 单位为秒；dur 省略表示一直响到采样自然结束（鼓组用）。
   * 返回实际排入的 voice 数（0 表示该音高/力度没有对应采样）。
   */
  note(instrumentName, { note, vel = 100, start = 0, dur = Infinity, gain = 1, pan = 0, tuning = 0 }) {
    const inst = this.instruments.get(instrumentName);
    if (!inst) throw new Error(`未知乐器: ${instrumentName}`);
    const regions = inst.regionsFor(note, vel);
    if (!regions.length) {
      this.missing.push({ instrumentName, note, vel });
      return 0;
    }
    const startSample = Math.max(0, Math.round(start * this.sampleRate));
    const offSample = Number.isFinite(dur) ? Math.round((start + dur) * this.sampleRate) : Infinity;
    for (const region of regions) {
      // 采样自带的音准偏差按采样文件校正（实测得出，见 tools/build-tuning-table.mjs）
      const sampleTuning = inst.options.tuningBySample?.[basename(region.samplePath)] ?? 0;
      this.notes.push({
        inst,
        region,
        note,
        vel,
        startSample,
        offSample,
        gain,
        pan,
        tuning: tuning + sampleTuning,
        chokeNotes: inst.options.chokeMap?.[note] ?? [],
      });
    }
    return regions.length;
  }

  render(totalSamples) {
    const left = new Float32Array(totalSamples);
    const right = new Float32Array(totalSamples);
    const events = this.notes.slice().sort((a, b) => a.startSample - b.startSample);
    const active = [];
    let next = 0;
    const BLOCK = 256;
    for (let blockStart = 0; blockStart < totalSamples; blockStart += BLOCK) {
      const blockEnd = Math.min(totalSamples, blockStart + BLOCK);
      while (next < events.length && events[next].startSample < blockEnd) {
        const ev = events[next++];
        if (ev.startSample >= totalSamples) break;
        if (ev.region.offBy) {
          for (const v of active) {
            if (v.region.group === ev.region.offBy) v.choke(ev.startSample);
          }
        }
        if (ev.chokeNotes?.length) {
          for (const v of active) {
            if (ev.chokeNotes.includes(v.note)) v.choke(ev.startSample);
          }
        }
        active.push(new Voice(ev, this.sampleRate));
      }
      for (let i = active.length - 1; i >= 0; i--) {
        const v = active[i];
        v.render(left, right, blockStart, blockEnd);
        if (v.done) active.splice(i, 1);
      }
    }
    return { left, right };
  }
}
