/* ── 校正値の前回比較と推移 ──
   ラインの校正の記録（events, source: 'run' の measurements）から、同じ測定点の値を並べる。
   代表値：1 回ならその値、複数回なら平均。判定する値が器差なら器差（代表値 − 基準値）。
   比べられるのは、基準値と判定する値（測定値／器差）が同じ点だけ（途中で変えた点は混ぜない）。
   大きな変化：前回との差が、合格基準の幅の半分（±0.02 なら 0.02）を超えたとき。打ち間違いか、機器の急な変化の手がかり。
   判定（〇×）には使わない。画面に依存しない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const S = () => KK.calSpec;
  const NEAR = 80; // 合格基準をこの割合（%）以上使ったら「端に近い」

  const numeric = (s) => (KK.num.clean(s) ? Number(KK.num.clean(s)) : null);

  /** 代表値（小数の文字）。値が無ければ '' */
  function represent(x, stats, count) {
    if (!stats) return '';
    const v = count > 1 ? stats.mean : stats.max;
    if (x.target !== 'error') return v;
    const nominal = KK.num.clean(x.nominal);
    return nominal ? S().dec.sub(v, nominal) : '';
  }
  const samePoint = (m, item) => m.kind !== 'judge' && (m.itemId === item.id || U.norm(m.name) === U.norm(item.name))
    && numeric(m.nominal) === numeric(item.nominal) && (m.target || 'value') === (item.target || 'value');

  const trend = {
    NEAR,
    /** 同じ測定点の記録（新しい順）。opt.before：この日まで／opt.except：除く記録の id。[{ eventId, date, value, result }] */
    history(a, item, { before = '', except = '' } = {}) {
      if (item.kind === 'judge') return [];
      return KK.trace.calibrations(a).filter((e) => e.measurements?.length && e.id !== except && (!before || e.date <= before)).map((e) => {
        const all = e.measurements || [];
        const m = all.find((x) => x.itemId === item.id && samePoint(x, item)) || all.find((x) => samePoint(x, item));
        const value = m ? represent(m, m.stats, (m.values || []).filter(Boolean).length) : '';
        return value === '' ? null : { eventId: e.id, date: e.date, value, result: m.result };
      }).filter(Boolean).sort((x, y) => y.date.localeCompare(x.date));
    },
    /** 入れた値を前回と比べる。値か前回が無ければ null。{ prev, delta, jump } */
    compare(a, item, entry, opt) {
      if (item.kind === 'judge') return null;
      const now = represent(item, S().judgeItem(item, entry, a).stats, (entry?.values || []).filter((x) => String(x).trim()).length);
      if (now === '') return null;
      const prev = trend.history(a, item, opt)[0]; if (!prev) return null;
      const delta = S().dec.sub(now, prev.value);
      const r = S().parse(item.spec, item.nominal, item.target);
      const jump = r.min != null && r.max != null && Math.abs(Number(delta)) * 2 > Number(S().dec.sub(r.max, r.min));
      return { prev, delta, jump };
    },
    /** 合格基準の使い具合（%）：中央で 0、端で 100。片側だけの基準では null */
    usage(item, value) {
      const r = S().parse(item.spec, item.nominal, item.target);
      if (r.min == null || r.max == null || r.min === r.max) return null;
      const lo = Number(r.min); const hi = Number(r.max);
      return Math.round((Math.abs(Number(value) - (lo + hi) / 2) / ((hi - lo) / 2)) * 100);
    },
    /** 機器の、推移を出せる測定点。[{ item, range, unit, points（古い順） }] */
    series(a) {
      return S().of(a).items.filter((it) => it.kind !== 'judge').map((item) => ({
        item, range: S().parse(item.spec, item.nominal, item.target), unit: S().unitFor(item, a), points: trend.history(a, item).reverse()
      })).filter((s) => s.points.length);
    },
    /** ＋の符号を付ける（器差・差に使う） */
    signed: (v) => (Number(v) > 0 ? `+${v}` : String(v)),
    show: (item, v) => (item.target === 'error' ? trend.signed(v) : String(v))
  };
  KK.calTrend = trend;
})();
