/* ── 打ちながら探せる選択欄（型式・会社など） ──
   <div data-combo="名前"> の中に、見える入力欄と、選んだ id を持つ隠し欄を置く。
   ここでは選ぶだけ。一覧にない名前は、その台帳（型式の表・会社の台帳）を開いて足してもらう（missing）。
   台帳に足されたら rematch で、打ってあった名前を自動で選ぶ（窓を閉じずに続けられる）。
   sources[名前] = { items: () => [{ id, label, sub }], missing?: { label: (text) => 文, run: (text) => {} }, onPick?: (id) => {} }
   missing.label：一覧にないときの案内（どの台帳に無いのか・どこで足すのかを言う） */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, norm } = KK.util;

  /** 表の中など、スクロールする枠（data-combo-fixed）の中の欄：一覧を枠の外に出し、下に余裕がなければ上に開く */
  function placeList(input, list) {
    if (!input.closest('[data-combo-fixed]')) return;
    const r = input.getBoundingClientRect();
    const h = Math.min(220, list.scrollHeight + 2);
    const up = r.bottom + h + 8 > window.innerHeight && r.top - h - 8 > 0;
    Object.assign(list.style, { position: 'fixed', left: `${r.left}px`, width: `${Math.max(r.width, 220)}px`, right: 'auto',
      top: up ? `${r.top - h - 2}px` : `${r.bottom + 2}px`, marginTop: '0', zIndex: '80' });
  }

  /** 欄の HTML。field は隠し欄の data-field 名 */
  function html({ name, field, id, label, placeholder = '', disabled = false }) {
    return `<div class="combo" data-combo="${esc(name)}">
      <input class="input combo__input" data-combo-input value="${esc(label)}" placeholder="${esc(placeholder)}" autocomplete="off" ${disabled ? 'disabled' : ''} aria-autocomplete="list">
      <input type="hidden" data-field="${esc(field)}" value="${esc(id || '')}">
      <button type="button" class="combo__clear btn btn--ghost btn--icon" data-combo-clear tabindex="-1" title="空欄にする（引き継ぐ）" ${id ? '' : 'hidden'}><i class="fa-solid fa-xmark"></i></button>
      <div class="combo__list" role="listbox" hidden></div></div>`;
  }

  /** root の中の data-combo をまとめて動かす（描き直しても効く） */
  function wire(root, sources) {
    let active = -1;
    const parts = (box) => ({ box, input: box.querySelector('[data-combo-input]'), hidden: box.querySelector('input[type=hidden]'), list: box.querySelector('.combo__list'), src: sources[box.dataset.combo] });

    function candidates(p) {
      const q = norm(p.input.value.trim());
      const all = p.src.items();
      const hits = q ? all.filter((it) => norm(`${it.label} ${it.sub || ''} ${it.keys || ''}`).includes(q)) : all;
      const exact = all.find((it) => norm(it.label) === q);
      const out = hits.slice(0, 50);
      if (q && !exact && p.src.missing) out.push({ missing: true, label: p.input.value.trim() });
      return out;
    }
    function draw(p) {
      const list = candidates(p);
      p.list.innerHTML = list.length ? list.map((it, i) => it.missing
        ? `<div class="combo__item combo__item--create${i === active ? ' is-active' : ''}" data-i="${i}" role="option"><i class="fa-solid fa-arrow-up-right-from-square"></i>${esc(p.src.missing.label(it.label))}</div>`
        : `<div class="combo__item${i === active ? ' is-active' : ''}${it.id === p.hidden.value ? ' is-current' : ''}" data-i="${i}" role="option">${esc(it.label)}${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ''}</div>`).join('')
        : '<div class="combo__empty sub">候補がありません</div>';
      p.list.hidden = false;
      p.box._items = list;
      place(p);
    }
    const place = (p) => placeList(p.input, p.list);
    /** 一覧にない名前：印を付けたまま、足す場所への案内を欄の下に出す */
    function markMissing(p) {
      p.box.classList.add('is-unmatched');
      const text = p.input.value.trim();
      let b = p.box.querySelector('[data-combo-miss]');
      if (!p.src.missing || !text) { b?.remove(); return; }
      if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'combo__miss'; b.dataset.comboMiss = ''; b.tabIndex = -1; p.box.appendChild(b); }
      b.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square"></i>${esc(p.src.missing.label(text))}`;
    }
    function unmark(p) { p.box.classList.remove('is-unmatched'); p.box.querySelector('[data-combo-miss]')?.remove(); }
    function runMissing(p) {
      p.list.hidden = true; active = -1;
      markMissing(p);
      p.src.missing.run(p.input.value.trim());
    }
    function pick(p, it) {
      if (it.missing) { runMissing(p); return; }
      const id = it.id;
      p.hidden.value = id || '';
      p.input.value = id ? (p.src.items().find((x) => x.id === id)?.label || it.label) : '';
      unmark(p);
      p.box.querySelector('[data-combo-clear]').hidden = !id;
      p.list.hidden = true; active = -1;
      KK.flash(p.input);
      p.hidden.dispatchEvent(new Event('change', { bubbles: true }));
      p.src.onPick && p.src.onPick(id);
    }
    /** 欄を出たとき：一致すれば選ぶ、空なら空に、一致しなければ印を付ける */
    function settle(p) {
      p.list.hidden = true; active = -1;
      const text = p.input.value.trim();
      const items = p.src.items();
      if (!text) { if (p.hidden.value) { p.hidden.value = ''; p.box.querySelector('[data-combo-clear]').hidden = true; p.hidden.dispatchEvent(new Event('change', { bubbles: true })); } unmark(p); return; }
      const cur = items.find((x) => x.id === p.hidden.value);
      if (cur && cur.label === text) { unmark(p); return; }
      const exact = items.find((x) => norm(x.label) === norm(text));
      if (exact) { pick(p, exact); return; }
      markMissing(p);
    }
    /** 台帳が変わったとき：一覧になかった名前が足されていれば選ぶ */
    roots.add(root);
    root._comboRematch = () => {
      root.querySelectorAll('.combo.is-unmatched').forEach((box) => {
        const p = parts(box); if (!p.src) return;
        const text = norm(p.input.value.trim());
        const hit = text && p.src.items().find((x) => norm(x.label) === text);
        if (hit) pick(p, hit); else markMissing(p);
      });
    };

    root.addEventListener('focusin', (e) => { const b = e.target.closest('[data-combo]'); if (b && e.target.matches('[data-combo-input]')) { active = -1; draw(parts(b)); } });
    root.addEventListener('input', (e) => { const b = e.target.closest('[data-combo]'); if (b && e.target.matches('[data-combo-input]')) { active = 0; draw(parts(b)); } });
    root.addEventListener('focusout', (e) => { const b = e.target.closest('[data-combo]'); if (b && e.target.matches('[data-combo-input]')) setTimeout(() => settle(parts(b)), 120); });
    root.addEventListener('mousedown', (e) => {
      const item = e.target.closest('[data-combo] .combo__item'); if (!item) return;
      e.preventDefault();
      const p = parts(item.closest('[data-combo]'));
      pick(p, p.box._items[Number(item.dataset.i)]);
    });
    root.addEventListener('click', (e) => {
      const ms = e.target.closest('[data-combo-miss]');
      if (ms) { runMissing(parts(ms.closest('[data-combo]'))); return; }
      const c = e.target.closest('[data-combo-clear]'); if (!c) return;
      const p = parts(c.closest('[data-combo]'));
      p.input.value = ''; settle(p); p.input.focus();
    });
    // Enter は選んでから次の欄へ（入力補助の Enter より先に動かすため capture）
    root.addEventListener('keydown', (e) => {
      const b = e.target.closest('[data-combo]'); if (!b || !e.target.matches('[data-combo-input]')) return;
      const p = parts(b);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (p.list.hidden) draw(p);
        const n = (p.box._items || []).length; if (!n) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; draw(p);
        p.list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && !e.isComposing && !p.list.hidden && active >= 0 && p.box._items?.[active]) {
        pick(p, p.box._items[active]);
      } else if (e.key === 'Escape' && !p.list.hidden) {
        e.stopPropagation(); p.list.hidden = true;
      }
    }, true);
  }

  /** フォームを保存する前に：一覧にない名前が残っていればその欄を返す */
  function unmatched(root) { return root.querySelector('.combo.is-unmatched [data-combo-input]'); }

  /** 台帳が変わったら呼ぶ（wire した root ごと） */
  function rematch(root) { root?._comboRematch && root._comboRematch(); }
  // 型式・会社が足されたら、開いている窓の欄すべてで打ってあった名前を探し直す（窓を閉じずに続けられるように）
  const roots = new Set();
  KK.bus.on('data:changed', ({ what }) => {
    if (!['models', 'companies', 'replace', 'restore'].includes(what)) return;
    roots.forEach((r) => { if (!r.isConnected) roots.delete(r); else rematch(r); });
  });

  KK.combo = { html, wire, unmatched, placeList, rematch };
})();
