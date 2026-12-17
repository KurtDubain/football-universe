// 乐理与时值工具：音名换算、和弦、音阶、节拍时钟、可复现的随机数。

const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** 'A3' → 57；支持 # 与 b。 */
export function midi(name) {
  const m = /^([A-G])([#b]?)(-?\d+)$/.exec(name);
  if (!m) throw new Error(`音名无法解析: ${name}`);
  const [, letter, acc, oct] = m;
  const base = NOTE_INDEX[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0);
  return base + (Number(oct) + 1) * 12;
}

/** 57 → 'A3' */
export function midiName(n) {
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

export const QUALITIES = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
  add9: [0, 4, 7, 14],
  six: [0, 4, 7, 9],
  min6: [0, 3, 7, 9],
  five: [0, 7],
};

/** 和弦音（根音位置）。root 可以是音名字符串或 MIDI 数字。 */
export function chord(root, quality = 'maj') {
  const r = typeof root === 'string' ? midi(root) : root;
  const intervals = QUALITIES[quality];
  if (!intervals) throw new Error(`未知和弦性质: ${quality}`);
  return intervals.map((i) => r + i);
}

/** 把一组音高折进 [low, high] 的最近八度，用于平滑声部进行。 */
export function fold(notes, low, high = low + 12) {
  return notes.map((n) => {
    let v = n;
    while (v < low) v += 12;
    while (v > high) v -= 12;
    return v;
  });
}

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  pentatonicMajor: [0, 2, 4, 7, 9],
  pentatonicMinor: [0, 3, 5, 7, 10],
};

/** 音阶内的第 degree 级（0 起），可超出八度。 */
export function scaleNote(rootMidi, scale, degree) {
  const steps = SCALES[scale];
  if (!steps) throw new Error(`未知音阶: ${scale}`);
  const octave = Math.floor(degree / steps.length);
  const idx = ((degree % steps.length) + steps.length) % steps.length;
  return rootMidi + octave * 12 + steps[idx];
}

/** 节拍时钟：把「第几小节第几拍」换算成秒。 */
export class Clock {
  constructor(bpm, { beatsPerBar = 4, swing = 0 } = {}) {
    this.bpm = bpm;
    this.beatsPerBar = beatsPerBar;
    this.swing = swing;
    this.secPerBeat = 60 / bpm;
  }

  /** 第 b 拍（从 0 起，可为小数）的时刻。swing>0 时把反拍八分音符往后推，swing=1 为三连音摇摆。 */
  beat(b) {
    if (this.swing > 0) {
      const whole = Math.floor(b + 1e-9);
      const frac = b - whole;
      if (Math.abs(frac - 0.5) < 1e-6) {
        return (whole + 0.5 + this.swing * (2 / 3 - 0.5)) * this.secPerBeat;
      }
    }
    return b * this.secPerBeat;
  }

  bar(barIndex, beatInBar = 0) {
    return this.beat(barIndex * this.beatsPerBar + beatInBar);
  }

  beats(n) {
    return n * this.secPerBeat;
  }

  bars(n) {
    return n * this.beatsPerBar * this.secPerBeat;
  }
}

/** 可复现的伪随机数（mulberry32），用于人性化微调，保证每次渲染结果一致。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
