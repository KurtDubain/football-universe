// 分轨混音总线：每条 stem 可以放采样器音符或合成器音符，
// 渲染时统一做 EQ、增益、声像、混响发送，最后主输出走高通 + 限幅。

import { Sampler } from './sampler.mjs';
import { synthNote } from './synth.mjs';
import { Biquad, Freeverb, dbToGain, balanceGains, limiter } from './dsp.mjs';
import { writeWav } from './wav.mjs';

function applyEq(stem) {
  const apply = (makeFilter) => {
    const fl = makeFilter();
    const fr = makeFilter();
    for (let i = 0; i < stem.n; i++) {
      stem.left[i] = fl.process(stem.left[i]);
      stem.right[i] = fr.process(stem.right[i]);
    }
  };
  if (stem.highpass) apply(() => new Biquad(stem.sr).highpass(stem.highpass, 0.7071));
  if (stem.lowpass) apply(() => new Biquad(stem.sr).lowpass(stem.lowpass, 0.7071));
  if (stem.lowShelf) {
    apply(() => new Biquad(stem.sr).lowShelf(stem.lowShelf.freq, stem.lowShelf.gainDb));
  }
  if (stem.highShelf) {
    apply(() => new Biquad(stem.sr).highShelf(stem.highShelf.freq, stem.highShelf.gainDb));
  }
  if (stem.peaking) {
    apply(() => new Biquad(stem.sr).peaking(stem.peaking.freq, stem.peaking.q ?? 1, stem.peaking.gainDb));
  }
}

export class Stem {
  constructor(mix, name, opts = {}) {
    this.mix = mix;
    this.name = name;
    this.sr = mix.sr;
    this.n = mix.n;
    this.left = new Float32Array(this.n);
    this.right = new Float32Array(this.n);
    this.sampler = new Sampler(this.sr);
    this.gainDb = opts.gainDb ?? 0;
    this.pan = opts.pan ?? 0;
    this.reverbSend = opts.reverbSend ?? 0;
    this.limitDb = opts.limitDb ?? null;
    this.highpass = opts.highpass ?? null;
    this.lowpass = opts.lowpass ?? null;
    this.lowShelf = opts.lowShelf ?? null;
    this.highShelf = opts.highShelf ?? null;
    this.peaking = opts.peaking ?? null;
  }

  /** 排一个采样器音符；instName 必须是 mix.addInstrument 注册过的。 */
  samplerNote(instName, opts) {
    if (!this.sampler.instruments.has(instName)) {
      const inst = this.mix.instruments.get(instName);
      if (!inst) throw new Error(`未注册乐器: ${instName}`);
      this.sampler.addInstrument(instName, inst);
    }
    return this.sampler.note(instName, opts);
  }

  /** 立刻渲染一个合成器音符并混入本轨。 */
  synth(preset, opts) {
    const { left, right, length } = synthNote(preset, { ...opts, sampleRate: this.sr });
    const start = Math.max(0, Math.round(opts.start * this.sr));
    const [gl, gr] = balanceGains(opts.pan ?? 0);
    const g = opts.gain ?? 1;
    const end = Math.min(this.n, start + length);
    for (let i = start; i < end; i++) {
      const k = i - start;
      this.left[i] += left[k] * g * gl;
      this.right[i] += right[k] * g * gr;
    }
    return length;
  }
}

export class Mix {
  constructor({ durationSec, sampleRate = 44100, reverb = {} } = {}) {
    this.sr = sampleRate;
    this.n = Math.ceil(durationSec * sampleRate);
    this.instruments = new Map();
    this.stems = [];
    this.reverb = new Freeverb(sampleRate, { roomSize: 0.55, damp: 0.4, width: 0.9, ...reverb });
  }

  addInstrument(name, instrument) {
    this.instruments.set(name, instrument);
    return this;
  }

  stem(name, opts = {}) {
    const stem = new Stem(this, name, opts);
    this.stems.push(stem);
    return stem;
  }

  /** 渲染全部 stem 与主输出。stems 里是「已做 EQ 与增益、未加混响」的分轨。 */
  render({
    masterHighpass = 28,
    masterGainDb = 0,
    limiterDb = -1,
    limiterRelease = 0.08,
    reverbReturn = 1,
  } = {}) {
    const n = this.n;
    const masterL = new Float32Array(n);
    const masterR = new Float32Array(n);
    const revInL = new Float32Array(n);
    const revInR = new Float32Array(n);
    const stems = {};
    const missing = [];

    for (const stem of this.stems) {
      if (stem.sampler.notes.length) {
        const rendered = stem.sampler.render(n);
        for (let i = 0; i < n; i++) {
          stem.left[i] += rendered.left[i];
          stem.right[i] += rendered.right[i];
        }
      }
      for (const m of stem.sampler.missing) missing.push({ stem: stem.name, ...m });

      applyEq(stem);
      const g = dbToGain(stem.gainDb);
      const [gl, gr] = balanceGains(stem.pan);
      for (let i = 0; i < n; i++) {
        stem.left[i] *= g * gl;
        stem.right[i] *= g * gr;
      }
      // 分轨总线限幅：让鼓这类瞬态声部可以更响，而不把峰值顶进主限幅器
      if (stem.limitDb !== null) {
        limiter(stem.left, stem.right, {
          thresholdDb: stem.limitDb,
          releaseSec: 0.05,
          sampleRate: this.sr,
        });
      }
      for (let i = 0; i < n; i++) {
        masterL[i] += stem.left[i];
        masterR[i] += stem.right[i];
        revInL[i] += stem.left[i] * stem.reverbSend;
        revInR[i] += stem.right[i] * stem.reverbSend;
      }
      stems[stem.name] = { left: stem.left, right: stem.right };
    }

    const wetL = new Float32Array(n);
    const wetR = new Float32Array(n);
    this.reverb.processBuffer(revInL, revInR, wetL, wetR);
    for (let i = 0; i < n; i++) {
      masterL[i] += wetL[i] * reverbReturn;
      masterR[i] += wetR[i] * reverbReturn;
    }

    if (masterHighpass) {
      const fl = new Biquad(this.sr).highpass(masterHighpass, 0.7071);
      const fr = new Biquad(this.sr).highpass(masterHighpass, 0.7071);
      for (let i = 0; i < n; i++) {
        masterL[i] = fl.process(masterL[i]);
        masterR[i] = fr.process(masterR[i]);
      }
    }

    if (masterGainDb !== 0) {
      const mg = dbToGain(masterGainDb);
      for (let i = 0; i < n; i++) {
        masterL[i] *= mg;
        masterR[i] *= mg;
      }
    }

    const lim = limiter(masterL, masterR, {
      thresholdDb: limiterDb,
      releaseSec: limiterRelease,
      sampleRate: this.sr,
    });
    return { left: masterL, right: masterR, stems, missing, limiter: lim };
  }

  write(path, rendered, bits = 24) {
    writeWav(path, [rendered.left, rendered.right], this.sr, bits);
  }
}
