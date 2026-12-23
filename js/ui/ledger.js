/* ── 台帳（設置先の見出し＋表） ──
   列は登録簿（KK.columns）から作る。列を足すときは register() だけでよい。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, norm } = KK.util;
  const R = KK.rules;
  /** 写真・書類の印：外観写真があればカメラ、書類だけならクリップ（件数つき） */
  const attMark = (a) => {
    const m = KK.repo.attachments.summary(a.id); if (!m.n) return '';
    return ` <span class="attmark" title="写真・書類 ${m.n} 件${m.photo ? '（外観写真あり）' : ''}"><i class="fa-solid ${m.photo ? 'fa-camera' : 'fa-paperclip'}"></i>${m.n}</span>`;
  };

  // ── 列の登録簿 ──
  KK.columns = KK.createRegistry('columns');
  const dash = '<span class="sub">—</span>';
  [
    { id: 'status', label: '状態', fixed: true, sortVal: (a, c) => -(c.status.rank * 1e6) + (c.status.days ?? 0),
      cell: (a, c) => {
        const f = KK.calRecord.failOf(a); const lim = KK.nonconform.limited(a);
        // 保管庫の機器は、使い始める前に校正が要るか（期限切れ・間近・校正日なし）も示す
        const d = KK.storage.isIn(a) && a.state === 'stored' ? R.dueStatus(a) : null;
        const due = d && ['overdue', 'soon', 'nocal'].includes(d.key) ? ` ${KK.badge(d)}` : '';
        return KK.badge(c.status) + due + (lim ? ` ${KK.badge({ label: '条件つき', icon: 'fa-ruler-horizontal', cls: 'warn' })}` : f ? ` ${KK.badge(KK.calRecord.failBadge(f))}` : '')
          + (!f && KK.nonconform.unchecked(a).length ? ` ${KK.badge({ label: '影響の確認 未', icon: 'fa-magnifying-glass', cls: 'warn' })}` : '');
      } },
    { id: 'identity', label: '番号・名称', fixed: true, sortVal: (a) => R.identity(a), cell: (a, c) => `${c.indent}${c.toggle}<b class="ident" title="${esc(R.idSpec(a).label)}">${esc(R.identity(a))}</b>${R.missingIdentity(a) ? ` <span class="tag tag--warn" title="${esc(R.idSpec(a).label)}が未入力のため、代わりの番号を出しています">${esc(R.idSpec(a).label)} 未入力</span>` : ''}${c.kids ? ` <span class="sub">（${c.kids}）</span>` : ''}${attMark(a)}${a.sample ? ' <span class="tag tag--sample">サンプル</span>' : ''}` },
    { id: 'category', label: '分類', sortVal: (a) => R.category(a).name, cell: (a) => `${KK.kindTag(a)} ${esc(R.category(a).name)}` },
    { id: 'model', label: '型式', max: 260, sortVal: (a) => KK.inherit.modelText(a), cell: (a) => esc(KK.inherit.modelText(a)) || dash },
    { id: 'range', label: '測定範囲', sortVal: (a) => Number(KK.inherit.range(a).value?.max) || 0, cell: (a) => esc(KK.inherit.rangeText(a)) || dash },
    { id: 'resolution', label: '最小表示量', num: true, sortVal: (a) => Number(R.resolution(a).resolution) || 0,
      cell: (a) => (R.resolutionText(a) ? `${esc(R.resolutionText(a))}${KK.conform.check(a)?.diffs.some((d) => d.key === 'resolution' || d.key === 'unit') ? ' <span class="tag tag--warn" title="型式・分類と違う値を機器が持っています（分類と型式で直せます）">要確認</span>' : ''}` : dash) },
    { id: 'mgmtNo', label: '管理番号', sortVal: (a) => a.mgmtNo, cell: (a) => esc(a.mgmtNo) || dash },
    { id: 'serial', label: '製造番号', sortVal: (a) => a.serial, cell: (a) => esc(a.serial) || dash },
    { id: 'maker', label: 'メーカー', sortVal: (a) => KK.inherit.makerName(a), cell: (a) => esc(KK.inherit.makerName(a)) || dash },
    { id: 'calType', label: '校正区分', sortVal: (a) => KK.inherit.calType(a).value, cell: (a) => { const t = KK.calTypes[KK.inherit.calType(a).value]; return `<i class="fa-solid ${t.icon} sub"></i> ${t.label}`; } },
    { id: 'calibrator', label: '校正会社', sortVal: (a) => KK.inherit.calibratorName(a), cell: (a) => esc(KK.inherit.calibratorName(a)) || dash },
    { id: 'location', label: '置き場所', max: 280, sortVal: (a) => KK.repo.locations.path(a.locationId), cell: (a, c) => esc(c.locText) },
    { id: 'lastCal', label: '前回校正', num: true, sortVal: (a) => R.calDate(a), cell: (a) => (R.calDate(a) ? `${R.calDate(a)}${R.isCalInherited(a) ? ' <span class="tag" title="親の校正日を引き継いでいます">親</span>' : ''}` : dash) },
    { id: 'interval', label: '周期', num: true, sortVal: (a) => R.interval(a), cell: (a) => `${R.interval(a)} か月` },
    { id: 'due', label: '次回期限', num: true, sortVal: (a) => R.dueDate(a) || '9999', cell: (a) => R.dueDate(a) || dash },
    { id: 'standards', label: '使用標準器', max: 260,
      sortVal: (a) => KK.trace.standardsOf(KK.trace.currentCalEvent(a)).map((s) => s.label).join('、'),
      cell: (a) => {
        const e = KK.trace.currentCalEvent(a); const list = KK.trace.standardsOf(e);
        if (!list.length) return dash;
        const bad = list.some((s) => s.asset && KK.trace.statusAsOf(s.asset, e.date).key === 'overdue');
        return `${bad ? '<i class="fa-solid fa-triangle-exclamation" style="color:var(--color-danger)" title="校正時に期限切れの標準器を使用"></i> ' : ''}${esc(list.map((s) => s.asset ? R.identity(s.asset) : s.label).join('、'))}`;
      } },
    { id: 'note', label: '備考', max: 240, sortVal: (a) => a.note, cell: (a) => esc(a.note) }
  ].forEach((c, i) => KK.columns.register({ ...c, order: i }));
  KK.defaultHiddenColumns = ['mgmtNo', 'maker', 'calType', 'calibrator', 'interval', 'standards', 'note'];

  let root = null;
  let rowOrder = []; // 表示中の行 ID（キーボード移動用）
  let pickOrder = []; // 保管庫：表示中で選べる機器の ID（まとめた行の中身を含む。「すべて選ぶ」用）
  let groupOf = new Map(); // 保管庫：まとめた行の ID → 中身の機器 ID（古い順）

  /**
   * 保管庫で番号なしの機器は、同じ物（分類・型式・メーカー・校正日・周期・備考・状態が同じ）を 1 行にまとめ、台数で見せる。
   * 構成の親・子、2 台に満たないものはまとめない。行の ID は 'g:' ＋ 先頭の機器 ID。
   */
  const groupKey = (a, today) => [a.categoryId, KK.inherit.modelText(a), KK.inherit.makerName(a), R.calDate(a), R.interval(a), String(a.note || '').trim(), R.rollup(a, today).key, a.sample ? 1 : 0].join('\u0001');
  const groupable = (a) => a.state === 'stored' && !a.parentId && R.idSpec(a).none && !KK.repo.assets.children(a.id).length;
  function groupTops(tops, today) {
    const buckets = new Map();
    tops.forEach((a) => { if (!groupable(a)) return; const k = groupKey(a, today); buckets.set(k, [...(buckets.get(k) || []), a]); });
    const out = []; const done = new Set();
    tops.forEach((a) => {
      if (done.has(a.id)) return;
      const list = groupable(a) ? buckets.get(groupKey(a, today)) : null;
      if (!list || list.length < 2) { out.push(a); return; }
      const members = list.slice().sort((x, y) => String(x.createdAt || '').localeCompare(String(y.createdAt || '')));
      members.forEach((m) => done.add(m.id));
      out.push({ group: true, id: `g:${members[0].id}`, members });
    });
    return out;
  }

  // ── 絞り込み ──
  const hay = (a) => norm([a.mgmtNo, a.serial, KK.inherit.modelText(a), KK.inherit.makerName(a), KK.inherit.calibratorName(a), a.note, R.category(a).name, KK.repo.locations.path(a.locationId),
    ...Object.values(a.props || {})].join(' '));

  function scopeAssets() {
    const st = KK.state.get(); const repo = KK.repo;
    let list = repo.assets.list();
    const searchingAll = st.query && st.searchScope === 'all';
    if (st.locationId !== 'ALL' && !searchingAll) {
      const ids = new Set(repo.locations.subtreeIds(st.locationId));
      list = list.filter((a) => ids.has(a.locationId));
    }
    if (!st.showRetired) list = list.filter((a) => a.state !== 'retired');
    if (st.kinds.length) list = list.filter((a) => st.kinds.includes(R.category(a).kind));
    if (st.calTypeFilter) list = list.filter((a) => KK.inherit.calType(a).value === st.calTypeFilter);
    if (st.calibratorFilter) list = list.filter((a) => KK.inherit.calType(a).value === 'external' && KK.inherit.calibrator(a).value === st.calibratorFilter);
    if (st.query) {
      const terms = norm(st.query).split(/\s+/).filter(Boolean);
      list = list.filter((a) => { const h = hay(a); return terms.every((t) => h.includes(t)); });
    }
    return list;
  }

  function computeView() {
    const st = KK.state.get(); const repo = KK.repo; const today = KK.util.today();
    const scoped = scopeAssets();
    const statusOf = new Map(scoped.map((a) => [a.id, R.status(a, today)]));
    const counts = { all: scoped.length };
    statusOf.forEach((s) => { counts[s.key] = (counts[s.key] || 0) + 1; });
    const failed = new Set(scoped.filter((a) => KK.nonconform.pending(a)).map((a) => a.id));
    counts.calfail = failed.size;
    const limited = new Set(scoped.filter((a) => KK.nonconform.limited(a)).map((a) => a.id));
    counts.limited = limited.size;
    counts.outlate = [...statusOf.values()].filter((x) => x.late).length;
    const noResult = new Set(scoped.filter((a) => KK.outside.resultPending(a)).map((a) => a.id));
    counts.calresult = noResult.size;
    const noIdent = new Set(scoped.filter((a) => R.missingIdentity(a)).map((a) => a.id));
    counts.noident = noIdent.size;
    // 未入力の項目名がそろっていれば「標準器名 未入力」のように出す
    const idLabels = [...new Set([...noIdent].map((id) => R.idSpec(KK.repo.assets.get(id)).label))];
    const labels = { noident: idLabels.length === 1 ? `${idLabels[0]} 未入力` : '見分ける項目 未入力' };
    const match = st.statusFilter === 'all' ? scoped
      : st.statusFilter === 'calfail' ? scoped.filter((a) => failed.has(a.id))
        : st.statusFilter === 'limited' ? scoped.filter((a) => limited.has(a.id))
        : st.statusFilter === 'noident' ? scoped.filter((a) => noIdent.has(a.id))
        : st.statusFilter === 'calresult' ? scoped.filter((a) => noResult.has(a.id))
        : st.statusFilter === 'outlate' ? scoped.filter((a) => statusOf.get(a.id).late)
        : scoped.filter((a) => statusOf.get(a.id).key === st.statusFilter);
    const filtering = st.statusFilter !== 'all' || !!st.query || st.kinds.length > 0 || !!st.calTypeFilter || !!st.calibratorFilter;
    // 一致したものに、構成の親を文脈として加える（どのセットの中かが分かるように）
    const show = new Map(match.map((a) => [a.id, false]));
    match.forEach((a) => repo.assets.ancestors(a.id).forEach((p) => { if (!show.has(p.id)) show.set(p.id, true); }));
    const tops = [...show.keys()].map((id) => repo.assets.get(id)).filter((a) => !a.parentId || !show.has(a.parentId));
    return { scoped, match, show, tops, counts, labels, filtering, today };
  }

  function sortList(list, today) {
    const st = KK.state.get(); const col = KK.columns.get(st.sort.key) || KK.columns.get('status');
    const dir = st.sort.dir === 'asc' ? 1 : -1;
    const coll = new Intl.Collator('ja', { numeric: true });
    const ctx = (a) => ({ status: R.rollup(a, today) });
    const keyed = list.map((a) => [a, col.sortVal(a, ctx(a))]);
    keyed.sort((x, y) => {
      const v = typeof x[1] === 'number' && typeof y[1] === 'number' ? x[1] - y[1] : coll.compare(String(x[1] ?? ''), String(y[1] ?? ''));
      return (st.sort.key === 'status' ? v : v * dir) || R.compareIdentity(x[0], y[0]);
    });
    return keyed.map((k) => k[0]);
  }

  // ── 描画 ──
  function headerHtml(view) {
    const st = KK.state.get(); const repo = KK.repo;
    const isAll = st.locationId === 'ALL';
    const loc = repo.locations.get(st.locationId);
    const name = isAll ? 'すべての設置先' : loc?.name;
    const crumb = isAll ? '' : repo.locations.path(st.locationId);
    // 状態（どれか 1 つ）と、要対応の印（状態に重なる）を分けて並べ、まとまりで読めるようにする
    const chipOf = (f) => `<button class="chip chip--${f.cls}${f.flag ? ' chip--flag' : ''}" data-status="${f.id}" aria-pressed="${st.statusFilter === f.id}"><i class="fa-solid ${f.icon}"></i>${esc(view.labels?.[f.id] || f.label)}<b>${f.id === 'all' ? view.counts.all : (view.counts[f.id] || 0)}</b></button>`;
    const shown = R.statusFilters.filter((f) => f.id === 'all' || view.counts[f.id] || st.statusFilter === f.id);
    const flags = shown.filter((f) => f.flag);
    const chips = shown.filter((f) => !f.flag).map(chipOf).join('')
      + (flags.length ? `<span class="place__flags" role="group" aria-label="要対応"><span class="place__flags-label">要対応</span>${flags.map(chipOf).join('')}</span>` : '');
    const active = [];
    if (st.query) active.push(`検索「${esc(st.query)}」${st.searchScope === 'all' ? '（すべての設置先）' : ''}`);
    if (st.kinds.length) active.push(st.kinds.map((k) => KK.kinds.get(k)?.label).join('・') + 'のみ');
    if (st.calTypeFilter) active.push(`${KK.calTypes[st.calTypeFilter].label}校正のみ`);
    if (st.calibratorFilter) active.push(`校正会社：${KK.inherit.companyName(st.calibratorFilter)}`);
    if (st.showRetired) active.push('廃棄を含む');
    const store = KK.storage.isLoc(st.locationId) ? storeBarHtml(view) : '';
    // ラインの校正：社内校正の機器があるライン（保管庫を除く）。進行中なら続きから
    const nCal = !isAll && !KK.storage.isLoc(st.locationId) ? KK.calRun.targets(st.locationId).list.length : 0;
    const curRun = nCal && KK.calRun.current(st.locationId);
    const pg = curRun && KK.calRun.progressWith(curRun);
    const calBtn = nCal ? `<button class="btn place__cal${curRun ? ' is-running' : ''}" data-calrun title="${curRun ? '進行中の校正の続きを開きます' : 'このラインの社内校正の機器をまとめて校正します（測定値・判定・標準器を記録）'}"><i class="fa-solid fa-clipboard-check"></i>${curRun ? `校正を続ける（${pg.done} / ${pg.total} 台）` : `このラインを校正する（社内 ${nCal} 台）`}</button>` : '';
    return `
      <div class="place">
        ${st.navCollapsed ? '<button class="btn btn--ghost btn--icon" data-expand-nav title="設置先の一覧を開く"><i class="fa-solid fa-angles-right"></i></button>' : ''}
        <h2 class="place__name">${esc(name)}</h2>${calBtn}<span class="place__crumb">${esc(crumb)}</span>
        <div class="place__chips" role="group" aria-label="状態で絞り込む">${chips}</div>
      </div>
      ${store}
      ${active.length ? `<div class="active-filters"><i class="fa-solid fa-filter"></i>適用中：${active.join('／')}<button class="btn btn--ghost" data-clear-filters><i class="fa-solid fa-xmark"></i>条件を解除</button></div>` : ''}`;
  }

  /** 保管庫：割り当てられる機器（構成の親・廃棄以外）と、選んだ台数・割り当てボタン */
  const pickable = (a) => !KK.storage.movable(a) && KK.storage.isIn(a);
  function storeBarHtml(view) {
    const picked = KK.state.get().picked.filter((id) => pickable(KK.repo.assets.get(id) || {}));
    const n = picked.length;
    return `<div class="store-bar"><i class="fa-solid fa-box-archive"></i>
      <span>ラインに割り当てる前の機器です。管理番号なしで登録でき、<b>チェック（番号なしの物は台数）で選んでまとめて割り当て</b>ます。</span><span class="spacer"></span>
      ${n ? `<span class="store-bar__n"><b>${n}</b> 台を選択中</span><button class="btn btn--ghost" data-pick-clear>選択を外す</button>` : ''}
      <button class="btn btn--primary" data-assign ${n ? '' : 'disabled'} title="${n ? '' : '左端のチェックで機器を選んでください'}"><i class="fa-solid fa-truck-arrow-right"></i>${n ? `選んだ ${n} 台をラインに割り当てる` : 'ラインに割り当てる'}</button></div>`;
  }

  function tableHtml(view) {
    const st = KK.state.get(); const repo = KK.repo;
    const cols = KK.columns.list().filter((c) => c.fixed || !st.hiddenColumns.includes(c.id));
    const expanded = new Set(st.expanded);
    const storeView = KK.storage.isLoc(st.locationId);
    const picked = new Set(st.picked);
    const baseDepth = st.locationId === 'ALL' ? 0 : repo.locations.path(st.locationId).split(' › ').length;
    rowOrder = []; pickOrder = []; groupOf = new Map();
    const row = (a, depth, inGroup = false) => {
      const context = view.show.get(a.id) === true;
      const kidList = repo.assets.children(a.id).filter((k) => st.showRetired || k.state !== 'retired');
      const visibleKids = view.filtering ? kidList.filter((k) => view.show.has(k.id)) : kidList;
      const open = view.filtering ? visibleKids.length > 0 : expanded.has(a.id);
      const allKids = kidList.length;
      const c = {
        status: depth === 0 ? R.rollup(a, view.today) : R.status(a, view.today),
        indent: `<span class="tree-indent" style="width:${depth * 18}px"></span>`,
        toggle: allKids ? `<button class="tree-toggle" data-toggle="${a.id}" aria-label="構成を${open ? '閉じる' : '開く'}" tabindex="-1"><i class="fa-solid fa-caret-${open ? 'down' : 'right'}"></i></button>` : '<span class="tree-toggle"></span>',
        kids: allKids,
        locText: repo.locations.path(a.locationId).split(' › ').slice(baseDepth).join(' › ') || '（この設置先）'
      };
      rowOrder.push(a.id);
      if (storeView && (depth === 0 || inGroup) && pickable(a)) pickOrder.push(a.id);
      const cls = [a.id === st.selectedId ? 'is-selected' : '', a.state === 'retired' ? 'is-retired' : '', context ? 'is-context' : '', inGroup ? 'is-grouped' : ''].join(' ');
      const pick = !storeView ? '' : `<td class="pick">${(depth === 0 || inGroup) && pickable(a) ? `<input type="checkbox" data-pick="${a.id}" ${picked.has(a.id) ? 'checked' : ''} aria-label="${esc(R.identity(a))} を選ぶ">` : ''}</td>`;
      return `<tr data-id="${a.id}" class="${cls}${picked.has(a.id) && storeView ? ' is-picked' : ''}" aria-selected="${a.id === st.selectedId}">${pick}${cols.map((col) =>
        `<td class="${col.num ? 'num' : ''}"${col.max ? ` style="max-width:${col.max}px" title="${esc(String(col.sortVal(a, c) ?? ''))}"` : ''}>${col.cell(a, c)}</td>`).join('')}</tr>` +
        (open ? visibleKids.map((k) => row(k, depth + 1)).join('') : '');
    };
    /** まとめた行：台数と、割り当てる台数の欄。押すと中身の行を開く */
    const groupRow = (g) => {
      const ids = g.members.map((m) => m.id);
      groupOf.set(g.id, ids);
      const lead = g.members[0];
      const n = ids.length; const k = ids.filter((id) => picked.has(id)).length;
      const open = expanded.has(g.id);
      ids.forEach((id) => { if (pickable(KK.repo.assets.get(id))) pickOrder.push(id); });
      const c = {
        status: R.rollup(lead, view.today), indent: '', kids: 0,
        toggle: `<button class="tree-toggle" data-toggle="${g.id}" aria-label="${n} 台を${open ? '閉じる' : '1 台ずつ見る'}" tabindex="-1"><i class="fa-solid fa-caret-${open ? 'down' : 'right'}"></i></button>`,
        locText: repo.locations.path(lead.locationId).split(' › ').slice(baseDepth).join(' › ') || '（この設置先）'
      };
      const identCell = `${c.toggle}<b class="ident">番号なし</b> <span class="gcount" title="同じ物を 1 行にまとめています（▸ で 1 台ずつ見る）"><i class="fa-solid fa-boxes-stacked"></i>${n} 台</span>
        <span class="gpick"><label>割り当てる<input class="input" type="number" min="0" max="${n}" step="1" value="${k}" data-pick-n="${g.id}" aria-label="割り当てる台数（${n} 台のうち）"></label><span class="sub">/ ${n}</span></span>${lead.sample ? ' <span class="tag tag--sample">サンプル</span>' : ''}`;
      const box = `<td class="pick"><input type="checkbox" data-pick-group="${g.id}" ${k === n ? 'checked' : ''} data-partial="${k > 0 && k < n ? 1 : 0}" aria-label="番号なし ${n} 台をすべて選ぶ"></td>`;
      return `<tr data-group="${g.id}" class="is-group${k ? ' is-picked' : ''}">${box}${cols.map((col) =>
        `<td class="${col.num ? 'num' : ''}"${col.max ? ` style="max-width:${col.max}px"` : ''}>${col.id === 'identity' ? identCell : col.cell(lead, c)}</td>`).join('')}</tr>` +
        (open ? g.members.map((m) => row(m, 1, true)).join('') : '');
    };
    const sorted = sortList(view.tops, view.today);
    const tops = storeView ? groupTops(sorted, view.today) : sorted;
    const head = cols.map((c) => {
      const sorted = st.sort.key === c.id;
      return `<th class="${c.num ? 'num' : ''}" data-col="${c.id}"><button class="th-sort" data-sort="${c.id}" title="並べ替え">${c.label}${sorted ? `<i class="fa-solid fa-arrow-${c.id === 'status' || st.sort.dir === 'desc' ? 'down' : 'up'}"></i>` : ''}</button>
        <span class="col-resize${st.columnWidths[c.id] ? ' is-set' : ''}" data-resize="${c.id}" title="ドラッグで幅を変える／ダブルクリックで自動の幅に戻す"></span></th>`;
    }).join('');
    const body = tops.map((a) => (a.group ? groupRow(a) : row(a, 0))).join('');
    const allOn = pickOrder.length && pickOrder.every((id) => picked.has(id));
    const pickHead = storeView ? `<th class="pick"><input type="checkbox" data-pick-all ${allOn ? 'checked' : ''} ${pickOrder.length ? '' : 'disabled'} aria-label="表示中の機器をすべて選ぶ" title="表示中の機器をすべて選ぶ／外す"></th>` : '';
    return { html: `<table class="grid${storeView ? ' grid--pick' : ''}"><thead><tr>${pickHead}${head}</tr></thead><tbody>${body}</tbody></table>`, cols, empty: !tops.length };
  }

  function emptyHtml(view) {
    const st = KK.state.get();
    if (!KK.repo.locations.list().some((l) => !l.storage) && !KK.repo.assets.list().length) {
      return `<div class="empty"><i class="fa-solid fa-location-dot empty__icon"></i><p>まず設置先（部・課・ライン）を作り、そこに機器を登録します。</p>
        <div class="empty__actions"><button class="btn btn--primary" data-add-loc-empty><i class="fa-solid fa-plus"></i>設置先を作る</button>
        <button class="btn" data-open-panel="sample"><i class="fa-solid fa-flask"></i>サンプルを読み込んで試す</button></div></div>`;
    }
    if (!KK.repo.assets.list().length) {
      return `<div class="empty"><i class="fa-solid fa-box-open empty__icon"></i><p>まだ機器が登録されていません。</p>
        <div class="empty__actions"><button class="btn btn--primary" data-cta><i class="fa-solid fa-plus"></i>個体を登録する</button>
        <button class="btn" data-open-panel="sample"><i class="fa-solid fa-flask"></i>サンプルを読み込んで試す</button></div></div>`;
    }
    if (KK.storage.isLoc(st.locationId) && !view.filtering) {
      return `<div class="empty"><i class="fa-solid fa-box-archive empty__icon"></i><p>保管庫に機器はありません。</p>
        <p class="sub">ここに登録すると管理番号なしで登録でき（製造番号で見分ける分類は製造番号を入れます。製造番号の無い物は「番号なし」で台数をまとめて登録できます）、後でまとめてラインに割り当てられます。</p>
        <button class="btn btn--primary" data-cta><i class="fa-solid fa-plus"></i>保管庫に登録する</button></div>`;
    }
    if (view.filtering) return `<div class="empty"><i class="fa-solid fa-filter-circle-xmark empty__icon"></i><p>条件に一致する機器は 0 件です。</p><button class="btn" data-clear-filters><i class="fa-solid fa-xmark"></i>条件を解除</button></div>`;
    return `<div class="empty"><i class="fa-solid fa-location-dot empty__icon"></i><p>この設置先には、まだ機器がありません。</p><button class="btn btn--primary" data-cta><i class="fa-solid fa-plus"></i>ここに登録する</button></div>`;
  }

  // ── 列幅（手動） ──
  // 表示中の列の順番に合わせ、nth-child の規則を 1 つの <style> に書く（行数が多くても速い）
  function widthCss(widths) {
    const st = KK.state.get();
    const cols = KK.columns.list().filter((c) => c.fixed || !st.hiddenColumns.includes(c.id));
    const off = KK.storage.isLoc(st.locationId) ? 1 : 0; // 保管庫では先頭にチェックの列がある
    return cols.map((c, i) => (widths[c.id] ? `.ledger .grid th:nth-child(${i + 1 + off}), .ledger .grid td:nth-child(${i + 1 + off}) { width: ${widths[c.id]}px; min-width: ${widths[c.id]}px; max-width: ${widths[c.id]}px !important; }` : '')).join('\n');
  }
  function applyWidths(widths) {
    let el = document.getElementById('colWidths');
    if (!el) { el = document.createElement('style'); el.id = 'colWidths'; document.head.appendChild(el); }
    el.textContent = widthCss(widths || KK.state.get().columnWidths);
  }
  function startResize(e, id) {
    e.preventDefault(); e.stopPropagation();
    const th = e.target.closest('th');
    const startX = e.clientX, startW = th.getBoundingClientRect().width;
    const widths = { ...KK.state.get().columnWidths };
    document.body.classList.add('is-resizing');
    const move = (ev) => { widths[id] = Math.max(48, Math.min(800, Math.round(startW + ev.clientX - startX))); applyWidths(widths); };
    const up = () => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      document.body.classList.remove('is-resizing');
      KK.state.set({ columnWidths: widths });
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }

  let flashId = null;
  function render() {
    applyWidths();
    const view = computeView();
    root.querySelector('.ledger__head').innerHTML = headerHtml(view);
    const t = tableHtml(view);
    const wrap = root.querySelector('.ledger__table');
    const scroll = wrap.scrollTop;
    wrap.innerHTML = t.empty ? emptyHtml(view) : t.html;
    wrap.querySelectorAll('[data-partial="1"]').forEach((x) => { x.indeterminate = true; });
    wrap.scrollTop = scroll;
    root.querySelector('.ledger__foot').innerHTML = `表示 <b>${rowOrder.length.toLocaleString()}</b> 行（一致 ${view.match.length.toLocaleString()} 個体）`;
    if (flashId) { KK.flash(wrap.querySelector(`tr[data-id="${flashId}"]`)); flashId = null; }
    KK.bus.emit('ledger:rendered', view);
  }

  /** まとめた行で n 台を選ぶ（古いものから。Infinity で全台、0 で外す） */
  function setGroupPick(gid, n) {
    const ids = (groupOf.get(gid) || []).filter((id) => pickable(KK.repo.assets.get(id) || {}));
    const k = Math.max(0, Math.min(ids.length, n));
    const set = new Set(KK.state.get().picked);
    ids.forEach((id, i) => (i < k ? set.add(id) : set.delete(id)));
    KK.state.set({ picked: [...set] });
  }

  function select(id, opt = {}) {
    KK.state.set({ selectedId: id });
    if (opt.scroll) root.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function mount(node) {
    root = node;
    root.innerHTML = '<div class="ledger__head"></div><div class="ledger__table" tabindex="0" aria-label="台帳の表（↑↓で選択、→←で構成を開閉）"></div><div class="ledger__foot"></div>';
    root.addEventListener('mousedown', (e) => { const h = e.target.closest('[data-resize]'); if (h) startResize(e, h.dataset.resize); });
    root.addEventListener('dblclick', (e) => {
      const h = e.target.closest('[data-resize]'); if (!h) return;
      const w = { ...KK.state.get().columnWidths }; delete w[h.dataset.resize];
      KK.state.set({ columnWidths: w });
    });
    root.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-resize]')) return;
      const pk = t.closest('[data-pick]');
      if (pk) { const set = new Set(KK.state.get().picked); pk.checked ? set.add(pk.dataset.pick) : set.delete(pk.dataset.pick); KK.state.set({ picked: [...set] }); return; }
      const pg = t.closest('[data-pick-group]');
      if (pg) { setGroupPick(pg.dataset.pickGroup, pg.checked ? Infinity : 0); return; }
      if (t.closest('[data-pick-n]') || t.closest('.gpick')) return;
      const pa = t.closest('[data-pick-all]');
      if (pa) {
        const ids = pickOrder.filter((id) => pickable(KK.repo.assets.get(id) || {}));
        const set = new Set(KK.state.get().picked);
        ids.forEach((id) => (pa.checked ? set.add(id) : set.delete(id)));
        KK.state.set({ picked: [...set] }); return;
      }
      if (t.closest('[data-pick-clear]')) { KK.state.set({ picked: [] }); return; }
      if (t.closest('[data-assign]')) { KK.assignUi.open(KK.state.get().picked.filter((id) => pickable(KK.repo.assets.get(id) || {}))); return; }
      if (t.closest('td.pick')) return;
      const chip = t.closest('[data-status]');
      if (t.closest('[data-calrun]')) { KK.calRunUi.open(KK.state.get().locationId); return; }
      if (chip) { KK.state.set({ statusFilter: KK.state.get().statusFilter === chip.dataset.status && chip.dataset.status !== 'all' ? 'all' : chip.dataset.status }); return; }
      if (t.closest('[data-clear-filters]')) { KK.state.set({ statusFilter: 'all', query: '', kinds: [], showRetired: false, calTypeFilter: '', calibratorFilter: '' }); KK.bus.emit('filters:cleared'); return; }
      if (t.closest('[data-expand-nav]')) { KK.state.set({ navCollapsed: false }); return; }
      if (t.closest('[data-cta]')) { KK.assetForm.openNew(); return; }
      if (t.closest('[data-add-loc-empty]')) { KK.masters.openLocations(); return; }
      const sp = t.closest('[data-open-panel]'); if (sp) { KK.panels.open(sp.dataset.openPanel); return; }
      const s = t.closest('[data-sort]');
      if (s) {
        const cur = KK.state.get().sort;
        KK.state.set({ sort: { key: s.dataset.sort, dir: cur.key === s.dataset.sort && cur.dir === 'asc' ? 'desc' : 'asc' } });
        return;
      }
      const tg = t.closest('[data-toggle]'); if (tg) { KK.state.toggleExpanded(tg.dataset.toggle); return; }
      const gr = t.closest('tr[data-group]'); if (gr) { KK.state.toggleExpanded(gr.dataset.group); return; }
      const tr = t.closest('tr[data-id]'); if (tr) select(tr.dataset.id);
    });
    // まとめた行の「割り当てる台数」：古いものから n 台を選ぶ
    root.addEventListener('change', (e) => {
      const el = e.target.closest('[data-pick-n]'); if (!el) return;
      const n = Math.floor(Number(String(el.value).normalize('NFKC')));
      const gid = el.dataset.pickN;
      setGroupPick(gid, Number.isFinite(n) ? n : 0);
      // 描き直したあとも同じ欄で続けて増減できるようにする
      root.querySelector(`[data-pick-n="${CSS.escape(gid)}"]`)?.focus();
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-pick-n]')) { e.preventDefault(); e.target.blur(); } });
    root.querySelector('.ledger__table').addEventListener('keydown', (e) => {
      const st = KK.state.get(); const i = rowOrder.indexOf(st.selectedId);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = rowOrder[i < 0 ? 0 : Math.max(0, Math.min(rowOrder.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (n) select(n, { scroll: true });
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && st.selectedId) {
        if (KK.repo.assets.children(st.selectedId).length) { e.preventDefault(); KK.state.toggleExpanded(st.selectedId, e.key === 'ArrowRight'); }
      }
    });
    KK.bus.on('data:changed', render);
    KK.bus.on('state:changed', ({ keys }) => {
      if (keys.some((k) => ['locationId', 'statusFilter', 'query', 'searchScope', 'selectedId', 'expanded', 'hiddenColumns', 'showRetired', 'kinds', 'calTypeFilter', 'calibratorFilter', 'navCollapsed', 'sort', 'columnWidths', 'picked'].includes(k))) render();
    });
    KK.bus.on('asset:saved', ({ id }) => { flashId = id; });
    render();
  }

  KK.ledger = { mount, render, select, rows: () => rowOrder.slice() };
})();
