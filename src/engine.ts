// 倉庫番の規則（押すだけ・引けない・箱は 1 つずつ・壁は通れない）。画面にもソルバーにも使う。
//
// 盤面の文字: '#' 壁（部屋の外も '#'） '-' 床 '.' 目印 '$' 箱 '*' 目印の上の箱 '@' ねこ '+' 目印の上のねこ

/** 0 上 1 右 2 下 3 左 */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export interface Board {
  w: number;
  h: number;
  rows: string[];
  /** 1 = 壁（部屋の外を含む） */
  wall: Uint8Array;
  /** 1 = 目印 */
  goal: Uint8Array;
  goals: number[];
  /** 最初の箱の位置 */
  boxes: number[];
  start: number;
  /** 画面に描く壁（床に接しているものだけ。部屋の外側は描かない） */
  shown: Uint8Array;
}

export function parseRows(rows: string[]): Board {
  const h = rows.length;
  const w = rows[0]!.length;
  const wall = new Uint8Array(w * h);
  const goal = new Uint8Array(w * h);
  const goals: number[] = [];
  const boxes: number[] = [];
  let start = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = rows[y]![x]!;
      const i = y * w + x;
      if (c === '#') wall[i] = 1;
      if (c === '.' || c === '*' || c === '+') {
        goal[i] = 1;
        goals.push(i);
      }
      if (c === '$' || c === '*') boxes.push(i);
      if (c === '@' || c === '+') start = i;
    }
  }
  const shown = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!wall[i]) continue;
      for (let dy = -1; dy <= 1 && !shown[i]; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (!wall[ny * w + nx]) {
            shown[i] = 1;
            break;
          }
        }
      }
    }
  }
  return { w, h, rows, wall, goal, goals, boxes, start, shown };
}

export function toRows(w: number, h: number, wall: Uint8Array, goal: Uint8Array, boxes: number[], player: number): string[] {
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let s = '';
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (wall[i]) s += '#';
      else {
        const b = boxes.includes(i);
        const g = goal[i] === 1;
        if (i === player) s += g ? '+' : '@';
        else if (b) s += g ? '*' : '$';
        else s += g ? '.' : '-';
      }
    }
    out.push(s);
  }
  return out;
}

export interface Pushed {
  /** 動いた箱の番号（boxes の添字）。歩いただけなら -1 */
  box: number;
  from: number;
  to: number;
}

/** 1 手（ねこが 1 マス進む）。進めなければ null。箱があれば押す（押せなければ null）。 */
export function stepOnce(b: Board, player: number, boxes: number[], d: Dir): { player: number; push: Pushed | null } | null {
  const x = player % b.w;
  const y = (player / b.w) | 0;
  const nx = x + DX[d];
  const ny = y + DY[d];
  if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) return null;
  const np = ny * b.w + nx;
  if (b.wall[np]) return null;
  const bi = boxes.indexOf(np);
  if (bi < 0) return { player: np, push: null };
  const bx = nx + DX[d];
  const by = ny + DY[d];
  if (bx < 0 || by < 0 || bx >= b.w || by >= b.h) return null;
  const bp = by * b.w + bx;
  if (b.wall[bp] || boxes.includes(bp)) return null;
  return { player: np, push: { box: bi, from: np, to: bp } };
}

export const isWon = (b: Board, boxes: number[]): boolean => boxes.every((p) => b.goal[p] === 1);

/** 箱を押さずに歩ける最短経路（BFS）。dest へ着くまでの向きの列。行けなければ null。 */
export function walkPath(b: Board, from: number, dest: number, boxes: number[]): Dir[] | null {
  if (from === dest) return [];
  if (b.wall[dest] || boxes.includes(dest)) return null;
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
      if (prev[n] !== -2 || b.wall[n] || boxes.includes(n)) continue;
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
  return null;
}

/** 星: 押した数が par ちょうどで 3、+2 以内で 2、それ以上は 1。歩数は評価に使わない。 */
export const starsFor = (pushes: number, par: number): 1 | 2 | 3 => (pushes <= par ? 3 : pushes <= par + 2 ? 2 : 1);
