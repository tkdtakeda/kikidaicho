/* ── 大分類の共通項目と見分け方 ──
   測定機器・標準器・試験機器ごとに、機器が持つ共通の項目と「どの項目で見分けるか」を決める。
   例：測定機器は「管理番号」（英数字・設置先ごとに重複不可）、標準器は「標準器名」（自由な文字・全社で重複不可）。
   保存場所：設定 'kindDefs' = { [大分類]: { fields: [項目], identity: 項目id, scope: 'location'|'global' } }
   項目：組み込み（型が決まっている）は { id, builtin: true, label?, format?, off? }、
        追加した項目は { id(=key), key, label, type, place, format, unit, digits, options, dateFmt, fyStart, off? }（値は機器・型式の props[key]。dateFmt・fyStart は日付だけ：datefmt.js）
   off: true は「大分類すべてで使わない」。分類ごとの「使わない」より強く、分類では戻せない（切り替えは大分類の 1 か所）。
   組み込み項目は消さず、使わないものは off で持つ（入れた値は残る）。 */
(function () {
  'use strict';
  const KK = window.KK;

  const SETTING = 'kindDefs';
  /** 期限・引き継ぎ・トレーサビリティに使う組み込み項目（古い定義に無ければ「使う」で足す） */
  const LOCKED = ['model', 'range', 'unit', 'resolution', 'calType', 'calibrator'];
  /** 書式を選べる組み込み項目（文字で入れる番号） */
  const TEXTUAL = ['mgmtNo', 'serial'];

  const FORMATS = {
    alnum: { label: '英数字', hint: '半角の英数字と記号。全角で打っても半角に直します（かな・漢字は使えません）' },
    free: { label: '自由', hint: 'かな・漢字・丸数字も使えます（例：ブロックゲージ①）' }
  };
  const SCOPES = {
    location: { label: '設置先ごと', hint: '同じ設置先の中で重ならないようにする（廃棄した機器の番号は再利用できる）' },
    global: { label: '全社', hint: '大分類の中で、どこに置いても重ならないようにする' }
  };

  const B = (id, extra = {}) => ({ id, builtin: true, ...extra });
  const rest = () => [B('model'), B('maker'), B('range'), B('unit'), B('resolution'), B('calType'), B('calibrator')];
  const STD_NAME = { id: 'stdName', key: 'stdName', label: '標準器名', type: 'text', place: 'asset', format: 'free' };
  const DEFAULTS = {
    measure: { identity: 'mgmtNo', scope: 'location', fields: [B('mgmtNo', { format: 'alnum' }), B('serial', { format: 'alnum' }), ...rest()] },
    standard: { identity: 'stdName', scope: 'global', fields: [STD_NAME, B('serial', { format: 'alnum' }), ...rest()] },
    test: { identity: 'serial', scope: 'global', fields: [B('serial', { format: 'alnum' }), ...rest()] }
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  /** 項目の定義をそろえる（足りない組み込み項目は本来の並びの位置に足し、見分け方は使える項目に直す） */
  function normalize(kind, d) {
    const base = DEFAULTS[kind] || DEFAULTS.measure;
    const src = d && Array.isArray(d.fields) ? d : base;
    const seen = new Set();
    const fields = [];
    src.fields.forEach((f) => {
      if (!f || !f.id || seen.has(f.id)) return;
      if (f.builtin && !KK.builtinFields.get(f.id)) return;
      seen.add(f.id);
      const g = f.builtin ? { ...f } : { type: 'text', place: 'asset', format: 'free', ...f, key: f.id };
      if (g.off) g.off = true; else delete g.off;
      fields.push(g);
    });
    // 定義に無い組み込み項目：古い定義の「外した」項目は「使わない」、期限などに使う項目は「使う」で足す
    const order = (id) => KK.builtinFields.get(id)?.order ?? 99;
    KK.builtinFields.list().forEach((b) => {
      if (seen.has(b.id)) return;
      seen.add(b.id);
      const g = LOCKED.includes(b.id) ? B(b.id) : B(b.id, { off: true });
      if (TEXTUAL.includes(b.id)) g.format = 'alnum';
      let at = -1;
      fields.forEach((x, i) => { if (x.builtin && order(x.id) < order(b.id)) at = i; });
      fields.splice(at + 1, 0, g);
    });
    const out = { fields, identity: src.identity, scope: SCOPES[src.scope] ? src.scope : 'location' };
    const cands = fields.filter(isCandidate);
    if (!cands.some((f) => f.id === out.identity)) out.identity = cands[0]?.id || '';
    return out;
  }
  /** 見分け方に使える項目：機器ごとに入れる文字の項目（使わない項目は除く） */
  function isCandidate(f) {
    if (f.off) return false;
    if (f.builtin) return TEXTUAL.includes(f.id);
    return (f.type || 'text') === 'text' && (f.place || 'asset') === 'asset';
  }

  let cache = null; // 大分類 → 正規化済みの定義
  let resolved = {}; // 大分類 → { list, byId, identity }（表の描画で何度も呼ぶため）
  const all = () => {
    if (!cache) {
      const saved = KK.repo.settings.get(SETTING, null) || {};
      cache = {};
      KK.kinds.list().forEach((k) => { cache[k.id] = normalize(k.id, saved[k.id]); });
    }
    return cache;
  };
  const reset = () => { cache = null; resolved = {}; };
  KK.bus.on('data:changed', ({ what }) => { if (what === 'kinds' || what === 'replace') reset(); });
  function memo(kind) {
    if (!cache) resolved = {};
    if (resolved[kind]) return resolved[kind];
    const d = all()[kind] || normalize(kind, null);
    const list = d.fields.map((f) => Object.freeze(resolve(kind, f, d.identity)));
    const byId = new Map(list.map((f) => [f.id, f]));
    const field = byId.get(d.identity) || null;
    resolved[kind] = { list, byId, identity: Object.freeze({ id: d.identity, label: field?.label || '', scope: d.scope, field }) };
    return resolved[kind];
  }

  /**
   * 項目を画面用にまとめる：label・type 表示・place・書式・使うか（off）・削除できるか。
   * 削除できるのは追加した項目だけ（組み込み項目は「使わない」にする）。見分け方に使う項目は使わない・削除にできない。
   */
  function resolve(kind, f, idn) {
    const identityWhy = idn === f.id ? '見分け方に使っているため、使わない・削除にはできません' : '';
    if (f.builtin) {
      const d = KK.builtinFields.get(f.id);
      return { id: f.id, builtin: true, key: f.id, label: f.label || d.label, defaultLabel: d.label, typeLabel: d.type, place: d.place,
        format: TEXTUAL.includes(f.id) ? (f.format || 'alnum') : null, textual: TEXTUAL.includes(f.id), off: !!f.off,
        removable: false, lockReason: identityWhy };
    }
    const t = KK.fieldTypes.get(f.type) || KK.fieldTypes.get('text');
    return { ...f, id: f.id, key: f.id, builtin: false, typeLabel: t.label, place: f.place || 'asset',
      format: (f.type || 'text') === 'text' ? (f.format || 'free') : null, textual: (f.type || 'text') === 'text', off: !!f.off,
      removable: !identityWhy, lockReason: identityWhy };
  }

  const kf = {
    LOCKED, TEXTUAL, FORMATS, SCOPES, DEFAULTS,
    isCandidate,
    /** 正規化済みの定義（写し） */
    def: (kind) => clone(all()[kind] || normalize(kind, null)),
    /** 大分類の共通項目（並び順どおり・使わない項目も含む） */
    list: (kind) => memo(kind).list.slice(),
    /** 大分類すべてで使わない項目 */
    offList: (kind) => memo(kind).list.filter((f) => f.off),
    get: (kind, id) => memo(kind).byId.get(id) || null,
    /** 追加した項目（値を props に入れる）。分類の項目と同じ形。使うかは KK.useField で分類ごとに見る */
    custom: (kind) => kf.list(kind).filter((f) => !f.builtin)
      .map((f) => ({ key: f.key, label: f.label, type: f.type || 'text', place: f.place, format: f.format, unit: f.unit, digits: f.digits, options: f.options, dateFmt: f.dateFmt, fyStart: f.fyStart })),
    candidates: (kind) => kf.list(kind).filter(isCandidate),
    /** 見分け方：{ id, label, scope, field } */
    identity: (kind) => memo(kind).identity,

    /** 定義の検査。{ ok, msg } */
    check(kind, d) {
      const labels = new Set();
      const defaults = new Map(d.fields.filter((f) => f.builtin).map((f) => [KK.util.norm(KK.builtinFields.get(f.id)?.label || ''), f.id]));
      for (const f of d.fields) {
        const label = String(f.builtin ? (f.label || KK.builtinFields.get(f.id)?.label || '') : (f.label || '')).trim();
        if (!label) return { ok: false, msg: '項目名が空の行があります' };
        const n = KK.util.norm(label);
        if (labels.has(n)) return { ok: false, msg: `項目名「${label}」が重なっています` };
        if (defaults.has(n) && defaults.get(n) !== f.id) return { ok: false, msg: `「${label}」は組み込みの項目と同じ名前です` };
        labels.add(n);
      }
      const idf = d.fields.find((f) => f.id === d.identity);
      if (!idf || !isCandidate(idf)) return { ok: false, msg: '見分け方に使う項目を選んでください（機器ごとに入れる「文字」の項目）' };
      return { ok: true };
    },
    /** 保存。取り消し用に前の定義を返す */
    async save(kind, d) {
      const r = kf.check(kind, d);
      if (!r.ok) throw new Error(r.msg);
      const saved = { ...(KK.repo.settings.get(SETTING, null) || {}) };
      const before = saved[kind] ? clone(saved[kind]) : null;
      saved[kind] = normalize(kind, d);
      await KK.repo.settings.set(SETTING, saved);
      reset();
      KK.bus.emit('data:changed', { what: 'kinds' });
      return before;
    },
    /** 取り消し：前の定義に戻す（前が無ければ既定に戻す） */
    async restore(kind, before) {
      const saved = { ...(KK.repo.settings.get(SETTING, null) || {}) };
      if (before) saved[kind] = before; else delete saved[kind];
      await KK.repo.settings.set(SETTING, saved);
      reset();
      KK.bus.emit('data:changed', { what: 'kinds' });
    },
    /** バックアップ用：全大分類の定義 */
    dump: () => clone(all()),
    async load(defs) {
      await KK.repo.settings.set(SETTING, defs ? clone(defs) : {});
      reset();
      KK.bus.emit('data:changed', { what: 'kinds' });
    },
    /** 設定を読み直す（起動・読み込みのあと） */
    reset,
    /** 新しい項目の key（ほかの項目・分類の項目と重ならない） */
    newKey: () => KK.util.uid('k')
  };
  KK.kindFields = kf;

  // ── 値の読み書き：組み込みは機器の同名の欄、追加した項目は props ──
  const isBuiltin = (id) => TEXTUAL.includes(id) || !!KK.builtinFields.get(id);
  KK.fieldValue = (a, id) => (isBuiltin(id) ? (a?.[id] ?? '') : (a?.props?.[id] ?? ''));
  KK.withFieldValue = (a, id, v) => (isBuiltin(id) ? { ...a, [id]: v } : { ...a, props: { ...(a.props || {}), [id]: v } });
  /** 入力の誤りを置く欄の名前（フォームの data-field / data-prop） */
  KK.fieldErrKey = (id) => (isBuiltin(id) ? id : 'prop:' + id);
  KK.fieldSelector = (id) => (isBuiltin(id) ? `[data-field="${id}"]` : `[data-prop="${CSS.escape(id)}"]`);

  // ── 書式 ──
  /** 英数字の欄：全角を半角にそろえる */
  KK.toAlnum = (s) => String(s ?? '').normalize('NFKC').replace(/[\u2010-\u2015\u2212\u30FC\uFF70]/g, '-').trim();
  /** 英数字の欄に入らない文字があればメッセージ */
  KK.alnumError = (s) => (/^[\x20-\x7E]*$/.test(KK.toAlnum(s)) ? '' : '半角の英数字と記号で入力してください（かな・漢字は使えません）');

  // ── 次の番号の候補 ──
  // 末尾の番号を「数字」または「丸数字」として読み、同じ前置きの最大＋1 を候補にする
  const CIRCLED = [];
  for (let i = 0x2460; i <= 0x2473; i++) CIRCLED.push(String.fromCharCode(i)); // ①〜⑳
  for (let i = 0x3251; i <= 0x325F; i++) CIRCLED.push(String.fromCharCode(i)); // ㉑〜㉟
  for (let i = 0x32B1; i <= 0x32BF; i++) CIRCLED.push(String.fromCharCode(i)); // ㊱〜㊿
  /** 末尾の番号を分ける：{ base, n, style: 'circled'|'digits', width } または null */
  function splitTail(s) {
    const str = String(s ?? '');
    const last = str.slice(-1);
    const ci = CIRCLED.indexOf(last);
    if (ci >= 0) return { base: str.slice(0, -1), n: ci + 1, style: 'circled', width: 1 };
    const m = /^(.*?)(\d+)$/.exec(str);
    if (m) return { base: m[1], n: Number(m[2]), style: 'digits', width: m[2].length };
    return null;
  }
  function makeTail(n, style, width) {
    if (style === 'circled' && n <= CIRCLED.length) return CIRCLED[n - 1];
    return String(n).padStart(width || 1, '0');
  }
  /**
   * 次の番号の候補。values は同じ範囲（大分類・設置先）の既存の値、typed は入力中の文字、fallbackBase は前置きの既定。
   * { value, base, used: [番号…], first, last } または null
   */
  KK.nextNumber = function (values, typed, fallbackBase, preferStyle = 'circled') {
    const t = String(typed ?? '');
    const tail = splitTail(t);
    const base = t ? (tail ? tail.base : t) : (fallbackBase || '');
    if (!base) return null;
    const nb = KK.util.norm(base);
    const used = [];
    let style = null; let width = 1;
    values.forEach((v) => {
      const x = splitTail(v);
      if (!x || KK.util.norm(x.base) !== nb) return;
      used.push(x.n);
      if (!style || x.style === 'digits') { style = x.style; width = Math.max(width, x.width); }
    });
    if (!style) { style = tail ? tail.style : preferStyle; width = tail ? tail.width : 1; }
    const n = (used.length ? Math.max(...used) : 0) + 1;
    const value = base + makeTail(n, style, width);
    if (KK.util.norm(value) === KK.util.norm(t)) return null; // 打った値がそのまま候補
    used.sort((a, b) => a - b);
    return { value, base, used, first: used.length ? base + makeTail(used[0], style, width) : '', last: used.length ? base + makeTail(used[used.length - 1], style, width) : '' };
  };
})();
