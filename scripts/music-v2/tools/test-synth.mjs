// 合成器自检：每个预设渲染一个音，量音准（应为 0 音分）、电平、是否出现 NaN。
// 用法: node output/music-v2/tools/test-synth.mjs

import { synthNote, PRESETS } from '../lib/synth.mjs';
import { basicStats, detectPitch, toMono } from '../lib/analyze.mjs';
import { gainToDb } from '../lib/dsp.mjs';

const SR = 44100;
const expectedHz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const nameOf = (note) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[note % 12]}${Math.floor(note / 12) - 1}`;
};

console.log('预设     音高  期望Hz   实测Hz   音分   峰值    RMS    NaN  时长');
for (const preset of Object.keys(PRESETS)) {
  for (const note of [40, 57, 76]) {
    const { left, right, length } = synthNote(preset, { note, vel: 100, dur: 1.0, sampleRate: SR });
    let nan = 0;
    for (let i = 0; i < length; i++) {
      if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) nan++;
    }
    const mono = toMono(left, right);
    const p = detectPitch(mono, SR, 0.3, 0.4);
    const stats = basicStats(left, right, SR);
    const cents = p ? 1200 * Math.log2(p.hz / expectedHz(note)) : NaN;
    console.log(
      `${preset.padEnd(7)} ${String(note).padStart(4)} ${nameOf(note).padEnd(4)} ${expectedHz(note).toFixed(2).padStart(8)} ${(p?.hz ?? 0).toFixed(2).padStart(8)} ${cents.toFixed(2).padStart(6)} ${stats.peakDb.toFixed(1).padStart(6)} ${stats.rmsDb.toFixed(1).padStart(6)} ${String(nan).padStart(5)} ${(length / SR).toFixed(2).padStart(5)}s`,
    );
  }
}

// 音符结束后的释放：dur=0.2，release 之后应归零
{
  const { left, length } = synthNote('bass', { note: 40, vel: 100, dur: 0.2, sampleRate: SR });
  let last = 0;
  for (let i = length - 1; i >= 0; i--) {
    if (Math.abs(left[i]) > 1e-5) {
      last = i;
      break;
    }
  }
  console.log(`释放: bass dur=0.2s，最后有声样本 ${last}（${(last / SR).toFixed(3)}s），总长 ${(length / SR).toFixed(3)}s`);
}

// 贝斯低频占比：E1 应该以低频为主
{
  const { left, right } = synthNote('bass', { note: 28, vel: 100, dur: 1.0, sampleRate: SR });
  const mono = toMono(left, right);
  let low = 0;
  let total = 0;
  for (let i = 1; i < mono.length - 1; i++) {
    const hp = mono[i] - mono[i - 1];
    low += mono[i] * mono[i];
    total += hp * hp;
  }
  console.log(`贝斯 E1: 原始能量 ${gainToDb(Math.sqrt(low / mono.length)).toFixed(1)} dBFS，一阶差分能量 ${gainToDb(Math.sqrt(total / mono.length)).toFixed(1)} dBFS`);
}
