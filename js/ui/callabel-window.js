/* ── 校正ラベルの窓 ──
   刷る機器を選び、見本を確かめて印刷する。1 枚 = 1 ページなので、テープ式のラベルプリンタで 1 枚ずつ出る。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;
  const L = () => KK.calLabel;
  const FONT = '"Yu Gothic UI","Meiryo","Noto Sans CJK JP",sans-serif';
  const SMALL = 1.9; // これより小さい値の文字（mm）は現場で読みにくい

  let ctx2d = null;
  /** 値の文字の大きさ（mm）。幅に入らない長い番号は、入るまで小さくする */
  function valueSize(text, s) {
    ctx2d = ctx2d || document.createElement('canvas').getContext('2d');
    ctx2d.font = `700 100px ${FONT}`;
    return Math.min(s.h * 0.27, ((s.w - 2) * 0.97) / (ctx2d.measureText(text).width / 100));
  }
  /** 札 1 枚の HTML。k：拡大率（見本用） */
  function labelHtml(rows, s, k = 1) {
    const mm = (v) => `${(v * k).toFixed(3)}mm`;
    return `<div class="lb" style="box-sizing:border-box;width:${mm(s.w)};height:${mm(s.h - 0.05)};padding:${mm(s.h * 0.05)} ${mm(1)};display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;white-space:nowrap;line-height:1;color:#000;background:#fff;font-family:${FONT.replace(/"/g, "'")}">${rows.map((r) =>
      `<div><div style="font-size:${mm(s.h * 0.155)}">${esc(r.name)}</div><div style="font-size:${mm(valueSize(r.value, s))};line-height:${mm(s.h * 0.28)};font-weight:700">${esc(r.value)}</div></div>`).join('')}</div>`;
  }

  /** assets：候補。title：何の札か（例：検査第1ラインで合格した機器） */
  function open(assets, title) {
    const list = assets.map((a) => ({ a, why: L().blocked(a) })).sort((x, y) => !!x.why - !!y.why);
    if (!list.length) { KK.toast('ラベルにする機器がありません', { kind: 'warn' }); return; }
    const ok = list.filter((x) => !x.why);
    if (list.length === 1 && !ok.length) { KK.toast(`${R.identity(list[0].a)} のラベルは出せません：${list[0].why}`, { kind: 'warn' }); return; }
    const places = new Set(list.map((x) => x.a.locationId)).size; // 同じ番号が別のラインにもあるので、混ざるときは設置先を添える
    const picked = new Set(ok.map((x) => x.a.id)); let shown = ok[0]?.a.id; const s = L().size();
    const win = KK.floating({ id: 'calLabelWin', title: '校正ラベル', icon: 'fa-tag', width: 560,
      body: `<div class="lbw"><div class="sub">${esc(title)}</div>
        <div class="lbw__view" data-view></div>
        <label class="chk lbw__all"><input type="checkbox" data-all>すべて選ぶ<span class="count" data-count></span></label>
        <div class="lbw__list">${list.map(({ a, why }) => `<label class="lbw__row${why ? ' is-off' : ''}" data-row="${a.id}"><input type="checkbox" value="${a.id}" ${why ? 'disabled' : 'checked'}>
          <b>${esc(L().ident(a)?.value || R.identity(a))}</b><span class="sub">${esc(R.category(a).name)}${places > 1 ? `・${esc(KK.repo.locations.get(a.locationId)?.name || '')}` : ''}</span><span class="spacer"></span>${why ? `<span class="tag tag--warn">${esc(why)}</span>` : `${KK.nonconform.limited(a) ? '<span class="tag tag--warn" title="条件はラベルに載りません。機器のそばに別に示してください">条件つき</span>' : ''}<span>${esc(L().dueText(R.dueDate(a)))}</span>`}</label>`).join('')}</div>
        <details class="lbw__set"><summary>大きさと、印刷のしかた</summary>
          <div class="lbw__size"><label>長さ <input class="input" data-size="w" inputmode="decimal" value="${s.w}"> mm</label><label>幅 <input class="input" data-size="h" inputmode="decimal" value="${s.h}"> mm</label><span class="field-error" data-size-err hidden></span></div>
          <ul class="sub"><li>印刷の窓で、送信先にラベルプリンタを選び、用紙をテープに合わせます。</li><li>倍率は「100」、余白は「なし」、「ヘッダーとフッター」は外します。</li><li>初めは 1 枚だけ選んで、試し刷りをしてください。</li></ul></details></div>`,
      foot: '<span class="sub foot__hint">1 台につき 1 枚</span><button type="button" class="btn" data-lb-close>閉じる</button><button type="button" class="btn btn--primary" data-lb-print></button>' });
    const $ = (q) => win.querySelector(q);
    const sync = () => {
      const x = ok.find((o) => o.a.id === shown);
      if (x) {
        const rows = L().rows(x.a); const small = rows.some((r) => valueSize(r.value, s) < SMALL);
        $('[data-view]').innerHTML = `${labelHtml(rows, s, Math.min(3, 100 / s.w, 36 / s.h))}<div class="sub">見本（実物は ${s.w} × ${s.h} mm）</div>${small ? '<div class="field-error"><i class="fa-solid fa-triangle-exclamation"></i>番号が長く、文字がとても小さくなります。長さを増やすと読みやすくなります。</div>' : ''}`;
      } else $('[data-view]').innerHTML = '<div class="sub">ラベルを出せる機器がありません。理由は下の一覧にあります。</div>';
      $('[data-count]').textContent = `${picked.size} / ${ok.length} 台`;
      const all = $('[data-all]'); all.checked = !!ok.length && picked.size === ok.length; all.indeterminate = picked.size > 0 && picked.size < ok.length; all.disabled = !ok.length;
      const b = $('[data-lb-print]'); b.disabled = !picked.size; b.innerHTML = `<i class="fa-solid fa-print"></i>${picked.size} 枚を印刷`;
    };
    sync();
    win.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-all]')) { ok.forEach((x) => (t.checked ? picked.add(x.a.id) : picked.delete(x.a.id))); win.querySelectorAll('.lbw__row input:not(:disabled)').forEach((c) => { c.checked = t.checked; }); sync(); return; }
      if (t.matches('.lbw__row input')) { t.checked ? picked.add(t.value) : picked.delete(t.value); if (t.checked) shown = t.value; sync(); return; }
      if (t.matches('[data-size]')) {
        const k = t.dataset.size; const v = Number(KK.num.clean(t.value) ?? NaN); const err = L().checkSize(k, v);
        t.classList.toggle('is-invalid', !!err); $('[data-size-err]').hidden = !err; $('[data-size-err]').textContent = err;
        if (!err) { s[k] = v; L().setSize(s).catch(() => {}); sync(); KK.flash($('[data-view]')); }
      }
    });
    win.addEventListener('mouseover', (e) => { const r = e.target.closest('.lbw__row:not(.is-off)'); if (r && r.dataset.row !== shown) { shown = r.dataset.row; sync(); } });
    win.addEventListener('focusin', (e) => { if (e.target.matches('[data-size]')) e.target.select(); });
    win.addEventListener('click', (e) => {
      if (e.target.closest('[data-lb-close]')) win.close();
      if (e.target.closest('[data-lb-print]')) {
        if ($('[data-size].is-invalid')) { $('.lbw__set').open = true; $('[data-size].is-invalid').focus(); return; }
        const body = ok.filter((x) => picked.has(x.a.id)).map((x) => labelHtml(L().rows(x.a), s)).join('');
        KK.printHtml({ name: `校正ラベル_${KK.util.today()}`, body, page: `size:${s.w}mm ${s.h}mm;margin:0`,
          css: 'body{margin:0}.lb{break-after:page}.lb:last-child{break-after:auto}', hint: '印刷の窓で、送信先にラベルプリンタを選んでください（倍率 100・余白なし）' });
      }
    });
    setTimeout(() => $('[data-lb-print]')?.focus(), 0);
  }

  KK.calLabelUi = {
    open, labelHtml,
    openForRun(run) { open(L().forRun(run), `${KK.repo.locations.get(run.locationId)?.name || ''} の校正（${run.completedDate || '進行中'}）で合格した機器`); },
    openForPlace(locId) { const l = KK.repo.locations.get(locId); open(L().forPlace(locId), `${l ? l.name : 'すべての設置先'} の機器`); }
  };
})();
