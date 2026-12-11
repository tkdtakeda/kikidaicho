/* ── 並べ替え（つかんで動かす） ──
   チップ・列見出しをマウス（ペン・タッチ）でつかんで、行き先へ動かして離すと並びが変わる。
   ・つかんだものは影として指に付いて動き、元の場所には薄い目印が残る。動かすと、ほかのものがその場でよける（離す前に結果が見える）
   ・動かせるのは同じ置き場所のものどうし（data-sort-home が同じもの）。ほかの置き場所のものは薄くして「そこには入れない」ことを見せる
   ・5px 動くまでは、ふつうの押す操作（小窓を開く）のまま。動かしたあとの「押した」は無効にする
   ・Esc で取りやめ（元の並びに戻す）
   ・描き直しに強いよう、窓全体に 1 回だけ付ける（attach）。動かす対象は data-sort-key を持つ要素（data-sort-home で置き場所を区別）

   attach(root, cfg)
     cfg.handle        つかむ場所のセレクタ
     cfg.item(handle)  動かす要素（data-sort-key・data-sort-home を持つ）を返す
     cfg.place(item, ref, after)  item を ref の前／後ろに置く（省略時は同じ親の中で動かす）。表の列のように、いっしょに動かすものがあるときに使う
     cfg.mark(item, on)           つかんでいる間の目印（省略可）
     cfg.onStart()                つかんだ瞬間（開いている小窓を閉じるなど）
     cfg.onDrop({ key, home, beforeKey, afterKey })  並びが変わったとき。Promise を返せる（失敗したら onCancel）
     cfg.onCancel()               取りやめ・失敗のとき（描き直して元の並びに戻す） */
(function () {
  'use strict';
  const KK = window.KK;
  const THRESHOLD = 5; // この距離（px）より動いたらつかんだことにする
  const EDGE = 36; // 端に近づくと自動でスクロールする幅（px）

  function attach(root, cfg) {
    let d = null; // つかんでいる間の状態

    const keyOf = (el) => el.dataset.sortKey;
    const homeOf = (el) => el.dataset.sortHome || '';
    const siblingsOf = (item) => [...item.parentElement.children].filter((c) => c.dataset.sortKey !== undefined);
    const groupOf = (item) => siblingsOf(item).filter((c) => homeOf(c) === homeOf(item));
    const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const place = cfg.place || ((item, ref, after) => (after ? ref.after(item) : ref.before(item)));

    function onDown(e) {
      if (d || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const h = e.target.closest?.(cfg.handle);
      if (!h || !root.contains(h)) return;
      const item = cfg.item(h);
      if (!item || keyOf(item) === undefined || groupOf(item).length < 2) return; // 入れ替える相手がいなければ、ふつうの押す操作
      d = { item, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onAbort);
      document.addEventListener('keydown', onKey, true);
    }

    function start() {
      const { item } = d;
      d.started = true;
      d.order0 = groupOf(item).map(keyOf);
      d.locked = siblingsOf(item).filter((c) => homeOf(c) !== homeOf(item));
      const r = item.getBoundingClientRect();
      d.offX = d.x0 - r.left; d.offY = d.y0 - r.top;
      // 指に付いて動く影
      const g = document.createElement('div');
      g.className = `sort-ghost${item.tagName === 'TH' ? ' sort-ghost--col' : ''}`;
      g.style.width = `${r.width}px`; g.style.minHeight = `${r.height}px`;
      g.innerHTML = item.tagName === 'TH' ? item.innerHTML : item.outerHTML;
      g.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      g.setAttribute('aria-hidden', 'true');
      document.body.appendChild(g);
      d.ghost = g;
      item.classList.add('is-sort-src');
      d.locked.forEach((c) => c.classList.add('is-sort-locked'));
      root.classList.add('is-sorting'); document.body.classList.add('is-sorting');
      cfg.mark?.(item, true);
      window.getSelection?.()?.removeAllRanges();
      cfg.onStart?.();
      d.raf = requestAnimationFrame(tick);
    }

    /** 今の並び（見えているものだけ）。つかんだものを抜いた並びに、行き先を入れて比べる */
    function retarget() {
      const { item } = d;
      d.ghost.style.transform = `translate(${d.x - d.offX}px, ${d.y - d.offY}px)`;
      if (inside(item.getBoundingClientRect(), d.x, d.y)) return; // 目印の上にいる間は動かさない（ふらつき防止）
      let best = null; let bestR = null; let bestD = Infinity;
      groupOf(item).forEach((c) => {
        if (c === item) return;
        const r = c.getBoundingClientRect(); if (!r.width) return;
        const dx = d.x < r.left ? r.left - d.x : d.x > r.right ? d.x - r.right : 0;
        const dy = d.y < r.top ? r.top - d.y : d.y > r.bottom ? d.y - r.bottom : 0;
        const dist = dx * dx + dy * dy * 4; // 行をまたぐより、同じ行の相手を優先する
        if (dist < bestD) { bestD = dist; best = c; bestR = r; }
      });
      if (!best) return;
      const after = d.x > bestR.left + bestR.width / 2;
      const cur = groupOf(item);
      const rest = cur.filter((c) => c !== item);
      const at = rest.indexOf(best) + (after ? 1 : 0);
      const next = [...rest.slice(0, at), item, ...rest.slice(at)];
      if (next.every((c, i) => c === cur[i])) return;
      // よけるようすを見せる（動く前の位置から動いた先へ、なめらかに）
      const before = new Map(rest.map((c) => [c, c.getBoundingClientRect()]));
      place(item, best, after);
      rest.forEach((c) => {
        const a = before.get(c); const b = c.getBoundingClientRect();
        const dx = a.left - b.left; const dy = a.top - b.top;
        if (!dx && !dy) return;
        c.style.transition = 'none'; c.style.transform = `translate(${dx}px, ${dy}px)`;
        requestAnimationFrame(() => { c.style.transition = 'transform 140ms ease'; c.style.transform = ''; setTimeout(() => { c.style.transition = ''; }, 180); });
      });
    }

    /** 端に近いときの自動スクロール。指が止まっていても動かし続ける */
    function tick() {
      if (!d?.started) return;
      const box = d.item.closest('.mgrid-wrap, .setup__view');
      if (box) {
        const r = box.getBoundingClientRect(); let moved = false;
        if (box.scrollWidth > box.clientWidth) {
          if (d.x < r.left + EDGE) { box.scrollLeft -= 14; moved = true; } else if (d.x > r.right - EDGE) { box.scrollLeft += 14; moved = true; }
        }
        if (box.scrollHeight > box.clientHeight) {
          if (d.y < r.top + EDGE) { box.scrollTop -= 14; moved = true; } else if (d.y > r.bottom - EDGE) { box.scrollTop += 14; moved = true; }
        }
        if (moved) retarget();
      }
      d.raf = requestAnimationFrame(tick);
    }

    function onMove(e) {
      if (!d) return;
      d.x = e.clientX; d.y = e.clientY;
      if (!d.started) {
        if (Math.hypot(d.x - d.x0, d.y - d.y0) < THRESHOLD) return;
        start();
      }
      retarget();
    }

    /** 影・目印・薄くした表示をもとに戻す（並びは触らない） */
    function teardown() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onAbort);
      document.removeEventListener('keydown', onKey, true);
      if (d?.started) {
        cancelAnimationFrame(d.raf);
        d.ghost.remove();
        d.item.classList.remove('is-sort-src');
        d.locked.forEach((c) => c.classList.remove('is-sort-locked'));
        root.classList.remove('is-sorting'); document.body.classList.remove('is-sorting');
        cfg.mark?.(d.item, false);
      }
    }
    /** つかんだあとに来る「押した」を 1 回だけ無効にする（小窓が開かないように） */
    function swallowClick() {
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', stop, true);
      setTimeout(() => window.removeEventListener('click', stop, true), 60);
    }

    function onUp() {
      if (!d) return;
      const s = d; const wasStarted = s.started;
      if (!wasStarted) { teardown(); d = null; return; } // ふつうの押す操作
      const cur = groupOf(s.item);
      const i = cur.indexOf(s.item);
      const info = { key: keyOf(s.item), home: homeOf(s.item), beforeKey: cur[i + 1] ? keyOf(cur[i + 1]) : null, afterKey: cur[i - 1] ? keyOf(cur[i - 1]) : null };
      const changed = cur.map(keyOf).some((k, n) => k !== s.order0[n]);
      teardown(); d = null; swallowClick();
      if (!changed) return;
      Promise.resolve(cfg.onDrop(info)).catch(() => cfg.onCancel?.());
    }
    function onAbort() {
      if (!d) return;
      const s = d; teardown(); d = null;
      if (s.started) { swallowClick(); cfg.onCancel?.(); }
    }
    function onKey(e) {
      if (e.key !== 'Escape' || !d?.started) return;
      e.stopPropagation(); e.preventDefault(); // 窓ごと閉じない
      onAbort();
    }

    /** キーボード：Alt+← → で 1 つ前・後へ（マウスを使わない人のため） */
    function onKeyMove(e) {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const h = e.target.closest?.(cfg.handle);
      if (!h || !root.contains(h)) return;
      const item = cfg.item(h);
      if (!item || keyOf(item) === undefined) return;
      e.preventDefault(); e.stopPropagation(); // ブラウザの「戻る」にしない
      const g = groupOf(item); const i = g.indexOf(item); const j = i + (e.key === 'ArrowLeft' ? -1 : 1);
      if (j < 0 || j >= g.length) return;
      Promise.resolve(cfg.onDrop({ key: keyOf(item), home: homeOf(item), beforeKey: j < i ? keyOf(g[j]) : null, afterKey: j > i ? keyOf(g[j]) : null, viaKey: true })).catch(() => cfg.onCancel?.());
    }

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('keydown', onKeyMove);
    return { isDragging: () => !!d?.started };
  }

  KK.sortable = { attach };
})();
