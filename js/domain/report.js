/* ── 帳票（ラインの校正の記録表）：様式・変数・ページ割り ──
   様式は CDB と同じブロック式。帯（バンド）を上から並べ、帯は行、行はセル。セルは共通の列の格子を何列ぶん使うか（span）で幅が決まる。
     page   ：毎ページの頭
     device ：機器ごと（機器の見出し・表の見出し）。機器が 1 台増えるたびに繰り返す
     point  ：測定点の行。機器の中で、項目の数だけ繰り返す
     remarks：備考。ページの余りを埋める（最後の行が伸びる）
     footer ：毎ページの終わり
   セルの文字の {名前} は変数（KK.reportVars に登録。足すだけで使える：開放閉鎖）。
   ページ割り：機器は 1 台をページで分けない。次の機器が入らなければ改ページし、すき間は備考で埋める。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;
  const R = () => KK.rules;
  const I = () => KK.inherit;

  const PAPER = { A4: { w: 210, h: 297 }, A3: { w: 297, h: 420 } };
  const BANDS = [
    { id: 'page', label: '毎ページの頭', icon: 'fa-heading', hint: '見出し・ライン・校正完了日・実施者など' },
    { id: 'device', label: '機器ごと', icon: 'fa-ruler-combined', hint: '機器 1 台ごとに繰り返す（機器の見出しと表の見出し）' },
    { id: 'point', label: '測定点の行', icon: 'fa-list-ol', hint: '機器の中で、校正内容の項目の数だけ繰り返す' },
    { id: 'remarks', label: '備考（余りを埋める）', icon: 'fa-note-sticky', hint: 'ページの余りまで伸びる。{備考} に校正完了日と違う日に校正した機器が入る' },
    { id: 'footer', label: '毎ページの終わり', icon: 'fa-shoe-prints', hint: '出力日・ページなど' }
  ];
  const BORDERS = { all: '囲む', bottom: '下線', none: 'なし' };
  const VALIGNS = { top: '上', middle: '中' };
  const ALIGNS = { left: '左', center: '中', right: '右' };
  const MARK = { ok: '〇', ng: '×', na: '－' };

  // ── 変数 ──
  KK.reportVars = KK.createRegistry('reportVars');
  const V = (scope, key, desc, get, order) => KK.reportVars.register({ id: `${scope}:${key}`, scope, key, desc, get, order });
  // 回（ページ）
  V('run', 'ライン', 'ラインの名前', (x) => x.loc?.name || '', 1);
  V('run', '設置先', '設置先の経路（部署 › 課 › ライン）', (x) => locPath(x.run.locationId), 2);
  V('run', '校正完了日', '全台が終わった日（機器の校正日のうち最も遅い日）', (x) => x.run.completedDate || KK.calRun.completedDateOf(x.run), 3);
  V('run', '台数', 'この帳票に載る機器の台数', (x) => String(x.devices.length), 4);
  V('run', 'ページ', 'ページ番号', (x) => String(x.pageNo || ''), 5);
  V('run', '総ページ', 'ページの総数', (x) => String(x.pageCount || ''), 6);
  V('run', '出力日', '帳票を出した日', () => U.today(), 7);
  V('run', '備考', '校正完了日と違う日に校正した機器（そのページの機器だけ）', (x) => (x.remarks || []).map((r) => r.text).join('\n'), 8);
  // 機器
  V('device', '分類', '分類の名前', (x) => R().category(x.asset).name, 10);
  V('device', '管理番号', '社内管理番号（無ければ製造番号）', (x) => R().identity(x.asset), 11);
  V('device', '製造番号', '製造番号', (x) => x.asset.serial || '', 12);
  V('device', '型式', '型式', (x) => I().modelText(x.asset), 13);
  V('device', 'メーカー', 'メーカー', (x) => I().makerName(x.asset), 14);
  V('device', '測定範囲', '測定範囲', (x) => I().rangeText(x.asset), 15);
  V('device', '最小表示量', '最小表示量', (x) => R().resolutionText(x.asset) || '', 16);
  V('device', '校正日', 'この機器を校正した日', (x) => x.event?.date || '', 17);
  V('device', '総合判定', '合格・不合格', (x) => (x.event ? KK.calRecord.RESULTS[x.event.result]?.label || '' : ''), 18);
  V('device', '標準器一覧', 'この機器に使った標準器（重ねずに）', (x) => [...new Set((x.event?.measurements || []).flatMap((m) => m.stdLabels || []))].join('、'), 19);
  V('device', '処置', '不合格のときに決めた処置と、製品への影響', (x) => KK.nonconform.text(x.event), 18.5);
  V('device', '次回期限', '次の校正の期限', (x) => R().dueDate(x.asset) || '', 20);
  V('device', '所見', '機器ごとに書いた所見', (x) => x.event?.note || '', 21);
  // 測定点
  V('point', '項目', '項目名', (x) => x.m.name, 30);
  V('point', '基準値', '基準値', (x) => x.m.nominal || '', 31);
  V('point', '合格基準', '合格基準（数値の基準と、基準の文。〇×の項目は基準の文）', (x) => KK.calSpec.criteriaText(x.m), 32);
  V('point', '基準の文', '基準の文だけ（「スムーズに開閉できること」など）', (x) => x.m.criteria || '', 32.5);
  V('point', '測定値', '測った値（複数回は ／ で区切る）', (x) => (x.m.values || []).filter((v) => v !== '').join(' ／ '), 33);
  V('point', '測定値1', '1 回目の値（2 回目以降は {測定値2}…）', (x) => x.m.values?.[0] || '', 34);
  V('point', '平均', '平均（数値の項目）', (x) => fmt(x.m.stats?.mean, x.m.digits), 35);
  V('point', '最大', '最大', (x) => fmt(x.m.stats?.max, x.m.digits), 36);
  V('point', '最小', '最小', (x) => fmt(x.m.stats?.min, x.m.digits), 37);
  V('point', '器差', '器差（測定値 − 基準値。複数回は ／ で区切る）', (x) => (x.m.errors || []).join(' ／ '), 38);
  V('point', '判定', '〇・×・－', (x) => MARK[x.m.kind === 'judge' ? x.m.mark : x.m.result] || '', 39);
  V('point', '標準器', 'この点に使った標準器', (x) => (x.m.stdLabels || []).join('、'), 40);
  V('point', '単位', '単位', (x) => x.m.unit || '', 41);

  function fmt(v, digits) {
    if (v === undefined || v === null || v === '') return '';
    const n = Number(v); if (!Number.isFinite(n)) return String(v);
    return digits === '' || digits == null ? String(v) : n.toFixed(Number(digits));
  }
  function locPath(id) {
    const names = [];
    for (let l = repo().locations.get(id), g = 0; l && g < 20; l = repo().locations.get(l.parentId), g++) names.unshift(l.name);
    return names.join(' › ');
  }

  /** 文字の {名前} を埋める。見出しの項目（実施者・温度…）は、その項目の名前で使える */
  function fill(text, ctx) {
    return String(text ?? '').replace(/\{([^{}]+)\}/g, (all, key) => {
      const k = key.trim();
      const m = /^測定値(\d+)$/.exec(k);
      if (m && ctx.m) return ctx.m.values?.[Number(m[1]) - 1] ?? '';
      const hf = KK.calRun.headerFields().find((f) => f.label === k);
      if (hf) return String((hf.id === 'temp' && ctx.entry?.temp) || (ctx.run?.header?.[hf.id] ?? '')); // 温度は、機器の行では測ったときの値
      const scopes = ctx.m ? ['point', 'device', 'run'] : ctx.asset ? ['device', 'run'] : ['run'];
      for (const s of scopes) { const v = KK.reportVars.get(`${s}:${k}`); if (v) { try { return v.get(ctx) ?? ''; } catch { return ''; } } }
      return all; // 知らない名前はそのまま（様式の打ち間違いに気づける）
    });
  }
  /** 使える変数の一覧（帯ごと）。見出しの項目を足す */
  function varsFor(bandId) {
    const scopes = bandId === 'point' ? ['point', 'device', 'run'] : bandId === 'device' ? ['device', 'run'] : ['run'];
    const hf = KK.calRun.headerFields().map((f) => ({ id: `hdr:${f.id}`, scope: 'run', key: f.label, desc: `見出しの項目${f.unit ? `（${f.unit}）` : ''}` }));
    return scopes.map((s) => ({ scope: s, list: [...KK.reportVars.list().filter((v) => v.scope === s), ...(s === 'run' ? hf : [])] }));
  }
  /** 様式の中の知らない変数 */
  function unknownVars(tpl) {
    const known = new Set([...KK.reportVars.list().map((v) => v.key), ...KK.calRun.headerFields().map((f) => f.label)]);
    const out = new Set();
    BANDS.forEach((b) => (tpl.bands[b.id]?.rows || []).forEach((r) => r.cells.forEach((c) => {
      String(c.t || '').replace(/\{([^{}]+)\}/g, (_, k) => { const t = k.trim(); if (!known.has(t) && !/^測定値\d+$/.test(t)) out.add(t); return ''; });
    })));
    return [...out];
  }

  // ── 様式 ──
  const C = (t, span = 1, o = {}) => ({ t, span, align: 'left', valign: 'middle', bold: false, size: 9, border: 'all', bg: '', ...o });
  function defaultTemplate() {
    const H = { bold: true, bg: '#eef3f9', align: 'center' };
    return {
      id: 'rpt-main', name: '社内校正記録表', paper: 'A4', orient: 'portrait', margin: { t: 12, r: 12, b: 12, l: 15 },
      cols: [26, 15, 22, 28, 15, 10, 30, 22], // mm（合計 168）
      bands: {
        page: { rows: [
          { h: 11, cells: [C('社内校正記録表', 8, { align: 'center', bold: true, size: 16, border: 'none' })] },
          { h: 7, cells: [C('ライン', 1, H), C('{設置先}', 3), C('校正完了日', 2, H), C('{校正完了日}', 2, { align: 'center' })] },
          { h: 7, cells: [C('実施者', 1, H), C('{実施者}', 1, { align: 'center' }), C('承認者', 1, H), C('{承認者}', 1, { align: 'center' }), C('温度', 2, H), C('{温度} ℃', 2, { align: 'center' })] },
          { h: 3, cells: [C('', 8, { border: 'none' })] }
        ] },
        device: { rows: [
          { h: 7, cells: [C('{分類}　{管理番号}', 3, { bold: true, size: 10, bg: '#dfe8f3' }), C('型式 {型式}', 2, { bg: '#dfe8f3' }), C('校正日 {校正日}', 2, { bg: '#dfe8f3' }), C('{総合判定}', 1, { bold: true, align: 'center', size: 10, bg: '#dfe8f3' })] },
          { h: 6, cells: [C('項目', 1, H), C('基準値', 1, H), C('合格基準', 1, H), C('測定値', 1, H), C('器差', 1, H), C('判定', 1, H), C('標準器', 2, H)] }
        ] },
        point: { rows: [
          { h: 6, cells: [C('{項目}'), C('{基準値}', 1, { align: 'right' }), C('{合格基準}', 1, { align: 'center' }), C('{測定値}', 1, { align: 'right' }), C('{器差}', 1, { align: 'right' }), C('{判定}', 1, { align: 'center', bold: true }), C('{標準器}', 2, { size: 8 })] }
        ] },
        remarks: { rows: [
          { h: 6, cells: [C('備考', 8, { bold: true, bg: '#eef3f9' })] },
          { h: 10, cells: [C('{備考}', 8, { size: 9, valign: 'top' })] }
        ] },
        footer: { rows: [
          { h: 6, cells: [C('出力日 {出力日}', 4, { border: 'none', size: 8 }), C('{ページ} ／ {総ページ}', 4, { border: 'none', size: 8, align: 'right' })] }
        ] }
      }
    };
  }
  const report = {
    PAPER, BANDS, BORDERS, ALIGNS, VALIGNS,
    cell: C,
    defaultTemplate,
    MAIN: 'rpt-main',
    /**
     * 様式は複数持てる。'rpt-main'（標準の様式）は消せず、保存していなければ既定の中身を使う。
     * ラインごとに使う様式を覚える（meta の reportByLoc：{ locationId: 様式id }）。覚えていなければ標準の様式。
     */
    list() {
      const stored = repo().reports.list().filter((r) => r.id !== 'rpt-main');
      const main = repo().reports.get('rpt-main') || defaultTemplate();
      return [main, ...stored].map((t) => ({ id: t.id, name: t.name || '（名前なし）' }));
    },
    /** 様式（無い id なら標準の様式） */
    template(id = 'rpt-main') {
      const t = repo().reports.get(id) || (id !== 'rpt-main' ? repo().reports.get('rpt-main') : null);
      return t ? normalize(t) : defaultTemplate();
    },
    async save(tpl) {
      const id = tpl.id || 'rpt-main';
      const prev = repo().reports.get(id) || null;
      await repo().reports.save({ ...normalize(tpl), id, updatedAt: U.nowIso() });
      return () => (prev ? repo().reports.save(prev) : repo().commit([repo().del('reports', id)], 'reports'));
    },
    /** 既定の中身に戻す（名前は残す）。標準の様式は保存を消す */
    async reset(id = 'rpt-main') {
      const prev = repo().reports.get(id); if (!prev) return () => {};
      if (id === 'rpt-main') await repo().commit([repo().del('reports', id)], 'reports');
      else await repo().reports.save({ ...defaultTemplate(), id, name: prev.name, updatedAt: U.nowIso() });
      return () => repo().reports.save(prev);
    },
    /** 既定の中身から変えたか（標準の様式は保存があるか） */
    isCustom(id = 'rpt-main') {
      const t = repo().reports.get(id); if (!t) return false;
      if (id === 'rpt-main') return true;
      const body = (x) => { const { cols, margin, paper, orient, bands } = normalize(x); return JSON.stringify({ cols, margin, paper, orient, bands }); };
      return body(t) !== body(defaultTemplate());
    },
    /** 写して新しい様式を作る。新しい id を返す */
    async duplicate(id, name) {
      const src = report.template(id);
      const nid = U.uid('rpt-');
      const nm = String(name || '').trim() || `${src.name}（写し）`;
      await repo().reports.save({ ...src, id: nid, name: nm, order: Date.now(), createdAt: U.nowIso(), updatedAt: U.nowIso() });
      return nid;
    },
    async rename(id, name) {
      const nm = String(name || '').trim(); if (!nm) throw new Error('名前を入れてください');
      if (report.list().some((t) => t.id !== id && t.name === nm)) throw new Error('同じ名前の様式があります');
      const prev = repo().reports.get(id) || null;
      await repo().reports.save({ ...report.template(id), id, name: nm, updatedAt: U.nowIso() });
      return () => (prev ? repo().reports.save(prev) : repo().commit([repo().del('reports', id)], 'reports'));
    },
    /** 消す（標準の様式は消せない）。この様式を使っていたラインは標準の様式に戻る。取り消し用の関数を返す */
    async remove(id) {
      if (id === 'rpt-main') throw new Error('標準の様式は消せません（中身は「既定の様式に戻す」で戻せます）');
      const prev = repo().reports.get(id); if (!prev) throw new Error('見つかりません');
      const map = { ...repo().settings.get('reportByLoc', {}) };
      const prevMap = { ...map };
      Object.keys(map).forEach((k) => { if (map[k] === id) delete map[k]; });
      await repo().commit([repo().del('reports', id)], 'reports');
      await repo().settings.set('reportByLoc', map);
      return async () => { await repo().reports.save(prev); await repo().settings.set('reportByLoc', prevMap); };
    },
    /** ラインで使う様式 */
    forLoc(locId) { const id = repo().settings.get('reportByLoc', {})[locId]; return id && repo().reports.get(id) ? id : 'rpt-main'; },
    async setForLoc(locId, id) {
      const map = { ...repo().settings.get('reportByLoc', {}) };
      if (!id || id === 'rpt-main') delete map[locId]; else map[locId] = id;
      await repo().settings.set('reportByLoc', map);
    },
    /** その様式を使うラインの数 */
    usage(id) { return Object.values(repo().settings.get('reportByLoc', {})).filter((x) => x === id).length; },
    fill, varsFor, unknownVars, paperSize, contentWidth, bandHeight,
    build, paginate, deviceHeight, renderPages, layout
  };

  function normalize(t) {
    const d = defaultTemplate();
    const x = JSON.parse(JSON.stringify(t));
    x.cols = Array.isArray(x.cols) && x.cols.length ? x.cols.map((n) => Math.max(3, Number(n) || 10)) : d.cols;
    x.margin = { ...d.margin, ...(x.margin || {}) };
    x.paper = PAPER[x.paper] ? x.paper : 'A4';
    x.orient = x.orient === 'landscape' ? 'landscape' : 'portrait';
    x.bands = x.bands || {};
    BANDS.forEach((b) => {
      const band = x.bands[b.id] || (x.bands[b.id] = { rows: [] });
      band.rows = (band.rows || []).map((r) => ({ h: Math.max(3, Number(r.h) || 6), cells: (r.cells || []).map((c) => ({ ...C(''), ...c, span: Math.max(1, Number(c.span) || 1) })) }));
    });
    return x;
  }
  function paperSize(t) { const p = PAPER[t.paper] || PAPER.A4; return t.orient === 'landscape' ? { w: p.h, h: p.w } : { ...p }; }
  function contentWidth(t) { return t.cols.reduce((s, n) => s + n, 0); }
  function bandHeight(t, id) { return (t.bands[id]?.rows || []).reduce((s, r) => s + r.h, 0); }

  // ── 中身を組む ──
  /** 回から帳票の材料を作る：{ run, loc, devices: [{ asset, event, entry }] } */
  function build(runId) {
    const r = repo().calruns.get(runId); if (!r) throw new Error('校正の回が見つかりません');
    const devices = KK.calRun.reportAssets(r).map((a) => {
      const entry = r.entries[a.id];
      const event = entry?.eventId ? repo().events.get(entry.eventId) : null;
      return event ? { asset: a, event, entry } : null;
    }).filter(Boolean);
    return { run: r, loc: repo().locations.get(r.locationId), devices };
  }

  /** 測定点の行の高さ：文が長ければ、縮めすぎずに読める大きさ（READ_PT）で入る高さまで伸ばす */
  const READ_PT = 7;
  function pointHeights(t, ctx) {
    return (t.bands.point?.rows || []).map((row) => {
      let col = 0;
      return row.cells.reduce((h, c) => {
        const width = t.cols.slice(col, col + c.span).reduce((s, n) => s + n, 0); col += c.span;
        if (!width) return h;
        const mm = Math.min(c.size, READ_PT) * 0.3528;
        const lines = lineCount(fill(c.t, ctx), mm, width);
        return lines > 1 ? Math.max(h, Math.ceil((lines * mm * 1.25 + 0.6) * 2) / 2) : h;
      }, row.h);
    });
  }
  const pointCtx = (data, d, m) => ({ run: data.run, loc: data.loc, devices: data.devices, asset: d.asset, event: d.event, entry: d.entry, m });
  /** 機器 1 台分の高さ（見出し＋測定点の行。長い基準の文で伸びた分も入れる） */
  function deviceHeight(t, data, d) {
    return (d.event.measurements || []).reduce((s, m) => s + pointHeights(t, pointCtx(data, d, m)).reduce((x, h) => x + h, 0), bandHeight(t, 'device'));
  }

  /**
   * ページ割り。機器はページで分けない。入らなければ次のページへ。
   * 返す値：{ pages: [{ devices, remarksH }], warn: [] }
   */
  function paginate(t, data) {
    const size = paperSize(t);
    const usable = size.h - t.margin.t - t.margin.b;
    const fixed = bandHeight(t, 'page') + bandHeight(t, 'footer') + bandHeight(t, 'remarks');
    const room = usable - fixed;
    const devH = (d) => deviceHeight(t, data, d);
    const pages = []; const warn = [];
    let cur = { devices: [], used: 0 };
    data.devices.forEach((d) => {
      const h = devH(d);
      if (h > room) warn.push(`${R().identity(d.asset)} は 1 ページに入りきりません（行の高さを詰めるか、用紙を大きくしてください）`);
      if (cur.devices.length && cur.used + h > room) { pages.push(cur); cur = { devices: [], used: 0 }; }
      cur.devices.push(d); cur.used += h;
    });
    if (cur.devices.length || !pages.length) pages.push(cur);
    if (room <= 0) warn.push('頭・終わり・備考の帯だけで用紙の高さを超えています');
    pages.forEach((p) => { p.remarksH = Math.max(bandHeight(t, 'remarks'), usable - bandHeight(t, 'page') - bandHeight(t, 'footer') - p.used); });
    return { pages, warn };
  }

  // ── 描く（HTML。画面の確かめと印刷で同じものを使う） ──
  const esc = U.esc;
  /** 折り返したときの行数。mm は文字の大きさ。全角が混じる文は、行末に半端な文字を置けない分も見込む */
  function lineCount(text, mm, widthMm) {
    const perLine = Math.max(1, widthMm - 2.4) / mm;
    return String(text).split('\n').reduce((n, p) => {
      const em = [...p].reduce((s, ch) => s + (/[ -~]/.test(ch) ? 0.55 : 1), 0);
      return n + (em <= perLine ? 1 : Math.ceil(em / Math.max(1, /[^ -~]/.test(p) ? Math.floor(perLine) : perLine)));
    }, 0);
  }
  /**
   * 文字がセルに入りきらないときは、文字を小さくして収める（下限 5.5pt）。
   * 幅の見積り：全角は文字の大きさと同じ、半角はその 0.55 倍（1pt = 0.3528mm）。
   */
  function fitSize(text, size, widthMm, heightMm) {
    let pt = size;
    while (pt > 5.5) {
      const mm = pt * 0.3528;
      const lines = Math.max(1, Math.floor(heightMm / (mm * 1.25)));
      if (lineCount(text, mm, widthMm) <= lines) break;
      pt -= 0.5;
    }
    return pt;
  }
  function rowHtml(t, row, ctx, band, ri, h, design) {
    let col = 0;
    const tds = row.cells.map((c, ci) => {
      const span = Math.min(c.span, t.cols.length - col);
      const width = t.cols.slice(col, col + span).reduce((s, n) => s + n, 0);
      col += span;
      if (span <= 0) return '';
      const txt = fill(c.t, ctx);
      const pt = fitSize(txt, c.size, width, h);
      const cls = `rp-c rp-b-${c.border}${design ? ' rp-c--d' : ''}`;
      const st = `text-align:${c.align};vertical-align:${c.valign === 'top' ? 'top' : 'middle'};font-weight:${c.bold ? 700 : 400};font-size:${pt}pt;${c.bg ? `background:${c.bg};` : ''}`;
      return `<td colspan="${span}" class="${cls}" style="${st}"${design ? ` data-band="${band}" data-row="${ri}" data-cell="${ci}"` : ''}${pt < c.size ? ` title="入りきらないため ${pt}pt に縮めています"` : ''}><div class="rp-t" style="max-height:${h}mm">${esc(txt)}</div></td>`;
    }).join('');
    const pad = col < t.cols.length ? `<td colspan="${t.cols.length - col}" class="rp-c rp-b-none"></td>` : '';
    return `<tr style="height:${h}mm">${tds}${pad}</tr>`;
  }
  /** 帯の行を、高さを決めた形で並べる：[{ row, ctx, band, ri, h }]（画面・印刷・Excel で同じ割り付けを使う） */
  function bandRows(t, id, ctx, stretchTo = 0, heights = null) {
    const rows = t.bands[id]?.rows || [];
    const base = rows.reduce((s, r) => s + r.h, 0);
    return rows.map((row, ri) => ({ row, ctx, band: id, ri, h: heights ? heights[ri] : (stretchTo && ri === rows.length - 1) ? row.h + (stretchTo - base) : row.h }));
  }
  /** 割り付け済みのページ：{ pages: [[行…]], warn } */
  function pageRows(t, data) {
    const { pages, warn } = paginate(t, data);
    return { warn, pages: pages.map((p, i) => {
      const remarks = KK.calRun.remarks(data.run, p.devices.map((d) => d.asset));
      const base = { run: data.run, loc: data.loc, devices: data.devices, pageNo: i + 1, pageCount: pages.length, remarks };
      return [
        ...bandRows(t, 'page', base),
        ...p.devices.flatMap((d) => {
          const dc = { ...base, asset: d.asset, event: d.event, entry: d.entry };
          return [...bandRows(t, 'device', dc), ...(d.event.measurements || []).flatMap((m) => bandRows(t, 'point', { ...dc, m }, 0, pointHeights(t, { ...dc, m })))];
        }),
        ...bandRows(t, 'remarks', base, p.remarksH),
        ...bandRows(t, 'footer', base)
      ];
    }) };
  }
  /** ページの HTML の配列 */
  function renderPages(t, data, opt = {}) {
    const design = !!opt.design;
    const { pages, warn } = pageRows(t, data);
    const size = paperSize(t);
    const colg = `<colgroup>${t.cols.map((w) => `<col style="width:${w}mm">`).join('')}</colgroup>`;
    const html = pages.map((rows) => `<div class="rp-page" style="width:${size.w}mm;height:${size.h}mm;padding:${t.margin.t}mm ${t.margin.r}mm ${t.margin.b}mm ${t.margin.l}mm">
        <table class="rp-table" style="width:${contentWidth(t)}mm">${colg}<tbody>${rows.map((x) => rowHtml(t, x.row, x.ctx, x.band, x.ri, x.h, design)).join('')}</tbody></table></div>`);
    return { pages: html, warn, size };
  }
  /**
   * Excel に出すための割り付け（KK.xlsx.build に渡す形）。位置と幅は mm、文字は pt。
   * 値・行の高さ・改ページは画面や PDF と同じ。
   */
  function layout(t, data) {
    const pages = pageRows(t, data).pages.map((rows) => ({ rows: rows.map(({ row, ctx, h }) => {
      let col = 0; const cells = [];
      row.cells.forEach((c) => {
        const x = t.cols.slice(0, col).reduce((s, n) => s + n, 0);
        const span = Math.min(c.span, t.cols.length - col); if (span <= 0) return;
        const w = t.cols.slice(col, col + span).reduce((s, n) => s + n, 0); col += span;
        const text = fill(c.t, ctx);
        cells.push({ x, w, text, bold: !!c.bold, align: c.align, valign: c.valign, border: c.border, bg: c.bg || '', pt: fitSize(text, c.size, w, h) });
      });
      return { h, cells };
    }) }));
    return { size: { ...paperSize(t), paper: t.paper }, margin: t.margin, width: contentWidth(t), pages };
  }

  KK.report = report;
})();
