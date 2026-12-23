/* ── 校正内容の窓（型式ごと：分類と型式の「② 型式」の表の「校正内容」から開く） ──
   1 行 1 項目の表。変えたらすぐ保存し、通知の「元に戻す」で戻せる（保存ボタンなし。基本設計 1-5）。
   数値の項目は、合格基準を読んだ範囲（24.998 ～ 25.002 mm）をその場に出し、書き方の誤りを知らせる（1-6）。
   開いたまま、ほかの型式・ラインの校正の窓に移れる（非モーダル）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const S = () => KK.calSpec;

  let win = null;
  let ctx = null; // { owner, items, sample: asset|null, onChange, critOpen: Set（基準の文の欄を開いた数値の項目） }

  const digitOpts = (cur) => `<option value=""${cur === '' || cur == null ? ' selected' : ''}>機器どおり</option>${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}"${String(cur) === String(n) ? ' selected' : ''}>小数 ${n} 桁</option>`).join('')}`;
  const catOpts = (source, cur) => {
    const kind = source === 'measure' ? 'measure' : 'standard';
    return `<option value="">分類を問わない</option>${KK.repo.categories.list().filter((c) => c.kind === kind).map((c) => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}`;
  };
  const sel = (attr, entries, cur) => `<select class="input" ${attr}>${entries.map(([k, t]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(t.label || t)}</option>`).join('')}</select>`;

  /** 数値の項目の合格基準を読んだ範囲（根拠） */
  function rangeHint(it) {
    const r = S().parse(it.spec, it.nominal, it.target);
    if (r.none) return '<span class="sub">合格基準を入れると、ここに範囲を出します</span>';
    if (r.error) return `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(r.error)}</span>`;
    const unit = ctx.sample ? S().unitFor(it, ctx.sample) : '';
    return `<span class="cs-range"><i class="fa-solid fa-arrows-left-right-to-line"></i>${esc(S().TARGETS[it.target]?.label || '測定値')}${it.by === 'mean' ? '（平均）' : ''}が ${esc(S().rangeText(r, unit))}</span>`;
  }

  /** 基準の文の欄（ほかで使っている文を候補に出す） */
  const critInput = (it, ph) => `<input class="input" data-cs="criteria" list="csCriteria" value="${esc(it.criteria || '')}" placeholder="${esc(ph)}" aria-label="基準の文">`;

  function rowHtml(it, i, n) {
    const err = S().validateItem(it);
    const bad = (k) => (err[k] ? ' is-invalid' : '');
    const move = `<button type="button" class="btn btn--ghost btn--icon" data-cs-up="${i}" ${i ? '' : 'disabled'} title="上へ（Alt+↑）"><i class="fa-solid fa-arrow-up"></i></button>
      <button type="button" class="btn btn--ghost btn--icon" data-cs-down="${i}" ${i < n - 1 ? '' : 'disabled'} title="下へ（Alt+↓）"><i class="fa-solid fa-arrow-down"></i></button>
      <button type="button" class="btn btn--ghost btn--icon" data-cs-del="${i}" title="この項目を消す（元に戻せます）"><i class="fa-solid fa-trash-can"></i></button>`;
    const std = it.std || { source: '', categoryId: '' };
    const stdHtml = `<div class="cs-std">${sel(`data-cs="std.source" aria-label="使う標準器の種類"`, [['', { label: '使わない' }], ...Object.entries(S().SOURCES)], std.source || '')}
      ${std.source ? `<select class="input" data-cs="std.categoryId" aria-label="使う標準器の分類">${catOpts(std.source, std.categoryId)}</select>` : ''}</div>`;
    const kindSeg = `<div class="seg seg--small" role="radiogroup" aria-label="種類">${Object.entries(S().KINDS).map(([k, t]) =>
      `<button type="button" class="seg__btn" data-cs-kind="${k}" aria-pressed="${it.kind === k}" title="${esc(t.hint)}"><i class="fa-solid ${t.icon}"></i>${esc(t.label)}</button>`).join('')}</div>`;
    if (it.kind === 'judge') {
      return `<tr data-ci="${i}" class="cs-row cs-row--judge">
        <td class="cs-num">${i + 1}</td><td>${kindSeg}</td>
        <td><input class="input${bad('name')}" data-cs="name" value="${esc(it.name)}" placeholder="例：外観" aria-label="項目名"></td>
        <td colspan="5"><div class="cs-crit"><span class="sub">合格基準</span>${critInput(it, '例：スムーズに開閉できること')}</div>
          <span class="sub">使う印</span> ${Object.entries(S().MARKS).map(([k, m]) => `<label class="chk chk--inline"><input type="checkbox" data-cs-mark="${k}" ${(it.marks || []).includes(k) ? 'checked' : ''}>${esc(m.label)} ${esc(m.text)}</label>`).join('')}
          ${err.marks ? `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(err.marks)}</span>` : ''}</td>
        <td>${stdHtml}</td><td class="cs-act">${move}</td></tr>`;
    }
    const critShown = !!it.criteria || ctx.critOpen.has(it.id);
    return `<tr data-ci="${i}" class="cs-row">
      <td class="cs-num">${i + 1}</td><td>${kindSeg}</td>
      <td><input class="input${bad('name')}" data-cs="name" value="${esc(it.name)}" placeholder="例：器差 25 mm" aria-label="項目名"></td>
      <td><input class="input num${bad('nominal')}" data-cs="nominal" inputmode="decimal" value="${esc(it.nominal)}" placeholder="25.000" aria-label="基準値"></td>
      <td><input class="input${bad('spec')}" data-cs="spec" value="${esc(it.spec)}" placeholder="±0.002" aria-label="合格基準" title="±0.002／+0.003/-0.001／24.998～25.002／<=0.003">
        <div class="cs-hint">${rangeHint(it)}</div>
        ${critShown ? '' : `<button type="button" class="btn btn--ghost btn--small" data-cs-crit="${i}" title="数値のほかに守ることを文で足します（自動判定には使いません）"><i class="fa-solid fa-plus"></i>基準の文</button>`}</td>
      <td>${sel('data-cs="target" aria-label="判定する値"', Object.entries(S().TARGETS), it.target || 'value')}</td>
      <td><div class="cs-reps"><input class="input num${bad('reps')}" data-cs="reps" inputmode="numeric" value="${esc(it.reps)}" aria-label="初期の回数"><span class="sub">回</span></div>
        ${sel('data-cs="by" aria-label="判定に使う値"', Object.entries(S().BY), it.by || 'each')}</td>
      <td><select class="input" data-cs="digits" aria-label="表示桁">${digitOpts(it.digits)}</select></td>
      <td>${stdHtml}</td><td class="cs-act">${move}</td></tr>
      ${critShown ? `<tr data-ci="${i}" class="cs-critrow"><td colspan="2"></td><td colspan="8"><div class="cs-crit"><span class="sub">基準の文</span>${critInput(it, '例：中央と両端の 3 か所を測ること')}<span class="sub">自動判定には使いません</span></div></td></tr>` : ''}`;
  }

  function bodyHtml() {
    const n = ctx.items.length;
    // 写せる元：同じ分類の型式を先に、ほかの分類の型式・分類（型式を使わない分類）を後に。自分は除く
    const selfCat = ctx.owner.store === 'models' ? KK.repo.models.get(ctx.owner.id)?.categoryId : ctx.owner.id;
    const srcModels = KK.repo.models.list().filter((m) => !(ctx.owner.store === 'models' && m.id === ctx.owner.id) && m.calSpec?.items?.length);
    const srcCats = KK.repo.categories.list().filter((c) => !(ctx.owner.store === 'categories' && c.id === ctx.owner.id) && c.calSpec?.items?.length);
    const opt = (store, id, label, items) => `<option value="${store}:${id}">${esc(label)}（${esc(S().summary(items))}）</option>`;
    const same = srcModels.filter((m) => m.categoryId === selfCat);
    const other = srcModels.filter((m) => m.categoryId !== selfCat);
    const sources = [...same, ...other, ...srcCats];
    const copyOpts = `${same.length ? `<optgroup label="同じ分類の型式">${same.map((m) => opt('models', m.id, KK.inherit.modelLabel(m), m.calSpec.items)).join('')}</optgroup>` : ''}
      ${other.length ? `<optgroup label="ほかの分類の型式">${other.map((m) => opt('models', m.id, `${KK.repo.categories.get(m.categoryId)?.name || ''}：${KK.inherit.modelLabel(m)}`, m.calSpec.items)).join('')}</optgroup>` : ''}
      ${srcCats.length ? `<optgroup label="分類（型式を使わない分類）">${srcCats.map((c) => opt('categories', c.id, c.name, c.calSpec.items)).join('')}</optgroup>` : ''}`;
    const used = ctx.owner.store === 'models' ? KK.directory.modelUsage(ctx.owner.id) : KK.repo.categories.usage(ctx.owner.id);
    return `<div class="cs-top">
        <span class="sub">${used} 台が使う校正内容です。変えたらすぐに保存し、次の校正から使います（済んだ記録は、記録したときの内容のまま）。</span>
        <span class="spacer"></span>
        ${sources.length ? `<select class="input" data-cs-copy aria-label="ほかから写す"><option value="">ほかの型式・分類から写す…</option>${copyOpts}</select>` : ''}
      </div>
      <div class="cs-wrap"><table class="cs-grid">
        <thead><tr><th>#</th><th>種類</th><th>項目名</th><th>基準値</th><th>合格基準 <span class="sub">と範囲</span></th><th>判定する値</th><th>回数・判定に使う値</th><th>表示桁</th><th>使う標準器</th><th></th></tr></thead>
        <tbody>${ctx.items.map((it, i) => rowHtml(it, i, n)).join('')}</tbody></table>
        <datalist id="csCriteria">${S().criteriaUsed().map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
        ${n ? '' : `<div class="mgrid-empty">まだ項目がありません。下のボタンで、数値で測る項目（器差など）と、〇×で判定する項目（外観・摺動など）を足します。${sources.length ? '似た機器があれば、右上の「ほかの型式・分類から写す」で写してから直すと早く済みます。' : ''}</div>`}</div>
      <div class="cs-add">
        <button type="button" class="btn" data-cs-add="measure"><i class="fa-solid fa-ruler"></i>＋ 数値の項目</button>
        <button type="button" class="btn" data-cs-add="judge"><i class="fa-solid fa-list-check"></i>＋ 〇×の項目</button>
        <span class="sub">合格基準の書き方：±0.002（基準値から）／+0.003/-0.001／24.998～25.002／&lt;=0.003。判定する値を「器差」にすると、測定値 − 基準値 で比べます。</span>
      </div>`;
  }

  function render(focus) {
    const f = focus || (() => { const a = document.activeElement; const tr = a?.closest?.('[data-ci]'); return tr && a.dataset.cs ? `[data-ci="${tr.dataset.ci}"] [data-cs="${a.dataset.cs}"]` : null; })();
    const scroll = win.querySelector('.cs-wrap')?.scrollTop || 0;
    win.querySelector('.floating__body').innerHTML = bodyHtml();
    const w = win.querySelector('.cs-wrap'); if (w) w.scrollTop = scroll;
    if (f) { const x = win.querySelector(f); if (x) { x.focus(); } }
  }

  let saveTimer = null;
  async function save(label = '校正内容を保存しました', { now = false } = {}) {
    clearTimeout(saveTimer);
    const run = async () => {
      const owner = ctx.owner; const items = ctx.items.map((x) => ({ ...x }));
      const before = S().itemsOf(owner);
      if (JSON.stringify(before) === JSON.stringify(items)) return;
      try {
        await S().save(owner, items);
        KK.flash(win?.querySelector('.floating__head'));
        KK.toast(label, { undo: async () => { await S().save(owner, before); if (ctx && ctx.owner === owner) { ctx.items = before; render(); } ctx?.onChange?.(); } });
        ctx?.onChange?.();
      } catch (e) { KK.toast(`保存できませんでした：${e.message}`, { kind: 'danger' }); }
    };
    if (now) await run(); else saveTimer = setTimeout(run, 500);
  }

  function readRow(el) {
    const tr = el.closest('[data-ci]'); if (!tr) return null;
    const it = ctx.items[Number(tr.dataset.ci)];
    const k = el.dataset.cs;
    if (k === 'std.source') it.std = { source: el.value, categoryId: '' };
    else if (k === 'std.categoryId') it.std = { ...(it.std || {}), categoryId: el.value };
    else if (k === 'reps') it.reps = Number(KK.num.clean(el.value)) || el.value;
    else if (k === 'nominal') it.nominal = KK.num.clean(el.value) ?? el.value.trim();
    else it[k] = el.value;
    return it;
  }

  function open(owner, opt = {}) {
    const sample = opt.asset || (owner.store === 'models' ? KK.repo.assets.list().find((a) => a.modelId === owner.id) : KK.repo.assets.list().find((a) => a.categoryId === owner.id)) || null;
    ctx = { owner, items: S().itemsOf(owner), sample, onChange: opt.onChange, critOpen: new Set() };
    win = KK.floating({ id: 'calSpecWin', title: `校正内容：${owner.label}`, icon: 'fa-list-check', width: 1300, body: '',
      foot: '<span class="sub foot__hint">変えたらすぐに保存します（通知の「元に戻す」で戻せます）</span><button type="button" class="btn" data-close-cs>閉じる</button>',
      onClose: () => { clearTimeout(saveTimer); win = null; ctx = null; } });
    render();
    KK.wireFormAssist(win);
    win.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-close-cs]')) { save('校正内容を保存しました', { now: true }).then(() => win?.close()); return; }
      const add = t.closest('[data-cs-add]');
      if (add) { ctx.items.push(S().newItem(add.dataset.csAdd)); render(`[data-ci="${ctx.items.length - 1}"] [data-cs="name"]`); save('項目を足しました'); return; }
      const kd = t.closest('[data-cs-kind]');
      if (kd) {
        const i = Number(kd.closest('[data-ci]').dataset.ci); const cur = ctx.items[i];
        if (cur.kind === kd.dataset.csKind) return;
        ctx.items[i] = S().newItem(kd.dataset.csKind, { id: cur.id, name: cur.name, std: cur.std, criteria: cur.criteria || '' });
        render(`[data-ci="${i}"] [data-cs-kind="${kd.dataset.csKind}"]`); save('項目の種類を変えました'); return;
      }
      const cb = t.closest('[data-cs-crit]');
      if (cb) { const i = Number(cb.dataset.csCrit); ctx.critOpen.add(ctx.items[i].id); render(`[data-ci="${i}"] [data-cs="criteria"]`); return; }
      const mv = (dir, i) => { const j = i + dir; if (j < 0 || j >= ctx.items.length) return; [ctx.items[i], ctx.items[j]] = [ctx.items[j], ctx.items[i]]; render(`[data-ci="${j}"] [data-cs-${dir < 0 ? 'up' : 'down'}="${j}"]`); KK.flash(win.querySelector(`[data-ci="${j}"]`)); save('並びを変えました'); };
      const up = t.closest('[data-cs-up]'); if (up) { mv(-1, Number(up.dataset.csUp)); return; }
      const dn = t.closest('[data-cs-down]'); if (dn) { mv(1, Number(dn.dataset.csDown)); return; }
      const del = t.closest('[data-cs-del]');
      if (del) { const i = Number(del.dataset.csDel); const name = ctx.items[i].name || `${i + 1} 行目`; ctx.items.splice(i, 1); render(); save(`「${name}」を消しました`, { now: true }); }
    });
    win.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-cs-copy]')) {
        const [store, id] = t.value.split(':');
        const src = store === 'categories' ? KK.repo.categories.get(id) : KK.repo.models.get(id); if (!src) return;
        const name = store === 'categories' ? src.name : KK.inherit.modelLabel(src);
        const add = src.calSpec.items.map((x) => ({ ...JSON.parse(JSON.stringify(x)), id: KK.util.uid('ci') }));
        const before = ctx.items.length;
        ctx.items.push(...add); render(); KK.flash(win.querySelector('.cs-grid tbody'));
        save(`${name} から ${add.length} 項目を${before ? '後ろに足しました' : '写しました'}（基準値・合格基準を確かめてください）`, { now: true }); return;
      }
      const mk = t.dataset.csMark;
      if (mk) {
        const it = ctx.items[Number(t.closest('[data-ci]').dataset.ci)];
        const set = new Set(it.marks || []); t.checked ? set.add(mk) : set.delete(mk);
        it.marks = Object.keys(S().MARKS).filter((k) => set.has(k)); render(); save(); return;
      }
      if (t.dataset.cs) {
        readRow(t);
        if (['std.source', 'target', 'by', 'digits', 'std.categoryId'].includes(t.dataset.cs)) render();
        save();
      }
    });
    win.addEventListener('input', (e) => {
      const t = e.target; if (!t.dataset.cs || t.tagName === 'SELECT') return;
      const it = readRow(t);
      if (['spec', 'nominal'].includes(t.dataset.cs) && it) { const h = t.closest('tr').querySelector('.cs-hint'); if (h) h.innerHTML = rangeHint(it); }
      save();
    });
    win.addEventListener('keydown', (e) => {
      if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const tr = e.target.closest('[data-ci]'); if (!tr) return;
      e.preventDefault(); win.querySelector(`[data-cs-${e.key === 'ArrowUp' ? 'up' : 'down'}="${tr.dataset.ci}"]`)?.click();
    });
    if (!ctx.items.length) setTimeout(() => win?.querySelector('[data-cs-add="measure"]')?.focus(), 0);
  }

  KK.calSpecUi = { open, isOpen: () => !!win };
})();
