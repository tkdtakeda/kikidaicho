/* ── データの移し替え（起動時に 1 回） ──
   版を上げるときは、ここに手順を足す。終わった版は meta の schemaVersion に記録する。 */
(function () {
  'use strict';
  const KK = window.KK;

  const steps = [
    {
      version: 2,
      label: '単位と最小表示量を分類・個体の正式な項目にする',
      async run() {
        const repo = KK.repo;
        const ops = [];
        const isResField = (f) => f.type === 'number' && (f.key === 'resolution' || /最小表示量|目量/.test(f.label || ''));
        repo.categories.list().forEach((c) => {
          if (c.unit !== undefined) return;
          const def = KK.defaultCategories.find((d) => d.id === c.id);
          const old = (c.fields || []).find(isResField);
          const assets = repo.assets.list().filter((a) => a.categoryId === c.id);
          // 分類の既定：既定の分類ならその値、そうでなければ旧項目で最も多い値
          let resolution = def?.resolution || '';
          if (old && !def) {
            const count = new Map();
            assets.forEach((a) => { const v = KK.num.clean(a.props?.[old.key]); if (v) count.set(v, (count.get(v) || 0) + 1); });
            resolution = [...count].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
          }
          const unit = def ? def.unit : (old?.unit ?? '');
          const fields = (c.fields || []).filter((f) => f !== old).map((f) => (f.type === 'number' && f.digits === undefined ? { ...f, digits: '' } : f));
          ops.push(repo.put('categories', { ...c, unit, resolution, fields }));
          // 分類の既定と違う値は、個体の上書きにする
          if (old) {
            assets.forEach((a) => {
              const v = KK.num.clean(a.props?.[old.key]);
              if (v && v !== resolution && a.resolution == null) ops.push(repo.put('assets', { ...a, resolution: v }));
            });
          }
        });
        if (ops.length) await repo.commit(ops, 'migrate');
        const used = [];
        repo.categories.list().forEach((c) => { used.push(c.unit || ''); (c.fields || []).forEach((f) => f.type === 'number' && used.push(f.unit || '')); });
        await KK.units.ensure(used);
        return ops.length;
      }
    },
    {
      version: 3,
      label: 'メーカーと型式を会社・型式の台帳に移し、測定範囲を数値にする',
      async run() {
        const repo = KK.repo; const U = KK.util; const D = KK.directory;
        const ops = [];
        const sameRange = (x, y) => (x && y && x.min === y.min && x.max === y.max && (x.unit ?? null) === (y.unit ?? null));
        // 1. 分類：校正区分の既定、文字の「測定範囲」項目を外す（値は個体から読む）
        const rangeKey = new Map();
        repo.categories.list().forEach((c) => {
          const def = KK.defaultCategories.find((d) => d.id === c.id);
          const old = (c.fields || []).find((f) => (f.type || 'text') === 'text' && (f.key === 'range' || /範囲/.test(f.label || '')));
          if (old) rangeKey.set(c.id, old.key);
          const calType = c.calType || def?.calType || (c.kind === 'measure' ? 'internal' : 'external');
          if (old || !c.calType) ops.push(repo.put('categories', { ...c, calType, fields: (c.fields || []).filter((f) => f !== old) }));
        });
        // 2. 会社：メーカーの文字から（同じ名前は 1 社に）
        const companies = new Map(repo.companies.list().map((c) => [U.norm(c.name), c.id]));
        const company = (name) => {
          const n = String(name || '').trim(); if (!n) return null;
          if (!companies.has(U.norm(n))) {
            const c = { id: U.uid('co'), name: n, short: '', phone: '', address: '', url: '', accreditation: '', note: '', contacts: [], props: {}, createdAt: U.nowIso() };
            ops.push(repo.put('companies', c)); companies.set(U.norm(n), c.id);
          }
          return companies.get(U.norm(n));
        };
        // 3. 型式：同じ分類・同じ文字・同じメーカーを 1 件に
        const models = new Map();
        repo.assets.list().forEach((a) => {
          if (a.modelId !== undefined && a.makerId !== undefined) return; // 移し替え済み
          const cat = repo.categories.get(a.categoryId);
          const makerId = company(a.maker);
          const rk = rangeKey.get(a.categoryId);
          let range = rk ? D.parseRange(a.props?.[rk]) : null;
          if (range && (range.unit === (cat?.unit ?? '') || !range.unit)) range = { ...range, unit: null };
          const next = { ...a, maker: '', makerId: null, modelId: null, range: null, calibratorId: a.calibratorId ?? null, calType: a.calType ?? null };
          if (a.model) {
            const key = `${a.categoryId}|${U.norm(a.model)}|${makerId || ''}`;
            if (!models.has(key)) {
              const m = { id: U.uid('md'), categoryId: a.categoryId, ...D.splitModel(a.model), makerId, range, unit: null, resolution: null, props: {}, note: '', sample: !!a.sample, createdAt: U.nowIso() };
              models.set(key, m); ops.push(repo.put('models', m));
            }
            const m = models.get(key);
            next.modelId = m.id; next.model = '';
            if (range && !sameRange(range, m.range)) next.range = range;
          } else {
            next.makerId = makerId;
            next.range = range;
          }
          ops.push(repo.put('assets', next));
        });
        if (ops.length) await repo.commit(ops, 'migrate');
        return ops.length;
      }
    },
    {
      version: 4,
      label: '分類の項目に「値を決める場所」を付け、共通項目と重なる項目を片付ける',
      async run() {
        const repo = KK.repo; const U = KK.util;
        const ops = []; const notes = [];
        const assetPatch = new Map(); // id → 変更後
        repo.categories.list().forEach((c) => {
          const def = KK.defaultCategories.find((d) => d.id === c.id);
          let fields = (c.fields || []).map((f) => (f.place ? f : { ...f, place: def?.fields.find((x) => x.key === f.key)?.place || 'asset' }));
          // 共通項目と同じ名前の項目：管理番号・製造番号は値を共通項目へ移して外す
          ['mgmtNo', 'serial'].forEach((bid) => {
            const name = KK.builtinFields.get(bid).label;
            const dup = fields.find((f) => U.norm(f.label) === U.norm(name));
            if (!dup) return;
            const kept = [];
            repo.assets.list().filter((a) => a.categoryId === c.id).forEach((a) => {
              const cur = assetPatch.get(a.id) || a;
              const v = String(cur.props?.[dup.key] ?? '').trim();
              if (!v) return;
              if (!cur[bid]) assetPatch.set(a.id, { ...cur, [bid]: v });
              else if (U.norm(cur[bid]) !== U.norm(v)) kept.push(`${KK.rules.identity(cur)}（${v}）`);
            });
            fields = fields.filter((f) => f !== dup);
            notes.push(`「${c.name}」の項目「${dup.label}」を共通項目の${name}にまとめました` +
              (kept.length ? `。既に${name}があり移さなかった機器：${kept.slice(0, 5).join('、')}${kept.length > 5 ? ` ほか ${kept.length - 5} 台` : ''}（元の値は機器に残っています）` : ''));
          });
          const builtins = c.builtins || (def?.builtins ? JSON.parse(JSON.stringify(def.builtins)) : {});
          ops.push(repo.put('categories', { ...c, fields, builtins }));
        });
        assetPatch.forEach((a) => ops.push(repo.put('assets', a)));
        if (ops.length) await repo.commit(ops, 'migrate');
        KK.migrate.notes.push(...notes);
        return notes.length;
      }
    },
    {
      version: 5,
      label: '保管庫を設け、分類に「保管庫での見分け方」を持たせる',
      async run() {
        const repo = KK.repo;
        const ops = [];
        // 既定の分類のうち、製造番号を持つもの（マイクロメータ・ノギス）は製造番号で見分ける。ほかは管理番号のまま
        repo.categories.list().forEach((c) => {
          if (c.storageKey !== undefined) return;
          const def = KK.defaultCategories.find((d) => d.id === c.id);
          ops.push(repo.put('categories', { ...c, storageKey: def?.storageKey || 'mgmtNo' }));
        });
        if (ops.length) await repo.commit(ops, 'migrate');
        const made = await KK.storage.ensure();
        if (made) KK.migrate.notes.push('設置先の先頭に「保管庫」を設けました。ラインに割り当てる前の機器をここに登録し、後でまとめて割り当てられます');
        return ops.length + (made ? 1 : 0);
      }
    },
    {
      version: 6,
      label: '大分類ごとの共通項目と見分け方を設ける（標準器は「標準器名」で見分ける）',
      async run() {
        const repo = KK.repo;
        if (KK.repo.settings.get('kindDefs', null)) return 0;
        const cats = repo.categories.list();
        const kindOf = new Map(cats.map((c) => [c.id, c.kind]));
        const defs = {};
        KK.kinds.list().forEach((k) => {
          const d = JSON.parse(JSON.stringify(KK.kindFields.DEFAULTS[k.id] || KK.kindFields.DEFAULTS.measure));
          const assets = repo.assets.list().filter((a) => kindOf.get(a.categoryId) === k.id);
          // 既定で持たない番号でも、値が入っている機器があれば残す（隠さない）
          ['mgmtNo', 'serial'].forEach((id, i) => {
            if (!d.fields.some((f) => f.id === id) && assets.some((a) => a[id])) d.fields.splice(i, 0, { id, builtin: true, format: 'alnum' });
          });
          // 測定機器・試験機器は、これまでの分類の識別キー（多い方）を引き継ぐ。標準器は標準器名にする
          if (k.id !== 'standard') {
            const ks = cats.filter((c) => c.kind === k.id).map((c) => c.identityKey).filter(Boolean);
            const serial = ks.filter((x) => x === 'serial').length; const loc = ks.filter((x) => x === 'locationNo').length;
            if (serial > loc) { d.identity = 'serial'; d.scope = 'global'; }
            else if (loc > serial) { d.identity = 'mgmtNo'; d.scope = 'location'; if (!d.fields.some((f) => f.id === 'mgmtNo')) d.fields.unshift({ id: 'mgmtNo', builtin: true, format: 'alnum' }); }
          }
          defs[k.id] = d;
        });
        await KK.kindFields.load(defs);
        // 分類の識別キーは使わなくなった（大分類で決める）
        const ops = cats.filter((c) => 'identityKey' in c).map((c) => { const x = { ...c }; delete x.identityKey; return repo.put('categories', x); });
        if (ops.length) await repo.commit(ops, 'migrate');
        const missing = repo.assets.list().filter((a) => kindOf.get(a.categoryId) === 'standard' && a.state !== 'retired' && !a.props?.stdName).length;
        KK.migrate.notes.push('大分類ごとに共通項目と見分け方を設けました（分類と型式 › 大分類の「見分け方」）。標準器は「標準器名」で見分けます' +
          (missing ? `。標準器名が未入力の標準器が ${missing} 台あります。表の「標準器名 未入力」で絞り込み、編集で入れてください（それまでは製造番号を表示します）` : ''));
        return 1;
      }
    },
    {
      version: 7,
      label: '分類ごとの表示名をやめ、表示名を大分類の 1 か所にまとめる',
      async run() {
        const repo = KK.repo;
        const renamed = [];
        const ops = repo.categories.list().filter((c) => Object.values(c.builtins || {}).some((b) => b && 'label' in b)).map((c) => {
          const builtins = {};
          Object.entries(c.builtins).forEach(([id, b]) => {
            const { label, ...rest } = b || {};
            if (label) renamed.push(`${c.name}：${label}`);
            if (Object.keys(rest).length) builtins[id] = rest;
          });
          return repo.put('categories', { ...c, builtins });
        });
        if (ops.length) await repo.commit(ops, 'migrate');
        if (renamed.length) KK.migrate.notes.push(`分類ごとの表示名をやめました（${renamed.join('、')}）。名前を変えるときは「分類と型式」で項目の名前を変えてください（大分類のすべての分類に効きます）`);
        return ops.length;
      }
    },
    {
      version: 8,
      label: '分類の最小表示量の空欄を「入力値のまま」にする（動きは同じ。決めたことを画面に出すため）',
      async run() {
        const repo = KK.repo;
        const ops = repo.categories.list().filter((c) => !c.resolution).map((c) => repo.put('categories', { ...c, resolution: KK.num.RAW }));
        if (ops.length) await repo.commit(ops, 'migrate');
        return ops.length;
      }
    },
    {
      version: 9,
      label: '型式の値は型式の表だけで決める（機器が型式と同じ値を持っているだけのものは整理する）',
      async run() {
        const repo = KK.repo;
        // 既定の「ブロックゲージ」（セットの中の 1 個ずつ）は型式を使わない：型式を選んだ機器が無いときだけ切り替える
        const gb = repo.categories.get('cat-gb');
        if (gb && gb.builtins?.model === undefined && !repo.assets.list().some((a) => a.categoryId === gb.id && a.modelId)) {
          await repo.commit([repo.put('categories', { ...gb, builtins: { ...(gb.builtins || {}), model: { use: false } } })], 'migrate');
          KK.migrate.notes.push('「ブロックゲージ」（セットの中の 1 個ずつ）は型式を使わないようにしました。型式はセットの側で選びます');
        }
        const ops = KK.conform.redundantOps();
        if (ops.length) await repo.commit(ops, 'migrate');
        // 型式と違う値・型式のない機器は勝手に直さず、知らせる（分類と型式の画面に一覧が出る）
        const cats = repo.categories.list().map((c) => ({ c, n: KK.conform.count(c.id) })).filter((x) => x.n);
        if (cats.length) {
          KK.migrate.notes.push(`型式の値は「分類と型式」の型式の表で決めるようにしました。型式と違う値・型式のない機器が ${cats.map((x) => `${x.c.name} ${x.n} 台`).join('、')} あります。` +
            '今の値のまま表示しています。「分類と型式」の各分類の上に出る一覧で直してください');
        }
        return ops.length + cats.length;
      }
    },
    {
      version: 10,
      label: '既定の「ブロックゲージ」は「ブロックゲージセット」の中に入れる（親のないゲージは登録できないようにする）',
      async run() {
        const repo = KK.repo;
        const gb = repo.categories.get('cat-gb'); const set = repo.categories.get('cat-gbset');
        if (!gb || !set || gb.parentCategoryId !== undefined) return 0;
        await repo.commit([repo.put('categories', { ...gb, parentCategoryId: set.id })], 'migrate');
        const n = KK.setup.orphanCount(gb.id);
        KK.migrate.notes.push(`「${gb.name}」は「${set.name}」の中に入れるようにしました（親のないゲージは登録できません）。` +
          (n ? `親（${set.name}）が選ばれていないゲージが ${n} 台あります。編集で親を選んでください` : ''));
        return 1;
      }
    },
    {
      version: 11,
      label: '校正の測定値・合格基準・使用停止・標準器の印を 1 つの形にそろえる',
      run: () => KK.migrateMeasure.run()
    }
  ];

  KK.migrate = {
    notes: [], // 移し替えで利用者に知らせること
    async run() {
      const cur = KK.repo.settings.get('schemaVersion', 1);
      const done = [];
      for (const s of steps.filter((x) => x.version > cur).sort((a, b) => a.version - b.version)) {
        const n = await s.run();
        await KK.repo.settings.set('schemaVersion', s.version);
        if (n) done.push(s.label);
      }
      return done;
    },
    latest: () => Math.max(...steps.map((s) => s.version))
  };
})();
