/* ── 分類と型式の設定：保存の手続き ──
   「分類と型式」の窓から呼ぶ。1 つの決定は 1 つの手続きで保存し、取り消し用の関数を返す。
   保存できないときは Error（理由の文）を投げる。画面には触らない。
   ・項目の置き場所：大分類の共通項目（設定 kindDefs）／分類だけの項目（categories.fields）。key はどちらに移っても変えない
     （値は機器・型式の props[key] にあるため、移しても値はそのまま）
   ・「使わない」は 1 つの言葉で、範囲が 2 つ：この分類（categories.builtins[id].use）／大分類すべて（kindDefs の off）。
     大分類すべてで使わない項目は、分類では戻せない（切り替えは大分類の 1 か所）。入れた値はどちらでも残る。
   ・削除できるのは追加した項目だけ。組み込み項目は「使わない」にする。表示名は大分類で 1 つ（分類ごとには変えない） */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const KF = () => KK.kindFields;
  const repo = () => KK.repo;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const nrm = (s) => U.norm(String(s ?? '').trim());
  const fail = (msg) => { throw new Error(msg); };

  // ── 取り消し：大分類の定義と分類の写しを取り、戻す関数を返す ──
  function snapshot(kind, catIds = []) {
    const raw = KK.repo.settings.get('kindDefs', null) || {};
    const def = kind && raw[kind] ? clone(raw[kind]) : null;
    const cats = catIds.map((id) => repo().categories.get(id)).filter(Boolean).map(clone);
    const existed = new Set(cats.map((c) => c.id));
    return async () => {
      if (kind) await KF().restore(kind, def);
      if (cats.length) await repo().commit(cats.map((c) => repo().put('categories', c)), 'categories');
      // 手続きで作った分類（写しに無いもの）は消す
      const extra = catIds.filter((id) => !existed.has(id) && repo().categories.get(id));
      if (extra.length) await repo().commit(extra.map((id) => repo().del('categories', id)), 'categories');
    };
  }
  const catsOfKind = (kind) => repo().categories.list().filter((c) => c.kind === kind);
  const builtinLabel = (id) => KK.builtinFields.get(id)?.label || id;
  const labelOf = (f) => (f.builtin ? (f.label || builtinLabel(f.id)) : (f.label || ''));

  // ── 項目の場所を探す ──
  /** { home: 'kind'|'cat', f, index, def? , cat? } */
  function locate(kind, catId, key) {
    const def = KF().def(kind);
    const i = def.fields.findIndex((f) => f.id === key);
    if (i >= 0) return { home: 'kind', f: def.fields[i], index: i, def };
    const cat = repo().categories.get(catId);
    const j = (cat?.fields || []).findIndex((f) => f.key === key);
    if (j >= 0) return { home: 'cat', f: cat.fields[j], index: j, cat: clone(cat) };
    return fail('項目が見つかりません（ほかの窓で消された可能性があります）');
  }

  /** 見分け方・保管庫での見分け方に使っている項目なら、その理由 */
  function identityUse(kind, key) {
    const idn = KF().identity(kind);
    if (idn.id === key) return `見分ける項目（${idn.label}）のため`;
    if (idn.scope === 'location') {
      const c = catsOfKind(kind).find((x) => KK.storageKeyOf(x) === key && x.storageKey === key);
      if (c) return `分類「${c.name}」の保管庫での見分け方に使っているため`;
    }
    return '';
  }

  /** 名前の重なり。exceptKey は自分（名前を変えるとき・移すとき） */
  function nameClash(kind, label, { scope, catId, exceptKey }) {
    const n = nrm(label);
    if (!n) return '項目名を入れてください';
    const kindHit = KF().def(kind).fields.find((f) => f.id !== exceptKey && (nrm(labelOf(f)) === n || (f.builtin && nrm(builtinLabel(f.id)) === n)));
    if (kindHit) return `「${label}」は${KK.kinds.get(kind).label}の共通の項目にあります`;
    const builtinHit = KK.builtinFields.list().find((b) => b.id !== exceptKey && nrm(b.label) === n);
    if (builtinHit) return `「${label}」は組み込みの項目と同じ名前です`;
    const cats = scope === 'kind' ? catsOfKind(kind) : [repo().categories.get(catId)].filter(Boolean);
    for (const c of cats) {
      if ((c.fields || []).some((f) => f.key !== exceptKey && nrm(f.label) === n)) return `「${label}」は分類「${c.name}」の項目にあります`;
    }
    return '';
  }

  async function saveKind(kind, def) {
    const r = KF().check(kind, def);
    if (!r.ok) fail(r.msg);
    await KF().save(kind, def);
  }
  const saveCat = (c) => repo().categories.save({ ...c, sample: false });

  // ════ 分類 ════
  function checkCategory(c) {
    const name = String(c.name || '').trim();
    if (!name) fail('分類名を入れてください');
    const dup = repo().categories.list().find((x) => x.id !== c.id && nrm(x.name) === nrm(name));
    if (dup) fail(`分類名「${name}」は既にあります`);
    const iv = Number(String(c.intervalMonths ?? '').normalize('NFKC'));
    if (!(iv > 0) || !Number.isInteger(iv)) fail('校正周期は 1 以上の月数で入れてください');
    const res = KK.num.parseRes(c.resolution);
    if (res === null) fail(KK.num.RES_ERROR);
    // 親にする分類：自分自身・自分を親にする分類（輪になる）は選べない
    const pc = c.parentCategoryId || null;
    if (pc) {
      if (pc === c.id) fail('自分自身は親にできません');
      const p = repo().categories.get(pc);
      if (!p) fail('親にする分類が見つかりません');
      for (let x = p, g = 0; x && g < 50; x = repo().categories.get(x.parentCategoryId), g++) if (x.parentCategoryId === c.id) fail(`「${p.name}」は${name}の中に入る分類のため、親にできません`);
    }
    // 分類には引き継ぐ先がないので、空欄は「入力値のまま」として持つ（決めたことが画面に見えるように）
    return { ...c, name, intervalMonths: iv, resolution: res || KK.num.RAW, parentCategoryId: pc };
  }

  const setup = {
    identityUse,

    async createCategory(kind) {
      const names = new Set(repo().categories.list().map((c) => nrm(c.name)));
      let name = '新しい分類'; for (let i = 2; names.has(nrm(name)); i++) name = `新しい分類 ${i}`;
      const order = Math.max(0, ...repo().categories.list().map((c) => c.order ?? 0)) + 1;
      const c = { id: U.uid('c'), name, kind, intervalMonths: 12, calType: kind === 'measure' ? 'internal' : 'external', unit: 'mm', resolution: KK.num.RAW, fields: [], order, sample: false };
      await repo().categories.save(c);
      return { id: c.id, undo: () => repo().commit([repo().del('categories', c.id)], 'categories') };
    },
    /**
     * セットの中身の分類を作る。名前は「〇〇の中身」、大分類・周期・校正区分・単位・最小表示量はセットに合わせ、型式は使わない
     * （型式はセットの側で選ぶ）。{ id, undo }
     */
    async createContents(parentId) {
      const p = repo().categories.get(parentId) || fail('分類が見つかりません');
      if (p.parentCategoryId) fail(`${p.name}はほかの分類の中身です。中身の中には作れません（入れ子は 1 段）`);
      const names = new Set(repo().categories.list().map((c) => nrm(c.name)));
      let name = `${p.name}の中身`; for (let i = 2; names.has(nrm(name)); i++) name = `${p.name}の中身 ${i}`;
      const order = (p.order ?? 0) + 0.5;
      const c = { id: U.uid('c'), name, kind: p.kind, parentCategoryId: p.id, intervalMonths: p.intervalMonths, calType: p.calType, unit: p.unit, resolution: p.resolution || KK.num.RAW,
        builtins: { model: { use: false } }, fields: [], order, sample: false };
      await repo().categories.save(c);
      return { id: c.id, undo: () => repo().commit([repo().del('categories', c.id)], 'categories') };
    },
    /** 分類の基本（名前・大分類・周期・校正区分・単位・最小表示量・中身の関係）を 1 つ変える */
    async updateCategory(id, patch) {
      const before = repo().categories.get(id); if (!before) fail('分類が見つかりません');
      const next = checkCategory({ ...clone(before), ...patch });
      if (patch.kind && patch.kind !== before.kind) {
        // 大分類を変えると共通の項目が変わる。保管庫での見分け方は新しい大分類の既定に戻す
        delete next.storageKey;
        if (repo().assets.list().some((a) => a.categoryId === id)) fail('機器が登録されている分類は、大分類を変えられません');
      }
      await saveCat(next);
      return () => repo().categories.save(before);
    },
    /** 分類を消す。型式も一緒に消し、取り消しで戻す */
    async removeCategory(id) {
      const c = repo().categories.get(id); if (!c) fail('分類が見つかりません');
      const n = repo().categories.usage(id);
      if (n) fail(`${n} 台が使っているため削除できません`);
      const models = repo().models.forCategory(id);
      await repo().commit([repo().del('categories', id), ...models.map((m) => repo().del('models', m.id))], 'categories');
      return () => repo().commit([repo().put('categories', c), ...models.map((m) => repo().put('models', m))], 'categories');
    },
    /** 親にする分類が決まっているのに、親（その分類の機器）が無い機器の数（廃棄済みは除く） */
    orphanCount(id) {
      const c = repo().categories.get(id); if (!c?.parentCategoryId) return 0;
      return repo().assets.list().filter((a) => a.categoryId === id && a.state !== 'retired' && repo().assets.get(a.parentId)?.categoryId !== c.parentCategoryId).length;
    },
    deleteBlock(id) {
      const n = repo().categories.usage(id);
      return n ? `${n} 台が使っているため削除できません` : '';
    },

    // ════ 項目 ════
    /**
     * 項目を足す。spec = { label, type, place, scope: 'kind'|'cat', unit, digits, options, format, required, dateFmt, fyStart }（日付の表示形式は datefmt.js）
     * scope 'kind' は大分類のすべての分類に出る。{ key, undo } を返す
     */
    async addField(kind, catId, spec) {
      const scope = spec.scope === 'kind' ? 'kind' : 'cat';
      const label = String(spec.label || '').trim();
      const clash = nameClash(kind, label, { scope, catId });
      if (clash) fail(clash);
      const type = KK.fieldTypes.get(spec.type) ? spec.type : 'text';
      const base = { label, type, place: spec.place === 'model' ? 'model' : 'asset', unit: spec.unit || '', digits: spec.digits ?? '', options: spec.options || [] };
      if (type === 'text') base.format = spec.format || 'free';
      if (type === 'date') {
        const d = KK.dateFmt.normalize(spec);
        const bad = KK.dateFmt.check(d); if (bad) fail(bad);
        base.dateFmt = d.dateFmt; base.fyStart = d.fyStart;
      }
      const undo = snapshot(scope === 'kind' ? kind : null, catId ? [catId] : []);
      let key;
      if (scope === 'kind') {
        key = KF().newKey();
        const def = KF().def(kind);
        def.fields.push({ id: key, key, ...base });
        await saveKind(kind, def);
      } else {
        const cat = clone(repo().categories.get(catId) || fail('分類を選んでください'));
        key = U.uid('p');
        cat.fields = [...(cat.fields || []), { key, ...base, required: !!spec.required }];
        await saveCat(cat);
      }
      return { key, undo };
    },

    /** 項目の定義を変える。組み込みの項目は名前（大分類で 1 つ）と書式だけ */
    async updateField(kind, catId, key, patch) {
      const at = locate(kind, catId, key);
      const f = { ...at.f };
      const busy = identityUse(kind, key);
      if (f.builtin) {
        if ('label' in patch) {
          const x = String(patch.label || '').trim();
          if (x && nrm(x) !== nrm(builtinLabel(f.id))) { const c = nameClash(kind, x, { scope: 'kind', exceptKey: key }); if (c) fail(c); }
          if (!x || nrm(x) === nrm(builtinLabel(f.id))) delete f.label; else f.label = x;
        }
        if ('format' in patch && KF().TEXTUAL.includes(f.id)) f.format = patch.format;
      } else {
        if ('label' in patch) {
          const x = String(patch.label || '').trim();
          const c = nameClash(kind, x, { scope: at.home, catId, exceptKey: key }); if (c) fail(c);
          f.label = x;
        }
        ['type', 'unit', 'digits', 'format', 'options'].forEach((k) => { if (k in patch) f[k] = patch[k]; });
        if ('place' in patch) f.place = patch.place === 'model' ? 'model' : 'asset';
        if ('required' in patch && at.home === 'cat') f.required = !!patch.required;
        if (f.type === 'text' && !f.format) f.format = 'free';
        // 日付の表示形式（日付の項目だけが持つ）。変えても入れた値は変わらない
        if ((f.type || 'text') === 'date') {
          const d = KK.dateFmt.normalize({ dateFmt: 'dateFmt' in patch ? patch.dateFmt : f.dateFmt, fyStart: 'fyStart' in patch ? patch.fyStart : f.fyStart });
          const bad = KK.dateFmt.check(d); if (bad) fail(bad);
          f.dateFmt = d.dateFmt; f.fyStart = d.fyStart;
        } else { delete f.dateFmt; delete f.fyStart; }
        if (busy && !KF().isCandidate({ ...f, builtin: false })) fail(`${busy}、「文字」「機器ごと」から変えられません（先にほかの項目で見分けてください）`);
      }
      const undo = snapshot(at.home === 'kind' ? kind : null, at.home === 'cat' ? [catId] : []);
      if (at.home === 'kind') { at.def.fields[at.index] = f; await saveKind(kind, at.def); }
      else { at.cat.fields[at.index] = f; await saveCat(at.cat); }
      return undo;
    },

    /** 対象を変える：この分類だけ ⇄ 大分類すべて。値は同じ key のまま残る */
    async setFieldScope(kind, catId, key, scope) {
      const at = locate(kind, catId, key);
      if (at.f.builtin) fail('組み込みの項目は大分類すべてに出ます（この分類で使わないことはできます）');
      if ((scope === 'kind') === (at.home === 'kind')) return async () => {};
      const kindLabel = KK.kinds.get(kind).label;
      if (scope === 'kind') {
        // ほかの分類に同じ名前の項目があれば移せない
        const clash = catsOfKind(kind).find((c) => c.id !== catId && (c.fields || []).some((f) => nrm(f.label) === nrm(at.f.label)));
        if (clash) fail(`分類「${clash.name}」に同じ名前の項目があるため、${kindLabel}すべてにはできません`);
        const undo = snapshot(kind, [catId]);
        const { required, ...rest } = at.f;
        const def = KF().def(kind);
        def.fields.push({ ...rest, id: key, key });
        at.cat.fields.splice(at.index, 1);
        await saveKind(kind, def);
        await saveCat(at.cat);
        return undo;
      }
      const busy = identityUse(kind, key);
      if (busy) fail(`${busy}、${kindLabel}すべてから外せません`);
      if (!catId) fail('移す先の分類を選んでください');
      const undo = snapshot(kind, [catId]);
      const cat = clone(repo().categories.get(catId));
      const { id, ...rest } = at.f;
      cat.fields = [...(cat.fields || []), { ...rest, key }];
      at.def.fields.splice(at.index, 1);
      await saveKind(kind, at.def);
      await saveCat(cat);
      return undo;
    },

    /**
     * 使うか（大分類の項目）。mode：'on' 使う／'cat' この分類で使わない／'kind' 大分類すべてで使わない。
     * 'on'・'cat' は大分類の「使わない」を解いてから分類の設定を決める（例外は作らず、大分類が 1 つのスイッチ）
     */
    async setUsage(kind, catId, id, mode) {
      const at = locate(kind, catId, id);
      if (at.home !== 'kind') fail('この分類だけの項目です。要らなければ削除してください');
      const kindLabel = KK.kinds.get(kind).label;
      if (mode === 'kind') {
        const busy = identityUse(kind, id);
        if (busy) fail(`${busy}、${kindLabel}すべてで使わないにはできません（先にほかの項目で見分けてください）`);
        if (at.f.off) return async () => {};
        const undo = snapshot(kind);
        at.def.fields[at.index] = { ...at.f, off: true };
        await saveKind(kind, at.def);
        return undo;
      }
      if (mode === 'cat' && !catId) fail('分類を選んでください');
      const cat = catId ? clone(repo().categories.get(catId) || fail('分類が見つかりません')) : null;
      if (mode === 'cat') { const st = KK.builtin(cat, id); if (st.locked) fail(st.locked); }
      const undo = snapshot(at.f.off ? kind : null, cat ? [catId] : []);
      if (at.f.off) { const { off, ...rest } = at.f; at.def.fields[at.index] = rest; await saveKind(kind, at.def); }
      if (cat && (mode === 'cat') !== (cat.builtins?.[id]?.use === false)) {
        cat.builtins = { ...(cat.builtins || {}), [id]: { ...(cat.builtins?.[id] || {}), use: mode !== 'cat' } };
        await saveCat(cat);
      }
      return undo;
    },
    /**
     * 大分類の共通の項目と違うところ：この分類で「使わない」にしている共通の項目 [{ id, label }]。
     * 大分類すべてで使わない項目は大分類と同じなので違いに入れない（分類だけの項目も違いではない）
     */
    kindDiffs(catId) {
      const cat = repo().categories.get(catId); if (!cat) return [];
      return KF().list(cat.kind).filter((f) => !f.off && cat.builtins?.[f.id]?.use === false).map((f) => ({ id: f.id, label: f.label }));
    },
    /** そろえると起きること（型式を使うようになると、型式のない機器は型式を選ぶまで「直してほしい機器」に出る） */
    followNote(catId) {
      if (!setup.kindDiffs(catId).some((d) => d.id === 'model')) return '';
      const n = repo().assets.list().filter((a) => a.categoryId === catId && !a.modelId && a.state !== 'retired').length;
      return n ? `型式を使うようになり、型式のない ${n} 台は型式を選ぶまで「直してほしい機器」に出ます` : '';
    },
    /** 分類を大分類の共通の項目どおりにする（この分類で「使わない」にした共通の項目を「使う」に戻す）。入れた値はそのまま */
    async followKind(catId) {
      const diffs = setup.kindDiffs(catId);
      if (!diffs.length) return { undo: async () => {}, labels: [] };
      const cat = clone(repo().categories.get(catId));
      const undo = snapshot(null, [catId]);
      const b = { ...(cat.builtins || {}) };
      diffs.forEach(({ id }) => { const { use, ...rest } = b[id] || {}; if (Object.keys(rest).length) b[id] = rest; else delete b[id]; });
      cat.builtins = b;
      await saveCat(cat);
      return { undo, labels: diffs.map((d) => d.label) };
    },
    /** 分類で使う／使わない（大分類の項目）。大分類すべてで使わない項目は分類では戻せない */
    async setUse(catId, id, use) {
      const cat = clone(repo().categories.get(catId) || fail('分類が見つかりません'));
      const st = KK.builtin(cat, id);
      if (st.kindOff) fail(`${KK.kinds.get(cat.kind).label}すべてで使わない項目です（${KK.kinds.get(cat.kind).label}の共通の項目で「使う」にしてください）`);
      if (!use && st.locked) fail(st.locked);
      const undo = snapshot(null, [catId]);
      cat.builtins = { ...(cat.builtins || {}), [id]: { ...(cat.builtins?.[id] || {}), use: !!use } };
      await saveCat(cat);
      return undo;
    },

    /** 削除できない理由（できるなら ''）。削除できるのは追加した項目だけ */
    removeBlock(kind, catId, key) {
      const at = locate(kind, catId, key);
      if (at.home === 'cat') return '';
      if (at.f.builtin) return '最初からある項目は削除できません（「使わない」にできます）';
      const busy = identityUse(kind, key);
      return busy ? `${busy}削除できません` : '';
    },
    /** 追加した項目を削除する（入れた値は機器・型式に残る） */
    async removeField(kind, catId, key) {
      const why = setup.removeBlock(kind, catId, key);
      if (why) fail(why);
      const at = locate(kind, catId, key);
      const undo = snapshot(at.home === 'kind' ? kind : null, at.home === 'cat' ? [catId] : []);
      if (at.home === 'kind') { at.def.fields.splice(at.index, 1); await saveKind(kind, at.def); }
      else { at.cat.fields.splice(at.index, 1); await saveCat(at.cat); }
      return undo;
    },
    /**
     * ドラッグでの並べ替え。同じ置き場所の中（大分類の共通項目どうし／分類だけの項目どうし）で、key を beforeKey の前
     * （なければ afterKey の後ろ）へ移す。画面に出ていない項目（使わない項目・ほかの欄の項目）は飛ばし、見えている並びのとおりになる。
     * { undo, label, refLabel, moved } を返す
     */
    async reorderField(kind, catId, key, { beforeKey = null, afterKey = null } = {}) {
      const at = locate(kind, catId, key);
      const list = at.home === 'kind' ? at.def.fields : at.cat.fields;
      const idOf = (f) => (at.home === 'kind' ? f.id : f.key);
      const nameOf = (f) => (at.home === 'kind' ? labelOf(f) : f.label);
      const ref = beforeKey || afterKey;
      if (!ref || ref === key) return { undo: async () => {}, label: nameOf(at.f), refLabel: '', moved: false };
      const refField = list.find((f) => idOf(f) === ref);
      if (!refField) fail('並べ替えは、共通の項目どうし・この分類だけの項目どうしでできます');
      const before = list.map(idOf);
      const undo = snapshot(at.home === 'kind' ? kind : null, at.home === 'cat' ? [catId] : []);
      const [item] = list.splice(list.findIndex((f) => idOf(f) === key), 1);
      list.splice(list.findIndex((f) => idOf(f) === ref) + (beforeKey ? 0 : 1), 0, item);
      const out = { undo, label: nameOf(item), refLabel: nameOf(refField), moved: list.some((f, i) => idOf(f) !== before[i]) };
      if (!out.moved) return out;
      if (at.home === 'kind') await saveKind(kind, at.def); else await saveCat(at.cat);
      return out;
    },

    // ════ 見分け方 ════
    async setIdentity(kind, id) {
      const undo = snapshot(kind);
      const def = KF().def(kind); def.identity = id;
      await saveKind(kind, def);
      return undo;
    },
    async setDupScope(kind, scope) {
      const undo = snapshot(kind);
      const def = KF().def(kind); def.scope = scope;
      await saveKind(kind, def);
      return undo;
    },
    /** 分類の保管庫での見分け方。id は見分けに使える項目の id か KK.STORE_NONE（番号なし：保管庫では台数で数える） */
    async setStorageKey(catId, id) {
      const cat0 = repo().categories.get(catId); if (!cat0) fail('分類が見つかりません');
      if (id !== KK.STORE_NONE && !KF().candidates(cat0.kind).some((f) => f.id === id)) fail('この項目では見分けられません（機器ごとに入れる「文字」の項目を選んでください）');
      const undo = snapshot(null, [catId]);
      const cat = clone(repo().categories.get(catId));
      cat.storageKey = id;
      await saveCat(cat);
      return undo;
    },
    /** 見分ける項目の未入力・重なりを数える（見分け方を変えたあとに知らせる） */
    identityReport(kind) {
      const ids = new Set(catsOfKind(kind).map((c) => c.id));
      const list = repo().assets.list().filter((a) => ids.has(a.categoryId) && a.state !== 'retired');
      const missing = list.filter((a) => KK.rules.missingIdentity(a)).length;
      const groups = new Map();
      list.forEach((a) => {
        const sp = KK.rules.idSpec(a); if (!sp.fid) return; const v = U.norm(String(KK.fieldValue(a, sp.fid) || '').trim()); if (!v) return;
        const k = `${sp.scope === 'location' ? a.locationId : sp.scope === 'category' ? a.categoryId : ''}|${sp.fid}|${v}`;
        groups.set(k, (groups.get(k) || 0) + 1);
      });
      const dups = [...groups.values()].filter((x) => x > 1).length;
      const label = KF().identity(kind).label;
      return [missing ? `${label}が未入力の機器が ${missing} 台あります（表の「${label} 未入力」で絞り込めます）` : '', dups ? `${label}が重なっている組が ${dups} 組あります` : ''].filter(Boolean).join('。');
    },

    // ════ 型式 ════
    /** 型式の値を確かめてそろえる */
    checkModel(m) {
      const modelNo = String(m.modelNo || '').trim(); const name = String(m.name || '').trim();
      if (!modelNo && !name) fail('型番か名称のどちらかを入れてください');
      if (m.resolution != null && m.resolution !== '' && KK.num.parseRes(m.resolution) === null) fail(KK.num.RES_ERROR);
      if (m.range && ((m.range.min !== '' && KK.num.clean(m.range.min) === null) || (m.range.max !== '' && KK.num.clean(m.range.max) === null))) fail('測定範囲は数値で入れてください');
      if (modelNo) {
        const dup = repo().models.list().find((x) => x.id !== m.id && x.categoryId === m.categoryId && nrm(x.modelNo) === nrm(modelNo));
        if (dup) fail(`型番「${modelNo}」はこの分類に既にあります`);
      }
      return { ...m, modelNo, name, resolution: KK.num.parseRes(m.resolution) || null };
    },
    async createModel(catId, values) {
      const m = setup.checkModel({ id: U.uid('md'), categoryId: catId, modelNo: '', name: '', makerId: null, range: null, unit: null, resolution: null, props: {}, note: '', createdAt: U.nowIso(), sample: false, ...values });
      await repo().models.save(m);
      return { id: m.id, undo: () => repo().commit([repo().del('models', m.id)], 'models') };
    },
    /** 型式の 1 つの値を変える。patch の props はまとめず、渡した key だけ変える */
    async updateModel(id, patch) {
      const before = repo().models.get(id); if (!before) fail('型式が見つかりません');
      const next = { ...clone(before), ...patch, props: { ...(before.props || {}), ...(patch.props || {}) }, updatedAt: U.nowIso() };
      if (next.range && next.range.min === '' && next.range.max === '') next.range = null;
      await repo().models.save(setup.checkModel(next));
      return () => repo().models.save(before);
    },
    modelDeleteBlock: (id) => { const n = KK.directory.modelUsage(id); return n ? `${n} 台が使っているため削除できません` : ''; },
    async removeModel(id) {
      const why = setup.modelDeleteBlock(id); if (why) fail(why);
      const before = repo().models.get(id); if (!before) fail('型式が見つかりません');
      await repo().commit([repo().del('models', id)], 'models');
      return () => repo().models.save(before);
    },

    // ── 選択肢（選択肢の型の項目）：足す・名前を変える・並べ替える・削除する ──
    /** その選択肢を値に持つ型式・機器（項目が出る分類の中だけ） */
    optionHolders(kind, catId, key, value) {
      const at = locate(kind, catId, key);
      const cats = new Set(at.home === 'kind' ? catsOfKind(kind).map((c) => c.id) : [catId]);
      const hit = (x) => cats.has(x.categoryId) && x.props?.[key] === value;
      return { models: repo().models.list().filter(hit), assets: repo().assets.list().filter(hit) };
    },
    optionUse(kind, catId, key, value) {
      const h = setup.optionHolders(kind, catId, key, value);
      return { models: h.models.length, assets: h.assets.length, total: h.models.length + h.assets.length };
    },
    async addOption(kind, catId, key, value) {
      const v = String(value || '').trim();
      if (!v) fail('選択肢を入れてください');
      const opts = locate(kind, catId, key).f.options || [];
      if (opts.some((o) => nrm(o) === nrm(v))) fail(`「${v}」は既にあります`);
      return setup.updateField(kind, catId, key, { options: [...opts, v] });
    },
    /** 名前を変える。使っている型式・機器の値も一緒に変える（元に戻すと両方戻る） */
    async renameOption(kind, catId, key, from, to) {
      const v = String(to || '').trim();
      if (!v) fail('選択肢の名前を入れてください（消すときは削除のボタン）');
      if (v === from) return async () => {};
      const opts = locate(kind, catId, key).f.options || [];
      if (opts.some((o) => o !== from && nrm(o) === nrm(v))) fail(`「${v}」は既にあります`);
      const h = setup.optionHolders(kind, catId, key, from);
      const undoField = await setup.updateField(kind, catId, key, { options: opts.map((o) => (o === from ? v : o)) });
      const now = U.nowIso();
      const put = (store, x) => repo().put(store, { ...x, props: { ...x.props, [key]: v }, updatedAt: now });
      if (h.models.length) await repo().commit(h.models.map((m) => put('models', m)), 'models');
      if (h.assets.length) await repo().commit(h.assets.map((a) => put('assets', a)), 'assets');
      return async () => {
        await undoField();
        if (h.models.length) await repo().commit(h.models.map((m) => repo().put('models', m)), 'models');
        if (h.assets.length) await repo().commit(h.assets.map((a) => repo().put('assets', a)), 'assets');
      };
    },
    /** 並べ替え：value を toIndex の位置へ */
    async moveOption(kind, catId, key, value, toIndex) {
      const opts = (locate(kind, catId, key).f.options || []).filter((o) => o !== value);
      opts.splice(Math.max(0, Math.min(toIndex, opts.length)), 0, value);
      return setup.updateField(kind, catId, key, { options: opts });
    },
    optionRemoveBlock(kind, catId, key, value) {
      const u = setup.optionUse(kind, catId, key, value);
      return u.total ? `「${value}」は${[u.models ? `型式 ${u.models} 件` : '', u.assets ? `機器 ${u.assets} 台` : ''].filter(Boolean).join('・')}で使っているため削除できません（名前を変えると、使っている値も一緒に変わります）` : '';
    },
    async removeOption(kind, catId, key, value) {
      const why = setup.optionRemoveBlock(kind, catId, key, value); if (why) fail(why);
      return setup.updateField(kind, catId, key, { options: (locate(kind, catId, key).f.options || []).filter((o) => o !== value) });
    }
  };

  KK.setup = setup;
})();
