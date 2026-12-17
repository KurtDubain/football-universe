// 客观测量：电平、响度（BS.1770）、频段能量、音高检测、包络。
// 我听不到声音，所有判断都靠这里的数字。

import { gainToDb } from './dsp.mjs';

/** 原地 radix-2 FFT。 */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function toMono(left, right) {
  const out = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) out[i] = (left[i] + right[i]) / 2;
  return out;
}

export function basicStats(left, right, sampleRate) {
  const n = left.length;
  let peak = 0;
  let sumL = 0;
  let sumR = 0;
  let dc = 0;
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    const l = left[i];
    const r = right[i];
    const al = l < 0 ? -l : l;
    const ar = r < 0 ? -r : r;
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    sumL += l * l;
    sumR += r * r;
    dc += (l + r) / 2;
    if (al >= 0.999 || ar >= 0.999) clipped++;
  }
  const rmsL = Math.sqrt(sumL / Math.max(1, n));
  const rmsR = Math.sqrt(sumR / Math.max(1, n));
  const rms = Math.sqrt((sumL + sumR) / (2 * Math.max(1, n)));
  return {
    durationSec: n / sampleRate,
    peakDb: gainToDb(peak),
    rmsDb: gainToDb(rms),
    crestDb: gainToDb(peak) - gainToDb(rms),
    rmsL: gainToDb(rmsL),
    rmsR: gainToDb(rmsR),
    balanceDb: gainToDb(rmsR) - gainToDb(rmsL),
    clippedSamples: clipped,
    dcOffset: dc / Math.max(1, n),
  };
}

const BANDS = [
  ['sub', 20, 60],
  ['bass', 60, 250],
  ['lowMid', 250, 500],
  ['mid', 500, 2000],
  ['presence', 2000, 6000],
  ['air', 6000, 20000],
];

/** 各频段能量（dB，相对总能量），用 Hann 窗分帧累加。 */
export function bandEnergies(mono, sampleRate, size = 8192) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const acc = new Float64Array(size / 2);
  let frames = 0;
  for (let start = 0; start + size <= mono.length; start += size / 2) {
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      re[i] = mono[start + i] * w;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < size / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  if (!frames) return null;
  let total = 0;
  for (let k = 1; k < size / 2; k++) total += acc[k];
  const out = {};
  for (const [name, lo, hi] of BANDS) {
    let sum = 0;
    const kLo = Math.max(1, Math.floor((lo * size) / sampleRate));
    const kHi = Math.min(size / 2 - 1, Math.ceil((hi * size) / sampleRate));
    for (let k = kLo; k <= kHi; k++) sum += acc[k];
    out[name] = gainToDb(Math.sqrt(sum / Math.max(1e-20, total)));
  }
  return out;
}

/** 归一化自相关音高检测，返回 { hz, confidence }。 */
export function detectPitch(samples, sampleRate, startSec = 0.1, windowSec = 0.4, minHz = 30, maxHz = 1500) {
  const start = Math.floor(startSec * sampleRate);
  const n = Math.min(Math.floor(windowSec * sampleRate), samples.length - start);
  if (n < 128) return null;
  const seg = samples.subarray(start, start + n);
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(n - 2, Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag) return null;

  let energy = 0;
  for (let i = 0; i < n; i++) energy += seg[i] * seg[i];
  if (energy <= 0) return null;

  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += seg[i] * seg[i + lag];
    ac[lag] = sum / energy;
  }
  let best = minLag;
  let bestVal = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (ac[lag] > bestVal) {
      bestVal = ac[lag];
      best = lag;
    }
  }
  // 取第一个足够高的局部峰，避免锁到低八度
  let chosen = best;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (ac[lag] >= 0.9 * bestVal && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) {
      chosen = lag;
      break;
    }
  }
  const y0 = ac[chosen - 1];
  const y1 = ac[chosen];
  const y2 = ac[chosen + 1];
  const denom = y0 - 2 * y1 + y2;
  const delta = denom !== 0 ? (y0 - y2) / (2 * denom) : 0;
  return { hz: sampleRate / (chosen + delta), confidence: bestVal };
}

/** 分段 RMS（dB），用于看段落结构与淡入淡出。 */
export function rmsEnvelope(mono, sampleRate, windowSec = 0.5, hopSec = 0.25) {
  const win = Math.max(1, Math.floor(windowSec * sampleRate));
  const hop = Math.max(1, Math.floor(hopSec * sampleRate));
  const out = [];
  for (let start = 0; start + win <= mono.length; start += hop) {
    let sum = 0;
    for (let i = 0; i < win; i++) sum += mono[start + i] * mono[start + i];
    out.push(gainToDb(Math.sqrt(sum / win)));
  }
  return out;
}

/** 最后一个高于阈值的时刻（秒），用来量「实际有声时长」。 */
export function lastAudibleSec(mono, sampleRate, thresholdDb = -60) {
  const threshold = Math.pow(10, thresholdDb / 20);
  for (let i = mono.length - 1; i >= 0; i--) {
    if (Math.abs(mono[i]) > threshold) return (i + 1) / sampleRate;
  }
  return 0;
}

/** BS.1770 K 计权 + 门限积分响度（LUFS）。 */
export function lufs(left, right, sampleRate) {
  const kWeight = (x) => {
    const out = new Float32Array(x.length);
    // 级 1：高频搁架
    const f0 = 1681.974450955533;
    const G = 3.999843853973347;
    const Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sampleRate);
    const Vh = Math.pow(10, G / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    const b0 = (Vh + (Vb * K) / Q + K * K) / a0;
    const b1 = (2 * (K * K - Vh)) / a0;
    const b2 = (Vh - (Vb * K) / Q + K * K) / a0;
    const a1 = (2 * (K * K - 1)) / a0;
    const a2 = (1 - K / Q + K * K) / a0;
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      out[i] = y;
    }
    // 级 2：高通
    const f1 = 38.13547087602444;
    const Q1 = 0.5003270373238773;
    const K1 = Math.tan((Math.PI * f1) / sampleRate);
    const a0h = 1 + K1 / Q1 + K1 * K1;
    const a1h = (2 * (K1 * K1 - 1)) / a0h;
    const a2h = (1 - K1 / Q1 + K1 * K1) / a0h;
    let h1 = 0;
    let h2 = 0;
    for (let i = 0; i < out.length; i++) {
      const v = out[i];
      const y = v + h1; // b = [1, -2, 1]，TDF-II 直接型
      h1 = -2 * v - a1h * y + h2;
      h2 = v - a2h * y;
      out[i] = y;
    }
    return out;
  };

  const kl = kWeight(left);
  const kr = kWeight(right);
  const blockSize = Math.floor(0.4 * sampleRate);
  const hop = Math.floor(0.1 * sampleRate);
  const blocks = [];
  for (let start = 0; start + blockSize <= kl.length; start += hop) {
    let sum = 0;
    for (let i = 0; i < blockSize; i++) {
      sum += kl[start + i] * kl[start + i] + kr[start + i] * kr[start + i];
    }
    blocks.push(sum / blockSize);
  }
  if (!blocks.length) return null;
  const loud = (ms) => -0.691 + 10 * Math.log10(Math.max(1e-20, ms));
  const absGate = blocks.filter((ms) => loud(ms) > -70);
  if (!absGate.length) return null;
  const meanAbs = absGate.reduce((a, b) => a + b, 0) / absGate.length;
  const relThreshold = loud(meanAbs) - 10;
  const gated = absGate.filter((ms) => loud(ms) > relThreshold);
  if (!gated.length) return null;
  const mean = gated.reduce((a, b) => a + b, 0) / gated.length;
  return { lufs: loud(mean), blocksUsed: gated.length, blocksTotal: blocks.length };
}

/** 一次性给出立体声信号的完整客观指标。 */
export function analyzeStereo(left, right, sampleRate, { envelope = true, envelopeWindow = 1.0 } = {}) {
  const mono = toMono(left, right);
  const stats = basicStats(left, right, sampleRate);
  const loud = lufs(left, right, sampleRate);
  return {
    ...stats,
    lufs: loud?.lufs ?? null,
    lufsBlocks: loud ? `${loud.blocksUsed}/${loud.blocksTotal}` : null,
    bands: bandEnergies(mono, sampleRate),
    lastAudibleSec: lastAudibleSec(mono, sampleRate, -60),
    envelope: envelope ? rmsEnvelope(mono, sampleRate, envelopeWindow, envelopeWindow / 2) : null,
  };
}
