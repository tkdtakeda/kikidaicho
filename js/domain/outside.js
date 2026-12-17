/* ── 外部に出している（社外への持ち出し） ──
   保管庫などの機器を外部（校正会社・修理など）へ出している間を状態として持つ。
   出すと状態は「外部に出している」になり、出した日・行き先・戻る予定・用件を asset.out に残す。
   戻ってきたら、出す前の状態（保管中・使用中）に戻す。設置先は変えない（戻ってくる場所のまま）。
   外部に出している間は、ラインの校正の対象・標準器の候補・保管庫からの割り当てから外す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const R = () => KK.rules;
  const repo = () => KK.repo;

  const PURPOSES = {
    calibration: { label: '外部校正' },
    repair: { label: '修理' },
    loan: { label: '貸し出し' },
    other: { label: 'その他' }
  };
  const ev = (assetId, text, date) => ({ id: U.uid('e'), assetId, type: 'state', date, text, createdAt: U.nowIso() });

  const outside = {
    PURPOSES,
    /** 出せるか。出せなければ理由 */
    blocked(a) {
      if (!a) return '見つかりません';
      if (a.state === 'retired') return '廃棄済みです';
      if (a.state === 'out') return 'すでに外部に出しています';
      if (a.parentId) return '構成の親と一緒に出します（親から操作）';
      return '';
    },
    validate(v) {
      const err = {};
      if (!v.date) err.date = '出した日を入れてください';
      else if (!U.isValidDate(v.date)) err.date = '日付が正しくありません';
      if (!String(v.dest || '').trim()) err.dest = '行き先を入れてください';
      if (v.returnDue && !U.isValidDate(v.returnDue)) err.returnDue = '日付が正しくありません';
      else if (v.returnDue && v.date && v.returnDue < v.date) err.returnDue = '出した日より後にしてください';
      return err;
    },
    /** 外部へ出す（構成の子も一緒）。取り消し用の関数を返す */
    send(id, v) { return outside.sendMany([id], v); },
    /** まとめて外部へ出す（同じ行き先・日付・用件）。1 回で書き、1 回で取り消せる。出せない物が 1 つでもあれば何もしない */
    async sendMany(idList, v) {
      const list = [...new Set(idList)].map((id) => repo().assets.get(id));
      if (!list.length) throw new Error('出す機器を選んでください');
      list.forEach((a) => { const why = outside.blocked(a); if (why) throw new Error(`${a ? R().identity(a) : ''}：${why}`); });
      const err = outside.validate(v); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
      const info = { date: v.date, dest: String(v.dest).trim(), destId: v.destId || null, returnDue: v.returnDue || '', purpose: PURPOSES[v.purpose] ? v.purpose : 'other', note: String(v.note || '').trim() };
      const ids = [...new Set(list.flatMap((a) => [a.id, ...repo().assets.descendants(a.id).filter((d) => d.state !== 'retired').map((d) => d.id)]))];
      const before = ids.map((x) => repo().assets.get(x));
      const ops = []; const evIds = [];
      before.forEach((x) => {
        ops.push(repo().put('assets', { ...x, state: 'out', out: { ...info, prevState: x.state }, updatedAt: U.nowIso() }));
        const e = ev(x.id, `外部へ出す：${info.dest}（${PURPOSES[info.purpose].label}）${info.returnDue ? `・${info.returnDue} 戻り予定` : ''}`, info.date);
        ops.push(repo().put('events', e)); evIds.push(e.id);
      });
      await repo().commit(ops, 'assets');
      return () => repo().commit([...before.map((x) => repo().put('assets', x)), ...evIds.map((e) => repo().del('events', e))], 'assets');
    },
    /** 戻ってきた。出す前の状態に戻す。取り消し用の関数を返す */
    async back(id, date = U.today()) {
      const a = repo().assets.get(id);
      if (!a || a.state !== 'out') throw new Error('外部に出していません');
      if (!U.isValidDate(date)) throw new Error('日付が正しくありません');
      const ids = [a.id, ...repo().assets.descendants(a.id).filter((d) => d.state === 'out').map((d) => d.id)];
      const before = ids.map((x) => repo().assets.get(x));
      const ops = []; const evIds = [];
      before.forEach((x) => {
        const prev = x.out?.prevState && x.out.prevState !== 'out' ? x.out.prevState : (KK.storage.isIn(x) ? 'stored' : 'active');
        const { out, ...rest } = x;
        // 最後に出した記録を残す（外部校正から戻ったのに結果が未記録の機器を見つけるため）
        ops.push(repo().put('assets', { ...rest, state: prev, lastOut: { ...out, backDate: date }, updatedAt: U.nowIso() }));
        const e = ev(x.id, `外部から戻った（${out?.dest || ''}）→ ${KK.assetStates[prev]?.label}`, date);
        ops.push(repo().put('events', e)); evIds.push(e.id);
      });
      await repo().commit(ops, 'assets');
      return () => repo().commit([...before.map((x) => repo().put('assets', x)), ...evIds.map((e) => repo().del('events', e))], 'assets');
    },
    /**
     * 外部校正から戻ったのに、校正の結果をまだ記録していない（出した日以後の校正の記録が無い）。
     * 構成の子は親で記録するので対象外。該当すれば最後に出した記録（lastOut）を返す
     */
    resultPending(a) {
      const o = a?.lastOut;
      if (!o || o.purpose !== 'calibration' || a.parentId || a.state === 'retired' || a.state === 'out') return null;
      return KK.trace.calibrations(a).some((e) => e.date >= o.date) ? null : o;
    },
    /** 戻る予定を変える（延びた・決まった）。取り消し用の関数を返す */
    async reschedule(id, returnDue) {
      const a = repo().assets.get(id);
      if (!a || a.state !== 'out') throw new Error('外部に出していません');
      if (returnDue && !U.isValidDate(returnDue)) throw new Error('日付が正しくありません');
      if (returnDue && a.out?.date && returnDue < a.out.date) throw new Error('出した日より前にはできません');
      const ids = [a.id, ...repo().assets.descendants(a.id).filter((d) => d.state === 'out').map((d) => d.id)];
      const before = ids.map((x) => repo().assets.get(x));
      const ops = before.map((x) => repo().put('assets', { ...x, out: { ...(x.out || {}), returnDue: returnDue || '' }, updatedAt: U.nowIso() }));
      const e = ev(a.id, `戻り予定を ${returnDue || '未定'} に変更（${a.out?.returnDue || '未定'} から）`, U.today());
      ops.push(repo().put('events', e));
      await repo().commit(ops, 'assets');
      return () => repo().commit([...before.map((x) => repo().put('assets', x)), repo().del('events', e.id)], 'assets');
    },
    late(a, today = U.today()) { return a?.state === 'out' && !!a.out?.returnDue && a.out.returnDue < today; }
  };

  KK.outside = outside;
})();
