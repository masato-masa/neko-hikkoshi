import data from './levels.json';
import { type Board, parseRows } from './engine.ts';

export interface LevelDef {
  id: string;
  rows: string[];
  /** 最少の押し数（★3 の基準） */
  par: number;
  /** 最少の押し数のうちの最少の歩数（参考。評価には使わない） */
  steps: number;
  seed: number;
}
export interface WorldDef {
  id: string;
  name: string;
  trick: string;
  levels: LevelDef[];
}

export const WORLDS: WorldDef[] = data.map((w, i) => ({ id: `W${i + 1}`, name: w.name, trick: w.trick, levels: w.levels }));
export const ALL_LEVELS: LevelDef[] = WORLDS.flatMap((w) => w.levels);
export const getLevel = (id: string): LevelDef | undefined => ALL_LEVELS.find((l) => l.id === id);
export const boardOf = (l: LevelDef): Board => parseRows(l.rows);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
