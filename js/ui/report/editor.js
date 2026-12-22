/* ── 帳票のレイアウトの編集（右の欄） ──
   紙の上の部品を押すと、その部品の設定だけを出す。何も選んでいなければ、用紙と部品の並びを出す。
   変数の名前は覚えなくてよい：「差し込む項目」を押すと、いま入力している欄に入る。
   保存・元に戻すは呼び出し側（window.js）の change(fn) に任せる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const B = () => KK.reportBlocks;

  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const segHtml = (k, cur, list) => `<div class="seg seg--small" role="group">${list.map(([v, icon, label, text]) => `<button type="button" class="seg__btn" data-set="${k}" data-v="${esc(v)}" aria-pressed="${String(cur) === String(v)}" title="${esc(label)}">${icon ? `<i class="fa-solid ${icon}"></i>` : ''}${text || ''}</button>`).join('')}</div>`;
  const ALIGN = [['left', 'fa-align-left', '左にそろえる'], ['center', 'fa-align-center', '中央にそろえる'], ['right', 'fa-align-right', '右にそろえる']];
  const SIZE = [['s', '', '小さい文字', '小'], ['m', '', '標準の文字', '中'], ['l', '', '大きい文字', '大']];
  const acts = (i, n, what) => `<span class="re-acts"><button type="button" class="btn btn--ghost btn--icon" data-up="${i}" title="${what}を前へ" ${i ? '' : 'disabled'}><i class="fa-solid fa-arrow-up"></i></button><button type="button" class="btn btn--ghost btn--icon" data-down="${i}" title="${what}を後ろへ" ${i < n - 1 ? '' : 'disabled'}><i class="fa-solid fa-arrow-down"></i></button><button type="button" class="btn btn--ghost btn--icon" data-cut="${i}" title="${what}を消す" ${n > 1 ? '' : 'disabled'}><i class="fa-solid fa-xmark"></i></button></span>`;
  /** 値を入れる欄。data-scope で使える変数が決まる */
  const val = (path, v, scope, label, area) => (area ? `<textarea class="input input--area" rows="4" data-p="${path}" data-scope="${scope}" aria-label="${label}">${esc(v)}</textarea>` : `<input class="input" data-p="${path}" data-scope="${scope}" value="${esc(v)}" aria-label="${label}">`);

  // ── 部品ごとの設定 ──
  const adder = (scope, data, what) => `<select class="input re-add" data-add-item aria-label="${what}を足す"><option value="">＋ ${what}を足す…</option>${KK.reportVars.groups(scope, data).map((g) => `<optgroup label="${esc(g.label)}">${g.names.map((n) => `<option>${esc(n)}</option>`).join('')}</optgroup>`).join('')}<option value="__blank">（空の${what}）</option></select>`;
  const columnsHtml = (b, scope, data) => `<div class="re-label">列（左から順に）</div>${b.columns.map((c, i) => `<div class="re-card" data-i="${i}"><div class="re-row">${val(`columns.${i}.label`, c.label, 'line', '見出し')}${acts(i, b.columns.length, '列')}</div>
      <div class="re-row">${val(`columns.${i}.value`, c.value, scope, '中身')}</div>
      <div class="re-row"><label class="re-inline">幅<input class="input re-num" type="number" min="1" max="100" data-p="columns.${i}.width" value="${esc(c.width)}"></label>${segHtml(`columns.${i}.align`, c.align || 'left', ALIGN)}</div></div>`).join('')}${adder(scope, data, '列')}`;
  const FORMS = {
    title: (b) => `<div class="field"><label>文字</label>${val('text', b.text, 'line', '表題')}</div><div class="re-row">${segHtml('size', b.size, SIZE)}${segHtml('align', b.align, ALIGN)}</div>`,
    text: (b) => `<div class="field"><label>文章</label>${val('text', b.text, 'line', '文章', true)}</div><div class="re-row">${segHtml('size', b.size, SIZE)}${segHtml('align', b.align, ALIGN)}</div><label class="chk"><input type="checkbox" data-p="border" ${b.border ? 'checked' : ''}>枠で囲む</label>`,
    info: (b, data) => `<label class="re-inline">1 段に並べる数${segHtml('perRow', b.perRow, [1, 2, 3, 4].map((n) => [n, '', `${n} つ`, String(n)]))}</label>
      ${b.items.map((it, i) => `<div class="re-card" data-i="${i}"><div class="re-row">${val(`items.${i}.label`, it.label, 'line', '見出し')}${acts(i, b.items.length, '項目')}</div><div class="re-row">${val(`items.${i}.value`, it.value, 'line', '中身')}</div></div>`).join('')}${adder('line', data, '項目')}`,
    list: (b, data) => columnsHtml(b, 'asset', data),
    measures: (b, data) => `<div class="field"><label>機器ごとの見出し</label>${val('head', b.head, 'asset', '機器ごとの見出し', true)}</div><label class="chk"><input type="checkbox" data-p="newPage" ${b.newPage ? 'checked' : ''}>機器ごとにページを分ける</label>${columnsHtml(b, 'measure', data)}`,
    stamp: (b) => `<div class="re-label">枠（左から順に）</div>${b.labels.map((l, i) => `<div class="re-row" data-i="${i}">${val(`labels.${i}`, l, 'line', '枠の名前')}${acts(i, b.labels.length, '枠')}</div>`).join('')}<button type="button" class="btn btn--small" data-add-label><i class="fa-solid fa-plus"></i>枠を足す</button>`
  };
  const LIST_KEY = { info: 'items', list: 'columns', measures: 'columns', stamp: 'labels' };

  function paperHtml(t) {
    return `<div class="field"><label>帳票の名前</label><input class="input" data-t="name" value="${esc(t.name)}"></div>
      <div class="re-row">${segHtml('t:orient', t.orient, [['portrait', '', 'たて長', 'たて'], ['landscape', '', 'よこ長', 'よこ']])}${segHtml('t:paper', t.paper, [['A4', '', 'A4', 'A4'], ['A3', '', 'A3', 'A3']])}${segHtml('t:font', t.font, [[8, '', '小さい文字', '小'], [10, '', '標準の文字', '中'], [12, '', '大きい文字', '大']])}</div>
      <div class="field"><label>日付の書き方</label><select class="input" data-t="dateFmt">${opts(KK.dateFmt.PRESETS.filter((p) => KK.dateFmt.need(p.pattern) === 'day').map((p) => [p.pattern, KK.dateFmt.format(KK.util.today(), { dateFmt: p.pattern })]), t.dateFmt)}</select></div>
      <div class="field"><label>ページの下</label><input class="input" data-t="footer" value="${esc(t.footer)}" placeholder="例：{ページ} / {総ページ}"></div>
      <div class="re-label">部品（上から順に。押すと中身を変えられます）</div>
      ${t.blocks.map((b, i) => { const ty = B().get(b.type); return `<div class="re-part"><button type="button" class="re-part__name" data-pick="${esc(b.id)}"><i class="fa-solid ${ty?.icon}"></i>${esc(ty?.label || b.type)}<span class="sub">${esc(String(b.text || '').slice(0, 14))}</span></button>${acts(i, t.blocks.length, '部品')}</div>`; }).join('')}
      <div class="re-label">部品を足す</div><div class="re-kinds">${B().list().map((x) => `<button type="button" class="btn btn--small" data-new="${x.id}" title="${esc(x.hint || x.label)}"><i class="fa-solid ${x.icon}"></i>${esc(x.label)}</button>`).join('')}</div>`;
  }

  /** api: { template(), data(), selected(), select(id), change(fn, label) } */
  function mount(host, api) {
    let last = null; // 最後に入力していた欄（差し込む先）
    const block = () => api.template().blocks.find((b) => b.id === api.selected());
    function varsHtml(scope) {
      return KK.reportVars.groups(scope, api.data()).map((g) => `<div class="re-vars__g">${esc(g.label)}</div><div class="re-vars__l">${g.names.map((n) => `<button type="button" class="re-var" data-var="${esc(n)}" title="${esc(sample(n, scope) || '（今は空）')}">${esc(n)}</button>`).join('')}</div>`).join('');
    }
    /** その項目の、いまの値（どんな値が入るかを見て選べるように） */
    function sample(n, scope) {
      const data = api.data(); const row = data.rows.find((r) => r.measures.length) || data.rows[0];
      return KK.reportVars.fill(`{${n}}`, scope, { data, row, m: row?.measures[0] || { type: 'check' }, dateFmt: api.template().dateFmt });
    }
    function drawVars(scope) {
      const box = host.querySelector('[data-vars]'); if (!box) return;
      box.hidden = !scope; if (!scope || box.dataset.for === scope) return;
      box.dataset.for = scope; box.innerHTML = `<div class="re-label">差し込む項目（押すと、入力中の欄に入ります）</div>${varsHtml(scope)}`;
    }
    function draw(focus) {
      const t = api.template(); const b = block(); last = null;
      if (!b) host.innerHTML = `<h4 class="re-h"><i class="fa-solid fa-file-lines"></i>用紙と部品</h4>${paperHtml(t)}`;
      else {
        const ty = B().get(b.type); const i = t.blocks.indexOf(b);
        host.innerHTML = `<h4 class="re-h"><button type="button" class="btn btn--ghost btn--icon" data-pick="" title="用紙と部品へ戻る"><i class="fa-solid fa-arrow-left"></i></button><i class="fa-solid ${ty.icon}"></i>${esc(ty.label)}<span class="spacer"></span><span data-self>${acts(i, t.blocks.length, '部品')}</span></h4>
          <div class="re-form">${FORMS[b.type](b, api.data())}</div><div class="re-vars" data-vars hidden></div>`;
        const first = host.querySelector('.re-form [data-scope]'); if (first) { last = host.querySelector(focus || '#none') || first; drawVars(last.dataset.scope); }
      }
      if (focus) { const f = host.querySelector(focus); f?.focus(); f?.closest('.re-card, .re-row')?.scrollIntoView({ block: 'nearest' }); }
    }
    const setPath = (o, path, v) => { const ks = path.split('.'); const k = ks.pop(); ks.reduce((x, p) => x[p], o)[k] = v; };
    const listOf = (b) => b[LIST_KEY[b.type]];
    const swap = (l, i, j) => { if (j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]]; };

    host.addEventListener('focusin', (e) => { if (e.target.matches('[data-scope]')) { last = e.target; drawVars(last.dataset.scope); } });
    // 差し込む項目・切り替えのボタンを押しても、入力中の欄から離れない
    host.addEventListener('mousedown', (e) => { if (e.target.closest('[data-var]')) e.preventDefault(); });
    host.addEventListener('input', (e) => {
      const el = e.target; const v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.p) api.change(() => setPath(block(), el.dataset.p, el.type === 'number' ? Math.max(1, Math.min(100, Number(v) || 1)) : v), el.dataset.p);
      else if (el.dataset.t) api.change(() => { api.template()[el.dataset.t] = v; }, el.dataset.t);
    });
    host.addEventListener('change', (e) => {
      if (!e.target.matches('[data-add-item]') || !e.target.value) return;
      const n = e.target.value === '__blank' ? '' : e.target.value; const b = block();
      api.change(() => listOf(b).push(b.type === 'info' ? { label: n, value: n && `{${n}}` } : KK.reportBlocks.col(n, n ? undefined : '', 12)));
      draw(`[data-p="${LIST_KEY[b.type]}.${listOf(b).length - 1}.label"]`);
    });
    host.addEventListener('click', (e) => {
      const q = (s) => e.target.closest(s); let x;
      if ((x = q('[data-var]')) && last) {
        const ins = `{${x.dataset.var}}`; const [s, z] = [last.selectionStart ?? last.value.length, last.selectionEnd ?? last.value.length];
        // 欄に入っただけ（全体が選ばれた状態）なら、置き換えずに末尾へ足す
        const whole = s === 0 && z === last.value.length; last.focus();
        last.setRangeText(ins, whole ? last.value.length : s, whole ? last.value.length : z, 'end');
        last.dispatchEvent(new Event('input', { bubbles: true })); KK.flash(last);
      } else if ((x = q('[data-set]'))) {
        const k = x.dataset.set; const v = /^\d+$/.test(x.dataset.v) ? Number(x.dataset.v) : x.dataset.v;
        api.change(() => { if (k.startsWith('t:')) api.template()[k.slice(2)] = v; else setPath(block(), k, v); });
        x.parentNode.querySelectorAll('[data-set]').forEach((s) => s.setAttribute('aria-pressed', s === x));
      } else if ((x = q('[data-pick]'))) api.select(x.dataset.pick);
      else if ((x = q('[data-new]'))) {
        const nb = KK.reportTemplates.block(x.dataset.new); api.change(() => api.template().blocks.push(nb)); api.select(nb.id, true);
      } else if (q('[data-add-label]')) { api.change(() => block().labels.push('')); draw(`[data-p="labels.${block().labels.length - 1}"]`); }
      else if ((x = q('[data-up], [data-down], [data-cut]'))) {
        const onBlocks = !api.selected() || !!q('[data-self]'); const l = onBlocks ? api.template().blocks : listOf(block());
        const i = Number(x.dataset.up ?? x.dataset.down ?? x.dataset.cut);
        api.change(() => { if (x.dataset.cut !== undefined) l.splice(i, 1); else swap(l, i, x.dataset.up !== undefined ? i - 1 : i + 1); });
        if (onBlocks && x.dataset.cut !== undefined) api.select(''); else draw();
      }
    });
    /** 紙の上で押した場所の欄へ移る */
    const focusPart = (part) => { const b = block(); if (!b) return; const k = LIST_KEY[b.type];
      draw(part === 'head' ? '[data-p="head"]' : k && part !== '' ? `[data-p="${k}.${part}${b.type === 'stamp' ? '' : '.value'}"]` : '.re-form [data-scope]'); };
    return { draw, focusPart };
  }
  KK.reportEditor = { mount };
})();
