// 扫描一个目录下的全部 WAV，输出格式/时长/电平，用于核对音源。
// 用法: node output/music-v2/tools/scan-samples.mjs <目录> [--all]

import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readWav, peakOf, rmsOf, dbfs, toMono } from '../lib/wav.mjs';

const root = process.argv[2];
const showAll = process.argv.includes('--all');
if (!root) {
  console.error('用法: node scan-samples.mjs <目录> [--all]');
  process.exit(1);
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.wav$/i.test(name)) out.push(full);
  }
  return out;
}

const files = walk(root).sort();
const rows = [];
let totalBytes = 0;
const rates = new Map();
const bits = new Map();
const chan = new Map();

for (const file of files) {
  const st = statSync(file);
  totalBytes += st.size;
  let w;
  try {
    w = readWav(file);
  } catch (err) {
    rows.push({ name: relative(root, file), error: String(err.message ?? err) });
    continue;
  }
  const mono = toMono(w);
  rates.set(w.sampleRate, (rates.get(w.sampleRate) ?? 0) + 1);
  bits.set(w.bitsPerSample, (bits.get(w.bitsPerSample) ?? 0) + 1);
  chan.set(w.channelCount, (chan.get(w.channelCount) ?? 0) + 1);
  rows.push({
    name: relative(root, file),
    sr: w.sampleRate,
    bits: w.bitsPerSample,
    ch: w.channelCount,
    tag: w.formatTag,
    dur: w.frameCount / w.sampleRate,
    peak: dbfs(peakOf(mono)),
    rms: dbfs(rmsOf(mono)),
    loops: w.smpl?.loops?.length ?? 0,
    unity: w.smpl?.midiUnityNote ?? null,
    bytes: st.size,
  });
}

const fmt = (n, w) => String(n).padEnd(w);
console.log(`文件数 ${files.length}  总字节 ${totalBytes}`);
console.log(`采样率 ${[...rates].map(([k, v]) => `${k}×${v}`).join(' ')}`);
console.log(`位深 ${[...bits].map(([k, v]) => `${k}×${v}`).join(' ')}`);
console.log(`声道 ${[...chan].map(([k, v]) => `${k}×${v}`).join(' ')}`);
const durs = rows.filter((r) => !r.error).map((r) => r.dur);
if (durs.length) {
  console.log(
    `时长 min ${Math.min(...durs).toFixed(2)}s  max ${Math.max(...durs).toFixed(2)}s  合计 ${durs.reduce((a, b) => a + b, 0).toFixed(1)}s`,
  );
}
const peaks = rows.filter((r) => !r.error).map((r) => r.peak);
const rmsAll = rows.filter((r) => !r.error).map((r) => r.rms);
if (peaks.length) {
  console.log(`峰值 min ${Math.min(...peaks).toFixed(1)}  max ${Math.max(...peaks).toFixed(1)} dBFS`);
  console.log(`RMS  min ${Math.min(...rmsAll).toFixed(1)}  max ${Math.max(...rmsAll).toFixed(1)} dBFS`);
}

const bad = rows.filter((r) => r.error);
if (bad.length) {
  console.log(`--- 读取失败 ${bad.length} 个 ---`);
  for (const r of bad.slice(0, 10)) console.log(`  ${r.name}: ${r.error}`);
}

if (showAll) {
  console.log('--- 明细 ---');
  for (const r of rows) {
    if (r.error) continue;
    console.log(
      `${fmt(r.name, 46)} ${fmt(r.sr, 6)} ${fmt(r.bits, 3)} ${fmt(r.ch, 2)} ${fmt(r.dur.toFixed(2), 7)}s peak ${fmt(r.peak.toFixed(1), 6)} rms ${fmt(r.rms.toFixed(1), 6)} loops ${r.loops}`,
    );
  }
}
