// 赛季床 B：A 小调、96 bpm，吉他扫弦为主（与 A 的分解和弦区分），合成器琶音 + 主音旋律。
// 结构：前奏 2 → A 8 → B 8 → A' 8，26 小节 ≈ 67 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 96;
const clock = new Clock(bpm);
const BARS = 26;

const CHORDS = {
  Am: { root: 'A2', quality: 'min', bass: 'A1' },
  F: { root: 'F2', quality: 'maj', bass: 'F2' },
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  G: { root: 'G2', quality: 'maj', bass: 'G1' },
  E: { root: 'E2', quality: 'maj', bass: 'E1' },
};

const PROGRESSION = [
  'Am', 'F', // 前奏 0-1
  'Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', // A 2-9
  'F', 'G', 'Am', 'Am', 'F', 'G', 'E', 'E', // B 10-17
  'Am', 'F', 'C', 'G', 'Am', 'F', 'Am', 'Am', // A' 18-25
];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const STRUM = [
  { beat: 0, up: false, vel: 80 },
  { beat: 1, up: false, vel: 62 },
  { beat: 1.5, up: true, vel: 54 },
  { beat: 2, up: false, vel: 74 },
  { beat: 2.5, up: true, vel: 54 },
  { beat: 3, up: false, vel: 66 },
  { beat: 3.5, up: true, vel: 52 },
];

const MELODY_B = [
  [10, 0, 'A4', 2], [10, 2, 'C5', 2],
  [11, 0, 'B4', 2], [11, 2, 'D5', 2],
  [12, 0, 'E5', 3], [12, 3, 'C5', 1],
  [13, 0, 'D5', 1], [13, 1, 'C5', 1], [13, 2, 'A4', 2],
  [14, 0, 'F5', 2], [14, 2, 'E5', 1], [14, 3, 'C5', 1],
  [15, 0, 'D5', 2], [15, 2, 'B4', 2],
  [16, 0, 'E5', 2], [16, 2, 'G#5', 2],
  [17, 0, 'B4', 4],
];

const MELODY_A2 = [
  [18, 0, 'E5', 2], [18, 2, 'A4', 2],
  [19, 0, 'C5', 2], [19, 2, 'A4', 2],
  [20, 0, 'G4', 1], [20, 1, 'C5', 1], [20, 2, 'E5', 2],
  [21, 0, 'D5', 3], [21, 3, 'B4', 1],
  [22, 0, 'C5', 2], [22, 2, 'E5', 2],
  [23, 0, 'A5', 2], [23, 2, 'F5', 2],
  [24, 0, 'E5', 4],
  [25, 0, 'A4', 4],
];

export default {
  name: 'bed-b',
  title: '赛季床 B · 扫弦与琶音',
  bpm,
  durationSec: clock.bars(BARS) + 2.0,
  bitrate: 120000,
  master: { masterGainDb: -1.0 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 2, limitDb: -6, reverbSend: 0.12, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 5, reverbSend: 0.2, highpass: 90, pan: -0.1 });
    const bass = mix.stem('bass', { gainDb: -9, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -12, reverbSend: 0.35, highpass: 150 });
    const arpStem = mix.stem('arp', { gainDb: -3, reverbSend: 0.25, highpass: 250, pan: 0.2 });
    const lead = mix.stem('lead', { gainDb: -11, reverbSend: 0.28, highpass: 200 });

    const rand = mulberry32(9602);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const section = bar < 2 ? 'intro' : bar < 10 ? 'A' : bar < 18 ? 'B' : 'A2';
      const last = bar >= BARS - 2;

      // 吉他：A 段扫弦，B 段分解，A' 回到扫弦
      if (last) {
        strum(gtr, clock, t0, notes, { vel: 72, spread: 0.03, durBeats: 4, rand });
      } else if (section === 'B') {
        arp(gtr, clock, bar, notes, { pattern: [0, 1, 2, 3, 2, 3, 1, 2], vel: 68, durBeats: 1.5, rand });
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

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.9, { vel: 64, gain: 0.5 });

      // 合成器琶音：A 段八分，B 段十六分
      if (section !== 'intro') {
        const tones = chord(c.root, c.quality).map((n) => n + 12);
        const step = section === 'B' ? 0.25 : 0.5;
        const count = section === 'B' ? 16 : 8;
        for (let i = 0; i < count; i++) {
          arpStem.synth('arp', {
            note: tones[[0, 1, 2, 1][i % 4] % tones.length] + (i % 8 >= 4 ? 12 : 0),
            vel: i % 4 === 0 ? 78 : 60,
            start: clock.beat(bar * 4 + i * step),
            dur: clock.beats(step * 0.9),
            gain: 0.6,
          });
        }
      }

      if (section === 'intro') continue;

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 94 });
        if (bar === BARS - 2) drumHit(drumStem, clock, t0, 'crash1', { vel: 84 });
        bassNote(bass, clock, t0, midi(c.bass), 4, { vel: 90 });
        continue;
      }

      // 贝斯：根音 + 五度经过音
      bassNote(bass, clock, t0, midi(c.bass), 1.4, { vel: 92 });
      bassNote(bass, clock, clock.beat(bar * 4 + 1.5), midi(c.bass) + 7, 0.5, { vel: 74 });
      bassNote(bass, clock, clock.beat(bar * 4 + 2), midi(c.bass), 1.2, { vel: 86 });
      bassNote(bass, clock, clock.beat(bar * 4 + 3.5), midi(c.bass) + 7, 0.5, { vel: 70 });

      const groove = { ...GROOVES.bed, snare: [1, 3] };
      delete groove.sideStick;
      const vel = section === 'B' ? 98 : 90;
      if (bar === 9 || bar === 17) {
        drumBar(drumStem, clock, bar, { ...groove, ...FILLS.snareRoll }, { vel, rand });
      } else {
        drumBar(drumStem, clock, bar, groove, { vel, rand });
      }
      if (bar === 2 || bar === 10 || bar === 18) {
        drumHit(drumStem, clock, t0, bar === 10 ? 'crash1' : 'crash2', { vel: 84 });
      }
    }

    melody(lead, clock, MELODY_B, { preset: 'lead', vel: 86 });
    melody(lead, clock, MELODY_A2, { preset: 'lead', vel: 80 });
  },
};
