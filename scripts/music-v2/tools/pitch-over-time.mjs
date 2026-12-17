// 音高随时间变化：判断偏高是起音瞬态还是系统性偏差。
// 用法: node scripts/music-v2/tools/pitch-over-time.mjs [sfz 路径]

import { resolve } from 'node:path';
import { Instrument, Sampler } from '../lib/sampler.mjs';
import { detectPitch, toMono } from '../lib/analyze.mjs';
import { PROJECT_ROOT } from '../lib/instruments.mjs';

const SFZ =
  process.argv[2] ??
  resolve(
    PROJECT_ROOT,
    'output/audio-sources/unpack/guitar/FSS-SteelStringGuitar-SFZ-20200521/FSS-SteelStringGuitar-20200521.sfz',
  );
const SR = 44100;
const expectedHz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const windows = [0.05, 0.15, 0.3, 0.6, 1.0, 1.4];
const notes = [40, 45, 52, 57, 64, 69, 76, 83];

const inst = new Instrument(SFZ, { normalize: 'loudness', targetDb: -18, velocityCurve: 1.5 });
console.log(`窗口起点(s): ${windows.join('  ')}`);
console.log('音高  ' + windows.map((w) => `${w.toFixed(2)}s`.padStart(9)).join(''));

for (const note of notes) {
  const sampler = new Sampler(SR);
  sampler.addInstrument('g', inst);
  sampler.note('g', { note, vel: 100, start: 0, dur: 2.0 });
  const { left, right } = sampler.render(Math.floor(2.6 * SR));
  const mono = toMono(left, right);
  const cells = [];
  for (const w of windows) {
    const p = detectPitch(mono, SR, w, 0.25);
    if (!p || p.confidence < 0.5) {
      cells.push('    --   ');
      continue;
    }
    const cents = 1200 * Math.log2(p.hz / expectedHz(note));
    cells.push(`${cents.toFixed(1).padStart(7)}c`);
  }
  console.log(`${String(note).padStart(3)}   ${cells.join(' ')}`);
}
