/* ── 帳票に載せるデータを集める ──
   1 枚の帳票は「1 つの設置先（ライン）の、1 回の校正」。同じ回でも校正日は機器ごとに違ってよい。
   回（round）は、校正日の間が GAP_DAYS 日以内で続くものをひとまとまりとして見つける（日付を思い出して打たなくてよいように）。
   ラインの校正日は、載せる機器の中で最後の校正日。精度確認（突発の外部校正など）は回に含めない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const GAP_DAYS = 14;
  const days = (a, b) => Math.abs(Date.parse(b) - Date.parse(a)) / 86400000;
  const calibrations = (a) => KK.repo.events.forAsset(a.id).filter((e) => e.type === 'calibration' && e.purpose !== 'verify' && KK.util.isValidDate(e.date));
  const resultOf = (e) => (e.result ? KK.calRecord.RESULTS[e.result]?.label : '') || e.text || '';

  /** 「ブロックゲージ ブロックゲージ①」のように分類と名前が重なるときは、名前だけにする */
  const shortLabel = (s) => { const i = s.indexOf(' '); return i > 0 && s.slice(i + 1).startsWith(s.slice(0, i)) ? s.slice(i + 1) : s; };
  const standardsOf = (e) => KK.trace.standardsOf(e).map((s) => shortLabel(s.label));

  function assetsIn(locationId) {
    const ids = new Set(KK.repo.locations.subtreeIds(locationId));
    return KK.repo.assets.list().filter((a) => ids.has(a.locationId) && a.state !== 'retired');
  }
  const byPlace = (a, b) => { const p = (x) => KK.repo.locations.path(x.locationId); return p(a).localeCompare(p(b), 'ja') || KK.rules.compareIdentity(a, b); };

  const reportData = {
    standardsOf,

    /** 校正の回：[{ from, to, count }]（新しい順） */
    rounds(locationId) {
      const byDate = new Map();
      assetsIn(locationId).forEach((a) => calibrations(a).forEach((e) => { if (!byDate.has(e.date)) byDate.set(e.date, new Set()); byDate.get(e.date).add(a.id); }));
      const out = [];
      [...byDate.keys()].sort().reverse().forEach((d) => {
        const cur = out[out.length - 1];
        if (cur && days(d, cur.from) <= GAP_DAYS) { cur.from = d; byDate.get(d).forEach((id) => cur.ids.add(id)); } else out.push({ from: d, to: d, ids: new Set(byDate.get(d)) });
      });
      return out.map(({ from, to, ids }) => ({ from, to, count: ids.size }));
    },

    /** 期間の中の記録がある機器と、まだの機器。{ done: [{ asset, event }], missing: [asset] } */
    candidates(locationId, from, to) {
      const done = []; const missing = [];
      assetsIn(locationId).sort(byPlace).forEach((asset) => {
        const event = calibrations(asset).find((e) => e.date >= from && e.date <= to);
        if (event) done.push({ asset, event });
        else if (!asset.parentId && KK.rules.category(asset).kind !== 'standard') missing.push(asset); // 中身はセットと一緒に校正する
      });
      return { done, missing };
    },

    build(locationId, list) {
      const rows = list.map(({ asset, event }, i) => ({ no: i + 1, asset, event, result: resultOf(event), measures: event.measures || [] }));
      const dates = rows.map((r) => r.event.date).sort();
      const temps = rows.map((r) => r.event.temp).filter(Boolean).sort((a, b) => Number(a) - Number(b));
      const loc = KK.repo.locations.get(locationId);
      return {
        name: loc?.name || '', path: KK.repo.locations.path(locationId), rows,
        from: dates[0] || '', date: dates[dates.length - 1] || '',
        tempText: !temps.length ? '' : Number(temps[0]) === Number(temps[temps.length - 1]) ? `${temps[0]} ℃` : `${temps[0]}〜${temps[temps.length - 1]} ℃`,
        judge: !rows.length ? '' : rows.some((r) => r.event.result === 'fail' || r.result === '不合格') ? '不合格' : '合格',
        standards: [...new Set(rows.flatMap((r) => standardsOf(r.event)))]
      };
    }
  };
  KK.reportData = reportData;
})();
