/* ── 大分類の共通項目の編集（「分類と項目」の窓の右側に出す） ──
   項目を足す・外す・並べる・名前を変える、書式（英数字／自由）と、見分ける項目・重複を調べる範囲を決める。
   組み込みの項目（型式・校正区分など）は期限や引き継ぎに使うため外せない（理由を出す）。
   外した項目の値は機器に残る（戻すと見える）。保存は「元に戻す」で取り消せる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const KF = () => KK.kindFields;

  /** 編集を始める：定義の写しを持つ */
  function start(kind) {
    const def = KF().def(kind);
    return { kind, def, saved: JSON.stringify(def), notice: '' };
  }
  const dirty = (st) => JSON.stringify(st.def) !== st.saved;

  /** 分類の「保管庫での見分け方」に使っている項目なら、その分類名（外すと保管庫で見分けられなくなるため） */
  function storageUser(st, id) {
    if (st.def.scope !== 'location' || st.def.identity === id) return '';
    const c = KK.repo.categories.list().find((x) => x.kind === st.kind && x.storageKey === id);
    return c ? `分類「${c.name}」の保管庫での見分け方に使っているため外せません（先に分類で変えてください）` : '';
  }
  /** 行の見た目に使う解決済みの項目（編集中の値から作る） */
  function view(st, f) {
    const su = storageUser(st, f.id);
    const v = view0(st, f);
    return su && v.removable ? { ...v, removable: false, lockReason: su } : v;
  }
  function view0(st, f) {
    if (f.builtin) {
      const b = KK.builtinFields.get(f.id);
      const textual = KF().TEXTUAL.includes(f.id);
      const locked = KF().LOCKED.includes(f.id);
      return { label: f.label || '', placeholder: b.label, typeLabel: b.type, place: b.place, textual, format: textual ? (f.format || 'alnum') : null,
        removable: !locked && st.def.identity !== f.id,
        lockReason: locked ? '期限・引き継ぎ・校正の記録に使うため外せません（分類ごとに「使わない」にはできます）' : (st.def.identity === f.id ? '見分ける項目は外せません（先にほかの項目を「見分ける」にしてください）' : '') };
    }
    const textual = (f.type || 'text') === 'text';
    return { label: f.label || '', placeholder: '項目名', textual, format: textual ? (f.format || 'free') : null, place: f.place || 'asset',
      removable: st.def.identity !== f.id, lockReason: st.def.identity === f.id ? '見分ける項目は外せません（先にほかの項目を「見分ける」にしてください）' : '' };
  }

  function usage(kind) {
    const cats = KK.repo.categories.list().filter((c) => c.kind === kind);
    const ids = new Set(cats.map((c) => c.id));
    const assets = KK.repo.assets.list().filter((a) => ids.has(a.categoryId) && a.state !== 'retired');
    return { cats: cats.length, assets };
  }

  function rowHtml(st, f, i, n) {
    const v = view(st, f);
    const types = KK.fieldTypes.list();
    const cand = KF().isCandidate(f);
    const isId = st.def.identity === f.id;
    const typeCell = f.builtin ? `<span class="sub">${esc(v.typeLabel)}</span>`
      : `<select class="input" data-k="type" aria-label="型">${types.map((t) => `<option value="${t.id}"${t.id === (f.type || 'text') ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select>`;
    const fmtCell = v.textual ? `<select class="input" data-k="format" aria-label="書式" title="${esc(KF().FORMATS[v.format].hint)}">${Object.entries(KF().FORMATS).map(([k, x]) => `<option value="${k}"${k === v.format ? ' selected' : ''}>${x.label}</option>`).join('')}</select>` : '<span class="sub">—</span>';
    const unitCell = f.builtin ? '<span class="sub">—</span>'
      : f.type === 'number' ? `<div class="unit-input"><select class="input" data-k="unit" aria-label="単位">${KK.units.options(f.unit || '')}</select><select class="input" data-k="digits" aria-label="桁" title="入力どおり：打った桁で表示／機器の表示桁：機器の最小表示量にそろえる">${KK.num.fieldDigitOptions(f.digits)}</select></div>`
        : f.type === 'select' ? `<input class="input" data-k="options" value="${esc((f.options || []).join('、'))}" placeholder="「、」で区切る" aria-label="選択肢">` : '<span class="sub">—</span>';
    const placeCell = f.builtin ? `<span class="sub" title="${esc(KK.PLACES[v.place].hint)}">${KK.PLACES[v.place].label}</span>`
      : `<select class="input" data-k="place" aria-label="値を決める場所" title="${esc(KK.PLACES[v.place].hint)}">${Object.entries(KK.PLACES).map(([k, p]) => `<option value="${k}"${v.place === k ? ' selected' : ''}>${p.label}</option>`).join('')}</select>`;
    return `<tr data-kf="${i}" class="${f.builtin ? 'is-builtin' : ''}${isId ? ' is-ident' : ''}">
      <td class="center"><input type="radio" name="kf-ident" data-k="ident" value="${esc(f.id)}" ${isId ? 'checked' : ''} ${cand ? '' : 'disabled'}
        aria-label="${esc(v.label || v.placeholder)}で見分ける" title="${cand ? 'この項目で見分ける（表の「番号・名称」に出し、重複を調べる）' : '見分けるには「機器ごと」に入れる「文字」の項目が必要です'}"></td>
      <td><div class="unit-input">${f.builtin ? '<i class="fa-solid fa-lock sub" title="組み込みの項目（型が決まっている）"></i>' : ''}<input class="input" data-k="label" value="${esc(v.label)}" placeholder="${esc(v.placeholder)}" aria-label="項目名"${f.builtin ? ` title="空欄なら「${esc(v.placeholder)}」"` : ''}></div></td>
      <td>${typeCell}</td><td>${fmtCell}</td><td>${unitCell}</td><td>${placeCell}</td>
      <td class="nowrap"><button type="button" class="btn btn--ghost btn--icon" data-kmove="-1" title="上へ" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
        <button type="button" class="btn btn--ghost btn--icon" data-kmove="1" title="下へ" ${i === n - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
        ${v.removable ? `<button type="button" class="btn btn--ghost btn--icon" data-kdel title="この大分類から外す（値は機器に残る）"><i class="fa-solid fa-xmark"></i></button>`
          : `<span class="btn btn--ghost btn--icon is-static" title="${esc(v.lockReason)}" aria-label="${esc(v.lockReason)}"><i class="fa-solid fa-lock sub"></i></span>`}</td></tr>`;
  }

  function html(st) {
    const k = KK.kinds.get(st.kind);
    const fields = st.def.fields;
    const idf = fields.find((f) => f.id === st.def.identity);
    const idLabel = idf ? (idf.label || KK.builtinFields.get(idf.id)?.label || '') : '';
    const removed = ['mgmtNo', 'serial', 'maker'].filter((id) => !fields.some((f) => f.id === id));
    const u = usage(st.kind);
    const scopes = KF().SCOPES;
    return `
      <div class="kind-editor" data-kind-form>
        <div class="kind-editor__head"><h3><i class="fa-solid ${k.icon}"></i>${esc(k.label)}の共通項目</h3>
          <span class="sub">この大分類の ${u.cats} 分類・${u.assets.length} 台に出る項目です。分類ごとに「使う／使わない」と表示名を変えられます。</span></div>
        <div class="form-grid">
          <div class="field span-3"><label>見分ける項目</label><div class="readonly-row"><b data-ident-label>${esc(idLabel || '（未選択）')}</b><span class="sub">表の左の ◉ で選びます</span></div>
            <span class="hint">表の「番号・名称」に出し、登録のときに必須・重複を調べる項目です</span></div>
          <div class="field span-3"><label>重複を調べる範囲</label><select class="input" data-kscope>${Object.entries(scopes).map(([key, x]) => `<option value="${key}"${st.def.scope === key ? ' selected' : ''}>${x.label}</option>`).join('')}</select>
            <span class="hint">${esc(scopes[st.def.scope].hint)}${st.def.scope === 'location' ? '。保管庫では分類ごとに決めた項目で見分けます' : ''}</span></div>
        </div>
        ${st.notice ? `<div class="notice notice--info"><i class="fa-solid fa-circle-info"></i><span>${esc(st.notice)}</span></div>` : ''}
        <table class="mini-grid field-table kind-table"><colgroup><col style="width:56px"><col style="width:24%"><col style="width:13%"><col style="width:11%"><col style="width:18%"><col style="width:14%"><col style="width:104px"></colgroup>
          <thead><tr><th class="center">見分ける</th><th>項目名</th><th>型</th><th>書式</th><th>単位・選択肢</th><th>値を決める場所</th><th></th></tr></thead>
          <tbody>${fields.map((f, i) => rowHtml(st, f, i, fields.length)).join('')}</tbody></table>
        <div class="kind-editor__add">
          <button type="button" class="btn btn--ghost" data-kadd><i class="fa-solid fa-plus"></i>共通項目を追加</button>
          ${removed.length ? `<span class="sub">外した項目：</span>${removed.map((id) => `<button type="button" class="btn btn--ghost btn--small" data-kback="${id}" title="この大分類に戻す（機器に残っている値も見えるようになる）"><i class="fa-solid fa-rotate-left"></i>${esc(KK.builtinFields.get(id).label)}を戻す</button>`).join('')}` : ''}
        </div>
        <div class="hint">「英数字」の欄は全角で打っても半角に直し、かな・漢字は入れられません。「自由」はかな・漢字・丸数字も使えます（例：ブロックゲージ①）。項目を外しても、登録済みの値は機器に残ります。</div>
      </div>
      <div class="editor-foot">
        <span class="sub" data-kdirty>${dirty(st) ? '<i class="fa-solid fa-pen"></i> 未保存の変更があります' : ''}</span>
        <span class="spacer"></span>
        <button type="button" class="btn" data-kreset ${dirty(st) ? '' : 'disabled'}>変更を取り消す</button>
        <button type="button" class="btn btn--primary" data-ksave><i class="fa-solid fa-check"></i>共通項目を保存</button>
      </div>`;
  }

  /** 画面の値を編集中の定義に読む */
  function read(st, root) {
    const form = root.querySelector('[data-kind-form]'); if (!form) return;
    const scope = form.querySelector('[data-kscope]'); if (scope) st.def.scope = scope.value;
    form.querySelectorAll('tr[data-kf]').forEach((tr) => {
      const f = st.def.fields[Number(tr.dataset.kf)]; if (!f) return;
      tr.querySelectorAll('[data-k]').forEach((el) => {
        const k = el.dataset.k;
        if (k === 'ident') { if (el.checked) st.def.identity = f.id; return; }
        if (k === 'label') { const x = el.value.trim(); if (f.builtin && !x) delete f.label; else f.label = x; return; }
        if (k === 'options') { f.options = el.value.split(/[、,，]/).map((x) => x.trim()).filter(Boolean); return; }
        f[k] = el.value;
      });
    });
  }

  function refreshDirty(st, ctl) {
    const w = ctl.win(); if (!w) return;
    const box = w.querySelector('[data-kdirty]'); if (box) box.innerHTML = dirty(st) ? '<i class="fa-solid fa-pen"></i> 未保存の変更があります' : '';
    const r = w.querySelector('[data-kreset]'); if (r) r.disabled = !dirty(st);
  }

  /** 見分ける項目が使えなくなったら、使える最初の項目に移して知らせる */
  function fixIdentity(st) {
    const cur = st.def.fields.find((f) => f.id === st.def.identity);
    if (cur && KF().isCandidate(cur)) return;
    const next = st.def.fields.find((f) => KF().isCandidate(f));
    st.def.identity = next?.id || '';
    st.notice = next ? `見分ける項目を「${next.label || KK.builtinFields.get(next.id)?.label}」に移しました（見分けるには「機器ごと」に入れる「文字」の項目が必要です）` : '見分けに使える項目がありません。「文字」「機器ごと」の項目を足してください';
  }

  function click(e, st, ctl) {
    const t = e.target; const w = ctl.win();
    read(st, w);
    st.notice = '';
    if (t.closest('[data-kadd]')) {
      st.def.fields.push({ id: KF().newKey(), label: '', type: 'text', place: 'asset', format: 'free' });
      ctl.render();
      ctl.win().querySelector('tr[data-kf]:last-child [data-k="label"]')?.focus();
      return;
    }
    const back = t.closest('[data-kback]');
    if (back) {
      const id = back.dataset.kback;
      st.def.fields.splice(id === 'maker' ? st.def.fields.findIndex((f) => f.id === 'model') + 1 : 0, 0, { id, builtin: true, ...(KF().TEXTUAL.includes(id) ? { format: 'alnum' } : {}) });
      ctl.render(); KK.flash(ctl.win().querySelector(`tr[data-kf] [placeholder="${KK.builtinFields.get(id).label}"]`)?.closest('tr'));
      return;
    }
    const tr = t.closest('tr[data-kf]');
    if (tr && t.closest('[data-kdel]')) {
      const i = Number(tr.dataset.kf); const f = st.def.fields[i];
      if (st.def.identity === f.id) return;
      st.def.fields.splice(i, 1);
      const has = usage(st.kind).assets.some((a) => String(KK.fieldValue(a, f.id) || '') !== '');
      st.notice = `「${f.label || KK.builtinFields.get(f.id)?.label}」を外します（保存で反映）。${has ? '登録済みの値は機器に残り、戻すと見えます。' : ''}`;
      ctl.render(); return;
    }
    if (tr && t.closest('[data-kmove]')) {
      const i = Number(tr.dataset.kf); const j = i + Number(t.closest('[data-kmove]').dataset.kmove);
      if (j < 0 || j >= st.def.fields.length) return;
      [st.def.fields[i], st.def.fields[j]] = [st.def.fields[j], st.def.fields[i]];
      ctl.render(); ctl.win().querySelector(`tr[data-kf="${j}"] [data-kmove="${j > i ? 1 : -1}"]`)?.focus();
      return;
    }
    if (t.closest('[data-kreset]')) { ctl.reopen(st.kind); return; }
    if (t.closest('[data-ksave]')) { save(st, ctl); return; }
    refreshDirty(st, ctl);
  }

  function change(e, st, ctl) {
    read(st, ctl.win());
    const k = e.target.dataset.k;
    if (k === 'ident' || k === 'type' || k === 'place' || e.target.matches('[data-kscope]')) {
      st.notice = '';
      if (k === 'type' || k === 'place') fixIdentity(st);
      ctl.render();
      if (k === 'ident') KK.flash(ctl.win().querySelector('[data-ident-label]'));
      return;
    }
    refreshDirty(st, ctl);
  }

  /** 項目名：打つたびに重なりをその行だけで知らせる */
  function input(e, st, ctl) {
    if (e.target.dataset.k !== 'label') { refreshDirty(st, ctl); return; }
    read(st, ctl.win());
    const tr = e.target.closest('tr[data-kf]');
    const i = Number(tr.dataset.kf);
    const me = st.def.fields[i];
    const label = (me.builtin ? (me.label || KK.builtinFields.get(me.id).label) : me.label).trim();
    const n = KK.util.norm(label);
    const other = st.def.fields.find((f, j) => j !== i && KK.util.norm((f.builtin ? (f.label || KK.builtinFields.get(f.id).label) : f.label || '').trim()) === n);
    const msg = n && other ? `「${label}」はほかの行にあります` : '';
    e.target.classList.toggle('is-invalid', !!msg);
    tr.querySelector('.field-error')?.remove();
    if (msg) e.target.closest('td').insertAdjacentHTML('beforeend', `<div class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</div>`);
    if (me.id === st.def.identity) { const b = ctl.win().querySelector('[data-ident-label]'); if (b) b.textContent = label || '（未選択）'; }
    refreshDirty(st, ctl);
  }

  async function save(st, ctl) {
    read(st, ctl.win());
    // 名前を入れていない新しい行は捨てる（値がまだ無いため）
    st.def.fields = st.def.fields.filter((f) => f.builtin || (f.label || '').trim());
    fixIdentity(st);
    const chk = KF().check(st.kind, st.def);
    if (!chk.ok) { KK.toast(chk.msg, { kind: 'warn' }); ctl.render(); return; }
    const kindLabel = KK.kinds.get(st.kind).label;
    let before;
    try { before = await KF().save(st.kind, st.def); } catch (err) { KK.toast(err.message, { kind: 'warn' }); return; }
    // 保存の結果：見分ける項目の未入力・重なりを数えて知らせる
    const list = usage(st.kind).assets;
    const missing = list.filter((a) => KK.rules.missingIdentity(a)).length;
    const groups = new Map();
    list.forEach((a) => {
      const sp = KK.rules.idSpec(a); if (!sp.fid) return; const v = KK.util.norm(String(KK.fieldValue(a, sp.fid) || '').trim()); if (!v) return;
      const key = `${sp.scope === 'location' ? a.locationId : sp.scope === 'category' ? a.categoryId : ''}|${sp.fid}|${v}`;
      groups.set(key, (groups.get(key) || 0) + 1);
    });
    const dups = [...groups.values()].filter((x) => x > 1).length;
    const label = KK.kindFields.identity(st.kind).label;
    const notes = [missing ? `${label}が未入力の機器が ${missing} 台あります（表の「${label} 未入力」で絞り込めます）` : '', dups ? `${label}が重なっている組が ${dups} 組あります` : ''].filter(Boolean);
    KK.toast(`${kindLabel}の共通項目を保存しました${notes.length ? '。' + notes.join('。') : ''}`, { kind: notes.length ? 'warn' : 'ok', undo: () => KF().restore(st.kind, before) });
    if (!ctl.win()) return;
    ctl.reopen(st.kind);
    KK.flash(ctl.win().querySelector('.editor-foot'));
  }

  KK.kindEditor = { start, html, click, change, input, save, read: (st, root) => read(st, root), dirty };
})();
