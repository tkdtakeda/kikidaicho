/* ── ラインの校正（設備＝ライン単位でまとめて行う社内校正の 1 回分） ──
   対象：そのラインに置いてある、社内校正の機器（廃棄・保管中・外部に出している物、構成の子、外部校正の機器は対象外）。
   保管庫はラインではないので、ここでは扱わない（保管庫の機器は外部校正だけ）。
   1 回分（calruns）は、見出しの項目（実施者・承認者・温度など）と、機器ごとの入力の下書き・完了を持つ。
   機器を「完了」すると、その機器の校正の記録（events, source: 'run'）を作り、前回校正日を進める（不合格なら進めない）。
   全台が完了した日（機器ごとの校正日のうち最も遅い日）がラインの校正完了日。機器ごとの校正日が違えば備考に出す。
   画面に依存しない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;
  const R = () => KK.rules;
  const S = () => KK.calSpec;
  const T = () => KK.trace;

  const DEFAULT_HEADER = [
    { id: 'by', label: '実施者', unit: '' },
    { id: 'approver', label: '承認者', unit: '' },
    { id: 'temp', label: '温度', unit: '℃' }
  ];
  /** 次の回へ引き継ぐ見出し（温度はその日ごとなので引き継がない） */
  const CARRY = ['by', 'approver'];

  const assetLabel = (a) => `${R().category(a).name} ${R().identity(a)}`;

  const run = {
    DEFAULT_HEADER,

    // ── 見出しの項目 ──
    headerFields: () => repo().settings.get('calHeaderFields', DEFAULT_HEADER.map((x) => ({ ...x }))),
    async addHeaderField(label, unit = '') {
      const name = String(label || '').trim();
      if (!name) throw new Error('項目名を入れてください');
      const list = run.headerFields();
      if (list.some((f) => U.norm(f.label) === U.norm(name))) throw new Error(`「${name}」は既にあります`);
      const next = [...list, { id: U.uid('h'), label: name, unit: String(unit || '').trim() }];
      await repo().settings.set('calHeaderFields', next);
      return () => repo().settings.set('calHeaderFields', list);
    },
    async removeHeaderField(id) {
      const list = run.headerFields();
      const used = repo().calruns.list().some((r) => String(r.header?.[id] ?? '').trim());
      if (used) throw new Error('入力済みの回があるため消せません');
      await repo().settings.set('calHeaderFields', list.filter((f) => f.id !== id));
      return () => repo().settings.set('calHeaderFields', list);
    },

    // ── 対象 ──
    /** ラインの対象と、対象外の機器（理由つき） */
    targets(locId) {
      const list = []; const skipped = [];
      if (!locId || KK.storage.isLoc(locId)) return { list, skipped };
      repo().assets.list().filter((a) => a.locationId === locId && !a.parentId && a.state !== 'retired').forEach((a) => {
        const why = a.state === 'out' ? '外部に出しています' : a.state === 'stored' ? '保管中' : a.state === 'stopped' ? '使用停止中'
          : KK.inherit.calType(a).value !== 'internal' ? '外部校正の機器' : '';
        (why ? skipped : list).push(why ? { asset: a, reason: why } : a);
      });
      list.sort(R().compareIdentity);
      return { list, skipped };
    },
    /** 社内校正の対象がある設置先（保管庫を除く）。ラインの一覧 */
    lines() {
      const ids = new Set(repo().assets.list().filter((a) => !a.parentId && a.state === 'active' && !KK.storage.isIn(a) && KK.inherit.calType(a).value === 'internal').map((a) => a.locationId));
      return repo().locations.list().filter((l) => ids.has(l.id));
    },
    /** 進行中の回（1 ラインに 1 つ） */
    current: (locId) => repo().calruns.forLocation(locId).find((r) => r.status !== 'done') || null,
    /** 最後に終わった回 */
    lastDone: (locId) => repo().calruns.forLocation(locId).filter((r) => r.status === 'done').sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || ''))[0] || null,

    /** ラインの期限：対象の機器のうち最も早い次回期限（月末）。{ due, days, n（その期限の台数）} 校正日の無い機器は数えない */
    lineDue(locId, today = U.today()) {
      const dues = run.targets(locId).list.map((a) => R().dueDate(a)).filter(Boolean).sort();
      if (!dues.length) return null;
      return { due: dues[0], days: U.daysBetween(today, dues[0]), n: dues.filter((d) => d === dues[0]).length };
    },

    /** 始める（進行中があればそれを返す）。実施者・承認者は前の回から引き継ぐ */
    async start(locId) {
      if (KK.storage.isLoc(locId)) throw new Error('保管庫の機器は社内校正の対象外です（外部校正だけ）');
      const cur = run.current(locId); if (cur) return cur;
      if (!run.targets(locId).list.length) throw new Error('このラインに社内校正の機器がありません');
      const prev = repo().calruns.forLocation(locId)[0];
      const header = {}; CARRY.forEach((k) => { if (prev?.header?.[k]) header[k] = prev.header[k]; });
      const r = { id: U.uid('cr'), locationId: locId, status: 'open', date: U.today(), header, entries: {}, createdAt: U.nowIso(), completedDate: '', sample: false };
      await repo().calruns.save(r);
      return r;
    },
    /** 回を保存（下書き） */
    save: (r) => repo().calruns.save({ ...r, updatedAt: U.nowIso() }),
    /** 回を取りやめる（完了した機器があるときはできない）。取り消し用の関数を返す */
    async discard(runId) {
      const r = repo().calruns.get(runId); if (!r) throw new Error('見つかりません');
      if (Object.values(r.entries || {}).some((e) => e.status === 'done')) throw new Error('完了した機器があるため取りやめられません');
      await repo().commit([repo().del('calruns', r.id)], 'calruns');
      return () => repo().calruns.save(r);
    },

    /** 機器の入力。無ければ校正内容から作る（回数は項目の初期の回数） */
    entryOf(r, a) {
      const cur = r.entries?.[a.id];
      const items = S().of(a).items;
      const e = cur ? JSON.parse(JSON.stringify(cur)) : { status: 'todo', date: '', values: {}, note: '' };
      items.forEach((it) => {
        const v = e.values[it.id] || (e.values[it.id] = { values: [], mark: '', stds: [] });
        if (it.kind !== 'judge' && !v.values.length) v.values = Array.from({ length: Math.max(1, Number(it.reps) || 1) }, () => '');
        if (!v.stds) v.stds = [];
      });
      return e;
    },
    /** 機器の校正日（入れていなければ回の既定の日） */
    dateOf: (r, e) => (e && e.date) || r.date,
    /** 機器を測ったときの温度（入れていなければ回の見出しの温度）。日をまたいで校正したとき、機器ごとに残すため */
    tempOf: (r, e) => String(e?.temp ?? '').trim() || String(r.header?.temp ?? '').trim(),
    /** 温度を記録するか（見出しの項目から「温度」を外していれば求めない） */
    needsTemp: () => run.headerFields().some((f) => f.id === 'temp'),

    /** 状態：todo 未／draft 入力中／done 完了 */
    stateOf(r, a) {
      const e = r.entries?.[a.id];
      if (!e) return 'todo';
      if (e.status === 'done') return 'done';
      const touched = Object.values(e.values || {}).some((v) => v.mark || (v.values || []).some((x) => String(x).trim()) || (v.stds || []).length);
      return touched || e.note ? 'draft' : 'todo';
    },
    progress(r) {
      const { list } = run.targets(r.locationId);
      const done = list.filter((a) => r.entries?.[a.id]?.status === 'done').length;
      return { done, total: list.length, list };
    },

    // ── 標準器 ──
    /**
     * 標準器の候補：{ asset, source, label, reason }（reason が空なら選べる）。
     * 標準器（大分類「標準器」）と、ラインにある測定機器（保管庫の物は出さない）。項目に分類の手がかりがあれば、その分類を先に並べる。
     */
    stdCandidates(item, date, selfId, source = '') {
      const want = source || item?.std?.source || 'standard';
      const banned = new Set([selfId, ...(selfId ? repo().assets.descendants(selfId).map((d) => d.id) : [])]);
      const ok = (a) => !banned.has(a.id) && a.state !== 'retired' && (want === 'measure' ? T().isMeasureStandard(a) : T().isStandard(a));
      const cat = item?.std?.categoryId;
      // 測定機器を標準器にするときは、同じラインにある物を先に（手元にあって使いやすい）
      const myLoc = selfId ? repo().assets.get(selfId)?.locationId : '';
      return repo().assets.list().filter(ok).map((a) => ({ asset: a, source: want, label: T().label(a), reason: T().unusableReason(a, date), hit: !!cat && a.categoryId === cat, near: want === 'measure' && !!myLoc && a.locationId === myLoc }))
        .sort((x, y) => (y.hit - x.hit) || (!!x.reason - !!y.reason) || (y.near - x.near) || x.label.localeCompare(y.label, 'ja', { numeric: true }));
    },
    /** 標準器の検査：点ごとに選んだ物が、その校正日に使えるか。{ itemId: 理由 } */
    stdErrors(r, a, e) {
      const date = run.dateOf(r, e); const out = {};
      S().of(a).items.forEach((it) => {
        const bad = (e.values[it.id]?.stds || []).map((id) => repo().assets.get(id)).map((s) => s ? (T().unusableReason(s, date) && `${T().label(s)}：${T().unusableReason(s, date)}`) : '削除された標準器').filter(Boolean);
        if (bad.length) out[it.id] = bad.join('／');
      });
      return out;
    },
    /** 同じ項目で前に使った標準器（この回のほかの機器 → この型式の前回の記録）。使えるものだけ */
    suggestStds(r, a, item) {
      const date = run.dateOf(r, r.entries?.[a.id]);
      const usable = (ids) => (ids || []).filter((id) => { const s = repo().assets.get(id); return s && !T().unusableReason(s, date); });
      for (const [id, e] of Object.entries(r.entries || {})) {
        if (id === a.id) continue;
        const ids = usable(e.values?.[item.id]?.stds); if (ids.length) return ids;
      }
      const last = T().calibrations(a).find((x) => x.source === 'run');
      const m = (last?.measurements || []).find((x) => x.itemId === item.id);
      return usable(m?.stds);
    },

    // ── 完了 ──
    /** 完了できるか。できなければ { 欄: 理由 }（date・temp・items・std:項目id・conflict） */
    check(r, a, e) {
      const err = {};
      const items = S().of(a).items;
      if (!items.length) err.items = `校正内容がありません（${S().ownerFor(a).label} で決めます）`;
      const date = run.dateOf(r, e);
      if (!U.isValidDate(date)) err.date = '校正日が正しくありません';
      else if (date > U.today()) err.date = '未来の日付は入力できません';
      if (run.needsTemp()) {
        const t = run.tempOf(r, e);
        if (!t) err.temp = '温度を入れてください'; else if (KK.num.clean(t) === null) err.temp = '温度は数値で入れてください';
      }
      const j = S().judgeAll(items, e.values, a);
      items.forEach((it) => { if (!j.per[it.id]?.result) err['item:' + it.id] = j.per[it.id]?.reason || '未入力'; });
      Object.entries(run.stdErrors(r, a, e)).forEach(([k, v]) => { err['std:' + k] = v; });
      const all = [...new Set(items.flatMap((it) => e.values[it.id]?.stds || []))];
      const c = T().conflict(all); if (c) err.conflict = c;
      return err;
    },
    /**
     * 機器を完了する：校正の記録を作り（やり直しなら置き換え）、前回校正日を進める。全台そろえば回を終える。
     * 返す値：{ event, runDone, undo }
     */
    async complete(runId, assetId, entry, { keepFail = false } = {}) {
      const r0 = repo().calruns.get(runId); const a = repo().assets.get(assetId);
      if (!r0 || !a) throw new Error('見つかりません');
      const e = entry || run.entryOf(r0, a);
      const err = run.check(r0, a, e);
      if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
      const items = S().of(a).items; const date = run.dateOf(r0, e);
      const j = S().judgeAll(items, e.values, a);
      // keepFail：不合格の機器を調整・修理して測り直した。不合格の記録は残し、合格を新しい記録として足す
      const last = e.eventId ? repo().events.get(e.eventId) : null;
      const old = keepFail && last?.result === 'fail' ? null : last;
      const prevLast = old ? (old.prevLastCalDate || '') : (a.lastCalDate || '');
      const measurements = items.map((it) => {
        const v = e.values[it.id] || {}; const per = j.per[it.id];
        const stds = v.stds || [];
        return { itemId: it.id, name: it.name, kind: it.kind, nominal: it.nominal || '', spec: it.spec || '', criteria: String(it.criteria || '').trim(), target: it.target || '', by: it.by || '',
          digits: S().digitsFor(it, a), unit: S().unitFor(it, a), marks: it.marks || [], values: it.kind === 'judge' ? [] : (v.values || []).slice(), mark: v.mark || '',
          result: per.result, stats: per.stats || null, errors: per.errors || [], stds, stdLabels: stds.map((id) => { const s = repo().assets.get(id); return s ? T().label(s) : '（不明）'; }) };
      });
      const stamp = T().stamp([...new Set(measurements.flatMap((m) => m.stds))]);
      const temp = run.needsTemp() ? run.tempOf(r0, e) : '';
      const header = { ...(r0.header || {}), temp };
      const headerText = run.headerFields().filter((f) => String(header[f.id] ?? '').trim()).map((f) => ({ id: f.id, label: f.label, value: String(header[f.id]), unit: f.unit || '' }));
      const ev = {
        id: old ? old.id : U.uid('e'), assetId: a.id, type: 'calibration', source: 'run', runId: r0.id, date, createdAt: old?.createdAt || U.nowIso(), editedAt: old ? U.nowIso() : undefined,
        purpose: 'periodic', calType: 'internal', calibratorId: null, calibratorLabel: '', result: j.result, certNo: '', note: String(e.note || '').trim(),
        updatesDue: j.result !== 'fail', prevLastCalDate: prevLast, ...(temp ? { temp } : {}), by: String(r0.header?.by || '').trim(), header: headerText, measurements, ...stamp, sample: !!r0.sample
      };
      if (old?.action && ev.result === 'fail') ev.action = old.action; // 測定値だけ直したときは、決めた処置を引き継ぐ
      ev.text = `ラインの校正（社内） ${KK.calRecord.RESULTS[ev.result].label}${ev.by ? `・${ev.by}` : ''}`;
      // 前回校正日：前の値・ほかの期限の起点の記録・今回の日のうち最も遅い日。不合格なら今回の日は数えない（期限を延ばさない）
      const others = T().dueCalibrations(a).filter((x) => x.id !== ev.id).map((x) => x.date);
      const nextLast = [prevLast, ...others, ev.updatesDue ? date : ''].filter(Boolean).sort().pop() || '';
      const r = JSON.parse(JSON.stringify(r0));
      r.entries[a.id] = { ...e, date, ...(temp ? { temp } : {}), status: 'done', eventId: ev.id, result: ev.result, doneAt: U.nowIso() };
      const pg = run.progressWith(r);
      if (pg.done === pg.total) { r.status = 'done'; r.completedDate = run.completedDateOf(r); } else { r.status = 'open'; r.completedDate = ''; }
      r.updatedAt = U.nowIso();
      const ops = [repo().put('events', ev), repo().put('calruns', r)];
      if (nextLast !== (a.lastCalDate || '')) ops.push(repo().put('assets', { ...a, lastCalDate: nextLast, updatedAt: U.nowIso() }));
      await repo().commit(ops, 'assets');
      const undo = () => repo().commit([
        old ? repo().put('events', old) : repo().del('events', ev.id), repo().put('calruns', r0), repo().put('assets', a)
      ], 'assets');
      return { event: ev, runDone: r.status === 'done', run: r, undo };
    },
    /** 完了の数え（保存前の回でも数えられるよう、回を受け取る） */
    progressWith(r) {
      const { list } = run.targets(r.locationId);
      return { done: list.filter((a) => r.entries?.[a.id]?.status === 'done').length, total: list.length };
    },
    /** 校正完了日：完了した機器の校正日のうち最も遅い日 */
    completedDateOf(r) {
      return Object.values(r.entries || {}).filter((e) => e.status === 'done').map((e) => e.date).filter(Boolean).sort().pop() || '';
    },
    /** 終わった回を、機器を直すために開き直す（完了日は直したあとで決め直す） */
    async reopen(runId) {
      const r = repo().calruns.get(runId); if (!r) throw new Error('見つかりません');
      if (r.status !== 'done') return () => {};
      if (run.current(r.locationId)) throw new Error('このラインには進行中の回があります');
      await repo().calruns.save({ ...r, status: 'open', updatedAt: U.nowIso() });
      return () => repo().calruns.save(r);
    },

    /** 備考：校正完了日と違う日に校正した機器。{ asset, date, text } */
    remarks(r, assets = null) {
      const done = r.completedDate || run.completedDateOf(r);
      const ids = assets ? new Set(assets.map((a) => a.id)) : null;
      return Object.entries(r.entries || {}).filter(([id, e]) => e.status === 'done' && e.date && e.date !== done && (!ids || ids.has(id)))
        .map(([id, e]) => { const a = repo().assets.get(id); return a ? { asset: a, date: e.date, text: `${assetLabel(a)} は ${e.date} に校正${e.temp ? `（温度 ${e.temp} ℃）` : ''}` } : null; })
        .filter(Boolean).sort((x, y) => x.date.localeCompare(y.date) || R().compareIdentity(x.asset, y.asset));
    },
    /** 帳票に載せる機器（完了したもの。対象の並び順） */
    reportAssets(r) {
      return Object.entries(r.entries || {}).filter(([, e]) => e.status === 'done').map(([id]) => repo().assets.get(id)).filter(Boolean).sort(R().compareIdentity);
    },
    /** 回の見出し：「第1加工ライン 2026-12-16 完了（5 台）」 */
    title(r) {
      const loc = repo().locations.get(r.locationId)?.name || '（設置先なし）';
      const pg = run.progressWith(r);
      return r.status === 'done' ? `${loc} ${r.completedDate} 完了（${pg.total} 台）` : `${loc} 校正中 ${pg.done} / ${pg.total} 台`;
    },
    assetLabel
  };

  KK.calRun = run;
})();
