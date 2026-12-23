/* ── 画面の共通部品：通知・非モーダルの窓・メニュー・反映の合図・入力補助 ── */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, el } = KK.util;

  // ── 通知（取り消し付き） ──
  const toastHost = () => document.getElementById('toasts');
  const TOAST_MAX = 2;
  KK.toast = function (message, opt = {}) {
    const kind = opt.kind || 'ok';
    const icon = { ok: 'fa-circle-check', warn: 'fa-triangle-exclamation', danger: 'fa-circle-xmark', info: 'fa-circle-info' }[kind];
    const t = el(`<div class="toast toast--${kind}" role="status">
      <i class="fa-solid ${icon}"></i><span class="toast__msg">${esc(message)}</span>
      ${opt.action ? `<button class="btn btn--ghost toast__act"><i class="fa-solid ${opt.action.icon || 'fa-arrow-right'}"></i>${esc(opt.action.label)}</button>` : ''}
      ${opt.undo ? '<button class="btn btn--ghost toast__undo"><i class="fa-solid fa-rotate-left"></i>元に戻す</button>' : ''}
      <button class="btn btn--ghost btn--icon toast__close" title="閉じる"><i class="fa-solid fa-xmark"></i></button></div>`);
    const close = () => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 200); };
    t.querySelector('.toast__close').onclick = close;
    if (opt.action) t.querySelector('.toast__act').onclick = () => { close(); opt.action.run(); };
    if (opt.undo) t.querySelector('.toast__undo').onclick = async () => {
      close();
      try { await opt.undo(); KK.toast('元に戻しました', { kind: 'info' }); } catch (e) { KK.toast(`元に戻せませんでした：${e.message}`, { kind: 'danger' }); }
    };
    // 残す通知（警告・失敗・元に戻す付き）は閉じるまで出しておく。保存できた知らせなどは数秒で消す
    const sticky = !!opt.undo || !!opt.action || kind === 'warn' || kind === 'danger';
    t.dataset.sticky = sticky ? '1' : '';
    // 台帳の左下にそろえる（左のパネルを開いていても、その上には重ねない）
    const main = document.getElementById('ledger');
    if (main) toastHost().style.left = `${Math.round(main.getBoundingClientRect().left) + 16}px`;
    toastHost().appendChild(t);
    // 開いている窓を隠さないよう、同時に出すのは 2 件まで。あふれたら、消える知らせ → 古い順に外す
    const all = [...toastHost().querySelectorAll('.toast:not(.is-leaving)')];
    if (all.length > TOAST_MAX) (all.find((x) => x !== t && !x.dataset.sticky) || all[0]).remove();
    if (!sticky) setTimeout(close, 4000);
    return t;
  };

  // ── 反映の合図：その場が一瞬光る ──
  KK.flash = function (node) {
    if (!node) return;
    node.classList.remove('is-flash'); void node.offsetWidth; node.classList.add('is-flash');
  };

  // ── 非モーダルの窓：開いたままほかの項目に移れる。見出しをつかんで動かせる ──
  //    guard: { onReopen } を渡した窓（登録・校正の記録）は、入力の途中で閉じても「入力に戻る」で開き直せる
  const windows = [];
  /**
   * 印刷の窓を開く（「PDF に保存」で PDF になる）。見えない iframe に描くので file:// でも動く。
   * name は保存するときのファイル名の案。page は @page の中身（例：'size:A4 landscape;margin:10mm'）
   */
  KK.printHtml = function ({ name, body, css = '', page = 'size:A4;margin:12mm', hint = '印刷の窓で「PDF に保存」を選ぶと、PDF になります' }) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const doc = f.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${KK.util.esc(name)}</title><style>@page{${page}}${css}</style></head><body>${body}</body></html>`);
    doc.close();
    const prevTitle = document.title; document.title = name;
    setTimeout(() => {
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch (err) { KK.toast(`印刷の窓を開けませんでした：${err.message}`, { kind: 'danger' }); }
      setTimeout(() => { document.title = prevTitle; f.remove(); }, 1500);
    }, 50);
    KK.toast(hint, { kind: 'ok' });
  };

  const drop = (w) => { w.remove(); const i = windows.indexOf(w); if (i >= 0) windows.splice(i, 1); };
  KK.floating = function ({ id, title, icon, width = 560, body, foot = '', onClose, guard }) {
    const old = document.getElementById(id);
    if (old) (old.guarded ? old.dismiss() : drop(old));
    const w = el(`<section class="floating" id="${id}" role="dialog" aria-label="${esc(title)}" style="width:${width}px">
      <header class="floating__head"><i class="fa-solid ${icon}"></i><span class="floating__title">${esc(title)}</span><span class="spacer"></span>
        <button class="btn btn--ghost btn--icon" data-close title="閉じる (Esc)"><i class="fa-solid fa-xmark"></i></button></header>
      <div class="floating__body"></div><footer class="floating__foot"></footer></section>`);
    const bodyEl = w.querySelector('.floating__body');
    typeof body === 'string' ? (bodyEl.innerHTML = body) : bodyEl.appendChild(body);
    const footEl = w.querySelector('.floating__foot');
    footEl.innerHTML = foot; footEl.hidden = !foot;
    w.close = () => { drop(w); onClose && onClose(); };
    /** 利用者が閉じる（Esc・✕・閉じる）：入力の途中なら、戻る手段を出す */
    w.dismiss = () => {
      w.close();
      if (guard && w.dirty) KK.toast(`「${title}」を保存せずに閉じました`, { kind: 'warn', action: { icon: 'fa-pen', label: '入力に戻る', run: () => reopen(w, guard) } });
    };
    w.guarded = !!guard;
    if (guard) ['input', 'change', 'paste', 'drop'].forEach((t) => w.addEventListener(t, () => { w.dirty = true; }, true));
    w.querySelector('[data-close]').onclick = w.dismiss;
    w.addEventListener('mousedown', () => raise(w));
    drag(w, w.querySelector('.floating__head'));
    document.body.appendChild(w);
    windows.push(w); raise(w);
    return w;
  };
  function reopen(w, guard) {
    const cur = document.getElementById(w.id);
    if (cur === w) return;
    if (cur) cur.dismiss();
    document.body.appendChild(w); windows.push(w); raise(w);
    guard.onReopen && guard.onReopen(w);
  }
  // 入力の途中でタブを閉じる・読み込み直すときは、ブラウザの確認を出す
  window.addEventListener('beforeunload', (e) => { if (windows.some((w) => w.guarded && w.dirty)) e.preventDefault(); });
  function raise(w) { windows.forEach((x, i) => { x.style.zIndex = 40 + i; }); w.style.zIndex = 40 + windows.length; windows.splice(windows.indexOf(w), 1); windows.push(w); }
  function drag(w, handle) {
    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      const r = w.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => {
        w.style.left = Math.max(0, Math.min(window.innerWidth - 80, ev.clientX - dx)) + 'px';
        w.style.top = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) + 'px';
        w.style.right = 'auto';
      };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }
  KK.dismissTopWindow = () => { const w = windows[windows.length - 1]; if (w) { w.dismiss(); return true; } return false; };

  // ── メニュー（⋮）：危ない操作はここに入れる ──
  KK.menu = function (anchor, items) {
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    const m = el(`<div class="menu" role="menu">${items.map((it, i) => it.sep ? '<div class="menu__sep"></div>'
      : `<button class="menu__item${it.danger ? ' is-danger' : ''}" role="menuitem" data-i="${i}" ${it.disabled ? 'disabled' : ''} title="${esc(it.reason || '')}">
          <i class="fa-solid ${it.icon}"></i><span>${esc(it.label)}</span>${it.disabled && it.reason ? `<small>${esc(it.reason)}</small>` : ''}</button>`).join('')}</div>`);
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 8) + 'px';
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 8)) + 'px';
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; m.remove(); items[b.dataset.i].run(); });
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
    m.querySelector('button:not([disabled])')?.focus();
  };

  // ── 入力補助：全選択・桁数で自動移動・Enter で次／Shift+Enter で前 ──
  KK.wireFormAssist = function (root) {
    const fields = () => [...root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea, button[data-submit]')]
      .filter((x) => !x.disabled && x.offsetParent !== null);
    // 入った時点ですぐ全選択する（遅らせると、速く打った 1 文字目が選択されて上書きされる）。
    // マウスで入ったときは、離した瞬間に選択が外れるのを 1 回だけ防ぐ。
    let justFocused = null;
    root.addEventListener('focusin', (e) => {
      if (e.target.tagName !== 'INPUT' || !e.target.select) return;
      e.target.select(); justFocused = e.target;
    });
    root.addEventListener('mouseup', (e) => { if (e.target === justFocused) e.preventDefault(); justFocused = null; });
    root.addEventListener('keydown', () => { justFocused = null; }, true);
    // 日付の年・月・日：桁がそろったら次の欄へ移る。
    // 月・日は「1 文字目で桁が決まる」ときも移る（月は 2〜9、日は 4〜9。2 月だけは日の 3 も）。5 と打てば 05 になって日へ進む
    const digitsOf = (t) => t.value.normalize('NFKC').replace(/\D/g, '');
    const settled = (t, s) => {
      const n = Number(s);
      if (t.dataset.dt === 'm') return n >= 2;
      if (t.dataset.dt !== 'd') return false;
      const m = t.closest('[data-date]')?.querySelector('[data-dt="m"]');
      return n >= 4 || (n === 3 && !!m && Number(digitsOf(m)) === 2);
    };
    const flow = (t, typing) => {
      const len = Number(t.dataset.len || 0);
      if (!len) return;
      const s = digitsOf(t);
      let v = null;
      if (s.length >= len) v = s.slice(0, len);
      else if (typing && s.length === 1 && t.dataset.dt && settled(t, s)) v = s.padStart(len, '0');
      if (v === null) return;
      t.value = v;
      const f = fields(); f[f.indexOf(t) + 1]?.focus();
    };
    root.addEventListener('input', (e) => {
      if (e.isComposing) return; // 変換中は動かさない（確定したあとに compositionend で見る）
      // 消す操作では進めない（1 桁に減らしただけで移らないように）
      flow(e.target, !e.inputType || e.inputType.startsWith('insert'));
    });
    root.addEventListener('compositionend', (e) => flow(e.target, true));
    // 年・月のあとの / - . スペースで次の欄へ（1 月の 1、1 日の 1 のように 1 桁で進めたいとき）
    root.addEventListener('keydown', (e) => {
      const t = e.target;
      if (!t.dataset || !t.dataset.dt || t.dataset.dt === 'd' || e.isComposing || e.keyCode === 229) return;
      if (!['/', '-', '.', ' ', '／', '－', '．'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      const s = digitsOf(t); if (!s) return;
      if (t.dataset.dt === 'm') t.value = s.padStart(2, '0');
      const f = fields(); f[f.indexOf(t) + 1]?.focus();
    });
    // 月・日が 1 桁のまま欄を出たら 0 を補って見せる（値は読むときにも補うので、見た目をそろえるだけ）
    root.addEventListener('focusout', (e) => {
      const t = e.target;
      if (!t.dataset || (t.dataset.dt !== 'm' && t.dataset.dt !== 'd')) return;
      const s = digitsOf(t); if (s.length === 1) t.value = '0' + s;
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      if (e.target.tagName === 'TEXTAREA' && !e.ctrlKey) return;
      if (e.target.tagName === 'BUTTON') return;
      const f = fields(); const i = f.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      const next = f[i + (e.shiftKey ? -1 : 1)];
      if (next) next.focus();
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-today]'); if (!b) return;
      const [y, m, d] = KK.util.today().split('-');
      const ins = b.parentElement.querySelectorAll('input');
      ins[0].value = y; ins[1].value = m; ins[2].value = d;
      ins[0].dispatchEvent(new Event('change', { bubbles: true }));
      KK.flash(b.parentElement);
    });
  };

  /** 状態の札：アイコン＋文字＋色 */
  KK.badge = (s, extra = '') => `<span class="badge badge--${s.cls}"${s.viaChild ? ' title="構成の中の機器の状態"' : ''}><i class="fa-solid ${s.icon}"></i>${esc(s.label)}${s.viaChild ? '<i class="fa-solid fa-sitemap badge__via"></i>' : ''}${extra}</span>`;
  KK.kindTag = (a) => { const k = KK.rules.kind(a); return `<span class="kind kind--${k.id}"><i class="fa-solid ${k.icon}"></i>${esc(k.label)}</span>`; };
})();
