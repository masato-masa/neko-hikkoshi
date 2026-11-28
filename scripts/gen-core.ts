// 面の作り方。ゴールに箱を置いた状態から「引く」（押しの逆再生）で箱を引き出して配置し、
// ソルバーで検証して通ったものだけ採用する。乱数は seed から決まるので、同じ seed なら同じ面になる。
import { DX, DY, parseRows, toRows } from '../src/engine.ts';
import { isDeadlock, deadSquares, pushOptions, reach, solve } from '../src/solver.ts';

export const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export interface Spec {
  name: string;
  trick: string;
  w: number;
  h: number;
  boxes: [number, number];
  /** 逆再生で調べる状態数の上限 */
  maxStates: number;
  /** 採用する最少の押し数の範囲 */
  pushes: [number, number];
  /** 内側の壁ブロックの数 */
  blocks: [number, number];
  /** 引くときに向きを変えない（まっすぐ押す面） */
  straight?: boolean;
  /** 最初の状態で、押すと詰む手の割合の下限 */
  trapMin?: number;
  /** ソルバーの探索ノード数の範囲 */
  nodes: [number, number];
}

export const SPECS: Spec[] = [
  { name: 'おして はこぶ', trick: 'はこを まっすぐ おす', w: 7, h: 6, boxes: [1, 1], maxStates: 20000, pushes: [2, 3], blocks: [0, 1], straight: true, nodes: [1, 9999] },
  { name: 'かどを まがる', trick: 'うしろへ まわりこんで おす', w: 7, h: 7, boxes: [1, 1], maxStates: 20000, pushes: [3, 8], blocks: [1, 3], nodes: [1, 9999] },
  { name: 'かべぎわ ちゅうい', trick: 'かべに くっつくと おせない', w: 7, h: 7, boxes: [1, 1], maxStates: 20000, pushes: [4, 10], blocks: [2, 4], trapMin: 0.15, nodes: [1, 9999] },
  { name: 'ふたつの はこ', trick: 'じゅんばんを かんがえる', w: 7, h: 7, boxes: [2, 2], maxStates: 20000, pushes: [6, 12], blocks: [1, 4], nodes: [1, 30000] },
  { name: 'ひろい へや', trick: 'じゃまな はこを どかす', w: 8, h: 8, boxes: [2, 2], maxStates: 30000, pushes: [8, 16], blocks: [2, 5], nodes: [1, 60000] },
  { name: 'みっつの はこ', trick: 'さきに いちばん おくを', w: 8, h: 8, boxes: [3, 3], maxStates: 60000, pushes: [10, 20], blocks: [2, 5], nodes: [1, 30000] },
  { name: 'おおきな ひっこし', trick: 'ぐるっと まわって おす', w: 9, h: 9, boxes: [3, 3], maxStates: 100000, pushes: [12, 24], blocks: [3, 6], nodes: [1, 30000] },
  { name: 'ひっこし めいじん', trick: 'ぜんぶ つかって', w: 10, h: 10, boxes: [3, 3], maxStates: 60000, pushes: [16, 32], blocks: [3, 7], nodes: [1, 40000] },
];

export interface Gen {
  rows: string[];
  par: number;
  steps: number;
  nodes: number;
  trap: number;
  score: number;
}

/** 部屋の形: 外周は壁。角を欠き、内側に壁ブロックを置く。 */
function makeRoom(rnd: () => number, sp: Spec): Uint8Array | null {
  const { w, h } = sp;
  const wall = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1) wall[y * w + x] = 1;
  const int = (lo: number, hi: number): number => lo + ((rnd() * (hi - lo + 1)) | 0);
  // 角を欠く
  const chops = int(0, 2);
  for (let k = 0; k < chops; k++) {
    const cw = int(1, Math.max(1, Math.floor(w / 3)));
    const ch = int(1, Math.max(1, Math.floor(h / 3)));
    const left = rnd() < 0.5;
    const top = rnd() < 0.5;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const xx = left ? 1 + x : w - 2 - x;
        const yy = top ? 1 + y : h - 2 - y;
        wall[yy * w + xx] = 1;
      }
    }
  }
  // 内側の壁ブロック
  const nb = int(sp.blocks[0], sp.blocks[1]);
  for (let k = 0; k < nb; k++) {
    const bw = rnd() < 0.3 ? 2 : 1;
    const bh = rnd() < 0.3 ? 2 : 1;
    const x0 = int(2, w - 2 - bw);
    const y0 = int(2, h - 2 - bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) wall[(y0 + y) * w + x0 + x] = 1;
  }
  // いちばん大きい床の連なりだけ残す
  const comp = new Int16Array(w * h).fill(-1);
  const sizes: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (wall[i] || comp[i]! >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const q = [i];
    comp[i] = id;
    for (let qi = 0; qi < q.length; qi++) {
      const p = q[qi]!;
      n++;
      const x = p % w;
      const y = (p / w) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d]!;
        const ny = y + DY[d]!;
        const m = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || wall[m] || comp[m]! >= 0) continue;
        comp[m] = id;
        q.push(m);
      }
    }
    sizes.push(n);
  }
  if (!sizes.length) return null;
  const big = sizes.indexOf(Math.max(...sizes));
  for (let i = 0; i < w * h; i++) if (!wall[i] && comp[i] !== big) wall[i] = 1;
  const floor = sizes[big]!;
  if (floor < (w - 2) * (h - 2) * 0.55) return null;
  return wall;
}

interface RState {
  boxes: number[];
  canon: number;
}

/** 逆再生。目印に箱が乗った状態から、箱を 1 つずつ「引いて」いく幅優先探索。
 *  深さ d の状態 = 押し数が最少でちょうど d の面（ねこの位置は、行ける範囲の最小番号に代表させる）。 */
function reverseLevels(w: number, h: number, wall: Uint8Array, goals: number[], maxStates: number): RState[][] {
  const fake = { w, h, wall } as unknown as Parameters<typeof reach>[0];
  const enc = (boxes: number[], canon: number): number => {
    let k = canon;
    for (const p of boxes) k = k * 128 + p;
    return k;
  };
  const seen = new Set<number>();
  const layers: RState[][] = [];
  const occ = new Uint8Array(w * h);
  const regionMin = (from: number, o: Uint8Array): number => {
    const d = reach(fake, from, o);
    for (let i = 0; i < d.length; i++) if (d[i]! >= 0) return i;
    return from;
  };
  const g0 = goals.slice().sort((a, b) => a - b);
  const first: RState[] = [];
  for (const p of g0) occ[p] = 1;
  const seenRegion = new Set<number>();
  for (let i = 0; i < w * h; i++) {
    if (wall[i] || occ[i] || seenRegion.has(i)) continue;
    const d = reach(fake, i, occ);
    let m = -1;
    for (let j = 0; j < d.length; j++) if (d[j]! >= 0) {
      seenRegion.add(j);
      if (m < 0) m = j;
    }
    first.push({ boxes: g0, canon: m });
    seen.add(enc(g0, m));
  }
  occ.fill(0);
  layers.push(first);
  let total = first.length;
  while (total < maxStates) {
    const next: RState[] = [];
    for (const st of layers[layers.length - 1]!) {
      occ.fill(0);
      for (const p of st.boxes) occ[p] = 1;
      const dist = reach(fake, st.canon, occ);
      for (let bi = 0; bi < st.boxes.length; bi++) {
        const p = st.boxes[bi]!;
        const x = p % w;
        const y = (p / w) | 0;
        for (let d = 0; d < 4; d++) {
          const sx = x + DX[d]!;
          const sy = y + DY[d]!;
          const ex = sx + DX[d]!;
          const ey = sy + DY[d]!;
          if (ex < 0 || ey < 0 || ex >= w || ey >= h) continue;
          const stand = sy * w + sx;
          const end = ey * w + ex;
          if (wall[end] || occ[end] || dist[stand]! < 0) continue;
          const nb = st.boxes.slice();
          nb[bi] = stand;
          nb.sort((a, b) => a - b);
          occ[p] = 0;
          occ[stand] = 1;
          const canon = regionMin(end, occ);
          occ[stand] = 0;
          occ[p] = 1;
          const key = enc(nb, canon);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ boxes: nb, canon });
        }
      }
    }
    if (!next.length) break;
    layers.push(next);
    total += next.length;
  }
  // 最後の層は途中で打ち切られた可能性があるので使わない
  if (total >= maxStates) layers.pop();
  return layers;
}

/** seed から 1 つの面を作る。条件に合わなければ null。 */
export function generate(sp: Spec, seed: number): Gen | null {
  const rnd = mulberry(seed);
  const int = (lo: number, hi: number): number => lo + ((rnd() * (hi - lo + 1)) | 0);
  const { w, h } = sp;
  const wall = makeRoom(rnd, sp);
  if (!wall) return null;
  const floors: number[] = [];
  for (let i = 0; i < w * h; i++) if (!wall[i]) floors.push(i);
  const n = int(sp.boxes[0], sp.boxes[1]);
  if (floors.length < n + 4) return null;
  const pool = floors.slice();
  const goals: number[] = [];
  for (let k = 0; k < n; k++) goals.push(pool.splice((rnd() * pool.length) | 0, 1)[0]!);
  const goalMap = new Uint8Array(w * h);
  for (const g of goals) goalMap[g] = 1;
  const layers = reverseLevels(w, h, wall, goals, sp.maxStates);
  const maxD = layers.length - 1;
  if (maxD < sp.pushes[0]) return null;
  const hiD = Math.min(sp.pushes[1], maxD);
  // 深い面ほど欲しいので、上のほうに寄せて深さを選ぶ。条件に合う状態が見つかるまで数回試す。
  for (let tryN = 0; tryN < 10; tryN++) {
    const r = rnd();
    const depth = hiD - Math.floor(r * r * (hiD - sp.pushes[0] + 1));
    const layer = layers[depth]!;
    const st = layer[(rnd() * layer.length) | 0]!;
    if (st.boxes.some((p) => goalMap[p])) continue;
    // ねこの位置: 行ける範囲のどこか
    const occ = new Uint8Array(w * h);
    for (const p of st.boxes) occ[p] = 1;
    const region = reach({ w, h, wall } as never, st.canon, occ);
    const cells: number[] = [];
    for (let i = 0; i < region.length; i++) if (region[i]! >= 0) cells.push(i);
    const player = cells[(rnd() * cells.length) | 0]!;
    const rows = toRows(w, h, wall, goalMap, st.boxes, player);
    const b = parseRows(rows);
    const s = solve(b, { maxNodes: sp.nodes[1] });
    if (!s.ok || s.pushes !== depth) continue;
    if (s.nodes < sp.nodes[0] || s.nodes > sp.nodes[1]) continue;
    if (sp.straight && s.pushList.some((p) => p.dir !== s.pushList[0]!.dir)) continue;
    const trap = trapRatio(b, s.pushList);
    if (sp.trapMin !== undefined && trap < sp.trapMin) continue;
    const score = s.pushes + 6 * Math.log10(Math.max(1, s.nodes)) + 10 * trap;
    return { rows, par: s.pushes, steps: s.steps, nodes: s.nodes, trap: Math.round(trap * 1000) / 1000, score: Math.round(score * 100) / 100 };
  }
  return null;
}

/** 最短手順の各場面で、打てる押し手のうち「押すと詰む」手の割合の平均（詰みやすさ）。 */
export function trapRatio(b: ReturnType<typeof parseRows>, pushList: { from: number; dir: number }[]): number {
  const dead = deadSquares(b);
  let boxes = b.boxes.slice();
  let player = b.start;
  let sum = 0;
  let cnt = 0;
  for (const ps of pushList) {
    const opts = pushOptions(b, player, boxes);
    if (opts.length) {
      let bad = 0;
      for (const o of opts) {
        const nb = boxes.slice();
        nb[o.box] = o.to;
        if (isDeadlock(b, dead, nb)) bad++;
      }
      sum += bad / opts.length;
      cnt++;
    }
    const i = boxes.indexOf(ps.from);
    boxes = boxes.slice();
    boxes[i] = ps.from + DX[ps.dir]! + DY[ps.dir]! * b.w;
    player = ps.from;
  }
  return cnt ? sum / cnt : 0;
}
