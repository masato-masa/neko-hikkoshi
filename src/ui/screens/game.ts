import { type Board, DX, DY, type Dir, isWon, starsFor, stepOnce, walkPath } from '../../engine.ts';
import { boardOf, getLevel, nextLevelId } from '../../levels.ts';
import { deadSquares, isDeadlock } from '../../solver.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { boxArt, catArt, catHappyUrl, catUrl, markArt } from '../sprites.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import { SolverClient } from '../solverClient.ts';
import { settings, tips } from '../storage.ts';
import type { Deps } from '../types.ts';

const SWIPE_PX = 7;
const STEP_MS = 118; // 1 マス歩く時間（次の入力を受けるまでの間）
const ARROW_DEG = [0, 90, 180, 270];

/** 面ごとの最初のひとこと（教える順: 押す → 曲がる → 壁ぎわ → 順番） */
const INTRO: Record<string, string> = {
  '1-1': 'スワイプで あるく。はこの うしろから おして、にくきゅうの マスへ',
  '1-2': 'はこを まげたいときは、うしろへ まわりこんでから おす',
  '1-3': 'かべに ぴったりの はこは、かべぞいにしか うごかせないよ',
  '4-1': 'はこは ひとつずつ。じゃまなら さきに どかそう',
};

interface Hist {
  player: number;
  box: number; // 動かした箱の番号。歩いただけなら -1
  from: number; // その箱の元の位置
}

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const board: Board = boardOf(level);
  const { w, h } = board;
  const dead = deadSquares(board);
  const next = nextLevelId(level.id);
  const solver = new SolverClient(level.rows);

  let player = board.start;
  let boxes = board.boxes.slice();
  const history: Hist[] = [];
  let pushes = 0;
  let steps = 0;
  let cleared = false;
  let disposed = false;
  let readyAt = 0;
  let pending: Dir | null = null;
  let auto: Dir[] | null = null;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };

  let cells = '';
  for (let i = 0; i < w * h; i++) {
    const cls = board.wall[i] ? (board.shown[i] ? ' wall' : ' void') : ' floor' + (board.goal[i] ? ' goal' : '');
    cells += `<div class="cell${cls}" data-i="${i}">${board.goal[i] ? markArt() : ''}</div>`;
  }
  const boxHtml = boxes.map((_, k) => `<div class="box" data-k="${k}"><div class="b-in">${boxArt()}</div></div>`).join('');

  root.innerHTML = `
    <div class="app app-game game-screen${settings.dpad() ? ' with-dpad' : ''}">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="もどる">${iconBack()}</button></div>
          <h1 class="title">${level.id}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">おした</span><span class="stat-num pushes">0</span><span class="stat-label">/ さいたん ${level.par}</span></span>
        </div>
      </header>
      <div class="board-wrap">
        <div class="board" style="--cols:${w};--rows:${h}">
          <div class="field">
            ${cells}
            ${boxHtml}
            <div class="cat"><div class="c-in">${catArt()}</div><svg class="hint-arrow" viewBox="0 0 24 24" hidden aria-hidden="true"><path d="M5 15 L12 7 L19 15" fill="none" stroke="#ef8f7c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
          </div>
        </div>
      </div>
      <p class="note" aria-live="polite"></p>
      <div class="dpad" aria-label="十字ボタン">
        <button type="button" class="dp" data-d="3" aria-label="ひだり">◀</button>
        <button type="button" class="dp" data-d="0" aria-label="うえ">▲</button>
        <button type="button" class="dp" data-d="2" aria-label="した">▼</button>
        <button type="button" class="dp" data-d="1" aria-label="みぎ">▶</button>
      </div>
      <footer class="footer">
        <button class="tool undo-btn" type="button" aria-label="もどす" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やりなおし">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">ひっこし かんりょう!</p>
          <div class="stars"></div>
          <p class="message-moves"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">つぎへ</button>
            <button class="sheet-btn quiet again-btn" type="button">もういちど</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージせんたく</button>
          </div>
        </div>
      </div>
    </div>`;

  const q = <T extends HTMLElement | SVGElement>(sel: string): T => root.querySelector<T>(sel)!;
  const appEl = q<HTMLElement>('.game-screen');
  const boardEl = q<HTMLElement>('.board');
  const fieldEl = q<HTMLElement>('.field');
  const catEl = q<HTMLElement>('.cat');
  const cinEl = q<HTMLElement>('.c-in');
  const catImg = q<HTMLImageElement>('.cat-img');
  const arrowEl = q<SVGElement>('.hint-arrow');
  const noteEl = q<HTMLElement>('.note');
  const pushesEl = q<HTMLElement>('.pushes');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const msg = q<HTMLElement>('.game-message');
  const cellEls = Array.from(fieldEl.querySelectorAll<HTMLElement>('.cell'));
  const boxEls = Array.from(fieldEl.querySelectorAll<HTMLElement>('.box'));
  if (!next) q('.next-btn').setAttribute('hidden', '');

  function setXY(el: HTMLElement, p: number, ms: number): void {
    el.style.transitionDuration = `${ms}ms`;
    el.style.setProperty('--x', String(p % w));
    el.style.setProperty('--y', String((p / w) | 0));
  }

  /** 状態（player, boxes）を画面へ反映する。アニメ無し。 */
  function sync(ms = 0): void {
    setXY(catEl, player, ms);
    boxes.forEach((p, k) => {
      setXY(boxEls[k]!, p, ms);
      boxEls[k]!.classList.toggle('on', board.goal[p] === 1);
    });
    pushesEl.textContent = String(pushes);
    undoBtn.disabled = history.length === 0;
  }
  sync();

  // ---- 画面の端の 1 行（案内・詰みの知らせ）。高さは常に取る。 ----
  let warnOn = false;
  let noteTimer = 0;
  const showNote = (): void => {
    noteEl.classList.toggle('warn', warnOn);
    if (warnOn) noteEl.textContent = 'つんだかも…  もどす か やりなおし で たてなおそう';
  };
  const say = (t: string, ms = 4200): void => {
    if (warnOn) return;
    noteEl.textContent = t;
    noteEl.classList.add('show');
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => {
      if (!warnOn) noteEl.classList.remove('show');
    }, ms);
  };
  const setWarn = (on: boolean): void => {
    if (on === warnOn) return;
    warnOn = on;
    window.clearTimeout(noteTimer);
    noteEl.classList.toggle('show', on);
    if (on) {
      showNote();
      sfx.warn();
    } else {
      noteEl.classList.remove('warn');
    }
  };
  let checkTimer = 0;
  function checkDeadlock(): void {
    window.clearTimeout(checkTimer);
    if (isWon(board, boxes)) {
      setWarn(false);
      return;
    }
    if (isDeadlock(board, dead, boxes)) {
      setWarn(true);
      return;
    }
    // 目に見える詰みだけでなく、解けない形かどうかをソルバーで確かめる（上限つき）
    const snap = { p: player, b: boxes.slice() };
    checkTimer = window.setTimeout(() => {
      if (disposed) return;
      void solver.check(snap.p, snap.b).then((s) => {
        if (s === 'cancelled' || disposed || snap.b.join() !== boxes.join()) return;
        if (s.solvable) setWarn(false);
        else if (!s.capped) setWarn(true);
      });
    }, 260);
  }
  // 最初のひとことは、その面を初めて開いたときの 1 回だけ（2 回目以降は出さない）
  if (INTRO[level.id] && !tips.seen(level.id)) {
    say(INTRO[level.id]!, 6500);
    tips.mark(level.id);
  }

  // ---- 動き ----
  function clearHint(): void {
    arrowEl.setAttribute('hidden', '');
    boxEls.forEach((e) => e.classList.remove('hint'));
  }

  const catFace = (happy: boolean): void => {
    catImg.src = happy ? catHappyUrl : catUrl;
  };

  function hop(d: Dir): void {
    const sx = d === 3 ? -1 : 1;
    cinEl.animate(
      [
        { transform: `translateY(0) scaleX(${sx}) rotate(0deg)` },
        { transform: `translateY(-9%) scaleX(${sx}) rotate(${sx * 6}deg)`, offset: 0.45 },
        { transform: `translateY(0) scaleX(${sx}) rotate(0deg)` },
      ],
      { duration: STEP_MS + 20, easing: 'ease-out' },
    );
  }

  function bump(d: Dir): void {
    sfx.nope();
    catEl.animate([{ translate: '0 0' }, { translate: `${DX[d] * 5}px ${DY[d] * 5}px` }, { translate: '0 0' }], { duration: 140 });
  }

  function land(k: number): void {
    const el = boxEls[k]!;
    const p = boxes[k]!;
    el.classList.add('on');
    sfx.land();
    el.querySelector('.b-in')!.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.2, 0.84)', offset: 0.28 }, { transform: 'scale(0.94, 1.1)', offset: 0.6 }, { transform: 'scale(1)' }],
      { duration: 420, easing: 'ease-out' },
    );
    const c = cellEls[p]!;
    c.classList.remove('spark');
    void c.offsetWidth;
    c.classList.add('spark');
    later(() => c.classList.remove('spark'), 700);
  }

  /** ねこが 1 マス動く。動けたら true。 */
  function move(d: Dir): boolean {
    if (cleared || !msg.hidden) return false;
    const r = stepOnce(board, player, boxes, d);
    if (!r) {
      bump(d);
      return false;
    }
    clearHint();
    solver.cancel('hint');
    endHint();
    if (!warnOn) noteEl.classList.remove('show');
    const hist: Hist = { player, box: -1, from: -1 };
    player = r.player;
    steps++;
    readyAt = performance.now() + STEP_MS;
    setXY(catEl, player, STEP_MS);
    hop(d);
    if (r.push) {
      const k = r.push.box;
      hist.box = k;
      hist.from = r.push.from;
      const wasOn = board.goal[boxes[k]!] === 1;
      boxes = boxes.slice();
      boxes[k] = r.push.to;
      pushes++;
      setXY(boxEls[k]!, r.push.to, 230);
      sfx.push();
      if (wasOn) boxEls[k]!.classList.remove('on');
      if (board.goal[r.push.to]) later(() => land(k), 150);
      checkDeadlock();
    } else sfx.step();
    history.push(hist);
    pushesEl.textContent = String(pushes);
    undoBtn.disabled = false;
    if (r.push && isWon(board, boxes)) {
      cleared = true;
      cancelAuto();
      later(() => {
        catFace(true);
        cinEl.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-22%) rotate(-8deg)', offset: 0.4 }, { transform: 'translateY(0)' }], { duration: 480, easing: 'ease-out' });
      }, 260);
      later(showClear, 1000);
    }
    return true;
  }

  function showClear(): void {
    if (disposed) return;
    const stars = starsFor(pushes, level.par);
    deps.store.record(level.id, stars, pushes);
    sfx.clear();
    q('.stars').innerHTML = [0, 1, 2].map((i) => `<span class="star${i < stars ? ' on' : ''}" style="--i:${i}">★</span>`).join('');
    q('.message-moves').textContent =
      pushes <= level.par ? `${pushes} 回で はこんだ — さいたん!` : `${pushes} 回 ・ あと ${pushes - level.par} へらすと ★3`;
    msg.hidden = false;
  }

  // 入力は「いま動いているあいだに来たら 1 つだけ待たせる」。連続スワイプ・キーの押しっぱなしでなめらかに歩く。
  function request(d: Dir): void {
    cancelAuto();
    const wait = readyAt - performance.now();
    if (wait <= 4) {
      move(d);
      return;
    }
    pending = d;
    if (!pumpTimer) pumpTimer = later(pump, wait);
  }
  let pumpTimer = 0;
  function pump(): void {
    pumpTimer = 0;
    const d = pending;
    pending = null;
    if (d !== null) move(d);
  }

  function cancelAuto(): void {
    auto = null;
  }
  function autoStep(): void {
    if (!auto || cleared) return;
    const d = auto.shift();
    if (d === undefined) {
      auto = null;
      return;
    }
    if (!move(d)) {
      auto = null;
      return;
    }
    if (auto.length) later(autoStep, STEP_MS);
    else auto = null;
  }
  function walkTo(cell: number): void {
    if (cleared || !msg.hidden || cell === player) return;
    const path = walkPath(board, player, cell, boxes);
    if (!path || !path.length) {
      sfx.nope();
      return;
    }
    clearHint();
    pending = null;
    auto = path;
    const wait = Math.max(0, readyAt - performance.now());
    later(autoStep, wait);
  }

  function undo(): void {
    if (cleared || !history.length || !msg.hidden) return;
    cancelAuto();
    pending = null;
    const s = history.pop()!;
    if (s.box >= 0) {
      boxes = boxes.slice();
      boxes[s.box] = s.from;
      pushes--;
    }
    steps--;
    player = s.player;
    sfx.undo();
    clearHint();
    solver.cancel('hint');
    endHint();
    sync(160);
    readyAt = performance.now() + 60;
    checkDeadlock();
  }

  function reset(): void {
    timers.forEach((t) => window.clearTimeout(t));
    timers.clear();
    pumpTimer = 0;
    window.clearTimeout(checkTimer);
    cinEl.getAnimations().forEach((a) => a.cancel());
    cancelAuto();
    pending = null;
    player = board.start;
    boxes = board.boxes.slice();
    history.length = 0;
    pushes = 0;
    steps = 0;
    cleared = false;
    msg.hidden = true;
    readyAt = 0;
    catFace(false);
    clearHint();
    solver.cancel('hint');
    solver.cancel('check');
    endHint();
    setWarn(false);
    noteEl.classList.remove('show');
    sync();
  }

  const hintBtn = q<HTMLButtonElement>('.hint-btn');
  let hintBusy = 0;
  function endHint(): void {
    window.clearTimeout(hintBusy);
    hintBusy = 0;
    hintBtn.classList.remove('busy');
  }
  function hint(): void {
    if (cleared || !msg.hidden) return;
    cancelAuto();
    const snap = { p: player, b: boxes.slice() };
    endHint();
    // 重い面では答えが出るまで少しかかる。0.2 秒たっても出ないときだけ「かんがえ中」を見せる。
    hintBusy = window.setTimeout(() => hintBtn.classList.add('busy'), 200);
    void solver.hint(snap.p, snap.b).then((r) => {
      if (r === 'cancelled' || disposed) return;
      endHint();
      if (snap.p !== player || snap.b.join() !== boxes.join()) return; // 待つあいだに動いた
      if (r === 'stuck') {
        setWarn(true);
        return;
      }
      if (r === 'unknown') {
        say('ヒントを けいさんできなかった。すこし すすめてから もういちど');
        return;
      }
      clearHint();
      arrowEl.style.setProperty('--deg', `${ARROW_DEG[r.dir]}deg`);
      arrowEl.removeAttribute('hidden');
      const k = boxes.indexOf(r.box);
      if (k >= 0) boxEls[k]!.classList.add('hint');
      later(clearHint, 3500);
    });
  }

  // ---- 入力 ----
  // スワイプ（7px 以上）で向きを決め、ゆびを離さず動かし続けると 1 マスぶん動くたびに 1 歩。ほとんど動かさない「タップ」はそのマスへ歩く。
  let down: { id: number; ax: number; ay: number; n: number } | null = null;
  const dirOf = (dx: number, dy: number): Dir => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  const cellW = (): number => fieldEl.getBoundingClientRect().width / w;
  const onPointerDown = (ev: PointerEvent): void => {
    ev.preventDefault();
    down = { id: ev.pointerId, ax: ev.clientX, ay: ev.clientY, n: 0 };
    try {
      boardEl.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const onPointerMove = (ev: PointerEvent): void => {
    if (!down || ev.pointerId !== down.id) return;
    const dx = ev.clientX - down.ax;
    const dy = ev.clientY - down.ay;
    const thr = down.n === 0 ? SWIPE_PX : cellW() * 0.7;
    if (Math.hypot(dx, dy) < thr) return;
    down.n++;
    down.ax = ev.clientX;
    down.ay = ev.clientY;
    request(dirOf(dx, dy));
  };
  const onPointerUp = (ev: PointerEvent): void => {
    if (!down || ev.pointerId !== down.id) return;
    const was = down;
    down = null;
    if (was.n > 0) return;
    const r = fieldEl.getBoundingClientRect();
    const cx = Math.floor(((ev.clientX - r.left) / r.width) * w);
    const cy = Math.floor(((ev.clientY - r.top) / r.height) * h);
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return;
    walkTo(cy * w + cx);
  };
  boardEl.addEventListener('pointerdown', onPointerDown);
  boardEl.addEventListener('pointermove', onPointerMove);
  boardEl.addEventListener('pointerup', onPointerUp);
  boardEl.addEventListener('pointercancel', () => (down = null));

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) undo();
    else if (t.closest('.retry-btn')) reset();
    else if (t.closest('.hint-btn')) hint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) reset();
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else {
      const dp = t.closest<HTMLElement>('.dp');
      if (dp) request(Number(dp.dataset.d) as Dir);
    }
  };
  root.addEventListener('click', onClick);
  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const d = KEYS[ev.key];
    if (d !== undefined) {
      ev.preventDefault();
      request(d);
    } else if (ev.key === 'z' || ev.key === 'Backspace') undo();
  };
  window.addEventListener('keydown', onKey);
  const onSettings = (): void => {
    appEl.classList.toggle('with-dpad', settings.dpad());
  };
  window.addEventListener('nh-settings', onSettings);

  return () => {
    disposed = true;
    endHint();
    solver.dispose();
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(noteTimer);
    window.clearTimeout(checkTimer);
    boardEl.removeEventListener('pointerdown', onPointerDown);
    boardEl.removeEventListener('pointermove', onPointerMove);
    boardEl.removeEventListener('pointerup', onPointerUp);
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('nh-settings', onSettings);
  };
}
