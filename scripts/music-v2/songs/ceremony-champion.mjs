// 夺冠曲：D 大调、108 bpm，胜利感最强的一首。满鼓 + 明亮主音 + 上行旋律。8 小节 ≈ 19 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 108;
const clock = new Clock(bpm);
const BARS = 8;

const CHORDS = {
  D: { root: 'D3', quality: 'maj', bass: 'D2' },
  G: { root: 'G2', quality: 'maj', bass: 'G1' },
  A: { root: 'A2', quality: 'maj', bass: 'A1' },
  Bm: { root: 'B2', quality: 'min', bass: 'B1' },
};

const PROGRESSION = ['D', 'G', 'A', 'D', 'Bm', 'G', 'A', 'D'];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const STRUM = [
  { beat: 0, up: false, vel: 84 },
  { beat: 1, up: false, vel: 66 },
  { beat: 1.5, up: true, vel: 58 },
  { beat: 2, up: false, vel: 78 },
  { beat: 2.5, up: true, vel: 58 },
  { beat: 3, up: false, vel: 70 },
  { beat: 3.5, up: true, vel: 56 },
];

const MELODY = [
  [0, 0, 'D5', 1], [0, 1, 'F#5', 1], [0, 2, 'A5', 2],
  [1, 0, 'B5', 2], [1, 2, 'G5', 2],
  [2, 0, 'A5', 1], [2, 1, 'C#6', 1], [2, 2, 'E6', 2],
  [3, 0, 'D6', 4],
  [4, 0, 'F#6', 2], [4, 2, 'D6', 2],
  [5, 0, 'B5', 2], [5, 2, 'D6', 2],
  [6, 0, 'C#6', 2], [6, 2, 'E6', 2],
  [7, 0, 'D6', 4],
];

export default {
  name: 'ceremony-champion',
  title: '夺冠 · 胜利',
  bpm,
  durationSec: clock.bars(BARS) + 1.5,
  bitrate: 128000,
  master: { masterGainDb: -3.6 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 3, limitDb: -6, reverbSend: 0.14, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 3, reverbSend: 0.18, highpass: 90, pan: -0.1 });
    const bass = mix.stem('bass', { gainDb: -8, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -10, reverbSend: 0.35, highpass: 150 });
    const arpStem = mix.stem('arp', { gainDb: -2, reverbSend: 0.25, highpass: 250, pan: 0.2 });
    const lead = mix.stem('lead', { gainDb: -9, reverbSend: 0.28, highpass: 200 });
    const bell = mix.stem('bell', { gainDb: -6, reverbSend: 0.3, highpass: 250 });

    const rand = mulberry32(10808);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const last = bar === BARS - 1;

      if (last) {
        strum(gtr, clock, t0, notes, { vel: 84, spread: 0.03, durBeats: 4, rand });
      } else {
        for (const s of STRUM) {
          const voicing = s.up ? [notes[1], notes[2], notes[3]] : notes;
          strum(gtr, clock, clock.beat(bar * 4 + s.beat), voicing, {
            vel: s.vel,
            up: s.up,
            durBeats: 0.9,
            rand,
          });
        }
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.95, { vel: 68, gain: 0.55 });

      const tones = chord(c.root, c.quality).map((n) => n + 12);
      for (let i = 0; i < 8; i++) {
        arpStem.synth('arp', {
          note: tones[[0, 1, 2, 1][i % 4] % tones.length] + (i >= 4 ? 12 : 0),
          vel: i % 4 === 0 ? 76 : 58,
          start: clock.beat(bar * 4 + i * 0.5),
          dur: clock.beats(0.45),
          gain: 0.6,
        });
      }

      const b = midi(c.bass);
      if (last) {
        bassNote(bass, clock, t0, b, 4, { vel: 96 });
        drumHit(drumStem, clock, t0, 'kick', { vel: 106 });
        drumHit(drumStem, clock, t0, 'crash1', { vel: 98 });
        drumHit(drumStem, clock, t0, 'crash2', { vel: 90 });
        continue;
      }
      for (let i = 0; i < 8; i++) {
        bassNote(bass, clock, clock.beat(bar * 4 + i * 0.5), b + (i === 7 ? 7 : 0), 0.45, {
          vel: i % 2 === 0 ? 92 : 72,
        });
      }

      const groove = bar === 3 || bar === 6 ? { ...GROOVES.driveOpen, ...FILLS.snareRoll } : GROOVES.driveOpen;
      drumBar(drumStem, clock, bar, groove, { vel: 100, rand });
      if (bar === 0 || bar === 4) drumHit(drumStem, clock, t0, 'crash1', { vel: 96 });
    }

    melody(lead, clock, MELODY, { preset: 'lead', vel: 94 });
    melody(bell, clock, MELODY.map(([bar, beat, note, len]) => [bar, beat, midi(note) + 12, len]), {
      preset: 'bell',
      vel: 62,
      legato: 0.9,
    });
  },
};
