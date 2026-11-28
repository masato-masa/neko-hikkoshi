// 全面の再検証（npm test）。
//  - 解ける・par（最少の押し数）がソルバーの結果と一致・最少の歩数が一致
//  - seed から同じ面が再現できる
//  - ヒントに従って最後まで通る（押しの区切りごとに解き直し。軽い面は 1 歩ごとに解き直す）
//  - 最初の状態がデッドロックしていない・箱が目印に乗っていない・目印の数 = 箱の数
//  - 枝刈り（死にマス・固着）が最少の押し数を変えない（枝刈りなしで解き直して一致。軽い面）
//  - 同じワールドの中は易しい順（score が昇順）・面が重複しない・盤の寸法
import { type Board, type Dir, isWon, parseRows, stepOnce } from '../src/engine.ts';
import data from '../src/levels.json' with { type: 'json' };
import { deadSquares, hintFrom, isDeadlock, solve } from '../src/solver.ts';
import { SPECS, generate } from './gen-core.ts';

let ng = 0;
const t0 = Date.now();
const seen = new Set<string>();
let nLevels = 0;
let hintOk = 0;
let hintStepOk = 0;
let pruneChecked = 0;
let seedOk = 0;
let maxNodes = 0;
const rowsOut: string[] = [];

function playHints(b: Board, perStep: boolean): { ok: boolean; pushes: number; why: string } {
  let player = b.start;
  let boxes = b.boxes.slice();
  let pushes = 0;
  if (perStep) {
    // 1 歩ごとにヒントを取り、その向きへ歩く。残りの（押し数, 歩数）が 1 歩ごとに最適なまま減っていくこと。
    let cur = solve(b, { player, boxes, maxNodes: 200000 });
    for (let guard = 0; guard < 600 && !isWon(b, boxes); guard++) {
      const hnt = hintFrom(b, player, boxes, 200000);
      if (hnt === 'stuck' || hnt === 'unknown') return { ok: false, pushes, why: 'ヒントが出ない' };
      const r = stepOnce(b, player, boxes, hnt.dir);
      if (!r) return { ok: false, pushes, why: '壁にぶつかる' };
      player = r.player;
      if (r.push) {
        boxes = boxes.slice();
        boxes[r.push.box] = r.push.to;
        pushes++;
      }
      if (isWon(b, boxes)) break;
      const nx = solve(b, { player, boxes, maxNodes: 200000 });
      if (!nx.ok || nx.pushes !== cur.pushes - (r.push ? 1 : 0) || nx.steps !== cur.steps - 1) return { ok: false, pushes, why: 'ヒントに従うと最適からずれる' };
      cur = nx;
    }
    return { ok: isWon(b, boxes), pushes, why: '最後まで届かない' };
  }
  for (let guard = 0; guard < 400 && !isWon(b, boxes); guard++) {
    const s = solve(b, { player, boxes, maxNodes: 200000 });
    if (!s.ok) return { ok: false, pushes, why: '途中で解けなくなった' };
    // この 1 押しぶんの歩き（押す手まで）を歩き、押すたびに解き直す
    for (const d of s.moves) {
      const r = stepOnce(b, player, boxes, d as Dir);
      if (!r) return { ok: false, pushes, why: '壁にぶつかる' };
      player = r.player;
      if (r.push) {
        boxes = boxes.slice();
        boxes[r.push.box] = r.push.to;
        pushes++;
        break;
      }
    }
  }
  return { ok: isWon(b, boxes), pushes, why: '最後まで届かない' };
}

(data as { name: string; levels: { id: string; seed: number; par: number; steps: number; nodes: number; score: number; rows: string[] }[] }[]).forEach((w, wi) => {
  const sp = SPECS[wi]!;
  let prevScore = -1;
  for (const l of w.levels) {
    nLevels++;
    const problems: string[] = [];
    const b = parseRows(l.rows);
    const dead = deadSquares(b);
    if (b.start < 0) problems.push('ねこがいない');
    if (b.boxes.length < 1 || b.boxes.length !== b.goals.length) problems.push('箱と目印の数が合わない');
    if (b.boxes.some((p) => b.goal[p])) problems.push('最初から箱が目印に乗っている');
    if (isDeadlock(b, dead, b.boxes)) problems.push('最初からデッドロック');
    if (l.rows.some((r) => r.length !== b.w)) problems.push('行の長さが違う');
    if (b.w < 6 || b.h < 6 || b.w > 10 || b.h > 10) problems.push(`盤の寸法 ${b.w}x${b.h}`);
    const s = solve(b, { maxNodes: 400000 });
    if (!s.ok) problems.push('解けない');
    else {
      maxNodes = Math.max(maxNodes, s.nodes);
      if (s.pushes !== l.par) problems.push(`par 不一致（解いた結果 ${s.pushes}、面の値 ${l.par}）`);
      if (s.steps !== l.steps) problems.push(`最少歩数 不一致（${s.steps} / ${l.steps}）`);
      // 解の再生
      let player = b.start;
      let boxes = b.boxes.slice();
      let pc = 0;
      for (const d of s.moves) {
        const r = stepOnce(b, player, boxes, d);
        if (!r) {
          problems.push('再生で壁にぶつかる');
          break;
        }
        player = r.player;
        if (r.push) {
          boxes = boxes.slice();
          boxes[r.push.box] = r.push.to;
          pc++;
        }
      }
      if (!isWon(b, boxes) || pc !== l.par || s.moves.length !== l.steps) problems.push('解の再生が通らない');
      // ヒント完走
      const light = s.nodes <= 3000;
      const hp = playHints(b, light);
      if (!hp.ok || hp.pushes !== l.par) problems.push(`ヒント完走できない（${hp.why}、${hp.pushes} 押し）`);
      else {
        hintOk++;
        if (light) hintStepOk++;
      }
      // 枝刈りの検算
      if (s.nodes <= 3000) {
        const raw = solve(b, { prune: false, maxNodes: 600000 });
        pruneChecked++;
        if (!raw.ok || raw.pushes !== l.par || raw.steps !== l.steps) problems.push(`枝刈りなしと不一致（${raw.pushes}/${raw.steps}）`);
      }
    }
    // seed から再現
    const g = generate(sp, l.seed);
    if (!g || g.rows.join('/') !== l.rows.join('/') || g.par !== l.par) problems.push('seed から再現できない');
    else seedOk++;
    const k = l.rows.join('/');
    if (seen.has(k)) problems.push('重複');
    seen.add(k);
    if (l.score < prevScore) problems.push(`易しい順でない（score ${l.score} < ${prevScore}）`);
    prevScore = l.score;
    if (problems.length) {
      ng++;
      console.log(`NG ${l.id}: ${problems.join(' / ')}`);
    }
    rowsOut.push(`${l.id.padEnd(4)} ${b.w}x${b.h} 箱${b.boxes.length} par ${String(l.par).padStart(2)} 歩 ${String(l.steps).padStart(3)} nodes ${String(l.nodes).padStart(6)} score ${l.score}`);
  }
});
if (process.argv.includes('-v')) console.log(rowsOut.join('\n'));
if (nLevels !== 40) {
  ng++;
  console.log(`NG 面の数が ${nLevels}（40 のはず）`);
}
console.log(
  `${nLevels} 面 / NG ${ng} / 解ける ${nLevels - ng} / seed 再現 ${seedOk} / ヒント完走 ${hintOk}（1 歩ごと ${hintStepOk}）/ 枝刈り検算 ${pruneChecked} / 最大 nodes ${maxNodes}（${Date.now() - t0}ms）`,
);
process.exit(ng ? 1 : 0);
