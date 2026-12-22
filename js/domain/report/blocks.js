/* ── 帳票の部品 ──
   帳票は部品（ブロック）を上から並べたもの。部品の種類を足すときは KK.reportBlocks.register() だけでよい。
   build(b, ctx) は「まとまり」の配列を返す。画面・印刷・Excel はすべて同じものから作る（見た目がずれないように）。
     まとまり { head: [行], rows: [行], newPage, gap }　head はページをまたいだときに繰り返す見出し
     行 [セル]　セル { x, w（用紙の幅に対する %）, text, align, bold, border, shade, size, ng, part（押したときに編集する場所） } */
(function () {
  'use strict';
  const KK = window.KK;
  const fill = (t, scope, ctx) => KK.reportVars.fill(t, scope, ctx);
  const isNg = (t) => t === '不合格' || t === '×';
  const reg = KK.createRegistry('reportBlocks');
  KK.reportBlocks = reg;

  /** 列の幅（比）を % にする。合計がちょうど 100 になるよう最後の列で合わせる */
  function spread(cols, from = 0, width = 100) {
    const sum = cols.reduce((n, c) => n + (Number(c.width) || 10), 0) || 1; let x = from;
    return cols.map((c, i) => { const w = i === cols.length - 1 ? from + width - x : Math.round(((Number(c.width) || 10) / sum) * width * 2) / 2; const out = { x, w }; x += w; return out; });
  }
  const headRow = (cols, pos, ctx) => cols.map((c, i) => ({ ...pos[i], text: fill(c.label, 'line', ctx), align: 'center', bold: true, border: true, shade: true, part: i }));
  const bodyRow = (cols, pos, scope, ctx) => cols.map((c, i) => { const text = fill(c.value, scope, ctx); return { ...pos[i], text, align: c.align || 'left', border: true, ng: isNg(text), part: i }; });
  const col = (label, value, width, align = 'left') => ({ label, value: value ?? `{${label}}`, width, align });

  reg.register({
    id: 'title', order: 1, label: '表題', icon: 'fa-heading', scope: 'line',
    create: () => ({ text: '表題', size: 'l', align: 'center' }),
    build: (b, ctx) => [{ rows: [[{ x: 0, w: 100, text: fill(b.text, 'line', ctx), align: b.align, bold: true, size: b.size, part: 0 }]] }]
  });
  reg.register({
    id: 'info', order: 2, label: '見出しの情報', icon: 'fa-table-cells-large', scope: 'line',
    create: () => ({ perRow: 2, items: [{ label: '設置先', value: '{設置先}' }, { label: '校正日', value: '{ラインの校正日}' }] }),
    build(b, ctx) {
      const n = Math.max(1, Number(b.perRow) || 2); const w = 100 / n; const lw = Math.min(14, w * 0.4); const rows = [];
      for (let i = 0; i < b.items.length; i += n) {
        rows.push(b.items.slice(i, i + n).flatMap((it, j, line) => {
          const last = i + j === b.items.length - 1 && line.length < n; // 最後の段に空きがあれば、右端まで広げる
          return [{ x: j * w, w: lw, text: fill(it.label, 'line', ctx), bold: true, border: true, shade: true, align: 'left', part: i + j },
            { x: j * w + lw, w: (last ? 100 - j * w : w) - lw, text: fill(it.value, 'line', ctx), border: true, align: 'left', part: i + j, ng: isNg(fill(it.value, 'line', ctx)) }];
        }));
      }
      return [{ rows }];
    }
  });
  reg.register({
    id: 'list', order: 3, label: '機器の一覧', icon: 'fa-table-list', scope: 'asset', hint: '1 行に機器 1 台',
    create: () => ({ columns: [col('No.', null, 5, 'center'), col('管理番号', null, 12), col('分類', null, 16), col('結果', null, 9, 'center'), col('備考', '校正日 {校正日}　{所見}', 30)] }),
    build(b, ctx) {
      const pos = spread(b.columns);
      return [{ head: [headRow(b.columns, pos, ctx)], rows: ctx.data.rows.map((row) => bodyRow(b.columns, pos, 'asset', { ...ctx, row })) }];
    }
  });
  reg.register({
    id: 'measures', order: 4, label: '測定値の明細', icon: 'fa-ruler', scope: 'measure', hint: '機器ごとに、測定項目を 1 行ずつ',
    create: () => ({ head: '{管理番号}　{分類}　{型式}　校正日 {校正日}　温度 {温度} ℃　{結果}', newPage: false,
      columns: [col('項目', null, 20), col('基準値', null, 14, 'right'), col('合格範囲', null, 24), col('読み', null, 26, 'right'), col('誤差', null, 14, 'right'), col('合否', null, 10, 'center')] }),
    build(b, ctx) {
      const pos = spread(b.columns);
      return ctx.data.rows.filter((r) => r.measures.length).map((row, i) => {
        const c = { ...ctx, row };
        // 短い表は途中で切らない（見出しと行を見比べやすいように）
        return { newPage: !!b.newPage && i > 0, gap: 3, keep: row.measures.length <= 15,
          head: [[{ x: 0, w: 100, text: fill(b.head, 'asset', c), bold: true, align: 'left', part: 'head' }], headRow(b.columns, pos, c)],
          rows: row.measures.map((m) => bodyRow(b.columns, pos, 'measure', { ...c, m })) };
      });
    }
  });
  reg.register({
    id: 'text', order: 5, label: '文章', icon: 'fa-align-left', scope: 'line',
    create: () => ({ text: '', size: 'm', align: 'left', border: false }),
    build: (b, ctx) => [{ rows: [[{ x: 0, w: 100, text: fill(b.text, 'line', ctx), align: b.align, size: b.size, border: !!b.border, part: 0 }]] }]
  });
  reg.register({
    id: 'stamp', order: 6, label: '押印の枠', icon: 'fa-stamp', scope: 'line',
    create: () => ({ labels: ['承認', '確認', '作成'] }),
    build(b, ctx) {
      const w = 9; const x0 = 100 - b.labels.length * w;
      const row = (o) => b.labels.map((t, i) => ({ x: x0 + i * w, w, border: true, align: 'center', part: i, ...o(t) }));
      return [{ keep: true, rows: [row((t) => ({ text: fill(t, 'line', ctx), shade: true })), row(() => ({ text: '', tall: true }))] }];
    }
  });
  reg.col = col;
})();
