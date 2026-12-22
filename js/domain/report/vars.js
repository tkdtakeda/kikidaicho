/* ── 帳票の変数（差し込む項目） ──
   {名前} を値に置き換える。{名前|桁=2} で小数の桁、{名前|形=YYYY年M月D日} で日付の書き方を変えられる。
   使える場所（scope）：line ライン全体／asset 機器 1 台ごと／measure 測定項目 1 行ごと。asset の中では line も、measure の中では全部使える。
   変数を足すときは register() だけでよい（変数の一覧・説明はここから作る）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const I = () => KK.inherit; const R = () => KK.rules;

  const list = [];
  /** { scope, name, get(ctx), type: 'date' なら帳票の日付の書き方に従う } */
  const register = (scope, name, get, type = 'text') => list.push({ scope, name, get, type });
  const LEVEL = { line: 0, asset: 1, measure: 2 };
  const GROUP = { line: 'ライン全体', asset: '機器 1 台ごと', measure: '測定項目ごと' };

  // ── ライン全体 ──
  const L = (name, get, type) => register('line', name, (c) => get(c.data), type);
  L('ライン名', (d) => d.name);
  L('設置先', (d) => d.path);
  L('ラインの校正日', (d) => d.date, 'date');
  L('校正の開始日', (d) => d.from, 'date');
  L('校正の終了日', (d) => d.date, 'date');
  L('ラインの温度', (d) => d.tempText);
  L('総合判定', (d) => d.judge);
  L('台数', (d) => String(d.rows.length));
  L('合格数', (d) => String(d.rows.filter((r) => r.result === '合格').length));
  L('不合格数', (d) => String(d.rows.filter((r) => r.result === '不合格').length));
  L('標準器の一覧', (d) => d.standards.join('、'));
  L('発行日', () => KK.util.today(), 'date');

  // ── 機器ごと ──
  const A = (name, get, type) => register('asset', name, (c) => (c.row ? get(c.row, c.row.asset) : ''), type);
  A('No.', (r) => String(r.no));
  A('管理番号', (r, a) => a.mgmtNo);
  A('製造番号', (r, a) => a.serial);
  A('番号・名称', (r, a) => R().identity(a));
  A('分類', (r, a) => R().category(a).name);
  A('型式', (r, a) => I().modelText(a));
  A('メーカー', (r, a) => I().makerName(a));
  A('測定範囲', (r, a) => I().rangeText(a));
  A('最小表示量', (r, a) => R().resolutionText(a));
  A('校正日', (r) => r.event.date, 'date');
  A('結果', (r) => r.result);
  A('温度', (r) => r.event.temp || '');
  A('次回期限', (r, a) => R().dueDate(a), 'date');
  A('使用標準器', (r) => KK.reportData.standardsOf(r.event).join('、'));
  A('校正区分', (r, a) => (KK.calTypes[r.event.calType || I().calType(a).value] || {}).label || '');
  A('校正会社', (r) => r.event.calibratorLabel || '');
  A('成績書番号', (r) => r.event.certNo || '');
  A('所見', (r) => r.event.note || '');
  A('機器の備考', (r, a) => a.note || '');

  // ── 測定項目ごと ──
  const M = () => KK.measure;
  const mark = (v) => (v === 'ok' ? '〇' : v === 'ng' ? '×' : String(v ?? ''));
  const reads = (m) => (m.type === 'check' ? [mark(m.value)] : [].concat(m.value));
  const P = (name, get) => register('measure', name, (c) => (c.m ? get(c.m) : ''));
  P('項目', (m) => M().nameOf(m));
  P('基準値', (m) => (m.type === 'check' || !m.nominal ? '' : `${m.nominal} ${m.unit || ''}`.trim()));
  P('合格範囲', (m) => M().rangeText(m));
  P('読み', (m) => reads(m).join(' / '));
  P('読みの単位', (m) => (m.type === 'check' ? '' : m.unit || ''));
  P('誤差', (m) => m.error || '');
  P('合否', (m) => (m.judge === 'ok' ? '合格' : '不合格'));

  /** 名前から変数を探す。無ければ、機器に足した項目（例：等級）→ 測定項目（例：外観）→ 読み n の順に探す */
  function find(name, scope, ctx) {
    const v = list.find((x) => x.name === name && LEVEL[x.scope] <= LEVEL[scope]); if (v) return v;
    if (LEVEL[scope] < 1) return null;
    const nth = /^読み(\d+)$/.exec(name);
    if (nth && scope === 'measure') return { type: 'text', get: (c) => reads(c.m)[nth[1] - 1] ?? '' };
    if (extraFields(ctx.data).has(name)) {
      return { type: 'text', get: (c) => { const f = c.row && KK.catFields(R().category(c.row.asset)).find((x) => x.label === name); return f ? String(I().prop(c.row.asset, f.key).value ?? '') : ''; } };
    }
    if (itemNames(ctx.data).has(name)) return { type: 'text', get: (c) => { const m = c.row?.measures.find((x) => M().nameOf(x) === name); return m ? reads(m).join(' / ') : ''; } };
    return null;
  }
  const cached = (data, key, make) => { const c = data.cache || (data.cache = {}); return c[key] || (c[key] = make()); };
  const extraFields = (data) => cached(data, 'fields', () => new Set(data.rows.flatMap((r) => KK.catFields(R().category(r.asset)).map((f) => f.label))));
  const itemNames = (data) => cached(data, 'items', () => new Set(data.rows.flatMap((r) => r.measures.map((m) => M().nameOf(m)))));

  function formatted(v, raw, opts, dateFmt) {
    const s = String(raw ?? ''); if (!s) return '';
    const o = Object.fromEntries(opts.map((x) => { const i = x.indexOf('='); return i < 0 ? [x.trim(), ''] : [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
    if (o.桁 !== undefined && /^\d+$/.test(o.桁)) { const f = KK.num.format(s, Number(o.桁)); return f.valid ? f.text : s; }
    if (v.type === 'date') return KK.dateFmt.format(s, { dateFmt: o.形 || dateFmt });
    return s;
  }
  /** 文字の中の {名前} を置き換える。知らない名前はそのまま残し、unknown に集める */
  function fill(text, scope, ctx) {
    return String(text ?? '').replace(/\{([^{}|]+)((?:\|[^{}|]*)*)\}/g, (whole, name, opt) => {
      const v = find(name.trim(), scope, ctx);
      if (!v) { ctx.unknown?.add(whole); return whole; }
      return formatted(v, v.get(ctx), opt.split('|').slice(1), ctx.dateFmt);
    });
  }

  /** 画面の「差し込む項目」：[{ label, names }]。今の台帳にある項目も含める */
  function groups(scope, data) {
    const out = Object.keys(LEVEL).filter((s) => LEVEL[s] <= LEVEL[scope]).reverse().map((s) => ({ scope: s, label: GROUP[s], names: list.filter((x) => x.scope === s).map((x) => x.name) }));
    if (LEVEL[scope] >= 1) {
      const known = new Set(list.map((x) => x.name));
      const f = [...extraFields(data)].filter((n) => !known.has(n)); const m = [...itemNames(data)].filter((n) => !known.has(n) && !/[{}|]/.test(n));
      if (f.length) out.push({ scope: 'asset', label: '機器に足した項目', names: f });
      if (m.length) out.push({ scope: 'asset', label: 'この項目の読み（機器ごと）', names: m });
    }
    return out;
  }

  KK.reportVars = { register, fill, groups };
})();
