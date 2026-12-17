/* ── 保存係（リポジトリ） ──
   画面はここだけを通してデータを読み書きする。全件をメモリに持ち、書き込みは IndexedDB にも反映する。
   変更後は 'data:changed' を通知する。 */
(function () {
  'use strict';
  const KK = window.KK;
  const db = KK.db;

  // メモリに全件を持つストア（添付は大きいので必要なときだけ読む）
  const CACHED = ['locations', 'categories', 'assets', 'events', 'companies', 'models', 'calruns', 'reports'];
  const cache = Object.fromEntries(CACHED.map((s) => [s, new Map()]));
  const meta = new Map();
  let childIndex = null; // parentId → [asset]
  let eventIndex = null; // assetId → [event]（新しい順）
  const attMeta = new Map(); // 添付の見出し（本体なし）：id → { id, assetId, kind, type, eventId, main }。台帳の印に使う
  const metaOf = (x) => ({ id: x.id, assetId: x.assetId, kind: x.kind, type: x.type, eventId: x.eventId, main: x.main });

  let attIndex = null; // assetId → { n, photo }
  const changed = (what) => { childIndex = null; eventIndex = null; attIndex = null; KK.bus.emit('data:changed', { what }); };

  async function load() {
    await db.open();
    const lists = await Promise.all(CACHED.map(db.getAll));
    CACHED.forEach((s, i) => { cache[s] = new Map(lists[i].map((x) => [x.id, x])); });
    const metas = await db.getAll('meta');
    meta.clear(); metas.forEach((m) => meta.set(m.key, m.value));
    attMeta.clear(); (await db.getAll('attachments')).forEach((x) => attMeta.set(x.id, metaOf(x)));
    childIndex = null; eventIndex = null;
  }

  /** 書き込み：ops を IndexedDB に送り、成功したらキャッシュに反映 */
  async function commit(ops, what) {
    await db.write(ops);
    ops.forEach((o) => {
      if (o.store === 'attachments') {
        if (o.type === 'put') attMeta.set(o.value.id, metaOf(o.value)); else if (o.type === 'del') attMeta.delete(o.key); else if (o.type === 'clear') attMeta.clear();
      }
      const c = cache[o.store];
      if (!c) return;
      if (o.type === 'put') c.set(o.value.id, o.value);
      else if (o.type === 'del') c.delete(o.key);
      else if (o.type === 'clear') c.clear();
    });
    changed(what);
  }

  function buildChildIndex() {
    childIndex = new Map();
    cache.assets.forEach((a) => {
      const k = a.parentId || '';
      if (!childIndex.has(k)) childIndex.set(k, []);
      childIndex.get(k).push(a);
    });
  }

  // ── 設置先 ──
  const locations = {
    list: () => [...cache.locations.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ja')),
    get: (id) => cache.locations.get(id),
    children: (id) => locations.list().filter((l) => (l.parentId || null) === (id || null)),
    /** 自分と配下の設置先 ID */
    subtreeIds(id) { return [id, ...locations.children(id).flatMap((c) => locations.subtreeIds(c.id))]; },
    path(id, sep = ' › ') {
      const names = [];
      for (let l = cache.locations.get(id), guard = 0; l && guard < 20; l = cache.locations.get(l.parentId), guard++) names.unshift(l.name);
      return names.join(sep);
    },
    save: (loc) => commit([db.put('locations', loc)], 'locations')
  };

  // ── 分類 ──
  const categories = {
    list: () => [...cache.categories.values()].sort((a, b) => {
      const ka = KK.kinds.get(a.kind)?.order ?? 9, kb = KK.kinds.get(b.kind)?.order ?? 9;
      return ka - kb || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ja');
    }),
    get: (id) => cache.categories.get(id),
    usage: (id) => [...cache.assets.values()].filter((a) => a.categoryId === id).length,
    save: (cat) => commit([db.put('categories', cat)], 'categories'),
    remove: (id) => commit([db.del('categories', id)], 'categories')
  };

  // ── 個体 ──
  const assets = {
    list: () => [...cache.assets.values()],
    get: (id) => cache.assets.get(id),
    children(id) {
      if (!childIndex) buildChildIndex();
      return (childIndex.get(id || '') || []).slice().sort(KK.rules.compareIdentity);
    },
    descendants(id) { return assets.children(id).flatMap((c) => [c, ...assets.descendants(c.id)]); },
    ancestors(id) {
      const out = [];
      for (let a = cache.assets.get(cache.assets.get(id)?.parentId), g = 0; a && g < 20; a = cache.assets.get(a.parentId), g++) out.push(a);
      return out;
    },
    topOf(id) { const anc = assets.ancestors(id); return anc.length ? anc[anc.length - 1] : cache.assets.get(id); }
  };

  // ── 記録 ──
  const events = {
    get: (id) => cache.events.get(id),
    forAsset(id) {
      if (!eventIndex) {
        eventIndex = new Map();
        cache.events.forEach((e) => { if (!eventIndex.has(e.assetId)) eventIndex.set(e.assetId, []); eventIndex.get(e.assetId).push(e); });
        eventIndex.forEach((list) => list.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '')));
      }
      return (eventIndex.get(id) || []).slice();
    }
  };

  // ── 添付（本体は必要なときだけ読む） ──
  const attachments = {
    async forAsset(id) {
      const all = await db.getAll('attachments');
      return all.filter((x) => x.assetId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async get(id) { return (await db.getAll('attachments')).find((x) => x.id === id) || null; },
    all: () => db.getAll('attachments'),
    /** 種類ごとの件数（本体を読まずに数える） */
    kindCounts() { const m = new Map(); attMeta.forEach((x) => { const k = KK.attach.kindOf(x); m.set(k, (m.get(k) || 0) + 1); }); return m; },
    add: (att) => commit([db.put('attachments', att)], 'attachments'),
    remove: (id) => commit([db.del('attachments', id)], 'attachments'),
    /** 種類・校正日・代表などを直す（本体はそのまま） */
    async update(id, patch) {
      const x = await attachments.get(id); if (!x) throw new Error('写真・書類が見つかりません');
      await commit([db.put('attachments', { ...x, ...patch })], 'attachments');
    },
    /** 代表の外観写真を決める（同じ機器のほかの写真は代表を外す） */
    async setMain(assetId, id) {
      const list = await attachments.forAsset(assetId);
      const ops = list.filter((x) => !!x.main !== (x.id === id)).map((x) => db.put('attachments', { ...x, main: x.id === id }));
      if (ops.length) await commit(ops, 'attachments');
    },
    /** 台帳の印：{ n: 件数, photo: 外観写真があるか }（本体を読まずに返す） */
    summary(assetId) {
      if (!attIndex) {
        attIndex = new Map();
        attMeta.forEach((x) => {
          const s = attIndex.get(x.assetId) || { n: 0, photo: false };
          s.n++; if (KK.attach.kindOf(x) === KK.attach.PHOTO && KK.attach.isImage(x)) s.photo = true;
          attIndex.set(x.assetId, s);
        });
      }
      return attIndex.get(assetId) || { n: 0, photo: false };
    }
  };

  // ── 設定など ──
  const settings = {
    get: (key, fallback) => (meta.has(key) ? meta.get(key) : fallback),
    async set(key, value) { meta.set(key, value); await db.write([db.put('meta', { key, value })]); }
  };

  /** 個体とその記録・添付の写し（取り消し用） */
  async function snapshotAssets(ids) {
    const set = new Set(ids);
    const atts = (await db.getAll('attachments')).filter((x) => set.has(x.assetId));
    return {
      assets: ids.map((id) => cache.assets.get(id)).filter(Boolean),
      events: [...cache.events.values()].filter((e) => set.has(e.assetId)),
      attachments: atts
    };
  }
  async function removeAssets(ids) {
    const snap = await snapshotAssets(ids);
    await commit([
      ...snap.assets.map((a) => db.del('assets', a.id)),
      ...snap.events.map((e) => db.del('events', e.id)),
      ...snap.attachments.map((x) => db.del('attachments', x.id))
    ], 'assets');
    return snap;
  }
  async function restore(snap) {
    await commit([...CACHED, 'attachments'].flatMap((st) => (snap[st] || []).map((x) => db.put(st, x))), 'restore');
  }

  /** 全データ（バックアップ用） */
  async function dumpAll() {
    const out = Object.fromEntries(CACHED.map((s) => [s, [...cache[s].values()]]));
    out.attachments = await db.getAll('attachments');
    return out;
  }
  /** 全データを置き換える（読み込み用） */
  async function replaceAll(data) {
    const stores = [...CACHED, 'attachments'];
    await commit([
      ...stores.map((s) => db.clear(s)),
      ...stores.flatMap((s) => (data[s] || []).map((x) => db.put(s, x)))
    ], 'replace');
  }

  // ── 会社・型式 ──
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja');
  const companies = {
    list: () => [...cache.companies.values()].sort(byName),
    get: (id) => (id ? cache.companies.get(id) : null),
    save: (c) => commit([db.put('companies', c)], 'companies')
  };
  const models = {
    list: () => [...cache.models.values()].sort((a, b) => (a.categoryId || '').localeCompare(b.categoryId || '') || (a.modelNo || a.name || '').localeCompare(b.modelNo || b.name || '', 'ja', { numeric: true })),
    get: (id) => (id ? cache.models.get(id) : null),
    forCategory: (catId) => models.list().filter((m) => m.categoryId === catId),
    save: (m) => commit([db.put('models', m)], 'models')
  };

  // ── ラインの校正（1 回分）・帳票の様式 ──
  const calruns = {
    list: () => [...cache.calruns.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    get: (id) => (id ? cache.calruns.get(id) : null),
    forLocation: (locId) => calruns.list().filter((r) => r.locationId === locId),
    save: (r) => commit([db.put('calruns', r)], 'calruns')
  };
  const reports = {
    list: () => [...cache.reports.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name || '').localeCompare(b.name || '', 'ja')),
    get: (id) => (id ? cache.reports.get(id) : null),
    save: (r) => commit([db.put('reports', r)], 'reports')
  };

  KK.repo = { load, commit, locations, categories, assets, events, attachments, settings, companies, models, calruns, reports, snapshotAssets, removeAssets, restore, dumpAll, replaceAll, put: db.put, del: db.del };
})();
