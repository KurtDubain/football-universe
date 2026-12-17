// 按 tracks.json 渲染全部曲目；默认会重写 src/assets/audio/ 下的八首成品。
// 用法: node scripts/music-v2/tools/render-all.mjs [--only=bed-a,cup-theme]

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tracks = JSON.parse(readFileSync(new URL('../tracks.json', import.meta.url), 'utf8'));
const onlyArg = process.argv.find(argument => argument.startsWith('--only='));
const onlyNames = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').filter(Boolean))
  : null;

if (onlyNames) {
  const unknown = [...onlyNames].filter(name => !(name in tracks));
  if (unknown.length > 0) {
    console.error(`tracks.json 里没有这些曲目: ${unknown.join(', ')}`);
    process.exit(1);
  }
}

const renderSong = fileURLToPath(new URL('./render-song.mjs', import.meta.url));
const names = Object.keys(tracks).filter(name => onlyNames === null || onlyNames.has(name));
for (const name of names) {
  execFileSync(process.execPath, [renderSong, name], { stdio: 'inherit' });
}
process.stdout.write(`已渲染 ${names.length} 首\n`);
