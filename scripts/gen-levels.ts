// 面の生成。ワールドごとに seed を 0, 1, 2… と試し、条件を通った候補から、難度（score）が
// 易しい順に散らばるよう 5 面を選ぶ。レベル番号 → seed は levels.json に残るので、同じ面が再現できる。
//   npm run levels   → src/levels.json
import { readFileSync, writeFileSync } from 'node:fs';
import { type Gen, SPECS, generate } from './gen-core.ts';

export const seedOf = (world: number, k: number): number => (world + 1) * 1_000_003 + k;
const PER_WORLD = 5;
const WANT = 30; // 候補がこれだけ集まったら選ぶ
const MAX_TRIES = 6000;

const FILE = new URL('../src/levels.json', import.meta.url);
const args = process.argv.slice(2);
const out: unknown[] = [];
// node gen-levels.ts 3   → ワールド 3 だけ作って scripts/part-3.tmp.json へ（並列で回すとき）
// node gen-levels.ts --merge → part を levels.json にまとめる
const only = args.filter((a) => a !== '--merge').map(Number);
if (args.includes('--merge')) {
  SPECS.forEach((_, wi) => out.push(JSON.parse(readFileSync(new URL(`./part-${wi + 1}.tmp.json`, import.meta.url), 'utf8'))));
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  console.log('merged');
  process.exit(0);
}
const t0 = Date.now();
SPECS.forEach((sp, wi) => {
  if (only.length && !only.includes(wi + 1)) return;
  const cands: (Gen & { seed: number })[] = [];
  const seen = new Set<string>();
  for (let k = 0; k < MAX_TRIES && cands.length < (sp.boxes[1] === 1 ? 300 : WANT); k++) {
    const seed = seedOf(wi, k);
    const g = generate(sp, seed);
    if (!g) continue;
    const key = g.rows.join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    cands.push({ ...g, seed });
  }
  if (cands.length < PER_WORLD) throw new Error(`W${wi + 1}: 候補が足りない（${cands.length}）`);
  cands.sort((a, b) => a.score - b.score);
  const pick: (typeof cands)[number][] = [];
  for (let i = 0; i < PER_WORLD; i++) pick.push(cands[Math.round((0.04 + (0.92 * i) / (PER_WORLD - 1)) * (cands.length - 1))]!);
  const levels = pick.map((g, i) => ({ id: `${wi + 1}-${i + 1}`, seed: g.seed, par: g.par, steps: g.steps, nodes: g.nodes, trap: g.trap, score: g.score, rows: g.rows }));
  console.log(`W${wi + 1} ${sp.name}: 候補 ${cands.length} → par ${levels.map((l) => l.par).join(',')} nodes ${levels.map((l) => l.nodes).join(',')}`);
  const part = { name: sp.name, trick: sp.trick, levels };
  if (only.length) writeFileSync(new URL(`./part-${wi + 1}.tmp.json`, import.meta.url), JSON.stringify(part));
  else out.push(part);
});
if (!only.length) writeFileSync(FILE, JSON.stringify(out, null, 1));
console.log(`done ${Date.now() - t0}ms`);
