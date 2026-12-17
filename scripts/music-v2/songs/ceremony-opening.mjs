// 开幕典礼曲：D 大调、100 bpm，号角式上行旋律，进行曲鼓 + 吊镲开场。8 小节 ≈ 21 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 100;
const clock = new Clock(bpm);
const BARS = 8;

const CHORDS = {
  D: { root: 'D3', quality: 'maj', bass: 'D2' },
  A: { root: 'A2', quality: 'maj', bass: 'A1' },
  Bm: { root: 'B2', quality: 'min', bass: 'B1' },
  G: { root: 'G2', quality: 'maj', bass: 'G1' },
};

const PROGRESSION = ['D', 'A', 'Bm', 'G', 'D', 'A', 'D', 'D'];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const MELODY = [
  [0, 0, 'D5', 1], [0, 1, 'F#5', 1], [0, 2, 'A5', 2],
  [1, 0, 'A5', 1], [1, 1, 'B5', 1], [1, 2, 'A5', 2],
  [2, 0, 'D6', 2], [2, 2, 'B5', 2],
  [3, 0, 'G5', 1], [3, 1, 'B5', 1], [3, 2, 'D6', 2],
  [4, 0, 'F#6', 2], [4, 2, 'D6', 2],
  [5, 0, 'E6', 2], [5, 2, 'C#6', 2],
  [6, 0, 'D6', 4],
  [7, 0, 'D6', 4],
];

export default {
  name: 'ceremony-opening',
  title: '开幕典礼 · 号角',
  bpm,
  durationSec: clock.bars(BARS) + 1.5,
  bitrate: 128000,
  master: { masterGainDb: -2.5 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 3, limitDb: -6, reverbSend: 0.16, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 5, reverbSend: 0.2, highpass: 90, pan: -0.1 });
    const bass = mix.stem('bass', { gainDb: -8, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -10, reverbSend: 0.35, highpass: 150 });
    const lead = mix.stem('lead', { gainDb: -9, reverbSend: 0.3, highpass: 200 });
    const bell = mix.stem('bell', { gainDb: -7, reverbSend: 0.3, highpass: 250 });

    const rand = mulberry32(10006);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const last = bar === BARS - 1;

      // 吉他：二分扫弦，庄重
      strum(gtr, clock, t0, notes, { vel: 80, durBeats: last ? 4 : 2, rand });
      if (!last) {
        strum(gtr, clock, clock.beat(bar * 4 + 2), notes, { vel: 72, durBeats: 2, rand });
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.95, { vel: 68, gain: 0.55 });

      bassNote(bass, clock, t0, midi(c.bass), last ? 4 : 1.9, { vel: 92 });
      if (!last) bassNote(bass, clock, clock.beat(bar * 4 + 2), midi(c.bass), 1.8, { vel: 86 });

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 104 });
        drumHit(drumStem, clock, t0, 'crash1', { vel: 96 });
        drumHit(drumStem, clock, t0, 'crash2', { vel: 88 });
        continue;
      }

      const groove = bar === 3 || bar === 7 ? { ...GROOVES.march, ...FILLS.snareRoll } : GROOVES.march;
      drumBar(drumStem, clock, bar, groove, { vel: 100, rand });
      if (bar === 0 || bar === 4) drumHit(drumStem, clock, t0, 'crash1', { vel: 94 });
    }

    melody(lead, clock, MELODY, { preset: 'lead', vel: 92 });
    melody(bell, clock, MELODY.map(([bar, beat, note, len]) => [bar, beat, midi(note) + 12, len]), {
      preset: 'bell',
      vel: 60,
      legato: 0.9,
    });
  },
};
