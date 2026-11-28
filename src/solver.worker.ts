// ソルバーを画面とは別のスレッドで動かす（重い面のヒントや詰み判定で画面を止めない）。
import { parseRows } from './engine.ts';
import { hintFrom, solve } from './solver.ts';

export type SolverReq =
  | { id: number; kind: 'hint'; rows: string[]; player: number; boxes: number[]; maxNodes: number }
  | { id: number; kind: 'check'; rows: string[]; player: number; boxes: number[]; maxNodes: number };

export type SolverRes = { id: number; kind: 'hint'; r: ReturnType<typeof hintFrom> } | { id: number; kind: 'check'; solvable: boolean; capped: boolean };

const post = (m: SolverRes): void => (self as unknown as { postMessage(m: SolverRes): void }).postMessage(m);

self.onmessage = (ev: MessageEvent<SolverReq>): void => {
  const m = ev.data;
  const b = parseRows(m.rows);
  if (m.kind === 'hint') post({ id: m.id, kind: 'hint', r: hintFrom(b, m.player, m.boxes, m.maxNodes) });
  else {
    const s = solve(b, { player: m.player, boxes: m.boxes, maxNodes: m.maxNodes });
    post({ id: m.id, kind: 'check', solvable: s.ok, capped: s.capped });
  }
};
