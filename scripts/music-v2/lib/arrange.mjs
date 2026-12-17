// 编曲工具：鼓组律动、吉他分解/扫弦、贝斯、铺底、旋律。
// 歌曲文件只描述「哪一段用什么」，具体排布在这里统一处理。

import { DRUM } from './instruments.mjs';
import { midi } from './score.mjs';

/** 常用鼓组律动：键是 DRUM 里的名字，值是该小节内的拍位（0 起，单位拍）。 */
export const GROOVES = {
  // 赛季床：轻，闭镲八分，边击做反拍
  bed: {
    kick: [0, 2.5],
    sideStick: [1, 3],
    closedHat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  },
  // 更稀的床：只有底鼓第一拍
  bedSoft: {
    kick: [0],
    sideStick: [1, 3],
    closedHat: [0, 1, 2, 3],
  },
  // 推进：底鼓切分，军鼓二四拍，踩镲十六分
  drive: {
    kick: [0, 1.5, 2],
    snare: [1, 3],
    closedHat: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75],
  },
  // 推进 + 开镲收尾
  driveOpen: {
    kick: [0, 1.5, 2, 3.5],
    snare: [1, 3],
    closedHat: [0, 0.5, 1, 1.5, 2, 2.5, 3],
    openHat: [3.5],
  },
  // 半速：军鼓只在第三拍
  half: {
    kick: [0, 2.5],
    snare: [2],
    closedHat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  },
  // 夜场：几乎只有边击和四分踩镲
  sparse: {
    sideStick: [1, 3],
    closedHat: [0, 2],
  },
  // 典礼进行曲：底鼓四分
  march: {
    kick: [0, 1, 2, 3],
    snare: [1, 3],
    closedHat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  },
};

/** 过门：替换某小节的律动。 */
export const FILLS = {
  snareRoll: { snare: [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75] },
  buildUp: { snare: [3, 3.25, 3.5, 3.75] },
  tomRun: { lowTom: [2], lowMidTom: [2.5], highMidTom: [3], highTom: [3.5] },
  halfTom: { lowTom: [3], highTom: [3.5] },
};

/**
 * 在一小节内按拍位排鼓点。
 * pattern 形如 GROOVES.bed；vel 是基础力度，整拍位置会加 accent。
 */
export function drumBar(stem, clock, bar, pattern, {
  inst = 'drums',
  vel = 96,
  accent = 12,
  gain = 1,
  humanize = 0.004,
  rand = Math.random,
} = {}) {
  for (const [name, beats] of Object.entries(pattern)) {
    const key = DRUM[name];
    if (key === undefined) throw new Error(`未知鼓件: ${name}`);
    for (const b of beats) {
      const onBeat = Math.abs(b - Math.round(b)) < 1e-6;
      const v = Math.max(1, Math.min(127, vel + (onBeat ? accent : 0) + Math.round((rand() - 0.5) * 10)));
      const t = clock.beat(bar * clock.beatsPerBar + b) + (rand() - 0.5) * humanize;
      stem.samplerNote(inst, { note: key, vel: v, start: Math.max(0, t), gain });
    }
  }
}

/** 在指定时刻打一记鼓（吊镲、过渡重音等）。 */
export function drumHit(stem, clock, time, name, { inst = 'drums', vel = 100, gain = 1 } = {}) {
  const key = DRUM[name];
  if (key === undefined) throw new Error(`未知鼓件: ${name}`);
  stem.samplerNote(inst, { note: key, vel, start: Math.max(0, time), gain });
}

/** 吉他扫弦：按低到高（或反之）依次错开几毫秒。 */
export function strum(stem, clock, time, notes, {
  inst = 'guitar',
  vel = 78,
  spread = 0.012,
  durBeats = 2,
  up = false,
  gain = 1,
  pan = 0,
  rand = Math.random,
} = {}) {
  const ordered = up ? [...notes].reverse() : notes;
  ordered.forEach((n, i) => {
    const v = Math.max(1, Math.min(127, vel + (i === 0 ? 8 : 0) - i * 2 + Math.round((rand() - 0.5) * 8)));
    stem.samplerNote(inst, {
      note: n,
      vel: v,
      start: Math.max(0, time + i * spread + (rand() - 0.5) * 0.004),
      dur: clock.beats(durBeats),
      gain,
      pan,
    });
  });
}

/**
 * 吉他分解和弦：pattern 是 notes 的下标序列，每个 step 弹一个。
 * step 为每次的拍数（0.5 = 八分音符）。
 */
export function arp(stem, clock, bar, notes, {
  inst = 'guitar',
  pattern = [0, 1, 2, 3, 2, 1, 2, 1],
  step = 0.5,
  vel = 68,
  durBeats = 1.6,
  gain = 1,
  pan = 0,
  accentFirst = 14,
  humanize = 0.006,
  rand = Math.random,
  startBeat = 0,
} = {}) {
  pattern.forEach((idx, i) => {
    const n = notes[idx % notes.length];
    const beat = bar * clock.beatsPerBar + startBeat + i * step;
    const v = Math.max(1, Math.min(127, vel + (i === 0 ? accentFirst : 0) + Math.round((rand() - 0.5) * 14)));
    stem.samplerNote(inst, {
      note: n,
      vel: v,
      start: Math.max(0, clock.beat(beat) + (rand() - 0.5) * humanize),
      dur: clock.beats(durBeats),
      gain,
      pan: pan + (i % 2 === 0 ? -0.08 : 0.06),
    });
  });
}

/** 贝斯音：preset 默认 bass。 */
export function bassNote(stem, clock, time, note, durBeats, { preset = 'bass', vel = 92, gain = 1, pan = 0 } = {}) {
  stem.synth(preset, { note, vel, start: Math.max(0, time), dur: clock.beats(durBeats), gain, pan });
}

/** 铺底和弦：每个音各起一个 pad voice。 */
export function padChord(stem, clock, time, notes, durBeats, {
  preset = 'pad',
  vel = 68,
  gain = 0.5,
  pan = 0,
} = {}) {
  for (const n of notes) {
    stem.synth(preset, { note: n, vel, start: Math.max(0, time), dur: clock.beats(durBeats), gain, pan });
  }
}

/**
 * 旋律：events 是 [小节, 拍, 音名或MIDI, 时值拍数]。
 * legato < 1 让音符之间留一点空隙，避免连成一片。
 */
export function melody(stem, clock, events, {
  preset = 'lead',
  vel = 88,
  gain = 1,
  legato = 0.92,
  pan = 0,
  velCurve = 0,
} = {}) {
  for (const [bar, beat, note, len] of events) {
    const n = typeof note === 'string' ? midi(note) : note;
    const v = Math.max(1, Math.min(127, vel + Math.round(velCurve * (len - 1))));
    stem.synth(preset, {
      note: n,
      vel: v,
      start: Math.max(0, clock.beat(bar * clock.beatsPerBar + beat)),
      dur: clock.beats(len * legato),
      gain,
      pan,
    });
  }
}

/** 把 [小节, 拍, 音, 时值] 整体平移小节数（复用动机）。 */
export function shiftBars(events, bars) {
  return events.map(([bar, beat, note, len]) => [bar + bars, beat, note, len]);
}
