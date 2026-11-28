// 面の作り方。壁で作った部屋の形（rooms.ts）を選び、目印に箱を置いた状態から「引く」（押しの逆再生）で
// 箱を引き出して配置し、ソルバーで検証して通ったものだけ採用する。乱数は seed から決まるので、同じ seed なら同じ面になる。
import { DX, DY, parseRows, toRows } from '../src/engine.ts';
import { deadSquares, isDeadlock, pushOptions, reach, solve } from '../src/solver.ts';
import { ROOMS } from './rooms.ts';

export const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 面 1 つの注文。部屋の形と、箱の数・押し数・曲がり回数・詰みやすさ・探索ノード数の範囲。 */
export interface Spec {
  room: string;
  boxes: number;
  /** 最少の押し数（par）の範囲 */
  pushes: [number, number];
  /** 押し手の曲がり回数（同じ箱を続けて押すとき向きが変わった回数の合計）の範囲 */
  turns: [number, number];
  /** ソルバーの探索ノード数の範囲 */
  nodes: [number, number];
  /** 最初の状態で、押すと詰む手の割合の下限（壁ぎわの罠） */
  trapMin?: number;
  /** 逆再生で調べる状態数の上限 */
  maxStates: number;
}

export interface WorldSpec {
  name: string;
  trick: string;
  levels: Spec[];
}

const S = (room: string, boxes: number, pushes: [number, number], turns: [number, number], nodes: [number, number], trapMin?: number): Spec => ({
  room,
  boxes,
  pushes,
  turns,
  nodes,
  trapMin,
  maxStates: boxes === 1 ? 20000 : boxes === 2 ? 40000 : boxes === 3 ? 80000 : 120000,
});

export const WORLD_SPECS: WorldSpec[] = [
  {
    name: 'はじめての ひっこし',
    trick: 'おす → まがる → かべぎわ',
    levels: [
      S('ろうか', 1, [3, 3], [0, 0], [1, 99]),
      S('L7', 1, [4, 4], [1, 1], [1, 99]),
      S('くし7', 1, [5, 5], [1, 1], [1, 99], 0.12),
      S('はしら7', 1, [6, 6], [1, 2], [1, 99], 0.2),
      S('わ8', 1, [7, 7], [2, 3], [1, 99], 0.1),
    ],
  },
  {
    name: 'かどを まがる',
    trick: 'うしろへ まわりこんで おす',
    levels: [
      S('U7', 1, [5, 5], [1, 1], [1, 99]),
      S('Z7', 1, [5, 5], [2, 2], [1, 99]),
      S('ほらあな8', 1, [6, 7], [2, 3], [1, 99]),
      S('S9', 1, [7, 8], [3, 4], [1, 99]),
      S('ほらあな9', 1, [8, 9], [3, 5], [1, 99]),
    ],
  },
  {
    name: 'かべぎわ ちゅうい',
    trick: 'かべに くっつくと おせない',
    levels: [
      S('L8', 1, [6, 6], [2, 2], [1, 99], 0.12),
      S('ふたへや8', 1, [7, 7], [2, 2], [1, 99], 0.12),
      S('ダンベル9', 1, [8, 8], [2, 2], [1, 99], 0.12),
      S('H10', 1, [9, 9], [2, 2], [1, 99], 0.12),
      S('ほらあな10', 1, [10, 11], [2, 4], [1, 99], 0.1),
    ],
  },
  {
    name: 'ふたつの はこ',
    trick: 'じゅんばんを かんがえる',
    levels: [
      S('T7', 2, [6, 7], [0, 99], [10, 99999]),
      S('はしら7', 2, [7, 8], [0, 99], [20, 99999]),
      S('まる7', 2, [8, 8], [0, 99], [40, 99999]),
      S('L7', 2, [9, 10], [0, 99], [80, 99999]),
      S('くし7', 2, [10, 11], [0, 99], [1, 99999]),
    ],
  },
  {
    name: 'ひろい へや',
    trick: 'じゃまな はこを どかす',
    levels: [
      S('じゅうじ8', 2, [9, 10], [0, 99], [40, 99999]),
      S('だんだん8', 2, [10, 11], [0, 99], [80, 99999]),
      S('ほらあな8', 2, [11, 12], [0, 99], [150, 99999]),
      S('わ8', 2, [12, 13], [0, 99], [200, 99999]),
      S('L8', 2, [13, 15], [0, 99], [100, 99999]),
    ],
  },
  {
    name: 'みっつの はこ',
    trick: 'さきに いちばん おくを',
    levels: [
      S('じゅうじ8', 3, [9, 10], [0, 99], [100, 99999]),
      S('ふたへや8', 3, [11, 12], [0, 99], [300, 99999]),
      S('わ8', 3, [13, 14], [0, 99], [600, 99999]),
      S('ほらあな8', 3, [14, 16], [0, 99], [1000, 99999]),
      S('だんだん8', 4, [13, 16], [0, 99], [1500, 150000]),
    ],
  },
  {
    name: 'おおきな ひっこし',
    trick: 'ぐるっと まわって おす',
    levels: [
      S('あれい9', 3, [12, 13], [0, 99], [300, 99999]),
      S('ダンベル9', 3, [14, 16], [0, 99], [1000, 99999]),
      S('S9', 3, [15, 17], [0, 99], [2000, 99999]),
      S('ほらあな9', 4, [14, 17], [0, 99], [2500, 150000]),
      S('あれい9', 4, [16, 19], [0, 99], [5000, 150000]),
    ],
  },
  {
    name: 'ひっこし めいじん',
    trick: 'ぜんぶ つかって',
    levels: [
      S('H10', 3, [17, 19], [0, 99], [2000, 99999]),
      S('じゅうじ10', 3, [18, 22], [0, 99], [3000, 99999]),
      S('ほらあな10', 4, [17, 20], [0, 99], [6000, 150000]),
      S('T10', 4, [19, 24], [0, 99], [8000, 150000]),
      S('そうこ10', 4, [20, 26], [0, 99], [8000, 150000]),
    ],
  },
];

/** 体感の難しさ: par に、曲がり回数と探索ノード数（対数）を足したもの。ワールド内でこれが増えていくように面を選ぶ。 */
export const difficulty = (par: number, turns: number, nodes: number): number => par + 2 * turns + 3 * Math.log2(nodes + 1);

export interface Gen {
  rows: string[];
  par: number;
  steps: number;
  nodes: number;
  turns: number;
  trap: number;
  score: number;
}

/** 押し手の列から、同じ箱を続けて押すときに向きが変わった回数を数える。 */
export function turnsOf(b: ReturnType<typeof parseRows>, pushList: { from: number; dir: number }[]): number {
  const pos = b.boxes.slice();
  const last: number[] = pos.map(() => -1);
  let turns = 0;
  for (const ps of pushList) {
    const i = pos.indexOf(ps.from);
    if (last[i]! >= 0 && last[i] !== ps.dir) turns++;
    last[i] = ps.dir;
    pos[i] = ps.from + DX[ps.dir]! + DY[ps.dir]! * b.w;
  }
  return turns;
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
    for (let j = 0; j < d.length; j++)
      if (d[j]! >= 0) {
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
  const room = ROOMS[sp.room]!;
  const h = room.length;
  const w = room[0]!.length;
  const wall = new Uint8Array(w * h);
  const floors: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (room[y]![x] === '#') wall[y * w + x] = 1;
      else floors.push(y * w + x);
    }
  if (floors.length < sp.boxes + 4) return null;
  const pool = floors.slice();
  const goals: number[] = [];
  for (let k = 0; k < sp.boxes; k++) goals.push(pool.splice((rnd() * pool.length) | 0, 1)[0]!);
  const goalMap = new Uint8Array(w * h);
  for (const g of goals) goalMap[g] = 1;
  const layers = reverseLevels(w, h, wall, goals, sp.maxStates);
  const maxD = layers.length - 1;
  if (maxD < sp.pushes[0]) return null;
  const hiD = Math.min(sp.pushes[1], maxD);
  for (let tryN = 0; tryN < 12; tryN++) {
    const depth = int(sp.pushes[0], hiD);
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
    const s = solve(b, { maxNodes: Math.min(sp.nodes[1], 150000) });
    if (!s.ok || s.pushes !== depth) continue;
    if (s.nodes < sp.nodes[0] || s.nodes > sp.nodes[1]) continue;
    const turns = turnsOf(b, s.pushList);
    if (turns < sp.turns[0] || turns > sp.turns[1]) continue;
    const trap = trapRatio(b, s.pushList);
    if (sp.trapMin !== undefined && trap < sp.trapMin) continue;
    const score = s.pushes + 2 * turns + 6 * Math.log10(Math.max(1, s.nodes)) + 10 * trap;
    return { rows, par: s.pushes, steps: s.steps, nodes: s.nodes, turns, trap: Math.round(trap * 1000) / 1000, score: Math.round(score * 100) / 100 };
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
