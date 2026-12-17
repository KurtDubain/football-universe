// 逐采样实测音准偏差，生成调音校正表（单位：音分）。
// 用法: node scripts/music-v2/tools/build-tuning-table.mjs [sfz] [输出 json]

import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instrument, Sampler } from '../lib/sampler.mjs';
import { detectPitch, toMono } from '../lib/analyze.mjs';
import { PROJECT_ROOT } from '../lib/instruments.mjs';

const SFZ =
  process.argv[2] ??
  resolve(
    PROJECT_ROOT,
    'output/audio-sources/unpack/guitar/FSS-SteelStringGuitar-SFZ-20200521/FSS-SteelStringGuitar-20200521.sfz',
  );
const OUT = process.argv[3] ?? fileURLToPath(new URL('../tuning/guitar.json', import.meta.url));
const SR = 44100;
const expectedHz = (note) => 440 * Math.pow(2, (note - 69) / 12);

const inst = new Instrument(SFZ, { normalize: 'loudness', targetDb: -18, velocityCurve: 1.5 });
const table = {};
const rows = [];

for (const region of inst.regions) {
  const vel = Math.round((region.lovel + region.hivel) / 2);
  const note = region.pitchKeycenter;
  const sample = inst.sample(region.samplePath);
  const durSec = sample.frameCount / sample.sampleRate;
  // 尽量在音高稳定后测；采样太短就退而求其次
  const startSec = Math.max(0.15, Math.min(1.0, durSec - 0.4));

  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  sampler.note('g', { note, vel, start: 0, dur: durSec + 1 });
  const { left, right } = sampler.render(Math.floor((durSec + 0.5) * SR));
  const mono = toMono(left, right);
  const p = detectPitch(mono, SR, startSec, 0.25);
  const name = basename(region.samplePath);

  if (!p || p.confidence < 0.5) {
    rows.push({ name, note, vel, durSec, startSec, cents: null, confidence: p?.confidence ?? 0 });
    continue;
  }
  const cents = 1200 * Math.log2(p.hz / expectedHz(note));
  rows.push({ name, note, vel, durSec, startSec, cents, confidence: p.confidence });
  table[name] = Math.round(-cents * 10) / 10;
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(table, null, 2)}\n`);

console.log('采样文件          音高  力度  时长    测点    偏差(音分)  置信');
for (const r of rows) {
  console.log(
    `${r.name.padEnd(16)} ${String(r.note).padStart(4)} ${String(r.vel).padStart(5)} ${r.durSec.toFixed(2).padStart(6)}s ${r.startSec.toFixed(2).padStart(6)}s ${(r.cents === null ? '--' : r.cents.toFixed(1)).padStart(9)} ${r.confidence.toFixed(2).padStart(6)}`,
  );
}
const ok = rows.filter((r) => r.cents !== null);
const abs = ok.map((r) => Math.abs(r.cents));
console.log(`--- 汇总 ---`);
console.log(`可测采样 ${ok.length}/${rows.length}`);
console.log(`偏差范围 ${Math.min(...ok.map((r) => r.cents)).toFixed(1)} ~ ${Math.max(...ok.map((r) => r.cents)).toFixed(1)} 音分`);
console.log(`平均绝对偏差 ${(abs.reduce((a, b) => a + b, 0) / abs.length).toFixed(1)} 音分`);
console.log(`已写入 ${OUT}（${Object.keys(table).length} 条）`);
