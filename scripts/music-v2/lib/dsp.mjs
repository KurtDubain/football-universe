// DSP 基础件：电平换算、插值、声像、滤波、延迟、混响、限幅。
// 全部为纯函数或小类，44.1 kHz 离线渲染用。

export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

/** 取「最响的一段」的 RMS，用作响度归一化基准（比整段 RMS 更接近听感）。 */
export function loudnessPeak(samples, sampleRate, windowSec = 0.1) {
  const win = Math.max(1, Math.floor(sampleRate * windowSec));
  if (samples.length <= win) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / Math.max(1, samples.length));
  }
  let acc = 0;
  for (let i = 0; i < win; i++) acc += samples[i] * samples[i];
  let best = acc;
  for (let i = win; i < samples.length; i++) {
    acc += samples[i] * samples[i] - samples[i - win] * samples[i - win];
    if (acc > best) best = acc;
  }
  return Math.sqrt(Math.max(0, best) / win);
}

/** Catmull-Rom 四点插值，用于变调重采样。 */
export function catmullRom(y0, y1, y2, y3, t) {
  const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
  const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c = -0.5 * y0 + 0.5 * y2;
  return ((a * t + b) * t + c) * t + y1;
}

/** 等功率声像，pan ∈ [-1, 1]，返回 [左, 右]。 */
export function panGains(pan) {
  const p = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(p), Math.sin(p)];
}

/** 立体声平衡（用于本身是立体声的素材），pan ∈ [-1, 1]。 */
export function balanceGains(pan) {
  const p = Math.max(-1, Math.min(1, pan));
  return [p > 0 ? 1 - p : 1, p < 0 ? 1 + p : 1];
}

/** RBJ 双二阶滤波器（TDF-II 结构）。 */
export class Biquad {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.z1 = 0;
    this.z2 = 0;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }

  _set(b0, b1, b2, a0, a1, a2) {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  lowpass(freq, q = 0.7071) {
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    return this._set((1 - cosw) / 2, 1 - cosw, (1 - cosw) / 2, 1 + alpha, -2 * cosw, 1 - alpha);
  }

  highpass(freq, q = 0.7071) {
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    return this._set((1 + cosw) / 2, -(1 + cosw), (1 + cosw) / 2, 1 + alpha, -2 * cosw, 1 - alpha);
  }

  bandpass(freq, q = 1) {
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    return this._set(alpha, 0, -alpha, 1 + alpha, -2 * cosw, 1 - alpha);
  }

  peaking(freq, q, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    return this._set(1 + alpha * A, -2 * cosw, 1 - alpha * A, 1 + alpha / A, -2 * cosw, 1 - alpha / A);
  }

  lowShelf(freq, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = (Math.sin(w0) / 2) * Math.SQRT2;
    const sq = 2 * Math.sqrt(A) * alpha;
    return this._set(
      A * (A + 1 - (A - 1) * cosw + sq),
      2 * A * (A - 1 - (A + 1) * cosw),
      A * (A + 1 - (A - 1) * cosw - sq),
      A + 1 + (A - 1) * cosw + sq,
      -2 * (A - 1 + (A + 1) * cosw),
      A + 1 + (A - 1) * cosw - sq,
    );
  }

  highShelf(freq, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, this.sr * 0.49)) / this.sr;
    const cosw = Math.cos(w0);
    const alpha = (Math.sin(w0) / 2) * Math.SQRT2;
    const sq = 2 * Math.sqrt(A) * alpha;
    return this._set(
      A * (A + 1 + (A - 1) * cosw + sq),
      -2 * A * (A - 1 + (A + 1) * cosw),
      A * (A + 1 + (A - 1) * cosw - sq),
      A + 1 - (A - 1) * cosw + sq,
      2 * (A - 1 - (A + 1) * cosw),
      A + 1 - (A - 1) * cosw - sq,
    );
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** 一阶低通/高通。 */
export class OnePole {
  constructor(sampleRate, freq, highpass = false) {
    this.a = 1 - Math.exp((-2 * Math.PI * freq) / sampleRate);
    this.hp = highpass;
    this.z = 0;
  }

  process(x) {
    this.z += this.a * (x - this.z);
    return this.hp ? x - this.z : this.z;
  }
}

/** 环形缓冲延迟线，支持线性插值读出（用于混响前延迟、乒乓延迟）。 */
export class DelayLine {
  constructor(maxSamples) {
    this.buf = new Float32Array(Math.max(1, maxSamples));
    this.w = 0;
  }

  write(x) {
    this.buf[this.w] = x;
    this.w = (this.w + 1) % this.buf.length;
  }

  read(delaySamples) {
    const n = this.buf.length;
    const pos = this.w - delaySamples;
    const wrapped = ((pos % n) + n) % n;
    const i0 = Math.floor(wrapped);
    const frac = wrapped - i0;
    const i1 = (i0 + 1) % n;
    return this.buf[i0] * (1 - frac) + this.buf[i1] * frac;
  }
}

/** Freeverb 结构混响：8 梳状 + 4 全通，双声道展宽。 */
export class Freeverb {
  constructor(sampleRate, { roomSize = 0.6, damp = 0.35, width = 0.8, preDelaySec = 0.012 } = {}) {
    const scale = sampleRate / 44100;
    const combTunings = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
    const allpassTunings = [556, 441, 341, 225];
    this.spread = Math.round(23 * scale);
    this.feedback = roomSize * 0.28 + 0.7;
    this.damp1 = damp * 0.4;
    this.damp2 = 1 - this.damp1;
    this.width = width;
    this.inputGain = 0.015;
    this.preDelay = new DelayLine(Math.ceil(preDelaySec * sampleRate) + 8);
    this.preDelaySamples = preDelaySec * sampleRate;

    const mk = (len) => ({ buf: new Float32Array(Math.max(1, Math.round(len))), idx: 0, store: 0 });
    this.combsL = combTunings.map((t) => mk(t * scale));
    this.combsR = combTunings.map((t) => mk(t * scale + this.spread));
    this.allL = allpassTunings.map((t) => mk(t * scale));
    this.allR = allpassTunings.map((t) => mk(t * scale + this.spread));
  }

  _comb(c, x) {
    const y = c.buf[c.idx];
    c.store = y * this.damp2 + c.store * this.damp1;
    c.buf[c.idx] = x + c.store * this.feedback;
    c.idx = (c.idx + 1) % c.buf.length;
    return y;
  }

  _allpass(a, x) {
    const bufOut = a.buf[a.idx];
    const y = -x + bufOut;
    a.buf[a.idx] = x + bufOut * 0.5;
    a.idx = (a.idx + 1) % a.buf.length;
    return y;
  }

  /** 输入单声道，返回 [左, 右] 湿信号。 */
  process(inL, inR) {
    const mono = (inL + inR) * this.inputGain;
    this.preDelay.write(mono);
    const x = this.preDelay.read(this.preDelaySamples);
    let outL = 0;
    let outR = 0;
    for (let i = 0; i < this.combsL.length; i++) {
      outL += this._comb(this.combsL[i], x);
      outR += this._comb(this.combsR[i], x);
    }
    for (let i = 0; i < this.allL.length; i++) {
      outL = this._allpass(this.allL[i], outL);
      outR = this._allpass(this.allR[i], outR);
    }
    const wet1 = this.width / 2 + 0.5;
    const wet2 = (1 - this.width) / 2;
    return [outL * wet1 + outR * wet2, outR * wet1 + outL * wet2];
  }

  /** 整段处理：把 inL/inR 的混响写进 outL/outR（避免逐采样分配数组）。 */
  processBuffer(inL, inR, outL, outR) {
    const n = inL.length;
    const wet1 = this.width / 2 + 0.5;
    const wet2 = (1 - this.width) / 2;
    for (let i = 0; i < n; i++) {
      const mono = (inL[i] + inR[i]) * this.inputGain;
      this.preDelay.write(mono);
      const x = this.preDelay.read(this.preDelaySamples);
      let l = 0;
      let r = 0;
      for (let k = 0; k < this.combsL.length; k++) {
        l += this._comb(this.combsL[k], x);
        r += this._comb(this.combsR[k], x);
      }
      for (let k = 0; k < this.allL.length; k++) {
        l = this._allpass(this.allL[k], l);
        r = this._allpass(this.allR[k], r);
      }
      outL[i] = l * wet1 + r * wet2;
      outR[i] = r * wet1 + l * wet2;
    }
  }
}

/** tanh 软削波，drive 越大越饱和。 */
export function softClip(x, drive = 1) {
  return Math.tanh(x * drive) / Math.tanh(drive);
}

/** 简单前视峰值限幅器：超过阈值时按比例压回去，带释放。 */
export function limiter(left, right, { thresholdDb = -1, releaseSec = 0.08, sampleRate = 44100 } = {}) {
  const threshold = dbToGain(thresholdDb);
  const release = Math.exp(-1 / (releaseSec * sampleRate));
  const lookahead = Math.max(1, Math.floor(sampleRate * 0.002));
  const n = left.length;
  const gain = new Float32Array(n);
  let env = 1;
  for (let i = 0; i < n; i++) {
    let peak = 0;
    for (let k = 0; k <= lookahead && i + k < n; k++) {
      const a = Math.abs(left[i + k]);
      const b = Math.abs(right[i + k]);
      if (a > peak) peak = a;
      if (b > peak) peak = b;
    }
    const target = peak > threshold ? threshold / peak : 1;
    env = target < env ? target : env * release + (1 - release) * target;
    gain[i] = env;
  }
  let maxReductionDb = 0;
  for (let i = 0; i < n; i++) {
    left[i] *= gain[i];
    right[i] *= gain[i];
    const g = gain[i] < 1 ? -gainToDb(gain[i]) : 0;
    if (g > maxReductionDb) maxReductionDb = g;
  }
  return { maxReductionDb };
}

/** 去直流（20 Hz 高通）。 */
export function removeDc(samples, sampleRate) {
  const f = new OnePole(sampleRate, 20, true);
  for (let i = 0; i < samples.length; i++) samples[i] = f.process(samples[i]);
}

/** 把一段信号按线性增益与声像混入立体声总线。 */
export function mixInto(left, right, mono, startSample, gain = 1, pan = 0) {
  const [gl, gr] = panGains(pan);
  const end = Math.min(left.length, startSample + mono.length);
  for (let i = Math.max(0, startSample); i < end; i++) {
    const v = mono[i - startSample] * gain;
    left[i] += v * gl;
    right[i] += v * gr;
  }
}
