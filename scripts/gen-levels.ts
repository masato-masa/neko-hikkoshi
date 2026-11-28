// 面の生成。ワールドの 5 面は、それぞれ「部屋の形・箱の数・押し数・曲がり回数・ノード数」の注文（gen-core.ts の WORLD_SPECS）を
// 持つ。注文ごとに seed を 0, 1, 2… と試して候補を集め、5 面の組み合わせのうち
//   par が減らない・体感の難しさ（difficulty）が必ず増える・同じ par は 2 面まで
// を満たし、難しさの上がり方がいちばん均等なものを選ぶ。面番号 → seed は levels.json に残るので同じ面が再現できる。
//   node --experimental-strip-types scripts/gen-levels.ts        → 全ワールド（直列）→ src/levels.json
//   node --experimental-strip-types scripts/gen-levels.ts 7      → ワールド 7 だけ → scripts/part-7.tmp.json（並列で回すとき）
//   node --experimental-strip-types scripts/gen-levels.ts --merge → part を levels.json にまとめる
import { readFileSync, writeFileSync } from 'node:fs';
import { type Gen, WORLD_SPECS, difficulty, generate } from './gen-core.ts';

export const seedOf = (world: number, slot: number, k: number): number => (world + 1) * 1_000_003 + slot * 20011 + k;
const MAX_TRIES = 3000;

const FILE = new URL('../src/levels.json', import.meta.url);
const args = process.argv.slice(2);
const only = args.filter((a) => a !== '--merge').map(Number);
if (args.includes('--merge')) {
  const out = WORLD_SPECS.map((_, wi) => JSON.parse(readFileSync(new URL(`./part-${wi + 1}.tmp.json`, import.meta.url), 'utf8')));
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  console.log('merged');
  process.exit(0);
}

type Cand = Gen & { seed: number; D: number };

/** 5 つの候補プールから 1 つずつ選ぶ。難しさの上がり幅のばらつきが最小のもの。 */
function pickChain(pools: Cand[][]): Cand[] | null {
  let best: Cand[] | null = null;
  let bestCost = Infinity;
  const cur: Cand[] = [];
  const rec = (i: number): void => {
    if (i === pools.length) {
      const incs = cur.slice(1).map((c, k) => c.D - cur[k]!.D);
      const mean = incs.reduce((a, b) => a + b, 0) / incs.length;
      const cost = incs.reduce((a, b) => a + (b - mean) ** 2, 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = cur.slice();
      }
      return;
    }
    for (const c of pools[i]!) {
      const prev = cur[i - 1];
      if (prev && (c.par < prev.par || c.D < prev.D + 1.5)) continue;
      if (cur.filter((x) => x.par === c.par).length >= 2) continue;
      cur[i] = c;
      rec(i + 1);
    }
    cur.length = i;
  };
  rec(0);
  return best;
}

const t0 = Date.now();
const out: unknown[] = [];
WORLD_SPECS.forEach((ws, wi) => {
  if (only.length && !only.includes(wi + 1)) return;
  const pools = ws.levels.map((sp, si) => {
    const want = sp.boxes === 1 ? 14 : sp.boxes === 2 ? 12 : sp.boxes === 3 ? 6 : 5;
    const cands: Cand[] = [];
    const seen = new Set<string>();
    for (let k = 0; k < MAX_TRIES && cands.length < want; k++) {
      const seed = seedOf(wi, si, k);
      const g = generate(sp, seed);
      if (!g) continue;
      const key = g.rows.join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      cands.push({ ...g, seed, D: difficulty(g.par, g.turns, g.nodes) });
    }
    if (!cands.length) throw new Error(`${wi + 1}-${si + 1}: 候補が無い`);
    console.log(`${wi + 1}-${si + 1} ${sp.room} 箱${sp.boxes}: 候補 ${cands.length}（${Date.now() - t0}ms）`);
    return cands;
  });
  const chain = pickChain(pools);
  if (!chain) throw new Error(`W${wi + 1}: 条件を満たす組み合わせが無い`);
  const levels = chain.map((g, i) => ({ id: `${wi + 1}-${i + 1}`, room: ws.levels[i]!.room, seed: g.seed, par: g.par, steps: g.steps, nodes: g.nodes, turns: g.turns, trap: g.trap, score: g.score, rows: g.rows }));
  console.log(`W${wi + 1} ${ws.name}: par ${levels.map((l) => l.par).join(',')} 曲がり ${levels.map((l) => l.turns).join(',')} nodes ${levels.map((l) => l.nodes).join(',')}`);
  const part = { name: ws.name, trick: ws.trick, levels };
  if (only.length) writeFileSync(new URL(`./part-${wi + 1}.tmp.json`, import.meta.url), JSON.stringify(part));
  else out.push(part);
});
if (!only.length) writeFileSync(FILE, JSON.stringify(out, null, 1));
console.log(`done ${Date.now() - t0}ms`);
