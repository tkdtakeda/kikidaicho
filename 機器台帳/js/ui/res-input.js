/* ── 最小表示量の欄：数値を打つか、候補から選ぶ ──
   候補：引き継ぐ（型式・機器のみ）／入力値のまま／1・0.1・0.01・0.001・0.0001・0.00001。
   選ぶと欄に入れて change を起こす（保存は置いた画面の change で行う）。
   欄の文字は KK.num.parseRes で保存する値に直す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const STEPS = ['1', '0.1', '0.01', '0.001', '0.0001', '0.00001'];

  /**
   * attrs：欄に付ける属性（'data-c="resolution"' など）。value：保存した値。
   * inherit：{ source: 'category'|'model'（KK.inherit.SOURCE の鍵）, value: 保存した値 }。分類の欄のように引き継ぐ先がなければ null（空欄＝入力値のまま）
   */
  function html({ attrs, value, inherit = null, label = '最小表示量' }) {
    const N = KK.num;
    const inhText = inherit ? (N.resLabel(inherit.value) || N.RAW_LABEL) : '';
    const ph = inherit ? KK.inherit.inheritLabel(inherit.source, inhText) : N.RAW_LABEL;
    const src = inherit ? KK.inherit.SOURCE[inherit.source] : '';
    return `<div class="combo resin" data-resin data-inh-source="${esc(src)}" data-inh-text="${esc(inhText)}">
      <input class="input combo__input" ${attrs} data-res inputmode="decimal" value="${esc(N.resLabel(value))}" placeholder="${esc(ph)}" autocomplete="off" aria-label="${esc(label)}" aria-autocomplete="list" title="数値を打つか、候補から選びます">
      <div class="combo__list" role="listbox" hidden></div></div>`;
  }

  function items(box) {
    const N = KK.num;
    const out = [];
    if (box.dataset.inhSource) out.push({ v: '', label: '引き継ぐ', sub: `${box.dataset.inhSource}：${box.dataset.inhText}` });
    out.push({ v: N.RAW_LABEL, label: N.RAW_LABEL, sub: '打ったとおりの桁で表示' });
    STEPS.forEach((s) => out.push({ v: s, label: s, sub: `小数 ${N.decimals(s)} 桁` }));
    return out;
  }

  /** root の中の最小表示量の欄をまとめて動かす（描き直しても効く） */
  function wire(root) {
    let active = -1;
    const parts = (el) => { const box = el.closest('[data-resin]'); return box && { box, input: box.querySelector('[data-res]'), list: box.querySelector('.combo__list') }; };

    function draw(p, filter) {
      const q = filter ? p.input.value.trim() : '';
      const all = items(p.box);
      const list = q ? all.filter((it) => it.v && it.v.startsWith(q) && it.v !== q) : all;
      if (!list.length) { hide(p); return; }
      const cur = KK.num.resLabel(KK.num.parseRes(p.input.value));
      p.list.innerHTML = list.map((it, i) => `<div class="combo__item${i === active ? ' is-active' : ''}${it.v === cur ? ' is-current' : ''}" data-i="${i}" role="option">${esc(it.label)}<span class="sub">${esc(it.sub)}</span></div>`).join('');
      p.list.hidden = false;
      p.box._items = list;
      KK.combo.placeList(p.input, p.list);
    }
    function hide(p) { p.list.hidden = true; active = -1; }
    function pick(p, it) {
      hide(p);
      if (p.input.value === it.v) return;
      p.input.value = it.v;
      p.input.classList.remove('is-invalid');
      KK.flash(p.input);
      p.input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    root.addEventListener('focusin', (e) => { if (e.target.matches('[data-res]')) { active = -1; draw(parts(e.target), false); } });
    root.addEventListener('input', (e) => { if (e.target.matches('[data-res]')) { active = -1; draw(parts(e.target), true); } });
    root.addEventListener('focusout', (e) => { if (e.target.matches('[data-res]')) { const p = parts(e.target); setTimeout(() => hide(p), 120); } });
    root.addEventListener('mousedown', (e) => {
      const item = e.target.closest('[data-resin] .combo__item'); if (!item) return;
      e.preventDefault();
      const p = parts(item);
      pick(p, p.box._items[Number(item.dataset.i)]);
    });
    // Enter は選んでから次の欄へ（入力補助の Enter より先に動かすため capture）
    root.addEventListener('keydown', (e) => {
      if (!e.target.matches('[data-res]')) return;
      const p = parts(e.target);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (p.list.hidden) draw(p, false);
        const n = (p.box._items || []).length; if (!n) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; draw(p, false);
        p.list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && !e.isComposing && !p.list.hidden && active >= 0 && p.box._items?.[active]) {
        pick(p, p.box._items[active]);
      } else if (e.key === 'Escape' && !p.list.hidden) {
        e.stopPropagation(); hide(p);
      }
    }, true);
  }

  KK.resInput = { html, wire };
})();
