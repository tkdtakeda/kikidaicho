/* ── 校正の項目と合格基準の窓（非モーダル） ──
   型式・分類：項目の表を作る（1 行 1 項目。Excel から貼り付け・ほかの型式から写す）。
   機器：型式の項目を見せ、この機器だけ違う合格範囲・使わない項目だけを決める。
   どこからでも data-calspec="model:ID / category:ID / asset:ID" のボタンで開ける。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, uid } = KK.util;
  const M = () => KK.measure;

  const TYPES = { value: { label: '測定値', icon: 'fa-solid fa-ruler' }, check: { label: '〇×', icon: 'fa-regular fa-circle' } };
  const COLS = [['label', '項目名'], ['nominal', '基準値'], ['unit', '単位'], ['lower', '下限'], ['upper', '上限'], ['tolUnit', '許容の単位'], ['times', '回数'], ['criterion', '判定のしかた']];
  const NOT_FOR = { value: ['criterion'], check: ['nominal', 'unit', 'lower', 'upper', 'tolUnit', 'times'] };

  const NUMS = ['nominal', 'lower', 'upper', 'times'];

  let win = null; let st = null; // { type, id, items, ov, errors }

  const target = () => KK.repo[{ model: 'models', category: 'categories', asset: 'assets' }[st.type]].get(st.id);
  const nameOf = (type, x) => (type === 'model' ? `${KK.repo.categories.get(x.categoryId)?.name || ''} ${KK.inherit.modelLabel(x)}` : type === 'category' ? `${x.name}（分類の既定）` : `${KK.rules.category(x).name} ${KK.rules.identity(x)}`);
  const categoryOf = () => KK.repo.categories.get(st.type === 'category' ? st.id : target()?.categoryId);
  const defaultUnit = () => (st.type === 'model' ? target()?.unit : null) ?? categoryOf()?.unit ?? '';

  const unitOptions = (cur, pct) => [...new Set([...KK.units.list(), ...(pct ? [M().PCT] : []), cur ?? ''])]
    .map((u) => `<option value="${esc(u)}"${u === (cur ?? '') ? ' selected' : ''}>${esc(pct && u === M().PCT ? '%（基準値の）' : KK.units.label(u))}</option>`).join('');

  // ── 型式・分類：項目の表 ──
  function rowHtml(it, i) {
    const cell = ([k, label]) => {
      if (NOT_FOR[it.type].includes(k)) return '<td class="is-na"></td>';
      const attr = `data-k="${k}" aria-label="${label}"`;
      if (k === 'unit' || k === 'tolUnit') return `<td><select class="input" ${attr}>${unitOptions(it[k], k === 'tolUnit')}</select></td>`;
      const ph = k === 'label' ? (it.type === 'check' ? '例：外観' : it.nominal ? '空欄なら基準値' : '例：器差') : k === 'criterion' ? '例：傷・打痕がないこと' : k === 'times' ? '1' : '';
      return `<td class="k-${k}"><input class="input" ${attr} value="${esc(it[k] ?? '')}" placeholder="${ph}"${NUMS.includes(k) ? ' inputmode="decimal"' : ''}></td>`;
    };
    const err = st.errors[it.id];
    return `<tr data-row="${esc(it.id)}" class="${err ? 'is-bad' : ''}"><td><button type="button" class="btn btn--ghost btn--small cs-type" data-type title="押すと 測定値 ⇄ 〇× を切り替えます"><i class="${TYPES[it.type].icon}"></i>${TYPES[it.type].label}</button></td>
      ${COLS.map(cell).join('')}
      <td class="cs-act"><button type="button" class="btn btn--ghost btn--icon" data-up title="上へ（Alt+↑）" ${i ? '' : 'disabled'}><i class="fa-solid fa-arrow-up"></i></button><button type="button" class="btn btn--ghost btn--icon" data-down title="下へ（Alt+↓）" ${i < st.items.length - 1 ? '' : 'disabled'}><i class="fa-solid fa-arrow-down"></i></button><button type="button" class="btn btn--ghost btn--icon" data-del title="この行を消す"><i class="fa-solid fa-xmark"></i></button></td></tr>
      ${err ? `<tr class="cs-err"><td></td><td colspan="${COLS.length + 1}"><span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(err)}</span></td></tr>` : ''}`;
  }
  /** 写せる元：項目を持つほかの型式・分類（同じ分類を先に） */
  function sources() {
    const cid = categoryOf()?.id;
    const list = [...KK.repo.models.list().map((m) => ['model', m]), ...KK.repo.categories.list().map((c) => ['category', c])]
      .filter(([t, x]) => x.calItems?.length && !(t === st.type && x.id === st.id));
    const near = ([t, x]) => ((t === 'category' ? x.id : x.categoryId) === cid ? 0 : 1);
    return list.sort((a, b) => near(a) - near(b));
  }
  function editorHtml() {
    const src = sources(); const cat = categoryOf();
    const inherited = st.type === 'model' && !st.items.length && cat?.calItems?.length;
    return `
      <p class="hint">〇は「読み − 基準値」が下限〜上限に入ったとき。基準値が空なら、読みそのものを比べます。上限だけ入れると下限は − 側に同じ値が入ります（片側だけにするなら消します）。回数を 2 以上にすると、全部の読みが範囲に入れば〇です。</p>
      ${inherited ? `<div class="notice notice--info"><i class="fa-solid fa-circle-info"></i><span>この型式だけの基準はありません。分類「${esc(cat.name)}」の既定（${cat.calItems.length} 項目）を使っています。</span></div>` : ''}
      ${st.items.length ? `<table class="cs-tbl"><thead><tr><th>種類</th>${COLS.map(([, l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead><tbody>${st.items.map(rowHtml).join('')}</tbody></table>`
        : '<p class="sub cs-empty">項目はまだありません。</p>'}
      <div class="cs-add"><button type="button" class="btn btn--small" data-add="value"><i class="fa-solid fa-plus"></i>測定値の行</button>
        <button type="button" class="btn btn--small" data-add="check"><i class="fa-solid fa-plus"></i>〇×の行</button>
        ${src.length ? `<select class="input" data-copy aria-label="ほかの型式から写す"><option value="">ほかの型式から写す…</option>${src.map(([t, x]) => `<option value="${t}:${esc(x.id)}">${esc(nameOf(t, x))}（${x.calItems.length}）</option>`).join('')}</select>` : ''}
        <span class="hint">Excel の表は、入れたい左上の欄で Ctrl+V</span></div>`;
  }

  // ── 機器：例外 ──
  function overrideHtml() {
    const o = M().ownerOf(target()); const ownerName = nameOf(o.type, KK.repo[o.type === 'model' ? 'models' : 'categories'].get(o.id) || { name: '' });
    const link = `<button type="button" class="btn btn--small" data-calspec="${o.type}:${esc(o.id)}"><i class="fa-solid fa-pen"></i>${o.items.length ? '基準を編集' : '基準を決める'}</button>`;
    if (!o.items.length) return `<div class="notice notice--info"><i class="fa-solid fa-circle-info"></i><span>「${esc(ownerName)}」の校正の項目がまだありません。先に項目と合格基準を決めてください。</span>${link}</div>`;
    return `<div class="notice notice--info"><i class="fa-solid fa-circle-info"></i><span>「<b>${esc(ownerName)}</b>」の基準を使います。この機器だけ違うところを入れてください（空欄は元のまま）。</span>${link}</div>
      <table class="cs-tbl"><thead><tr><th>使う</th><th>項目</th><th>元の合格範囲</th><th>この機器の下限</th><th>この機器の上限</th><th></th></tr></thead><tbody>${o.items.map((it) => {
        const v = st.ov[it.id] || {}; const err = st.errors[it.id];
        const inp = (k) => (it.type === 'check' ? '' : `<input class="input" data-ov="${k}" inputmode="decimal" value="${esc(v[k] ?? '')}" placeholder="${esc(it[k] || 'なし')}" ${v.off ? 'disabled' : ''} aria-label="${esc(M().nameOf(it))}の${k === 'lower' ? '下限' : '上限'}">`);
        return `<tr data-row="${esc(it.id)}" class="${v.off ? 'is-off' : ''}"><td><input type="checkbox" data-use ${v.off ? '' : 'checked'} aria-label="${esc(M().nameOf(it))}を使う"></td><th scope="row">${esc(M().nameOf(it))}</th><td>${esc(M().rangeText(it))}</td><td>${inp('lower')}</td><td>${inp('upper')}</td>
          <td>${err ? `<span class="field-error">${esc(err)}</span>` : it.type === 'check' ? '' : `<span class="sub">${esc(it.tolUnit ?? it.unit ?? '')}</span>`}</td></tr>`;
      }).join('')}</tbody></table>`;
  }

  // ── 読む・描く ──
  function read() {
    win.querySelectorAll('[data-row]').forEach((tr) => {
      const id = tr.dataset.row;
      if (st.type === 'asset') {
        const v = {};
        if (!tr.querySelector('[data-use]').checked) v.off = true;
        tr.querySelectorAll('[data-ov]').forEach((el) => { const s = el.value.trim(); if (s) v[el.dataset.ov] = KK.num.clean(s) ?? s; });
        if (Object.keys(v).length) st.ov[id] = v; else delete st.ov[id];
        return;
      }
      const it = st.items.find((x) => x.id === id);
      tr.querySelectorAll('[data-k]').forEach((el) => { const s = el.value.trim(); it[el.dataset.k] = NUMS.includes(el.dataset.k) ? KK.num.clean(s) ?? s : s; });
    });
  }
  function render(focus) {
    win.querySelector('.floating__body').innerHTML = st.type === 'asset' ? overrideHtml() : editorHtml();
    if (focus) win.querySelector(focus)?.focus();
  }
  const rowSel = (id, k) => `[data-row="${CSS.escape(id)}"] [data-k="${k}"]`;

  function blank(type) {
    const last = [...st.items].reverse().find((x) => x.type === type);
    const base = { id: uid('ci'), type, label: '' };
    if (type === 'check') return { ...base, criterion: '' };
    // 単位と許容は前の行と同じことが多いので写しておく
    return { ...base, nominal: '', unit: last?.unit ?? defaultUnit(), lower: last?.lower ?? '', upper: last?.upper ?? '', tolUnit: last?.tolUnit ?? last?.unit ?? defaultUnit(), times: last?.times ?? '' };
  }
  function add(type) { read(); const it = blank(type); st.items.push(it); render(rowSel(it.id, type === 'value' ? 'nominal' : 'label')); }
  function setType(it, type) { const b = blank(type); const label = it.label; const id = it.id; Object.keys(it).forEach((k) => delete it[k]); Object.assign(it, b, { id, label }); }
  function move(id, step) {
    read(); const i = st.items.findIndex((x) => x.id === id); const j = i + step;
    if (j < 0 || j >= st.items.length) return;
    [st.items[i], st.items[j]] = [st.items[j], st.items[i]];
    render(rowSel(id, 'label')); KK.flash(win.querySelector(`[data-row="${CSS.escape(id)}"]`));
  }

  /** Excel の貼り付け：今の欄から右・下へ。行は足りなければ足す。入らなかった値は知らせる */
  function paste(e) {
    const el = e.target.closest('[data-k]'); const text = e.clipboardData?.getData('text/plain') || '';
    if (!el || !/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return;
    e.preventDefault(); read();
    const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const first = st.items.findIndex((x) => x.id === el.closest('[data-row]').dataset.row);
    const type = st.items[first].type; const lost = [];
    const cols = COLS.filter(([k]) => !NOT_FOR[type].includes(k)); const c0 = cols.findIndex(([k]) => k === el.dataset.k);
    const units = new Map([...KK.units.list(), M().PCT].map((u) => [String(u).normalize('NFKC'), u]));
    let at = first;
    lines.forEach((cells, i) => {
      if (i) { at++; if (!st.items[at] || st.items[at].type !== type) st.items.splice(at, 0, blank(type)); }
      const it = st.items[at]; const had = { ...it };
      cells.forEach((raw, j) => {
        const v = raw.trim(); const k = cols[c0 + j]?.[0];
        if (!k) { if (v) lost.push(v); return; }
        if (k === 'unit' || k === 'tolUnit') { const u = units.get(v.normalize('NFKC').replace(/^um$/i, 'μm')); if (u === undefined) lost.push(v); else it[k] = u; } else it[k] = NUMS.includes(k) ? KK.num.clean(v) ?? v : v;
      });
      if (it.unit !== had.unit && cells.length <= cols.findIndex(([k]) => k === 'tolUnit') - c0 && had.tolUnit === had.unit) it.tolUnit = it.unit;
    });
    win.dirty = true; render(rowSel(st.items[at].id, el.dataset.k));
    const names = cols.slice(c0, c0 + Math.max(...lines.map((l) => l.length))).map(([, l]) => l).join('・');
    KK.toast(`${lines.length} 行を「${names}」の列に貼り付けました${lost.length ? `。${lost.length} 個の値が入りませんでした（${lost.slice(0, 3).join('、')}）。単位は先に一覧へ足してください` : ''}`, { kind: lost.length ? 'warn' : 'ok' });
  }

  async function submit() {
    read(); st.errors = {};
    if (st.type === 'asset') {
      M().ownerOf(target()).items.forEach((it) => { const v = st.ov[it.id]; if (v && !v.off) { const m = M().check({ ...it, ...v }); if (m) st.errors[it.id] = m; } });
    } else st.items.forEach((it) => { const m = M().check(it); if (m) st.errors[it.id] = m; });
    const bad = Object.keys(st.errors)[0];
    if (bad) { render(); win.querySelector(`[data-row="${CSS.escape(bad)}"] input:not([type=checkbox])`)?.focus(); KK.toast('入力を確認してください', { kind: 'warn' }); return; }
    try {
      const undo = st.type === 'asset' ? await M().saveOverrides(st.id, st.ov) : await M().saveItems(st.type, st.id, st.items);
      KK.toast(`${nameOf(st.type, target())} の校正の基準を保存しました`, { undo });
      win.close();
    } catch (e) { KK.toast(`保存できませんでした：${e.message}`, { kind: 'danger' }); }
  }

  function open(type, id) {
    const next = { type, id, items: [], ov: {}, errors: {} };
    const x = KK.repo[{ model: 'models', category: 'categories', asset: 'assets' }[type]]?.get(id); if (!x) return;
    next.items = (x.calItems || []).map((it) => ({ ...it })); next.ov = JSON.parse(JSON.stringify(x.calOverrides || {}));
    const w = KK.floating({ id: 'calSpec', title: `校正の項目と合格基準：${nameOf(type, x)}`, icon: 'fa-list-check', width: type === 'asset' ? 720 : 980, body: '',
      foot: '<span class="sub foot__hint">Enter で次の欄／Ctrl+Enter で保存</span><button type="button" class="btn" data-close-spec>閉じる</button><button type="button" class="btn btn--primary" data-submit><i class="fa-solid fa-check"></i>保存する</button>',
      onClose: () => { if (win === w) win = null; }, guard: { onReopen: () => { win = w; st = next; } } });
    win = w; st = next;
    render();
    KK.wireFormAssist(w);
    w.addEventListener('click', (e) => {
      const t = e.target; const id2 = t.closest('[data-row]')?.dataset.row;
      if (t.closest('[data-submit]')) submit();
      else if (t.closest('[data-close-spec]')) w.dismiss();
      else if (t.closest('[data-add]')) { w.dirty = true; add(t.closest('[data-add]').dataset.add); }
      else if (t.closest('[data-del]')) { w.dirty = true; read(); st.items = st.items.filter((x2) => x2.id !== id2); render(); }
      else if (t.closest('[data-up]')) { w.dirty = true; move(id2, -1); } else if (t.closest('[data-down]')) { w.dirty = true; move(id2, 1); }
      else if (t.closest('[data-type]')) { w.dirty = true; read(); const it = st.items.find((x2) => x2.id === id2); setType(it, it.type === 'value' ? 'check' : 'value'); render(rowSel(id2, 'label')); }
    });
    w.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-copy]') && t.value) {
        const [ty, sid] = t.value.split(':'); read();
        const src = KK.repo[ty === 'model' ? 'models' : 'categories'].get(sid);
        st.items.push(...src.calItems.map((it) => ({ ...it, id: uid('ci') }))); render();
        KK.toast(`${nameOf(ty, src)} から ${src.calItems.length} 項目を写しました。まだ保存していません`, { kind: 'info' });
      } else if (t.matches('[data-use]')) { read(); render(); }
      else if (t.matches('[data-k="upper"]')) {
        const lo = t.closest('tr').querySelector('[data-k="lower"]'); const it = t.closest('tr').querySelector('[data-k="nominal"]'); const v = KK.num.clean(t.value);
        if (v && !/^-/.test(v) && Number(v) && !lo.value.trim() && it.value.trim()) { lo.value = `-${v}`; KK.flash(lo); }
      }
    });
    w.addEventListener('input', (e) => { // 直し始めた行の理由は消す
      const tr = e.target.closest('tr.is-bad'); if (tr) { tr.classList.remove('is-bad'); tr.nextElementSibling?.remove(); delete st.errors[tr.dataset.row]; }
    });
    w.addEventListener('paste', paste);
    w.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); submit(); return; }
      const row = e.target.closest('[data-row]');
      if (e.altKey && row && st.type !== 'asset' && ['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); w.dirty = true; move(row.dataset.row, e.key === 'ArrowUp' ? -1 : 1); }
    });
    // 最後の行の最後の欄で Enter：次の行を足す
    w.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.ctrlKey || e.shiftKey || e.isComposing || st.type === 'asset') return;
      const all = [...w.querySelectorAll('[data-k]')];
      if (e.target !== all[all.length - 1]) return;
      e.preventDefault(); e.stopPropagation(); add(st.items[st.items.length - 1].type);
    }, true);
    setTimeout(() => w.querySelector('.cs-tbl .input, [data-add]')?.focus(), 0);
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-calspec]'); if (!b) return;
    const [type, id] = b.dataset.calspec.split(':'); open(type, id);
  });
  // 機器の例外を開いたまま型式の基準を変えたら、元の項目を描き直す
  KK.bus.on('data:changed', ({ what }) => { if (win && st.type === 'asset' && ['models', 'categories', 'replace'].includes(what) && target()) { read(); render(); } });

  /** 「5 項目（型式）・例外 1」のような短い文 */
  const summary = (a) => {
    const o = M().ownerOf(a); const n = M().overrideCount(a);
    return o.items.length ? `${o.items.length} 項目（${o.type === 'model' ? '型式' : '分類'}の基準）${n ? `・この機器だけの例外 ${n}` : ''}` : '';
  };
  KK.calSpec = { open, summary };
})();
