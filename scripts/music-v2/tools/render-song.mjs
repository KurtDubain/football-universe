// 渲染一首歌：编曲 → 混音 → 分轨与主输出客观指标 → WAV → AAC(m4a) → 复测成品，
// 成品再复制到 src/assets/audio/ 下它在应用里使用的文件名（映射见 ../tracks.json）。
// 用法: node scripts/music-v2/tools/render-song.mjs <歌曲模块名> [--no-encode]

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Mix } from '../lib/mix.mjs';
import { analyzeStereo } from '../lib/analyze.mjs';
import { writeWav, readWav } from '../lib/wav.mjs';
import { PROJECT_ROOT } from '../lib/instruments.mjs';

const name = process.argv[2];
if (!name) {
  console.error('用法: render-song.mjs <歌曲模块名> [--no-encode]');
  process.exit(1);
}
const encode = !process.argv.includes('--no-encode');

const mod = await import(`../songs/${name}.mjs`);
const song = mod.default;
const tracks = JSON.parse(readFileSync(new URL('../tracks.json', import.meta.url), 'utf8'));
const track = tracks[song.name];
if (!track) {
  console.error(`tracks.json 里没有 ${song.name} 的资产映射，先补上再渲染`);
  process.exit(1);
}
// 母带 WAV、解码复测 WAV 和 report.json 都留在 gitignored 的构建目录，
// 只有成品 m4a 会写进 src/assets/audio/。
const outDir = resolve(PROJECT_ROOT, `output/music-build/${song.name}`);
mkdirSync(outDir, { recursive: true });

const SR = 44100;
const mix = new Mix({ durationSec: song.durationSec, sampleRate: SR, reverb: song.reverb ?? {} });
song.build(mix);

const t0 = Date.now();
const rendered = mix.render(song.master ?? {});
const renderMs = Date.now() - t0;

const report = {
  name: song.name,
  title: song.title ?? song.name,
  bpm: song.bpm ?? null,
  durationSec: song.durationSec,
  renderMs,
  limiterMaxReductionDb: rendered.limiter.maxReductionDb,
  missingSamples: rendered.missing,
  stems: {},
  master: null,
  encoded: null,
};

for (const [stemName, buf] of Object.entries(rendered.stems)) {
  report.stems[stemName] = analyzeStereo(buf.left, buf.right, SR, { envelope: false });
}
report.master = analyzeStereo(rendered.left, rendered.right, SR, { envelope: true });

const wavPath = resolve(outDir, `${song.name}.wav`);
writeWav(wavPath, [rendered.left, rendered.right], SR, 24);

if (encode) {
  const m4aPath = resolve(outDir, `${song.name}.m4a`);
  const bitrate = song.bitrate ?? 128000;
  execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(bitrate), '-q', '127', wavPath, m4aPath]);
  const decodedPath = resolve(outDir, `${song.name}.decoded.wav`);
  execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16', '-c', '2', m4aPath, decodedPath]);
  const d = readWav(decodedPath);
  const measured = analyzeStereo(d.channels[0], d.channels[1], d.sampleRate, { envelope: false });
  report.encoded = {
    file: m4aPath,
    bytes: statSync(m4aPath).size,
    bitrateRequested: bitrate,
    bitrateActual: Math.round((statSync(m4aPath).size * 8) / measured.durationSec),
    decodedSampleRate: d.sampleRate,
    asset: track.asset,
    scenes: track.scenes,
    ...measured,
  };
  copyFileSync(m4aPath, resolve(PROJECT_ROOT, 'src/assets/audio', track.asset));
}

writeFileSync(resolve(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

const f1 = (x) => (x === null || x === undefined ? '--' : x.toFixed(1));
console.log(`=== ${song.title ?? song.name} ===`);
console.log(`渲染耗时 ${renderMs} ms，限幅最大压缩 ${f1(rendered.limiter.maxReductionDb)} dB`);
if (rendered.missing.length) {
  console.log(`缺失采样 ${rendered.missing.length} 个：${rendered.missing.slice(0, 8).map((m) => `${m.stem}:${m.note}`).join(' ')}`);
}
console.log('分轨            峰值    RMS    响度   峰均比');
for (const [stemName, s] of Object.entries(report.stems)) {
  console.log(
    `${stemName.padEnd(14)} ${f1(s.peakDb).padStart(6)} ${f1(s.rmsDb).padStart(7)} ${f1(s.lufs).padStart(7)} ${f1(s.crestDb).padStart(7)}`,
  );
}
const m = report.master;
console.log(
  `主输出          ${f1(m.peakDb).padStart(6)} ${f1(m.rmsDb).padStart(7)} ${f1(m.lufs).padStart(7)} ${f1(m.crestDb).padStart(7)}   时长 ${m.durationSec.toFixed(2)}s 削波 ${m.clippedSamples} 平衡 ${f1(m.balanceDb)}dB`,
);
if (m.bands) {
  console.log(
    `频段 sub/bass/lowMid/mid/presence/air: ${['sub', 'bass', 'lowMid', 'mid', 'presence', 'air'].map((k) => f1(m.bands[k])).join(' / ')} dB`,
  );
}
if (m.envelope) {
  const cells = m.envelope.map((v) => (v <= -90 ? '  -- ' : v.toFixed(0).padStart(5)));
  console.log('包络(1s 窗):');
  for (let i = 0; i < cells.length; i += 12) console.log(`  ${cells.slice(i, i + 12).join(' ')}`);
}
if (report.encoded) {
  const e = report.encoded;
  console.log(
    `成品 ${e.bytes} 字节（${(e.bytes / 1048576).toFixed(2)} MiB），实际码率 ${e.bitrateActual} bps，解码后峰值 ${f1(e.peakDb)} dBFS、RMS ${f1(e.rmsDb)} dBFS、响度 ${f1(e.lufs)} LUFS、削波 ${e.clippedSamples}`,
  );
  console.log(`资产: src/assets/audio/${track.asset}（场景 ${track.scenes.join(', ')}）`);
}
console.log(`报告: ${resolve(outDir, 'report.json')}`);
