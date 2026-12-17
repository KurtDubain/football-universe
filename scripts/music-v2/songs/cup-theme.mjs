// 杯赛主题：E 小调、118 bpm，推进感最强的一首。鼓组切分 + 十六分踩镲，
// 吉他快速分解，贝斯八分律动，主旋律由主音与钟琴叠加。
// 结构：前奏 4 → A 8 → B 8 → A' 8 → 尾奏 2，30 小节 ≈ 63 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 118;
const clock = new Clock(bpm);
const BARS = 30;

const CHORDS = {
  Em: { root: 'E2', quality: 'min', bass: 'E1' },
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  G: { root: 'G2', quality: 'maj', bass: 'G1' },
  D: { root: 'D3', quality: 'maj', bass: 'D2' },
  B: { root: 'B2', quality: 'maj', bass: 'B1' },
};

const PROGRESSION = [
  'Em', 'C', 'G', 'D', // 前奏 0-3
  'Em', 'C', 'G', 'D', 'Em', 'C', 'G', 'D', // A 4-11
  'C', 'D', 'Em', 'Em', 'C', 'D', 'B', 'B', // B 12-19
  'Em', 'C', 'G', 'D', 'Em', 'C', 'G', 'D', // A' 20-27
  'Em', 'Em', // 尾奏 28-29
];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const MELODY_B = [
  [12, 0, 'E5', 2], [12, 2, 'G5', 2],
  [13, 0, 'F#5', 2], [13, 2, 'A5', 2],
  [14, 0, 'B5', 3], [14, 3, 'G5', 1],
  [15, 0, 'E5', 2], [15, 2, 'G5', 2],
  [16, 0, 'C5', 1], [16, 1, 'E5', 1], [16, 2, 'G5', 2],
  [17, 0, 'A5', 2], [17, 2, 'F#5', 2],
  [18, 0, 'D#5', 2], [18, 2, 'F#5', 2],
  [19, 0, 'B4', 4],
];

const MELODY_A2 = [
  [20, 0, 'G5', 2], [20, 2, 'B5', 2],
  [21, 0, 'C6', 2], [21, 2, 'G5', 2],
  [22, 0, 'D5', 1], [22, 1, 'G5', 1], [22, 2, 'B5', 2],
  [23, 0, 'A5', 3], [23, 3, 'F#5', 1],
  [24, 0, 'E5', 2], [24, 2, 'G5', 2],
  [25, 0, 'E5', 2], [25, 2, 'C5', 2],
  [26, 0, 'D5', 2], [26, 2, 'B4', 2],
  [27, 0, 'D5', 4],
  [28, 0, 'E5', 4],
];

export default {
  name: 'cup-theme',
  title: '杯赛主题 · 推进',
  bpm,
  durationSec: clock.bars(BARS) + 2.0,
  bitrate: 120000,
  master: { masterGainDb: -1.7 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 3, limitDb: -6, reverbSend: 0.1, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 5, reverbSend: 0.18, highpass: 90, pan: -0.14 });
    const bass = mix.stem('bass', { gainDb: -8, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -13, reverbSend: 0.3, highpass: 150 });
    const arpStem = mix.stem('arp', { gainDb: -2, reverbSend: 0.22, highpass: 250, pan: 0.22 });
    const lead = mix.stem('lead', { gainDb: -10, reverbSend: 0.26, highpass: 200 });
    const bell = mix.stem('bell', { gainDb: -6, reverbSend: 0.3, highpass: 250 });

    const rand = mulberry32(11803);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const section = bar < 4 ? 'intro' : bar < 12 ? 'A' : bar < 20 ? 'B' : bar < 28 ? 'A2' : 'outro';
      const last = bar === BARS - 1;

      // 吉他：全程八分分解，尾奏收成扫弦
      if (last) {
        strum(gtr, clock, t0, notes, { vel: 76, spread: 0.03, durBeats: 4, rand });
      } else {
        arp(gtr, clock, bar, notes, {
          pattern: section === 'B' ? [0, 2, 3, 1, 2, 3, 1, 2] : [0, 1, 2, 3, 2, 1, 2, 1],
          vel: section === 'intro' ? 62 : 70,
          durBeats: 1.2,
          rand,
        });
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.9, { vel: 62, gain: 0.5 });

      // 合成器琶音：前奏后半段进入
      if (bar >= 2 && !last) {
        const tones = chord(c.root, c.quality).map((n) => n + 12);
        for (let i = 0; i < 8; i++) {
          arpStem.synth('arp', {
            note: tones[[0, 2, 1, 2][i % 4] % tones.length] + (i >= 4 ? 12 : 0),
            vel: i % 4 === 0 ? 76 : 58,
            start: clock.beat(bar * 4 + i * 0.5),
            dur: clock.beats(0.45),
            gain: 0.6,
          });
        }
      }

      if (section === 'intro') {
        bassNote(bass, clock, t0, midi(c.bass), 3.8, { vel: 84 });
        if (bar >= 2) {
          drumBar(drumStem, clock, bar, { closedHat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] }, { vel: 84, rand });
        }
        if (bar === 0) drumHit(drumStem, clock, t0, 'crash1', { vel: 88 });
        continue;
      }

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 98 });
        drumHit(drumStem, clock, t0, 'crash1', { vel: 90 });
        bassNote(bass, clock, t0, midi(c.bass), 4, { vel: 92 });
        continue;
      }

      // 贝斯：八分律动
      const b = midi(c.bass);
      for (let i = 0; i < 8; i++) {
        const beat = i * 0.5;
        const octave = i === 3 || i === 7 ? 12 : 0;
        bassNote(bass, clock, clock.beat(bar * 4 + beat), b + octave, 0.45, {
          vel: i % 2 === 0 ? 90 : 72,
        });
      }

      const groove = section === 'outro' ? GROOVES.driveOpen : GROOVES.drive;
      const vel = section === 'B' ? 100 : 94;
      if (bar === 11 || bar === 19 || bar === 27) {
        drumBar(drumStem, clock, bar, { ...groove, ...FILLS.snareRoll }, { vel, rand });
      } else {
        drumBar(drumStem, clock, bar, groove, { vel, rand });
      }
      if (bar === 4 || bar === 12 || bar === 20) {
        drumHit(drumStem, clock, t0, 'crash1', { vel: 88 });
      }
    }

    melody(lead, clock, MELODY_B, { preset: 'lead', vel: 88 });
    melody(lead, clock, MELODY_A2, { preset: 'lead', vel: 84 });
    // 钟琴叠高八度，给主旋律加一层亮色
    melody(bell, clock, MELODY_B.map(([bar, beat, note, len]) => [bar, beat, midi(note) + 12, len]), {
      preset: 'bell',
      vel: 62,
      legato: 0.9,
    });
  },
};
