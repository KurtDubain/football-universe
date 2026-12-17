import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const audioDir = new URL('../src/assets/audio/', import.meta.url);
const expectedTracks = [
  'ceremony-closing-v1.m4a',
  'ceremony-opening-v1.m4a',
  'eastern-cup-theme-v1.m4a',
  'league-cup-theme-v1.m4a',
  'league-season-bed-a.m4a',
  'league-season-bed-b.m4a',
  'league-season-night.m4a',
  'mainland-cup-theme-v1.m4a',
  'southern-cup-theme-v1.m4a',
  'super-cup-theme-v1.m4a',
  'world-cup-champion-v2.m4a',
  'world-cup-final-v2.m4a',
  'world-cup-theme-v2.m4a',
] as const;

const MAX_TRACK_BYTES = 1_200_000;
// 2.8 MB → 3.2 MB for v4.69.0 → 4.5 MB for the ceremony cues and the league bed
// pool → 8 MB for the sampled rebuild, whose beds and themes run 60–90 seconds
// instead of 30–42. None of it is precached — the service worker only globs js,
// css, html, svg, png, webp, ico and woff2 — so the cost is paid once, on
// demand, by a viewer who has music switched on, and only for the tracks they
// actually hear.
const MAX_TOTAL_BYTES = 8_000_000;

function durationSeconds(buffer: Buffer): number {
  const marker = buffer.indexOf(Buffer.from('mvhd'));
  if (marker < 0) throw new Error('missing mvhd duration metadata');
  const version = buffer.readUInt8(marker + 4);
  const timescaleOffset = marker + (version === 1 ? 28 : 16);
  const durationOffset = marker + (version === 1 ? 32 : 20);
  const timescale = buffer.readUInt32BE(timescaleOffset);
  const duration = version === 1
    ? Number(buffer.readBigUInt64BE(durationOffset))
    : buffer.readUInt32BE(durationOffset);
  if (timescale <= 0) throw new Error('invalid mvhd timescale');
  return duration / timescale;
}

const actualTracks = readdirSync(audioDir)
  .filter(name => name.endsWith('.m4a'))
  .sort();
if (actualTracks.join('\n') !== expectedTracks.join('\n')) {
  throw new Error(`Tournament music manifest mismatch:\n${actualTracks.join('\n')}`);
}

let totalBytes = 0;
const report = expectedTracks.map(name => {
  const url = new URL(name, audioDir);
  const bytes = statSync(url).size;
  const buffer = readFileSync(url);
  const brand = buffer.subarray(4, 8).toString('ascii');
  if (brand !== 'ftyp') throw new Error(`${name} is not an MPEG-4 audio asset`);
  if (bytes > MAX_TRACK_BYTES) throw new Error(`${name} exceeds ${MAX_TRACK_BYTES} bytes (${bytes})`);
  const seconds = durationSeconds(buffer);
  if (seconds < 10 || seconds > 90) throw new Error(`${name} duration is outside 10-90s (${seconds.toFixed(2)}s)`);
  totalBytes += bytes;
  return `${name}: ${(bytes / 1024).toFixed(0)} KiB / ${seconds.toFixed(1)}s`;
});

if (totalBytes > MAX_TOTAL_BYTES) {
  throw new Error(`Tournament music exceeds ${MAX_TOTAL_BYTES} bytes (${totalBytes})`);
}

process.stdout.write(`${report.join('\n')}\n`);
process.stdout.write(`Tournament music: ${expectedTracks.length} tracks / ${(totalBytes / 1024 / 1024).toFixed(2)} MiB / source ${fileURLToPath(audioDir)}\n`);
