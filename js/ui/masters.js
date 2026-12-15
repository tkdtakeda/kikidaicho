/* ── マスタの編集：設置先・単位の選択肢 ──
   どちらも非モーダルの窓。開いたまま台帳を操作できる。分類と型式は setup/window.js。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, uid } = KK.util;
  const unitsChanged = () => KK.bus.emit('data:changed', { what: 'units' });

  // ════ 設置先 ════
  let locWin = null;
  let reparentId = null; // 付け替え中の設置先

  /** 付け替え先の選択肢：自分と自分の配下は除く */
  function parentChoices(id) {
    const banned = new Set([...KK.repo.locations.subtreeIds(id), KK.storage.ID]);
    const cur = KK.repo.locations.get(id).parentId || '';
    const opts = [];
    const walk = (pid, depth) => KK.repo.locations.children(pid).forEach((l) => {
      if (banned.has(l.id)) return;
      opts.push(`<option value="${l.id}"${l.id === cur ? ' selected' : ''}>${'　'.repeat(depth)}${esc(l.name)}</option>`); walk(l.id, depth + 1);
    });
    walk(null, 0);
    return `<option value=""${cur ? '' : ' selected'}>（最上位）</option>` + opts.join('');
  }

  function locTreeHtml() {
    const repo = KK.repo;
    const counts = new Map();
    repo.assets.list().forEach((a) => counts.set(a.locationId, (counts.get(a.locationId) || 0) + 1));
    const row = (l, depth, siblings, i) => {
      const kids = repo.locations.children(l.id);
      const n = counts.get(l.id) || 0;
      if (l.storage) {
        const fixed = '保管庫は固定の置き場所のため、削除・付け替え・下への追加はできません';
        return `<div class="loc-row loc-row--store" data-lid="${l.id}" style="--depth:0">
          <i class="fa-solid fa-box-archive sub"></i>
          <input class="input" data-lname value="${esc(l.name)}" aria-label="設置先名">
          <span class="sub loc-row__n">${n ? `${n} 個体` : ''}</span>
          <span class="sub loc-row__fixed" title="${fixed}"><i class="fa-solid fa-lock"></i> 固定</span></div>`;
      }
      const blocked = n ? `${n} 個体があるため削除できません` : kids.length ? '下に設置先があるため削除できません' : '';
      if (reparentId === l.id) {
        return `<div class="loc-row is-reparent" data-lid="${l.id}" style="--depth:${depth}">
            <i class="fa-solid fa-arrow-right-arrow-left" style="color:var(--color-primary)"></i>
            <b class="loc-row__name">${esc(l.name)}</b><span class="sub">の親を</span>
            <select class="input" data-lparent aria-label="新しい親">${parentChoices(l.id)}</select><span class="sub">にする</span>
            <button class="btn btn--ghost btn--icon" data-lreparent-cancel title="やめる (Esc)"><i class="fa-solid fa-xmark"></i></button>
          </div>` + kids.map((k, j) => row(k, depth + 1, kids, j)).join('');
      }
      return `<div class="loc-row" data-lid="${l.id}" style="--depth:${depth}">
          <i class="fa-solid ${kids.length ? 'fa-folder-open' : 'fa-location-dot'} sub"></i>
          <input class="input" data-lname value="${esc(l.name)}" aria-label="設置先名">
          <span class="sub loc-row__n">${n ? `${n} 個体` : ''}</span>
          <button class="btn btn--ghost btn--icon" data-ladd title="この下に追加"><i class="fa-solid fa-plus"></i></button>
          <button class="btn btn--ghost btn--icon" data-lreparent title="別の部・課の下へ付け替える"><i class="fa-solid fa-arrow-right-arrow-left"></i></button>
          <button class="btn btn--ghost btn--icon" data-lmove="-1" title="上へ" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
          <button class="btn btn--ghost btn--icon" data-lmove="1" title="下へ" ${i === siblings.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
          <button class="btn btn--ghost btn--icon" data-ldel ${blocked ? 'disabled' : ''} title="${blocked || '削除'}"><i class="fa-solid fa-trash-can"></i></button>
        </div>` + kids.map((k, j) => row(k, depth + 1, kids, j)).join('');
    };
    const store = repo.locations.children(null).filter((l) => l.storage);
    const tops = repo.locations.children(null).filter((l) => !l.storage);
    return store.map((l) => row(l, 0, store, 0)).join('') + (tops.length ? tops.map((l, i) => row(l, 0, tops, i)).join('') : '<div class="empty">設置先がまだありません。下のボタンから追加してください。</div>') +
      '<button class="btn btn--ghost" data-ladd-top><i class="fa-solid fa-plus"></i>最上位に追加（部・課など）</button>' +
      '<div class="hint">名前は入力して Enter またはほかへ移ると保存します。<i class="fa-solid fa-arrow-right-arrow-left"></i> で別の部・課の下へ付け替えられます（置いてある機器はそのまま一緒に移ります）。削除できない理由はボタンに表示します。</div>';
  }

  function renderLoc(focusId) {
    locWin.querySelector('.floating__body').innerHTML = locTreeHtml();
    if (focusId) { const i = locWin.querySelector(`[data-lid="${focusId}"] [data-lname]`); i?.focus(); i?.select(); }
  }

  async function addLoc(parentId) {
    const siblings = KK.repo.locations.children(parentId);
    const loc = { id: uid('l'), name: parentId ? '新しいライン' : '新しい部・課', parentId, order: siblings.length };
    await KK.repo.locations.save(loc);
    if (locWin) renderLoc(loc.id);
  }

  function openLocations() {
    reparentId = null;
    locWin = KK.floating({ id: 'locWin', title: '設置先', icon: 'fa-location-dot', width: 600, body: '', onClose: () => { locWin = null; reparentId = null; } });
    renderLoc();
    locWin.addEventListener('click', async (e) => {
      const t = e.target; const rowEl = t.closest('[data-lid]'); const id = rowEl?.dataset.lid;
      if (t.closest('[data-lreparent]')) { reparentId = id; renderLoc(); locWin.querySelector('[data-lparent]')?.focus(); return; }
      if (t.closest('[data-lreparent-cancel]')) { reparentId = null; renderLoc(); return; }
      if (t.closest('[data-ladd-top]')) addLoc(null);
      else if (t.closest('[data-ladd]')) addLoc(id);
      else if (t.closest('[data-lmove]')) {
        const l = KK.repo.locations.get(id); const sib = KK.repo.locations.children(l.parentId).filter((x) => !x.storage);
        const i = sib.findIndex((x) => x.id === id); const j = i + Number(t.closest('[data-lmove]').dataset.lmove);
        const ops = sib.map((x, k) => ({ ...x, order: k === i ? j : k === j ? i : k })).map((x) => KK.repo.put('locations', x));
        await KK.repo.commit(ops, 'locations'); if (locWin) renderLoc();
      } else if (t.closest('[data-ldel]')) {
        const before = KK.repo.locations.get(id);
        await KK.repo.commit([KK.repo.del('locations', id)], 'locations');
        if (KK.state.get().locationId === id) KK.state.set({ locationId: 'ALL' });
        if (locWin) renderLoc();
        KK.toast(`設置先「${before.name}」を削除しました`, { kind: 'warn', undo: async () => { await KK.repo.locations.save(before); if (locWin) renderLoc(); } });
      }
    });
    const saveName = async (input) => {
      const id = input.closest('[data-lid]').dataset.lid; const l = KK.repo.locations.get(id);
      const name = input.value.trim();
      if (!l || name === l.name) return;
      if (!name) { input.value = l.name; KK.toast('設置先名は空にできません', { kind: 'warn' }); return; }
      await KK.repo.locations.save({ ...l, name, sample: false });
      KK.flash(input);
    };
    locWin.addEventListener('focusout', (e) => { if (e.target.matches('[data-lname]')) saveName(e.target); });
    locWin.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.target.matches('[data-lname]')) { e.preventDefault(); saveName(e.target); }
    });
    locWin.addEventListener('focusin', (e) => { if (e.target.matches('[data-lname]')) e.target.select(); });
    locWin.addEventListener('change', async (e) => {
      if (!e.target.matches('[data-lparent]')) return;
      const id = e.target.closest('[data-lid]').dataset.lid;
      const before = KK.repo.locations.get(id);
      const parentId = e.target.value || null;
      if ((before.parentId || null) === parentId) { reparentId = null; renderLoc(); return; }
      const order = KK.repo.locations.children(parentId).length;
      await KK.repo.locations.save({ ...before, parentId, order });
      reparentId = null;
      if (locWin) { renderLoc(id); KK.flash(locWin.querySelector(`[data-lid="${id}"]`)); }
      const path = KK.repo.locations.path(id);
      KK.toast(`「${before.name}」を ${path} に付け替えました`, { undo: async () => { await KK.repo.locations.save(before); if (locWin) renderLoc(); } });
    });
    locWin.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && reparentId) { e.stopPropagation(); reparentId = null; renderLoc(); }
    }, true);
  }

  // ════ 単位 ════
  /* 単位は、単位を選ぶ欄（分類の基本・型式の表・数値の項目）の「＋ 単位を追加…」でその場で足す。
     この窓は、使っていない単位を消すためだけに使う（足す場所を 1 つにする） */
  let unitWin = null;
  function renderUnits() {
    unitWin.querySelector('.floating__body').innerHTML = `
      <div class="hint">使っていない単位だけを消せます。単位を足すときは、分類・型式の単位の欄で「＋ 単位を追加…」を選びます。</div>
      <div class="unit-list">${KK.units.list().map((u) => {
        const n = KK.units.usage(u);
        const why = u === '' ? '「単位なし」は削除できません' : n ? `${n} か所で使っているため削除できません` : '削除';
        return `<div class="unit-row"><span class="unit-row__name">${esc(KK.units.label(u))}</span><span class="sub">${n ? `${n} か所で使用` : '未使用'}</span>
          <button class="btn btn--ghost btn--icon" data-unit-del="${esc(u)}" ${u === '' || n ? 'disabled' : ''} title="${esc(why)}"><i class="fa-solid fa-trash-can"></i></button></div>`;
      }).join('')}</div>`;
  }
  function openUnits() {
    unitWin = KK.floating({ id: 'unitWin', title: '使っていない単位の整理', icon: 'fa-broom', width: 380, body: '', onClose: () => { unitWin = null; } });
    renderUnits();
    unitWin.addEventListener('click', async (e) => {
      const d = e.target.closest('[data-unit-del]');
      if (d) {
        const u = d.dataset.unitDel;
        try { await KK.units.remove(u); renderUnits(); unitsChanged(); KK.toast(`単位「${u}」を削除しました`, { kind: 'warn', undo: async () => { await KK.units.ensure([u]); if (unitWin) renderUnits(); unitsChanged(); } }); }
        catch (err) { KK.toast(err.message, { kind: 'warn' }); }
      }
    });
  }

  /**
   * 単位を選ぶ欄の「＋ 単位を追加…」：選ぶと欄のすぐ下に入力欄を出し、Enter で足してその単位を選ぶ。
   * 選び直した値は change で知らせる（窓の保存の手続きがそのまま動く）
   */
  function wireUnitAdd(root) {
    // 選び直す前の値を覚えておく（「＋ 単位を追加…」を選んだら元の値に戻すため）
    root.addEventListener('focusin', (e) => { if (e.target.matches('select')) e.target.dataset.prev = e.target.value; });
    root.addEventListener('change', (e) => {
      const sel = e.target;
      if (!sel.matches('select')) return;
      if (sel.value !== KK.units.ADD) { if (!sel.value.startsWith('__add')) sel.dataset.prev = sel.value; return; }
      e.stopPropagation();
      sel.value = sel.dataset.prev ?? [...sel.options].find((o) => o.defaultSelected)?.value ?? '';
      openAdder(sel);
    }, true);
  }
  /**
   * 選ぶ欄のすぐ下に「足す」欄を出す（単位・選択肢で共通）。Enter で足してその値を選び、change で知らせる。
   * opts：{ placeholder, aria, add(text) → Promise<{ value, label, msg }> }（足せないときは例外の文を欄に出す）
   */
  function openAdder(sel, opts = unitAdder) {
    const host = sel.closest('td, .field') || sel.parentElement;
    host.querySelector('.unitadd')?.remove();
    const box = document.createElement('div');
    box.className = 'unitadd';
    box.innerHTML = `<input class="input" data-unitadd placeholder="${KK.util.esc(opts.placeholder)}" aria-label="${KK.util.esc(opts.aria)}">
      <button type="button" class="btn btn--primary btn--small" data-unitadd-ok><i class="fa-solid fa-plus"></i>追加</button>
      <button type="button" class="btn btn--ghost btn--icon" data-unitadd-no title="やめる (Esc)"><i class="fa-solid fa-xmark"></i></button>`;
    host.appendChild(box);
    const input = box.querySelector('[data-unitadd]');
    const close = () => { box.remove(); sel.focus(); };
    const ok = async () => {
      try {
        const r = await opts.add(input.value);
        const opt = document.createElement('option'); opt.value = r.value; opt.textContent = r.label;
        const before = sel.querySelector('option[value="__addopt"]') || sel.querySelector('option[value=""]') || sel.querySelector(`option[value="${KK.units.ADD}"]`);
        sel.insertBefore(opt, before);
        box.remove();
        sel.value = r.value; sel.dataset.prev = r.value;
        KK.flash(sel); sel.focus();
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        KK.toast(r.msg);
      } catch (err) { input.classList.add('is-invalid'); KK.toast(err.message, { kind: 'warn' }); input.focus(); input.select(); }
    };
    box.addEventListener('click', (e) => { if (e.target.closest('[data-unitadd-ok]')) ok(); else if (e.target.closest('[data-unitadd-no]')) close(); });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    box.addEventListener('input', () => input.classList.remove('is-invalid'));
    input.focus();
  }
  const unitAdder = {
    placeholder: '例：mN', aria: '足す単位',
    async add(text) { const u = await KK.units.add(text); unitsChanged(); return { value: u, label: KK.units.label(u), msg: `単位「${u}」を追加して選びました` }; }
  };

  KK.masters = { openLocations, openUnits, wireUnitAdd, openAdder };
})();
