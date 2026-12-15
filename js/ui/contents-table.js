/* ── セットの中身の表（登録の窓の中） ──
   セット（中身の分類を持つ分類の機器）の登録の窓で、中身を 1 行 1 個で入れる。
   ・見分ける項目（例：標準器名）は「セット名-呼び寸法」を自動で入れる。打てば直せる（その行は自動をやめる）
   ・Enter で次の欄、↑↓で上下の行、Excel からの貼り付け（タブ・改行区切り）で行と列をまとめて埋める
   ・最後の行はいつも空。打つと次の空の行が出る
   ・保存はセットのあと（新しいセットにも中身を入れられる）。保存の前に全行を確かめ、1 つでも誤りがあれば書かない
   ・列は中身の分類の「③ 詳細と編集の窓に出すもの」に従う。外した列は畳んで隠し（値は持ったまま）、
     見分ける項目・必須の項目・自動の名前に使う数値の項目はいつも出す。［ほかの列も出す］で一時的に全部出せる
   表の状態は DOM が持つ（描き直すときは snapshot() で拾って html() に戻す）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;

  /** 中身の分類（セットの分類を親にする分類） */
  const contentCats = (cat) => (cat ? KK.setupCatView.contentsOf(cat) : []);
  /** ［ほかの列も出す］を押した中身の分類（窓を描き直しても保つ） */
  const showAll = new Set();

  /**
   * 列：見分ける項目を先頭に、番号・名称と大分類の共通項目、分類だけの項目（型式で決める項目は除く）
   * id は builtin の id か、項目の key
   */
  function columns(ccat, locationId) {
    const viaModel = KK.conform.usesModel(ccat);
    const cf = KK.catFields(ccat);
    const sp = R.idSpec({ categoryId: ccat.id, locationId });
    const kindCols = KK.kindFields.list(ccat.kind)
      .filter((f) => (f.textual || !f.builtin) && KK.useField(ccat, f.id) && !(viaModel && f.place === 'model'))
      .map((f) => (f.builtin ? { id: f.id, cv: `f:${f.id}`, label: KK.fieldLabel(ccat, f.id), builtin: true, alnum: f.format === 'alnum' }
        : { id: f.id, cv: `f:${f.id}`, label: KK.fieldLabel(ccat, f.id), def: cf.find((x) => x.key === f.id), alnum: f.format === 'alnum' }));
    const own = (ccat.fields || []).filter((f) => !(viaModel && f.place === 'model')).map((f) => ({ id: f.key, cv: `f:p:${f.key}`, label: f.label, def: f }));
    const cols = [...kindCols, ...own].filter((c) => c.builtin || c.def);
    cols.sort((x, y) => (y.id === sp.fid) - (x.id === sp.fid));
    const key = own.find((c) => c.def.type === 'number')?.id || null;
    // ③ で外した列は畳む。見分ける項目・必須・自動の名前に使う項目は、入れないと保存できない／名前が付かないので出す
    const hidden = KK.childView.isContents(ccat) ? KK.childView.hidden(ccat) : new Set();
    cols.forEach((c) => { c.opt = hidden.has(c.cv) && c.id !== sp.fid && c.id !== key && !c.def?.required; });
    return { cols, fid: sp.fid, key };
  }

  /** 自動で付ける名前：「セット名-呼び寸法」。セットと中身の見分ける項目が同じときだけ */
  function autoName(setIdent, keyVal) {
    const s = String(setIdent || '').trim(); const k = String(keyVal || '').trim();
    // 表示桁の 0（1.0000）は名前に入れない
    const c = KK.num.clean(k);
    const t = c == null ? k : (c.includes('.') ? c.replace(/0+$/, '').replace(/\.$/, '') : c);
    return s && k ? `${s}-${t}` : '';
  }

  /** 桁の基準にする中身の機器（分類の最小表示量で決める） */
  const ctxOf = (ccat, set) => ({ categoryId: ccat.id, parentId: set.setId || null, props: {} });
  const valueOf = (a, c) => (c.builtin ? a?.[c.id] ?? '' : a?.props?.[c.id] ?? '');

  function cellHtml(c, val, ctxA) {
    const a = `data-ct="${esc(c.id)}" aria-label="${esc(c.label)}"`;
    const t = c.def?.type;
    if (t === 'select') return `<select class="input ctab__in" ${a}><option value=""></option>${(c.def.options || []).map((o) => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (t === 'number') {
      const d = KK.num.fieldDigits(c.def, ctxA);
      return `<input class="input ctab__in ctab__in--num" ${a} inputmode="decimal" value="${esc(KK.num.format(val, d).text)}">`;
    }
    const ph = t === 'date' ? ' placeholder="2026-12-10"' : '';
    return `<input class="input ctab__in" ${a} value="${esc(val)}"${c.alnum ? ' data-alnum' : ''}${ph}>`;
  }

  /** 列の class：見分ける項目の欄・畳んだ列 */
  const colCls = (c, spec) => {
    const k = [c.id === spec.fid ? 'ctab__id' : '', c.opt ? 'ctab__opt' : ''].filter(Boolean).join(' ');
    return k ? ` class="${k}"` : '';
  };
  /** 今見えている列（貼り付けの並びに使う） */
  const visibleCols = (spec, box) => spec.cols.filter((c) => !c.opt || box.classList.contains('is-all'));

  function rowHtml(ccat, spec, row, n, ctxA) {
    const isNew = !row.id;
    return `<tr data-ct-row data-id="${esc(row.id || '')}" data-auto="${row.auto ? 1 : 0}">
      <td class="ctab__no">${isNew ? '<i class="fa-solid fa-plus" title="新しく足す行"></i>' : n}</td>
      ${spec.cols.map((c) => `<td${colCls(c, spec)}>${cellHtml(c, row.vals[c.id] ?? '', ctxA)}</td>`).join('')}
      <td class="ctab__act">${isNew ? '<button type="button" class="btn btn--ghost btn--icon" data-ct-del title="この行を外す"><i class="fa-solid fa-xmark"></i></button>'
        : `<button type="button" class="btn btn--ghost btn--icon" data-ct-open="${esc(row.id)}" title="この中身の詳細を開く"><i class="fa-solid fa-arrow-up-right-from-square"></i></button>`}</td></tr>`;
  }

  /** 保存してある中身を行にする */
  function storedRows(ccat, spec, setId, setIdent) {
    if (!setId) return [];
    return KK.repo.assets.children(setId).filter((a) => a.categoryId === ccat.id && a.state !== 'retired')
      .sort(R.compareIdentity).map((a) => {
        const vals = {}; spec.cols.forEach((c) => { vals[c.id] = String(valueOf(a, c)); });
        return { id: a.id, vals, auto: !!spec.key && vals[spec.fid] === autoName(setIdent, vals[spec.key]) };
      });
  }
  const blank = () => ({ id: '', vals: {}, auto: true });

  /**
   * 表の HTML。set：{ cat, setId, setIdent, locationId, state }、snap：描き直す前の行（なければ保存してある中身から）
   */
  function html(set, snap) {
    const cats = contentCats(set.cat);
    if (!cats.length) return '';
    return cats.map((ccat) => {
      const spec = columns(ccat, set.locationId);
      const rows = snap?.[ccat.id] || [...storedRows(ccat, spec, set.setId, set.setIdent), blank()];
      if (!rows.length || rows[rows.length - 1].id || Object.values(rows[rows.length - 1].vals).some((x) => x)) rows.push(blank());
      const keyLabel = spec.key ? spec.cols.find((c) => c.id === spec.key).label : '';
      const fidLabel = spec.cols.find((c) => c.id === spec.fid)?.label || '';
      const opts = spec.cols.filter((c) => c.opt);
      const all = showAll.has(ccat.id);
      const toggle = opts.length ? `<button type="button" class="btn btn--ghost btn--small ctab__all" data-ct-all title="${esc(opts.map((c) => c.label).join('・'))}">${all
        ? '<i class="fa-solid fa-compress"></i>選んだ列だけにする' : `<i class="fa-solid fa-table-columns"></i>ほかの列も出す（${opts.length}）`}</button>` : '';
      return `<div class="field span-6 ctab${all ? ' is-all' : ''}" data-ct-cat="${esc(ccat.id)}">
        <div class="ctab__head"><label><i class="fa-solid fa-boxes-stacked"></i> 中身（${esc(ccat.name)}） <span class="sub">${rows.filter((r) => r.id).length} 個登録済み</span></label>${toggle}</div>
        <div class="ctab__wrap"><table class="ctab__table"><thead><tr><th class="ctab__no">#</th>
          ${spec.cols.map((c) => `<th${colCls(c, spec)}>${esc(c.label)}${c.id === spec.fid ? '<span class="req">*</span>' : ''}${c.def?.unit ? `<span class="sub"> ${esc(c.def.unit)}</span>` : ''}</th>`).join('')}<th></th></tr></thead>
          <tbody>${rows.map((r, i) => rowHtml(ccat, spec, r, i + 1, ctxOf(ccat, set))).join('')}</tbody></table></div>
        <span class="hint">1 行が 1 個です。Enter で次の欄、↑↓で上下の行、Excel の表を貼り付けると行と列をまとめて埋めます。
          ${spec.key && fidLabel ? `${esc(fidLabel)}は「セットの${esc(fidLabel)}-${esc(keyLabel)}」を自動で入れます（打てば直せます）。` : ''}
          設置先・状態はセットに合わせ、メーカー・校正区分・校正会社はセットから引き継ぎます。
          ${opts.length ? `列は「${esc(ccat.name)}」の ③ 詳細と編集の窓に出すもので選べます（畳んだ列の値はそのまま残ります）` : ''}</span>
        <ul class="ctab__errs" data-ct-errs></ul></div>`;
    }).join('');
  }

  // ── 表の状態を読む ──
  const rowEls = (box) => [...box.querySelectorAll('[data-ct-row]')];
  function readRow(tr) {
    const vals = {};
    tr.querySelectorAll('[data-ct]').forEach((el) => { vals[el.dataset.ct] = el.value.trim(); });
    return { id: tr.dataset.id || '', vals, auto: tr.dataset.auto === '1' };
  }
  const isBlankRow = (r) => !r.id && !Object.values(r.vals).some((x) => x);
  /** 描き直しのために今の行を拾う */
  function snapshot(root) {
    const out = {};
    root.querySelectorAll('[data-ct-cat]').forEach((box) => { out[box.dataset.ctCat] = rowEls(box).map(readRow); });
    return out;
  }

  // ── 自動の名前 ──
  function syncRow(tr, spec, setIdent) {
    if (tr.dataset.auto !== '1' || !spec.key) return;
    const el = tr.querySelector(`[data-ct="${CSS.escape(spec.fid)}"]`);
    const k = tr.querySelector(`[data-ct="${CSS.escape(spec.key)}"]`)?.value;
    const name = autoName(setIdent, k);
    if (el && el.value !== name && (name || !tr.dataset.id)) { el.value = name; if (name) KK.flash(el); }
  }
  /** セットの名前が変わったら、自動の行の名前を付け直す */
  function syncNames(root, set) {
    root.querySelectorAll('[data-ct-cat]').forEach((box) => {
      const ccat = KK.repo.categories.get(box.dataset.ctCat); if (!ccat) return;
      const spec = columns(ccat, set.locationId);
      rowEls(box).forEach((tr) => syncRow(tr, spec, set.setIdent));
    });
  }

  /** 最後の行が埋まり始めたら、空の行を足す */
  function ensureBlank(box, set) {
    const rows = rowEls(box);
    const last = rows[rows.length - 1];
    if (last && isBlankRow(readRow(last))) return;
    const ccat = KK.repo.categories.get(box.dataset.ctCat);
    box.querySelector('tbody').insertAdjacentHTML('beforeend', rowHtml(ccat, columns(ccat, set.locationId), blank(), rows.length + 1, ctxOf(ccat, set)));
  }

  /**
   * 表の操作をつなぐ。getSet：今のセットの値 { cat, setId, setIdent, locationId, state } を返す関数
   */
  function wire(root, getSet) {
    root.addEventListener('input', (e) => {
      const el = e.target.closest('[data-ct]'); if (!el) return;
      const tr = el.closest('[data-ct-row]'); const box = el.closest('[data-ct-cat]');
      const set = getSet();
      const spec = columns(KK.repo.categories.get(box.dataset.ctCat), set.locationId);
      // 名前を自分で打ったら、その行は自動をやめる（消せば自動に戻る）
      if (el.dataset.ct === spec.fid) tr.dataset.auto = el.value.trim() ? '0' : '1';
      else syncRow(tr, spec, set.setIdent);
      tr.classList.remove('is-err'); el.classList.remove('is-invalid');
      ensureBlank(box, set);
    });
    root.addEventListener('change', (e) => {
      const el = e.target.closest('select[data-ct]'); if (!el) return;
      ensureBlank(el.closest('[data-ct-cat]'), getSet());
    });
    // 数値：欄を出たら桁をそろえる
    root.addEventListener('focusout', (e) => {
      const el = e.target.closest?.('.ctab__in--num'); if (!el) return;
      const box = el.closest('[data-ct-cat]');
      const c = columns(KK.repo.categories.get(box.dataset.ctCat), getSet().locationId).cols.find((x) => x.id === el.dataset.ct);
      const r = KK.num.format(el.value, KK.num.fieldDigits(c.def, ctxOf(KK.repo.categories.get(box.dataset.ctCat), getSet())));
      if (r.valid && r.text !== el.value) { el.value = r.text; KK.flash(el); }
    });
    root.addEventListener('click', (e) => {
      const tg = e.target.closest('[data-ct-all]');
      if (tg) {
        const box = tg.closest('[data-ct-cat]'); const id = box.dataset.ctCat;
        if (showAll.has(id)) showAll.delete(id); else showAll.add(id);
        const n = KK.contentsTable.columns(KK.repo.categories.get(id), getSet().locationId).cols.filter((c) => c.opt).length;
        box.classList.toggle('is-all', showAll.has(id));
        tg.innerHTML = showAll.has(id) ? '<i class="fa-solid fa-compress"></i>選んだ列だけにする' : `<i class="fa-solid fa-table-columns"></i>ほかの列も出す（${n}）`;
        return;
      }
      const del = e.target.closest('[data-ct-del]');
      if (del) {
        const tr = del.closest('[data-ct-row]'); const box = tr.closest('[data-ct-cat]');
        const next = tr.nextElementSibling;
        if (isBlankRow(readRow(tr)) && !next) return; // 最後の空の行は残す
        tr.remove(); ensureBlank(box, getSet());
        (next || rowEls(box).pop())?.querySelector('[data-ct]')?.focus();
        return;
      }
      const op = e.target.closest('[data-ct-open]');
      if (op) KK.state.set({ selectedId: op.dataset.ctOpen });
    });
    // ↑↓：同じ列の上下の行へ
    root.addEventListener('keydown', (e) => {
      if (!['ArrowUp', 'ArrowDown'].includes(e.key) || e.isComposing) return;
      const el = e.target.closest('input[data-ct]'); if (!el) return;
      const tr = el.closest('[data-ct-row]');
      const to = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
      const t = to?.querySelector(`[data-ct="${CSS.escape(el.dataset.ct)}"]`);
      if (t) { e.preventDefault(); t.focus(); }
    });
    // Excel の貼り付け：今の欄から右・下へ埋める（足りない行は足す）
    root.addEventListener('paste', (e) => {
      const el = e.target.closest('[data-ct]'); if (!el) return;
      const text = e.clipboardData?.getData('text/plain') || '';
      if (!/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return; // 1 つの値なら普通に貼る
      e.preventDefault(); e.stopPropagation();
      const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
      const box = el.closest('[data-ct-cat]'); const set = getSet();
      const ccat = KK.repo.categories.get(box.dataset.ctCat);
      const spec = columns(ccat, set.locationId);
      const vis = visibleCols(spec, box);
      const c0 = vis.findIndex((c) => c.id === el.dataset.ct);
      let tr = el.closest('[data-ct-row]');
      lines.forEach((cells, i) => {
        if (i > 0) { ensureBlank(box, set); tr = tr.nextElementSibling || rowEls(box).pop(); }
        cells.forEach((v, j) => {
          const c = vis[c0 + j]; if (!c) return;
          const cell = tr.querySelector(`[data-ct="${CSS.escape(c.id)}"]`); if (!cell) return;
          const val = v.trim();
          if (cell.tagName === 'SELECT') { if ([...cell.options].some((o) => o.value === val)) cell.value = val; } else cell.value = val;
          if (c.id === spec.fid) tr.dataset.auto = val ? '0' : '1';
          KK.flash(cell);
        });
        syncRow(tr, spec, set.setIdent);
        ensureBlank(box, set);
      });
      KK.toast(`${lines.length} 行を貼り付けました`);
    });
  }

  // ── 確かめる・保存する ──
  /** 行を機器の入力にする（既存の行は保存してある値に重ねる） */
  function inputOf(ccat, spec, r, set) {
    const st = r.id ? KK.repo.assets.get(r.id) : null;
    const v = st ? { ...st, props: { ...(st.props || {}) }, intervalMonths: st.intervalMonths ?? '' }
      : { categoryId: ccat.id, props: {}, lastCalDate: '', intervalMonths: '', note: '', state: set.state || 'active' };
    spec.cols.forEach((c) => {
      let val = r.vals[c.id] ?? '';
      if (c.def?.type === 'number') val = KK.num.clean(val) ?? val;
      if (c.builtin) v[c.id] = val; else v.props[c.id] = val;
    });
    v.locationId = set.locationId; v.parentId = set.setId || '';
    return v;
  }
  const changed = (st, v, spec) => spec.cols.some((c) => String(valueOf(st, c)) !== String(valueOf(v, c)));

  /**
   * 全行を確かめる。誤りがあればセルに印を付け、表の下に「n 行目：…」を出して、最初の誤りの欄を返す
   */
  function validate(root, set) {
    let first = null;
    root.querySelectorAll('[data-ct-cat]').forEach((box) => {
      const ccat = KK.repo.categories.get(box.dataset.ctCat); if (!ccat) return;
      const spec = columns(ccat, set.locationId);
      const msgs = [];
      const seen = new Map();
      box.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
      rowEls(box).forEach((tr, i) => {
        tr.classList.remove('is-err');
        const r = readRow(tr); if (isBlankRow(r)) return;
        const v = inputOf(ccat, spec, r, set);
        const err = R.validate({ ...v, locationId: set.locationId || 'x' }, r.id || undefined);
        delete err.parentId; delete err.locationId; delete err.lastCalDate; // 親・設置先・校正日はセットで決まる
        const idv = KK.util.norm(String(r.vals[spec.fid] || ''));
        if (idv && seen.has(idv)) err[KK.fieldErrKey(spec.fid)] = `${seen.get(idv)} 行目と同じです`;
        else if (idv) seen.set(idv, i + 1);
        const keys = Object.keys(err); if (!keys.length) return;
        tr.classList.add('is-err');
        keys.forEach((k) => {
          const id = k.startsWith('prop:') ? k.slice(5) : k;
          const cell = tr.querySelector(`[data-ct="${CSS.escape(id)}"]`) || tr.querySelector('[data-ct]');
          cell.classList.add('is-invalid'); cell.title = err[k];
          if (cell.closest('.ctab__opt')) { box.classList.add('is-all'); showAll.add(ccat.id); } // 畳んだ列の誤りは見えるように開く
          first = first || cell;
          const label = spec.cols.find((c) => c.id === id)?.label;
          msgs.push(`${i + 1} 行目${label ? `の${label}` : ''}：${err[k]}`);
        });
      });
      box.querySelector('[data-ct-errs]').innerHTML = msgs.map((m) => `<li><i class="fa-solid fa-circle-exclamation"></i>${esc(m)}</li>`).join('');
    });
    return first;
  }

  /** セットを保存したあとに中身を書く。足した数・直した数を返す */
  async function save(root, saved) {
    let added = 0; let updated = 0;
    const setIdent = KK.fieldValue(saved, R.idSpec(saved).fid);
    for (const box of root.querySelectorAll('[data-ct-cat]')) {
      const ccat = KK.repo.categories.get(box.dataset.ctCat); if (!ccat) continue;
      const set = { setId: saved.id, setIdent, locationId: saved.locationId, state: saved.state === 'retired' ? 'active' : saved.state };
      const spec = columns(ccat, set.locationId);
      for (const tr of rowEls(box)) {
        const r = readRow(tr); if (isBlankRow(r)) continue;
        const v = inputOf(ccat, spec, r, set);
        if (r.id) {
          const st = KK.repo.assets.get(r.id);
          if (!changed(st, v, spec)) continue;
          await KK.assetService.save(v, r.id); updated++;
        } else {
          await KK.assetService.save(v, null); added++;
        }
      }
    }
    return { added, updated };
  }

  /** 表の数（中身の分類があるか） */
  const has = (cat) => contentCats(cat).length > 0;

  KK.contentsTable = { html, wire, snapshot, syncNames, validate, save, has, columns, autoName };
})();
