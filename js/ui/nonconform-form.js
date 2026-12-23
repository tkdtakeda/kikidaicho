/* ── 不合格の処置の窓（非モーダル） ──
   上から「① この機器をどうするか」「② 測った製品への影響」。どちらか一方だけ先に記録し、あとで続きを書ける。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;
  const N = () => KK.nonconform;

  function open(eventId) {
    const e = KK.repo.events.get(eventId); const a = e && KK.repo.assets.get(e.assetId);
    if (!a) { KK.toast('不合格の記録が見つかりません', { kind: 'warn' }); return; }
    const old = e.action || {}; const name = `${R.category(a).name} ${R.identity(a)}`;
    const v = { kind: old.kind || '', impact: old.impact || '' };
    const p = N().period(e);
    const seg = (key, defs) => `<div class="seg" role="radiogroup" data-seg="${key}">${Object.entries(defs).map(([k, d]) => `<button type="button" class="seg__btn" data-val="${k}" aria-pressed="${v[key] === k}" title="${esc(d.hint || '')}">${d.icon ? `<i class="fa-solid ${d.icon}"></i>` : ''}${esc(d.label)}</button>`).join('')}</div>`;
    const win = KK.floating({ id: 'ncForm', title: `不合格の処置：${name}`, icon: 'fa-hand', width: 600,
      body: `<form class="form-grid" novalidate autocomplete="off">
        <div class="field span-6"><label>① この機器をどうするか</label>${seg('kind', N().KINDS)}<div class="sub" data-kind-hint></div></div>
        <div class="field span-6"><label data-note-label></label><textarea class="input input--area" data-field="note" rows="2">${esc(old.note || '')}</textarea></div>
        <div class="field span-6"><label>② 測った製品への影響</label>
          <div class="sub nc-period"><i class="fa-solid fa-calendar-week"></i>${p.from ? `前回の合格 <b>${esc(p.from)}</b> から、不合格の <b>${esc(p.to)}</b> までに、この機器で測った製品が対象です。` : `不合格の <b>${esc(p.to)}</b> より前に、この機器で測った製品が対象です（それより前の校正の記録がありません）。`}</div>${seg('impact', N().IMPACTS)}</div>
        <div class="field span-6" data-impact-note><label data-impact-label></label><textarea class="input input--area" data-field="impactNote" rows="2">${esc(old.impactNote || '')}</textarea></div>
        <div class="field span-3"><label>決めた人</label><input class="input" data-field="by" value="${esc(old.by || KK.repo.settings.get('ncLastBy', '') || e.by || '')}" data-next></div>
        <div class="field span-3"><label>決めた日</label>${KK.dateInputHtml('date', old.date || KK.util.today())}</div>
      </form>`,
      foot: '<span class="sub foot__hint">Ctrl+Enter で記録</span><button type="button" class="btn" data-nc-close>閉じる</button><button type="button" class="btn btn--primary" data-submit><i class="fa-solid fa-check"></i>処置を記録</button>' });
    KK.wireFormAssist(win);
    const $ = (s) => win.querySelector(s);
    const sync = () => {
      $('[data-kind-hint]').textContent = N().KINDS[v.kind]?.hint || '決めるまで使用停止のままです。';
      $('[data-note-label]').innerHTML = v.kind === 'limited' ? '使ってよい条件<span class="req">*</span>' : '処置の内容';
      $('[data-field="note"]').placeholder = v.kind === 'limited' ? '例：0～20 mm の範囲だけで使う' : v.kind === 'retire' ? '例：摩耗のため廃棄' : '例：ゼロ点を調整。メーカーに修理を依頼';
      $('[data-impact-note]').hidden = !v.impact;
      $('[data-impact-label]').innerHTML = v.impact === 'found' ? '影響の内容と対応<span class="req">*</span>' : '確かめた方法・根拠';
      $('[data-field="impactNote"]').placeholder = v.impact === 'found' ? '例：対象ロット 3 件を別の機器で再測定' : '例：ずれは公差の 1/10 以下のため、判定に影響しない';
    };
    sync();
    const submit = async () => {
      ['note', 'impactNote', 'by'].forEach((k) => { v[k] = $(`[data-field="${k}"]`).value; });
      v.date = KK.readDateInput($('[data-field="date"]'));
      win.querySelectorAll('.field-error').forEach((x) => x.remove()); win.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
      const err = N().validate(e, v);
      if (Object.keys(err).length) {
        Object.entries(err).forEach(([k, msg]) => { const el = $(`[data-seg="${k}"], [data-field="${k}"]`); el.classList.add('is-invalid'); el.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</span>`); });
        const f = $('.is-invalid'); (f.matches('input, textarea') ? f : f.querySelector('input, button'))?.focus(); return;
      }
      try {
        const undo = await N().save(eventId, v);
        KK.repo.settings.set('ncLastBy', v.by.trim()).catch(() => {});
        const now = KK.repo.assets.get(a.id);
        const st = now.state === 'retired' ? '廃棄にしました' : N().stopped(now) ? '合格を記録するまで使用停止です' : N().limited(now) ? '条件つきで使えます' : '';
        KK.toast(`${name} の処置を記録しました${st ? `。${st}` : ''}${v.impact ? '' : '。製品への影響の確認が残っています'}`, { kind: v.impact ? 'ok' : 'warn', undo });
        win.close();
      } catch (x) { KK.toast(`記録できませんでした：${x.message}`, { kind: 'danger' }); }
    };
    win.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-seg] [data-val]');
      if (b) { const s = b.closest('[data-seg]'); v[s.dataset.seg] = b.dataset.val; s.querySelectorAll('[data-val]').forEach((x) => x.setAttribute('aria-pressed', x === b)); sync(); KK.flash(b); return; }
      if (ev.target.closest('[data-submit]')) submit();
      if (ev.target.closest('[data-nc-close]')) win.close();
    });
    win.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.ctrlKey) { ev.preventDefault(); submit(); } });
    setTimeout(() => $('[data-seg="kind"] [aria-pressed="true"], [data-seg="kind"] button')?.focus(), 0);
  }
  KK.nonconformUi = { open };
})();
