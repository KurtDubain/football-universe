// 代码合成器：PolyBLEP 抗混叠振荡器 + 带包络的双二阶滤波 + ADSR。
// 负责贝斯、铺底、主音、琶音等「合成器」声部，以及 FM 钟琴音色。

import { Biquad, panGains } from './dsp.mjs';

const TAU = Math.PI * 2;

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function oscValue(wave, phase, dt) {
  switch (wave) {
    case 'sine':
      return Math.sin(TAU * phase);
    case 'triangle':
      return 4 * Math.abs(phase - 0.5) - 1;
    case 'saw':
      return 2 * phase - 1 - polyBlep(phase, dt);
    case 'square': {
      let v = phase < 0.5 ? 1 : -1;
      v += polyBlep(phase, dt);
      const p2 = (phase + 0.5) % 1;
      v -= polyBlep(p2, dt);
      return v;
    }
    default:
      return Math.sin(TAU * phase);
  }
}

/** 常用音色预设；歌曲文件里按名字引用。 */
export const PRESETS = {
  // 贝斯：锯齿 + 方波，滤波包络快速下扫，轻微过载
  bass: {
    wave: 'saw',
    mix: [{ wave: 'square', gain: 0.5, octave: 0 }],
    cutoff: 320,
    q: 1.3,
    envCents: 2600,
    envDecay: 0.16,
    attack: 0.004,
    decay: 0.3,
    sustain: 0.62,
    release: 0.09,
    drive: 0.35,
    subOsc: 0.55,
    subOctave: 0,
    keytrack: 0.5,
  },
  // 低音铺底：正弦 + 三角，几乎不开滤波
  sub: {
    wave: 'sine',
    mix: [{ wave: 'triangle', gain: 0.35, octave: 0 }],
    cutoff: 600,
    q: 0.7,
    envCents: 0,
    attack: 0.02,
    decay: 0.4,
    sustain: 0.85,
    release: 0.25,
    subOsc: 0,
  },
  // 铺底 pad：5 个失谐锯齿，慢起音，立体声展宽
  pad: {
    wave: 'saw',
    unison: 5,
    detuneCents: 22,
    spread: 0.7,
    cutoff: 1500,
    q: 0.8,
    envCents: 900,
    envDecay: 1.2,
    envAttack: 0.4,
    attack: 0.55,
    decay: 1.4,
    sustain: 0.72,
    release: 1.3,
    keytrack: 0.3,
  },
  // 主音 lead：双锯齿 + 颤音
  lead: {
    wave: 'saw',
    unison: 2,
    detuneCents: 9,
    spread: 0.15,
    cutoff: 2400,
    q: 1.1,
    envCents: 1800,
    envDecay: 0.3,
    attack: 0.012,
    decay: 0.35,
    sustain: 0.68,
    release: 0.28,
    vibrato: { rate: 5.4, depthCents: 11, delay: 0.28 },
    keytrack: 0.6,
  },
  // 琶音：方波，短促
  arp: {
    wave: 'square',
    cutoff: 1700,
    q: 1.4,
    envCents: 2600,
    envDecay: 0.12,
    attack: 0.003,
    decay: 0.16,
    sustain: 0.18,
    release: 0.1,
    keytrack: 0.7,
  },
  // FM 钟琴：主旋律的另一种音色（谐波调制比，保证音高明确）
  bell: {
    wave: 'fm',
    fmRatio: 1,
    fmIndex: 2.8,
    fmIndexDecay: 0.4,
    cutoff: 7000,
    q: 0.7,
    envCents: 0,
    attack: 0.002,
    decay: 0.9,
    sustain: 0.05,
    release: 0.6,
  },
  // 柔和拨弦合成器
  pluck: {
    wave: 'saw',
    cutoff: 2200,
    q: 1.6,
    envCents: 3200,
    envDecay: 0.09,
    attack: 0.002,
    decay: 0.22,
    sustain: 0.12,
    release: 0.18,
    keytrack: 0.8,
  },
};

/**
 * 渲染一个合成器音符，返回 { left, right }（等长 Float32Array）。
 * opts 未给的字段从 preset 取，再从默认取。
 */
export function synthNote(preset, opts = {}) {
  const p = { ...PRESETS[preset], ...opts };
  const sr = p.sampleRate ?? 44100;
  const {
    note,
    vel = 100,
    dur,
    wave = 'saw',
    unison = 1,
    detuneCents = 0,
    spread = 0,
    mix = [],
    cutoff = 2000,
    q = 0.7,
    envCents = 0,
    envDecay = 0.25,
    envAttack = 0.002,
    attack = 0.005,
    decay = 0.2,
    sustain = 0.7,
    release = 0.2,
    drive = 0,
    subOsc = 0,
    subOctave = -1,
    keytrack = 0,
    vibrato = null,
    amp = 1,
    fmRatio = 3.5,
    fmIndex = 2,
    fmIndexDecay = 0.4,
  } = p;

  const totalSec = dur + release + 0.02;
  const n = Math.ceil(totalSec * sr);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  const baseHz = 440 * Math.pow(2, (note - 69) / 12);
  const velGain = Math.pow(Math.max(1, Math.min(127, vel)) / 127, 1.2) * amp;

  const offSample = Math.max(1, Math.round(dur * sr));
  const attackN = Math.max(1, Math.round(attack * sr));
  const decayN = Math.max(1, Math.round(decay * sr));
  const releaseN = Math.max(1, Math.round(release * sr));
  const envAttackN = Math.max(1, Math.round(envAttack * sr));
  const envDecayN = Math.max(1, Math.round(envDecay * sr));

  const ampBefore = (i) => {
    if (i < attackN) return i / attackN;
    const t = (i - attackN) / decayN;
    return sustain + (1 - sustain) * Math.exp(-5 * t);
  };
  const ampAtOff = ampBefore(offSample);

  const filterEnvBefore = (i) => {
    if (i < envAttackN) return i / envAttackN;
    const t = (i - envAttackN) / envDecayN;
    return Math.exp(-5 * t);
  };
  const filterEnvAtOff = filterEnvBefore(offSample);

  // 振荡器组：主波形 + 附加波形 + 低八度正弦
  const oscs = [];
  for (let i = 0; i < unison; i++) {
    const frac = unison === 1 ? 0 : i / (unison - 1) - 0.5;
    oscs.push({
      wave,
      gain: 1,
      octave: 0,
      phase: (i * 0.37 + 0.11) % 1,
      modPhase: 0,
      detune: detuneCents * frac,
      pan: spread * frac * 2,
      filter: new Biquad(sr),
    });
  }
  for (const m of mix) {
    oscs.push({
      wave: m.wave,
      gain: m.gain ?? 0.5,
      octave: m.octave ?? 0,
      phase: 0.29,
      modPhase: 0,
      detune: m.detune ?? 0,
      pan: m.pan ?? 0,
      filter: new Biquad(sr),
    });
  }
  if (subOsc > 0) {
    oscs.push({
      wave: 'sine',
      gain: subOsc,
      octave: subOctave,
      phase: 0,
      modPhase: 0,
      detune: 0,
      pan: 0,
      filter: new Biquad(sr),
    });
  }

  const norm = 1 / Math.sqrt(oscs.length);
  const trackMul = Math.pow(2, (keytrack * (note - 60)) / 12);
  let vibPhase = 0;

  for (let i = 0; i < n; i++) {
    const a = i < offSample ? ampBefore(i) : ampAtOff * Math.exp((-6.9 * (i - offSample)) / releaseN);
    if (i >= offSample && (i - offSample) / releaseN >= 1) break;

    const fEnv = i < offSample ? filterEnvBefore(i) : filterEnvAtOff * Math.exp((-6.9 * (i - offSample)) / releaseN);
    const cutoffHz = Math.max(20, Math.min(sr * 0.45, cutoff * trackMul * Math.pow(2, (envCents * fEnv) / 1200)));

    let vibMul = 1;
    if (vibrato) {
      const tSec = i / sr;
      const ramp = Math.max(0, Math.min(1, (tSec - vibrato.delay) / 0.35));
      const depth = vibrato.depthCents * ramp * ramp * (3 - 2 * ramp);
      vibPhase += vibrato.rate / sr;
      vibMul = Math.pow(2, (depth * Math.sin(TAU * vibPhase)) / 1200);
    }

    const updateCoef = i % 16 === 0;
    let sumL = 0;
    let sumR = 0;
    for (const o of oscs) {
      const hz = baseHz * Math.pow(2, o.octave) * Math.pow(2, o.detune / 1200) * vibMul;
      const dt = hz / sr;
      let v;
      if (o.wave === 'fm') {
        const idx = fmIndex * Math.exp(-i / (fmIndexDecay * sr));
        o.modPhase += dt * fmRatio;
        if (o.modPhase >= 1) o.modPhase -= Math.floor(o.modPhase);
        v = Math.sin(TAU * o.phase + idx * Math.sin(TAU * o.modPhase));
      } else {
        v = oscValue(o.wave, o.phase, dt);
      }
      o.phase += dt;
      if (o.phase >= 1) o.phase -= Math.floor(o.phase);
      if (updateCoef) o.filter.lowpass(cutoffHz, q);
      const y = o.filter.process(v) * o.gain;
      const [gl, gr] = panGains(o.pan);
      sumL += y * gl;
      sumR += y * gr;
    }

    let l = sumL * norm * a * velGain;
    let r = sumR * norm * a * velGain;
    if (drive > 0) {
      const d = 1 + drive * 3;
      l = Math.tanh(l * d) / Math.tanh(d);
      r = Math.tanh(r * d) / Math.tanh(d);
    }
    left[i] = l;
    right[i] = r;
  }

  return { left, right, length: n };
}
