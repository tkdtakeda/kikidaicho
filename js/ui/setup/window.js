/* ── 分類と型式の窓 ──
   左：大分類 › 分類 の一覧（探す欄つき）。右：選んだものの画面。
   ・大分類：見分け方と共通の項目（kind-view.js）
   ・分類：基本・1 台ずつ入れる項目・型式の表（category-view.js）
   変えたことはすぐに保存し、上の帯に「〇〇を保存しました ［元に戻す］」を出す（保存ボタンは持たない）。
   開き方：KK.setupUi.open({ categoryId | kind | modelId, draft, focus })　focus: 'childview' は「中身の詳細に出すもの」へ
   draft：機器の登録で一覧になかった型番。型式の表の点線の行に入れて待つ（Enter で追加 → 登録の欄が自動で選ぶ） */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, norm } = KK.util;
  const S = () => KK.setup;
  const V = () => KK.setupCatView;

  let win = null;
  let node = null; // { type: 'kind', kind } | { type: 'cat', id }
  let navQuery = '';
  let modelQuery = '';
  let undoStack = []; // [{ msg, undo }]
  let quiet = 0; // 自分で保存している間は、ほかの部品からの通知で描き直さない
  let conformOpen = false; // 「直してほしい機器」の一覧を開いているか
  let backWin = null; // 型式を足しに来た元の窓（機器の登録）。帯に「戻る」を出す

  // ── 一覧 ──
  function navHtml() {
    const q = norm(navQuery.trim());
    const modelHits = (c) => (q ? KK.repo.models.forCategory(c.id).filter((m) => norm(`${m.modelNo} ${m.name} ${KK.inherit.companyName(m.makerId)}`).includes(q)).length : 0);
    return `<label class="search"><i class="fa-solid fa-magnifying-glass"></i><input class="input" data-navq value="${esc(navQuery)}" placeholder="分類・型式で探す" aria-label="分類・型式で探す"></label>
      ${KK.kinds.list().map((k) => {
        // 中身の分類（セットの中に入る物）は、セットのすぐ下に字下げして並べる（入れ子の関係を位置で見せる）
        const cats = KK.setupCatView.withContents(KK.repo.categories.list().filter((c) => c.kind === k.id))
          .map(({ c, depth }) => ({ c, depth, hits: modelHits(c), named: !q || norm(c.name).includes(q) })).filter((x) => x.named || x.hits);
        if (q && !cats.length) return '';
        return `<button class="snav__kind" data-node="kind:${k.id}" aria-current="${node?.type === 'kind' && node.kind === k.id}" title="${esc(k.label)}の見分け方と共通の項目">
            <i class="fa-solid ${k.icon}"></i>${esc(k.label)}<span class="sub"><i class="fa-solid fa-fingerprint"></i>見分け方</span></button>
          ${cats.map(({ c, hits, depth }) => `<button class="mlist__item snav__cat${depth ? ' snav__cat--in' : ''}" data-node="cat:${c.id}" aria-current="${node?.type === 'cat' && node.id === c.id}" style="--depth:${depth}"${depth ? ` title="${esc(KK.repo.categories.get(c.parentCategoryId)?.name || '')}の中身"` : ''}>
            <span>${KK.conform.count(c.id) ? '<i class="fa-solid fa-triangle-exclamation snav__warn" title="直してほしい機器があります"></i>' : ''}${depth ? '<i class="fa-solid fa-turn-up fa-rotate-90 snav__in" aria-hidden="true"></i><span class="snav__inlabel">中身</span>' : ''}${esc(c.name)}</span><span class="sub${hits ? ' snav__hit' : ''}" title="${hits ? '探す言葉に一致した型式' : '機器の台数と、登録した型式の数'}">${hits ? `型式 ${hits} 件が一致` : `${KK.repo.categories.usage(c.id)} 台・型式 ${KK.repo.models.forCategory(c.id).length}`}</span></button>`).join('')}
          ${q ? '' : `<button class="btn btn--ghost btn--small snav__add" data-new-cat="${k.id}"><i class="fa-solid fa-plus"></i>分類を追加</button>`}`;
      }).join('') || '<div class="sub">該当する分類・型式はありません</div>'}`;
  }

  // ── 状態の帯 ──
  /** undoLabel：取り消した直後は「さらに戻す」（まだ前の変更が残っていることを示す） */
  function statusHtml(text = '', { warn = false, undo = false, undoLabel = '元に戻す' } = {}) {
    if (!text) return '<span>変えた内容はすぐに保存されます</span>';
    return `<i class="fa-solid ${warn ? 'fa-triangle-exclamation' : 'fa-circle-check'}"></i><span data-status-msg>${esc(text)}</span>
      ${backWin?.isConnected ? '<button type="button" class="btn btn--small" data-back title="型式を選んだ登録の窓を前に出します"><i class="fa-solid fa-arrow-left"></i>登録の窓に戻る</button>' : ''}
      ${undo ? `<button type="button" class="btn btn--ghost btn--small" data-undo title="${esc(undoStack.at(-1) ? `「${undoStack.at(-1).msg}」を取り消す` : '直前の変更を取り消す')}"><i class="fa-solid fa-rotate-left"></i>${undoLabel}</button>` : ''}`;
  }
  function setStatus(text, opt = {}) {
    const bar = win?.querySelector('.setup__status'); if (!bar) return;
    bar.classList.toggle('is-warn', !!opt.warn);
    bar.innerHTML = statusHtml(text, { warn: opt.warn, undo: opt.undo ?? undoStack.length > 0, undoLabel: opt.undoLabel });
    if (text) KK.flash(bar);
  }

  /** 部品に渡す道具 */
  const ctl = {
    win: () => win,
    /** 保存できた：帯に出し、取り消しを積む */
    done(msg, undo, opt = {}) {
      if (undo) { undoStack.push({ msg, undo }); if (undoStack.length > 30) undoStack.shift(); }
      setStatus(msg, { warn: opt.warn });
    },
    /** 保存できなかった：理由を帯に出す（取り消しは出したまま） */
    warn(msg) { setStatus(msg, { warn: true }); },
    /** 描き直す。フォーカスのあった欄と、開いている小窓は保つ */
    refresh(opt = {}) { render(); if (opt.flash) KK.flash(win?.querySelector(`.setup__view ${opt.flash}`)); }
  };

  async function undoLast() {
    const last = undoStack.pop(); if (!last) return;
    quiet++;
    try { await last.undo(); setStatus(`取り消しました（${last.msg.replace(/。.*$/, '')}）`, { undo: undoStack.length > 0, undoLabel: `さらに戻す（あと ${undoStack.length} 件）` }); }
    catch (e) { setStatus(`元に戻せませんでした：${e.message}`, { warn: true }); }
    finally { quiet--; }
    KK.fieldPop.close();
    render();
  }

  // ── 描く ──
  function focusKey(el) {
    if (!el || !win?.contains(el)) return null;
    const row = el.closest('[data-mid]');
    const attr = ['data-c', 'data-cell', 'data-new', 'data-mq', 'data-navq', 'data-skey', 'data-cv'].find((a) => el.hasAttribute(a));
    if (attr) return `${row ? `[data-mid="${row.dataset.mid}"] ` : ''}[${attr}="${CSS.escape(el.getAttribute(attr))}"]`;
    if (el.matches('[data-combo-input]') && row) return `[data-mid="${row.dataset.mid}"] [data-combo-input]`;
    return null;
  }
  function render() {
    if (!win) return;
    if (node?.type === 'cat' && !KK.repo.categories.get(node.id)) node = null;
    if (!node) { const first = KK.repo.categories.list()[0]; node = first ? { type: 'cat', id: first.id } : { type: 'kind', kind: KK.kinds.list()[0].id }; }
    const keep = focusKey(document.activeElement);
    const view = win.querySelector('.setup__view');
    const scroll = view.querySelector('.mgrid-wrap')?.scrollTop || 0;
    win.querySelector('.setup__nav').innerHTML = navHtml();
    view.innerHTML = node.type === 'kind' ? KK.setupKindView.html(node.kind) : V().html(KK.repo.categories.get(node.id), modelQuery, { conformOpen });
    const wrap = view.querySelector('.mgrid-wrap'); if (wrap) { wrap.scrollTop = scroll; V().filterRows(view, modelQuery); }
    KK.fieldPop.redraw();
    if (keep) { const el = win.querySelector(keep); if (el && document.activeElement !== el) el.focus(); }
  }

  function select(next) {
    KK.fieldPop.close();
    node = next;
    if (next.type === 'cat') { modelQuery = ''; conformOpen = false; }
    render();
    win.querySelector('.setup__view').scrollTop = 0;
  }

  // ── 分類の基本 ──
  async function saveBasic(el) {
    const cat = KK.repo.categories.get(node.id); if (!cat) return;
    const k = el.dataset.c;
    // 最小表示量は欄の文字（「入力値のまま」など）を保存する値に直す。直せなければそのまま渡し、理由を帯に出す
    const v = k === 'resolution' ? (KK.num.parseRes(el.value) ?? el.value) : el.value;
    if (String(cat[k] ?? '') === v.trim()) return;
    el.classList.remove('is-invalid');
    try {
      quiet++;
      const undo = await S().updateCategory(cat.id, { [k]: k === 'intervalMonths' ? v.normalize('NFKC') : v });
      const label = { name: '分類名', kind: '大分類', intervalMonths: '校正周期', calType: '校正区分', unit: '測定値の単位', resolution: '最小表示量', parentCategoryId: '親にする分類' }[k];
      const orphans = k === 'parentCategoryId' ? S().orphanCount(cat.id) : 0;
      ctl.done(`${cat.name}の${label}を保存しました${orphans ? `。親のない機器が ${orphans} 台あります（編集で親を選んでください）` : ''}`, undo, orphans ? { warn: true } : {});
      render();
      KK.flash(win.querySelector(`[data-c="${k}"]`));
    } catch (e) { el.classList.add('is-invalid'); ctl.warn(e.message); }
    finally { quiet--; }
  }

  // ── 型式の表 ──
  async function saveCell(el) {
    const tr = el.closest('[data-mid]'); if (!tr) return;
    const m = KK.repo.models.get(tr.dataset.mid); if (!m) return;
    const cat = KK.repo.categories.get(m.categoryId);
    const dateRow = el.closest('[data-date]');
    // 日付の欄：省略できる月・日があるため、3 つの欄から出たときに保存する（打っている間は保存しない）。値が変わっていなければ何もしない
    if (dateRow && KK.readDateInput(dateRow) === String(m.props?.[dateRow.dataset.prop] ?? '')) { dateRow.classList.remove('is-invalid'); return; }
    let patch;
    try { patch = V().readCell(el, m, cat); } catch (e) { el.classList.add('is-invalid'); ctl.warn(e.message); return; }
    if (!patch) return;
    const target = dateRow || el;
    target.classList.remove('is-invalid');
    try {
      quiet++;
      const undo = await S().updateModel(m.id, patch);
      const label = KK.inherit.modelLabel(KK.repo.models.get(m.id));
      ctl.done(`型式「${label}」を保存しました${KK.directory.modelUsage(m.id) ? `（${KK.directory.modelUsage(m.id)} 台に反映）` : ''}`, undo);
      KK.flash(el.closest('td'));
      if ('unit' in patch) { const u = KK.units.label(KK.repo.models.get(m.id).unit ?? cat.unit ?? ''); const s = tr.querySelector('[data-range-unit]'); if (s) s.textContent = u === KK.units.NONE_LABEL ? '' : u; }
      tr.dataset.q = norm(`${KK.repo.models.get(m.id).modelNo} ${KK.repo.models.get(m.id).name} ${KK.inherit.companyName(KK.repo.models.get(m.id).makerId)}`);
    } catch (e) { target.classList.add('is-invalid'); ctl.warn(e.message); }
    finally { quiet--; }
  }
  async function addModel(el) {
    const row = el.closest('[data-draft]');
    const values = { modelNo: row.querySelector('[data-new="modelNo"]').value.trim(), name: row.querySelector('[data-new="name"]').value.trim() };
    if (!values.modelNo && !values.name) return;
    try {
      quiet++;
      const { id, undo } = await S().createModel(node.id, values);
      ctl.done(`型式「${KK.inherit.modelLabel(KK.repo.models.get(id))}」を追加しました${backWin?.isConnected ? '。登録の窓で選びました（測定範囲などを入れてから戻れます）' : ''}`, undo);
      modelQuery = '';
      render();
      const tr = win.querySelector(`[data-mid="${id}"]`);
      KK.flash(tr);
      // 名前を入れた欄の次へ進む（型番 → 名称 → 次の列）
      const next = el.dataset.new === 'modelNo' && !values.name ? tr.querySelector('[data-cell="name"]') : tr.querySelector('td[data-col] input, td[data-col] select');
      (next || tr.querySelector('[data-cell="name"]'))?.focus();
    } catch (e) { el.classList.add('is-invalid'); ctl.warn(e.message); }
    finally { quiet--; }
  }
  function modelMenu(btn) {
    const id = btn.closest('[data-mid]').dataset.mid; const m = KK.repo.models.get(id);
    const why = S().modelDeleteBlock(id);
    KK.menu(btn, [
      { icon: 'fa-filter', label: 'この型式の機器を台帳に表示', run: () => showAssets(m.modelNo || m.name) },
      { sep: true },
      { icon: 'fa-trash-can', label: '型式を削除', danger: true, disabled: !!why, reason: why, run: async () => {
        try {
          const undo = await S().removeModel(id); render();
          KK.toast(`型式「${KK.inherit.modelLabel(m)}」を削除しました`, { kind: 'warn', undo: async () => { await undo(); render(); } });
        } catch (e) { ctl.warn(e.message); }
      } }
    ]);
  }
  function categoryMenu(btn) {
    const cat = KK.repo.categories.get(node.id);
    const why = S().deleteBlock(cat.id);
    const nModels = KK.repo.models.forCategory(cat.id).length;
    KK.menu(btn, [
      { icon: 'fa-trash-can', label: nModels ? `分類を削除（型式 ${nModels} 件も消えます）` : '分類を削除', danger: true, disabled: !!why, reason: why, run: async () => {
        try {
          const undo = await S().removeCategory(cat.id);
          node = null; render();
          KK.toast(`分類「${cat.name}」を削除しました`, { kind: 'warn', undo: async () => { await undo(); node = { type: 'cat', id: cat.id }; render(); } });
        } catch (e) { ctl.warn(e.message); }
      } }
    ]);
  }
  const showAssets = (query) => { KK.state.set({ query, searchScope: 'all', locationId: 'ALL', statusFilter: 'all', selectedId: null }); KK.toast(`「${query}」で台帳を絞り込みました`, { kind: 'info' }); };

  async function newCategory(kind) {
    try {
      const { id, undo } = await S().createCategory(kind);
      ctl.done('分類を追加しました。名前を入れてください', undo);
      select({ type: 'cat', id });
      const name = win.querySelector('[data-c="name"]'); name?.focus(); name?.select();
    } catch (e) { ctl.warn(e.message); }
  }

  /** つながりの札を押したとき：その場所へ移り、光らせる（KK.fieldGuide の行き先） */
  function goTo(target) {
    KK.fieldPop.close();
    const kind = node?.type === 'kind' ? node.kind : KK.repo.categories.get(node?.id)?.kind;
    const shine = (sel) => { const el = win.querySelector(sel); if (!el) return; el.scrollIntoView({ block: 'nearest' }); KK.flash(el); return el; };
    if (target === 'identity' || target === 'kind') {
      select({ type: 'kind', kind });
      shine(target === 'identity' ? '.setup__view .sv-sec' : '.setup__view .sv-sec:last-of-type .fchips');
    } else if (target === 'models') shine('.mgrid-wrap');
    else if (target === 'companies') KK.directoryUi.openCompanies();
    else if (target === 'units') KK.masters.openUnits();
    else if (target === 'conform') { conformOpen = true; render(); shine('.setup__view .conform'); }
    else if (target.startsWith('basic:')) { const el = shine(`[data-c="${CSS.escape(target.slice(6))}"]`); el?.focus(); }
  }

  /** 型式を足しに来た元の窓（機器の登録）を前に出す */
  function goBack() {
    if (!backWin?.isConnected) { backWin = null; setStatus(''); return; }
    backWin.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    const el = backWin.querySelector('[data-combo="model"] [data-combo-input]');
    el?.focus(); KK.flash(el?.closest('.field') || backWin);
  }

  // ── 直してほしい機器（型式とずれている値）──
  /** セットの中身の分類を作り、その画面を開く（名前を入れてもらう） */
  async function contentsAdd(parentId) {
    try {
      const { id, undo } = await S().createContents(parentId);
      const p = KK.repo.categories.get(parentId);
      select({ type: 'cat', id });
      ctl.done(`「${p.name}」の中身の分類を作りました。名前と、1 個ずつ入れる項目（呼び寸法など）を決めてください`, undo);
      const nm = win.querySelector('[data-c="name"]'); nm?.focus(); nm?.select();
    } catch (e) { ctl.warn(e.message); }
  }
  /** 中身にする（parentId）／中身をやめる（null）。機器の親子はそのまま */
  async function contentsLink(childId, parentId) {
    const c = KK.repo.categories.get(childId); if (!c) return;
    const before = KK.repo.categories.get(c.parentCategoryId);
    try {
      const undo = await S().updateCategory(childId, { parentCategoryId: parentId });
      const p = KK.repo.categories.get(parentId);
      const orphans = parentId ? S().orphanCount(childId) : 0;
      ctl.done(parentId ? `「${c.name}」を「${p.name}」の中身にしました${orphans ? `。セットに入っていない機器が ${orphans} 台あります（編集でセットを選んでください）` : ''}`
        : `「${c.name}」を「${before?.name || ''}」の中身でなくしました（単独で登録できます）`, undo, orphans ? { warn: true } : {});
      render();
    } catch (e) { ctl.warn(e.message); render(); }
  }

  /** 中身の詳細に出す・隠す（すぐ保存） */
  async function childViewSet(box) {
    const cat = KK.repo.categories.get(node?.id); if (!cat) return;
    const it = KK.childView.items(cat).find((x) => x.key === box.dataset.cv);
    quiet++;
    try {
      const undo = await KK.childView.set(cat.id, box.dataset.cv, box.checked);
      ctl.done(`中身の詳細で「${it?.label || ''}」を${box.checked ? '出す' : '隠す'}ようにしました`, undo);
    } catch (e) { ctl.warn(e.message); } finally { quiet--; }
    render();
    KK.flash(win.querySelector(`[data-cv="${CSS.escape(box.dataset.cv)}"]`)?.closest('label'));
  }

  /** 分類を大分類の共通の項目どおりにする（分類の画面・大分類の画面のどちらからでも） */
  async function followKind(catId) {
    const c = KK.repo.categories.get(catId); if (!c) return;
    try {
      const r = await KK.setup.followKind(catId);
      if (!r.labels.length) return;
      ctl.done(`${c.name}を${KK.kinds.get(c.kind).label}の共通の項目どおりにしました（${r.labels.join('・')}を使う）`, r.undo);
      ctl.refresh({ flash: node?.type === 'kind' ? '.kdiff-list, .kdiff' : '.kdiff' });
    } catch (e) { ctl.warn(e.message); }
  }

  async function conformAct(btn) {
    const id = btn.closest('[data-aid]').dataset.aid;
    const a = KK.repo.assets.get(id); if (!a) return;
    const who = KK.rules.identity(a) || '名前なし';
    if (btn.dataset.conform === 'edit') { KK.assetForm.openEdit(id); return; }
    try {
      quiet++;
      if (btn.dataset.conform === 'align') {
        const undo = await KK.conform.align(id);
        ctl.done(`${who} の値を${KK.conform.usesModel(KK.repo.categories.get(a.categoryId)) ? '型式' : '分類'}にそろえました`, undo);
        render();
        KK.flash(win.querySelector('.setup__view .conform') || win.querySelector('.setup__view .sv-head'));
      } else {
        const { id: mid, undo } = await KK.conform.makeModel(id);
        const label = KK.inherit.modelLabel(KK.repo.models.get(mid));
        ctl.done(`${who} の値で型式「${label}」を作り、付け替えました。型番・名称は表で直せます`, undo);
        modelQuery = '';
        render();
        const tr = win.querySelector(`[data-mid="${mid}"]`);
        if (tr) { tr.scrollIntoView({ block: 'nearest' }); KK.flash(tr); const el = tr.querySelector('[data-cell="name"]'); el?.focus(); el?.select(); }
      }
    } catch (e) { ctl.warn(e.message); }
    finally { quiet--; }
  }

  // ── 並べ替え（つかんで動かす。表の列は見出しと各行の欄をいっしょに動かす）──
  const sortPlace = (item, ref, after) => {
    if (item.tagName !== 'TH') { after ? ref.after(item) : ref.before(item); return; }
    const key = item.dataset.sortKey; const refKey = ref.dataset.sortKey;
    after ? ref.after(item) : ref.before(item);
    item.closest('table').querySelectorAll('tbody tr').forEach((tr) => {
      const cell = tr.querySelector(`td[data-col="${CSS.escape(key)}"]`); const to = tr.querySelector(`td[data-col="${CSS.escape(refKey)}"]`);
      if (cell && to) { after ? to.after(cell) : to.before(cell); }
    });
  };
  async function sortDrop(info) {
    const cat = node?.type === 'cat' ? KK.repo.categories.get(node.id) : null;
    const kind = node?.type === 'kind' ? node.kind : cat?.kind;
    if (!kind) return;
    try {
      quiet++;
      const r = await S().reorderField(kind, cat?.id || null, info.key, info.beforeKey ? { beforeKey: info.beforeKey } : { afterKey: info.afterKey });
      if (r.moved) ctl.done(`「${r.label}」を「${r.refLabel}」の${info.beforeKey ? '前' : '後ろ'}へ移しました`, r.undo);
      render();
      const el = win.querySelector(`.setup__view [data-sort-key="${CSS.escape(info.key)}"]`);
      if (r.moved && el) KK.flash(el);
      if (info.viaKey) el?.querySelector('button')?.focus(); // キーボードで動かしたときは、動かしたものに印を残す
    } catch (e) { ctl.warn(e.message); render(); }
    finally { quiet--; }
  }

  // ── 操作をつなぐ ──
  function wire() {
    KK.sortable.attach(win, {
      handle: '.setup__view [data-sort-key]',
      item: (h) => h.closest('[data-sort-key]'),
      place: sortPlace,
      // 列をつかんだら、その列の欄に色を付ける（どの列を動かしているかが、表のどの行でも分かる）
      mark: (item, on) => { if (item.tagName === 'TH') item.closest('table').querySelectorAll(`td[data-col="${CSS.escape(item.dataset.sortKey)}"]`).forEach((td) => td.classList.toggle('is-sort-col', on)); },
      onStart: () => KK.fieldPop.close(),
      onDrop: sortDrop,
      onCancel: () => render()
    });
    win.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-undo]')) { undoLast(); return; }
      if (t.closest('[data-back]')) { goBack(); return; }
      const nd = t.closest('[data-node]');
      if (nd) { const [type, id] = nd.dataset.node.split(':'); select(type === 'kind' ? { type, kind: id } : { type, id }); return; }
      const nc = t.closest('[data-new-cat]'); if (nc) { newCategory(nc.dataset.newCat); return; }
      const go = t.closest('[data-goto]'); if (go) { goTo(go.dataset.goto); return; }
      const cf = t.closest('[data-conform]'); if (cf) { conformAct(cf); return; }
      const fk0 = t.closest('[data-follow-kind]'); if (fk0) { followKind(fk0.dataset.followKind); return; }
      const ca = t.closest('[data-contents-add]'); if (ca) { contentsAdd(ca.dataset.contentsAdd); return; }
      const cd = t.closest('[data-contents-detach]'); if (cd) { contentsLink(cd.dataset.contentsDetach, null); return; }
      if (t.closest('.fpop')) return;
      if (node?.type === 'kind') { KK.setupKindView.click(e, ctl, node.kind); return; }
      const cat = KK.repo.categories.get(node?.id); if (!cat) return;
      const add = t.closest('[data-fadd]');
      if (add) { KK.fieldPop.openNew({ ctl, kind: cat.kind, catId: cat.id, place: add.dataset.fadd, anchorSel: `[data-fkey="__new_${add.dataset.fadd}"]` }); return; }
      const fk = t.closest('[data-fkey]');
      if (fk) { KK.fieldPop.open({ ctl, kind: cat.kind, catId: cat.id, key: fk.dataset.fkey, anchorSel: `.${fk.classList.contains('colhead') ? 'colhead' : 'fchip'}[data-fkey="${CSS.escape(fk.dataset.fkey)}"]` }); return; }
      if (t.closest('[data-open-units]')) { KK.masters.openUnits(); return; }
      const mm = t.closest('[data-mmore]'); if (mm) { modelMenu(mm); return; }
      const cs = t.closest('[data-calspec]');
      if (cs) {
        const [store, id] = cs.dataset.calspec.split(':');
        const rec = store === 'models' ? KK.repo.models.get(id) : KK.repo.categories.get(id);
        if (rec) KK.calSpecUi.open({ store, id, label: store === 'models' ? `型式 ${KK.inherit.modelLabel(rec)}` : `分類 ${rec.name}` }, { onChange: () => render() });
        return;
      }
      const cm = t.closest('[data-cmore]'); if (cm) { categoryMenu(cm); return; }
    });
    win.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-conform-box]')) conformOpen = e.target.open; }, true);
    // 小窓の外を押したら閉じる
    win.addEventListener('mousedown', (e) => {
      if (KK.fieldPop.isOpen() && !e.target.closest('.fpop, [data-fkey], [data-kfield], .menu')) KK.fieldPop.close();
    });
    win.addEventListener('change', (e) => {
      const t = e.target;
      if (t.closest('.fpop')) return;
      if (node?.type === 'kind') { KK.setupKindView.change(e, ctl, node.kind); return; }
      if (t.matches('[data-c]')) { saveBasic(t); return; }
      if (t.matches('[data-contents-adopt]') && t.value) { contentsLink(t.value, t.dataset.contentsAdopt); return; }
      if (t.matches('[data-cv]')) { childViewSet(t); return; }
      if (t.matches('[data-new]')) { addModel(t); return; }
      if (t.closest('[data-date]') && e.isTrusted) return; // 日付は欄を出たときに保存する（下の focusout）。「今日」のボタンは自分で change を起こす
      if (t.closest('[data-mid]') && !t.matches('[data-combo-input]')) saveCell(t);
    });
    // 日付の欄（年・月・日）から出たとき
    win.addEventListener('focusout', (e) => {
      const row = e.target.closest?.('[data-date]');
      if (!row || !row.isConnected || !row.closest('[data-mid]') || row.contains(e.relatedTarget)) return;
      saveCell(row.querySelector('input'));
    });
    win.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-navq]')) {
        navQuery = t.value;
        win.querySelector('.setup__nav').innerHTML = navHtml();
        const q = win.querySelector('[data-navq]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
        return;
      }
      if (t.matches('[data-mq]')) { modelQuery = t.value; V().filterRows(win, modelQuery); }
      // 点線の行：打った言葉で、すでにある型式を上に出し、ほかの分類にあるかも知らせる
      if (t.matches('[data-new]')) {
        if (e.isTrusted) delete t.dataset.pending;
        const row = t.closest('[data-draft]'); const cat = KK.repo.categories.get(node?.id);
        const text = [...row.querySelectorAll('[data-new]')].map((x) => x.value.trim()).filter(Boolean).join(' ');
        V().filterRows(win, text || modelQuery);
        const hint = row.querySelector('[data-draft-hint]'); if (hint && cat) hint.innerHTML = V().draftHint(cat, text);
      }
      if (t.classList.contains('is-invalid')) t.classList.remove('is-invalid');
    });
    win.addEventListener('keydown', (e) => {
      // 分類名などは Enter で保存して次へ（入力補助が次の欄へ移す。change は移ったときに起きる）
      if (e.key === 'Enter' && !e.isComposing && e.target.matches('[data-navq]')) {
        e.preventDefault(); const first = win.querySelector('.setup__nav [data-node^="cat:"]'); if (first) { first.click(); if (navQuery) { modelQuery = navQuery; render(); } }
      }
    });
    // 一覧で型式が一致した分類を開いたら、表もその言葉で絞る
    win.querySelector('.setup__nav').addEventListener('click', (e) => {
      const nd = e.target.closest('[data-node^="cat:"]');
      if (nd && navQuery && nd.querySelector('.snav__hit')) { modelQuery = navQuery; render(); }
    });
    // 機器の登録から渡された型番：欄を出たら（Enter・Tab）型式として追加する
    win.addEventListener('focusout', (e) => { if (e.target.matches('[data-new][data-pending]')) { delete e.target.dataset.pending; addModel(e.target); } });
    // 数値の欄：出たときに表示桁をそろえる
    win.addEventListener('focusout', (e) => {
      if (!e.target.matches('[data-num]')) return;
      const d = e.target.dataset.digits === '' ? null : Number(e.target.dataset.digits);
      const r = KK.num.format(e.target.value, d); if (r.valid && r.text !== e.target.value) e.target.value = r.text;
    }, true);
    // 表をスクロールしたら、開いている候補の一覧を欄に付いて動かす。欄が表の外に出たら閉じる
    win.addEventListener('scroll', (e) => {
      const wrap = e.target; if (!wrap.classList?.contains('mgrid-wrap')) return;
      const box = wrap.getBoundingClientRect();
      wrap.querySelectorAll('.combo__list:not([hidden])').forEach((l) => {
        const input = l.closest('.combo').querySelector('.combo__input'); const r = input.getBoundingClientRect();
        if (r.bottom < box.top || r.top > box.bottom || r.right < box.left || r.left > box.right) l.hidden = true;
        else KK.combo.placeList(input, l);
      });
    }, true);
    KK.combo.wire(win, { mdMaker: KK.directoryUi.companySource('maker') });
    KK.resInput.wire(win);
    KK.masters.wireUnitAdd(win);
    wireOptionAdd();
    KK.wireFormAssist(win);
  }

  /**
   * 型式の表の選択肢の欄で「＋ 選択肢を追加…」を選んだら、欄の下で名前を入れて足す。
   * 足した選択肢はその型式に入る（選択肢の追加と型式の保存は、それぞれ元に戻せる）
   */
  function wireOptionAdd() {
    win.addEventListener('change', (e) => {
      const sel = e.target;
      if (!sel.matches('select[data-prop]') || sel.value !== V().OPT_ADD || !sel.closest('[data-mid]')) return;
      e.stopPropagation();
      sel.value = sel.dataset.prev ?? [...sel.options].find((o) => o.defaultSelected)?.value ?? '';
      const cat = KK.repo.categories.get(KK.repo.models.get(sel.closest('[data-mid]').dataset.mid)?.categoryId); if (!cat) return;
      const key = sel.dataset.prop;
      const name = KK.catFields(cat).find((f) => f.key === key)?.label || '';
      KK.masters.openAdder(sel, {
        placeholder: `${name}の新しい選択肢`, aria: `${name}に足す選択肢`,
        async add(text) {
          quiet++;
          try {
            const undo = await S().addOption(cat.kind, cat.id, key, text);
            const v = String(text).trim();
            ctl.done(`「${name}」に選択肢「${v}」を足しました`, undo);
            return { value: v, label: v, msg: `選択肢「${v}」を足して選びました` };
          } finally { quiet--; }
        }
      });
    }, true);
  }

  function onData({ what }) {
    if (!win || quiet) return;
    if (['assets', 'models', 'categories', 'kinds', 'companies', 'replace', 'restore', 'units'].includes(what)) {
      // 入力中の欄は描き直さない（打っている値が消えるため）。小窓の操作は自分で描き直す
      if (win.contains(document.activeElement) && document.activeElement.matches('input, textarea')) return;
      render();
    }
  }

  KK.setupUi = {
    open({ categoryId, kind, modelId, draft, goto, back, focus } = {}) {
      backWin = back || null;
      const m = modelId && KK.repo.models.get(modelId);
      if (m) node = { type: 'cat', id: m.categoryId };
      else if (kind && KK.kinds.get(kind)) node = { type: 'kind', kind };
      else if (categoryId && KK.repo.categories.get(categoryId)) node = { type: 'cat', id: categoryId };
      else if (!win) node = null;
      if (!win) {
        undoStack = []; navQuery = '';
        win = KK.floating({ id: 'setupWin', title: '分類と型式', icon: 'fa-shapes', width: Math.min(1320, window.innerWidth - 32),
          body: '<div class="setup"><nav class="setup__nav" aria-label="大分類と分類"></nav><div class="setup__main"><div class="setup__status" aria-live="polite"></div><div class="setup__view"></div></div></div>',
          onClose: () => { win = null; KK.fieldPop.close(); } });
        win.classList.add('floating--fill');
        win.style.left = '16px'; win.style.right = 'auto';
        wire();
        setStatus('');
      }
      modelQuery = ''; conformOpen = false;
      render();
      if (m) {
        const tr = win.querySelector(`[data-mid="${m.id}"]`);
        tr?.classList.add('is-hit'); tr?.scrollIntoView({ block: 'nearest' }); tr?.querySelector('[data-cell="modelNo"]')?.focus();
      }
      if (goto) goTo(goto);
      if (focus === 'childview') {
        const sec = win.querySelector('[data-cv-sec]');
        if (sec) { sec.scrollIntoView({ block: 'start' }); KK.flash(sec); sec.querySelector('input')?.focus(); }
      }
      if (draft && node?.type === 'cat') {
        const el = win.querySelector('[data-new="modelNo"]');
        if (el) {
          // プログラムで入れた文字では change が起きないため、欄を出たときに追加する印を付ける（打ち直せば印は消え、ふつうの change で追加）
          el.focus(); el.value = draft; el.dispatchEvent(new Event('input', { bubbles: true })); el.dataset.pending = '1';
          el.closest('tr').scrollIntoView({ block: 'nearest' }); KK.flash(el.closest('tr'));
          ctl.done(`型番「${draft}」を点線の行に入れました。Enter で型式に追加すると、登録の欄で選ばれます`);
        }
      }
      return win;
    },
    /** 型式を選ぶ欄の候補と、一覧にないときの案内（型式の表で追加） */
    modelSource(getCatId, getBack = () => null) {
      return {
        items: () => KK.directory.modelItems(getCatId()),
        missing: {
          label: (t) => `「${t}」は${KK.repo.categories.get(getCatId())?.name || 'この分類'}の型式にありません → 型式の表で追加`,
          run: (t) => KK.setupUi.open({ categoryId: getCatId(), draft: t, back: getBack() })
        }
      };
    },
    isOpen: () => !!win
  };
  KK.bus.on('data:changed', onData);
})();
