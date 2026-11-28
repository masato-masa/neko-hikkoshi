// 箱の押し手のソルバー。「押した数が最少 → 歩数が最少」の順で最短を求める（ダイクストラ）。
// 状態 = 箱の位置の組 + ねこの位置。1 つの辺 = ねこが押す位置まで歩いて 1 回押す。
// デッドロックの枝刈りは、死にマス（どう押してもどの目印にも届かない）と、固着（2 方向とも動かせない箱）。
import { type Board, DX, DY, type Dir } from './engine.ts';

/** 死にマス: そこに箱を置いたら、もうどの目印へも運べないマス（他の箱は無いものとして調べる）。 */
export function deadSquares(b: Board): Uint8Array {
  const alive = new Uint8Array(b.w * b.h);
  const q: number[] = [];
  for (const g of b.goals) {
    alive[g] = 1;
    q.push(g);
  }
  for (let qi = 0; qi < q.length; qi++) {
    const x = q[qi]!;
    const xx = x % b.w;
    const xy = (x / b.w) | 0;
    for (let d = 0; d < 4; d++) {
      const yx = xx - DX[d]!;
      const yy = xy - DY[d]!;
      const px = yx - DX[d]!;
      const py = yy - DY[d]!;
      if (yx < 0 || yy < 0 || yx >= b.w || yy >= b.h || px < 0 || py < 0 || px >= b.w || py >= b.h) continue;
      const y = yy * b.w + yx;
      const p = py * b.w + px;
      if (alive[y] || b.wall[y] || b.wall[p]) continue;
      alive[y] = 1;
      q.push(y);
    }
  }
  const dead = new Uint8Array(b.w * b.h);
  for (let i = 0; i < dead.length; i++) if (!b.wall[i] && !alive[i]) dead[i] = 1;
  return dead;
}

/** 箱 1 個を目印へ運ぶ最少の押し数（他の箱は無いものとして）。届かない = 255。ソルバーの下限見積もりに使う。 */
export function pushDists(b: Board): Uint8Array {
  const d = new Uint8Array(b.w * b.h).fill(255);
  const q: number[] = [];
  for (const g of b.goals) {
    d[g] = 0;
    q.push(g);
  }
  for (let qi = 0; qi < q.length; qi++) {
    const x = q[qi]!;
    const xx = x % b.w;
    const xy = (x / b.w) | 0;
    for (let k = 0; k < 4; k++) {
      const yx = xx - DX[k]!;
      const yy = xy - DY[k]!;
      const px = yx - DX[k]!;
      const py = yy - DY[k]!;
      if (yx < 0 || yy < 0 || yx >= b.w || yy >= b.h || px < 0 || py < 0 || px >= b.w || py >= b.h) continue;
      const y = yy * b.w + yx;
      const p = py * b.w + px;
      if (d[y] !== 255 || b.wall[y] || b.wall[p]) continue;
      d[y] = d[x]! + 1;
      q.push(y);
    }
  }
  return d;
}

/** デッドロック（目印に乗っていない箱が、もう動かせない / 目印へ届かない）かどうか。 */
export function isDeadlock(b: Board, dead: Uint8Array, boxes: number[]): boolean {
  for (const p of boxes) if (dead[p] && !b.goal[p]) return true;
  const occ = new Set(boxes);
  const w = b.w;
  const axisBlocked = (p: number, step: number, visiting: Set<number>): boolean => {
    const a = p - step;
    const c = p + step;
    if (b.wall[a] || b.wall[c]) return true;
    if (dead[a] && dead[c]) return true;
    for (const n of [a, c]) {
      if (!occ.has(n)) continue;
      if (visiting.has(n)) return true;
      if (frozen(n, visiting)) return true;
    }
    return false;
  };
  const frozen = (p: number, visiting: Set<number>): boolean => {
    visiting.add(p);
    const r = axisBlocked(p, 1, visiting) && axisBlocked(p, w, visiting);
    visiting.delete(p);
    return r;
  };
  for (const p of boxes) {
    if (b.goal[p]) continue;
    if (frozen(p, new Set())) return true;
  }
  return false;
}

/** ねこが歩いて行ける範囲（箱と壁は通れない）。距離 -1 = 行けない。 */
export function reach(b: Board, player: number, occ: Uint8Array): Int16Array {
  const dist = new Int16Array(b.w * b.h).fill(-1);
  dist[player] = 0;
  const q = [player];
  for (let qi = 0; qi < q.length; qi++) {
    const p = q[qi]!;
    const x = p % b.w;
    const y = (p / b.w) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) continue;
      const n = ny * b.w + nx;
      if (dist[n]! >= 0 || b.wall[n] || occ[n]) continue;
      dist[n] = dist[p]! + 1;
      q.push(n);
    }
  }
  return dist;
}

export interface PushOpt {
  box: number;
  from: number;
  to: number;
  dir: Dir;
  /** 押す位置（ねこが立つマス）までの歩数 */
  walk: number;
}

/** いまの状態から打てる押し手を全部。 */
export function pushOptions(b: Board, player: number, boxes: number[]): PushOpt[] {
  const occ = new Uint8Array(b.w * b.h);
  for (const p of boxes) occ[p] = 1;
  const dist = reach(b, player, occ);
  const out: PushOpt[] = [];
  boxes.forEach((p, bi) => {
    const x = p % b.w;
    const y = (p / b.w) | 0;
    for (let d = 0; d < 4; d++) {
      const bx = x - DX[d]!;
      const by = y - DY[d]!;
      const tx = x + DX[d]!;
      const ty = y + DY[d]!;
      if (bx < 0 || by < 0 || bx >= b.w || by >= b.h || tx < 0 || ty < 0 || tx >= b.w || ty >= b.h) continue;
      const behind = by * b.w + bx;
      const target = ty * b.w + tx;
      if (dist[behind]! < 0 || b.wall[target] || occ[target]) continue;
      out.push({ box: bi, from: p, to: target, dir: d as Dir, walk: dist[behind]! });
    }
  });
  return out;
}

export interface Solution {
  ok: boolean;
  /** 上限に達して打ち切った（解なしとは限らない） */
  capped: boolean;
  pushes: number;
  steps: number;
  nodes: number;
  /** 押し手の列（箱の位置と向き） */
  pushList: { from: number; dir: Dir }[];
  /** ねこの歩きの全部（1 マスずつの向き。押す一歩を含む） */
  moves: Dir[];
}

const NONE: Solution = { ok: false, capped: false, pushes: -1, steps: -1, nodes: 0, pushList: [], moves: [] };

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number {
    return this.k.length;
  }
  push(key: number, val: number): void {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p]! <= key) break;
      k[i] = k[p]!;
      v[i] = v[p]!;
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const k = this.k;
    const v = this.v;
    const top = v[0]!;
    const lk = k.pop()!;
    const lv = v.pop()!;
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1]! < k[c]!) c++;
        if (k[c]! >= lk) break;
        k[i] = k[c]!;
        v[i] = v[c]!;
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

const KEY_BASE = 128;
const stateKey = (boxes: number[], player: number): number => {
  const s = boxes.slice().sort((a, c) => a - c);
  let k = player;
  for (const p of s) k = k * KEY_BASE + p;
  return k;
};

export interface SolveOpts {
  maxNodes?: number;
  /** false にすると死にマス・固着の枝刈りをしない（枝刈りの検算用） */
  prune?: boolean;
  player?: number;
  boxes?: number[];
}

const PUSH_COST = 100000;

export function solve(b: Board, opts: SolveOpts = {}): Solution {
  const maxNodes = opts.maxNodes ?? 400000;
  const prune = opts.prune ?? true;
  const dead = deadSquares(b);
  const pd = pushDists(b);
  const hOf = (bx: number[]): number => {
    let h = 0;
    for (const p of bx) h += pd[p]!;
    return h;
  };
  const p0 = opts.player ?? b.start;
  const boxes0 = (opts.boxes ?? b.boxes).slice();
  if (boxes0.every((p) => b.goal[p])) return { ...NONE, ok: true, pushes: 0, steps: 0 };
  if (prune && isDeadlock(b, dead, boxes0)) return { ...NONE };

  const nBoxes: number[][] = [boxes0];
  const nPlayer: number[] = [p0];
  const nParent: number[] = [-1];
  const nPush: { from: number; dir: Dir }[] = [{ from: -1, dir: 0 }];
  const best = new Map<number, number>();
  best.set(stateKey(boxes0, p0), 0);
  const nCost: number[] = [0];
  const heap = new Heap();
  const nH: number[] = [hOf(boxes0)];
  heap.push(nH[0]! * PUSH_COST * 1024, 0);
  let nodes = 0;
  let goalNode = -1;
  const occ = new Uint8Array(b.w * b.h);

  while (heap.size) {
    const id = heap.pop();
    const cost = nCost[id]!;
    const boxes = nBoxes[id]!;
    const player = nPlayer[id]!;
    if (best.get(stateKey(boxes, player)) !== cost) continue;
    if (boxes.every((p) => b.goal[p])) {
      goalNode = id;
      break;
    }
    if (++nodes > maxNodes) return { ...NONE, capped: true, nodes };
    occ.fill(0);
    for (const p of boxes) occ[p] = 1;
    const dist = reach(b, player, occ);
    for (let bi = 0; bi < boxes.length; bi++) {
      const p = boxes[bi]!;
      const x = p % b.w;
      const y = (p / b.w) | 0;
      for (let d = 0; d < 4; d++) {
        const bx = x - DX[d]!;
        const by = y - DY[d]!;
        const tx = x + DX[d]!;
        const ty = y + DY[d]!;
        if (bx < 0 || by < 0 || bx >= b.w || by >= b.h || tx < 0 || ty < 0 || tx >= b.w || ty >= b.h) continue;
        const behind = by * b.w + bx;
        const target = ty * b.w + tx;
        if (dist[behind]! < 0 || b.wall[target] || occ[target]) continue;
        if (prune && dead[target] && !b.goal[target]) continue;
        const nb = boxes.slice();
        nb[bi] = target;
        if (prune && isDeadlock(b, dead, nb)) continue;
        const nc = cost + PUSH_COST + dist[behind]! + 1;
        const key = stateKey(nb, p);
        const old = best.get(key);
        if (old !== undefined && old <= nc) continue;
        best.set(key, nc);
        const nid = nBoxes.length;
        nBoxes.push(nb);
        nPlayer.push(p);
        nParent.push(id);
        nPush.push({ from: p, dir: d as Dir });
        nCost.push(nc);
        const nh = hOf(nb);
        nH.push(nh);
        // f = g + h（h は押し数の下限 × PUSH_COST）。同じ f なら押し数が多い（深い）ほうを先に
        heap.push((nc + nh * PUSH_COST) * 1024 - Math.floor(nc / PUSH_COST), nid);
      }
    }
  }
  if (goalNode < 0) return { ...NONE, nodes };

  const chain: number[] = [];
  for (let c = goalNode; c > 0; c = nParent[c]!) chain.push(c);
  chain.reverse();
  const pushList: { from: number; dir: Dir }[] = [];
  const moves: Dir[] = [];
  for (const id of chain) {
    const par = nParent[id]!;
    const pb = nBoxes[par]!;
    const pl = nPlayer[par]!;
    const { from, dir } = nPush[id]!;
    pushList.push({ from, dir });
    const behind = from - DX[dir]! - DY[dir]! * b.w;
    const path = walkTo(b, pl, behind, pb);
    for (const m of path) moves.push(m);
    moves.push(dir);
  }
  const c = nCost[goalNode]!;
  return { ok: true, capped: false, pushes: Math.floor(c / PUSH_COST), steps: c % PUSH_COST, nodes, pushList, moves };
}

function walkTo(b: Board, from: number, dest: number, boxes: number[]): Dir[] {
  if (from === dest) return [];
  const occ = new Set(boxes);
  const prev = new Int16Array(b.w * b.h).fill(-2);
  const how = new Int8Array(b.w * b.h);
  prev[from] = -1;
  const q = [from];
  for (let qi = 0; qi < q.length; qi++) {
    const p = q[qi]!;
    const x = p % b.w;
    const y = (p / b.w) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) continue;
      const n = ny * b.w + nx;
      if (prev[n] !== -2 || b.wall[n] || occ.has(n)) continue;
      prev[n] = p;
      how[n] = d;
      if (n === dest) {
        const out: Dir[] = [];
        for (let c = n; c !== from; c = prev[c]!) out.push(how[c] as Dir);
        return out.reverse();
      }
      q.push(n);
    }
  }
  return [];
}

/** ヒント: 今の状態から最短手順の次の 1 手（向き）と、押す箱の位置。 */
export function hintFrom(b: Board, player: number, boxes: number[], maxNodes = 300000): { dir: Dir; box: number } | 'stuck' | 'unknown' {
  const s = solve(b, { player, boxes, maxNodes });
  if (s.capped) return 'unknown';
  if (!s.ok || s.moves.length === 0) return 'stuck';
  return { dir: s.moves[0]!, box: s.pushList[0]!.from };
}
