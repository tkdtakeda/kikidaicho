/* ── この機器だけの例外（校正内容は型式のまま、1 台だけ違うところを決める） ──
   項目ごとに「測る／測らない」と、違う合格基準を決める。変えたらすぐ保存し、通知の「元に戻す」で戻せる。
   項目そのもの（名前・基準値・回数）は型式の校正内容で決める。ほかの窓を開いたまま使える（非モーダル）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const S = () => KK.calSpec;
  const R = KK.rules;

  let win = null;
  let ctx = null; // { assetId, onChange }

  const asset = () => KK.repo.assets.get(ctx.assetId);
  const itemOf = (id) => S().of(asset()).base.find((x) => x.id === id);

  function hintHtml(it, text) {
    if (!text) return '';
    const r = S().parse(text, it.nominal, it.target);
    return r.error ? `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(r.error)}</span>` : `<span class="sub">${esc(S().TARGETS[it.target]?.label || '測定値')}が ${esc(S().rangeText(r, S().unitFor(it, asset())))}</span>`;
  }
  function rowHtml(it) {
    const o = asset().calOverrides?.[it.id] || {};
    const base = S().criteriaText(it) || '（基準なし）';
    return `<tr data-own="${esc(it.id)}" class="${o.off ? 'is-off' : ''}">
      <td><label class="chk cs-own__use"><input type="checkbox" data-own-use ${o.off ? '' : 'checked'}>測る</label></td>
      <td>${esc(it.name)}</td><td class="num">${esc(it.nominal || '')}</td><td>${esc(base).replace(/\n/g, '<br>')}</td>
      <td>${it.kind === 'judge' ? '<span class="sub">〇×（型式のまま）</span>' : `<input class="input" data-own-spec value="${esc(o.spec || '')}" placeholder="${esc(it.spec || '±0.002')}" ${o.off ? 'disabled' : ''} aria-label="${esc(it.name)} の、この機器だけの合格基準" data-next><div data-own-hint>${hintHtml(it, o.spec)}</div>`}</td></tr>`;
  }
  function render(focus) {
    const s = S().of(asset());
    win.querySelector('.floating__body').innerHTML = `<p class="sub">空なら型式の合格基準のままです。変えるとすぐに保存し、次の校正から使います（済んだ記録は、記録したときの基準のまま）。</p>
      <table class="cs-grid cs-own"><thead><tr><th></th><th>項目</th><th>基準値</th><th>${esc(s.label)} の合格基準</th><th>この機器だけの合格基準</th></tr></thead><tbody>${s.base.map(rowHtml).join('')}</tbody></table>`;
    if (focus) win.querySelector(focus)?.focus();
  }
  async function save(id, value, msg) {
    const { assetId, onChange } = ctx;
    const redraw = () => { if (ctx?.assetId === assetId) render(); onChange && onChange(); };
    try {
      const undo = await S().setOverride(assetId, id, value);
      KK.toast(msg, { undo: async () => { await undo(); redraw(); } });
      onChange && onChange();
    } catch (e) { KK.toast(`保存できませんでした：${e.message}`, { kind: 'danger' }); }
  }

  function open(assetId, opt = {}) {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    ctx = { assetId, onChange: opt.onChange }; const my = ctx;
    win = KK.floating({ id: 'calSpecDevWin', title: `この機器だけの例外：${R.category(a).name} ${R.identity(a)}`, icon: 'fa-user-gear', width: 780, body: '',
      foot: '<button type="button" class="btn" data-spec-owner><i class="fa-solid fa-list-check"></i>型式の校正内容を開く</button><span class="spacer"></span><button type="button" class="btn" data-close-own>閉じる</button>',
      onClose: () => { if (ctx === my) { win = null; ctx = null; } } });
    render('[data-own-spec]:not([disabled])');
    KK.wireFormAssist(win);
    win.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-own]')) win.close();
      else if (e.target.closest('[data-spec-owner]')) KK.calSpecUi.open(S().ownerFor(asset()), { asset: asset(), onChange: () => { if (ctx === my) render(); my.onChange && my.onChange(); } });
    });
    win.addEventListener('input', (e) => {
      if (!e.target.matches('[data-own-spec]')) return;
      const tr = e.target.closest('[data-own]'); tr.querySelector('[data-own-hint]').innerHTML = hintHtml(itemOf(tr.dataset.own), e.target.value.trim());
    });
    win.addEventListener('change', async (e) => {
      const tr = e.target.closest('[data-own]'); if (!tr) return;
      const it = itemOf(tr.dataset.own); const name = R.identity(asset());
      if (e.target.matches('[data-own-use]')) {
        await save(it.id, e.target.checked ? null : { off: true }, e.target.checked ? `${name}：「${it.name}」を測るようにしました` : `${name}：「${it.name}」は測らないことにしました`);
        if (ctx === my) { render(`[data-own="${it.id}"] [data-own-use]`); KK.flash(win.querySelector(`[data-own="${it.id}"]`)); }
      } else if (e.target.matches('[data-own-spec]')) {
        const v = e.target.value.trim(); const bad = v && S().parse(v, it.nominal, it.target).error;
        e.target.classList.toggle('is-invalid', !!bad); if (bad) return; // 理由は欄の下に出ている。直すまで保存しない
        await save(it.id, v ? { spec: v } : null, v ? `${name}：「${it.name}」の合格基準をこの機器だけ ${v} にしました` : `${name}：「${it.name}」を型式の合格基準に戻しました`);
        KK.flash(tr);
      }
    });
  }

  KK.calSpecDevice = { open };
})();
