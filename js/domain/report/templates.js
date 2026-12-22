/* ── 帳票のひな形 ──
   { id, name, paper:'A4'|'A3', orient:'portrait'|'landscape', font 文字の大きさ(pt), dateFmt, footer, blocks: [{ id, type, … }] }
   利用者が自由に作り替える。設定（reportTemplates）に置き、書き出しにも含める。何も作っていなければ見本を出す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const uid = () => KK.util.uid('rb');
  const col = (...a) => KK.reportBlocks.col(...a);
  const KEY = 'reportTemplates';
  const block = (type, props) => ({ id: uid(), type, ...KK.reportBlocks.get(type).create(), ...props });
  const base = (name, orient, blocks) => ({ id: KK.util.uid('rt'), name, paper: 'A4', orient, font: 10, dateFmt: 'YYYY/MM/DD', footer: '{ページ} / {総ページ}', blocks });
  const stamp = () => block('stamp');
  const info = () => block('info', { perRow: 3, items: [
    { label: '設置先', value: '{設置先}' }, { label: '校正日', value: '{ラインの校正日}' }, { label: '総合判定', value: '{総合判定}' },
    { label: '台数', value: '{台数} 台（合格 {合格数}・不合格 {不合格数}）' }, { label: '温度', value: '{ラインの温度}' }, { label: '発行日', value: '{発行日}' },
    { label: '標準器', value: '{標準器の一覧}' }] });
  const list = () => block('list', { columns: [col('No.', null, 5, 'center'), col('管理番号', null, 11), col('分類', null, 14), col('型式', null, 22), col('測定範囲', null, 13), col('結果', null, 8, 'center'), col('次回期限', null, 11, 'center'), col('備考', '校正日 {校正日}　{所見}', 26)] });

  /** 見本。足すときはここに 1 つ書く */
  const samples = [
    { id: 'line', label: 'ライン校正一覧表', make: () => base('ライン校正一覧表', 'landscape', [stamp(), block('title', { text: '{ライン名}　校正一覧表' }), info(), list()]) },
    { id: 'detail', label: 'ライン校正成績書（測定値つき）', make: () => base('ライン校正成績書', 'portrait', [stamp(), block('title', { text: '校正成績書　{ライン名}' }), block('info', { ...info(), perRow: 2 }),
      block('list', { columns: [col('No.', null, 6, 'center'), col('管理番号', null, 14), col('分類', null, 20), col('結果', null, 11, 'center'), col('温度(℃)', '{温度}', 11, 'center'), col('備考', '校正日 {校正日}　{所見}', 38)] }), block('measures')]) },
    { id: 'blank', label: '白紙から', make: () => base('新しい帳票', 'portrait', [block('title', { text: '{ライン名}' })]) }
  ];

  const list_ = () => KK.repo.settings.get(KEY, null);
  let initial = null; // まだ保存していないときの見本（開くたびに id が変わらないように持っておく）
  const templates = {
    samples, block,
    list() { const l = list_(); if (l && l.length) return l; return initial || (initial = samples.slice(0, 2).map((s) => s.make())); },
    get: (id) => templates.list().find((t) => t.id === id) || templates.list()[0],
    save: (all) => KK.repo.settings.set(KEY, JSON.parse(JSON.stringify(all)))
  };
  KK.reportTemplates = templates;

  const SIZES = { A4: [210, 297], A3: [297, 420] };
  const MARGIN = 12;
  /** 用紙の大きさ（mm） */
  const pageSize = (t) => { const [s, l] = SIZES[t.paper] || SIZES.A4; const [w, h] = t.orient === 'landscape' ? [l, s] : [s, l]; return { w, h, margin: MARGIN, inner: w - MARGIN * 2 }; };

  /** ひな形とデータから、割り付け前の中身を作る。{ groups, unknown: [分からない変数] } */
  function compile(t, data) {
    const ctx = { data, dateFmt: t.dateFmt, unknown: new Set() };
    const groups = t.blocks.flatMap((b) => { const type = KK.reportBlocks.get(b.type); return type ? type.build(b, ctx).map((g) => ({ head: [], gap: 4, ...g, blockId: b.id })) : []; });
    return { groups, unknown: [...ctx.unknown] };
  }
  KK.reportCompile = { compile, pageSize };
})();
