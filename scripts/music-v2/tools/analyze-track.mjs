// 分析一个成品音频文件（.wav 或 .m4a），输出客观指标。
// 用法: node output/music-v2/tools/analyze-track.mjs <文件> [--json 输出.json] [--no-envelope]

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { readWav } from '../lib/wav.mjs';
import { analyzeStereo } from '../lib/analyze.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('用法: analyze-track.mjs <文件> [--json 输出.json] [--no-envelope]');
  process.exit(1);
}
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
const wantEnvelope = !args.includes('--no-envelope');

const AFCONVERT = '/usr/bin/afconvert';
let wavPath = file;
let decoded = false;
if (/\.m4a$/i.test(file)) {
  const dir = join(tmpdir(), 'ffm-audio-analyze');
  mkdirSync(dir, { recursive: true });
  wavPath = join(dir, `${basename(file, '.m4a')}.wav`);
  execFileSync(AFCONVERT, ['-f', 'WAVE', '-d', 'LEI16', '-c', '2', resolve(file), wavPath], { stdio: 'pipe' });
  decoded = true;
}

const w = readWav(wavPath);
const left = w.channels[0];
const right = w.channels.length > 1 ? w.channels[1] : w.channels[0];
const r = analyzeStereo(left, right, w.sampleRate, { envelope: wantEnvelope });

const f1 = (x) => (x === null || x === undefined ? '--' : x.toFixed(1));
console.log(`文件: ${file}${decoded ? '（已解码）' : ''}`);
console.log(`采样率 ${w.sampleRate} Hz  声道 ${w.channelCount}  位深 ${w.bitsPerSample}`);
console.log(`时长 ${r.durationSec.toFixed(2)} s（最后有声 ${r.lastAudibleSec.toFixed(2)} s）`);
console.log(`峰值 ${f1(r.peakDb)} dBFS   RMS ${f1(r.rmsDb)} dBFS   峰均比 ${f1(r.crestDb)} dB`);
console.log(`响度 ${r.lufs === null ? '--' : r.lufs.toFixed(1)} LUFS（门限块 ${r.lufsBlocks ?? '--'}）`);
console.log(`左右平衡 ${f1(r.balanceDb)} dB   削波样本 ${r.clippedSamples}   直流 ${r.dcOffset.toExponential(2)}`);
if (r.bands) {
  console.log(
    `频段(sub/bass/lowMid/mid/presence/air): ${['sub', 'bass', 'lowMid', 'mid', 'presence', 'air']
      .map((k) => `${f1(r.bands[k])}`)
      .join(' / ')} dB`,
  );
}
if (r.envelope) {
  console.log(`包络（每 ${(1.0).toFixed(1)}s，dBFS）:`);
  const cells = r.envelope.map((v) => (v <= -90 ? '  -- ' : v.toFixed(0).padStart(5)));
  for (let i = 0; i < cells.length; i += 12) {
    console.log(`  ${cells.slice(i, i + 12).join(' ')}`);
  }
}

if (jsonOut) {
  mkdirSync(dirname(resolve(jsonOut)), { recursive: true });
  writeFileSync(jsonOut, `${JSON.stringify({ file, sampleRate: w.sampleRate, ...r }, null, 2)}\n`);
  console.log(`已写入 ${jsonOut}`);
}
if (!existsSync(wavPath)) console.error('警告: 解码文件不存在');
