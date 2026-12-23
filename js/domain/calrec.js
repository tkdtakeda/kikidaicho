/* ── 校正の記録（定期校正・精度確認） ──
   校正区分・校正会社・結果は記録ごとに持つ。機器の「校正区分」は定期校正の区分のまま変えない。
   精度確認（社内校正の機器を突発的に外部へ出すなど）は、既定では次回期限を動かさない。
   記録ごとに「この校正日から周期を数え直す」を選べる（updatesDue）。
   不合格は次回期限を延ばさない。機器は使用停止になる（状態は書き換えず、最新の記録から決める：KK.nonconform）。
   事象の形：{ type:'calibration', source:'record', purpose, calType, calibratorId, calibratorLabel,
              result, certNo, note, temp（社内校正の温度）, updatesDue, prevLastCalDate, standards, standardLabels, text } */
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
      const after = R().dueFrom(date, R().interval(a));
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
      if (v.calType === 'internal' && KK.calRun.needsTemp()) {
        const t = String(v.temp ?? '').trim();
        if (!t) err.temp = '温度を入れてください'; else if (KK.num.clean(t) === null) err.temp = '温度は数値で入れてください';
      }
      if (v.calType === 'internal' && (v.standards || []).length) {
        const c = KK.trace.conflict(v.standards) || (U.isValidDate(v.date) ? KK.trace.unusableAt(v.standards, v.date) : '');
        if (c) err.standards = c;
      }
      return err;
    },

    /** 記録する。成績書（files）は記録に結び付けて添付する。保存した記録を返す */
    /**
     * 先に付けてある校正証明書のうち、どの校正の記録にも結び付いていないもの（新しい順）。
     * suggested：いちばん新しい校正の記録より後に付けたもの（その結果の証明書らしい）
     */
    async linkableCerts(assetId) {
      const a = repo().assets.get(assetId); if (!a) return [];
      const lastAt = KK.trace.calibrations(a).map((e) => e.createdAt || '').sort().pop() || '';
      return (await repo().attachments.forAsset(assetId))
        .filter((x) => !x.eventId && KK.attach.kindOf(x) === KK.attach.CERT)
        .map((x) => ({ id: x.id, name: x.name, createdAt: x.createdAt, suggested: x.createdAt > lastAt }))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    },
    /** 記録する。files：新しく付ける成績書。linkIds：先に付けてある証明書を、この記録に結び付ける（取り消せば元に戻す） */
    async save(assetId, v, files = [], linkIds = []) {
      const a = repo().assets.get(assetId);
      if (!a) throw new Error('機器が見つかりません');
      const err = cal.validate(a, v);
      if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
      const updatesDue = v.result !== 'fail' && (v.purpose === 'periodic' || !!v.updatesDue);
      const prev = a.lastCalDate || '';
      const moves = updatesDue && (!prev || v.date > prev) && !(!prev && R().calDate(a) && v.date < R().calDate(a));
      const stamp = v.calType === 'internal' ? KK.trace.stamp(v.standards || []) : { standards: [], standardLabels: [] };
      const calibratorLabel = v.calType === 'external' ? KK.inherit.companyName(v.calibratorId) : '';
      const e = {
        id: U.uid('e'), assetId, type: 'calibration', date: v.date, createdAt: U.nowIso(), source: 'record',
        purpose: v.purpose, calType: v.calType, calibratorId: v.calType === 'external' ? v.calibratorId : null, calibratorLabel,
        result: v.result, certNo: (v.certNo || '').trim(), note: (v.note || '').trim(),
        ...(v.calType === 'internal' && String(v.temp ?? '').trim() ? { temp: KK.num.clean(v.temp) } : {}),
        updatesDue, prevLastCalDate: prev, ...stamp
      };
      e.text = [cal.titleOf(e), calibratorLabel, RESULTS[e.result].label, e.certNo && `成績書 ${e.certNo}`].filter(Boolean).join(' ');
      const linked = (await Promise.all(linkIds.map((id) => repo().attachments.get(id)))).filter((x) => x && x.assetId === assetId && !x.eventId);
      if (linked.length) e.links = linked.map((x) => ({ id: x.id, prevDate: x.date || '' }));
      const ops = [repo().put('events', e), ...linked.map((x) => repo().put('attachments', { ...x, eventId: e.id, kind: KK.attach.CERT, date: v.date }))];
      if (moves) ops.push(repo().put('assets', { ...a, lastCalDate: v.date, updatedAt: U.nowIso() }));
      await repo().commit(ops, 'assets');
      for (const f of files) {
        await repo().attachments.add({ id: U.uid('f'), assetId, eventId: e.id, name: f.name || `成績書_${v.date}.png`, type: f.type, size: f.size, blob: f, createdAt: U.nowIso(), kind: KK.attach.CERT, date: v.date });
      }
      return { event: e, moved: moves };
    },

    /** 記録を消す（記録の入力で作ったものだけ）。前回校正日を動かしていれば戻す。取り消し用の写しを返す */
    async remove(eventId) {
      const e = repo().events.get(eventId);
      if (!e || e.source !== 'record') throw new Error('この記録は消せません');
      const a = repo().assets.get(e.assetId);
      const atts = (await repo().attachments.forAsset(e.assetId)).filter((x) => x.eventId === e.id);
      // 先に付けてあった証明書は消さず、結び付きを外して元の校正日に戻す。記録から付けたものは消す
      const links = new Map((e.links || []).map((l) => [l.id, l.prevDate]));
      const ops = [repo().del('events', e.id), ...atts.map((x) => {
        if (!links.has(x.id)) return repo().del('attachments', x.id);
        const { eventId, ...rest } = x; return repo().put('attachments', { ...rest, date: links.get(x.id) });
      })];
      let next = null;
      if (a && e.updatesDue && a.lastCalDate === e.date) {
        const others = KK.trace.dueCalibrations(a).filter((x) => x.id !== e.id).map((x) => x.date);
        const back = [...others, e.prevLastCalDate || ''].filter((d) => d && d <= e.date).sort().pop() || '';
        if (back !== a.lastCalDate) { next = { ...a, lastCalDate: back, updatedAt: U.nowIso() }; ops.push(repo().put('assets', next)); }
      }
      await repo().commit(ops, 'assets');
      return { assets: a && next ? [a] : [], events: [e], attachments: atts };
    },

    /** 同じ日に同じ設置先の機器を校正したときの温度（いちばん後に記録したもの）。{ temp, asset } か null */
    sameDayTemp(a, date) {
      return repo().assets.list().filter((x) => x.locationId === a.locationId)
        .flatMap((x) => KK.trace.calibrations(x).filter((e) => e.date === date && e.temp).map((e) => ({ temp: e.temp, asset: x, at: e.createdAt || '' })))
        .sort((p, q) => q.at.localeCompare(p.at))[0] || null;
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
