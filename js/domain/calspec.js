/* ── 校正内容（型式ごとの項目・合格基準・判定） ──
   校正内容は型式に持たせる（model.calSpec.items）。型式を使わない分類だけ、分類に持たせる（category.calSpec.items）。
   項目の種類：
     measure 数値を測る：基準値・合格基準（±0.002 など）・判定する値（測定値／器差）・桁・初期の回数・判定に使う値（すべて／平均）
     judge   作業者が判定する（外観・摺動など）：使える印（〇・×・該当なし）を前もって選ぶ
   どちらも基準の文（criteria。「スムーズに開閉できること」など）を持てる。〇×では合格基準そのもの、数値では補足（自動判定には使わない）。
   1 台だけ違うところは機器の例外（asset.calOverrides）に持つ：{ [項目id]: { off: true } | { spec: '±0.003' } }。書いていない項目は型式のまま。
   どちらも「使う標準器」の手がかり（標準器か測定機器か・分類）を持てる。記録するときに台帳の個体を選ぶ。
   画面に依存しない。判定はここだけで行い、入力の窓・帳票が同じ結果を使う。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;

  const KINDS = {
    measure: { label: '数値', icon: 'fa-ruler', hint: '測った値を入れ、合格基準で自動に判定' },
    judge: { label: '〇×', icon: 'fa-list-check', hint: '外観・摺動など、作業者が判定' }
  };
  const MARKS = {
    ok: { label: '〇', text: '良', icon: 'fa-circle', cls: 'ok' },
    ng: { label: '×', text: '否', icon: 'fa-xmark', cls: 'danger' },
    na: { label: '－', text: '該当なし', icon: 'fa-minus', cls: 'muted' }
  };
  const TARGETS = {
    value: { label: '測定値', hint: '測った値そのものを合格基準と比べる' },
    error: { label: '器差', hint: '測定値 − 基準値 を合格基準と比べる' }
  };
  const BY = {
    each: { label: 'すべての値', hint: '1 回でも外れたら ×' },
    mean: { label: '平均', hint: '平均を合格基準と比べる' }
  };
  const SOURCES = {
    standard: { label: '標準器', icon: 'fa-scale-balanced' },
    measure: { label: '測定機器', icon: 'fa-ruler-combined' }
  };
  const MAX_REPS = 10;

  // ── 小数の計算（浮動小数の誤差を出さない）──
  const C = (s) => KK.num.clean(s);
  const dec = (s) => KK.num.decimals(s);
  /** 文字の小数を、桁をそろえた整数（BigInt ではなく Number で足りる範囲）にする */
  const scaled = (s, d) => Math.round(Number(s) * 10 ** d);
  const unscale = (n, d) => {
    const neg = n < 0; const a = String(Math.abs(n)).padStart(d + 1, '0');
    const t = d ? `${a.slice(0, -d)}.${a.slice(-d)}` : a;
    return (neg && n !== 0 ? '-' : '') + t;
  };
  const sub = (a, b) => { const d = Math.max(dec(a), dec(b)); return unscale(scaled(a, d) - scaled(b, d), d); };
  const add = (a, b) => { const d = Math.max(dec(a), dec(b)); return unscale(scaled(a, d) + scaled(b, d), d); };
  /** 平均：入力の桁より 1 桁多く出す */
  const mean = (list) => {
    const d = Math.max(...list.map(dec)); const sum = list.reduce((s, x) => s + scaled(x, d), 0);
    const out = d + 1; return unscale(Math.round((sum * 10) / list.length), out);
  };
  const cmp = (a, b) => { const d = Math.max(dec(a), dec(b)); return Math.sign(scaled(a, d) - scaled(b, d)); };

  const spec = {
    KINDS, MARKS, TARGETS, BY, SOURCES, MAX_REPS,
    dec: { sub, add, mean, cmp },

    /** 新しい項目の既定 */
    newItem(kind = 'measure', base = {}) {
      return kind === 'judge'
        ? { id: U.uid('ci'), kind, name: '', criteria: '', marks: ['ok', 'ng', 'na'], std: { source: '', categoryId: '' }, note: '', ...base }
        : { id: U.uid('ci'), kind: 'measure', name: '', nominal: '', spec: '', criteria: '', target: 'error', digits: '', reps: 1, by: 'each', std: { source: 'standard', categoryId: '' }, note: '', ...base };
    },

    /**
     * 機器の校正内容。{ items（機器の例外を重ねたもの）, base（例外を重ねる前）, own（例外の数）, owner: 'model'|'category'|null, ownerId, label }
     * 型式があれば型式の内容。型式に無く、分類に持たせていれば分類の内容（型式を使わない分類）。
     */
    of(a) {
      const o = spec.baseOf(a); const ov = a?.calOverrides || {};
      const items = o.items.filter((it) => !ov[it.id]?.off).map((it) => (it.kind !== 'judge' && ov[it.id]?.spec ? { ...it, spec: ov[it.id].spec, own: true } : it));
      return { ...o, base: o.items, items, own: o.items.filter((it) => ov[it.id]).length };
    },
    baseOf(a) {
      const m = a && KK.inherit.model(a);
      if (m && m.calSpec?.items?.length) return { items: m.calSpec.items, owner: 'model', ownerId: m.id, label: `型式 ${KK.inherit.modelLabel(m)}` };
      const cat = a && KK.rules.category(a);
      if (cat?.calSpec?.items?.length && !(m && KK.conform?.usesModel?.(cat))) return { items: cat.calSpec.items, owner: 'category', ownerId: cat.id, label: `分類 ${cat.name}` };
      return { items: [], owner: m ? 'model' : (cat?.id ? 'category' : null), ownerId: m ? m.id : cat?.id || null, label: m ? `型式 ${KK.inherit.modelLabel(m)}` : `分類 ${cat?.name || ''}` };
    },
    /** 校正内容を持たせる先（型式を使う分類は型式、使わない分類は分類） */
    ownerFor(a) {
      const m = KK.inherit.model(a);
      if (m) return { store: 'models', id: m.id, label: `型式 ${KK.inherit.modelLabel(m)}` };
      const cat = KK.rules.category(a);
      return { store: 'categories', id: cat.id, label: `分類 ${cat.name}` };
    },

    /** 桁：項目で決めていなければ機器の表示桁（最小表示量）。null は入力どおり */
    digitsFor(item, a) {
      if (item.digits !== '' && item.digits != null) { const n = Number(item.digits); return Number.isInteger(n) ? n : null; }
      return a ? KK.rules.digits(a) : null;
    },
    unitFor(item, a) { return item.unit != null && item.unit !== '' ? item.unit : (a ? KK.rules.resolution(a).unit || '' : ''); },

    /**
     * 合格基準の文字を読む。
     * 書ける形：±0.002／+0.003/-0.001／25±0.002／24.998～25.002／>=0.5／<=0.003（≧ ≦ も可）
     * ± や +/- の相対の書き方は、測定値なら基準値から、器差なら 0 から数える。
     * 返す値：{ min, max, minInc, maxInc }（片側は null）／{ error }／空なら { none: true }
     */
    parse(text, nominal, target = 'value') {
      let s = String(text ?? '').normalize('NFKC').replace(/\s+/g, '').replace(/[〜～~]/g, '~').replace(/≦/g, '<=').replace(/≧/g, '>=').replace(/[−ー‐]/g, '-').replace(/±/g, '±');
      if (!s) return { none: true };
      const N = '([+-]?\\d+(?:\\.\\d+)?)';
      const base = target === 'error' ? '0' : C(nominal);
      const needBase = () => (base === '' || base == null ? { error: '±・+/- の書き方には基準値が要ります' } : null);
      let m;
      if ((m = s.match(new RegExp(`^(>=|<=|>|<)${N}$`)))) {
        const v = C(m[2]);
        return m[1][0] === '>' ? { min: v, max: null, minInc: m[1] === '>=', maxInc: false } : { min: null, max: v, minInc: false, maxInc: m[1] === '<=' };
      }
      if ((m = s.match(new RegExp(`^${N}~${N}$`)))) {
        const a = C(m[1]); const b = C(m[2]);
        return cmp(a, b) <= 0 ? { min: a, max: b, minInc: true, maxInc: true } : { min: b, max: a, minInc: true, maxInc: true };
      }
      if ((m = s.match(new RegExp(`^${N}±(\\d+(?:\\.\\d+)?)$`)))) {
        const c = C(m[1]); const t = C(m[2]);
        return { min: sub(c, t), max: add(c, t), minInc: true, maxInc: true };
      }
      if ((m = s.match(/^±(\d+(?:\.\d+)?)$/))) {
        const e = needBase(); if (e) return e;
        const t = C(m[1]);
        return { min: sub(base, t), max: add(base, t), minInc: true, maxInc: true };
      }
      // +0.003/-0.001・+0.003-0.001・-0.001/+0.003
      if ((m = s.match(/^\+(\d+(?:\.\d+)?)\/?-(\d+(?:\.\d+)?)$/)) || (m = s.match(/^-(\d+(?:\.\d+)?)\/?\+(\d+(?:\.\d+)?)$/))) {
        const e = needBase(); if (e) return e;
        const plus = s[0] === '+' ? m[1] : m[2]; const minus = s[0] === '+' ? m[2] : m[1];
        return { min: sub(base, minus), max: add(base, plus), minInc: true, maxInc: true };
      }
      return { error: '±0.002・24.998～25.002・<=0.003 のように書いてください' };
    },
    /** 範囲を言葉にする（判定の根拠として見せる） */
    rangeText(r, unit = '') {
      if (!r || r.none) return '合格基準なし';
      if (r.error) return r.error;
      const u = unit ? ` ${unit}` : '';
      if (r.min != null && r.max != null) return `${r.min} ～ ${r.max}${u}`;
      if (r.min != null) return `${r.min}${u} ${r.minInc ? '以上' : 'より大きい'}`;
      return `${r.max}${u} ${r.maxInc ? '以下' : '未満'}`;
    },
    inRange(v, r) {
      if (r.min != null) { const c = cmp(v, r.min); if (c < 0 || (c === 0 && !r.minInc)) return false; }
      if (r.max != null) { const c = cmp(v, r.max); if (c > 0 || (c === 0 && !r.maxInc)) return false; }
      return true;
    },

    /**
     * 1 項目の判定。entry = { values: [文字], mark: 'ok'|'ng'|'na' }（回数は values の長さ）
     * 返す値：{ result: 'ok'|'ng'|'na'|'', reason, judged: [判定に使った値], stats: { mean, max, min }, errors: [器差] }
     */
    judgeItem(item, entry = {}, a = null) {
      if (item.kind === 'judge') {
        const mk = entry.mark || '';
        if (!mk) return { result: '', reason: '未入力' };
        if (!(item.marks || []).includes(mk)) return { result: '', reason: `${MARKS[mk]?.label || mk} はこの項目で使えません` };
        return { result: mk, reason: MARKS[mk].text };
      }
      const values = (entry.values || []).map((x) => String(x ?? '').trim());
      const n = Math.max(1, values.length);
      const cleaned = values.map(C);
      if (cleaned.some((x) => x === null)) return { result: '', reason: '数値でない値があります' };
      const filled = cleaned.filter((x) => x !== '');
      if (!filled.length) return { result: '', reason: '未入力' };
      const stats = { max: filled.reduce((x, y) => (cmp(x, y) >= 0 ? x : y)), min: filled.reduce((x, y) => (cmp(x, y) <= 0 ? x : y)), mean: mean(filled) };
      const nom = C(item.nominal);
      const errors = item.target === 'error' && nom ? filled.map((v) => sub(v, nom)) : [];
      if (filled.length < n) return { result: '', reason: `${n - filled.length} 回分が未入力`, stats, errors };
      const r = spec.parse(item.spec, item.nominal, item.target);
      if (r.error) return { result: '', reason: r.error, stats, errors };
      if (item.target === 'error' && !nom) return { result: '', reason: '器差には基準値が要ります', stats, errors };
      const toJudge = (v) => (item.target === 'error' ? sub(v, nom) : v);
      const judged = item.by === 'mean' ? [toJudge(stats.mean)] : filled.map(toJudge);
      if (r.none) return { result: '', reason: '合格基準がありません', stats, errors, judged };
      const ok = judged.every((v) => spec.inRange(v, r));
      return { result: ok ? 'ok' : 'ng', reason: `${item.by === 'mean' ? '平均の' : ''}${TARGETS[item.target]?.label || '測定値'}が ${spec.rangeText(r, '')} ${ok ? 'の中' : 'の外'}`, stats, errors, judged, range: r };
    },

    /** 全項目の判定 → 総合判定 'pass'|'fail'|''（未完）。na は数えない。項目がなければ '' */
    judgeAll(items, entries = {}, a = null) {
      if (!items.length) return { result: '', per: {}, pending: 0, ng: 0 };
      const per = {}; let pending = 0; let ng = 0;
      items.forEach((it) => { const j = spec.judgeItem(it, entries[it.id], a); per[it.id] = j; if (!j.result) pending++; if (j.result === 'ng') ng++; });
      return { result: pending ? '' : (ng ? 'fail' : 'pass'), per, pending, ng };
    },

    /** 項目の検査。{ 欄: 文 } */
    validateItem(item) {
      const err = {};
      if (!String(item.name || '').trim()) err.name = '項目名を入れてください';
      if (item.kind === 'judge') {
        if (!(item.marks || []).length) err.marks = '使う印を 1 つ以上選んでください';
        return err;
      }
      if (item.nominal !== '' && item.nominal != null && C(item.nominal) === null) err.nominal = '数値で入れてください';
      const r = spec.parse(item.spec, item.nominal, item.target);
      if (r.error) err.spec = r.error;
      if (item.target === 'error' && !C(item.nominal)) err.nominal = '器差で判定するには基準値が要ります';
      const reps = Number(item.reps);
      if (!(Number.isInteger(reps) && reps >= 1 && reps <= MAX_REPS)) err.reps = `1～${MAX_REPS} 回で入れてください`;
      return err;
    },

    /** 保存：持ち主（型式・分類）の calSpec を置き換える。取り消し用の関数を返す */
    async save(owner, items) {
      const store = owner.store; const cur = store === 'models' ? repo().models.get(owner.id) : repo().categories.get(owner.id);
      if (!cur) throw new Error('型式・分類が見つかりません');
      const next = { ...cur, calSpec: { items: items.map((x) => ({ ...x })), updatedAt: U.nowIso() } };
      await repo().commit([repo().put(store, next)], store);
      return () => repo().commit([repo().put(store, cur)], store);
    },
    /** 1 項目の例外を決める（value：{ off: true } | { spec } | null＝型式どおり）。取り消し用の関数を返す */
    async setOverride(assetId, itemId, value) {
      const cur = repo().assets.get(assetId); if (!cur) throw new Error('機器が見つかりません');
      const before = cur.calOverrides?.[itemId] || null;
      const put = (v) => {
        const a = repo().assets.get(assetId); const ov = { ...(a.calOverrides || {}) };
        if (v) ov[itemId] = v; else delete ov[itemId];
        const { calOverrides, ...rest } = a;
        return repo().commit([repo().put('assets', { ...rest, ...(Object.keys(ov).length ? { calOverrides: ov } : {}), updatedAt: U.nowIso() })], 'assets');
      };
      await put(value);
      return () => put(before);
    },
    /** 持ち主の現在の項目 */
    itemsOf(owner) {
      const cur = owner.store === 'models' ? repo().models.get(owner.id) : repo().categories.get(owner.id);
      return (cur?.calSpec?.items || []).map((x) => ({ ...x }));
    },
    /** 一覧に出す短い説明：「数値 3・〇× 2」 */
    summary(items) {
      if (!items?.length) return '';
      const m = items.filter((x) => x.kind !== 'judge').length; const j = items.length - m;
      return [m ? `数値 ${m}` : '', j ? `〇× ${j}` : ''].filter(Boolean).join('・');
    },
    /** ほかの型式・分類で使っている基準の文（多く使う順）。入力の候補に出し、書き方のばらつきを防ぐ */
    criteriaUsed() {
      const n = new Map();
      [...repo().models.list(), ...repo().categories.list()].forEach((o) => (o.calSpec?.items || []).forEach((it) => { const c = String(it.criteria || '').trim(); if (c) n.set(c, (n.get(c) || 0) + 1); }));
      return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
    },
    /** 帳票・記録に出す合格基準：数値は「±0.002」に基準の文を添える。〇×は基準の文（無ければ「〇×で判定」）。項目にも記録の測定点にも使える */
    criteriaText(x) {
      const c = String(x.criteria || '').trim();
      return x.kind === 'judge' ? (c || '〇×で判定') : [x.spec, c].filter(Boolean).join('\n');
    },
    /** 合格基準の見せ方：「25.000 ±0.002（器差）」 */
    specText(item) {
      if (item.kind === 'judge') return (item.marks || []).map((k) => MARKS[k]?.label).join('・') + ' で判定';
      return `${item.spec || '（基準なし）'}${item.target === 'error' ? '（器差）' : ''}${item.by === 'mean' ? '・平均' : ''}`;
    }
  };

  KK.calSpec = spec;
})();
