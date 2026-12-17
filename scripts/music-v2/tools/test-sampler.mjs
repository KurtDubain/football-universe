// 采样器自检：逐音高渲染，量音准（起音/稳定两个时点）、起音响度、时序与释放。
// 用法: node scripts/music-v2/tools/test-sampler.mjs [sfz 路径] [调音表 json]

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instrument, Sampler } from '../lib/sampler.mjs';
import { basicStats, detectPitch, toMono, lastAudibleSec } from '../lib/analyze.mjs';
import { gainToDb } from '../lib/dsp.mjs';
import { PROJECT_ROOT } from '../lib/instruments.mjs';

const SFZ =
  process.argv[2] ??
  resolve(
    PROJECT_ROOT,
    'output/audio-sources/unpack/guitar/FSS-SteelStringGuitar-SFZ-20200521/FSS-SteelStringGuitar-20200521.sfz',
  );
const TUNING = process.argv[3] ?? fileURLToPath(new URL('../tuning/guitar.json', import.meta.url));
const SR = 44100;
const expectedHz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const nameOf = (note) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[note % 12]}${Math.floor(note / 12) - 1}`;
};

const tuningBySample = existsSync(TUNING) ? JSON.parse(readFileSync(TUNING, 'utf8')) : {};
console.log(`SFZ: ${SFZ}`);
console.log(`调音表: ${existsSync(TUNING) ? `${TUNING}（${Object.keys(tuningBySample).length} 条）` : '未使用'}`);

const inst = new Instrument(SFZ, {
  normalize: 'loudness',
  targetDb: -18,
  velocityCurve: 1.5,
  tuningBySample,
});
console.log(`region 数: ${inst.regions.length}`);

const rows = [];
for (let note = 39; note <= 85; note++) {
  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  const voices = sampler.note('g', { note, vel: 100, start: 0, dur: 2.0 });
  if (!voices) {
    rows.push({ note, missing: true });
    continue;
  }
  const region = inst.regionsFor(note, 100)[0];
  const sample = inst.sample(region.samplePath);
  const durSec = sample.frameCount / sample.sampleRate;
  const settleStart = Math.max(0.15, Math.min(1.0, durSec - 0.4));

  const { left, right } = sampler.render(Math.floor(3.2 * SR));
  const mono = toMono(left, right);
  const onset = detectPitch(mono, SR, 0.15, 0.4);
  const settled = detectPitch(mono, SR, settleStart, 0.25);
  let attackSum = 0;
  const attackN = Math.floor(0.3 * SR);
  for (let i = 0; i < attackN; i++) attackSum += mono[i] * mono[i];
  const stats = basicStats(left, right, SR);
  rows.push({
    note,
    voices,
    expected: expectedHz(note),
    onsetCents: onset ? 1200 * Math.log2(onset.hz / expectedHz(note)) : null,
    settledCents: settled ? 1200 * Math.log2(settled.hz / expectedHz(note)) : null,
    settledConfidence: settled?.confidence ?? 0,
    attackRmsDb: gainToDb(Math.sqrt(attackSum / attackN)),
    peakDb: stats.peakDb,
    tailSec: lastAudibleSec(mono, SR, -60),
  });
}

console.log('音高  名称  期望Hz   起音偏差  稳定偏差  置信  起音RMS  峰值   有声时长');
let maxOnset = 0;
let maxSettled = 0;
let minAttack = Infinity;
let maxAttack = -Infinity;
let missing = 0;
for (const r of rows) {
  if (r.missing) {
    missing++;
    console.log(`${String(r.note).padStart(3)}  ${nameOf(r.note).padEnd(4)} 无对应采样`);
    continue;
  }
  if (r.onsetCents !== null) maxOnset = Math.max(maxOnset, Math.abs(r.onsetCents));
  if (r.settledCents !== null) maxSettled = Math.max(maxSettled, Math.abs(r.settledCents));
  minAttack = Math.min(minAttack, r.attackRmsDb);
  maxAttack = Math.max(maxAttack, r.attackRmsDb);
  console.log(
    `${String(r.note).padStart(3)}  ${nameOf(r.note).padEnd(4)} ${r.expected.toFixed(2).padStart(8)} ${(r.onsetCents ?? 0).toFixed(1).padStart(9)}c ${(r.settledCents ?? 0).toFixed(1).padStart(9)}c ${r.settledConfidence.toFixed(2).padStart(6)} ${r.attackRmsDb.toFixed(1).padStart(8)} ${r.peakDb.toFixed(1).padStart(6)} ${r.tailSec.toFixed(2).padStart(7)}s`,
  );
}
console.log('--- 汇总 ---');
console.log(`无采样音高: ${missing}`);
console.log(`起音最大偏差: ${maxOnset.toFixed(1)} 音分（拨弦瞬态，属正常）`);
console.log(`稳定后最大偏差: ${maxSettled.toFixed(1)} 音分`);
console.log(`起音 RMS 范围: ${minAttack.toFixed(1)} ~ ${maxAttack.toFixed(1)} dBFS（极差 ${(maxAttack - minAttack).toFixed(1)} dB）`);

// 时序：1.0 秒起音，第一个非零样本应在 44100 附近
{
  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  sampler.note('g', { note: 57, vel: 100, start: 1.0, dur: 0.5 });
  const { left } = sampler.render(Math.floor(2.5 * SR));
  let first = -1;
  for (let i = 0; i < left.length; i++) {
    if (Math.abs(left[i]) > 1e-6) {
      first = i;
      break;
    }
  }
  console.log(`时序: 请求 1.000s 起音，首个非零样本 ${first}（${(first / SR).toFixed(4)}s）`);
}

// 力度层：同一音高在 vel 50 / 100 应命中不同采样且响度不同
{
  for (const vel of [50, 100]) {
    const sampler = new Sampler(SR);
    sampler.addInstrument('g', inst);
    sampler.note('g', { note: 45, vel, start: 0, dur: 1.0 });
    const regions = inst.regionsFor(45, vel);
    const { left, right } = sampler.render(Math.floor(1.5 * SR));
    const mono = toMono(left, right);
    let sum = 0;
    const n = Math.floor(0.3 * SR);
    for (let i = 0; i < n; i++) sum += mono[i] * mono[i];
    console.log(
      `力度层 vel=${vel}: ${regions.map((r) => r.samplePath.split('/').pop()).join(',')} 起音 RMS ${gainToDb(Math.sqrt(sum / n)).toFixed(1)} dBFS`,
    );
  }
}

// 释放：0.3 秒音符 + 0.9 秒释放
{
  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  sampler.note('g', { note: 57, vel: 100, start: 0, dur: 0.3 });
  const { left, right } = sampler.render(Math.floor(2.5 * SR));
  const mono = toMono(left, right);
  console.log(`释放: 音符 0.3s + release 0.9s，最后有声时刻 ${lastAudibleSec(mono, SR, -60).toFixed(3)}s`);
}

// 越界音高应被记录为缺失
{
  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  const a = sampler.note('g', { note: 30, vel: 100, start: 0, dur: 1 });
  const b = sampler.note('g', { note: 90, vel: 100, start: 0, dur: 1 });
  console.log(`越界: note30 -> ${a} 个 voice，note90 -> ${b} 个 voice，missing 记录 ${sampler.missing.length} 条`);
}
