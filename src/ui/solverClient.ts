// ソルバー（ヒント・詰み判定）を Web Worker で動かす窓口。Worker が使えない環境では、同じ計算を
// setTimeout の後でメインスレッドで行う（同期フォールバック。重い面では画面が止まる）。
// 古い依頼が走っているあいだに新しい依頼が来たら、古いほうは捨てる（Worker を作り直して計算ごと止める）。
import { type Board, parseRows } from '../engine.ts';
import { hintFrom, solve } from '../solver.ts';
import type { SolverReq, SolverRes } from '../solver.worker.ts';

export type HintResult = ReturnType<typeof hintFrom>;
export interface CheckResult {
  solvable: boolean;
  capped: boolean;
}

type Kind = 'hint' | 'check';

export class SolverClient {
  private workers: Partial<Record<Kind, Worker | null>> = {};
  private failed = false;
  private seq = 0;
  private last: Record<Kind, number> = { hint: 0, check: 0 };
  private waiting: Partial<Record<Kind, (r: SolverRes | null) => void>> = {};
  private readonly rows: string[];
  private readonly board: Board;

  constructor(rows: string[]) {
    this.rows = rows;
    this.board = parseRows(rows);
  }

  private spawn(kind: Kind): Worker | null {
    if (this.failed) return null;
    try {
      const w = new Worker(new URL('../solver.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<SolverRes>) => {
        const res = ev.data;
        if (res.id !== this.last[kind]) return;
        const done = this.waiting[kind];
        this.waiting[kind] = undefined;
        done?.(res);
      };
      w.onerror = () => {
        this.failed = true;
        w.terminate();
        this.workers[kind] = null;
        // 待っている依頼は null で返し、呼び出し側が同期で解き直す
        const done = this.waiting[kind];
        this.waiting[kind] = undefined;
        done?.(null);
      };
      return w;
    } catch {
      this.failed = true;
      return null;
    }
  }

  /** 同じ種類の古い依頼を捨てて、新しい依頼を投げる。null = Worker が使えない。 */
  private run(kind: Kind, req: Omit<SolverReq, 'id' | 'kind'>): { id: number; p: Promise<SolverRes | null> } {
    const id = ++this.seq;
    const old = this.waiting[kind];
    if (old) {
      // 計算中の Worker ごと止める
      this.workers[kind]?.terminate();
      this.workers[kind] = null;
      this.waiting[kind] = undefined;
      old(null);
    }
    this.last[kind] = id;
    let w = this.workers[kind];
    if (!w) {
      w = this.spawn(kind);
      this.workers[kind] = w;
    }
    if (!w) return { id, p: Promise.resolve(null) };
    const p = new Promise<SolverRes | null>((resolve) => {
      this.waiting[kind] = resolve;
    });
    w.postMessage({ ...req, id, kind } as SolverReq);
    return { id, p };
  }

  /** ヒント。古い依頼に取って代わられたら 'cancelled'。 */
  async hint(player: number, boxes: number[], maxNodes = 300000): Promise<HintResult | 'cancelled'> {
    const { id, p } = this.run('hint', { rows: this.rows, player, boxes, maxNodes } as never);
    const res = await p;
    if (id !== this.last.hint) return 'cancelled';
    if (res && res.kind === 'hint') return res.r;
    if (!this.failed) return 'cancelled';
    return this.fallback(() => hintFrom(this.board, player, boxes, maxNodes), id, 'hint');
  }

  /** 詰み判定（上限つき）。 */
  async check(player: number, boxes: number[], maxNodes = 40000): Promise<CheckResult | 'cancelled'> {
    const { id, p } = this.run('check', { rows: this.rows, player, boxes, maxNodes } as never);
    const res = await p;
    if (id !== this.last.check) return 'cancelled';
    if (res && res.kind === 'check') return { solvable: res.solvable, capped: res.capped };
    if (!this.failed) return 'cancelled';
    return this.fallback(
      () => {
        const s = solve(this.board, { player, boxes, maxNodes });
        return { solvable: s.ok, capped: s.capped };
      },
      id,
      'check',
    );
  }

  private fallback<T>(fn: () => T, id: number, kind: Kind): Promise<T | 'cancelled'> {
    return new Promise((resolve) => {
      window.setTimeout(() => resolve(id === this.last[kind] ? fn() : 'cancelled'), 30);
    });
  }

  /** 計算中の依頼を捨てる（盤が動いたとき）。 */
  cancel(kind: Kind): void {
    const old = this.waiting[kind];
    this.last[kind] = ++this.seq;
    if (old) {
      this.workers[kind]?.terminate();
      this.workers[kind] = null;
      this.waiting[kind] = undefined;
      old(null);
    }
  }

  dispose(): void {
    this.cancel('hint');
    this.cancel('check');
    for (const k of ['hint', 'check'] as Kind[]) {
      this.workers[k]?.terminate();
      this.workers[k] = null;
    }
  }
}
