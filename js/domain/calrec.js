/* ── 校正の記録（定期校正・精度確認） ──
   校正区分・校正会社・結果は記録ごとに持つ。機器の「校正区分」は定期校正の区分のまま変えない。
   精度確認（社内校正の機器を突発的に外部へ出すなど）は、既定では次回期限を動かさない。
   記録ごとに「この校正日から周期を数え直す」を選べる（updatesDue）。
   不合格なら期限を延ばさず、機器を「使用停止」にする。その後の合格で元の状態に戻す（stateFrom・stateTo に残す）。
   事象の形：{ type:'calibration', source:'record', purpose, calType, calibratorId, calibratorLabel,
              result, certNo, note, updatesDue, prevLastCalDate, standards, standardLabels, text } */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;
  const R = () => KK.rules;

  const PURPOSES = {
    periodic: { label: '定期校正', icon: 'fa-check-double' },
    verify: { label: '精度確認', icon: 'fa-magnifying-glass-chart', hint: '社内校正の機器を外部校正に出して精度を確かめるなど' }
  };
  const RESULTS = {
    pass: { label: '合格', icon: 'fa-circle-check', cls: 'ok' },
    fail: { label: '不合格', icon: 'fa-circle-xmark', cls: 'danger' }
  };

  const byNewest = (x, y) => y.date.localeCompare(x.date) || (y.createdAt || '').localeCompare(x.createdAt || '');

  const cal = {
    PURPOSES, RESULTS,

    /** 記録の見出し：「精度確認（外部）」など */
    titleOf(e) {
      const p = PURPOSES[e.purpose] || PURPOSES.periodic;
      const t = KK.calTypes[e.calType];
      return `${p.label}${t ? `（${t.label}）` : ''}`;
    },

    /** 次回期限の見込み：{ before, after, moves, reason } */
    duePreview(a, date, updatesDue) {
      const before = R().dueDate(a);
      if (!updatesDue || !U.isValidDate(date)) return { before, after: before, moves: false, reason: updatesDue ? '' : '期限は変えません' };
      const last = R().calDate(a);
      if (a.lastCalDate && date < a.lastCalDate) return { before, after: before, moves: false, reason: `前回校正日（${a.lastCalDate}）より前のため、期限は変わりません` };
      if (!a.lastCalDate && last && date < last) return { before, after: before, moves: false, reason: `親の校正日（${last}）より前のため、期限は変わりません` };
      const after = U.addMonths(date, R().interval(a));
      return { before, after, moves: after !== before, reason: '' };
    },

    /** 入力の検査。{ 項目: メッセージ } */
    validate(a, v) {
      const err = {};
      if (!PURPOSES[v.purpose]) err.purpose = '目的を選んでください';
      if (!KK.calTypes[v.calType]) err.calType = '校正区分を選んでください';
      if (!v.date) err.date = '校正日を入れてください';
      else if (!U.isValidDate(v.date)) err.date = '日付が正しくありません';
      else if (v.date > U.today()) err.date = '未来の日付は入力できません';
      if (!RESULTS[v.result]) err.result = '合格・不合格を選んでください';
      if (v.calType === 'external' && !v.calibratorId) err.calibratorId = '外部校正では校正会社を選んでください';
      if (v.calType === 'internal' && (v.standards || []).length) {
        const c = KK.trace.conflict(v.standards) || KK.trace.unusable(v.standards, v.date, true);
        if (c) err.standards = c;
      }
      // 測定値：社内校正では全項目が要る。1 つでも不合格なら、全体を合格にはできない
      const items = KK.measure.itemsFor(a);
      const t = KK.measure.tally(items, v.values || {});
      if (t.bad) err.measures = `数値でない読みが ${t.bad} 項目あります`;
      else if (v.calType === 'internal' && t.missing) err.measures = `未入力が ${t.missing} 項目あります（この機器で測らない項目は「基準」で外せます）`;
      else if (t.ng && v.result === 'pass') err.measures = `不合格の項目が ${t.ng} あるため、合格にはできません`;
      if (v.calType === 'internal') {
        if (!String(v.temp ?? '').trim()) err.temp = '校正したときの温度を入れてください';
        else if (KK.num.clean(v.temp) == null) err.temp = '温度は数値で入れてください';
      }
      if (err.measures) delete err.result; // 測定値が決まれば結果も決まるので、先に測定値だけを直してもらう
      return err;
    },

    /**
     * 記録したあとの状態。変わらなければ ''。
     * 不合格 → 使用停止。不合格で止めた機器の合格 → 使用中（保管庫なら保管中）。
     * これより新しい校正の記録があるとき（過去の分の入力）・廃棄済みは変えない
     */
    stateAfter(a, v) {
      if (a.state === 'retired' || KK.trace.calibrations(a).some((e) => e.date > v.date)) return '';
      if (v.result === 'fail') return a.state === 'stopped' ? '' : 'stopped';
      if (v.result === 'pass' && a.state === 'stopped' && cal.failOf(a)) return KK.storage.isIn(a) ? 'stored' : 'active';
      return '';
    },

    /** 同じ設置先で、同じ日に最後に入れた温度（入力の候補）。{ temp, asset } または null */
    sameDayTemp(a, date) {
      const list = repo().assets.list().filter((x) => x.locationId === a.locationId)
        .flatMap((x) => KK.trace.calibrations(x).filter((e) => e.date === date && e.temp).map((e) => ({ temp: e.temp, asset: x, at: e.createdAt || '' })));
      return list.sort((p, q) => q.at.localeCompare(p.at))[0] || null;
    },
    /** 続けて校正する機器：同じ設置先の社内校正の機器のうち、校正日の前後 1 か月に定期校正の記録がないもの。今の機器の次の番号から並べる */
    queue(a, date) {
      const near = (e) => e.source === 'record' && e.purpose !== 'verify' && e.date >= U.addMonths(date, -1) && e.date <= U.addMonths(date, 1);
      const list = repo().assets.list().filter((x) => x.locationId === a.locationId && !KK.storage.isIn(x) && ['active', 'stopped'].includes(x.state)
        && KK.measure.itemsFor(x).length && KK.inherit.calType(x).value === 'internal').sort(R().compareIdentity);
      const at = list.findIndex((x) => x.id === a.id);
      return [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].filter((x) => x.id !== a.id && !KK.trace.calibrations(x).some(near));
    },

    /** 記録する。成績書（files）は記録に結び付けて添付する。保存した記録を返す */
    async save(assetId, v, files = []) {
      const a = repo().assets.get(assetId);
      if (!a) throw new Error('機器が見つかりません');
      const err = cal.validate(a, v);
      if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
      const updatesDue = v.result !== 'fail' && (v.purpose === 'periodic' || !!v.updatesDue);
      const stateTo = cal.stateAfter(a, v);
      const prev = a.lastCalDate || '';
      const moves = updatesDue && (!prev || v.date > prev) && !(!prev && R().calDate(a) && v.date < R().calDate(a));
      const stamp = v.calType === 'internal' ? KK.trace.stamp(v.standards || []) : { standards: [], standardLabels: [] };
      const measures = KK.measure.snapshot(KK.measure.itemsFor(a), v.values || {});
      const calibratorLabel = v.calType === 'external' ? KK.inherit.companyName(v.calibratorId) : '';
      const e = {
        id: U.uid('e'), assetId, type: 'calibration', date: v.date, createdAt: U.nowIso(), source: 'record',
        purpose: v.purpose, calType: v.calType, calibratorId: v.calType === 'external' ? v.calibratorId : null, calibratorLabel,
        result: v.result, certNo: (v.certNo || '').trim(), note: (v.note || '').trim(),
        updatesDue, prevLastCalDate: prev, ...(stateTo ? { stateFrom: a.state, stateTo } : {}), ...(measures.length ? { measures } : {}),
        ...(v.calType === 'internal' ? { temp: KK.num.clean(v.temp) } : {}), ...stamp
      };
      e.text = [cal.titleOf(e), calibratorLabel, RESULTS[e.result].label, measures.length && `測定 ${measures.length} 項目`, e.certNo && `成績書 ${e.certNo}`, stateTo && `→ ${KK.assetStates[stateTo].label}`].filter(Boolean).join(' ');
      const ops = [repo().put('events', e)];
      if (moves || stateTo) ops.push(repo().put('assets', { ...a, ...(moves ? { lastCalDate: v.date } : {}), ...(stateTo ? { state: stateTo } : {}), updatedAt: U.nowIso() }));
      await repo().commit(ops, 'assets');
      for (const f of files) {
        await repo().attachments.add({ id: U.uid('f'), assetId, eventId: e.id, name: f.name || `成績書_${v.date}.png`, type: f.type, size: f.size, blob: f, createdAt: U.nowIso(), kind: KK.attach.CERT, date: v.date });
      }
      return { event: e, moved: moves, state: stateTo };
    },

    /** 記録を消す（記録の入力で作ったものだけ）。前回校正日・状態を動かしていれば戻す。取り消し用の写しを返す */
    async remove(eventId) {
      const e = repo().events.get(eventId);
      if (!e || e.source !== 'record') throw new Error('この記録は消せません');
      const a = repo().assets.get(e.assetId);
      const atts = (await repo().attachments.forAsset(e.assetId)).filter((x) => x.eventId === e.id);
      const ops = [repo().del('events', e.id), ...atts.map((x) => repo().del('attachments', x.id))];
      let next = null;
      if (a && e.updatesDue && a.lastCalDate === e.date) {
        const others = KK.trace.dueCalibrations(a).filter((x) => x.id !== e.id).map((x) => x.date);
        const back = [...others, e.prevLastCalDate || ''].filter((d) => d && d <= e.date).sort().pop() || '';
        if (back !== a.lastCalDate) next = { ...a, lastCalDate: back };
      }
      // この記録で変えた状態は、そのあと変えていなければ戻す
      if (a && e.stateTo && a.state === e.stateTo) next = { ...(next || a), state: e.stateFrom };
      if (next) ops.push(repo().put('assets', { ...next, updatedAt: U.nowIso() }));
      await repo().commit(ops, 'assets');
      return { assets: a && next ? [a] : [], events: [e], attachments: atts };
    },

    /** いちばん新しい校正記録が不合格なら、その記録（新しい校正で合格すれば消える） */
    failOf(a) {
      const list = KK.trace.calibrations(a).slice().sort(byNewest);
      return list[0] && list[0].result === 'fail' ? list[0] : null;
    },
    /** 不合格の札 */
    failBadge(e) {
      const label = e.purpose === 'verify' ? `${e.calType === 'external' ? '外部確認' : '精度確認'} 不合格` : '校正 不合格';
      return { key: 'calfail', label, icon: 'fa-circle-xmark', cls: 'danger', rank: 5 };
    },

    /** その記録より前で、直近の社内の定期校正（期限の起点になったもの）。調査の起点 */
    lastInternalBefore(a, e) {
      return KK.trace.dueCalibrations(a).slice().sort(byNewest).find((x) => x.id !== e.id && x.date <= e.date &&
        (x.calType ? x.calType === 'internal' : (x.standards || []).length > 0 || KK.inherit.calType(a).value === 'internal')) || null;
    }
  };

  KK.calRecord = cal;
})();
