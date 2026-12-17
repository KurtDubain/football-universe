// 鼓组自检：逐键渲染，量电平/时长/选中的采样，并验证 one_shot、choke、随机变体。
// 用法: node output/music-v2/tools/test-drums.mjs

import { basename } from 'node:path';
import { Sampler } from '../lib/sampler.mjs';
import { drums, DRUM } from '../lib/instruments.mjs';
import { basicStats, toMono, lastAudibleSec } from '../lib/analyze.mjs';
import { gainToDb } from '../lib/dsp.mjs';

const SR = 44100;
const inst = drums();
console.log(`region 数: ${inst.regions.length}`);

const keys = [
  DRUM.kick, DRUM.kickElectric, DRUM.sideStick, DRUM.snare, DRUM.clap, DRUM.snareElectric,
  DRUM.lowFloorTom, DRUM.closedHat, DRUM.highFloorTom, DRUM.pedalHat, DRUM.lowTom,
  DRUM.openHat, DRUM.lowMidTom, DRUM.highMidTom, DRUM.crash1, DRUM.highTom, DRUM.ride1,
  DRUM.tambourine, DRUM.cowbell, DRUM.crash2, DRUM.ride2,
];

console.log('键   名称            选中采样                     峰值    起音RMS  有声时长');
const missing = [];
for (const note of keys) {
  const sampler = new Sampler(SR);
  sampler.addInstrument('d', inst);
  const voices = sampler.note('d', { note, vel: 100, start: 0 });
  if (!voices) {
    missing.push(note);
    console.log(`${String(note).padStart(3)}  无对应采样`);
    continue;
  }
  const regions = inst.regionsFor(note, 100);
  const { left, right } = sampler.render(Math.floor(6 * SR));
  const mono = toMono(left, right);
  let sum = 0;
  const n = Math.floor(0.1 * SR);
  for (let i = 0; i < n; i++) sum += mono[i] * mono[i];
  const stats = basicStats(left, right, SR);
  const name = Object.entries(DRUM).find(([, v]) => v === note)?.[0] ?? '?';
  console.log(
    `${String(note).padStart(3)}  ${name.padEnd(14)} ${basename(regions[0].samplePath).padEnd(28)} ${stats.peakDb.toFixed(1).padStart(6)} ${gainToDb(Math.sqrt(sum / n)).toFixed(1).padStart(8)} ${lastAudibleSec(mono, SR, -60).toFixed(2).padStart(7)}s`,
  );
}
console.log(`无采样键: ${missing.length ? missing.join(' ') : '无'}`);

// one_shot：给极短 dur，采样仍应播完
{
  const sampler = new Sampler(SR);
  sampler.addInstrument('d', inst);
  sampler.note('d', { note: DRUM.crash1, vel: 100, start: 0, dur: 0.01 });
  const { left, right } = sampler.render(Math.floor(6 * SR));
  const mono = toMono(left, right);
  console.log(`one_shot: 吊镲 dur=0.01s 仍播到 ${lastAudibleSec(mono, SR, -60).toFixed(2)}s`);
}

// choke：开镲后 0.2 秒打闭镲，开镲应被截断
{
  const sampler = new Sampler(SR);
  sampler.addInstrument('d', inst);
  sampler.note('d', { note: DRUM.openHat, vel: 100, start: 0 });
  sampler.note('d', { note: DRUM.closedHat, vel: 100, start: 0.2 });
  const { left, right } = sampler.render(Math.floor(3 * SR));
  const mono = toMono(left, right);
  // 0.25~0.35s 之间应只剩闭镲的尾巴，能量应明显低于不 choke 的情况
  const seg = (from, to) => {
    let s = 0;
    const a = Math.floor(from * SR);
    const b = Math.floor(to * SR);
    for (let i = a; i < b; i++) s += mono[i] * mono[i];
    return gainToDb(Math.sqrt(s / (b - a)));
  };
  console.log(`choke: 0.25~0.35s 能量 ${seg(0.25, 0.35).toFixed(1)} dBFS，1.0~1.2s 能量 ${seg(1.0, 1.2).toFixed(1)} dBFS`);
  const openOnly = new Sampler(SR);
  openOnly.addInstrument('d', inst);
  openOnly.note('d', { note: DRUM.openHat, vel: 100, start: 0 });
  const r2 = openOnly.render(Math.floor(3 * SR));
  const m2 = toMono(r2.left, r2.right);
  let s = 0;
  for (let i = Math.floor(1.0 * SR); i < Math.floor(1.2 * SR); i++) s += m2[i] * m2[i];
  console.log(`对照: 只有开镲时 1.0~1.2s 能量 ${gainToDb(Math.sqrt(s / (0.2 * SR))).toFixed(1)} dBFS`);
}

// 随机变体：连续取 8 次军鼓，应出现多个不同采样
{
  const picked = new Set();
  for (let i = 0; i < 8; i++) {
    picked.add(basename(inst.regionsFor(DRUM.snare, 100)[0].samplePath));
  }
  console.log(`随机变体: 军鼓 vel=100 连续 8 次选中 ${picked.size} 个不同采样 → ${[...picked].join(', ')}`);
}

// seq 轮转：拍手 9 个变体应按顺序走
{
  const picked = [];
  for (let i = 0; i < 9; i++) picked.push(basename(inst.regionsFor(DRUM.clap, 100)[0].samplePath));
  console.log(`seq 轮转: 拍手 9 次 → ${picked.join(', ')}`);
}

// 力度层：军鼓 vel 40 / 100 应命中不同层
{
  const a = basename(inst.regionsFor(DRUM.snare, 40)[0].samplePath);
  const b = basename(inst.regionsFor(DRUM.snare, 100)[0].samplePath);
  console.log(`力度层: 军鼓 vel=40 → ${a}，vel=100 → ${b}`);
}
