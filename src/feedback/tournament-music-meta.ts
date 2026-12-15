import type { AmbientMusicScene } from './ambient-music';

export type TournamentMusicTone = 'slate' | 'amber' | 'violet' | 'orange' | 'cyan' | 'rose' | 'emerald';

export interface TournamentMusicMeta {
  label: string;
  tone: TournamentMusicTone;
}

export const TOURNAMENT_MUSIC_META: Readonly<Record<AmbientMusicScene, TournamentMusicMeta>> = {
  // The bed is the only scene with no competition attached, so it takes the
  // neutral tone rather than borrowing a cup's colour.
  league_season: { label: '联赛赛季床', tone: 'slate' },
  league_cup: { label: '联赛杯主题', tone: 'amber' },
  super_cup: { label: '超级杯主题', tone: 'violet' },
  mainland_cup: { label: '大陆杯主题', tone: 'orange' },
  southern_cup: { label: '南洲杯主题', tone: 'cyan' },
  eastern_cup: { label: '东洲杯主题', tone: 'rose' },
  world_cup: { label: '世界杯主题', tone: 'emerald' },
  world_cup_final: { label: '世界杯决赛主题', tone: 'emerald' },
  world_cup_champion: { label: '世界杯冠军主题', tone: 'emerald' },
  // Ceremony cues are only ever an override, so their labels are read by the
  // now-playing bar while a page of the annual is on screen.
  season_opening: { label: '赛季开幕典礼', tone: 'amber' },
  season_closing: { label: '赛季封盘典礼', tone: 'amber' },
  world_cup_opening: { label: '环球冠军杯开幕典礼', tone: 'emerald' },
  world_cup_closing: { label: '环球冠军杯闭幕典礼', tone: 'emerald' },
};
