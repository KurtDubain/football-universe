// 夜场氛围：F 大调、76 bpm，最稀疏的一首。鼓只有边击和四分踩镲，
// 吉他慢分解，铺底大量留白，钟琴点缀旋律。适合长时间铺底。
// 结构：前奏 4 → A 8 → B 8 → 收束 2，22 小节 ≈ 72 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 76;
const clock = new Clock(bpm);
const BARS = 22;

const CHORDS = {
  F: { root: 'F2', quality: 'maj', bass: 'F2' },
  Am: { root: 'A2', quality: 'min', bass: 'A1' },
  Bb: { root: 'Bb2', quality: 'maj', bass: 'Bb1' },
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  Dm: { root: 'D3', quality: 'min', bass: 'D2' },
};

const PROGRESSION = [
  'F', 'Am', 'Bb', 'C', // 前奏 0-3
  'F', 'Am', 'Bb', 'C', 'F', 'Am', 'Bb', 'C', // A 4-11
  'Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'C', 'C', // B 12-19
  'F', 'F', // 收束 20-21
];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const MELODY_B = [
  [12, 0, 'A4', 2], [12, 2, 'D5', 2],
  [13, 0, 'F5', 2], [13, 2, 'D5', 2],
  [14, 0, 'C5', 4],
  [15, 0, 'E5', 2], [15, 2, 'C5', 2],
  [16, 0, 'D5', 2], [16, 2, 'F5', 2],
  [17, 0, 'G5', 3], [17, 3, 'F5', 1],
  [18, 0, 'E5', 4],
  [19, 0, 'C5', 4],
];

const MELODY_END = [
  [20, 0, 'F5', 4],
  [21, 0, 'F4', 4],
];

export default {
  name: 'night-bed',
  title: '夜场氛围 · 稀疏',
  bpm,
  durationSec: clock.bars(BARS) + 2.5,
  bitrate: 120000,
  master: { masterGainDb: 2.6 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 0, limitDb: -8, reverbSend: 0.2, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 6, reverbSend: 0.3, highpass: 90, pan: -0.1 });
    const bass = mix.stem('bass', { gainDb: -10, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -10, reverbSend: 0.45, highpass: 150 });
    const bell = mix.stem('bell', { gainDb: -9, reverbSend: 0.4, highpass: 200 });

    const rand = mulberry32(7605);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const section = bar < 4 ? 'intro' : bar < 12 ? 'A' : bar < 20 ? 'B' : 'end';
      const last = bar === BARS - 1;

      // 吉他：全程慢分解（每拍一个音），收束时扫弦
      if (last) {
        strum(gtr, clock, t0, notes, { vel: 70, spread: 0.04, durBeats: 4, rand });
      } else {
        arp(gtr, clock, bar, notes, {
          pattern: section === 'B' ? [0, 2, 1, 3] : [0, 1, 2, 3],
          step: 1,
          vel: section === 'intro' ? 58 : 64,
          durBeats: 2.6,
          rand,
        });
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.95, { vel: 62, gain: 0.55 });
      padChord(pad, clock, t0, [padNotes(c)[1] + 12], last ? 4 : 3.95, { vel: 54, gain: 0.3 });

      if (section === 'intro') continue;

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 84 });
        bassNote(bass, clock, t0, midi(c.bass), 4, { vel: 88 });
        continue;
      }

      // 贝斯：长音为主，偶尔加一个经过音
      const b = midi(c.bass);
      bassNote(bass, clock, t0, b, 2.6, { vel: 88 });
      if (bar % 2 === 1) {
        bassNote(bass, clock, clock.beat(bar * 4 + 3), b + 7, 0.9, { vel: 70 });
      } else {
        bassNote(bass, clock, clock.beat(bar * 4 + 3), b, 0.9, { vel: 74 });
      }

      drumBar(drumStem, clock, bar, GROOVES.sparse, { vel: section === 'B' ? 84 : 78, rand });
      if (bar === 12) drumHit(drumStem, clock, t0, 'crash2', { vel: 70 });
    }

    melody(bell, clock, MELODY_B, { preset: 'bell', vel: 76, legato: 0.96 });
    melody(bell, clock, MELODY_END, { preset: 'bell', vel: 70, legato: 0.96 });
  },
};
