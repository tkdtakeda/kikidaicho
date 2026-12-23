/* ── 校正値の推移の窓 ──
   測定点ごとに小さな折れ線を並べる（横＝校正日、縦＝判定する値、帯＝いまの合格基準）。軸は点ごとに 1 本。
   点に触れる・フォーカスすると日付と値が出る。同じ数字を表でも見られる（色と形だけに頼らない）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const T = () => KK.calTrend;
  const W = 380, H = 150, L = 52, RT = 58, TP = 14, B = 24; // 図の大きさと余白

  function chart(s) {
    const { item, range, points } = s;
    const nums = points.map((p) => Number(p.value));
    const edges = [range.min, range.max].filter((x) => x != null).map(Number);
    let lo = Math.min(...nums, ...edges); let hi = Math.max(...nums, ...edges);
    const pad = (hi - lo || 1) * 0.12; lo -= pad; hi += pad;
    const times = points.map((p) => Date.parse(p.date)); const t0 = Math.min(...times); const t1 = Math.max(...times);
    const x = (t) => (t1 === t0 ? (L + W - RT) / 2 : L + 8 + ((t - t0) / (t1 - t0)) * (W - RT - L - 16));
    const y = (v) => TP + ((hi - v) / (hi - lo)) * (H - TP - B);
    const xy = points.map((p, i) => [x(times[i]), y(nums[i])]);
    const top = range.max != null ? y(Number(range.max)) : TP; const bottom = range.min != null ? y(Number(range.min)) : H - B;
    const edge = (v) => (v == null ? '' : `<line class="ct-edge" x1="${L}" x2="${W - RT}" y1="${y(Number(v))}" y2="${y(Number(v))}"/><text class="ct-axis" x="${L - 5}" y="${y(Number(v)) + 4}" text-anchor="end">${esc(T().show(item, v))}</text>`);
    const last = points.length - 1;
    const dot = (p, i) => {
      const [cx, cy] = xy[i]; const ng = p.result === 'ng';
      const tip = `${p.date}　${T().show(item, p.value)}${s.unit ? ` ${s.unit}` : ''}　${ng ? '× 不合格' : '〇 合格'}`;
      return `<g class="ct-pt" tabindex="0" role="img" aria-label="${esc(tip)}" data-tip="${esc(tip)}"><circle class="ct-hit" cx="${cx}" cy="${cy}" r="13"/>
        ${ng ? `<path class="ct-ng" d="M${cx - 4.5} ${cy - 4.5}l9 9m0 -9l-9 9"/>` : `<circle class="ct-dot" cx="${cx}" cy="${cy}" r="4.5"/>`}</g>`;
    };
    return `<div class="ct-plot"><svg viewBox="0 0 ${W} ${H}" aria-label="${esc(item.name)} の推移">
      ${edges.length ? `<rect class="ct-band" x="${L}" y="${top}" width="${W - RT - L}" height="${Math.max(0, bottom - top)}"/>` : ''}${edge(range.max)}${edge(range.min)}
      ${last ? `<polyline class="ct-line" points="${xy.map((p) => p.join(',')).join(' ')}"/>` : ''}${points.map(dot).join('')}
      <text class="ct-last" x="${xy[last][0] + 10}" y="${xy[last][1] + 4}">${esc(T().show(item, points[last].value))}</text>
      ${last && t1 !== t0 ? `<text class="ct-axis" x="${xy[0][0]}" y="${H - 6}" text-anchor="middle">${esc(points[0].date.slice(0, 7))}</text>` : ''}
      <text class="ct-axis" x="${xy[last][0]}" y="${H - 6}" text-anchor="middle">${esc(points[last].date.slice(0, 7))}</text></svg><div class="ct-tip" hidden></div></div>`;
  }

  function cardHtml(s, focusId) {
    const p = s.points[s.points.length - 1]; const use = T().usage(s.item, p.value);
    const near = p.result === 'ok' && use != null && use >= T().NEAR;
    return `<section class="ct-card" data-ct="${s.item.id}"${s.item.id === focusId ? ' data-ct-focus' : ''}>
      <div class="ct-card__head"><b>${esc(s.item.name)}</b><span class="sub">${esc(KK.calSpec.TARGETS[s.item.target]?.label || '測定値')}${s.unit ? `・${esc(s.unit)}` : ''}</span><span class="spacer"></span>
        ${near ? `<span class="badge badge--warn" title="合格ですが、合格基準の端に近い値です"><i class="fa-solid fa-triangle-exclamation"></i>基準の端に近い ${use}%</span>` : use != null && p.result === 'ok' ? `<span class="sub" title="中央で 0%、合格基準の端で 100%">基準の ${use}%</span>` : ''}
        ${p.result === 'ng' ? '<span class="badge badge--danger"><i class="fa-solid fa-circle-xmark"></i>最新が不合格</span>' : ''}</div>
      ${chart(s)}
      <details class="ct-table"><summary>表で見る（${s.points.length} 回）</summary><table>${s.points.slice().reverse().map((q) => `<tr><td>${esc(q.date)}</td><td class="num">${esc(T().show(s.item, q.value))}</td><td>${q.result === 'ng' ? '×' : '〇'}</td></tr>`).join('')}</table></details></section>`;
  }

  function open(assetId, itemId = '') {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    let off = null;
    const win = KK.floating({ id: 'calTrendWin', title: `${KK.rules.category(a).name} ${KK.rules.identity(a)} の校正値の推移`, icon: 'fa-chart-line', width: 860, body: '', onClose: () => off?.() });
    const render = () => {
      const cur = KK.repo.assets.get(assetId); if (!cur) { win.close(); return; }
      const list = T().series(cur);
      win.querySelector('.floating__body').innerHTML = list.length
        ? `<div class="ct-note sub"><i class="ct-key"></i>帯はいまの合格基準。複数回測った点は平均です。基準値や判定する値を変える前の記録は含みません。</div><div class="ct-grid">${list.map((s) => cardHtml(s, itemId)).join('')}</div>`
        : '<div class="mgrid-empty">比べられる校正の記録がまだありません。ラインの校正で数値の項目を記録すると、ここに並びます。</div>';
    };
    render();
    off = KK.bus.on('data:changed', render);
    const tip = (e, on) => {
      const g = e.target.closest?.('.ct-pt'); if (!g) return;
      const plot = g.closest('.ct-plot'); const box = plot.querySelector('.ct-tip'); box.hidden = !on; if (!on) return;
      box.textContent = g.dataset.tip;
      const p = plot.getBoundingClientRect(); const r = g.getBoundingClientRect();
      box.style.left = `${Math.max(0, Math.min(p.width - box.offsetWidth, r.left - p.left + r.width / 2 - box.offsetWidth / 2))}px`;
      box.style.top = `${Math.max(0, r.top - p.top - box.offsetHeight)}px`;
    };
    ['mouseover', 'focusin'].forEach((n) => win.addEventListener(n, (e) => tip(e, true)));
    ['mouseout', 'focusout'].forEach((n) => win.addEventListener(n, (e) => tip(e, false)));
    const f = win.querySelector('[data-ct-focus]'); if (f) { f.scrollIntoView({ block: 'nearest' }); KK.flash(f); }
  }
  KK.calTrendUi = { open };
})();
