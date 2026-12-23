/* ── 分類の部品：大分類・項目の型・既定の分類 ──
   見分け方（どの項目で個体を見分けるか）は大分類の共通項目で決める（kindfields.js）。
   どれも登録簿なので、仲間を足すときは register() を呼ぶだけでよい。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;

  // ── 大分類 ──
  KK.kinds = KK.createRegistry('kinds');
  KK.kinds.register({ id: 'measure', order: 1, label: '測定機器', icon: 'fa-ruler-combined' });
  KK.kinds.register({ id: 'standard', order: 2, label: '標準器', icon: 'fa-scale-balanced' });
  KK.kinds.register({ id: 'test', order: 3, label: '試験機器', icon: 'fa-gauge-high' });

  // ── 項目の型 ──
  KK.fieldTypes = KK.createRegistry('fieldTypes');
  const attrs = (f) => `data-prop="${esc(f.key)}"${f.required ? ' required' : ''}`;
  KK.fieldTypes.register({
    id: 'text', order: 1, label: '文字',
    input: (f, v) => `<input class="input" ${attrs(f)} value="${esc(v)}" data-next>`,
    read: (el) => el.value.trim(),
    format: (v) => esc(v)
  });
  // 数値：打ったとおりの文字で保存し、表示桁に足りない 0 を補って見せる（ctx は桁の基準になる個体）
  KK.fieldTypes.register({
    id: 'number', order: 2, label: '数値',
    input: (f, v, ctx) => {
      const d = KK.num.fieldDigits(f, ctx);
      return `<div class="unit-input"><input class="input" inputmode="decimal" ${attrs(f)} data-num data-digits="${d ?? ''}" value="${esc(KK.num.format(v, d).text)}" data-next>${f.unit ? `<span class="unit">${esc(f.unit)}</span>` : ''}</div>`;
    },
    read: (el) => { const s = KK.num.clean(el.value); return s === null ? el.value.trim() : s; },
    validate: (v) => (v === '' || v == null || KK.num.clean(v) !== null ? '' : '数値で入力してください'),
    format: (v, f, a) => {
      if (v === '' || v == null) return '';
      const d = KK.num.fieldDigits(f, a);
      const r = KK.num.format(v, d);
      return `${esc(r.text)}${f.unit ? ' ' + esc(f.unit) : ''}${r.excess ? ` <i class="fa-solid fa-triangle-exclamation" style="color:var(--color-warn)" title="${esc(KK.num.excessText(d))}"></i>` : ''}`;
    }
  });
  KK.fieldTypes.register({
    id: 'select', order: 3, label: '選択肢',
    input: (f, v) => `<select class="input" ${attrs(f)} data-next><option value=""></option>${(f.options || []).map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`,
    read: (el) => el.value,
    format: (v) => esc(v)
  });
  // 日付：入れた値は 2026-12-10／2026-12／2026 のどれか。見せ方は項目ごとの表示形式（datefmt.js）。
  // 年・月・日の 3 つの欄を出し、必須なのは表示形式が必要とするところまで（それより細かい分は省略してよい）
  KK.fieldTypes.register({
    id: 'date', order: 4, label: '日付',
    input: (f, v) => KK.dateInputHtml(f.key, v, true, KK.dateFmt.required(f)),
    read: (el) => KK.readDateInput(el),
    validate: (v, f) => {
      if (v === '' || v == null) return '';
      const p = KK.dateFmt.parse(v);
      if (!p) return '日付が正しくありません';
      const need = KK.dateFmt.required(f);
      return KK.dateFmt.RANK[p.precision] >= KK.dateFmt.RANK[need] ? '' : `${KK.dateFmt.LABEL[need]}まで入れてください`;
    },
    format: (v, f) => esc(KK.dateFmt.format(v, f))
  });
  KK.fieldTypes.register({
    id: 'longtext', order: 5, label: '長い文章',
    input: (f, v) => `<textarea class="input input--area" ${attrs(f)} rows="2">${esc(v)}</textarea>`,
    read: (el) => el.value.trim(),
    format: (v) => esc(v).replace(/\n/g, '<br>')
  });

  /**
   * 年4桁・月2桁・日2桁の日付入力。桁がそろうと次の欄へ移る。
   * need：必須の細かさ（'year' | 'month' | 'day'）。それより細かい欄は省略できる（破線で示す）
   */
  KK.dateInputHtml = function (key, value, isProp, need = 'day') {
    const [y = '', m = '', d = ''] = (value || '').split('-');
    const a = isProp ? `data-prop="${esc(key)}"` : `data-field="${esc(key)}"`;
    const opt = (rank) => (KK.dateFmt.RANK[need] < rank ? ' is-optional' : '');
    const lab = (name, rank) => (KK.dateFmt.RANK[need] < rank ? `${name}（省略できます）` : name);
    const why = KK.dateFmt.RANK[need] < 3 ? ` title="${need === 'year' ? '年が必須です。月・日は省略できます（入れれば残ります）' : '年と月が必須です。日は省略できます（入れれば残ります）'}"` : '';
    return `<div class="date-row" ${a} data-date${why}>
      <input class="input" data-dt="y" data-len="4" maxlength="4" inputmode="numeric" value="${esc(y)}" placeholder="年" aria-label="年">
      <span>/</span><input class="input${opt(2)}" data-dt="m" data-len="2" maxlength="2" inputmode="numeric" value="${esc(m)}" placeholder="月" aria-label="${lab('月', 2)}"${opt(2) ? ' title="省略できます"' : ''}>
      <span>/</span><input class="input${opt(3)}" data-dt="d" data-len="2" maxlength="2" inputmode="numeric" value="${esc(d)}" placeholder="日" aria-label="${lab('日', 3)}"${opt(3) ? ' title="省略できます"' : ''}>
      <button type="button" class="btn btn--ghost btn--icon" data-today title="今日"><i class="fa-solid fa-calendar-day"></i></button>
    </div>`;
  };
  /** 入力から値を読む。全部空なら ''。年だけなら 2026、年と月なら 2026-12、そろっていれば 2026-12-10（日だけ入れて月が空などは正しくない値になり、検査で知らせる） */
  KK.readDateInput = function (row) {
    const [y, m, d] = [...row.querySelectorAll('input')].map((i) => i.value.trim().normalize('NFKC'));
    if (!y && !m && !d) return '';
    if (!m && !d) return y.padStart(4, '0');
    if (!d) return `${y.padStart(4, '0')}-${m.padStart(2, '0')}`;
    return `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  };

  // ── 既定の分類（初回起動時に作成。利用者が自由に編集できる） ──
  const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
  KK.defaultCategories = [
    { id: 'cat-micro', name: 'マイクロメータ', kind: 'measure', intervalMonths: 12, storageKey: 'serial', calType: 'internal', unit: 'mm', resolution: '0.001',
      fields: [F('tolerance', '器差許容値（±）', 'number', { unit: 'µm', digits: '1', place: 'model' })] },
    { id: 'cat-caliper', name: 'ノギス', kind: 'measure', intervalMonths: 12, storageKey: 'serial', calType: 'internal', unit: 'mm', resolution: '0.01',
      fields: [F('display', '表示方式', 'select', { options: ['デジタル', 'ダイヤル', 'バーニヤ'], place: 'model' })] },
    { id: 'cat-feeler', name: 'すきまゲージ', kind: 'measure', intervalMonths: 6, calType: 'internal', unit: 'mm', resolution: '0.01',
      fields: [F('leaves', '枚数', 'number', { unit: '', digits: '0', place: 'model' })] },
    { id: 'cat-dial', name: 'ダイヤルゲージ', kind: 'measure', intervalMonths: 12, calType: 'internal', unit: 'mm', resolution: '0.01',
      fields: [] },
    { id: 'cat-gbset', builtins: { range: { use: false } }, name: 'ブロックゲージセット', kind: 'standard', intervalMonths: 24, calType: 'external', unit: 'mm', resolution: '0.0001',
      fields: [F('grade', '等級', 'select', { options: ['K級', '0級', '1級', '2級'], place: 'model' }), F('pieces', '個数', 'number', { unit: '', digits: '0', place: 'model' }), F('certNo', '校正証明書番号', 'text', { place: 'asset' })] },
    { id: 'cat-gb', builtins: { range: { use: false }, model: { use: false } }, parentCategoryId: 'cat-gbset', name: 'ブロックゲージ', kind: 'standard', intervalMonths: 24, calType: 'external', unit: 'mm', resolution: '0.0001',
      fields: [F('nominal', '呼び寸法', 'number', { unit: 'mm', digits: 'asset', place: 'asset' }), F('deviation', '寸法差', 'number', { unit: 'µm', digits: '2', place: 'asset' })] },
    { id: 'cat-calmicro', name: '校正用マイクロメータ', kind: 'standard', intervalMonths: 12, calType: 'external', unit: 'mm', resolution: '0.001',
      fields: [F('certNo', '校正証明書番号', 'text', { place: 'asset' })] },
    { id: 'cat-calfeeler', name: '校正用すきまゲージ', kind: 'standard', intervalMonths: 12, calType: 'external', unit: 'mm', resolution: '0.001',
      fields: [F('certNo', '校正証明書番号', 'text', { place: 'asset' })] },
    { id: 'cat-tensile', name: '引張試験機', kind: 'test', intervalMonths: 12, calType: 'external', unit: 'kN', resolution: '0.01',
      fields: [F('capacity', '容量', 'number', { unit: 'kN', digits: '0', place: 'model' }), F('grade', '等級', 'select', { options: ['0.5級', '1級', '2級'], place: 'model' })] },
    { id: 'cat-force', name: '力計', kind: 'test', intervalMonths: 12, calType: 'external', unit: 'kN', resolution: '0.01',
      fields: [F('capacity', '容量', 'number', { unit: 'kN', digits: '0', place: 'model' })] },
    { id: 'cat-loadcell', builtins: { range: { use: false } }, name: 'ロードセル', kind: 'test', intervalMonths: 12, calType: 'external', unit: 'kN', resolution: '0.01',
      fields: [F('capacity', '定格容量', 'number', { unit: 'kN', digits: '0', place: 'model' })] },
    { id: 'cat-ext', name: '伸び計', kind: 'test', intervalMonths: 12, calType: 'external', unit: 'mm', resolution: '0.001',
      fields: [F('gauge', '標点距離', 'number', { unit: 'mm', digits: '0', place: 'model' }), F('stroke', 'ストローク', 'number', { unit: 'mm', digits: '0', place: 'model' })] }
  ];

  KK.assetStates = {
    active: { label: '使用中' },
    stored: { label: '保管中' },
    out: { label: '外部に出している', viaAction: true }, // 「外部へ出す」「戻ってきた」でだけ変える（登録の窓では選ばない）
    stopped: { label: '使用停止' }, // 故障などで手で止めたもの（校正の不合格による停止は保存せず、記録から決める：KK.nonconform）
    retired: { label: '廃棄' }
  };
})();

/* ── 共通項目（大分類の機器が持つ項目） ──
   項目の一覧は大分類ごとに決める（kindfields.js）。分類ごとに「使う／使わない」を変えられる（表示名は大分類で 1 つ）。
   分類の項目（利用者が足す項目）と同じ表に並べ、何が共通かを覚えなくて済むようにする。 */
(function () {
  'use strict';
  const KK = window.KK;

  /** 値を決める場所：model＝型式で決める（機器で上書き可）／asset＝機器ごと */
  KK.PLACES = {
    model: { label: '型式で決める', hint: '型式の画面で入れ、その型式の機器に引き継ぐ（機器で上書き可）' },
    asset: { label: '機器ごと', hint: '機器ごとに入れる（型式の画面には出ない）' }
  };

  KK.builtinFields = KK.createRegistry('builtinFields');
  [
    { id: 'mgmtNo', label: '管理番号', type: '番号', place: 'asset' },
    { id: 'serial', label: '製造番号', type: '番号', place: 'asset' },
    { id: 'model', label: '型式', type: '型式の台帳から選ぶ', place: 'asset' },
    { id: 'maker', label: 'メーカー', type: '会社の台帳から選ぶ', place: 'model' },
    { id: 'range', label: '測定範囲', type: '下限〜上限', place: 'model' },
    { id: 'unit', label: '測定値の単位', type: '単位', place: 'model' },
    { id: 'resolution', label: '最小表示量', type: '数値（表示桁）', place: 'model' },
    { id: 'calType', label: '校正区分', type: '社内／外部', place: 'asset' },
    { id: 'calibrator', label: '校正会社', type: '会社の台帳から選ぶ', place: 'asset' }
  ].forEach((f, i) => KK.builtinFields.register({ ...f, order: i }));

  /**
   * 分類での共通項目の設定 { use, label, locked, def, kindOff }。id は大分類の共通項目の id（管理番号なら 'mgmtNo'、追加した項目ならその key）。
   * 大分類に無い項目・大分類すべてで使わない項目（kindOff）は使わない（分類では戻せない）。
   * 見分け方・保管庫での見分け方に使う項目は使わないにできない。表示名は大分類で 1 つ（分類ごとには変えない）。
   */
  KK.builtin = function (cat, id) {
    const kind = cat?.kind || 'measure';
    const def = KK.kindFields.get(kind, id);
    const own = cat?.builtins?.[id] || {};
    if (!def) return { use: false, label: KK.builtinFields.get(id)?.label || id, locked: '', def: null, kindOff: false };
    if (def.off) return { use: false, label: def.label, locked: '', def, kindOff: true };
    const idn = KK.kindFields.identity(kind);
    const locked = idn.id === id ? `見分け方（${def.label}）に使うため「使わない」にはできません`
      : (KK.storageKeyOf(cat) === id ? `保管庫での見分け方（${def.label}）に使うため「使わない」にはできません` : '');
    return { use: locked ? true : own.use !== false, label: def.label, locked, def, kindOff: false };
  };
  KK.useField = (cat, id) => KK.builtin(cat, id).use;
  /**
   * 保管庫での見分け方「番号なし」：保管庫では番号で見分けず、台数で数える（コンベックスルールなど、製造番号の無い物）。
   * ラインに割り当てるときに、ラインで見分ける項目（管理番号など）を付ける。分類の storageKey にこの値を入れる。
   */
  KK.STORE_NONE = '__none';
  /** 保管庫（ラインに割り当てる前）で見分ける項目の id（番号なしなら KK.STORE_NONE）。重複を全社で調べる大分類は見分け方と同じ */
  KK.storageKeyOf = (cat) => {
    const kind = cat?.kind || 'measure';
    const idn = KK.kindFields.identity(kind);
    if (idn.scope !== 'location') return idn.id;
    const want = cat?.storageKey;
    if (want === KK.STORE_NONE) return KK.STORE_NONE;
    return want && KK.kindFields.candidates(kind).some((f) => f.id === want) ? want : idn.id;
  };
  /** 保管庫では番号なしで置く分類か */
  KK.storeNone = (cat) => KK.storageKeyOf(cat) === KK.STORE_NONE;
  KK.fieldLabel = (cat, id) => KK.builtin(cat, id).label;
  /** 分類の機器が持つ「値を props に入れる項目」：大分類で足した共通項目（使うもの）＋分類の項目 */
  KK.catFields = (cat) => {
    if (!cat) return [];
    const common = KK.kindFields.custom(cat.kind).filter((f) => KK.useField(cat, f.key))
      .map((f) => ({ ...f, label: KK.fieldLabel(cat, f.key), common: true }));
    return [...common, ...(cat.fields || [])];
  };

  /**
   * 前回校正日と同じ意味の追加項目（日付の「校正日」「校正年月日」など）。
   * 前回校正日の欄とは別に入れさせない：登録・編集の窓には出さず、保存のときに前回校正日の値を持たせる。
   * 前回校正日が空で、この項目にだけ日付が入っている古い機器は、窓を開くと前回校正日の欄にその日付を入れる。
   */
  const CAL_NAMES = ['校正日', '校正年月日', '校正実施日', '前回校正日', '前回校正年月日', '最終校正日'];
  KK.calAlias = {
    NAMES: CAL_NAMES,
    is: (f) => !!f && (f.type || 'text') === 'date' && !f.builtin
      && CAL_NAMES.includes(String(f.label || '').normalize('NFKC').replace(/\s/g, '')),
    /** 分類の項目のうち該当するもの（共通項目・分類の項目の両方） */
    fields(cat) { return KK.catFields(cat).filter((f) => KK.calAlias.is(f)); },
    /** 古い機器：この項目にだけ入っている日付（前回校正日が空のとき、窓の前回校正日に入れる） */
    legacyValue(v, cat) {
      for (const f of KK.calAlias.fields(cat)) { const x = v?.props?.[f.key]; if (x) return String(x); }
      return '';
    },
    /** 詳細で同じ日付を 2 回出さない：値が空、または前回校正日と同じ項目 */
    redundant(a, f) { return KK.calAlias.is(f) && (!a?.props?.[f.key] || a.props[f.key] === a.lastCalDate); }
  };

  /** 項目名の重なり：共通項目（元の名前・付け替えた名前）と、ほかの分類の項目 */
  KK.fieldNameConflict = function (cat, label, selfIndex) {
    const n = KK.util.norm(String(label || '').trim());
    if (!n) return '';
    const hit = KK.kindFields.list(cat.kind || 'measure').find((b) => KK.util.norm(b.label) === n || KK.util.norm(KK.fieldLabel(cat, b.id)) === n)
      || KK.builtinFields.list().find((b) => KK.util.norm(b.label) === n);
    if (hit) return `「${label}」は共通項目（${KK.fieldLabel(cat, hit.id)}）にあります。共通項目の行を使ってください`;
    const dup = (cat.fields || []).findIndex((f, i) => i !== selfIndex && KK.util.norm(f.label) === n);
    return dup >= 0 ? `「${label}」は既にこの分類の項目にあります` : '';
  };
})();
