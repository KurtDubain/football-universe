// WAV 读写：读 PCM 8/16/24/32 位与 32 位浮点，写 16/24 位。
// 供采样器与渲染器共用，不依赖任何第三方包。

import { readFileSync, writeFileSync } from 'node:fs';

function parseSmpl(buf, body) {
  const midiUnityNote = buf.readUInt32LE(body + 12);
  const numLoops = buf.readUInt32LE(body + 28);
  const loops = [];
  for (let i = 0; i < numLoops; i++) {
    const p = body + 36 + i * 24;
    if (p + 24 > buf.length) break;
    loops.push({
      type: buf.readUInt32LE(p + 4),
      start: buf.readUInt32LE(p + 8),
      end: buf.readUInt32LE(p + 12),
      playCount: buf.readUInt32LE(p + 20),
    });
  }
  return { midiUnityNote, loops };
}

function readSample(buf, p, bits, formatTag) {
  if (formatTag === 3) {
    return bits === 64 ? buf.readDoubleLE(p) : buf.readFloatLE(p);
  }
  switch (bits) {
    case 8:
      return (buf.readUInt8(p) - 128) / 128;
    case 16:
      return buf.readInt16LE(p) / 32768;
    case 24: {
      const raw = buf.readUIntLE(p, 3);
      return (raw & 0x800000 ? raw - 0x1000000 : raw) / 8388608;
    }
    case 32:
      return buf.readInt32LE(p) / 2147483648;
    default:
      throw new Error(`不支持的位深: ${bits}`);
  }
}

/** 读一个 WAV，返回每声道 Float32Array。 */
export function readWav(path) {
  const buf = readFileSync(path);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`不是 WAV 文件: ${path}`);
  }
  let off = 12;
  let fmt = null;
  let data = null;
  let smpl = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      let formatTag = buf.readUInt16LE(body);
      const channels = buf.readUInt16LE(body + 2);
      const sampleRate = buf.readUInt32LE(body + 4);
      const blockAlign = buf.readUInt16LE(body + 12);
      const bitsPerSample = buf.readUInt16LE(body + 14);
      if (formatTag === 0xfffe && size >= 40) formatTag = buf.readUInt16LE(body + 24);
      fmt = { formatTag, channels, sampleRate, blockAlign, bitsPerSample };
    } else if (id === 'data') {
      data = { offset: body, size: Math.min(size, buf.length - body) };
    } else if (id === 'smpl') {
      smpl = parseSmpl(buf, body);
    }
    off = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`WAV 缺少 fmt 或 data 块: ${path}`);

  const bytesPerSample = fmt.bitsPerSample / 8;
  const frameCount = Math.floor(data.size / (bytesPerSample * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frameCount));
  let p = data.offset;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      channels[c][i] = readSample(buf, p, fmt.bitsPerSample, fmt.formatTag);
      p += bytesPerSample;
    }
  }
  // 注意：fmt.channels 是声道数，与采样数组同名会冲突，这里显式改名。
  return {
    formatTag: fmt.formatTag,
    sampleRate: fmt.sampleRate,
    bitsPerSample: fmt.bitsPerSample,
    blockAlign: fmt.blockAlign,
    channelCount: fmt.channels,
    frameCount,
    channels,
    smpl,
    path,
  };
}

/** 写一个 WAV（16 或 24 位 PCM），channels 为每声道 Float32Array。 */
export function writeWav(path, channels, sampleRate, bits = 24) {
  const channelCount = channels.length;
  const frameCount = channels[0].length;
  const bytesPerSample = bits / 8;
  const dataSize = frameCount * channelCount * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channelCount, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channelCount * bytesPerSample, 28);
  buf.writeUInt16LE(channelCount * bytesPerSample, 32);
  buf.writeUInt16LE(bits, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  let p = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < channelCount; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      if (bits === 16) {
        buf.writeInt16LE(Math.round(v * 32767), p);
      } else {
        const raw = Math.round(v * 8388607);
        buf.writeUIntLE(raw < 0 ? raw + 0x1000000 : raw, p, 3);
      }
      p += bytesPerSample;
    }
  }
  writeFileSync(path, buf);
}

/** 多声道混成单声道（等权平均）。 */
export function toMono(wav) {
  if (wav.channels.length === 1) return wav.channels[0];
  const out = new Float32Array(wav.frameCount);
  const n = wav.channels.length;
  for (let c = 0; c < n; c++) {
    const ch = wav.channels[c];
    for (let i = 0; i < wav.frameCount; i++) out[i] += ch[i] / n;
  }
  return out;
}

export function peakOf(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] < 0 ? -samples[i] : samples[i];
    if (v > peak) peak = v;
  }
  return peak;
}

export function rmsOf(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export const dbfs = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
