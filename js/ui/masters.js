/* ── マスタの編集：分類と項目・設置先 ──
   どちらも非モーダルの窓。開いたまま台帳を操作できる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, uid } = KK.util;

  // ════ 分類と項目 ════
  let catWin = null;
  let editing = null; // 編集中の分類（写し）
  let editingKind = null; // 編集中の大分類の共通項目 { kind, def }（写し）。分類と同時には編集しない

  function catListHtml() {
    return KK.kinds.list().map((k) => {
      const cats = KK.repo.categories.list().filter((c) => c.kind === k.id);
      return `<div class="mlist__group"><button class="mlist__item mlist__kind" data-kind="${k.id}" aria-current="${editingKind?.kind === k.id}" title="${esc(k.label)}の共通項目と見分け方">
          <span><i class="fa-solid ${k.icon}"></i> ${esc(k.label)}</span><span class="sub"><i class="fa-solid fa-sliders"></i> 共通項目</span></button>
        ${cats.map((c) => `<button class="mlist__item" data-cat="${c.id}" aria-current="${editing?.id === c.id}">${esc(c.name)}<span class="sub">${KK.repo.categories.usage(c.id)}</span></button>`).join('')}</div>`;
    }).join('') + '<button class="btn btn--ghost mlist__add" data-new-cat><i class="fa-solid fa-plus"></i>分類を追加</button>';
  }

  function catEditorHtml() {
    if (editingKind) return KK.kindEditor.html(editingKind);
    if (!editing) return '<div class="empty">左の一覧から分類を選んでください</div>';
    const c = editing;
    const used = KK.repo.categories.usage(c.id);
    const types = KK.fieldTypes.list();
    const idn = KK.kindFields.identity(c.kind);
    const kindLabel = KK.kinds.get(c.kind)?.label || '';
    return `
      <div class="form-grid" data-cat-form>
        <div class="field span-3"><label>分類名<span class="req">*</span></label><input class="input" data-c="name" value="${esc(c.name)}"></div>
        <div class="field span-3"><label>大分類</label><select class="input" data-c="kind">${KK.kinds.list().map((k) => `<option value="${k.id}"${k.id === c.kind ? ' selected' : ''}>${esc(k.label)}</option>`).join('')}</select></div>
        <div class="field span-3"><label>見分け方</label><div class="readonly-row"><span>${esc(KK.fieldLabel(c, idn.id))}<span class="sub">（${esc(KK.kindFields.SCOPES[idn.scope].label)}で重複不可）</span></span>
          <button type="button" class="btn btn--ghost btn--small" data-kind="${c.kind}" title="${esc(kindLabel)}の共通項目で決めます"><i class="fa-solid fa-sliders"></i>${esc(kindLabel)}で変える</button></div>
          <span class="hint">大分類（${esc(kindLabel)}）で決めます。この分類だけ変えることはできません</span></div>
        <div class="field span-3"><label>保管庫での見分け方</label>${idn.scope !== 'location'
          ? `<select class="input" disabled><option>${esc(KK.fieldLabel(c, idn.id))}</option></select><span class="hint">全社で見分ける大分類のため、保管庫でも同じ項目</span>`
          : `<select class="input" data-c="storageKey">${KK.kindFields.candidates(c.kind).map((f) => `<option value="${f.id}"${KK.storageKeyOf(c) === f.id ? ' selected' : ''}>${esc(KK.fieldLabel(c, f.id))}</option>`).join('')}</select>
            <span class="hint">${KK.storageKeyOf(c) === idn.id ? `保管庫でも${esc(KK.fieldLabel(c, idn.id))}が必須です` : `保管庫では${esc(KK.fieldLabel(c, KK.storageKeyOf(c)))}で見分け、${esc(KK.fieldLabel(c, idn.id))}は空欄にできます（ラインに割り当てるときに入れる）`}</span>`}</div>
        <div class="field span-3"><label>校正周期（既定）</label><div class="unit-input"><input class="input" data-c="intervalMonths" inputmode="numeric" value="${esc(c.intervalMonths)}"><span class="unit">か月</span></div></div>
        <div class="field span-3"><label>校正区分（既定）</label><select class="input" data-c="calType">${Object.entries(KK.calTypes).map(([k, t]) => `<option value="${k}"${(c.calType || 'internal') === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select>
          <span class="hint">機器・親で上書きできます</span></div>
        <div class="field span-3"><label>測定値の単位（既定）</label><div class="unit-input"><select class="input" data-c="unit">${KK.units.options(c.unit ?? '')}</select>
          <button type="button" class="btn btn--ghost btn--icon" data-open-units title="単位の選択肢を編集"><i class="fa-solid fa-pen-to-square"></i></button></div></div>
        <div class="field span-3"><label>最小表示量（既定）</label><input class="input" data-c="resolution" inputmode="decimal" value="${esc(c.resolution || '')}" placeholder="0.001">
          <span class="hint">${c.resolution ? `表示桁：小数 ${KK.num.digitsOf(c.resolution)} 桁（1 → ${esc(KK.num.format('1', KK.num.digitsOf(c.resolution)).text)}）。機器ごとに上書きできます` : '校正の値をこの桁でそろえて表示・記録します'}</span></div>
        <div class="form-sep">項目（この分類の機器が持つ情報）<span class="sub">　<i class="fa-solid fa-lock"></i> は${esc(kindLabel)}の共通項目（使う／使わない・表示名はここで変えられる。足す・外すは <button type="button" class="tree-link" data-kind="${c.kind}">${esc(kindLabel)}の共通項目</button> で）</span></div>
        <div class="span-6">
          <table class="mini-grid field-table"><colgroup><col style="width:44px"><col style="width:22%"><col style="width:14%"><col style="width:14%"><col style="width:13%"><col style="width:15%"><col style="width:44px"><col style="width:96px"></colgroup><thead><tr><th class="center">使う</th><th>項目名</th><th>型</th><th>単位・選択肢</th><th>桁</th><th>値を決める場所</th><th class="center">必須</th><th></th></tr></thead><tbody>
          ${KK.kindFields.list(c.kind).map((b) => { const st = KK.builtin(c, b.id); return `<tr class="is-builtin${st.use ? '' : ' is-off'}" data-bi="${b.id}">
            <td class="center"><input type="checkbox" data-b="use" ${st.use ? 'checked' : ''} ${st.locked ? 'disabled' : ''} title="${esc(st.locked || '使わない項目は、登録の窓・型式・詳細から消えます')}"></td>
            <td><div class="unit-input"><i class="fa-solid fa-lock sub" title="${esc(kindLabel)}の共通項目"></i><input class="input" data-b="label" value="${esc(c.builtins?.[b.id]?.label || '')}" placeholder="${esc(b.label)}" title="空欄なら「${esc(b.label)}」"></div></td>
            <td colspan="3"><span class="sub">${esc(b.typeLabel)}${b.format ? `（${esc(KK.kindFields.FORMATS[b.format].label)}）` : ''}${b.id === idn.id ? ' ・<b>見分ける</b>' : ''}</span></td>
            <td><span class="sub" title="${esc(KK.PLACES[b.place].hint)}">${b.place === 'model' ? '型式で決める' : '機器ごと'}</span></td>
            <td class="center">${st.locked ? '<i class="fa-solid fa-circle-check sub" title="見分け方に使うため必須"></i>' : ''}</td><td>${st.locked ? `<span class="sub" title="${esc(st.locked)}"><i class="fa-solid fa-circle-info"></i></span>` : ''}</td></tr>`; }).join('')}
          ${(c.fields || []).map((f, i) => { const conflict = KK.fieldNameConflict(c, f.label, i); return `<tr data-fi="${i}" class="${conflict ? 'is-conflict' : ''}">
            <td class="center"><i class="fa-solid fa-check sub"></i></td>
            <td><input class="input${conflict ? ' is-invalid' : ''}" data-f="label" value="${esc(f.label)}" placeholder="項目名">${conflict ? `<div class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(conflict)}</div>` : ''}</td>
            <td><select class="input" data-f="type">${types.map((t) => `<option value="${t.id}"${t.id === f.type ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></td>
            <td>${f.type === 'number' ? `<select class="input" data-f="unit">${KK.units.options(f.unit || '')}</select>`
              : f.type === 'select' ? `<input class="input" data-f="options" value="${esc((f.options || []).join('、'))}" placeholder="「、」で区切る">` : '<span class="sub">—</span>'}</td>
            <td>${f.type === 'number' ? `<select class="input" data-f="digits" title="入力どおり：打った桁で表示／機器の表示桁：機器の最小表示量にそろえる">${KK.num.fieldDigitOptions(f.digits)}</select>` : '<span class="sub">—</span>'}</td>
            <td><select class="input" data-f="place" title="${esc(KK.PLACES[f.place || 'asset'].hint)}">${Object.entries(KK.PLACES).map(([k, p]) => `<option value="${k}"${(f.place || 'asset') === k ? ' selected' : ''}>${p.label}</option>`).join('')}</select></td>
            <td class="center"><input type="checkbox" data-f="required" ${f.required ? 'checked' : ''}></td>
            <td class="nowrap"><button class="btn btn--ghost btn--icon" data-fmove="-1" title="上へ" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
              <button class="btn btn--ghost btn--icon" data-fmove="1" title="下へ" ${i === c.fields.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
              <button class="btn btn--ghost btn--icon" data-fdel title="項目を外す"><i class="fa-solid fa-xmark"></i></button></td></tr>`; }).join('')}
          </tbody></table>
          <button class="btn btn--ghost" data-fadd><i class="fa-solid fa-plus"></i>項目を追加</button>
          <div class="hint">「型式で決める」項目は型式の画面で入れ、その型式の機器に引き継ぎます（例：器差許容値）。「機器ごと」は 1 台ずつ入れます（例：検査成績書番号）。項目を外しても、登録済みの値は機器に残ります。</div>
        </div>
      </div>
      <div class="editor-foot">
        <button class="btn btn--ghost" data-del-cat ${used ? 'disabled' : ''} title="${used ? `${used} 個体が使っているため削除できません` : ''}"><i class="fa-solid fa-trash-can"></i>分類を削除</button>
        ${used ? `<span class="sub">${used} 個体が使用中のため削除できません</span>` : ''}
        <span class="spacer"></span>
        <button class="btn btn--primary" data-save-cat><i class="fa-solid fa-check"></i>分類を保存</button>
      </div>`;
  }

  function readCatForm() {
    const root = catWin.querySelector('[data-cat-form]'); if (!root) return;
    root.querySelectorAll('[data-c]').forEach((el) => { editing[el.dataset.c] = el.value; });
    editing.builtins = { ...(editing.builtins || {}) };
    root.querySelectorAll('[data-bi]').forEach((tr) => {
      const id = tr.dataset.bi; const cur = { ...(editing.builtins[id] || {}) };
      const use = tr.querySelector('[data-b="use"]'); const label = tr.querySelector('[data-b="label"]');
      if (!use.disabled) cur.use = use.checked;
      cur.label = label.value.trim();
      editing.builtins[id] = cur;
    });
    root.querySelectorAll('[data-fi]').forEach((tr) => {
      const f = editing.fields[Number(tr.dataset.fi)];
      tr.querySelectorAll('[data-f]').forEach((el) => {
        const k = el.dataset.f;
        if (k === 'required') f.required = el.checked;
        else if (k === 'options') f.options = el.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
        else f[k] = el.value;
      });
    });
  }

  function renderCat() {
    catWin.querySelector('.mlist').innerHTML = catListHtml();
    catWin.querySelector('.meditor').innerHTML = catEditorHtml();
  }

  /** 共通項目の編集から離れる。保存していない変更があれば、戻れるように知らせる */
  function leaveKind() {
    if (!editingKind) return;
    const st = editingKind;
    editingKind = null;
    if (!catWin) return;
    KK.kindEditor.read(st, catWin);
    if (KK.kindEditor.dirty(st)) {
      KK.toast(`${KK.kinds.get(st.kind).label}の共通項目の変更は保存していません`, { kind: 'warn', undo: () => { if (!catWin) return; editing = null; editingKind = st; renderCat(); } });
    }
  }
  /** 大分類の共通項目を開く（分類の編集から離れる） */
  function selectKind(kind) {
    if (editing && !editingKind) readCatForm();
    if (editingKind?.kind === kind) return;
    leaveKind();
    editingKind = KK.kindEditor.start(kind);
    editing = null;
    renderCat();
  }
  const kindCtl = {
    render: () => renderCat(),
    win: () => catWin,
    reopen: (kind) => { editingKind = KK.kindEditor.start(kind); renderCat(); }
  };

  function selectCat(id) {
    const c = KK.repo.categories.get(id);
    editing = c ? JSON.parse(JSON.stringify(c)) : null;
    if (editing && !editing.fields) editing.fields = [];
    renderCat();
  }

  async function saveCat() {
    readCatForm();
    const name = (editing.name || '').trim();
    if (!name) { KK.toast('分類名を入力してください', { kind: 'warn' }); return; }
    const dup = KK.repo.categories.list().find((c) => c.id !== editing.id && c.name === name);
    if (dup) { KK.toast(`分類名「${name}」は既にあります`, { kind: 'warn' }); return; }
    const iv = Number(String(editing.intervalMonths).normalize('NFKC'));
    if (!(iv > 0)) { KK.toast('校正周期は 1 以上の月数で入力してください', { kind: 'warn' }); return; }
    const res = KK.num.clean(editing.resolution || '');
    if (res === null || (res !== '' && !(Number(res) > 0))) { KK.toast('最小表示量は 0.001 のような正の数で入力してください', { kind: 'warn' }); return; }
    editing.resolution = res;
    const fields = editing.fields.filter((f) => (f.label || '').trim()).map((f) => ({ ...f, label: f.label.trim(), place: f.place || 'asset' }));
    const clash = fields.map((f, i) => KK.fieldNameConflict({ ...editing, fields }, f.label, i)).find(Boolean);
    if (clash) { KK.toast(clash, { kind: 'warn' }); renderCat(); return; }
    const before = KK.repo.categories.get(editing.id);
    const saved = { ...editing, name, intervalMonths: iv, fields, sample: false };
    await KK.repo.categories.save(saved);
    KK.toast(`分類「${name}」を保存しました`, before ? { undo: () => KK.repo.categories.save(before) } : {});
    if (!catWin) return; // 保存中に窓が閉じられた
    editing = JSON.parse(JSON.stringify(saved));
    renderCat();
    KK.flash(catWin.querySelector('.editor-foot'));
  }

  function openCategories(selectId) {
    catWin = KK.floating({ id: 'catWin', title: '分類と項目', icon: 'fa-shapes', width: 1080,
      body: '<div class="master"><nav class="mlist"></nav><div class="meditor"></div></div>', onClose: () => { catWin = null; editing = null; editingKind = null; } });
    editingKind = null;
    if (KK.kinds.get(selectId)) selectKind(selectId);
    else selectCat(selectId || KK.repo.categories.list()[0]?.id);
    catWin.addEventListener('click', async (e) => {
      const t = e.target;
      const c = t.closest('[data-cat]'); if (c) { leaveKind(); selectCat(c.dataset.cat); return; }
      const kb = t.closest('[data-kind]'); if (kb) { selectKind(kb.dataset.kind); return; }
      if (t.closest('[data-open-units]')) { if (!editingKind) readCatForm(); openUnits(); return; }
      if (t.closest('[data-new-cat]')) {
        leaveKind();
        editing = { id: uid('c'), name: '新しい分類', kind: 'measure', intervalMonths: 12, calType: 'internal', unit: 'mm', resolution: '', fields: [] };
        renderCat(); catWin.querySelector('[data-c="name"]').select(); return;
      }
      if (editingKind) { KK.kindEditor.click(e, editingKind, kindCtl); return; }
      if (!editing) return;
      if (t.closest('[data-fadd]')) { readCatForm(); editing.fields.push({ key: uid('p'), label: '', type: 'text', unit: '', digits: '', place: 'asset' }); renderCat(); catWin.querySelector('[data-fi]:last-child [data-f="label"]')?.focus(); }
      else if (t.closest('[data-fdel]')) { readCatForm(); editing.fields.splice(Number(t.closest('[data-fi]').dataset.fi), 1); renderCat(); }
      else if (t.closest('[data-fmove]')) {
        readCatForm(); const i = Number(t.closest('[data-fi]').dataset.fi); const j = i + Number(t.closest('[data-fmove]').dataset.fmove);
        [editing.fields[i], editing.fields[j]] = [editing.fields[j], editing.fields[i]]; renderCat();
      } else if (t.closest('[data-save-cat]')) saveCat();
      else if (t.closest('[data-del-cat]')) {
        const before = KK.repo.categories.get(editing.id);
        if (!before) { editing = null; renderCat(); return; }
        await KK.repo.categories.remove(editing.id);
        editing = null; if (catWin) renderCat();
        KK.toast(`分類「${before.name}」を削除しました`, { kind: 'warn', undo: () => KK.repo.categories.save(before) });
      }
    });
    // 描き直すと押そうとしたボタンが消えるので、型・識別キー・最小表示量のときだけ描き直す
    catWin.addEventListener('change', (e) => {
      if (editingKind) { KK.kindEditor.change(e, editingKind, kindCtl); return; }
      if (e.target.dataset.f === 'type' || ['resolution', 'kind', 'storageKey'].includes(e.target.dataset.c)) { readCatForm(); renderCat(); return; }
      if (e.target.dataset.b === 'use') e.target.closest('tr').classList.toggle('is-off', !e.target.checked);
    });
    // 項目名：打つたびに、共通項目・ほかの項目との重なりをその行だけで知らせる
    catWin.addEventListener('input', (e) => {
      if (editingKind) { KK.kindEditor.input(e, editingKind, kindCtl); return; }
      if (e.target.dataset.f !== 'label') return;
      const tr = e.target.closest('[data-fi]'); readCatForm();
      const msg = KK.fieldNameConflict(editing, e.target.value, Number(tr.dataset.fi));
      tr.classList.toggle('is-conflict', !!msg); e.target.classList.toggle('is-invalid', !!msg);
      tr.querySelector('.field-error')?.remove();
      if (msg) e.target.insertAdjacentHTML('afterend', `<div class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</div>`);
    });
    catWin.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); if (editingKind) KK.kindEditor.save(editingKind, kindCtl); else saveCat(); } });
    KK.wireFormAssist(catWin);
  }

  // ════ 設置先 ════
  let locWin = null;
  let reparentId = null; // 付け替え中の設置先

  /** 付け替え先の選択肢：自分と自分の配下は除く */
  function parentChoices(id) {
    const banned = new Set([...KK.repo.locations.subtreeIds(id), KK.storage.ID]);
    const cur = KK.repo.locations.get(id).parentId || '';
    const opts = [];
    const walk = (pid, depth) => KK.repo.locations.children(pid).forEach((l) => {
      if (banned.has(l.id)) return;
      opts.push(`<option value="${l.id}"${l.id === cur ? ' selected' : ''}>${'　'.repeat(depth)}${esc(l.name)}</option>`); walk(l.id, depth + 1);
    });
    walk(null, 0);
    return `<option value=""${cur ? '' : ' selected'}>（最上位）</option>` + opts.join('');
  }

  function locTreeHtml() {
    const repo = KK.repo;
    const counts = new Map();
    repo.assets.list().forEach((a) => counts.set(a.locationId, (counts.get(a.locationId) || 0) + 1));
    const row = (l, depth, siblings, i) => {
      const kids = repo.locations.children(l.id);
      const n = counts.get(l.id) || 0;
      if (l.storage) {
        const fixed = '保管庫は固定の置き場所のため、削除・付け替え・下への追加はできません';
        return `<div class="loc-row loc-row--store" data-lid="${l.id}" style="--depth:0">
          <i class="fa-solid fa-box-archive sub"></i>
          <input class="input" data-lname value="${esc(l.name)}" aria-label="設置先名">
          <span class="sub loc-row__n">${n ? `${n} 個体` : ''}</span>
          <span class="sub loc-row__fixed" title="${fixed}"><i class="fa-solid fa-lock"></i> 固定</span></div>`;
      }
      const blocked = n ? `${n} 個体があるため削除できません` : kids.length ? '下に設置先があるため削除できません' : '';
      if (reparentId === l.id) {
        return `<div class="loc-row is-reparent" data-lid="${l.id}" style="--depth:${depth}">
            <i class="fa-solid fa-arrow-right-arrow-left" style="color:var(--color-primary)"></i>
            <b class="loc-row__name">${esc(l.name)}</b><span class="sub">の親を</span>
            <select class="input" data-lparent aria-label="新しい親">${parentChoices(l.id)}</select><span class="sub">にする</span>
            <button class="btn btn--ghost btn--icon" data-lreparent-cancel title="やめる (Esc)"><i class="fa-solid fa-xmark"></i></button>
          </div>` + kids.map((k, j) => row(k, depth + 1, kids, j)).join('');
      }
      return `<div class="loc-row" data-lid="${l.id}" style="--depth:${depth}">
          <i class="fa-solid ${kids.length ? 'fa-folder-open' : 'fa-location-dot'} sub"></i>
          <input class="input" data-lname value="${esc(l.name)}" aria-label="設置先名">
          <span class="sub loc-row__n">${n ? `${n} 個体` : ''}</span>
          <button class="btn btn--ghost btn--icon" data-ladd title="この下に追加"><i class="fa-solid fa-plus"></i></button>
          <button class="btn btn--ghost btn--icon" data-lreparent title="別の部・課の下へ付け替える"><i class="fa-solid fa-arrow-right-arrow-left"></i></button>
          <button class="btn btn--ghost btn--icon" data-lmove="-1" title="上へ" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
          <button class="btn btn--ghost btn--icon" data-lmove="1" title="下へ" ${i === siblings.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
          <button class="btn btn--ghost btn--icon" data-ldel ${blocked ? 'disabled' : ''} title="${blocked || '削除'}"><i class="fa-solid fa-trash-can"></i></button>
        </div>` + kids.map((k, j) => row(k, depth + 1, kids, j)).join('');
    };
    const store = repo.locations.children(null).filter((l) => l.storage);
    const tops = repo.locations.children(null).filter((l) => !l.storage);
    return store.map((l) => row(l, 0, store, 0)).join('') + (tops.length ? tops.map((l, i) => row(l, 0, tops, i)).join('') : '<div class="empty">設置先がまだありません。下のボタンから追加してください。</div>') +
      '<button class="btn btn--ghost" data-ladd-top><i class="fa-solid fa-plus"></i>最上位に追加（部・課など）</button>' +
      '<div class="hint">名前は入力して Enter またはほかへ移ると保存します。<i class="fa-solid fa-arrow-right-arrow-left"></i> で別の部・課の下へ付け替えられます（置いてある機器はそのまま一緒に移ります）。削除できない理由はボタンに表示します。</div>';
  }

  function renderLoc(focusId) {
    locWin.querySelector('.floating__body').innerHTML = locTreeHtml();
    if (focusId) { const i = locWin.querySelector(`[data-lid="${focusId}"] [data-lname]`); i?.focus(); i?.select(); }
  }

  async function addLoc(parentId) {
    const siblings = KK.repo.locations.children(parentId);
    const loc = { id: uid('l'), name: parentId ? '新しいライン' : '新しい部・課', parentId, order: siblings.length };
    await KK.repo.locations.save(loc);
    if (locWin) renderLoc(loc.id);
  }

  function openLocations() {
    reparentId = null;
    locWin = KK.floating({ id: 'locWin', title: '設置先', icon: 'fa-location-dot', width: 600, body: '', onClose: () => { locWin = null; reparentId = null; } });
    renderLoc();
    locWin.addEventListener('click', async (e) => {
      const t = e.target; const rowEl = t.closest('[data-lid]'); const id = rowEl?.dataset.lid;
      if (t.closest('[data-lreparent]')) { reparentId = id; renderLoc(); locWin.querySelector('[data-lparent]')?.focus(); return; }
      if (t.closest('[data-lreparent-cancel]')) { reparentId = null; renderLoc(); return; }
      if (t.closest('[data-ladd-top]')) addLoc(null);
      else if (t.closest('[data-ladd]')) addLoc(id);
      else if (t.closest('[data-lmove]')) {
        const l = KK.repo.locations.get(id); const sib = KK.repo.locations.children(l.parentId).filter((x) => !x.storage);
        const i = sib.findIndex((x) => x.id === id); const j = i + Number(t.closest('[data-lmove]').dataset.lmove);
        const ops = sib.map((x, k) => ({ ...x, order: k === i ? j : k === j ? i : k })).map((x) => KK.repo.put('locations', x));
        await KK.repo.commit(ops, 'locations'); if (locWin) renderLoc();
      } else if (t.closest('[data-ldel]')) {
        const before = KK.repo.locations.get(id);
        await KK.repo.commit([KK.repo.del('locations', id)], 'locations');
        if (KK.state.get().locationId === id) KK.state.set({ locationId: 'ALL' });
        if (locWin) renderLoc();
        KK.toast(`設置先「${before.name}」を削除しました`, { kind: 'warn', undo: async () => { await KK.repo.locations.save(before); if (locWin) renderLoc(); } });
      }
    });
    const saveName = async (input) => {
      const id = input.closest('[data-lid]').dataset.lid; const l = KK.repo.locations.get(id);
      const name = input.value.trim();
      if (!l || name === l.name) return;
      if (!name) { input.value = l.name; KK.toast('設置先名は空にできません', { kind: 'warn' }); return; }
      await KK.repo.locations.save({ ...l, name, sample: false });
      KK.flash(input);
    };
    locWin.addEventListener('focusout', (e) => { if (e.target.matches('[data-lname]')) saveName(e.target); });
    locWin.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.target.matches('[data-lname]')) { e.preventDefault(); saveName(e.target); }
    });
    locWin.addEventListener('focusin', (e) => { if (e.target.matches('[data-lname]')) e.target.select(); });
    locWin.addEventListener('change', async (e) => {
      if (!e.target.matches('[data-lparent]')) return;
      const id = e.target.closest('[data-lid]').dataset.lid;
      const before = KK.repo.locations.get(id);
      const parentId = e.target.value || null;
      if ((before.parentId || null) === parentId) { reparentId = null; renderLoc(); return; }
      const order = KK.repo.locations.children(parentId).length;
      await KK.repo.locations.save({ ...before, parentId, order });
      reparentId = null;
      if (locWin) { renderLoc(id); KK.flash(locWin.querySelector(`[data-lid="${id}"]`)); }
      const path = KK.repo.locations.path(id);
      KK.toast(`「${before.name}」を ${path} に付け替えました`, { undo: async () => { await KK.repo.locations.save(before); if (locWin) renderLoc(); } });
    });
    locWin.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && reparentId) { e.stopPropagation(); reparentId = null; renderLoc(); }
    }, true);
  }

  // ════ 単位の選択肢 ════
  let unitWin = null;
  function renderUnits() {
    unitWin.querySelector('.floating__body').innerHTML = `
      <div class="unit-list">${KK.units.list().map((u) => {
        const n = KK.units.usage(u);
        const why = u === '' ? '「単位なし」は削除できません' : n ? `${n} か所で使っているため削除できません` : '削除';
        return `<div class="unit-row"><span class="unit-row__name">${esc(KK.units.label(u))}</span><span class="sub">${n ? `${n} か所で使用` : '未使用'}</span>
          <button class="btn btn--ghost btn--icon" data-unit-del="${esc(u)}" ${u === '' || n ? 'disabled' : ''} title="${esc(why)}"><i class="fa-solid fa-trash-can"></i></button></div>`;
      }).join('')}</div>
      <div class="unit-add"><input class="input" data-unit-new placeholder="追加する単位（例：mN・deg）"><button class="btn" data-unit-add><i class="fa-solid fa-plus"></i>追加</button></div>
      <div class="hint">追加した単位は、分類・機器・数値の項目の選択肢に出ます。</div>`;
  }
  async function addUnit() {
    const input = unitWin.querySelector('[data-unit-new]');
    try {
      const u = await KK.units.add(input.value);
      renderUnits(); KK.toast(`単位「${u}」を追加しました`);
      KK.flash(unitWin.querySelector('.unit-list').lastElementChild?.previousElementSibling);
      if (catWin && editing) renderCat();
      unitWin.querySelector('[data-unit-new]').focus();
    } catch (e) { KK.toast(e.message, { kind: 'warn' }); input.focus(); input.select(); }
  }
  function openUnits() {
    unitWin = KK.floating({ id: 'unitWin', title: '単位の選択肢', icon: 'fa-ruler', width: 380, body: '', onClose: () => { unitWin = null; } });
    renderUnits();
    unitWin.addEventListener('click', async (e) => {
      if (e.target.closest('[data-unit-add]')) addUnit();
      const d = e.target.closest('[data-unit-del]');
      if (d) {
        const u = d.dataset.unitDel;
        try { await KK.units.remove(u); renderUnits(); if (catWin && editing) renderCat(); KK.toast(`単位「${u}」を削除しました`, { kind: 'warn', undo: async () => { await KK.units.ensure([u]); if (unitWin) renderUnits(); } }); }
        catch (err) { KK.toast(err.message, { kind: 'warn' }); }
      }
    });
    unitWin.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('[data-unit-new]')) { e.preventDefault(); addUnit(); } });
    unitWin.querySelector('[data-unit-new]').focus();
  }

  KK.masters = { openCategories, openLocations, openUnits };
})();
