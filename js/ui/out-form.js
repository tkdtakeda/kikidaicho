/* ── 外部へ出す（非モーダルの窓） ──
   出した日・行き先（会社の台帳から選ぶか、そのまま書く）・用件・戻る予定・メモ。
   出すと状態が「外部に出している」になり、台帳の札と件数ボタンで見つけられる。戻ってきたら詳細の ⋮ から戻す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;
  const O = () => KK.outside;

  let win = null;

  /** 1 台（id）でも、まとめて（id の配列）でも開ける */
  function open(assetIds) {
    const list = (Array.isArray(assetIds) ? assetIds : [assetIds]).map((id) => KK.repo.assets.get(id)).filter(Boolean);
    if (!list.length) return;
    const ng = list.find((x) => O().blocked(x)); if (ng) { KK.toast(`${R.identity(ng)}：${O().blocked(ng)}`, { kind: 'warn' }); return; }
    if (win) win.close();
    const a = list[0]; const many = list.length > 1;
    const kids = list.reduce((n, x) => n + KK.repo.assets.descendants(x.id).filter((d) => d.state !== 'retired').length, 0);
    // 行き先の初めの値：機器の校正会社（保管庫の機器は外部校正だけなので、区分によらず使う。まとめてなら全台が同じときだけ）→ 前回出した先
    const cos = [...new Set(list.map((x) => KK.inherit.companyName(KK.inherit.calibrator(x).value) || ''))];
    const co = (cos.length === 1 && cos[0]) || KK.repo.settings.get('outLastDest', '');
    const names = list.map((x) => `${R.category(x).name} ${R.identity(x)}`);
    const lead = many
      ? `<b>${list.length} 台</b>（${esc(names.slice(0, 5).join('、'))}${list.length > 5 ? ` ほか ${list.length - 5} 台` : ''}）${kids ? `と構成の ${kids} 個` : ''}を、同じ行き先・日付でまとめて外部へ出します。設置先は変えず、戻ってきたら 1 台ずつ元の状態に戻します。`
      : `<b>${esc(names[0])}</b>（${esc(KK.repo.locations.path(a.locationId))}）${kids ? `と構成の ${kids} 個` : ''}を外部へ出します。設置先は変えず、戻ってきたら元の状態（${esc(KK.assetStates[a.state]?.label)}）に戻します。`;
    const v = { date: KK.util.today(), dest: co, purpose: 'calibration', returnDue: '', note: '' };
    const body = `<form class="form-grid" novalidate autocomplete="off">
      <p class="span-6 out-lead"><i class="fa-solid fa-circle-info"></i><span>${lead}</span></p>
      <div class="field span-3"><label>出した日<span class="req">*</span></label>${KK.dateInputHtml('date', v.date)}</div>
      <div class="field span-3"><label>戻る予定</label>${KK.dateInputHtml('returnDue', '')}</div>
      <div class="field span-6"><label>用件</label><div class="seg" role="radiogroup" data-seg="purpose">${Object.entries(O().PURPOSES).map(([k, p]) => `<button type="button" class="seg__btn" data-val="${k}" aria-pressed="${k === v.purpose}">${esc(p.label)}</button>`).join('')}</div></div>
      <div class="field span-6"><label>行き先<span class="req">*</span></label><input class="input" data-field="dest" list="outDestList" value="${esc(v.dest)}" placeholder="会社名など（会社の台帳から選べます）" data-next>
        <datalist id="outDestList">${KK.repo.companies.list().map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist></div>
      <div class="field span-6"><label>メモ</label><textarea class="input input--area" data-field="note" rows="2" placeholder="例：精度確認のため外部校正へ。伝票番号など"></textarea></div>
    </form>`;
    win = KK.floating({ id: 'outForm', title: many ? `外部へ出す：${list.length} 台をまとめて` : `外部へ出す：${names[0]}`, icon: 'fa-truck-fast', width: 520, body,
      foot: `<span class="sub foot__hint">Ctrl+Enter で出す</span><button type="button" class="btn" data-out-close>閉じる</button><button type="button" class="btn btn--primary" data-submit><i class="fa-solid fa-truck-fast"></i>外部へ出す</button>`,
      onClose: () => { win = null; } });
    KK.wireFormAssist(win);
    const read = () => {
      const f = win.querySelector('form');
      v.date = KK.readDateInput(f.querySelector('[data-field="date"]'));
      v.returnDue = KK.readDateInput(f.querySelector('[data-field="returnDue"]'));
      v.dest = f.querySelector('[data-field="dest"]').value.trim();
      v.note = f.querySelector('[data-field="note"]').value;
      v.destId = KK.repo.companies.list().find((c) => KK.util.norm(c.name) === KK.util.norm(v.dest))?.id || null;
    };
    const submit = async () => {
      read();
      win.querySelectorAll('.field-error').forEach((x) => x.remove()); win.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
      const err = O().validate(v);
      if (Object.keys(err).length) {
        Object.entries(err).forEach(([k, msg]) => { const el = win.querySelector(`[data-field="${k}"]`); if (!el) return; el.classList.add('is-invalid'); el.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</span>`); });
        win.querySelector('.is-invalid input, .is-invalid')?.focus(); return;
      }
      try {
        const undo = await O().sendMany(list.map((x) => x.id), v);
        KK.repo.settings.set('outLastDest', v.dest).catch(() => {});
        KK.toast(`${many ? `${list.length} 台` : `${R.identity(a)} `}を外部（${v.dest}）へ出しました${v.returnDue ? `。${v.returnDue} 戻り予定` : ''}`, { undo });
        win.close(); if (!many) KK.state.set({ selectedId: a.id });
      } catch (e) { KK.toast(`出せませんでした：${e.message}`, { kind: 'danger' }); }
    };
    win.addEventListener('click', (e) => {
      const b = e.target.closest('[data-seg] [data-val]');
      if (b) { v.purpose = b.dataset.val; b.parentElement.querySelectorAll('[data-val]').forEach((x) => x.setAttribute('aria-pressed', x === b)); KK.flash(b); return; }
      if (e.target.closest('[data-submit]')) submit();
      if (e.target.closest('[data-out-close]')) win.close();
    });
    win.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); submit(); } });
    // 行き先が入っていれば、残りは任意なので主ボタンへ。空なら行き先へ
    setTimeout(() => { const d = win?.querySelector('[data-field="dest"]'); if (!d) return; if (d.value) { win.querySelector('[data-submit]').focus(); KK.flash(d); } else d.focus(); }, 0);
  }

  /** 戻ってきた（今日の日付で戻す。取り消せる） */
  async function back(assetId) {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    try {
      const undo = await O().back(a.id);
      const now = KK.repo.assets.get(a.id);
      KK.toast(`${R.identity(a)} が戻りました（${KK.assetStates[now.state]?.label}）。外部校正なら「校正を記録」で結果を残してください`, { undo, action: { label: '校正を記録', icon: 'fa-file-circle-check', run: () => recordResult(a.id) } });
    } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
  }

  /** 戻る予定を変える（小さな窓。日付だけ） */
  function reschedule(assetId) {
    const a = KK.repo.assets.get(assetId); if (!a || a.state !== 'out') return;
    // 予定が過ぎているときは、打ち直しを減らすため 1 週間後を案として入れる（選び直せる）
    const cur = a.out?.returnDue || '';
    const today = KK.util.today();
    const guess = !cur || cur < today ? new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10) : cur;
    const w = KK.floating({ id: 'outDueForm', title: `戻り予定を変える：${R.identity(a)}`, icon: 'fa-calendar-day', width: 400,
      body: `<form class="form-grid" novalidate autocomplete="off"><p class="span-6 out-lead"><i class="fa-solid fa-circle-info"></i><span>${esc(a.out?.dest || '')} に ${esc(a.out?.date || '')} に出した物です。今の戻り予定：<b>${esc(a.out?.returnDue || '未定')}</b></span></p>
        <div class="field span-6"><label>新しい戻り予定 <span class="sub">（${guess !== cur ? '案として 1 週間後を入れています。' : ''}空にすると未定）</span></label>${KK.dateInputHtml('returnDue', guess)}</div></form>`,
      foot: '<span class="sub foot__hint">Ctrl+Enter で変える</span><button type="button" class="btn" data-x>閉じる</button><button type="button" class="btn btn--primary" data-ok><i class="fa-solid fa-check"></i>変える</button>' });
    KK.wireFormAssist(w);
    const ok = async () => {
      const d = KK.readDateInput(w.querySelector('[data-field="returnDue"]'));
      try {
        const undo = await O().reschedule(a.id, d);
        w.close(); KK.toast(`${R.identity(a)} の戻り予定を ${d || '未定'} にしました`, { undo });
      } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
    };
    w.addEventListener('click', (e) => { if (e.target.closest('[data-ok]')) ok(); if (e.target.closest('[data-x]')) w.close(); });
    w.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); ok(); } });
    setTimeout(() => w.querySelector('[data-dt="y"]')?.focus(), 0);
  }

  /** 外部校正から戻った機器の結果を記録する（定期校正・外部・行き先の会社で校正の窓を開く） */
  function recordResult(assetId) {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    const o = a.lastOut || {};
    const co = o.destId && KK.repo.companies.get(o.destId) ? o.destId : (KK.repo.companies.list().find((c) => KK.util.norm(c.name) === KK.util.norm(o.dest || ''))?.id || '');
    KK.calForm.open(a.id, { purpose: 'periodic', calType: 'external', calibratorId: co, note: o.dest ? `${o.dest} で外部校正（${o.date || ''} に出し ${o.backDate || ''} に戻る）` : '' });
  }
  KK.outForm = { open, back, reschedule, recordResult };
})();
