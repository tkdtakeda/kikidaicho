/* ── 業務ルール：期限・状態・識別・保存 ──
   画面に依存しない。ここを直せば、表・詳細・フォームの判定がそろって変わる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const R = () => KK.repo;

  const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

  const rules = {
    /** 期限間近：期限が今月末まで（期限は月末にそろうので、今月が期限の機器）。過ぎたものは期限切れ */
    isSoon: (due, today = U.today()) => !!due && due >= today && due <= U.endOfMonth(today),

    category: (a) => R().categories.get(a.categoryId) || { name: '（分類なし）', kind: 'measure', intervalMonths: 12, fields: [] },
    kind(a) { return KK.kinds.get(rules.category(a).kind) || KK.kinds.list()[0]; },

    /**
     * 見分け方：どの項目で、どの範囲の重複を調べるか。
     * { fid, label, scope: 'location'|'global'|'category'|'none', storage, none }
     * 設置先ごとの大分類で、保管庫に置く機器は分類の「保管庫での見分け方」に従う（同じ分類の中で重複不可）。
     * 保管庫での見分け方が「番号なし」の分類は、保管庫では見分けない（fid: null・必須なし・重複を調べない。台数で数える）。
     */
    idSpec(a) {
      const cat = rules.category(a);
      const idn = KK.kindFields.identity(cat.kind);
      if (idn.scope === 'location' && KK.storage?.isLoc(a.locationId)) {
        const sf = KK.storageKeyOf(cat);
        if (sf === KK.STORE_NONE) return { fid: null, label: '番号なし', scope: 'none', storage: true, none: true, kind: cat.kind };
        if (sf !== idn.id) return { fid: sf, label: KK.fieldLabel(cat, sf), scope: 'category', storage: true, kind: cat.kind };
      }
      return { fid: idn.id, label: KK.fieldLabel(cat, idn.id), scope: idn.scope, storage: false, kind: cat.kind };
    },
    /**
     * 中身（セットの中の物）の名前は親（セット）と同じ。ただし見分ける項目が「標準器名」のような名前の項目のときだけ
     * （製造番号・管理番号のような組み込みの番号は、1 個ずつ違うので引き継がない）。
     * 中身ごとに違うのは、呼び寸法・製造番号などの項目。
     */
    nameFromParent(cat, fid) {
      return !!cat?.parentCategoryId && !!fid && KK.kindFields.get(cat.kind, fid)?.builtin === false;
    },
    /** 中身を見分ける先頭の項目（呼び寸法など）：分類の項目のうち、この機器に入れる最初の数値・文字の項目 */
    contentLead(cat) {
      const viaModel = !!cat && !!KK.conform && KK.conform.usesModel(cat);
      return (cat?.fields || []).find((f) => ['number', 'text'].includes(f.type || 'text') && !(viaModel && f.place === 'model')) || null;
    },
    /** 親と同じ名前の中身だけ、名前の後ろに付ける見分け（例：「10 mm」）。呼び寸法がなければ製造番号。それ以外は '' */
    contentTail(a, sp = rules.idSpec(a)) {
      if (!sp.fid) return '';
      const cat = rules.category(a);
      const parent = a.parentId ? R().assets.get(a.parentId) : null;
      if (!parent || !rules.nameFromParent(cat, sp.fid)) return '';
      const mine = KK.util.norm(String(KK.fieldValue(a, sp.fid) || '').trim());
      if (!mine || mine !== KK.util.norm(String(KK.fieldValue(parent, sp.fid) || '').trim())) return '';
      const lead = rules.contentLead(cat);
      const raw = lead ? String(a.props?.[lead.key] ?? '').trim() : '';
      if (!raw) return String(a.serial || '').trim();
      const n = KK.num.clean(raw);
      if (n == null) return raw; // 数値でない文字はそのまま
      // 表示桁の 0（1.0000）は付けない
      return `${n.includes('.') ? n.replace(/0+$/, '').replace(/\.$/, '') : n}${lead.unit ? ' ' + lead.unit : ''}`;
    },
    /** 見分けに使う値。空なら製造番号・管理番号の順に代わりを出す。親と同じ名前の中身は、後ろに呼び寸法などを付ける。
     * 保管庫で番号なしの分類は「番号なし」（未入力ではなく、決まったとおりの状態） */
    identity(a) {
      const sp = rules.idSpec(a);
      const base = String((sp.fid ? KK.fieldValue(a, sp.fid) : '') || KK.fieldValue(a, KK.kindFields.identity(sp.kind).id) || a.serial || a.mgmtNo || '').trim() || (sp.none ? '番号なし' : '（番号なし）');
      const tail = rules.contentTail(a, sp);
      return tail ? `${base} ${tail}` : base;
    },
    /** 見分け方の項目が空か（標準器名の未入力など）。保管庫で別の項目で見分けている機器は対象外。名前を親から引き継ぐ中身は空でよい */
    missingIdentity(a) {
      if (a.state === 'retired') return false;
      const sp = rules.idSpec(a);
      if (sp.none) return false;
      if (a.parentId && rules.nameFromParent(rules.category(a), sp.fid)) return false;
      return !String(KK.fieldValue(a, sp.fid) || '').trim();
    },
    /**
     * 同じ範囲で重なる機器（廃棄済みは対象外）。
     * セットと中身は同じ名前でよいので、同じ名前の「セット・同じセットの中身」とは重ならないものとして数える
     */
    identityDuplicate(input, selfId) {
      const sp = rules.idSpec(input);
      if (!sp.fid) return null;
      const v = KK.util.norm(String(KK.fieldValue(input, sp.fid) || '').trim());
      if (!v) return null;
      const parent = input.parentId ? R().assets.get(input.parentId) : null;
      const sameName = !!parent && rules.nameFromParent(rules.category(input), sp.fid)
        && KK.util.norm(String(KK.fieldValue(parent, sp.fid) || '').trim()) === v;
      const sameSet = (a) => (selfId && a.parentId === selfId && rules.nameFromParent(rules.category(a), sp.fid))
        || (sameName && (a.id === parent.id || (a.parentId === parent.id && rules.nameFromParent(rules.category(a), sp.fid))));
      return R().assets.list().find((a) => {
        if (a.id === selfId || a.state === 'retired') return false;
        if (sameSet(a)) return false;
        if (KK.util.norm(String(KK.fieldValue(a, sp.fid) || '').trim()) !== v) return false;
        if (sp.scope === 'category') return a.categoryId === input.categoryId && rules.idSpec(a).fid === sp.fid;
        if (rules.category(a).kind !== sp.kind) return false;
        if (sp.scope === 'location') return a.locationId === input.locationId && rules.idSpec(a).fid === sp.fid;
        return true;
      }) || null;
    },
    /** 次の番号の候補を探す範囲の値（同じ大分類・同じ範囲。廃棄を除く） */
    identityPeers(input, selfId) {
      const sp = rules.idSpec(input);
      if (!sp.fid) return [];
      return R().assets.list().filter((a) => a.id !== selfId && a.state !== 'retired' && rules.category(a).kind === sp.kind &&
        (sp.scope === 'global' || (sp.scope === 'category' ? a.categoryId === input.categoryId : a.locationId === input.locationId)))
        .map((a) => String(KK.fieldValue(a, sp.fid) || '')).filter(Boolean);
    },
    compareIdentity: (a, b) => collator.compare(rules.identity(a), rules.identity(b)),

    /** 単位と最小表示量。機器で上書きしていなければ分類の値。inherited はどちらが分類由来か */
    resolution(a) {
      const r = KK.inherit.resolution(a); const u = KK.inherit.unit(a);
      return { resolution: r.value, unit: u.value, inheritedRes: r.source !== 'asset', inheritedUnit: u.source !== 'asset', resSource: r.source, unitSource: u.source };
    },
    /** 測定値の小数の桁数（最小表示量から）。決まっていなければ null */
    digits(a) { return KK.num.digitsOf(rules.resolution(a).resolution); },
    /** 「0.001 mm」のような表示 */
    resolutionText(a) {
      const r = rules.resolution(a);
      if (!r.resolution || KK.num.isRaw(r.resolution)) return KK.num.RAW_LABEL;
      return `${r.resolution}${r.unit ? ' ' + r.unit : ''}`;
    },

    interval(a) { return Number(a.intervalMonths) > 0 ? Number(a.intervalMonths) : Number(rules.category(a).intervalMonths) || 12; },

    /** 校正日：未入力の子は親の校正日を引き継ぐ */
    calDate(a) {
      if (a.lastCalDate) return a.lastCalDate;
      const p = a.parentId && R().assets.get(a.parentId);
      return p ? rules.calDate(p) : '';
    },
    isCalInherited: (a) => !a.lastCalDate && !!rules.calDate(a),
    /** 校正日と周期から次回期限を出す。期限はその月の末日にそろえる（2027-11-10 → 2027-11-30） */
    dueFrom(calDate, months) { return calDate ? U.endOfMonth(U.addMonths(calDate, months)) : ''; },
    dueDate(a) { return rules.dueFrom(rules.calDate(a), rules.interval(a)); },

    /** 個体単体の状態 */
    status(a, today = U.today()) {
      if (a.state === 'retired') return { key: 'retired', label: '廃棄', icon: 'fa-ban', cls: 'muted', rank: 0 };
      if (a.state === 'stored') return { key: 'stored', label: '保管中', icon: 'fa-box-archive', cls: 'muted', rank: 1 };
      if (a.state === 'out') {
        // 戻る予定を過ぎたら目立たせる（問い合わせのきっかけ）。絞り込みの鍵は 'out' のまま
        const late = a.out?.returnDue && a.out.returnDue < today ? U.daysBetween(a.out.returnDue, today) : 0;
        if (late) return { key: 'out', late, label: `戻り予定超過 ${late}日${a.out.dest ? `（${a.out.dest}）` : ''}`, icon: 'fa-truck-fast', cls: 'warn', rank: 3 };
        return { key: 'out', label: a.out?.dest ? `外部（${a.out.dest}）` : '外部に出している', icon: 'fa-truck-fast', cls: 'muted', rank: 1 };
      }
      // 手で止めたもの。使用中でも、最新の校正が不合格なら使用停止（処置で条件つき使用にするか、合格を記録するまで）
      if (a.state === 'stopped' || KK.nonconform.stopped(a)) return { key: 'stopped', label: '使用停止', icon: 'fa-hand', cls: 'danger', rank: 5 };
      return rules.dueStatus(a, today);
    },
    /** 期限だけで見た状態（保管中でも、使い始めたらどうなるかを示すときに使う） */
    dueStatus(a, today = U.today()) {
      const due = rules.dueDate(a);
      if (!due) return { key: 'nocal', label: '校正日なし', icon: 'fa-circle-question', cls: 'warn', rank: 3.5 };
      const days = U.daysBetween(today, due);
      if (days < 0) return { key: 'overdue', label: `期限切れ ${-days}日`, icon: 'fa-circle-exclamation', cls: 'danger', rank: 4, days };
      if (rules.isSoon(due, today)) return { key: 'soon', label: days === 0 ? '今日まで' : `今月末まで あと${days}日`, icon: 'fa-clock', cls: 'warn', rank: 3, days };
      return { key: 'ok', label: '有効', icon: 'fa-circle-check', cls: 'ok', rank: 2, days };
    },
    /** 親は自分と子孫（廃棄を除く）のうち最も悪い状態を示す */
    rollup(a, today) {
      const own = rules.status(a, today);
      if (own.key === 'retired') return own;
      const all = [own, ...R().assets.descendants(a.id).filter((d) => d.state !== 'retired').map((d) => rules.status(d, today))];
      const worst = all.reduce((w, s) => (s.rank > w.rank ? s : w));
      return worst === own ? own : { ...worst, viaChild: true };
    },

    statusFilters: [
      { id: 'all', label: 'すべて', icon: 'fa-layer-group', cls: '' },
      { id: 'stopped', label: '使用停止', icon: 'fa-hand', cls: 'danger' },
      { id: 'overdue', label: '期限切れ', icon: 'fa-circle-exclamation', cls: 'danger' },
      { id: 'soon', label: '期限間近', icon: 'fa-clock', cls: 'warn' },
      { id: 'nocal', label: '校正日なし', icon: 'fa-circle-question', cls: 'warn' },
      { id: 'ok', label: '有効', icon: 'fa-circle-check', cls: 'ok' },
      { id: 'stored', label: '保管中', icon: 'fa-box-archive', cls: 'muted' },
      { id: 'out', label: '外部に出している', icon: 'fa-truck-fast', cls: 'muted' },
      { id: 'outlate', label: '戻り予定を過ぎた', icon: 'fa-truck-fast', cls: 'warn', flag: true },
      { id: 'calresult', label: '校正結果 未記録', icon: 'fa-file-circle-exclamation', cls: 'warn', flag: true },
      { id: 'calfail', label: '不合格 対応中', icon: 'fa-circle-xmark', cls: 'danger', flag: true },
      { id: 'limited', label: '条件つき使用', icon: 'fa-ruler-horizontal', cls: 'warn', flag: true },
      { id: 'noident', label: '見分ける項目 未入力', icon: 'fa-id-card', cls: 'warn', flag: true }
    ],

    /** 入力の検査。{ field: メッセージ } を返す（空なら合格） */
    validate(input, selfId) {
      const err = {};
      const cat = R().categories.get(input.categoryId);
      if (!cat) err.categoryId = '分類を選んでください';
      if (!input.locationId) err.locationId = '設置先を選んでください';
      const sp = cat ? rules.idSpec(input) : null;
      const idErr = sp?.fid ? KK.fieldErrKey(sp.fid) : '';
      // 中身の名前は空でよい（保存のときに親（セット）の名前を入れる）
      const fromParent = !!sp && !!input.parentId && rules.nameFromParent(cat, sp.fid);
      // 保管庫で番号なしの分類は、見分ける項目を求めない
      if (sp?.fid && !fromParent && !String(KK.fieldValue(input, sp.fid) || '').trim()) err[idErr] = `${sp.storage ? '保管庫では' : ''}${sp.label}で見分けるため必須です`;
      // 書式：英数字の項目にかな・漢字が入っていないか
      if (cat) KK.kindFields.list(cat.kind).forEach((f) => {
        if (f.format !== 'alnum' || !KK.useField(cat, f.id)) return;
        const msg = KK.alnumError(KK.fieldValue(input, f.id));
        if (msg && !err[KK.fieldErrKey(f.id)]) err[KK.fieldErrKey(f.id)] = msg;
      });
      if (input.lastCalDate && !U.isValidDate(input.lastCalDate)) err.lastCalDate = '日付が正しくありません';
      else if (input.lastCalDate && input.lastCalDate > U.today()) err.lastCalDate = '未来の日付は入力できません';
      if (input.intervalMonths !== '' && input.intervalMonths != null && !(Number(input.intervalMonths) > 0)) err.intervalMonths = '1 以上の月数を入力してください';
      if (input.resolution && KK.num.parseRes(input.resolution) === null) err.resolution = '0.001 のような正の数か「入力値のまま」で入力してください';

      // 見分け方の重複（廃棄済みは対象外）
      if (sp?.fid && input.state !== 'retired' && !err[idErr]) {
        const dup = rules.identityDuplicate(input, selfId);
        if (dup) {
          const v = String(KK.fieldValue(input, sp.fid)).trim();
          err[idErr] = sp.scope === 'location' ? `${R().locations.path(input.locationId)} に${sp.label}「${v}」は既にあります`
            : `${sp.label}「${v}」は既に登録されています（${R().locations.path(dup.locationId)}）`;
        }
      }
      // 親にする分類が決まっている分類（例：ブロックゲージはブロックゲージセットの中）は、その分類の親が必須
      if (cat?.parentCategoryId) {
        const pc = R().categories.get(cat.parentCategoryId);
        const p = input.parentId && R().assets.get(input.parentId);
        if (pc && !p) err.parentId = `${cat.name}は${pc.name}の中に入れます。親（${pc.name}）を選んでください`;
        else if (pc && p.categoryId !== pc.id) err.parentId = `親は${pc.name}から選んでください`;
        if (err.parentId) delete err.locationId; // 設置先は親で決まるので、親の欄だけを指す
      }
      // 親：自分自身や自分の子孫は親にできない
      if (input.parentId && selfId) {
        if (input.parentId === selfId || R().assets.descendants(selfId).some((d) => d.id === input.parentId)) err.parentId = '自分自身や自分の構成の中は親にできません';
      }
      Object.assign(err, KK.trace ? KK.trace.validate(input, selfId) : {});
      KK.catFields(cat).forEach((f) => {
        const v = input.props?.[f.key];
        if (f.required && (v === '' || v == null) && !KK.inherit.prop({ props: {}, modelId: input.modelId }, f.key).value) err['prop:' + f.key] = '必須です';
        const msg = KK.fieldTypes.get(f.type)?.validate?.(v ?? '', f);
        if (msg && !err['prop:' + f.key]) err['prop:' + f.key] = msg;
      });
      return err;
    }
  };

  // ── 保存の手続き：変更内容から記録を作り、まとめて書き込む ──
  const ev = (assetId, type, date, text, extra = {}) => ({ id: U.uid('e'), assetId, type, date, text, createdAt: U.nowIso(), ...extra });

  KK.eventTypes = KK.createRegistry('eventTypes');
  [
    { id: 'register', label: '登録', icon: 'fa-plus' },
    { id: 'calibration', label: '校正', icon: 'fa-check-double' },
    { id: 'move', label: '移動', icon: 'fa-truck-arrow-right' },
    { id: 'state', label: '状態変更', icon: 'fa-arrows-rotate' },
    { id: 'edit', label: '変更', icon: 'fa-pen' },
    { id: 'note', label: 'メモ', icon: 'fa-note-sticky' }
  ].forEach((t, i) => KK.eventTypes.register({ ...t, order: i }));

  KK.assetService = {
    /** 新規・更新の保存。input はフォームの値。保存後の個体を返す */
    async save(input, selfId) {
      const repo = R();
      const before = selfId ? repo.assets.get(selfId) : null;
      const today = U.today();
      const parent = input.parentId ? repo.assets.get(input.parentId) : null;
      const keep = (k, conv, empty) => (input[k] === undefined ? (before?.[k] ?? empty) : conv(input[k]));
      const a = {
        ...(before || { id: U.uid('a'), createdAt: U.nowIso() }),
        categoryId: input.categoryId,
        locationId: parent ? parent.locationId : input.locationId,
        parentId: input.parentId || null,
        // 番号：フォームが送らなかった（大分類・分類で使わない）ときは元の値を保つ
        mgmtNo: keep('mgmtNo', (v) => (v || '').trim(), ''),
        serial: keep('serial', (v) => (v || '').trim(), ''),
        // 型式・会社・校正区分：null は引き継ぎ（型式・親・分類）。フォームが送らなかった項目は元の値を保つ
        model: keep('model', (v) => (v || '').trim(), ''),
        maker: keep('maker', (v) => (v || '').trim(), ''),
        modelId: keep('modelId', (v) => v || null, null),
        makerId: keep('makerId', (v) => v || null, null),
        calibratorId: keep('calibratorId', (v) => v || null, null),
        calType: keep('calType', (v) => v || null, null),
        range: keep('range', (r) => (r && (KK.num.clean(r.min) || KK.num.clean(r.max)) ? { min: KK.num.clean(r.min) || '', max: KK.num.clean(r.max) || '', unit: r.unit ?? null } : null), null),
        lastCalDate: input.lastCalDate || '',
        intervalMonths: input.intervalMonths === '' || input.intervalMonths == null ? null : Number(input.intervalMonths),
        // 単位・最小表示量：null は分類に従う。最小表示量の 'raw' は引き継がず入力値のまま（'' の単位は「単位なし」を選んだ状態）
        unit: input.unit === undefined ? (before?.unit ?? null) : (input.unit === '__inherit' ? null : input.unit),
        resolution: input.resolution === undefined ? (before?.resolution ?? null) : (KK.num.parseRes(input.resolution) || null),
        // 保管庫に置く機器は保管中（廃棄は除く）
        state: KK.storage?.isLoc(parent ? parent.locationId : input.locationId) && (input.state || 'active') === 'active' ? 'stored' : (input.state || 'active'),
        note: (input.note || '').trim(),
        // 使わなくなった項目の値は残す（項目を戻したときに見えるように）
        props: { ...(before?.props || {}), ...(input.props || {}) },
        sample: before ? before.sample : !!input.sample,
        updatedAt: U.nowIso()
      };
      // 中身の名前が空なら、親（セット）の名前を入れる（すでに名前があるものは変えない）
      if (parent) {
        const sp = rules.idSpec(a);
        if (sp.fid && rules.nameFromParent(rules.category(a), sp.fid) && !String(KK.fieldValue(a, sp.fid) || '').trim()) {
          Object.assign(a, KK.withFieldValue(a, sp.fid, String(KK.fieldValue(parent, sp.fid) || '').trim()));
        }
      }
      // 英数字の項目：全角を半角にそろえる
      KK.kindFields.list(rules.category(a).kind).forEach((f) => {
        if (f.format !== 'alnum') return;
        const v = KK.fieldValue(a, f.id);
        if (v) Object.assign(a, KK.withFieldValue(a, f.id, KK.toAlnum(v)));
      });
      const ops = [repo.put('assets', a)];
      const locName = (id) => repo.locations.path(id);
      if (!before) {
        ops.push(repo.put('events', ev(a.id, 'register', today, `${locName(a.locationId)} に登録`, { sample: a.sample })));
        if (a.lastCalDate) ops.push(repo.put('events', ev(a.id, 'calibration', a.lastCalDate, '台帳登録時の前回校正日', { sample: a.sample, source: 'ledger', ...KK.trace.stamp(input.calStandards) })));
      } else {
        if (before.locationId !== a.locationId) {
          ops.push(repo.put('events', ev(a.id, 'move', today, `${locName(before.locationId)} → ${locName(a.locationId)}`)));
          // 構成の子は一緒に持ち運ぶので、設置先をそろえる
          repo.assets.descendants(a.id).forEach((d) => {
            if (d.locationId === a.locationId) return;
            ops.push(repo.put('assets', { ...d, locationId: a.locationId, updatedAt: U.nowIso() }));
            ops.push(repo.put('events', ev(d.id, 'move', today, `親と一緒に ${locName(d.locationId)} → ${locName(a.locationId)}`)));
          });
        }
        if ((before.parentId || null) !== a.parentId) {
          const pName = (id) => { const p = id && repo.assets.get(id); return p ? `${rules.category(p).name} ${rules.identity(p)}` : 'なし'; };
          ops.push(repo.put('events', ev(a.id, 'edit', today, `構成の親：${pName(before.parentId)} → ${pName(a.parentId)}`)));
        }
        if (before.lastCalDate !== a.lastCalDate && a.lastCalDate) {
          ops.push(repo.put('events', ev(a.id, 'calibration', a.lastCalDate, '台帳で前回校正日を更新', { source: 'ledger', ...KK.trace.stamp(input.calStandards) })));
        } else if (a.lastCalDate && input.calStandards !== undefined) {
          // 校正日は同じで、使った標準器だけを直した
          const cur = KK.trace.currentCalEvent(before);
          const stamp = KK.trace.stamp(input.calStandards);
          const same = JSON.stringify(cur?.standards || []) === JSON.stringify(stamp.standards);
          if (!same) {
            ops.push(repo.put('events', cur ? { ...cur, ...stamp, editedAt: U.nowIso() }
              : ev(a.id, 'calibration', a.lastCalDate, '台帳で使用した標準器を記録', { source: 'ledger', ...stamp })));
          }
        }
        if (before.state !== a.state) {
          ops.push(repo.put('events', ev(a.id, 'state', today, `${KK.assetStates[before.state]?.label} → ${KK.assetStates[a.state]?.label}`)));
        }
      }
      await repo.commit(ops, 'assets');
      return a;
    },

    /** 状態だけを変える（廃棄・保管・使用中に戻す）。子も同じ状態にするかは呼び出し側で選ぶ */
    async setState(ids, state) {
      const repo = R(); const today = U.today();
      const ops = [];
      ids.forEach((id) => {
        const a = repo.assets.get(id);
        if (!a || a.state === state) return;
        ops.push(repo.put('assets', { ...a, state, updatedAt: U.nowIso() }));
        ops.push(repo.put('events', ev(id, 'state', today, `${KK.assetStates[a.state]?.label} → ${KK.assetStates[state]?.label}`)));
      });
      if (ops.length) await repo.commit(ops, 'assets');
    },

    /** 個体と構成の子孫を削除し、取り消し用の写しを返す */
    remove(id) {
      const repo = R();
      return repo.removeAssets([id, ...repo.assets.descendants(id).map((d) => d.id)]);
    }
  };

  KK.rules = rules;
})();
