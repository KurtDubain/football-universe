// 乐器工厂：把音源路径与调音表集中在一处，歌曲文件只管编曲。

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instrument } from './sampler.mjs';

const here = dirname(fileURLToPath(import.meta.url));
/** 项目根目录（lib → music-v2 → scripts → 根）。 */
export const PROJECT_ROOT = resolve(here, '../../..');
/** 采样缓存目录：音源不入库，按 sources.json 的 URL 与 sha256 取回。 */
const SOURCES = resolve(PROJECT_ROOT, 'output/audio-sources/unpack');
/** 调音校正表随管线入库，重建不需要重新实测。 */
const TUNING = resolve(here, '../tuning');

function loadTuning(name) {
  const path = resolve(TUNING, `${name}.json`);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

/** FSS 钢弦吉他（FreePats，GPLv3 + FreePats 例外）。 */
export function guitar() {
  const sfz = resolve(SOURCES, 'guitar/FSS-SteelStringGuitar-SFZ-20200521/FSS-SteelStringGuitar-20200521.sfz');
  return new Instrument(sfz, {
    normalize: 'loudness',
    targetDb: -18,
    velocityCurve: 1.5,
    tuningBySample: loadTuning('guitar'),
  });
}

/** GM 打击乐键位（General MIDI 标准映射）。 */
export const DRUM = {
  kick: 35,
  kickElectric: 36,
  sideStick: 37,
  snare: 38,
  clap: 39,
  snareElectric: 40,
  lowFloorTom: 41,
  closedHat: 42,
  highFloorTom: 43,
  pedalHat: 44,
  lowTom: 45,
  openHat: 46,
  lowMidTom: 47,
  highMidTom: 48,
  crash1: 49,
  highTom: 50,
  ride1: 51,
  china: 52,
  rideBell: 53,
  tambourine: 54,
  splash: 55,
  cowbell: 56,
  crash2: 57,
  vibraslap: 58,
  ride2: 59,
  highBongo: 60,
  lowBongo: 61,
  mutedConga: 62,
  highConga: 63,
  lowConga: 64,
  highAgogo: 67,
  lowAgogo: 68,
  cabasa: 69,
  maracas: 70,
  shortWhistle: 71,
  longWhistle: 72,
  shortGuiro: 73,
  longGuiro: 74,
  claves: 75,
  highWoodBlock: 76,
  lowWoodBlock: 77,
  mutedTriangle: 80,
  openTriangle: 81,
};

/**
 * 鼓组配平（dB）。采样器已把每个采样归一化到同一响度，
 * 这里按常见鼓组混音习惯把各件乐器拉回自然的主次关系。
 */
const DRUM_BALANCE_DB = {
  35: 0, // 原声底鼓
  36: 0, // 电子底鼓
  37: -4, // 边击
  38: -1, // 原声军鼓
  39: -3, // 拍手
  40: -2, // 电子军鼓
  41: -4,
  42: -8, // 闭镲
  43: -4,
  44: -10, // 踏板镲
  45: -4,
  46: -8, // 开镲
  47: -4,
  48: -4,
  49: -4, // 吊镲 1
  50: -4,
  51: -8, // 叮叮镲 1
  52: -6,
  53: -9,
  54: -10, // 铃鼓
  55: -7,
  56: -9, // 牛铃
  57: -4, // 吊镲 2
  58: -8,
  59: -8,
  60: -8,
  61: -8,
  62: -7,
  63: -7,
  64: -7,
  67: -10,
  68: -10,
  69: -12,
  70: -12,
  71: -10,
  72: -10,
  73: -10,
  74: -10,
  75: -9,
  76: -9,
  77: -9,
  80: -12,
  81: -12,
};

/**
 * FreePats GM 打击乐组（GPLv3 + FreePats 例外）。
 * SFZ 本身没有 choke 组，这里按真实鼓组行为补上：
 * 闭镲/踏板镲会截断开镲，也截断上一记同音。
 */
export function drums() {
  const sfz = resolve(
    SOURCES,
    'drums/FreePatsGM-Percussion-SFZ-20200822/FreePatsGM-Percussion-20200822.sfz',
  );
  return new Instrument(sfz, {
    normalize: 'loudness',
    targetDb: -18,
    velocityCurve: 0.8,
    keyGainDb: DRUM_BALANCE_DB,
    chokeMap: {
      42: [42, 46],
      44: [44, 46],
      46: [46],
    },
  });
}
