// 赛季床 A：中速、D 小调、木吉他分解和弦为主，钟琴主旋律。
// 结构：前奏 4 → A 8 → B 8（主旋律进）→ A' 7，27 小节 ≈ 72 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 92;
const clock = new Clock(bpm);
const BARS = 27;

const CHORDS = {
  Dm: { root: 'D3', quality: 'min', bass: 'D2' },
  Bb: { root: 'Bb2', quality: 'maj', bass: 'Bb1' },
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  Am: { root: 'A2', quality: 'min', bass: 'A1' },
  F: { root: 'F2', quality: 'maj', bass: 'F2' },
  A: { root: 'A2', quality: 'maj', bass: 'A1' },
};

const PROGRESSION = [
  'Dm', 'Bb', 'C', 'Am', // 前奏 0-3
  'Dm', 'Bb', 'C', 'Am', 'Dm', 'Bb', 'C', 'Am', // A 4-11
  'Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'F', 'A', // B 12-19
  'Dm', 'Bb', 'C', 'Am', 'Dm', 'Bb', 'Dm', // A' 20-26
];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

// 主旋律（钟琴）：[小节, 拍, 音名, 时值]
const MELODY_B = [
  [12, 0, 'D5', 2], [12, 2, 'F5', 1], [12, 3, 'D5', 1],
  [13, 0, 'E5', 2], [13, 2, 'C5', 2],
  [14, 0, 'D5', 3], [14, 3, 'A4', 1],
  [15, 0, 'F5', 2], [15, 2, 'E5', 1], [15, 3, 'D5', 1],
  [16, 0, 'D5', 2], [16, 2, 'Bb4', 2],
  [17, 0, 'C5', 1], [17, 1, 'E5', 1], [17, 2, 'G5', 2],
  [18, 0, 'A5', 3], [18, 3, 'F5', 1],
  [19, 0, 'E5', 2], [19, 2, 'C#5', 2],
];

const MELODY_A2 = [
  [20, 0, 'A4', 2], [20, 2, 'D5', 2],
  [21, 0, 'F5', 2], [21, 2, 'D5', 2],
  [22, 0, 'E5', 2], [22, 2, 'C5', 2],
  [23, 0, 'A4', 4],
  [24, 0, 'D5', 1], [24, 1, 'F5', 1], [24, 2, 'A5', 2],
  [25, 0, 'G5', 2], [25, 2, 'F5', 2],
  [26, 0, 'D5', 4],
];

export default {
  name: 'bed-a',
  title: '赛季床 A · 木吉他与钟琴',
  bpm,
  durationSec: clock.bars(BARS) + 2.0,
  bitrate: 120000,
  master: { masterGainDb: 0.1 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 2, limitDb: -6, reverbSend: 0.12, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 6, reverbSend: 0.22, highpass: 90, pan: -0.12 });
    const bass = mix.stem('bass', { gainDb: -9, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -11, reverbSend: 0.35, highpass: 150 });
    const bell = mix.stem('bell', { gainDb: -8, reverbSend: 0.3, highpass: 200 });

    const rand = mulberry32(9201);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const section = bar < 4 ? 'intro' : bar < 12 ? 'A' : bar < 20 ? 'B' : 'A2';
      const last = bar === BARS - 1;

      // 吉他
      if (last) {
        strum(gtr, clock, t0, [notes[0], notes[1], notes[2], notes[3]], {
          vel: 74,
          spread: 0.03,
          durBeats: 4,
          rand,
        });
      } else if (section === 'intro') {
        arp(gtr, clock, bar, notes, { pattern: [0, 1, 2, 3], step: 1, vel: 60, durBeats: 2.4, rand });
      } else if (section === 'B') {
        arp(gtr, clock, bar, notes, {
          pattern: [0, 2, 1, 3, 2, 3, 1, 2],
          vel: 70,
          durBeats: 1.5,
          rand,
        });
      } else {
        arp(gtr, clock, bar, notes, { pattern: [0, 1, 2, 3, 2, 1, 2, 1], vel: section === 'A2' ? 64 : 68, rand });
      }

      // 铺底
      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.9, { vel: 66, gain: 0.5 });

      // 贝斯与鼓
      if (section === 'intro') continue;

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 96 });
        drumHit(drumStem, clock, t0, 'crash1', { vel: 88 });
        bassNote(bass, clock, t0, midi(c.bass), 4, { vel: 90 });
        continue;
      }

      bassNote(bass, clock, t0, midi(c.bass), 1.8, { vel: 92 });
      bassNote(bass, clock, clock.beat(bar * 4 + 2.5), midi(c.bass), 1.3, { vel: 78 });

      const groove = section === 'A2' ? GROOVES.bedSoft : GROOVES.bed;
      const vel = section === 'B' ? 98 : section === 'A2' ? 86 : 92;
      if (bar === 11) {
        drumBar(drumStem, clock, bar, { ...GROOVES.bed, ...FILLS.buildUp }, { vel, rand });
      } else if (bar === 19) {
        drumBar(drumStem, clock, bar, { ...GROOVES.bed, ...FILLS.tomRun }, { vel, rand });
      } else {
        drumBar(drumStem, clock, bar, groove, { vel, rand });
      }

      if (bar === 4 || bar === 12 || bar === 20) {
        drumHit(drumStem, clock, t0, bar === 12 ? 'crash1' : 'crash2', { vel: 84 });
      }
    }

    melody(bell, clock, MELODY_B, { preset: 'bell', vel: 84, legato: 0.95 });
    melody(bell, clock, MELODY_A2, { preset: 'bell', vel: 78, legato: 0.95 });
  },
};
