/* ── 測定値の表（校正の記録の窓と、記録の表示） ──
   入力：読みを打って Enter で次の項目へ。〇×の項目は 1 か O で〇、0 か X で×（押してもよい）。打つたびに判定を出す。
   values（{ 項目id: 値 }）は呼び出し側が持ち、描き直しても保たれる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const M = () => KK.measure;

  const MARK = {
    ok: '<span class="mjudge mjudge--ok"><i class="fa-regular fa-circle"></i>合格</span>',
    ng: '<span class="mjudge mjudge--ng"><i class="fa-solid fa-xmark"></i>不合格</span>',
    bad: '<span class="mjudge mjudge--ng">数値で</span>',
    '': '<span class="sub">未入力</span>'
  };
  const YES = ['1', 'o', 'O', '〇', '○', '１', 'ｏ']; const NO = ['0', 'x', 'X', '×', '０', 'ｘ'];
  const shown = (it, v) => (it.type === 'check' ? (v === 'ok' ? '〇' : v === 'ng' ? '×' : '') : `${[].concat(v).join(' / ')}${it.unit ? ` ${it.unit}` : ''}`);

  function inputCell(it, a, v) {
    if (it.type !== 'check') {
      const d = M().digitsFor(it, a);
      const reads = M().readsOf(it, v).slice(0, M().timesOf(it)); const many = reads.length > 1;
      const inp = (x, i) => `<input class="input" data-m-in data-r="${i}" data-rj="${M().judgeOne(it, x).judge}" inputmode="decimal" value="${esc(x)}" placeholder="${many ? `${i + 1} 回目` : filled0(d)}" aria-label="${esc(M().nameOf(it))}の読み${many ? `（${i + 1} 回目）` : ''}">`;
      return `<div class="unit-input mreads">${reads.map(inp).join('')}<span class="unit">${esc(it.unit || '')}</span></div>`;
    }
    const b = (val, icon, label) => `<button type="button" class="seg__btn" tabindex="-1" data-m-set="${val}" aria-pressed="${v === val}" title="${label}"><i class="${icon}"></i></button>`;
    return `<div class="seg mcheck" data-m-in data-rj="${v}" tabindex="0" role="group" aria-label="${esc(M().nameOf(it))}（1 で〇、0 で×）" title="1 か O で〇、0 か X で×">${b('ok', 'fa-regular fa-circle', '〇（よい）')}${b('ng', 'fa-solid fa-xmark', '×（よくない）')}</div>`;
  }
  const filled0 = (d) => (d == null ? '' : KK.num.format('0', d).text);

  function html(items, a, values) {
    const prev = new Map((M().lastRecord(a)?.measures || []).map((x) => [x.id, x]));
    return `<table class="mtbl"><thead><tr><th>項目</th><th class="num">基準値</th><th>合格範囲・判定のしかた</th><th class="mtbl__in">読み・判定</th><th class="num">誤差</th><th>合否</th><th class="num">前回</th></tr></thead><tbody>${items.map((it) => {
      const v = values[it.id] ?? ''; const j = M().judge(it, v); const p = prev.get(it.id);
      return `<tr data-m="${esc(it.id)}" data-j="${j.judge}"><th scope="row">${esc(M().nameOf(it))}</th>
        <td class="num">${it.type === 'check' ? '' : esc(it.nominal ? `${it.nominal} ${it.unit || ''}` : '—')}</td>
        <td>${esc(M().rangeText(it))}${M().timesOf(it) > 1 ? ` <span class="tag" title="全部の読みが範囲に入れば合格">${M().timesOf(it)} 回</span>` : ''}${it.special ? ' <span class="tag" title="この機器だけの合格範囲">例外</span>' : ''}</td>
        <td class="mtbl__in">${inputCell(it, a, v)}</td><td class="num" data-m-err>${esc(j.error)}</td><td data-m-judge>${MARK[j.judge]}</td>
        <td class="num sub">${p ? esc(shown(p, p.value)) : '—'}</td></tr>`;
    }).join('')}</tbody></table>`;
  }

  /** host に取り付ける。値が変わるたびに onChange() を呼ぶ */
  function mount(host, { items, asset, values, onChange }) {
    host.innerHTML = html(items, asset, values);
    const itemOf = (el) => items.find((it) => it.id === el.closest('[data-m]')?.dataset.m);
    const cells = () => [...host.querySelectorAll('[data-m-in]')];
    function set(el, v) {
      const it = itemOf(el); const tr = el.closest('[data-m]');
      if (M().timesOf(it) > 1) { const r = M().readsOf(it, values[it.id]); r[el.dataset.r] = v; values[it.id] = r; } else values[it.id] = v;
      const j = M().judge(it, values[it.id]);
      el.dataset.rj = M().judgeOne(it, v).judge;
      tr.dataset.j = j.judge;
      tr.querySelector('[data-m-err]').textContent = j.error;
      tr.querySelector('[data-m-judge]').innerHTML = MARK[j.judge];
      tr.querySelectorAll('[data-m-set]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mSet === v));
      onChange();
    }
    /** 次（前）の項目へ。端なら false を返し、窓の通常の移動に任せる */
    function move(el, step) { const c = cells(); const to = c[c.indexOf(el) + step]; if (to) to.focus(); return !!to; }

    host.addEventListener('input', (e) => { if (e.target.matches('[data-m-in]')) set(e.target, e.target.value); });
    host.addEventListener('focusout', (e) => {
      if (!e.target.matches('input[data-m-in]')) return;
      const f = KK.num.format(e.target.value, M().digitsFor(itemOf(e.target), asset));
      if (f.valid && f.text !== e.target.value) { e.target.value = f.text; set(e.target, f.text); }
    });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m-set]'); if (!b) return;
      const box = b.closest('[data-m-in]'); set(box, b.dataset.mSet); box.focus();
    });
    host.addEventListener('keydown', (e) => {
      const el = e.target.closest('[data-m-in]'); if (!el || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!el.matches('input')) {
        const v = YES.includes(e.key) ? 'ok' : NO.includes(e.key) ? 'ng' : ['Delete', 'Backspace'].includes(e.key) ? '' : null;
        if (v !== null) { e.preventDefault(); set(el, v); if (v) move(el, 1); return; }
      }
      const step = e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step && move(el, step)) { e.preventDefault(); e.stopPropagation(); }
    });
    return { focusFirst: () => (cells().find((c) => c.dataset.rj === '') || cells()[0])?.focus(), focusBad: () => (host.querySelector('[data-rj="bad"]') || host.querySelector('[data-rj=""]'))?.focus() };
  }

  /** 記録の行に出す、測定値のまとめ（押すと開く） */
  function recordHtml(measures) {
    if (!measures?.length) return '';
    const ng = measures.filter((x) => x.judge === 'ng');
    return `<details class="mrec"><summary><i class="fa-solid fa-table-list"></i> 測定 ${measures.length} 項目：${ng.length ? `<b class="is-ng">不合格 ${ng.length}（${ng.slice(0, 3).map((x) => esc(M().nameOf(x))).join('・')}${ng.length > 3 ? ' ほか' : ''}）</b>` : 'すべて合格'}</summary>
      <table class="mtbl"><thead><tr><th>項目</th><th>合格範囲</th><th class="num">読み</th><th class="num">誤差</th><th>合否</th></tr></thead><tbody>${measures.map((x) =>
        `<tr data-j="${x.judge}"><th scope="row">${esc(M().nameOf(x))}</th><td>${esc(M().rangeText(x))}</td><td class="num">${esc(shown(x, x.value))}</td><td class="num">${esc(x.error)}</td><td>${MARK[x.judge]}</td></tr>`).join('')}</tbody></table></details>`;
  }

  KK.calMeasure = { mount, recordHtml };
})();
