/* ── 個体の登録・編集フォーム（非モーダル） ──
   分類を選ぶと、その分類の項目と必須の番号が切り替わる。
   「続けて登録」で、分類・設置先・親を引き継いだまま次の個体を入れられる（セットの中身の登録向け）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;

  let win = null;
  let ctx = null; // { mode: 'new'|'edit', id, att: 写真・書類の下書き }

  // ── 選択肢 ──
  function categoryOptions(sel) {
    return KK.kinds.list().map((k) => {
      // セットの中身の分類は、セットの登録の窓の「中身」の表で入れる（単独では選ばない）
      const cats = KK.repo.categories.list().filter((c) => c.kind === k.id && (!c.parentCategoryId || c.id === sel));
      return cats.length ? `<optgroup label="${esc(k.label)}">${cats.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
  }
  function locationOptions(sel) {
    const out = [];
    const walk = (pid, depth) => KK.repo.locations.children(pid).forEach((l) => {
      out.push(`<option value="${l.id}"${l.id === sel ? ' selected' : ''}>${'　'.repeat(depth)}${esc(l.name)}${l.storage ? '（ラインに割り当てる前）' : ''}</option>`); walk(l.id, depth + 1);
    });
    walk(null, 0);
    return '<option value="">選んでください</option>' + out.join('');
  }
  /**
   * 親（構成）の欄。分類に「親にする分類」があれば、その分類の機器だけを全設置先から出し、必須にする（設置先は親に合わせる）。
   * なければ、同じ設置先の機器から選ぶ（設置先が決まるまで候補はない、と言葉で出す）
   */
  function parentFieldHtml(v, cat, parent, selfId) {
    const banned = new Set(selfId ? [selfId, ...KK.repo.assets.descendants(selfId).map((d) => d.id)] : []);
    const live = (a) => a.state !== 'retired' && !banned.has(a.id);
    const opt = (a) => `<option value="${a.id}"${a.id === v.parentId ? ' selected' : ''}>${esc(R.category(a).name)} ${esc(R.identity(a))}${a.locationId !== parent?.locationId || !parent ? `（${esc(KK.repo.locations.path(a.locationId))}）` : ''}</option>`;
    const pc = cat?.parentCategoryId && KK.repo.categories.get(cat.parentCategoryId);
    if (pc) {
      const cands = KK.repo.assets.list().filter((a) => a.categoryId === pc.id && (live(a) || a.id === v.parentId)).sort(R.compareIdentity);
      return `<div class="field span-3"><label>親（${esc(pc.name)}）<span class="req">*</span></label>
        <select class="input" data-field="parentId" data-next><option value="">${cands.length ? `${esc(pc.name)}を選ぶ` : `${esc(pc.name)}がまだありません`}</option>${cands.map(opt).join('')}</select>
        <span class="hint">${cands.length ? `${esc(cat.name)}は${esc(pc.name)}の中に入れます。設置先は親に合わせます` : `先に${esc(pc.name)}を登録してください`}</span></div>`;
    }
    const loc = parent ? parent.locationId : v.locationId;
    const cands = loc ? KK.repo.assets.list().filter((a) => (live(a) && a.locationId === loc) || a.id === v.parentId).sort(R.compareIdentity) : (parent ? [parent] : []);
    return `<div class="field span-2"><label>親（構成）</label><select class="input" data-field="parentId" data-next><option value="">なし（単独）</option>${cands.map(opt).join('')}</select>
      ${loc ? '' : '<span class="hint">設置先を選ぶと、同じ設置先の機器から選べます</span>'}</div>`;
  }
  const I = KK.inherit;

  /**
   * 桁・引き継ぎの基準にする「入力中の個体」（まだ保存していない値で決める）。
   * フォームに欄の無い値（型式で決める値など）は、保存してある値を使う（古いデータの値もそのまま見せる）
   */
  function ctxAsset(v) {
    const st = ctx?.id ? KK.repo.assets.get(ctx.id) : null;
    const pick = (k) => (v[k] !== undefined ? v[k] : st?.[k]);
    const unit = pick('unit'); const range = pick('range');
    return {
      categoryId: v.categoryId, parentId: v.parentId || null, modelId: v.modelId || null,
      resolution: KK.num.parseRes(pick('resolution')) || null, unit: unit === '__inherit' || unit === undefined ? null : unit,
      makerId: pick('makerId') || null, calibratorId: v.calibratorId || null, calType: v.calType || null,
      range: range && (range.min || range.max) ? range : null, props: { ...(st?.props || {}), ...(v.props || {}) }
    };
  }
  /** 自分の値を外したときに引き継ぐ値（placeholder に出す） */
  function inheritedCtx(v) {
    return { ...ctxAsset(v), resolution: null, unit: null, range: null, makerId: null, calibratorId: null, calType: null, props: {} };
  }
  const fromText = (r, text) => (text ? I.inheritLabel(r.source, text) : '');
  /** 「1 → 1.000 mm」の表示の例 */
  function resSample(v) {
    const a = ctxAsset(v);
    const d = R.digits(a); const unit = R.resolution(a).unit;
    if (d == null) return '<span class="sub">入力値のまま：打ったとおりの桁で表示します</span>';
    return `<b>1</b> → <b>${esc(KK.num.format('1', d).text)}</b>${unit ? ' ' + esc(unit) : ''}`;
  }

  /**
   * 型式・メーカー・測定範囲・単位・最小表示量・校正区分・校正会社。値を入れる場所は 1 つにする：
   * ・型式を使う分類：型式を選ぶだけ（必須）。メーカーなど型式で決める値は、型式の値を読むだけで見せる
   * ・型式を使わない分類：メーカー・測定範囲・単位はこの機器に入れる。最小表示量は分類の基本で決める
   * ・校正区分・校正会社はいつも機器ごと
   */
  function modelSectionHtml(v, cat) {
    const own = ctxAsset(v); const inh = inheritedCtx(v);
    const mk = I.maker(inh); const cal = I.calibrator(inh); const ct = I.calType(inh);
    const r = I.range(inh); const un = I.unit(inh);
    const external = I.calType(own).value === 'external';
    const unitLabel = KK.units.label(I.unit(own).value);
    const use = (id) => KK.useField(cat, id);
    const L = (id) => esc(KK.fieldLabel(cat, id));
    const parts = [];
    const calTypeHtml = use('calType') ? `<div class="field span-2" data-cvk="f:calType"><label>${L('calType')}</label><select class="input" data-field="calType" data-next>
          <option value="">${esc(I.inheritLabel(ct.source, KK.calTypes[ct.value].label))}</option>
          ${Object.entries(KK.calTypes).map(([k, t]) => `<option value="${k}"${v.calType === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select></div>` : '';
    if (KK.conform.usesModel(cat)) {
      const model = KK.repo.models.get(v.modelId);
      parts.push(`<div class="field span-4" data-cvk="f:model"><label>${L('model')}<span class="req" title="型式で決まる値を引き継ぐため必須">*</span> <span class="sub">（「${esc(cat.name)}」の型式の表から選ぶ）</span></label>
          ${KK.combo.html({ name: 'model', field: 'modelId', id: v.modelId, label: I.modelLabel(model), placeholder: '型番・名称・メーカーで探す' })}
          ${!model && v.model ? `<span class="hint">旧い記述：${esc(v.model)}</span>` : ''}</div>`);
      parts.push(calTypeHtml);
      parts.push(`<div class="field span-6" data-model-panel data-cvk="f:model">${modelPanelHtml(v, cat)}</div>`);
    } else {
      if (use('maker')) parts.push(`<div class="field span-2" data-cvk="f:maker"><label>${L('maker')}</label>
          ${KK.combo.html({ name: 'maker', field: 'makerId', id: v.makerId, label: I.companyName(v.makerId), placeholder: fromText(mk, I.companyName(mk.value)) || '会社名で探す' })}
          ${mk.value ? `<span class="hint">空欄なら${esc(fromText(mk, I.companyName(mk.value)))}</span>` : ''}</div>`);
      if (use('range')) parts.push(`<div class="field span-2" data-cvk="f:range"><label>${L('range')}</label><div class="range-row">
          <input class="input" data-field="rangeMin" inputmode="decimal" value="${esc(v.range?.min ?? '')}" placeholder="下限" data-next><span>〜</span>
          <input class="input" data-field="rangeMax" inputmode="decimal" value="${esc(v.range?.max ?? '')}" placeholder="上限" data-next><span class="unit">${esc(unitLabel === KK.units.NONE_LABEL ? '' : unitLabel)}</span></div>
          <span class="hint">${r.value ? `空欄なら${esc(I.inheritLabel(r.source, I.rangeText(inh)))}` : '例：0〜25、0.01〜0.5'}</span></div>`);
      if (use('unit')) parts.push(`<div class="field span-2" data-cvk="f:unit"><label>${L('unit')}</label><select class="input" data-field="unit" data-next>${KK.units.options(v.unit ?? null, { inherit: I.inheritLabel(un.source, KK.units.label(un.value)) })}</select></div>`);
      if (use('resolution')) {
        // 最小表示量は分類の基本で決める（機器ごとには入れない）
        const res = I.resolution(own);
        parts.push(`<div class="field span-2" data-cvk="f:resolution"><label>${L('resolution')}</label>
          <div class="roval"><span>${esc(KK.num.resLabel(res.value))}</span><button type="button" class="roval__go" data-goto-res title="分類と型式の「${esc(cat.name)}」で変えます">分類で決める<i class="fa-solid fa-arrow-right"></i></button></div>
          <span class="hint" data-res-sample>${res.source === 'asset' ? '<i class="fa-solid fa-triangle-exclamation"></i> この機器だけ違う値です（分類と型式で直せます）' : resSample(v)}</span></div>`);
      }
      parts.push(calTypeHtml);
    }
    if (use('calibrator')) parts.push(`<div class="field span-4" data-cvk="f:calibrator"><label>${L('calibrator')} ${external ? '' : '<span class="sub">（社内校正のため不要）</span>'}</label>
          ${KK.combo.html({ name: 'calibrator', field: 'calibratorId', id: v.calibratorId, label: I.companyName(v.calibratorId), disabled: !external,
            placeholder: external ? (fromText(cal, I.companyName(cal.value)) || '会社名で探す') : '社内校正' })}</div>`);
    return parts.join('');
  }

  /** 型式で決まる値の一覧（読むだけ）。値を変えるのは型式の表だけ */
  function modelPanelHtml(v, cat) {
    const keys = KK.conform.modelKeys(cat);
    if (!keys.length) return '';
    const model = KK.repo.models.get(v.modelId);
    const head = `<label>型式で決まる値 <span class="sub">（型式の表で決めます。機器ごとには変えません）</span></label>`;
    if (!model) {
      return `${head}<div class="mvals is-empty"><i class="fa-solid fa-arrow-up"></i>型式を選ぶと、${esc(keys.map((k) => k.label).join('・'))} が入ります</div>`;
    }
    const a = ctxAsset(v);
    const text = (k) => {
      if (k.key === 'maker') return esc(I.companyName(I.maker(a).value));
      if (k.key === 'range') return esc(I.rangeText(a));
      if (k.key === 'unit') return esc(KK.units.label(I.unit(a).value));
      if (k.key === 'resolution') return esc(KK.num.resLabel(I.resolution(a).value));
      const val = I.prop(a, k.key).value;
      return KK.fieldTypes.get(k.def.type)?.format(val, k.def, a) ?? esc(val);
    };
    const st = ctx?.id ? KK.repo.assets.get(ctx.id) : null;
    const bad = st ? KK.conform.check({ ...st, categoryId: cat.id, modelId: model.id }) : null;
    const odd = new Set((bad?.diffs || []).map((d) => d.key));
    return `${head}<div class="mvals">
        ${keys.map((k) => { const t = text(k); return `<span class="mvals__item${odd.has(k.key) ? ' is-odd' : ''}"><span class="mvals__k">${esc(k.label)}</span><span class="mvals__v">${t || '<span class="sub">—</span>'}</span></span>`; }).join('')}
        <button type="button" class="roval__go mvals__go" data-edit-model title="「${esc(I.modelLabel(model))}」の行を開きます">型式の表で直す<i class="fa-solid fa-arrow-right"></i></button></div>
      ${bad ? `<div class="mvals__warn"><i class="fa-solid fa-triangle-exclamation"></i> この機器だけ型式と違う値を持っています（${esc(bad.diffs.map((d) => `${d.label} ${d.own}／型式は ${d.base}`).join('、'))}）。今はこの機器の値で表示しています。
        <button type="button" class="roval__go" data-fix-conform>分類と型式で直す<i class="fa-solid fa-arrow-right"></i></button></div>` : ''}`;
  }

  /** 入力中の値で見分け方を決める（保管庫かどうかで変わる） */
  function specOf(v) {
    const parentLoc = v.parentId && KK.repo.assets.get(v.parentId)?.locationId;
    return R.idSpec({ categoryId: v.categoryId, locationId: parentLoc || v.locationId });
  }
  const SCOPE_TEXT = { location: '設置先ごとに重複不可', global: '全社で重複不可', category: '保管庫・分類の中で重複不可', none: '台数で数える' };
  /** 見分ける欄の選び方（保管庫で番号なしの分類は見分ける欄が無いので、台数の欄） */
  const identSel = (sp) => (sp?.fid ? KK.fieldSelector(sp.fid) : '[data-qty]');
  /** 台数の欄を出すか：新しく登録・保管庫で番号なし・単独（構成の子・セットでない） */
  const qtyOn = (v, cat, sp) => ctx.mode === 'new' && !!sp?.none && !v.parentId && !KK.contentsTable.has(cat);
  const QTY_MAX = 100;
  /** 台数の欄の値：1〜QTY_MAX の整数でなければ null */
  function readQty() {
    const el = win?.querySelector('[data-qty]'); if (!el) return 1;
    const t = String(el.value || '').normalize('NFKC').trim();
    if (!/^\d+$/.test(t)) return null;
    const n = Number(t);
    return n >= 1 && n <= QTY_MAX ? n : null;
  }

  /** 番号・名称と大分類で足した共通項目。見分ける項目を先頭に置く */
  function commonHtml(v, cat, sp) {
    if (!cat) return '';
    const cf = KK.catFields(cat);
    const viaModel = KK.conform.usesModel(cat);
    // 保管庫で番号なしの分類は、ラインで見分ける項目（管理番号など）を出さない（割り当てるときに入れる）
    const lineId = sp.none ? KK.kindFields.identity(cat.kind).id : null;
    const list = KK.kindFields.list(cat.kind).filter((f) => (f.textual || !f.builtin) && KK.useField(cat, f.id) && !(viaModel && f.place === 'model') && !KK.calAlias.is(f) && f.id !== lineId);
    list.sort((x, y) => (y.id === sp.fid) - (x.id === sp.fid));
    return list.map((f) => {
      const isId = f.id === sp.fid;
      const req = isId ? '<span class="req" title="見分けるため必須">*</span>' : '';
      const fmt = f.format === 'alnum' ? '<span class="sub" title="半角の英数字と記号（全角は半角に直します）"> 英数字</span>' : '';
      const extra = isId ? '<div class="suggest-host" data-suggest-host aria-live="polite"></div>' : '';
      if (f.builtin) {
        return `<div class="field ${isId ? 'span-3' : 'span-2'}"${isId ? '' : ` data-cvk="f:${esc(f.id)}"`}><label>${esc(KK.fieldLabel(cat, f.id))}${req}${fmt}</label><input class="input" data-field="${f.id}" value="${esc(v[f.id] ?? '')}"${f.format === 'alnum' ? ' data-alnum' : ''} data-next>${extra}</div>`;
      }
      const fd = cf.find((x) => x.key === f.key);
      const span = isId ? 'span-3' : (fd.type === 'longtext' ? 'span-6' : 'span-2');
      return `<div class="field ${span}"${isId ? '' : ` data-cvk="f:${esc(f.id)}"`}><label>${esc(fd.label)}${req || (fd.required ? '<span class="req">*</span>' : '')}${fmt}</label>
        ${KK.fieldTypes.get(fd.type)?.input(fd, v.props?.[fd.key] ?? '', ctxAsset(v)) || ''}${extra}</div>`;
    }).join('');
  }

  /** 分類だけの項目のうち、この機器に入れるもの（型式を使う分類では、型式で決める項目は型式の表で入れる） */
  const ownFields = (cat) => (cat?.fields || []).filter((f) => !(KK.conform.usesModel(cat) && f.place === 'model') && !KK.calAlias.is(f));

  /** 「校正日」の項目がある分類：別に入れなくてよいことを前回校正日の下に添える */
  function calAliasNote(cat) {
    const names = [...new Set(KK.calAlias.fields(cat).map((f) => f.label))];
    return names.length ? `<br>「${esc(names.join('」「'))}」もこの日付です（別に入れる必要はありません）` : '';
  }

  // ── フォーム本体 ──
  function bodyHtml(v) {
    const cat = KK.repo.categories.get(v.categoryId);
    const sp = cat ? specOf(v) : null;
    const inStore = !!sp && KK.storage.isLoc((v.parentId && KK.repo.assets.get(v.parentId)?.locationId) || v.locationId);
    const lineLabel = cat ? KK.fieldLabel(cat, KK.kindFields.identity(cat.kind).id) : '';
    const parent = v.parentId && KK.repo.assets.get(v.parentId);
    // 親が必須の分類は、親を設置先より前に置く（親を選ぶと設置先が決まるため）
    const needParent = !!cat?.parentCategoryId;
    const defInterval = cat?.intervalMonths || 12;
    return `
      <form class="form-grid" novalidate autocomplete="off">
        <div class="field span-3" data-cvk="f:category"><label>分類<span class="req">*</span></label><select class="input" data-field="categoryId" data-next>${categoryOptions(v.categoryId)}</select>
          <span class="hint">${sp ? (sp.none ? `見分け方：保管庫では番号なし（${SCOPE_TEXT.none}）` : `見分け方：${esc(sp.label)}（${SCOPE_TEXT[sp.scope]}）`) : ''}</span></div>
        ${needParent ? parentFieldHtml(v, cat, parent, ctx.id) : ''}
        <div class="field span-3"><label>設置先<span class="req">*</span></label>
          <select class="input" data-field="locationId" data-next ${parent || needParent ? 'disabled' : ''}>${locationOptions(parent ? parent.locationId : v.locationId)}</select>
          ${parent ? '<span class="hint">親と一緒に置く（親の設置先に合わせます）</span>'
            : needParent ? '<span class="hint">親を選ぶと決まります</span>'
            : inStore ? `<span class="hint"><i class="fa-solid fa-box-archive"></i> 保管庫では${sp.none ? `番号なしで置きます。${esc(lineLabel)}はラインに割り当てるときに付けます` : sp.storage ? `${esc(sp.label)}で見分けます。${esc(lineLabel)}は空欄にできます（割り当てるときに入れる）` : `この分類も${esc(sp.label)}で見分けます`}</span>`
              : '<span class="hint">ライン・課のどの階層にも置けます</span>'}</div>
        ${cat && qtyOn(v, cat, sp) ? `<div class="field span-2"><label>台数<span class="req">*</span></label>
          <div class="unit-input"><input class="input" data-qty inputmode="numeric" value="${esc(ctx.qty ?? 1)}" aria-label="まとめて登録する台数" data-next><span class="unit">台</span></div>
          <span class="hint">同じ物をまとめて登録します（1 台ずつの記録になります）</span></div>` : ''}
        ${commonHtml(v, cat, sp)}
        ${needParent ? '' : parentFieldHtml(v, cat, parent, ctx.id)}
        ${modelSectionHtml(v, cat)}
        <div class="field span-3" data-cvk="due"><label>前回校正日</label>${KK.dateInputHtml('lastCalDate', v.lastCalDate || KK.calAlias.legacyValue(v, cat))}
          <span class="hint">${parent ? '空欄なら親の校正日を引き継ぎます' : '空欄なら「校正日なし」として表示します'}${calAliasNote(cat)}</span></div>
        <div class="field span-1" data-cvk="due"><label>周期</label><div class="unit-input"><input class="input" data-field="intervalMonths" inputmode="numeric" value="${esc(v.intervalMonths ?? '')}" placeholder="${defInterval}" data-next><span class="unit">か月</span></div></div>
        <div class="field span-2" data-cvk="f:state"><label>状態</label><select class="input" data-field="state" data-next>${Object.entries(KK.assetStates).filter(([k, s]) => !s.viaAction || k === v.state).map(([k, s]) => `<option value="${k}"${k === (v.state || 'active') ? ' selected' : ''}>${s.label}</option>`).join('')}</select></div>
        ${I.calType(ctxAsset(v)).value === 'external'
          ? '<div class="field span-6" data-cvk="due"><label>校正に使った標準器</label><span class="hint"><i class="fa-solid fa-truck-fast"></i> 外部校正のため、標準器は記録しません（校正会社の成績書を「写真・書類」に添付してください）</span></div>'
          : '<div class="field span-6" data-cvk="due"><label>校正に使った標準器 <span class="sub">（前回校正日の校正で使ったもの）</span></label><div data-std-host></div></div>'}
        ${ownFields(cat).length ? `<div class="form-sep">${esc(cat.name)} の項目</div>` : ''}
        ${ownFields(cat).map((f) => `<div class="field ${f.type === 'longtext' ? 'span-6' : 'span-2'}" data-cvk="f:p:${esc(f.key)}"><label>${esc(f.label)}${f.required ? '<span class="req">*</span>' : ''}</label>
          ${KK.fieldTypes.get(f.type)?.input(f, v.props?.[f.key] ?? '', ctxAsset(v)) || ''}</div>`).join('')}
        ${KK.contentsTable.html(setCtx(v), ctx.ctSnap)}
        <div class="field span-6" data-cvk="f:note"><label>備考</label><textarea class="input input--area" data-field="note" rows="2">${esc(v.note)}</textarea></div>
        <div class="field span-6" data-cvk="att"><label>写真・書類 <span class="sub">外観写真・校正証明書など。「${ctx.mode === 'new' ? '登録する' : '保存する'}」で保存し、閉じれば取りやめます</span></label><div data-att-host></div></div>
      </form>`;
  }

  /**
   * 中身（セットの中の物）の窓：分類の「詳細に出すもの」で外したもの（セットと同じ値）を、窓の下の 1 か所に畳む。
   * 押せば開いて、この中身だけ変えられる。中身が自分の値を持つ欄は畳まない（childview.js と同じ決まり）
   */
  function foldInherited(v) {
    const cat = KK.repo.categories.get(v.categoryId);
    const stored = ctx.id ? KK.repo.assets.get(ctx.id) : null;
    const a = { ...(stored || {}), id: ctx.id, categoryId: v.categoryId, parentId: v.parentId || null };
    if (!cat || !KK.childView.applies(a)) return;
    const form = win.querySelector('.form-grid');
    const els = [...form.querySelectorAll(':scope > [data-cvk]')].filter((el) => !KK.childView.shows(a, el.dataset.cvk));
    if (!els.length) return;
    const names = { due: '前回校正日・周期', att: '写真・書類' };
    const labels = [...new Set(els.map((el) => names[el.dataset.cvk] || el.querySelector('label')?.childNodes[0]?.textContent.trim() || ''))].filter(Boolean);
    const set = KK.repo.assets.get(v.parentId);
    const fold = KK.util.el(`<details class="form-fold span-6" data-form-fold${ctx.foldOpen ? ' open' : ''}>
      <summary><i class="fa-solid fa-box-open"></i>${esc(set ? R.identity(set) : 'セット')}と同じ<span class="form-fold__free">入力不要</span><span class="sub">${esc(labels.join('・'))} ／ この中身だけ違うときに開く</span></summary>
      <div class="form-fold__note"><i class="fa-solid fa-circle-info"></i>空欄のままで${esc(set ? R.identity(set) : 'セット')}の値を使います。この中身だけ違うときに入れてください</div>
      <div class="form-grid"></div></details>`);
    els.forEach((el) => fold.querySelector('.form-grid').appendChild(el));
    form.insertBefore(fold, form.querySelector(':scope > [data-cvk="f:note"], :scope > [data-cvk="att"]') || null);
    fold.addEventListener('toggle', () => { ctx.foldOpen = fold.open; });
  }

  /** 中身の表に渡すセットの値（入力中の値で決める） */
  function setCtx(v) {
    const cat = KK.repo.categories.get(v.categoryId);
    const parent = v.parentId && KK.repo.assets.get(v.parentId);
    return { cat, setId: ctx.id, setIdent: cat ? KK.fieldValue(v, specOf(v).fid) : '', locationId: parent ? parent.locationId : v.locationId, state: v.state };
  }

  function footHtml() {
    const isNew = ctx.mode === 'new';
    return `<span class="sub foot__hint">Enter で次の欄／Shift+Enter で前／Ctrl+Enter で${isNew ? '登録' : '保存'}</span>
      ${isNew ? `<label class="chk"><input type="checkbox" data-continue ${ctx.cont ? 'checked' : ''}>続けて登録</label>` : ''}
      <button type="button" class="btn" data-close-form>閉じる</button>
      <button type="button" class="btn btn--primary" data-submit><i class="fa-solid fa-check"></i>${isNew ? '登録する' : '保存する'}</button>`;
  }

  /** フォームから値を読む */
  function read() {
    const f = win.querySelector('form');
    const v = {};
    f.querySelectorAll('[data-field]').forEach((el) => {
      v[el.dataset.field] = el.hasAttribute('data-date') ? KK.readDateInput(el) : el.value;
    });
    const props = {};
    const cat = KK.repo.categories.get(v.categoryId);
    KK.catFields(cat).forEach((fd) => {
      const el = f.querySelector(`[data-prop="${CSS.escape(fd.key)}"]`);
      if (el) props[fd.key] = KK.fieldTypes.get(fd.type)?.read(el) ?? el.value;
    });
    v.props = props;
    // 「校正日」など前回校正日と同じ意味の項目は、窓には出さず、前回校正日の値をそのまま持たせる
    KK.calAlias.fields(cat).forEach((f) => { props[f.key] = v.lastCalDate ?? ''; });
    // 使わない項目は送らない（undefined なら保存時に元の値を保つ）
    if ('rangeMin' in v) v.range = { min: v.rangeMin ?? '', max: v.rangeMax ?? '', unit: null };
    delete v.rangeMin; delete v.rangeMax;
    // 外部校正では標準器を記録しない
    v.calStandards = I.calType(ctxAsset(v)).value === 'external' ? [] : ctx.std.selected.slice();
    if (v.parentId) v.locationId = KK.repo.assets.get(v.parentId)?.locationId || v.locationId;
    if (v.intervalMonths !== '') v.intervalMonths = String(v.intervalMonths).normalize('NFKC');
    return v;
  }

  /** 登録の窓だけで確かめること：型式を使う分類では型式が必須（型式の値を引き継ぐため） */
  function formErrors(v) {
    const cat = KK.repo.categories.get(v.categoryId);
    return KK.conform.usesModel(cat) && !v.modelId ? { modelId: `型式を選んでください（無いときは欄の下の案内から「${cat.name}」の型式の表に足せます）` } : {};
  }

  function showErrors(err) {
    ctx.std.error = err.calStandards || '';
    stdCtl && stdCtl.redraw();
    win.querySelectorAll('.field-error').forEach((x) => { if (!x.closest('[data-std-host]')) x.remove(); });
    win.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
    Object.entries(err).forEach(([k, msg]) => {
      const sel = k.startsWith('prop:') ? `[data-prop="${CSS.escape(k.slice(5))}"]` : `[data-field="${k}"]`;
      let el = win.querySelector(sel); if (!el) return;
      if (el.type === 'hidden') el = el.closest('.combo')?.querySelector('[data-combo-input]') || el;
      el.classList.add('is-invalid');
      const fold = el.closest('[data-form-fold]'); if (fold) fold.open = true;
      el.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</span>`);
    });
    const first = win.querySelector('.is-invalid') || (err.calStandards ? win.querySelector('[data-std-toggle]') : null);
    return first;
  }

  /** 値を保ったまま描き直す（分類や親を変えたとき） */
  function rerender(v, { freshContents = false } = {}) {
    const focusKey = document.activeElement?.dataset?.field;
    ctx.ctSnap = freshContents ? null : KK.contentsTable.snapshot(win);
    win.querySelector('.floating__body').innerHTML = bodyHtml(v);
    foldInherited(v);
    ctx.ctSnap = null;
    mountStd();
    mountAtt();
    applyPlaceholders(v);
    win.querySelectorAll('[data-num]').forEach(formatNum);
    renderSuggest();
    if (focusKey) win.querySelector(`[data-field="${focusKey}"]`)?.focus();
  }

  /** 分類の項目：空欄なら型式の値を placeholder に出す */
  function applyPlaceholders(v) {
    const inh = inheritedCtx(v);
    const cat = KK.repo.categories.get(v.categoryId);
    KK.catFields(cat).forEach((f) => {
      const el = win.querySelector(`[data-prop="${CSS.escape(f.key)}"]`); if (!el || el.tagName === 'SELECT' || el.hasAttribute('data-date')) return;
      const r = I.prop(inh, f.key);
      if (!r.value) return;
      const text = f.type === 'number' ? KK.num.format(r.value, KK.num.fieldDigits(f, ctxAsset(v))).text : r.value;
      el.placeholder = I.inheritLabel(r.source, text);
    });
  }

  // ── 写真・書類：窓の中では下書きに持ち、「登録する／保存する」でまとめて書く ──
  const emptyAtt = () => ({ loaded: [], added: [], removed: new Set(), patches: new Map() });
  let attCtl = null;
  function formSource() {
    const P = ctx.att;
    const src = {
      asset: () => ({ ...(ctx.id ? KK.repo.assets.get(ctx.id) : {}), lastCalDate: win ? KK.readDateInput(win.querySelector('[data-field="lastCalDate"]')) : '' }),
      list: async () => [...P.loaded.filter((x) => !P.removed.has(x.id)), ...P.added].map((x) => ({ ...x, ...(P.patches.get(x.id) || {}) })),
      async add(files) { const a = src.asset(); const recs = files.map((f) => KK.attach.make(a, f)); P.added.push(...recs); return recs.map((r) => r.id); },
      async remove(id) { const i = P.added.findIndex((x) => x.id === id); if (i >= 0) P.added.splice(i, 1); else P.removed.add(id); },
      async update(id, patch) { P.patches.set(id, { ...(P.patches.get(id) || {}), ...patch }); },
      async setMain(id) { (await src.list()).forEach((x) => src.update(x.id, { main: x.id === id })); }
    };
    return src;
  }
  function mountAtt() {
    const host = win.querySelector('[data-att-host]');
    attCtl = host ? KK.attachStrip.mount(host, formSource()) : null;
  }
  /** 下書きを書く。書いた件数を返す */
  async function saveAttachments(assetId) {
    const P = ctx.att; let n = 0;
    for (const x of P.added) { await KK.repo.attachments.add({ ...x, ...(P.patches.get(x.id) || {}), assetId }); n++; }
    for (const id of P.removed) { await KK.repo.attachments.remove(id); n++; }
    for (const x of P.loaded) { const p = P.patches.get(x.id); if (p && !P.removed.has(x.id)) { await KK.repo.attachments.update(x.id, p); n++; } }
    return n;
  }

  let stdCtl = null;
  function mountStd() {
    const host = win.querySelector('[data-std-host]');
    if (!host) { stdCtl = null; return; }
    stdCtl = KK.stdPicker.mount(host, ctx.std, {
      getDate: () => KK.readDateInput(win.querySelector('[data-field="lastCalDate"]')),
      selfId: ctx.id
    });
  }

  /** 窓を開いたあとに、別のタブや別の窓（校正の記録など）で同じ機器が変わったか。変わっていれば知らせて true */
  function changedElsewhere() {
    if (!ctx.id) return false;
    const cur = KK.repo.assets.get(ctx.id);
    if (!cur) { KK.toast('この機器は、別の場所で削除されています。保存していません', { kind: 'danger' }); return true; }
    if (cur.updatedAt === ctx.base) return false;
    KK.toast('この窓を開いたあとに、別の場所で同じ機器が変更されています。まだ保存していません', { kind: 'warn',
      action: { icon: 'fa-floppy-disk', label: 'この内容で上書きする', run: () => { if (!win?.isConnected) return; ctx.base = KK.repo.assets.get(ctx.id)?.updatedAt; submit(); } } });
    return true;
  }

  async function submit() {
    if (changedElsewhere()) return;
    const bad = KK.combo.unmatched(win);
    if (bad) { bad.focus(); KK.toast('一覧にない名前があります。候補から選ぶか、欄の下の案内から台帳に足してください', { kind: 'warn' }); return; }
    const v = read();
    const qty = readQty();
    const err = { ...R.validate(v, ctx.id), ...formErrors(v) };
    let first = showErrors(err) || KK.contentsTable.validate(win, setCtx(v));
    if (qty === null) {
      const q = win.querySelector('[data-qty]');
      q.classList.add('is-invalid');
      q.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>1〜${QTY_MAX} の数を入れてください</span>`);
      first = first || q;
    }
    if (first) { (first.querySelector?.('input') || first).focus(); KK.toast('入力を確認してください', { kind: 'warn' }); return; }
    try {
      const saved = await KK.assetService.save(v, ctx.id);
      win.dirty = false; if (ctx.id) ctx.base = saved.updatedAt;
      await saveAttachments(saved.id);
      // 台数ぶん、同じ値で 1 台ずつ登録する（写真・書類は 1 台目に付ける）
      for (let i = 1; i < (qty || 1); i++) await KK.assetService.save(v, null);
      const ct = await KK.contentsTable.save(win, saved);
      const ctText = ct.added || ct.updated ? `（中身 ${[ct.added ? `${ct.added} 個を追加` : '', ct.updated ? `${ct.updated} 個を更新` : ''].filter(Boolean).join('・')}）` : '';
      const label = `${R.category(saved).name} ${R.identity(saved)}${qty > 1 ? ` ${qty} 台` : ''}${ctText}`;
      KK.bus.emit('asset:saved', { id: saved.id });
      if (ctx.mode === 'new' && saved.parentId) KK.state.toggleExpanded(KK.repo.assets.topOf(saved.id).id, true);
      KK.repo.settings.set('lastCategoryId', saved.categoryId).catch(() => {});
      KK.ledger.render();
      if (ctx.mode === 'new' && ctx.cont) {
        KK.toast(`${label} を登録しました（続けて入力できます）`);
        ctx.att = emptyAtt();
        rerender({ ...v, mgmtNo: '', serial: '', props: {}, note: '' }, { freshContents: true });
        KK.flash(win.querySelector('.floating__head'));
        win.querySelector(identSel(specOf(saved)))?.focus();
      } else {
        KK.toast(`${label} を${ctx.mode === 'new' ? `${KK.repo.locations.path(saved.locationId)} に登録` : '保存'}しました`);
        win.close();
        KK.state.set({ selectedId: saved.id });
      }
    } catch (e) {
      KK.toast(`保存できませんでした：${e.message}`, { kind: 'danger' });
    }
  }

  function open(v, mode, id, title, standards = [], { focusContents = false } = {}) {
    ctx = { mode, id: id || null, base: KK.repo.assets.get(id)?.updatedAt, att: emptyAtt(), qty: 1, cont: ctx?.cont || false, lastLoc: v.locationId, std: { selected: standards.slice(), open: false, query: '', error: '' } };
    // 中身の表がある分類（セット）は、表が収まる幅で開く
    const wide = KK.contentsTable.has(KK.repo.categories.get(v.categoryId));
    const my = ctx; let kept = null;
    win = KK.floating({ id: 'assetForm', title, icon: mode === 'new' ? 'fa-plus' : 'fa-pen', width: wide ? 760 : 600, body: '', foot: footHtml(),
      onClose: () => { kept = { stdCtl, attCtl }; }, guard: { onReopen: (w) => { win = w; ctx = my; ({ stdCtl, attCtl } = kept); } } });
    win.querySelector('.floating__body').innerHTML = bodyHtml(v);
    foldInherited(v);
    mountStd();
    mountAtt();
    if (id) { const my = ctx; KK.repo.attachments.forAsset(id).then((list) => { if (ctx !== my) return; my.att.loaded = list; attCtl?.refresh(); }); }
    applyPlaceholders(v);
    renderSuggest();
    KK.wireFormAssist(win);
    KK.resInput.wire(win);
    // 型式・会社はここでは選ぶだけ。一覧にないときは型式の表・会社の台帳を開き、足されたら自動で選ぶ
    KK.combo.wire(win, {
      model: KK.setupUi.modelSource(() => read().categoryId, () => win),
      maker: KK.directoryUi.companySource('maker'),
      calibrator: KK.directoryUi.companySource('calibrator')
    });
    wire();
    KK.contentsTable.wire(win, () => setCtx(read()));
    if (focusContents) {
      setTimeout(() => { const box = win.querySelector('[data-ct-cat]'); const el = box && [...box.querySelectorAll('[data-ct-row]')].pop()?.querySelector('[data-ct]'); if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); KK.flash(box); } }, 0);
      return;
    }
    setTimeout(() => (mode === 'new' && v.categoryId && KK.repo.categories.get(v.categoryId) ? win.querySelector(identSel(specOf(v))) : win.querySelector('[data-field="categoryId"]'))?.focus(), 0);
  }

  function wire() {
    // 番号・名称：打つたびに重複・書式をその欄だけで知らせ、次の番号の候補を出す（空の欄は責めない）
    const live = KK.util.debounce(() => {
      if (!win) return;
      const v = read(); const err = R.validate(v, ctx.id);
      liveFields(v).forEach((id) => {
        const el = win.querySelector(KK.fieldSelector(id)); if (!el) return;
        el.classList.remove('is-invalid'); el.closest('.field').querySelector('.field-error')?.remove();
        const msg = err[KK.fieldErrKey(id)];
        if (msg && String(KK.fieldValue(v, id) || '').trim()) {
          el.classList.add('is-invalid');
          el.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</span>`);
        }
      });
      renderSuggest();
    }, 250);
    win.addEventListener('input', (e) => {
      if (e.target.matches('[data-qty]')) { ctx.qty = e.target.value; e.target.classList.remove('is-invalid'); e.target.closest('.field').querySelector('.field-error')?.remove(); return; }
      const id = e.target.dataset.field || e.target.dataset.prop;
      if (!id) return;
      const v = read();
      if (liveFields(v).includes(id)) live();
      // セットの名前を変えたら、中身の自動の名前も付け直す
      if (KK.repo.categories.get(v.categoryId) && id === specOf(v).fid) KK.contentsTable.syncNames(win, setCtx(v));
    });
    // 英数字の欄：出たら全角を半角に直す
    win.addEventListener('focusout', (e) => {
      if (!isAlnumEl(e.target)) return;
      const t = KK.toAlnum(e.target.value);
      if (t !== e.target.value) { e.target.value = t; KK.flash(e.target); live(); }
    });
    win.addEventListener('click', (e) => {
      const b = e.target.closest('[data-suggest]'); if (!b) return;
      const sp = specOf(read()); if (!sp.fid) return;
      const el = win.querySelector(KK.fieldSelector(sp.fid)); if (!el) return;
      el.value = b.dataset.suggest; KK.flash(el); el.focus(); live();
    });
    // 数値：欄を出たら桁をそろえる。桁を超えていれば警告だけ出し、丸めない
    win.addEventListener('focusout', (e) => { if (e.target.matches('[data-num]')) formatNum(e.target); });
    win.addEventListener('change', (e) => {
      const k = e.target.dataset.field;
      if (['categoryId', 'parentId', 'locationId', 'resolution', 'unit', 'modelId', 'calType'].includes(k)) {
        const v = read();
        if (k === 'categoryId' && v.modelId && KK.repo.models.get(v.modelId)?.categoryId !== v.categoryId) v.modelId = '';
        // 親にする分類が決まっている分類に変えたら、その分類でない親は外す
        const pcat = KK.repo.categories.get(v.categoryId)?.parentCategoryId;
        if (k === 'categoryId' && pcat && v.parentId && KK.repo.assets.get(v.parentId)?.categoryId !== pcat) v.parentId = '';
        if (k === 'parentId' && v.parentId) v.locationId = KK.repo.assets.get(v.parentId).locationId;
        // 保管庫に置くなら保管中、保管庫から出すなら使用中（選び直せる）
        if (['locationId', 'parentId'].includes(k)) {
          if (KK.storage.isLoc(v.locationId) && v.state === 'active') v.state = 'stored';
          else if (!KK.storage.isLoc(v.locationId) && v.state === 'stored' && ctx.lastLoc && KK.storage.isLoc(ctx.lastLoc)) v.state = 'active';
          ctx.lastLoc = v.locationId;
        }
        rerender(v);
        // 新しく登録するときは、分類を選んだら見分ける項目へ進む（次にすることを 1 つ指す）
        if (k === 'categoryId' && ctx.mode === 'new' && KK.repo.categories.get(v.categoryId)) win.querySelector(pcat && !v.parentId ? '[data-field="parentId"]' : identSel(specOf(v)))?.focus();
      }
      if (e.target.matches('[data-continue]')) ctx.cont = e.target.checked;
      if (e.target.closest('[data-field="lastCalDate"]')) stdCtl && stdCtl.redraw();
    });
    win.addEventListener('click', (e) => {
      if (e.target.closest('[data-submit]')) submit();
      else if (e.target.closest('[data-close-form]')) win.dismiss();
      else if (e.target.closest('[data-edit-model]')) KK.setupUi.open({ modelId: read().modelId });
      else if (e.target.closest('[data-fix-conform]')) KK.setupUi.open({ categoryId: read().categoryId, goto: 'conform' });
      else if (e.target.closest('[data-goto-res]')) KK.setupUi.open({ categoryId: read().categoryId, goto: 'basic:resolution' });
    });
    win.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); submit(); } });
    win.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); attCtl?.add(files); KK.flash(win.querySelector('[data-att-host]')); }
    });
  }
  /** 打つたびに確かめる欄：見分ける項目と、英数字の項目 */
  function liveFields(v) {
    const cat = KK.repo.categories.get(v.categoryId); if (!cat) return [];
    const sp = specOf(v);
    return KK.kindFields.list(cat.kind).filter((f) => KK.useField(cat, f.id) && (f.id === sp.fid || f.format === 'alnum')).map((f) => f.id);
  }
  function isAlnumEl(el) {
    if (!win || !el?.matches?.('input')) return false;
    if (el.hasAttribute('data-alnum')) return true;
    const key = el.dataset.prop; if (!key) return false;
    const cat = KK.repo.categories.get(read().categoryId);
    return !!cat && KK.kindFields.get(cat.kind, key)?.format === 'alnum';
  }
  /**
   * 次の番号の候補を見分ける項目の下に出す。
   * 前置きは、打った文字 → 親の名前＋「-」 → 同じ分類の機器で多い前置き → 分類名（自由な書式のとき）の順に決める。
   */
  function renderSuggest() {
    const host = win?.querySelector('[data-suggest-host]'); if (!host) return;
    const v = read();
    const cat = KK.repo.categories.get(v.categoryId); if (!cat) { host.innerHTML = ''; return; }
    const sp = specOf(v);
    if (!sp.fid) { host.innerHTML = ''; return; }
    const typed = String(KK.fieldValue(v, sp.fid) || '').trim();
    const input = { ...v, locationId: v.parentId ? KK.repo.assets.get(v.parentId)?.locationId : v.locationId };
    const peers = R.identityPeers(input, ctx.id);
    let base = '';
    const parent = v.parentId && KK.repo.assets.get(v.parentId);
    if (parent && R.category(parent).kind === cat.kind) {
      const pv = String(KK.fieldValue(parent, sp.fid) || '').trim();
      if (pv) base = `${pv}-`;
    }
    if (!base) {
      const counts = new Map();
      KK.repo.assets.list().filter((a) => a.categoryId === cat.id && a.id !== ctx.id && a.state !== 'retired' && peers.includes(String(KK.fieldValue(a, sp.fid) || '')))
        .forEach((a) => { const m = /^(.*?)(\d+|[\u2460-\u2473\u3251-\u325F\u32B1-\u32BF])$/.exec(String(KK.fieldValue(a, sp.fid))); if (m && m[1]) counts.set(m[1], (counts.get(m[1]) || 0) + 1); });
      base = [...counts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    }
    if (!base && KK.kindFields.get(cat.kind, sp.fid)?.format !== 'alnum') base = cat.name;
    const s = KK.nextNumber(peers, typed, base);
    if (!s || (typed && !s.used.length && !KK.util.norm(s.value).startsWith(KK.util.norm(typed)))) { host.innerHTML = ''; return; }
    host.innerHTML = `<button type="button" class="suggest" data-suggest="${esc(s.value)}" title="クリックで欄に入れる"><i class="fa-solid fa-wand-magic-sparkles"></i>次の番号：<b>${esc(s.value)}</b></button>
      <span class="sub">${s.used.length ? `登録済み ${s.used.length === 1 ? esc(s.first) : `${esc(s.first)}〜${esc(s.last)}`}（${s.used.length} 件）` : '同じ名前はまだありません'}</span>`;
  }

  function formatNum(input) {
    const field = input.closest('.field');
    field.querySelector('.field-warn')?.remove();
    const d = input.dataset.digits === '' ? null : Number(input.dataset.digits);
    const r = KK.num.format(input.value, d);
    if (!r.valid) return;
    if (r.text !== input.value) { input.value = r.text; KK.flash(input); }
    if (r.excess) field.insertAdjacentHTML('beforeend', `<span class="field-warn"><i class="fa-solid fa-triangle-exclamation"></i>${esc(KK.num.excessText(d))}</span>`);
  }
  /**
   * 型式の表・会社・単位が変わったら、型式で決まる値の一覧を描き直す（入力中の欄は触らない）。
   * 分類の設定（型式を使う・使わない など）が変わったら、打っている途中でなければ全体を描き直す
   */
  KK.bus.on('data:changed', ({ what }) => {
    if (!win || !win.isConnected) return;
    const v = read(); const cat = KK.repo.categories.get(v.categoryId);
    if (['categories', 'kinds'].includes(what)) {
      const typing = win.contains(document.activeElement) && document.activeElement.matches('input, textarea');
      if (!typing && !KK.combo.unmatched(win)) { rerender(v); return; }
    }
    const host = win.querySelector('[data-model-panel]');
    if (host && cat && ['models', 'companies', 'units', 'categories', 'kinds', 'assets'].includes(what)) host.innerHTML = modelPanelHtml(v, cat);
  });

  // ── 開き方 ──
  KK.assetForm = {
    openNew(preset = {}) {
      const st = KK.state.get();
      const parent = preset.parentId && KK.repo.assets.get(preset.parentId);
      // セットの中身は、セットの窓の「中身」の表で入れる
      if (parent && KK.contentsTable.has(R.category(parent))) { KK.assetForm.openEdit(parent.id, { focusContents: true }); return; }
      const siblings = parent ? KK.repo.assets.children(parent.id) : [];
      const lastCat = KK.repo.settings.get('lastCategoryId', '');
      // 子の分類：前の子と同じ → 前回の分類（セットの中身の分類は除く）
      const fallback = KK.repo.categories.get(lastCat) && !KK.repo.categories.get(lastCat).parentCategoryId ? lastCat : KK.repo.categories.list().find((c) => !c.parentCategoryId)?.id;
      const categoryId = preset.categoryId || siblings[siblings.length - 1]?.categoryId || fallback;
      const locationId = parent ? parent.locationId : (st.locationId !== 'ALL' ? st.locationId : '');
      if (!KK.repo.categories.list().length) { KK.toast('先に「分類と型式」で分類を作ってください', { kind: 'warn' }); KK.setupUi.open(); return; }
      if (!KK.repo.locations.list().length) { KK.toast('先に設置先を作ってください', { kind: 'warn' }); KK.masters.openLocations(); return; }
      open({ categoryId, locationId, parentId: parent?.id || '', state: KK.storage.isLoc(locationId) ? 'stored' : 'active', props: {}, mgmtNo: '', serial: '', model: '', maker: preset.maker || '', note: '', lastCalDate: '' },
        'new', null, parent ? `${R.identity(parent)} の構成に追加` : '個体を登録');
    },
    openEdit(id, opts = {}) {
      const a = KK.repo.assets.get(id); if (!a) return;
      open({ ...a, parentId: a.parentId || '', intervalMonths: a.intervalMonths ?? '' }, 'edit', id, `${R.category(a).name} ${R.identity(a)} を編集`,
        KK.trace.currentCalEvent(a)?.standards || [], opts);
    },
    openCopy(id) {
      const a = KK.repo.assets.get(id); if (!a) return;
      const idf = R.idSpec(a).fid;
      const blank = idf ? KK.withFieldValue(a, idf, '') : a;
      open({ ...blank, mgmtNo: '', serial: '', lastCalDate: a.lastCalDate, parentId: a.parentId || '', intervalMonths: a.intervalMonths ?? '', props: { ...(blank.props || {}) } }, 'new', null, `${R.identity(a)} を複製して登録`,
        KK.trace.currentCalEvent(a)?.standards || []);
    }
  };
})();
