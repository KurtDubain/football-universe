// SFZ 解析：把 <global>/<group>/<region> 与 opcode 解析成可用的 region 列表。
// 只实现本项目用到的 opcode 子集，未知 opcode 保留在 raw 里但不影响渲染。

import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

function tokenizeLine(line, out) {
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) i++;
    if (i >= line.length) return;

    if (line[i] === '<') {
      const end = line.indexOf('>', i);
      if (end < 0) return;
      out.push({ type: 'header', name: line.slice(i + 1, end).trim().toLowerCase() });
      i = end + 1;
      continue;
    }

    const eq = line.indexOf('=', i);
    if (eq < 0) return;
    const name = line.slice(i, eq).trim().toLowerCase();
    i = eq + 1;

    let value;
    if (line[i] === '"') {
      const close = line.indexOf('"', i + 1);
      if (close < 0) {
        value = line.slice(i + 1).trim();
        i = line.length;
      } else {
        value = line.slice(i + 1, close);
        i = close + 1;
      }
    } else {
      // 值可能含空格（采样路径），读到下一个像 opcode 或 header 的 token 为止。
      const parts = [];
      let j = i;
      while (j < line.length) {
        while (j < line.length && /\s/.test(line[j])) j++;
        if (j >= line.length) break;
        if (line[j] === '<' && line.indexOf('>', j) > 0) break;
        let k = j;
        while (k < line.length && !/\s/.test(line[k])) k++;
        const tok = line.slice(j, k);
        if (tok.includes('=')) break;
        parts.push(tok);
        j = k;
      }
      value = parts.join(' ');
      i = j;
    }
    out.push({ type: 'opcode', name, value });
  }
}

function tokenize(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '');
    if (!line.trim()) continue;
    const include = line.match(/^\s*#include\s+"([^"]+)"/i);
    if (include) {
      out.push({ type: 'include', path: include[1] });
      continue;
    }
    tokenizeLine(line, out);
  }
  return out;
}

function toNumber(raw, key, fallback) {
  const v = raw[key];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeRegion(raw, baseDir) {
  const key = raw.key !== undefined && raw.key !== '' ? Number(raw.key) : undefined;
  const sampleRel = raw.sample;
  return {
    lokey: toNumber(raw, 'lokey', key ?? 0),
    hikey: toNumber(raw, 'hikey', key ?? 127),
    lovel: toNumber(raw, 'lovel', 0),
    hivel: toNumber(raw, 'hivel', 127),
    pitchKeycenter: toNumber(raw, 'pitch_keycenter', key ?? 60),
    samplePath: isAbsolute(sampleRel) ? sampleRel : resolve(baseDir, sampleRel),
    loopMode: raw.loop_mode ?? 'no_loop',
    loopStart: raw.loop_start !== undefined ? Number(raw.loop_start) : null,
    loopEnd: raw.loop_end !== undefined ? Number(raw.loop_end) : null,
    delay: toNumber(raw, 'ampeg_delay', 0),
    attack: toNumber(raw, 'ampeg_attack', 0),
    hold: toNumber(raw, 'ampeg_hold', 0),
    decay: toNumber(raw, 'ampeg_decay', 0),
    sustain: toNumber(raw, 'ampeg_sustain', 100) / 100,
    release: toNumber(raw, 'ampeg_release', 0),
    volume: toNumber(raw, 'volume', 0),
    pan: toNumber(raw, 'pan', 0),
    tune: toNumber(raw, 'tune', 0),
    transpose: toNumber(raw, 'transpose', 0),
    seqLength: toNumber(raw, 'seq_length', 1),
    seqPosition: toNumber(raw, 'seq_position', 1),
    loRand: raw.lorand !== undefined && raw.lorand !== '' ? Number(raw.lorand) : null,
    hiRand: raw.hirand !== undefined && raw.hirand !== '' ? Number(raw.hirand) : null,
    group: toNumber(raw, 'group', 0),
    offBy: toNumber(raw, 'off_by', 0),
    trigger: raw.trigger ?? 'attack',
    raw,
  };
}

/** 解析一个 SFZ 文件，返回 { filePath, baseDir, regions }。 */
export function parseSfz(filePath) {
  const regions = [];
  const global = {};
  let group = null;
  let current = null;
  let control = null;

  const visit = (path) => {
    const text = readFileSync(path, 'utf8');
    const dir = dirname(path);
    for (const tok of tokenize(text)) {
      if (tok.type === 'include') {
        visit(resolve(dir, tok.path));
        continue;
      }
      if (tok.type === 'header') {
        if (tok.name === 'global') {
          current = global;
          group = null;
        } else if (tok.name === 'group') {
          group = { ...global };
          current = group;
        } else if (tok.name === 'region') {
          const region = { ...(group ?? global) };
          regions.push(region);
          current = region;
        } else if (tok.name === 'control') {
          control = {};
          current = control;
        } else {
          current = null; // master / curve 等：忽略
        }
        continue;
      }
      if (current) current[tok.name] = tok.value;
    }
  };

  visit(filePath);

  const defaultPath = control?.default_path ?? '';
  const baseDir = defaultPath ? resolve(dirname(filePath), defaultPath) : dirname(filePath);
  const usable = regions.filter((r) => typeof r.sample === 'string' && r.sample.length > 0);
  return {
    filePath,
    baseDir,
    regions: usable.map((r) => normalizeRegion(r, baseDir)),
  };
}
