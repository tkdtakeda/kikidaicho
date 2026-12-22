/* ── 帳票の割り付けと、紙の見た目 ──
   行の高さを実際に測ってページに分ける。画面・印刷・Excel はこの結果をそのまま使う。
   表がページをまたぐときは見出しを繰り返し、見出しだけがページの下に残らないようにする。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const PX = 96 / 25.4;
  const FOOT = 6; // 下の欄の高さ（mm）

  // 画面と印刷用の枠の両方で使う（印刷用の枠は別の文書なので、文字で持つ）
  const CSS = `
  .rp { position: relative; box-sizing: border-box; background: #fff; color: #1d232b; font-family: "Yu Gothic", "Yu Gothic UI", "Meiryo", "Hiragino Sans", sans-serif; line-height: 1.35; overflow: hidden; }
  .rp__row { position: relative; display: flex; box-sizing: border-box; }
  .rp__cell { box-sizing: border-box; flex: none; display: flex; flex-direction: column; justify-content: center; padding: 0.8mm 1.2mm; white-space: pre-wrap; overflow-wrap: anywhere; min-height: 1.35em; }
  .rp__cell.is-border { outline: 0.25mm solid #6b7685; outline-offset: -0.125mm; } /* 隣と線が重なるように、枠は幅に数えない */
  .rp__cell.is-shade { background: #eef1f5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rp__cell.is-bold, .rp__cell.is-ng { font-weight: 700; } .rp__cell.is-ng { color: #a8322a; }
  .rp__cell.is-l { font-size: 1.7em; } .rp__cell.is-s { font-size: 0.85em; } .rp__cell.is-tall { min-height: 15mm; }
  .rp__foot { position: absolute; left: 0; right: 0; bottom: 5mm; text-align: center; font-size: 9pt; }`;

  function rowHtml(row, blockId) {
    let at = 0;
    return `<div class="rp__row"${blockId ? ` data-block="${esc(blockId)}"` : ''}>${row.map((c) => {
      const gap = c.x - at; at = c.x + c.w;
      const cls = [c.border && 'is-border', c.shade && 'is-shade', c.bold && 'is-bold', c.ng && 'is-ng', c.size && `is-${c.size}`, c.tall && 'is-tall'].filter(Boolean).join(' ');
      return `<div class="rp__cell ${cls}" data-part="${esc(c.part ?? '')}" style="width:${c.w}%;${gap > 0.001 ? `margin-left:${gap}%;` : ''}text-align:${c.align || 'left'}">${esc(c.text)}</div>`;
    }).join('')}</div>`;
  }

  /** 行の高さを測る（px） */
  function measure(groups, size, font) {
    const box = document.createElement('div');
    box.className = 'rp'; box.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;width:${size.inner}mm;font-size:${font}pt`;
    box.innerHTML = groups.flatMap((g) => [...g.head, ...g.rows]).map((r) => rowHtml(r)).join('');
    document.body.appendChild(box);
    const hs = [...box.children].map((e) => e.getBoundingClientRect().height); box.remove();
    let i = 0;
    return groups.map((g) => ({ ...g, headH: g.head.map(() => hs[i++]), rowsH: g.rows.map(() => hs[i++]) }));
  }

  /** ひな形とデータ → 割り付け済みのページ */
  function layout(t, data) {
    ensureCss();
    const { groups, unknown } = KK.reportCompile.compile(t, data);
    const size = { ...KK.reportCompile.pageSize(t), paper: t.paper };
    const limit = (size.h - size.margin * 2 - FOOT) * PX;
    const pages = []; let page = null; let used = 0;
    const open = () => { page = { rows: [] }; used = 0; pages.push(page); };
    const put = (cells, h, blockId) => { page.rows.push({ cells, h, blockId }); used += h; };
    const sum = (l) => l.reduce((n, h) => n + h, 0);
    open();
    measure(groups, size, t.font).forEach((g) => {
      const headH = sum(g.headH); const gap = page.rows.length ? g.gap * PX : 0;
      const whole = headH + sum(g.rowsH);
      const need = g.keep && whole <= limit ? whole : headH + (g.rowsH[0] || 0);
      if (page.rows.length && (g.newPage || used + gap + need > limit)) open(); else if (gap) put([], gap);
      const head = () => g.head.forEach((r, i) => put(r, g.headH[i], g.blockId));
      head();
      g.rows.forEach((r, i) => { if (i && used + g.rowsH[i] > limit) { open(); head(); } put(r, g.rowsH[i], g.blockId); });
    });
    return { pages, size, font: t.font, footer: KK.reportVars.fill(t.footer, 'line', { data, dateFmt: t.dateFmt }), unknown: unknown.filter((u) => !['{ページ}', '{総ページ}'].includes(u)) };
  }

  const pagesHtml = (l) => l.pages.map((p, i) => `<section class="rp" style="width:${l.size.w}mm;height:${l.size.h}mm;padding:${l.size.margin}mm;font-size:${l.font}pt">
      ${p.rows.map((r) => (r.cells.length ? rowHtml(r.cells, r.blockId) : `<div style="height:${r.h}px"></div>`)).join('')}
      ${l.footer ? `<div class="rp__foot">${esc(l.footer.replace(/\{ページ\}/g, i + 1).replace(/\{総ページ\}/g, l.pages.length))}</div>` : ''}</section>`).join('');

  function ensureCss() { if (!document.getElementById('rpCss')) { const s = document.createElement('style'); s.id = 'rpCss'; s.textContent = CSS; document.head.appendChild(s); } }

  /** 印刷用の文書（このページとは別の枠で刷る） */
  const printDoc = (l, title) => `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page { size: ${l.size.w}mm ${l.size.h}mm; margin: 0; } html, body { margin: 0; } ${CSS}
    .rp { break-after: page; } .rp:last-child { break-after: auto; }</style></head><body>${pagesHtml(l)}</body></html>`;
  function print(l, title) {
    document.getElementById('rpPrint')?.remove();
    const f = document.createElement('iframe'); f.id = 'rpPrint'; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    f.srcdoc = printDoc(l, title);
    const old = document.title; // PDF に保存するときのファイル名の候補になる
    f.onload = () => { const w = f.contentWindow; document.title = title; w.addEventListener('afterprint', () => { document.title = old; }); w.focus(); w.print(); document.title = old; };
    document.body.appendChild(f);
  }

  KK.reportPaper = { layout, pagesHtml, printDoc, print };
})();
