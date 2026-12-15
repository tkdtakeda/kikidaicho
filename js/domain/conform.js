/* ── 型式とのずれ（値を入れる場所を 1 つにする） ──
   型式を使う分類では、メーカー・測定範囲・単位・最小表示量・型式で決める項目は型式の表だけで決める。
   型式を使わない分類では、それらを 1 台ずつ入れる（最小表示量だけは分類の基本で決める）。
   古いデータで機器が自分の値を持っているものは、勝手に直さずに一覧にし、利用者に選んでもらう：
   ・型式の値にそろえる（機器の値を消す）
   ・この値で型式を作る（今の型式を写し、機器の値を入れた型式を作って付け替える） */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;
  const has = (v) => v !== undefined && v !== null && v !== '';
  const fail = (msg) => { throw new Error(msg); };

  const usesModel = (cat) => !!cat && KK.useField(cat, 'model');

  /** 型式で決める項目（この分類で使うもの）：{ key, label, builtin } */
  function modelKeys(cat) {
    if (!cat) return [];
    const b = ['maker', 'range', 'unit', 'resolution'].filter((id) => KK.useField(cat, id))
      .map((id) => ({ key: id, label: KK.fieldLabel(cat, id), builtin: true }));
    const c = KK.catFields(cat).filter((f) => f.place === 'model').map((f) => ({ key: f.key, label: f.label, builtin: false, def: f }));
    return [...b, ...c];
  }

  /** 項目の値の表示（日付は項目の表示形式で） */
  const show = (k, v) => (k.def?.type === 'date' ? KK.dateFmt.format(v, k.def) : String(v));
  const rangeText = (r, unit) => (r && (has(r.min) || has(r.max)) ? `${r.min ?? ''}〜${r.max ?? ''}${unit ? ' ' + unit : ''}` : '');
  const sameRange = (a, b) => String(a?.min ?? '') === String(b?.min ?? '') && String(a?.max ?? '') === String(b?.max ?? '');

  /** 機器が持っている自分の値（key ごと）。表示用の文字も返す */
  function own(a, k, cat) {
    switch (k.key) {
      case 'maker': return has(a.makerId) ? { v: a.makerId, text: KK.inherit.companyName(a.makerId) } : null;
      case 'range': return a.range && (has(a.range.min) || has(a.range.max)) ? { v: a.range, text: rangeText(a.range, KK.inherit.unit(a).value) } : null;
      case 'unit': return a.unit != null ? { v: a.unit, text: KK.units.label(a.unit) } : null;
      case 'resolution': return has(a.resolution) ? { v: a.resolution, text: KK.num.resLabel(a.resolution) } : null;
      default: return has(a.props?.[k.key]) ? { v: a.props[k.key], text: show(k, a.props[k.key]) } : null;
    }
  }
  /** 型式（無ければ分類）の値 */
  function base(m, k, cat) {
    switch (k.key) {
      case 'maker': return { v: m?.makerId || null, text: KK.inherit.companyName(m?.makerId) || '（なし）' };
      case 'range': return { v: m?.range || null, text: rangeText(m?.range, m?.unit ?? cat.unit) || '（なし）' };
      case 'unit': { const u = m?.unit ?? cat.unit ?? ''; return { v: u, text: KK.units.label(u) }; }
      case 'resolution': { const r = has(m?.resolution) ? m.resolution : cat.resolution; return { v: r, text: KK.num.resLabel(r) }; }
      default: return { v: m?.props?.[k.key] ?? '', text: has(m?.props?.[k.key]) ? show(k, m.props[k.key]) : '（なし）' };
    }
  }
  const same = (k, x, y) => (k.key === 'range' ? sameRange(x, y) : String(x ?? '') === String(y ?? ''));

  /**
   * 1 台のずれ。問題がなければ null。
   * { asset, noModel, diffs: [{ key, label, own, base }] }
   */
  function check(a) {
    const cat = repo().categories.get(a.categoryId); if (!cat) return null;
    if (!usesModel(cat)) {
      // 型式を使わない分類：最小表示量だけは分類の基本で決める
      const o = has(a.resolution) ? a.resolution : null;
      if (o == null || String(o) === String(cat.resolution)) return null;
      return { asset: a, noModel: false, toCategory: true, diffs: [{ key: 'resolution', label: KK.fieldLabel(cat, 'resolution'), own: KK.num.resLabel(o), base: KK.num.resLabel(cat.resolution) }] };
    }
    const m = repo().models.get(a.modelId) || null;
    const diffs = [];
    modelKeys(cat).forEach((k) => {
      const o = own(a, k, cat); if (!o) return;
      const b = base(m, k, cat);
      if (m && same(k, o.v, b.v)) return;
      diffs.push({ key: k.key, label: k.label, own: o.text, base: m ? b.text : '' });
    });
    if (!m) return { asset: a, noModel: true, diffs };
    return diffs.length ? { asset: a, noModel: false, diffs } : null;
  }

  /** 分類の中で直してほしい機器（廃棄は除く） */
  function list(catId) {
    return repo().assets.list().filter((a) => a.categoryId === catId && a.state !== 'retired').map(check).filter(Boolean)
      .sort((x, y) => KK.rules.compareIdentity(x.asset, y.asset));
  }
  const count = (catId) => list(catId).length;

  /** 機器から、型式で決める値を消した写し */
  function cleared(a, cat) {
    const next = { ...a, props: { ...(a.props || {}) }, updatedAt: U.nowIso() };
    const keys = usesModel(cat) ? modelKeys(cat) : [{ key: 'resolution' }];
    keys.forEach((k) => {
      if (k.key === 'maker') next.makerId = null;
      else if (k.key === 'range') next.range = null;
      else if (k.key === 'unit') next.unit = null;
      else if (k.key === 'resolution') next.resolution = null;
      else delete next.props[k.key];
    });
    return next;
  }

  const conform = {
    usesModel, modelKeys, check, list, count,

    /** 型式（型式を使わない分類では分類の基本）の値にそろえる。元に戻す関数を返す */
    async align(assetId) {
      const a = repo().assets.get(assetId); if (!a) fail('機器が見つかりません');
      const cat = repo().categories.get(a.categoryId);
      if (usesModel(cat) && !repo().models.get(a.modelId)) fail('型式が選ばれていません。先に型式を選ぶか、この値で型式を作ってください');
      await repo().commit([repo().put('assets', cleared(a, cat))], 'assets');
      return () => repo().commit([repo().put('assets', a)], 'assets');
    },

    /**
     * 機器の値で型式を作り、機器をその型式に付け替える。
     * 今の型式があればそれを写して、機器の値だけを置き換える。{ id, undo } を返す
     */
    async makeModel(assetId) {
      const a = repo().assets.get(assetId); if (!a) fail('機器が見つかりません');
      const cat = repo().categories.get(a.categoryId);
      if (!usesModel(cat)) fail('この分類は型式を使いません');
      const src = repo().models.get(a.modelId);
      const who = KK.rules.identity(a) || '名前なし';
      const taken = (no) => !!no && repo().models.list().some((x) => x.categoryId === cat.id && U.norm(x.modelNo) === U.norm(no));
      // 型番はメーカーの番号なので書き換えない：同じ型番があれば型番を空にし、名称で分ける（利用者が表で直せる）
      const base = src ? KK.inherit.modelLabel(src) : (a.model || '');
      const modelNo = src ? '' : (taken(a.model) ? '' : (a.model || ''));
      const name = modelNo ? '' : (base ? `${base}（${who}の値）` : `${who}の型式`);
      const m = {
        id: U.uid('md'), categoryId: cat.id, modelNo, name, makerId: src?.makerId ?? null,
        range: src?.range ? { ...src.range } : null, unit: src?.unit ?? null, resolution: src?.resolution ?? null,
        props: { ...(src?.props || {}) }, note: '', createdAt: U.nowIso(), sample: !!a.sample
      };
      modelKeys(cat).forEach((k) => {
        if (!own(a, k, cat)) return;
        if (k.key === 'maker') m.makerId = a.makerId;
        else if (k.key === 'range') m.range = { ...a.range };
        else if (k.key === 'unit') m.unit = a.unit;
        else if (k.key === 'resolution') m.resolution = a.resolution;
        else m.props[k.key] = a.props[k.key];
      });
      const checked = KK.setup.checkModel(m);
      const next = { ...cleared(a, cat), modelId: checked.id };
      await repo().commit([repo().put('models', checked), repo().put('assets', next)], 'models');
      return { id: checked.id, undo: () => repo().commit([repo().put('assets', a), repo().del('models', checked.id)], 'models') };
    },

    /** 型式と同じ値を機器が持っているだけのものは、見た目を変えずに消す（移し替えで使う） */
    redundantOps() {
      const ops = [];
      repo().assets.list().forEach((a) => {
        const cat = repo().categories.get(a.categoryId); const m = repo().models.get(a.modelId);
        if (!usesModel(cat) || !m) return;
        let next = null;
        modelKeys(cat).forEach((k) => {
          const o = own(a, k, cat); if (!o || !same(k, o.v, base(m, k, cat).v)) return;
          next = next || { ...a, props: { ...(a.props || {}) } };
          if (k.key === 'maker') next.makerId = null;
          else if (k.key === 'range') next.range = null;
          else if (k.key === 'unit') next.unit = null;
          else if (k.key === 'resolution') next.resolution = null;
          else delete next.props[k.key];
        });
        if (next) ops.push(repo().put('assets', next));
      });
      return ops;
    }
  };

  KK.conform = conform;
})();
