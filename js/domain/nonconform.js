/* ── 校正 不合格のあとの処置と、使用停止 ──
   いちばん新しい校正が不合格の機器は「使用停止」。状態として保存せず、記録から決める（合格を記録すれば自然に解ける）。
   処置は不合格の記録（events）の action に持つ：
     kind   repair 調整・修理して再校正（合格するまで使用停止のまま）／limited 条件つきで使う（条件が必須。停止を解く）／retire 廃棄
     impact 前回の合格から不合格までに測った製品への影響：none 影響なし／found 影響あり（内容が必須）／'' まだ確かめていない
   合格したあとも、影響の確認が終わるまで「不合格 対応中」に残す（直して終わりにしないため）。
   条件つきで使う機器も、標準器には使えない（KK.trace.unusableReason）。画面に依存しない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;

  const KINDS = {
    repair: { label: '調整・修理して再校正', icon: 'fa-screwdriver-wrench', hint: '合格を記録するまで使用停止のまま' },
    limited: { label: '条件つきで使う', icon: 'fa-ruler-horizontal', hint: '使ってよい範囲を決めて、使用停止を解く' },
    retire: { label: '廃棄', icon: 'fa-ban', hint: '保存すると機器を廃棄にする' }
  };
  const IMPACTS = {
    '': { label: 'まだ確かめていない' },
    none: { label: '影響なし' },
    found: { label: '影響あり' }
  };
  const isFail = (e) => e?.type === 'calibration' && e.result === 'fail';

  const nc = {
    KINDS, IMPACTS,
    /** 効いている不合格の記録。自分に校正日が無い構成の子は、親の校正に従う */
    failFor(a) {
      const own = KK.calRecord.failOf(a); if (own) return own;
      const p = a.parentId && KK.rules.isCalInherited(a) && !KK.trace.calibrations(a).length ? repo().assets.get(a.parentId) : null;
      return p ? nc.failFor(p) : null;
    },
    /** 使用停止なら、その元の不合格の記録。条件つきで使う機器は停止しない */
    stopped(a) { const f = nc.failFor(a); return f && f.action?.kind !== 'limited' ? f : null; },
    /** 条件つきで使っているなら、その記録 */
    limited(a) { const f = nc.failFor(a); return f && f.action?.kind === 'limited' ? f : null; },
    /** 対応が終わっていない：使用停止のまま、または影響を確かめていない不合格がある */
    pending: (a) => !!nc.stopped(a) || nc.unchecked(a).length > 0,
    /** 影響をまだ確かめていない不合格の記録（あとで合格したものも含む。新しい順） */
    unchecked: (a) => KK.trace.calibrations(a).filter((e) => isFail(e) && !e.action?.impact),

    /** 影響を確かめる期間：その前に合格した校正の日 ～ 不合格の日。前の合格が無ければ from は '' */
    period(e) {
      const a = repo().assets.get(e.assetId); if (!a) return { from: '', to: e.date };
      const ok = KK.trace.calibrations(a).filter((x) => x.id !== e.id && x.result !== 'fail' && x.date <= e.date && !(x.date === e.date && (x.createdAt || '') > (e.createdAt || ''))).map((x) => x.date).sort().pop();
      return { from: ok || '', to: e.date };
    },

    validate(e, v) {
      const err = {};
      if (!v.kind && !v.impact) err.kind = '処置か、影響の確認のどちらかを選んでください';
      if (v.kind === 'limited' && !String(v.note || '').trim()) err.note = '使ってよい条件を書いてください（例：0～20 mm だけで使う）';
      if (v.impact === 'found' && !String(v.impactNote || '').trim()) err.impactNote = '影響の内容と対応を書いてください';
      if (v.kind === 'retire' && !v.impact) err.impact = '廃棄すると一覧に出なくなるため、先に影響を確かめてください';
      if (!U.isValidDate(v.date)) err.date = '日付が正しくありません';
      else if (v.date > U.today()) err.date = '未来の日付は入力できません';
      else if (v.date < e.date) err.date = `不合格になった日（${e.date}）より後にしてください`;
      return err;
    },
    /** 処置を記録する（書き直しもこれ）。廃棄なら機器と構成も廃棄にする。取り消し用の関数を返す */
    async save(eventId, v) {
      const e = repo().events.get(eventId); if (!isFail(e)) throw new Error('不合格の記録が見つかりません');
      const a = repo().assets.get(e.assetId); if (!a) throw new Error('機器が見つかりません');
      const err = nc.validate(e, v); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
      const t = (x) => String(x || '').trim();
      const action = { kind: KINDS[v.kind] ? v.kind : '', note: t(v.note), by: t(v.by), date: v.date, impact: IMPACTS[v.impact] ? v.impact : '', impactNote: t(v.impactNote), updatedAt: U.nowIso() };
      const ops = [repo().put('events', { ...e, action })]; const back = [repo().put('events', e)];
      if (action.kind === 'retire') [a, ...repo().assets.descendants(a.id)].filter((x) => x.state !== 'retired').forEach((x) => {
        const id = U.uid('e');
        ops.push(repo().put('assets', { ...x, state: 'retired', updatedAt: U.nowIso() }),
          repo().put('events', { id, assetId: x.id, type: 'state', date: v.date, text: `${KK.assetStates[x.state]?.label} → 廃棄（校正 不合格のため）`, createdAt: U.nowIso(), sample: !!e.sample }));
        back.push(repo().put('assets', x), repo().del('events', id));
      });
      await repo().commit(ops, 'assets');
      return () => repo().commit(back, 'assets');
    },
    /** 処置を 1 行で（記録・帳票）。無ければ '' */
    text(e) {
      const x = e?.action; if (!x) return '';
      return [x.kind && `${KINDS[x.kind].label}${x.note ? `：${x.note}` : ''}`, x.impact && `製品への影響：${IMPACTS[x.impact].label}${x.impactNote ? `（${x.impactNote}）` : ''}`].filter(Boolean).join('／');
    }
  };
  KK.nonconform = nc;
})();
