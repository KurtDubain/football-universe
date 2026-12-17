// 闭幕典礼曲：F 大调、92 bpm，温暖收束，钟琴旋律 + 轻鼓。8 小节 ≈ 22 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 92;
const clock = new Clock(bpm);
const BARS = 8;

const CHORDS = {
  F: { root: 'F2', quality: 'maj', bass: 'F2' },
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  Bb: { root: 'Bb2', quality: 'maj', bass: 'Bb1' },
};

const PROGRESSION = ['F', 'C', 'Bb', 'C', 'F', 'C', 'F', 'F'];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const MELODY = [
  [0, 0, 'A5', 2], [0, 2, 'F5', 2],
  [1, 0, 'G5', 2], [1, 2, 'E5', 2],
  [2, 0, 'D5', 2], [2, 2, 'F5', 2],
  [3, 0, 'E5', 2], [3, 2, 'C5', 2],
  [4, 0, 'F5', 2], [4, 2, 'A5', 2],
  [5, 0, 'G5', 2], [5, 2, 'C6', 2],
  [6, 0, 'F5', 4],
  [7, 0, 'F5', 4],
];

export default {
  name: 'ceremony-closing',
  title: '闭幕典礼 · 收束',
  bpm,
  durationSec: clock.bars(BARS) + 1.5,
  bitrate: 128000,
  master: { masterGainDb: 0.6 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 1, limitDb: -8, reverbSend: 0.18, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 6, reverbSend: 0.25, highpass: 90, pan: -0.1 });
    const bass = mix.stem('bass', { gainDb: -9, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -10, reverbSend: 0.4, highpass: 150 });
    const bell = mix.stem('bell', { gainDb: -8, reverbSend: 0.35, highpass: 200 });

    const rand = mulberry32(9207);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const last = bar === BARS - 1;

      if (last) {
        strum(gtr, clock, t0, notes, { vel: 74, spread: 0.035, durBeats: 4, rand });
      } else {
        arp(gtr, clock, bar, notes, { pattern: [0, 1, 2, 3, 2, 1, 2, 1], vel: 68, durBeats: 1.8, rand });
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.95, { vel: 66, gain: 0.55 });

      bassNote(bass, clock, t0, midi(c.bass), last ? 4 : 1.8, { vel: 90 });
      if (!last) bassNote(bass, clock, clock.beat(bar * 4 + 2.5), midi(c.bass), 1.3, { vel: 76 });

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 92 });
        drumHit(drumStem, clock, t0, 'crash2', { vel: 82 });
        continue;
      }

      const groove = bar === 3 ? { ...GROOVES.bed, ...FILLS.buildUp } : GROOVES.bed;
      drumBar(drumStem, clock, bar, groove, { vel: 88, rand });
      if (bar === 0 || bar === 4) drumHit(drumStem, clock, t0, 'crash2', { vel: 78 });
    }

    melody(bell, clock, MELODY, { preset: 'bell', vel: 82, legato: 0.95 });
  },
};
