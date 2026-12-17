// 大赛主题：C 大调、100 bpm，开场吊镲 + 进行曲鼓，铺底更宽，主音旋律在高音区。
// 结构：前奏 4 → A 8 → B 8（主旋律）→ A' 8，28 小节 ≈ 69 秒。

import { Clock, midi, chord, mulberry32 } from '../lib/score.mjs';
import { guitar, drums } from '../lib/instruments.mjs';
import { GROOVES, FILLS, drumBar, drumHit, arp, strum, bassNote, padChord, melody } from '../lib/arrange.mjs';

const bpm = 100;
const clock = new Clock(bpm);
const BARS = 28;

const CHORDS = {
  C: { root: 'C3', quality: 'maj', bass: 'C2' },
  G: { root: 'G2', quality: 'maj', bass: 'G1' },
  Am: { root: 'A2', quality: 'min', bass: 'A1' },
  F: { root: 'F2', quality: 'maj', bass: 'F2' },
  Em: { root: 'E2', quality: 'min', bass: 'E1' },
};

const PROGRESSION = [
  'C', 'G', 'Am', 'F', // 前奏 0-3
  'C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F', // A 4-11
  'F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C', // B 12-19
  'C', 'G', 'Am', 'F', 'C', 'G', 'C', 'C', // A' 20-27
];

const arpNotes = (c) => {
  const r = midi(c.root);
  const third = c.quality === 'min' ? 3 : 4;
  return [r, r + 7, r + 12, r + 12 + third];
};
const padNotes = (c) => chord(c.root, c.quality).map((n) => n + 12);

const MELODY_B = [
  [12, 0, 'A5', 2], [12, 2, 'C6', 2],
  [13, 0, 'B5', 2], [13, 2, 'D6', 2],
  [14, 0, 'E6', 3], [14, 3, 'B5', 1],
  [15, 0, 'C6', 2], [15, 2, 'A5', 2],
  [16, 0, 'F5', 1], [16, 1, 'A5', 1], [16, 2, 'C6', 2],
  [17, 0, 'D6', 2], [17, 2, 'B5', 2],
  [18, 0, 'C6', 4],
  [19, 0, 'G5', 4],
];

const MELODY_A2 = [
  [20, 0, 'E5', 2], [20, 2, 'G5', 2],
  [21, 0, 'D5', 2], [21, 2, 'G5', 2],
  [22, 0, 'C5', 2], [22, 2, 'E5', 2],
  [23, 0, 'F5', 2], [23, 2, 'A5', 2],
  [24, 0, 'G5', 1], [24, 1, 'C6', 1], [24, 2, 'E6', 2],
  [25, 0, 'D6', 2], [25, 2, 'B5', 2],
  [26, 0, 'C6', 4],
  [27, 0, 'C5', 4],
];

export default {
  name: 'final-theme',
  title: '大赛主题 · 开阔',
  bpm,
  durationSec: clock.bars(BARS) + 2.2,
  bitrate: 120000,
  master: { masterGainDb: -1.1 },
  build(mix) {
    mix.addInstrument('guitar', guitar());
    mix.addInstrument('drums', drums());

    const drumStem = mix.stem('drums', { gainDb: 3, limitDb: -6, reverbSend: 0.14, highpass: 40 });
    const gtr = mix.stem('guitar', { gainDb: 5, reverbSend: 0.2, highpass: 90, pan: -0.12 });
    const bass = mix.stem('bass', { gainDb: -8, reverbSend: 0, highpass: 35 });
    const pad = mix.stem('pad', { gainDb: -10, reverbSend: 0.4, highpass: 150 });
    const arpStem = mix.stem('arp', { gainDb: -3, reverbSend: 0.25, highpass: 250, pan: 0.2 });
    const lead = mix.stem('lead', { gainDb: -10, reverbSend: 0.3, highpass: 200 });

    const rand = mulberry32(10004);

    for (let bar = 0; bar < BARS; bar++) {
      const c = CHORDS[PROGRESSION[bar]];
      const t0 = clock.bar(bar);
      const notes = arpNotes(c);
      const section = bar < 4 ? 'intro' : bar < 12 ? 'A' : bar < 20 ? 'B' : 'A2';
      const last = bar === BARS - 1;

      // 吉他：前奏与 B 段扫弦，A 段分解
      if (last) {
        strum(gtr, clock, t0, notes, { vel: 78, spread: 0.035, durBeats: 4, rand });
      } else if (section === 'intro') {
        strum(gtr, clock, t0, notes, { vel: 76, durBeats: 2, rand });
        strum(gtr, clock, clock.beat(bar * 4 + 2), notes, { vel: 68, durBeats: 2, rand });
      } else if (section === 'B') {
        strum(gtr, clock, t0, notes, { vel: 74, durBeats: 1.6, rand });
        strum(gtr, clock, clock.beat(bar * 4 + 2), notes, { vel: 66, up: true, durBeats: 1.6, rand });
      } else {
        arp(gtr, clock, bar, notes, { pattern: [0, 1, 2, 3, 2, 1, 2, 1], vel: 70, durBeats: 1.4, rand });
      }

      padChord(pad, clock, t0, padNotes(c), last ? 4 : 3.9, { vel: 66, gain: 0.55 });
      padChord(pad, clock, t0, [padNotes(c)[0] + 12], last ? 4 : 3.9, { vel: 58, gain: 0.35 });

      if (section === 'A' || section === 'A2') {
        const tones = chord(c.root, c.quality).map((n) => n + 12);
        for (let i = 0; i < 8; i++) {
          arpStem.synth('arp', {
            note: tones[[0, 1, 2, 1][i % 4] % tones.length] + (i >= 4 ? 12 : 0),
            vel: i % 4 === 0 ? 74 : 56,
            start: clock.beat(bar * 4 + i * 0.5),
            dur: clock.beats(0.45),
            gain: 0.6,
          });
        }
      }

      if (last) {
        drumHit(drumStem, clock, t0, 'kick', { vel: 100 });
        drumHit(drumStem, clock, t0, 'crash1', { vel: 92 });
        bassNote(bass, clock, t0, midi(c.bass), 4, { vel: 94 });
        continue;
      }

      // 贝斯
      const b = midi(c.bass);
      if (section === 'intro') {
        bassNote(bass, clock, t0, b, 1.9, { vel: 90 });
        bassNote(bass, clock, clock.beat(bar * 4 + 2), b, 1.8, { vel: 84 });
      } else {
        for (let i = 0; i < 8; i++) {
          bassNote(bass, clock, clock.beat(bar * 4 + i * 0.5), b + (i === 7 ? 7 : 0), 0.45, {
            vel: i % 2 === 0 ? 90 : 70,
          });
        }
      }

      // 鼓：前奏进行曲，A/A' 推进，B 段半速给旋律让位
      const groove = section === 'intro' ? GROOVES.march : section === 'B' ? GROOVES.half : GROOVES.driveOpen;
      const vel = section === 'B' ? 96 : 98;
      if (bar === 11 || bar === 19) {
        drumBar(drumStem, clock, bar, { ...groove, ...FILLS.tomRun }, { vel, rand });
      } else if (bar === 3) {
        drumBar(drumStem, clock, bar, { ...groove, ...FILLS.buildUp }, { vel, rand });
      } else {
        drumBar(drumStem, clock, bar, groove, { vel, rand });
      }
      if (bar === 0 || bar === 4 || bar === 12 || bar === 20) {
        drumHit(drumStem, clock, t0, bar % 8 === 0 ? 'crash1' : 'crash2', { vel: 90 });
      }
    }

    melody(lead, clock, MELODY_B, { preset: 'lead', vel: 90 });
    melody(lead, clock, MELODY_A2, { preset: 'lead', vel: 86 });
  },
};
