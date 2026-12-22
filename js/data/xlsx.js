/* ── Excel ファイル（.xlsx）の書き出し ──
   ZIP（zip.js）に XML を並べるだけの小さな書き出し。帳票の「割り付け済みのページ」を、同じ位置・高さ・改ページで 1 枚のシートにする。
   列は、全部の行の区切り位置を合わせて作り、行ごとにセルを結合する。値は文字のまま入れる（「25.000」の桁や番号の先頭の 0 を変えないため）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const PX = 96 / 25.4;
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  // XML に書けない制御文字は除く
  const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = (i) => { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  const n2 = (n) => Math.round(n * 100) / 100;
  // Excel の列の幅は、PC の文字の設定で数 % 変わる。右端が次のページへはみ出さないように、少し縮めて余白で受ける
  const SCALE_PCT = 94;
  const SCALE = { l: 1.7, m: 1, s: 0.85 };

  /** セルの見た目 → 書式の番号 */
  function styleBook(font) {
    const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>']; const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const pick = (list, s) => { const i = list.indexOf(s); return i >= 0 ? i : list.push(s) - 1; };
    return {
      of(c) {
        const f = pick(fonts, `<font>${c.bold || c.ng ? '<b/>' : ''}<sz val="${n2(font * (SCALE[c.size] || 1))}"/>${c.ng ? '<color rgb="FFA8322A"/>' : ''}<name val="Yu Gothic"/><family val="3"/><charset val="128"/></font>`);
        return pick(xfs, `<xf numFmtId="49" fontId="${f}" fillId="${c.shade ? 2 : 0}" borderId="${c.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${c.align || 'left'}" vertical="center" wrapText="1"/></xf>`);
      },
      xml: () => { const side = ['left', 'right', 'top', 'bottom'].map((s) => `<${s} style="thin"><color rgb="FF6B7685"/></${s}>`).join('');
        return `${HEAD}<styleSheet xmlns="${NS}"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`; }
    };
  }

  /** シート名に使えない文字を除く（31 文字まで） */
  const sheetName = (s) => String(s || '').replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || '帳票';

  /**
   * layout: { size: pageSize の値, font, footer, pages: [{ rows: [{ cells, h(px) }] }] } → Blob
   * cells が空の行は、すき間
   */
  async function build(layout, { name = '帳票' } = {}) {
    const { size, pages, font } = layout; const book = styleBook(font);
    const all = pages.flatMap((p) => p.rows);
    const cuts = [...new Set([0, 100, ...all.flatMap((r) => r.cells.flatMap((c) => [n2(c.x), n2(c.x + c.w)]))])].sort((a, b) => a - b);
    const at = new Map(cuts.map((c, i) => [c, i]));
    const merges = []; const breaks = []; let r = 0; let rows = '';
    pages.forEach((p, pi) => {
      if (pi) breaks.push(r);
      p.rows.forEach((row) => {
        r++;
        const cells = row.cells.slice().sort((a, b) => a.x - b.x).map((c) => {
          const s = book.of(c); const from = at.get(n2(c.x)); const to = Math.max(at.get(n2(c.x + c.w)) - 1, from);
          if (to > from) merges.push(`${colName(from)}${r}:${colName(to)}${r}`);
          return Array.from({ length: to - from + 1 }, (_, i) => (i || !c.text ? `<c r="${colName(from + i)}${r}" s="${s}"/>` : `<c r="${colName(from)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(c.text)}</t></is></c>`)).join('');
        }).join('');
        rows += `<row r="${r}" ht="${n2(Math.min(409, row.h * 0.75))}" customHeight="1">${cells}</row>`;
      });
    });
    const width = (i) => n2(((cuts[i + 1] - cuts[i]) / 100) * size.inner * PX / 7);
    const inch = (mm) => (mm / 25.4).toFixed(3);
    const foot = `&C&9${String(layout.footer || '').replace(/&/g, '&&').replace(/\{ページ\}/g, '&P').replace(/\{総ページ\}/g, '&N')}`;
    const last = `${colName(cuts.length - 2)}${Math.max(r, 1)}`; const sn = sheetName(name);
    const sheet = `${HEAD}<worksheet xmlns="${NS}"><dimension ref="A1:${last}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>
<cols>${cuts.slice(0, -1).map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(i)}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="${inch(size.margin - 6)}" right="${inch(size.margin - 6)}" top="${inch(size.margin - 2)}" bottom="${inch(size.margin)}" header="0.2" footer="0.25"/><pageSetup paperSize="${size.paper === 'A3' ? 8 : 9}" scale="${SCALE_PCT}" orientation="${size.w > size.h ? 'landscape' : 'portrait'}"/>${layout.footer ? `<headerFooter><oddFooter>${x(foot)}</oddFooter></headerFooter>` : ''}${breaks.length ? `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.map((b) => `<brk id="${b}" max="16383" man="1"/>`).join('')}</rowBreaks>` : ''}<ignoredErrors><ignoredError sqref="A1:${last}" numberStoredAsText="1"/></ignoredErrors></worksheet>`;
    const part = (name_, text) => ({ name: name_, blob: new Blob([text], { type: 'application/xml' }) });
    const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const zip = await KK.zip.build([
      part('[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${types}styles+xml"/></Types>`),
      part('_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
      part('xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${x(sn)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${x(sn.replace(/'/g, "''"))}'!$A$1:$${colName(cuts.length - 2)}$${Math.max(r, 1)}</definedName></definedNames></workbook>`),
      part('xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
      part('xl/worksheets/sheet1.xml', sheet), part('xl/styles.xml', book.xml())
    ]);
    return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  KK.xlsx = { build };
})();
