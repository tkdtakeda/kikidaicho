/* ── 詳細（表に重ねて開く） ──
   表の幅を奪わないよう、右から重ねて出す。期限・項目・構成・記録・添付をまとめて見せる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;

  let root = null;
  let shownId = null;
  let showAll = false; // 中身で隠したものも一時的に出す
  let certList = []; // 「最新の証明書」で開く校正証明書（新しい順。中身はセットのもの）

  const propRow = (k, v) => `<dt>${esc(k)}</dt><dd>${v === '' || v == null ? '<span class="sub">—</span>' : v}</dd>`;

  function treeHtml(top, currentId) {
    const node = (a) => {
      const kids = KK.repo.assets.children(a.id);
      return `<li><button class="tree-link${a.id === currentId ? ' is-current' : ''}" data-goto="${a.id}">${esc(R.category(a).name)} <b>${esc(R.identity(a))}</b></button>
        <span class="sub">${esc(KK.inherit.modelText(a))}</span> ${KK.badge(R.status(a))}${kids.length ? `<ul>${kids.map(node).join('')}</ul>` : ''}</li>`;
    };
    return `<ul class="mini-tree">${node(top)}</ul>`;
  }

  function historyHtml(a) {
    const ev = KK.repo.events.forAsset(a.id);
    if (!ev.length) return '<div class="sub">記録はまだありません</div>';
    return `<ul class="timeline">${ev.map((e) => {
      const t = KK.eventTypes.get(e.type) || { label: e.type, icon: 'fa-circle' };
      const stds = KK.trace.standardsOf(e);
      if (e.source === 'record' || e.source === 'run') return recordHtml(e, stds);
      const stdLine = stds.length ? `<br><span class="sub"><i class="fa-solid fa-scale-balanced"></i> 使用標準器：${stds.map((s) => s.asset ? `<button class="tree-link" data-goto="${s.id}">${esc(s.label)}</button>` : esc(s.label)).join('、')}</span>` : '';
      return `<li><span class="timeline__date">${esc(e.date)}</span><span><i class="fa-solid ${t.icon} timeline__icon"></i><b>${esc(t.label)}</b> ${esc(e.text || '')}${certSlot(e)}${e.by ? `<br><span class="sub">${esc(e.by)}</span>` : ''}${stdLine}</span></li>`;
    }).join('')}</ul>`;
  }

  /** 校正の行に、その回の証明書を開くボタンを置く場所（写真・書類を読んだあとで埋める） */
  const certSlot = (e) => (e.type === 'calibration' ? `<span class="ev-cert" data-ev-cert="${esc(e.id)}"></span>` : '');

  /** 記録の入力で作った校正の記録：目的・区分・会社・結果・成績書番号・期限の扱い・所見 */
  function recordHtml(e, stds) {
    const C = KK.calRecord;
    const res = C.RESULTS[e.result];
    const p = C.PURPOSES[e.purpose] || C.PURPOSES.periodic;
    const co = e.calibratorId && KK.repo.companies.get(e.calibratorId)
      ? `<button class="tree-link" data-open-company="${e.calibratorId}">${esc(KK.inherit.companyName(e.calibratorId))}</button>` : esc(e.calibratorLabel || '');
    const due = e.purpose === 'verify' ? `<span class="tag" title="次回期限の扱い">${e.updatesDue ? '期限を数え直した' : '期限は変えない'}</span>` : '';
    return `<li class="timeline__rec${e.result === 'fail' ? ' is-fail' : ''}"><span class="timeline__date">${esc(e.date)}</span><span>
      <i class="fa-solid ${p.icon} timeline__icon"></i><b>${esc(C.titleOf(e))}</b> ${co} ${res ? KK.badge(res) : ''} ${e.temp ? `<span class="sub">${esc(e.temp)} ℃</span>` : ''} ${e.certNo ? `<span class="sub">成績書 ${esc(e.certNo)}</span>` : ''} ${due}${certSlot(e)}
      ${e.source === 'run' ? `<button class="btn btn--ghost btn--small" data-open-run="${e.runId}" title="ラインの校正の窓で、測定値を見る・直す"><i class="fa-solid fa-clipboard-check"></i>ラインの校正</button>${(e.measurements || []).some((m) => m.kind !== 'judge') ? '<button class="btn btn--ghost btn--small" data-open-trend title="測定点ごとの値の移り変わりを見る"><i class="fa-solid fa-chart-line"></i>推移</button>' : ''}`
        : `<button class="btn btn--ghost btn--icon timeline__del" data-del-ev="${e.id}" title="この記録を消す（入力の誤りを直すとき）"><i class="fa-solid fa-trash-can"></i></button>`}
      ${measHtml(e)}
      ${e.result === 'fail' ? `<br><span class="sub"><i class="fa-solid fa-hand"></i> ${esc(KK.nonconform.text(e) || '処置は未記録')}</span> <button class="btn btn--ghost btn--small" data-nc-open="${e.id}">処置を${e.action ? '見る・直す' : '記録'}</button>` : ''}
      ${e.note ? `<br><span class="timeline__note">${esc(e.note).replace(/\n/g, '<br>')}</span>` : ''}
      ${stds.length ? `<br><span class="sub"><i class="fa-solid fa-scale-balanced"></i> 使用標準器：${stds.map((s) => s.asset ? `<button class="tree-link" data-goto="${s.id}">${esc(s.label)}</button>` : esc(s.label)).join('、')}</span>` : ''}</span></li>`;
  }

  /** 測定値のある記録：測った項目（畳んでおく。× があれば開く） */
  function measHtml(e) {
    const ms = e.measurements || []; if (!ms.length) return '';
    const ng = ms.filter((m) => m.result === 'ng').length;
    const mark = (r) => ({ ok: '〇', ng: '×', na: '－' }[r] || '—');
    return `<details class="meas"${ng ? ' open' : ''}><summary>測定 ${ms.length} 項目${ng ? `（× ${ng} 件）` : ''}${e.by ? `・${esc(e.by)}` : ''}</summary>
      <table class="meas__t">${ms.map((m) => `<tr class="${m.result === 'ng' ? 'is-ng' : ''}"><td>${esc(m.name)}</td><td class="num">${esc(m.kind === 'judge' ? (KK.calSpec.MARKS[m.mark]?.text || '') : (m.values || []).filter(Boolean).join(' / '))}</td>
        <td class="sub">${esc(m.kind === 'judge' ? (m.criteria || '') : KK.calSpec.criteriaText(m)).replace(/\n/g, '<br>')}</td><td><b>${mark(m.result)}</b></td></tr>`).join('')}</table></details>`;
  }
  /** このラインの校正が進行中で、この機器が対象なら「ラインの校正で入力」を先に出す（回の外で記録してしまわないように） */
  function runBtn(a) {
    const r = !a.parentId && KK.calRun.current(a.locationId);
    if (!r || !KK.calRun.targets(a.locationId).list.some((x) => x.id === a.id)) return '';
    const done = r.entries?.[a.id]?.status === 'done';
    return `<button class="btn btn--primary" data-cal-inrun title="進行中のラインの校正（${KK.calRun.progressWith(r).done} / ${KK.calRun.progressWith(r).total} 台）でこの機器を${done ? '見る' : '入力する'}"><i class="fa-solid fa-clipboard-check"></i>ラインの校正で${done ? '見る' : '入力'}</button>`;
  }
  /** 外部に出している：行き先・出した日・戻る予定（過ぎていれば注意） */
  function outHtml(a) {
    const pend = KK.outside.resultPending(a);
    if (pend) {
      return `<section class="notice notice--warn out-card"><i class="fa-solid fa-file-circle-exclamation"></i><div>
        <b>外部校正から戻りました。結果がまだ記録されていません</b>：${esc(pend.dest || '')}・${esc(pend.date || '')} に出し ${esc(pend.backDate || '')} に戻る
        <div class="out-card__acts"><button class="btn btn--small btn--primary" data-out-result><i class="fa-solid fa-file-circle-check"></i>校正の結果を記録</button></div></div></section>`;
    }
    if (a.state !== 'out') return '';
    const o = a.out || {}; const late = KK.outside.late(a);
    return `<section class="notice ${late ? 'notice--warn' : 'notice--info'} out-card"><i class="fa-solid fa-truck-fast"></i><div>
      <b>外部に出しています</b>：${esc(o.dest || '')}（${esc(KK.outside.PURPOSES[o.purpose]?.label || '')}）・${esc(o.date || '')} に出した${o.returnDue ? `・<b>${esc(o.returnDue)} 戻り予定</b>${late ? '（過ぎています）' : ''}` : ''}
      ${o.note ? `<div>${esc(o.note)}</div>` : ''}
      <div class="out-card__acts"><button class="btn btn--small" data-out-back><i class="fa-solid fa-truck-ramp-box"></i>戻ってきた</button><button class="btn btn--small btn--ghost" data-out-due><i class="fa-solid fa-calendar-day"></i>戻り予定を変える</button></div></div></section>`;
  }

  /** 不合格の処置：決めたことと、次にすること */
  function actionHtml(e) {
    const N = KK.nonconform; const x = e.action || {}; const passed = KK.calRecord.failOf(KK.repo.assets.get(e.assetId))?.id !== e.id;
    return `<dl class="props props--compact nc-props">
        ${propRow('処置', x.kind ? `${esc(N.KINDS[x.kind].label)}${x.note ? `：${esc(x.note)}` : ''}<span class="sub">（${esc([x.by, x.date].filter(Boolean).join('・'))}）</span>` : passed ? '<span class="sub">再校正で合格</span>' : '<b>まだ決めていません</b>')}
        ${propRow('製品への影響', x.impact ? `${esc(N.IMPACTS[x.impact].label)}${x.impactNote ? `：${esc(x.impactNote)}` : ''}` : '<b>まだ確かめていません</b>')}</dl>
      <div class="out-card__acts"><button class="btn btn--small${!x.impact || (!x.kind && !passed) ? ' btn--primary' : ''}" data-nc-open="${e.id}"><i class="fa-solid fa-hand"></i>${e.action ? '処置の続き・直す' : '処置を記録'}</button></div>`;
  }
  /** 最新の校正が不合格：使用停止と処置。調べる起点として、直前の社内校正とその標準器を出す */
  function failHtml(a) {
    const f = KK.calRecord.failOf(a);
    if (!f) {
      const up = KK.nonconform.failFor(a);
      if (up) return `<section class="notice notice--danger fail-card"><i class="fa-solid fa-hand"></i><div><b>${KK.nonconform.stopped(a) ? '使用停止' : '条件つき使用'}</b>：校正をまとめて行う<button class="tree-link" data-goto="${up.assetId}">親の機器</button>が不合格です。</div></section>`;
      return KK.nonconform.unchecked(a).map((e) => `<section class="notice notice--warn fail-card"><i class="fa-solid fa-magnifying-glass"></i><div><b>${esc(e.date)} の不合格について、製品への影響の確認が残っています</b>${actionHtml(e)}</div></section>`).join('');
    }
    const lim = KK.nonconform.limited(a);
    const T = KK.trace;
    const b = KK.calRecord.failBadge(f);
    const prev = KK.calRecord.lastInternalBefore(a, f);
    const stds = T.standardsOf(prev);
    return `<section class="notice notice--${lim ? 'warn' : 'danger'} fail-card"><i class="fa-solid ${lim ? 'fa-ruler-horizontal' : 'fa-hand'}"></i><div>
      <b>${lim ? '条件つきで使用中' : '使用停止'}</b>　<b>${esc(b.label)}</b>（${esc(f.date)}${f.calibratorLabel ? `・${esc(f.calibratorLabel)}` : ''}${f.certNo ? `・成績書 ${esc(f.certNo)}` : ''}）
      ${f.note ? `<div>${esc(f.note)}</div>` : ''}
      ${prev ? `<div class="fail-card__prev">直前の社内校正：${esc(prev.date)}${stds.length ? ` ／ 使用標準器：${stds.map((s) => s.asset
        ? `<button class="tree-link" data-goto="${s.id}">${esc(s.label)}</button> ${KK.badge(T.statusAsOf(s.asset, prev.date))}` : esc(s.label)).join('、')}` : ' ／ 使用標準器の記録なし'}</div>`
        : '<div class="fail-card__prev sub">この前の社内校正の記録はありません</div>'}
      ${actionHtml(f)}
      <div class="sub">新しい校正で合格を記録すると、${lim ? '条件が外れます' : '使用停止が解けます'}。</div></div></section>`;
  }

  /** 型式・メーカー・測定範囲・最小表示量・校正区分・校正会社（引き継いだ値には出どころの札） */
  function specRows(a, show) {
    const I = KK.inherit;
    const m = I.model(a);
    const link = (attr, id, text) => `<button class="tree-link" ${attr}="${id}">${esc(text)}</button>`;
    const mk = I.maker(a); const cal = I.calibrator(a); const ct = I.calType(a); const rg = I.range(a);
    const res = R.resolution(a);
    const tag = oddTagger(a);
    const resTag = tag('resolution', res.resSource);
    const cat = R.category(a);
    const use = (id) => KK.useField(cat, id) && show(`f:${id}`);
    const L = (id) => KK.fieldLabel(cat, id);
    return [
      !use('model') ? '' : propRow(L('model'), m ? link('data-open-model', m.id, I.modelLabel(m)) : `${a.model ? `${esc(a.model)} ` : ''}<span class="tag tag--warn" title="型式を選ぶと、型式で決まる値を引き継ぎます">型式なし</span>`),
      !use('maker') ? '' : propRow(L('maker'), mk.value ? link('data-open-company', mk.value, I.companyName(mk.value)) + tag('maker', mk.source) : ''),
      !use('range') ? '' : propRow(L('range'), rg.value ? esc(I.rangeText(a)) + tag('range', rg.source) : ''),
      !use('resolution') ? '' : propRow(L('resolution'), R.resolutionText(a) ? `${esc(R.resolutionText(a))} ${resTag}` : ''),
      !use('calType') ? '' : propRow(L('calType'), `<i class="fa-solid ${KK.calTypes[ct.value].icon}"></i> ${KK.calTypes[ct.value].label}${I.tag(ct.source)}`),
      ct.value === 'external' && use('calibrator') ? propRow(L('calibrator'), cal.value ? link('data-open-company', cal.value, I.companyName(cal.value)) + I.tag(cal.source) : '<span class="sub">未設定</span>') : ''
    ].join('');
  }

  /**
   * 値の出どころの札。型式（型式を使わない分類では分類の基本）と違う値を機器が持っていれば、警告の札にする
   * （古いデータ。分類と型式の「直してほしい機器」で直す）
   */
  function oddTagger(a) {
    const x = KK.conform.check(a);
    const odd = new Set((x?.diffs || []).map((d) => d.key));
    const text = x?.toCategory ? '分類と違う値' : '型式と違う値';
    return (key, source) => (odd.has(key) ? `<span class="tag tag--warn" title="「分類と型式」の「直してほしい機器」で直せます">${text}</span>` : KK.inherit.tag(source));
  }
  /** 項目（props）1 行：型式から引き継いだ値には札を付ける */
  function propFieldRow(a, f) {
    const r = KK.inherit.prop(a, f.key);
    const html = KK.fieldTypes.get(f.type)?.format(r.value ?? '', f, a) ?? esc(r.value);
    return propRow(f.label, html ? html + oddTagger(a)(f.key, r.source) : '');
  }
  /** 大分類の共通項目のうち、番号・名称と追加した項目（型式などは specRows）。見分ける項目には札を付ける */
  function commonRows(a, cat, show) {
    const sp = R.idSpec(a);
    const idn = KK.kindFields.identity(cat.kind).id;
    return KK.kindFields.list(cat.kind).filter((f) => (f.textual || !f.builtin) && KK.useField(cat, f.id) && !KK.calAlias.redundant(a, f) && (f.id === idn || f.id === sp.fid || show(`f:${f.id}`))).map((f) => {
      const mark = f.id === sp.fid ? ' <span class="tag" title="この項目で見分けます">見分ける</span>' : '';
      if (f.builtin) return propRow(KK.fieldLabel(cat, f.id), esc(KK.fieldValue(a, f.id)) + (KK.fieldValue(a, f.id) ? mark : ''));
      const row = propFieldRow(a, { ...KK.catFields(cat).find((x) => x.key === f.key) });
      return mark && KK.fieldValue(a, f.id) ? row.replace(/<\/dd>$/, `${mark}</dd>`) : row;
    }).join('');
  }
  /** 校正内容（社内校正の機器）：項目の数と、この機器だけの例外 */
  function specRow(a) {
    if (KK.inherit.calType(a).value !== 'internal' || R.category(a).kind !== 'measure' || a.parentId) return '';
    const s = KK.calSpec.of(a);
    if (!s.base.length) return propRow('校正内容', '<button class="btn btn--ghost btn--small" data-spec-owner><i class="fa-solid fa-list-check"></i>測る項目を決める</button>');
    return propRow('校正内容', `${esc(KK.calSpec.summary(s.items) || 'すべて外しています')}${s.own ? ` <span class="tag">例外 ${s.own}</span>` : ''} <button class="btn btn--ghost btn--small" data-spec-own title="この機器だけ違う合格基準・測らない項目"><i class="fa-solid fa-user-gear"></i>この機器だけの例外</button>`);
  }
  /** 「管理番号（設置先ごとに重複不可）」のような見分け方の説明 */
  function idText(a) {
    const sp = R.idSpec(a);
    if (sp.none) return '保管庫では番号なし（台数で数え、ラインに割り当てるときに番号を付ける）';
    const scope = sp.scope === 'location' ? '設置先ごとに重複不可' : sp.scope === 'category' ? '保管庫では分類の中で重複不可' : '全社で重複不可';
    return `${sp.label}（${scope}）`;
  }

  /** トレーサビリティ：前回校正に使った標準器と、この標準器で校正した機器 */
  function traceHtml(a) {
    const T = KK.trace;
    const cur = T.currentCalEvent(a);
    const used = T.standardsOf(cur);
    const usedHtml = used.length ? `<div class="trace__label">前回校正（${esc(cur.date)}）に使った標準器</div><ul class="trace-list">${used.map((s) => {
      if (!s.asset) return `<li><span>${esc(s.label)}</span><span class="badge badge--muted"><i class="fa-solid fa-ban"></i>台帳から削除済み</span></li>`;
      return `<li><button class="tree-link" data-goto="${s.id}">${esc(s.label)}</button>${KK.badge(T.statusAsOf(s.asset, cur.date))}<span class="sub">現在：</span>${KK.badge(R.status(s.asset))}</li>`;
    }).join('')}</ul>` : '';
    const usages = T.isStandard(a) || KK.repo.assets.descendants(a.id).some(T.isStandard) ? T.usages(a.id) : [];
    const bad = usages.filter((u) => u.status.some((s) => s.key === 'overdue'));
    const LIMIT = 30;
    // 一覧は長くなるので、5 件を超えたら閉じて件数だけ出す（警告はいつも出す）
    const fold = usages.length > 5;
    const usageHtml = T.isStandard(a) ? `${fold ? '<details class="trace__fold"><summary class="trace__label">' : '<div class="trace__label">'}この標準器で校正した機器（${usages.length} 件）${fold ? '<span class="sub">　押すと一覧を開きます</span></summary>' : '</div>'}
      ${bad.length ? `<div class="notice notice--warn"><i class="fa-solid fa-triangle-exclamation"></i><span>期限切れの期間に校正した記録が ${bad.length} 件あります（${bad.filter((u) => u.latest).length} 件は現在の校正）。再校正を検討してください。</span></div>` : ''}
      ${usages.length ? `<ul class="trace-list">${usages.slice(0, LIMIT).map((u) => `<li><span class="timeline__date">${esc(u.event.date)}</span>
          <button class="tree-link" data-goto="${u.asset.id}">${esc(T.label(u.asset))}</button><span class="sub">${esc(KK.repo.locations.get(u.asset.locationId)?.name || '')}</span>
          ${u.status.some((s) => s.key === 'overdue') ? KK.badge(u.status.find((s) => s.key === 'overdue')) : ''}${u.latest ? '<span class="tag">現在の校正</span>' : ''}</li>`).join('')}</ul>
        ${usages.length > LIMIT ? `<div class="sub">ほか ${usages.length - LIMIT} 件</div>` : ''}` : '<div class="sub">まだありません</div>'}${fold ? '</details>' : ''}` : '';
    if (!usedHtml && !usageHtml) return '';
    return `<section class="detail__section"><h4><i class="fa-solid fa-link"></i>トレーサビリティ</h4>${usedHtml}${usageHtml}</section>`;
  }

  function render() {
    const id = KK.state.get().selectedId;
    const a = id && KK.repo.assets.get(id);
    root.classList.toggle('is-open', !!a);
    document.body.classList.toggle('has-detail', !!a);
    if (!a) { root.innerHTML = ''; shownId = null; return; }
    const cat = R.category(a); const st = R.status(a); const roll = R.rollup(a);
    const top = KK.repo.assets.topOf(a.id);
    const hasTree = top.id !== a.id || KK.repo.assets.children(a.id).length;
    const parent = a.parentId && KK.repo.assets.get(a.parentId);
    const calInfo = R.calDate(a)
      ? `${esc(R.calDate(a))}${R.isCalInherited(a) ? ` <span class="tag">親（${esc(R.identity(parent))}）と同じ</span>` : ''}`
      : '<span class="sub">未入力</span>';
    // 中身（セットの中の物）は、分類で選んだものだけを出す（セットと同じものを隠す）。「すべて見る」で一時的に全部出す
    const CV = KK.childView;
    const show = (key) => showAll || CV.shows(a, key);
    const hiddenN = CV.applies(a) ? CV.items(cat).filter((x) => !CV.shows(a, x.key)).length : 0;
    const certBtn = (label) => `<button class="btn" data-latest-cert hidden title="校正日がいちばん新しい校正証明書を開く（← → で過去の分）"><i class="fa-solid fa-file-pdf"></i><span>${label}</span></button>`;
    const dueCard = `<div class="detail__hero"><div class="hero-photo" data-hero aria-label="代表の外観写真"></div>
          <section class="due-card due-card--${st.cls}">
            <div><div class="due-card__label">次回期限</div><div class="due-card__date">${esc(R.dueDate(a) || '—')}</div></div>
            <div>${KK.badge(st)}${roll.viaChild ? `<div class="sub" style="margin-top:4px">構成の中に ${KK.badge(roll)} があります</div>` : ''}</div>
            <dl class="props props--compact">${propRow('前回校正', calInfo)}${propRow('校正周期', `${R.interval(a)} か月${a.intervalMonths ? '' : KK.inherit.tag('category')}`)}</dl>
            <div class="due-card__actions">${runBtn(a)}<button class="btn${runBtn(a) ? ' btn--ghost' : ''}" data-cal-record title="定期校正・精度確認（突発の外部校正など）の結果を記録"><i class="fa-solid fa-file-circle-check"></i>校正を記録</button>${certBtn('最新の証明書')}</div>
          </section></div>`;
    // 期限の札を隠した中身：セットと同じであることと、次回期限・状態だけを 1 行で出す
    const inheritCard = parent ? `<section class="notice notice--info inherit-card"><i class="fa-solid fa-box-open"></i>
          <span>校正は<button class="tree-link" data-goto="${parent.id}">${esc(R.category(parent).name)} ${esc(R.identity(parent))}</button>と同じです。次回期限 <b>${esc(R.dueDate(a) || '—')}</b> ${KK.badge(st)}</span>
          <span class="inherit-card__acts">${certBtn('セットの校正証明書')}</span></section>` : '';
    const cvBar = hiddenN || showAll && CV.applies(a) ? `<div class="cv-bar"><i class="fa-solid ${showAll ? 'fa-eye' : 'fa-eye-slash'}"></i>
          <span>${showAll ? 'すべての項目を出しています' : `セットと同じ ${hiddenN} 項目を隠しています`}</span>
          <button class="btn btn--ghost btn--small" data-cv-all>${showAll ? '隠す' : 'すべて見る'}</button>
          <button class="btn btn--ghost btn--small" data-cv-setup title="「分類と型式」で、${esc(cat.name)}の詳細に出すものを選びます"><i class="fa-solid fa-sliders"></i>出すものを選ぶ</button></div>` : '';
    const attShown = show('att');
    root.innerHTML = `
      <div class="detail">
        <header class="detail__head">
          <div class="detail__title">${KK.kindTag(a)}<span class="detail__name">${esc(cat.name)} ${esc(R.identity(a))}</span><span class="spacer"></span>
            <button class="btn" data-edit title="編集（E）"><i class="fa-solid fa-pen"></i>編集</button>
            <button class="btn btn--ghost btn--icon" data-more title="その他の操作"><i class="fa-solid fa-ellipsis-vertical"></i></button>
            <button class="btn btn--ghost btn--icon" data-close title="閉じる (Esc)"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="detail__meta">${esc(KK.inherit.modelText(a))}　<i class="fa-solid fa-location-dot"></i> ${esc(KK.repo.locations.path(a.locationId))}</div>
        </header>
        <div class="detail__body">
          ${show('due') ? dueCard : inheritCard}
          ${cvBar}
          ${outHtml(a)}
          ${failHtml(a)}
          ${R.missingIdentity(a) ? `<section class="notice notice--warn ident-card"><i class="fa-solid fa-circle-exclamation"></i><span><b>${esc(R.idSpec(a).label)}が未入力です。</b>表では代わりに${a.serial ? '製造番号' : a.mgmtNo ? '管理番号' : '「番号なし」'}を出しています。次に編集するときは必須です。</span>
            <button class="btn btn--small" data-edit><i class="fa-solid fa-pen"></i>入れる</button></section>` : ''}
          ${KK.storage.isIn(a) ? `<section class="notice notice--info store-card"><i class="fa-solid fa-box-archive"></i><span>保管庫にあります（ラインに割り当てる前）。${R.idSpec(a).none ? `番号なしで置き、ラインに割り当てるときに${esc(KK.storage.lineField(a)?.label || '番号')}を付けます。` : ''}${a.parentId ? '構成の親と一緒に割り当てます。' : ''}</span>
            ${!KK.storage.movable(a) ? '<button class="btn btn--primary btn--small" data-assign-one><i class="fa-solid fa-truck-arrow-right"></i>ラインに割り当てる</button>' : ''}</section>` : ''}
          <section class="detail__section" data-att-sec><h4><i class="fa-solid fa-camera"></i>写真・書類 <span class="sub">${attShown ? '外観写真・校正証明書など。Ctrl+V で貼り付け／ドロップ／選ぶ' : 'セットのものを使います'}</span>
              ${attShown ? '' : '<button class="btn btn--ghost btn--small" data-att-own title="この中身だけの写真・書類を付ける"><i class="fa-solid fa-plus"></i>この中身に付ける</button>'}</h4>
            <div data-att-host${attShown ? '' : ' hidden'}><span class="sub">読み込み中…</span></div></section>
          <section class="detail__section"><h4><i class="fa-solid fa-list"></i>項目</h4>
            <dl class="props">
              ${show('f:category') ? propRow('分類', `${esc(cat.name)}（${esc(R.kind(a).label)}）`) : ''}
              ${commonRows(a, cat, show)}
              ${specRows(a, show)}
              ${(cat.fields || []).filter((f) => show(`f:p:${f.key}`) && !KK.calAlias.redundant(a, f)).map((f) => propFieldRow(a, f)).join('')}
              ${show('f:state') ? propRow('状態', `${esc(KK.assetStates[a.state]?.label)}${st.key === 'stopped' && a.state !== 'stopped' ? '（使用停止）' : ''}`) : ''}
              ${specRow(a)}
              ${a.asStandard ? propRow('標準器として使う', `はい <span class="sub">（記録には「${esc(KK.trace.label(a))}」と残ります）</span>`) : ''}
              ${show('f:idText') ? propRow('見分け方', `<span class="sub">${esc(idText(a))}</span>`) : ''}
              ${a.note && show('f:note') ? propRow('備考', esc(a.note).replace(/\n/g, '<br>')) : ''}
            </dl></section>
          ${show('trace') ? traceHtml(a) : ''}
          ${hasTree ? `<section class="detail__section"><h4><i class="fa-solid fa-sitemap"></i>構成（一緒に持ち運ぶ単位）
              <button class="btn btn--ghost btn--small" data-add-child><i class="fa-solid fa-plus"></i>${KK.contentsTable.has(R.category(top)) ? '中身を入れる' : '子を追加'}</button></h4>${treeHtml(top, a.id)}</section>` : ''}
          ${show('history') ? `<section class="detail__section"><h4><i class="fa-solid fa-clock-rotate-left"></i>記録</h4>${historyHtml(a)}</section>` : ''}
        </div>
      </div>`;
    if (shownId !== a.id) root.querySelector('.detail__body').scrollTop = 0;
    shownId = a.id;
    mountAttachments(a.id);
  }

  // ── 写真・書類（すぐ保存する） ──
  let strip = null;
  function detailSource(assetId) {
    return {
      asset: () => KK.repo.assets.get(assetId),
      list: () => KK.repo.attachments.forAsset(assetId),
      async add(files) {
        const a = KK.repo.assets.get(assetId);
        const before = await KK.repo.attachments.forAsset(assetId);
        const recs = files.map((f) => KK.attach.make(a, f));
        for (const r of recs) await KK.repo.attachments.add(r);
        const by = new Map(); recs.forEach((r) => by.set(r.kind, (by.get(r.kind) || 0) + 1));
        const text = `${[...by].map(([k, n]) => `${k} ${n} 件`).join('・')}を追加しました`;
        // 校正証明書の校正日は、ひとまず前回校正日にする。同じ校正日の証明書が既にあれば、新しい回の証明書かもしれないと案内する
        const cert = recs.find((r) => r.kind === KK.attach.CERT);
        const dup = cert?.date && KK.attach.certs(before).some((x) => KK.attach.dateOf(x) === cert.date);
        if (dup) {
          KK.toast(`${text}。校正日 ${cert.date} の証明書は既にあります。新しい回の証明書なら札の校正日を直し、次回期限も進めるなら「校正を記録」で記録してください`,
            { kind: 'warn', action: { label: '校正を記録', icon: 'fa-file-circle-check', run: () => KK.calForm.open(assetId) } });
        } else KK.toast(cert ? `${text}。校正日は前回校正日（${cert.date || '未入力'}）にしました。違えば札で直してください` : `${text}（種類は札で直せます）`);
        return recs.map((r) => r.id);
      },
      async remove(id) {
        const snap = await KK.repo.attachments.get(id);
        await KK.repo.attachments.remove(id);
        KK.toast(`「${snap?.name}」を削除しました`, { kind: 'warn', undo: async () => { await KK.repo.attachments.add(snap); strip?.refresh(snap.id); } });
      },
      update: (id, patch) => KK.repo.attachments.update(id, patch),
      setMain: (id) => KK.repo.attachments.setMain(assetId, id)
    };
  }
  /** 代表の外観写真（なければ「外観写真を追加」の枠） */
  function renderHero(items) {
    const host = root.querySelector('[data-hero]'); if (!host) return;
    const main = KK.attach.mainPhoto(items);
    if (heroUrl) { URL.revokeObjectURL(heroUrl); heroUrl = ''; }
    if (main) {
      heroUrl = URL.createObjectURL(main.blob);
      host.innerHTML = `<button type="button" class="hero-photo__img" data-hero-view title="外観写真を大きく見る"><img src="${heroUrl}" alt="外観写真：${esc(main.name)}"></button>`;
    } else {
      host.innerHTML = `<label class="hero-photo__empty" title="外観写真を追加（Ctrl+V で貼り付け／ドラッグ＆ドロップ／ファイルを選ぶ）"><i class="fa-solid fa-camera"></i><span>外観写真<br>を追加</span>
        <input type="file" hidden accept="image/*" data-hero-file></label>`;
    }
  }
  let heroUrl = '';
  /**
   * 校正証明書の入口：「最新の証明書」ボタンと、記録の校正の行のボタン。
   * 自分の証明書が無く、校正日をセット（親）から引き継いでいる中身は、セットの証明書を開く
   */
  async function renderCerts(assetId, items) {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    const own = KK.attach.certs(items);
    root.querySelector('[data-att-host]')?.toggleAttribute('hidden', !(KK.childView.shows(a, 'att') || showAll || items.length || attOwnOpen));
    root.querySelectorAll('[data-ev-cert]').forEach((slot) => {
      const e = KK.repo.events.get(slot.dataset.evCert);
      const hit = e && KK.attach.forEvent(items, e)[0];
      slot.innerHTML = hit ? ` <button class="btn btn--ghost btn--small" data-ev-cert-open="${esc(hit.id)}" title="この回の校正証明書を開く：${esc(hit.name)}"><i class="fa-solid fa-file-pdf"></i>証明書</button>` : '';
    });
    let list = own; let from = null;
    if (!own.length && !a.lastCalDate) {
      for (let p = KK.repo.assets.get(a.parentId), g = 0; p && g < 20; p = KK.repo.assets.get(p.parentId), g++) {
        const l = KK.attach.certs(await KK.repo.attachments.forAsset(p.id));
        if (l.length) { list = l; from = p; break; }
      }
      if (shownId !== assetId) return;
    }
    certList = list;
    const top = list[0];
    root.querySelectorAll('[data-latest-cert]').forEach((b) => {
      b.hidden = !top;
      const lbl = b.querySelector('span'); if (lbl) lbl.textContent = from ? 'セットの校正証明書' : '最新の証明書';
      if (top) b.title = `${from ? `${R.identity(from)} の` : ''}校正証明書（校正日 ${KK.attach.dateOf(top) || '未入力'}）を開く${list.length > 1 ? `。← → で過去の ${list.length - 1} 件` : ''}`;
    });
  }
  let attOwnOpen = false;
  function mountAttachments(assetId) {
    const host = root.querySelector('[data-att-host]'); if (!host) return;
    strip = KK.attachStrip.mount(host, detailSource(assetId), { onRender: (items) => { renderHero(items); renderCerts(assetId, items); } });
  }

  function moreMenu(anchor) {
    const a = KK.repo.assets.get(KK.state.get().selectedId); if (!a) return;
    const svc = KK.assetService;
    const kids = KK.repo.assets.descendants(a.id);
    const setState = (state, label) => async () => {
      const ids = [a.id, ...kids.map((k) => k.id)];
      const before = ids.map((id) => KK.repo.assets.get(id));
      await svc.setState(ids, state);
      KK.toast(`${R.identity(a)}${kids.length ? ` と構成 ${kids.length} 個` : ''}を${label}にしました`, { undo: () => KK.repo.restore({ assets: before }) });
    };
    /** 手で止める（故障など）。止めるのはその機器だけ（セットを止めれば、中身も標準器に選べない） */
    const setStopped = (stop) => async () => {
      const state = stop ? 'stopped' : KK.storage.isIn(a) ? 'stored' : 'active';
      await svc.setState([a.id], state);
      KK.toast(`${R.identity(a)} を${KK.assetStates[state].label}にしました`, { undo: () => KK.repo.restore({ assets: [a] }) });
    };
    const setAsStandard = (on) => async () => {
      const put = (v) => KK.repo.commit([KK.repo.put('assets', { ...KK.repo.assets.get(a.id), asStandard: v, updatedAt: KK.util.nowIso() })], 'assets');
      await put(on);
      KK.toast(on ? `${KK.trace.label(a)} を、校正の標準器として選べるようにしました` : `${R.identity(a)} を標準器の候補から外しました（過去の記録は残ります）`, { undo: () => put(!on) });
    };
    KK.menu(anchor, [
      { icon: 'fa-plus', label: KK.contentsTable.has(R.category(a)) ? '中身を入れる（セットの窓）' : '構成に子を追加', run: () => KK.assetForm.openNew({ parentId: a.id }) },
      { icon: 'fa-copy', label: '複製して登録', run: () => KK.assetForm.openCopy(a.id) },
      { sep: true },
      { icon: 'fa-file-circle-check', label: '校正を記録', run: () => KK.calForm.open(a.id) },
      { icon: 'fa-tag', label: '校正ラベルを印刷', disabled: !!KK.calLabel.blocked(a), reason: KK.calLabel.blocked(a), run: () => KK.calLabelUi.open([a], `${R.category(a).name} ${R.identity(a)}`) },
      R.category(a).kind !== 'measure' ? null : a.asStandard ? { icon: 'fa-scale-unbalanced', label: '標準器として使うのをやめる', run: setAsStandard(false) } : { icon: 'fa-scale-balanced', label: '標準器として使う', run: setAsStandard(true) },
      a.state === 'out' ? { icon: 'fa-truck-ramp-box', label: '戻ってきた（外部から）', run: () => KK.outForm.back(a.id) }
        : { icon: 'fa-truck-fast', label: '外部へ出す（校正・修理など）', disabled: !!KK.outside.blocked(a), reason: KK.outside.blocked(a), run: () => KK.outForm.open(a.id) },
      { sep: true },
      KK.storage.isIn(a)
        ? { icon: 'fa-truck-arrow-right', label: 'ラインに割り当てる', disabled: !!KK.storage.movable(a), reason: KK.storage.movable(a), run: () => KK.assignUi.open([a.id]) }
        : { icon: 'fa-box-archive', label: '保管庫へ戻す', disabled: !!KK.storage.movable(a), reason: KK.storage.movable(a), run: async () => {
          const r = await KK.storage.returnTo(a.id);
          if (!r.ok) { KK.toast(r.msg, { kind: 'warn' }); return; }
          KK.toast(`${R.category(a).name} ${R.identity(KK.repo.assets.get(a.id) || a)} を保管庫へ戻しました${r.dropped ? `（${r.dropped.label} ${r.dropped.value} を外しました）` : ''}`, { undo: r.undo });
        } },
      a.state === 'stored' && !KK.storage.isIn(a) ? { icon: 'fa-box-open', label: '使用中に戻す', run: setState('active', '使用中') } : null,
      a.state === 'stopped' ? { icon: 'fa-circle-play', label: '使用停止を解く', run: setStopped(false) } : ['retired', 'out'].includes(a.state) ? null : { icon: 'fa-hand', label: '使用停止にする（故障など）', run: setStopped(true) },
      a.state === 'retired' ? { icon: 'fa-rotate-left', label: '廃棄を取り消す', run: setState('active', '使用中') } : { icon: 'fa-ban', label: '廃棄にする', danger: true, run: setState('retired', '廃棄') },
      { sep: true },
      { icon: 'fa-trash-can', label: kids.length ? `削除（構成 ${kids.length} 個も）` : '削除', danger: true, run: async () => {
        const snap = await svc.remove(a.id);
        KK.state.set({ selectedId: null });
        KK.toast(`${R.identity(a)} を削除しました`, { kind: 'warn', undo: () => KK.repo.restore(snap) });
      } }
    ].filter(Boolean));
  }

  function mount(node) {
    root = node;
    root.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.closest('[data-close]')) KK.state.set({ selectedId: null });
      else if (t.closest('[data-edit]')) KK.assetForm.openEdit(KK.state.get().selectedId);
      else if (t.closest('[data-more]')) moreMenu(t.closest('[data-more]'));
      else if (t.closest('[data-cal-inrun]')) { const a = KK.repo.assets.get(KK.state.get().selectedId); if (a) KK.calRunUi.open(a.locationId, { assetId: a.id }); }
      else if (t.closest('[data-cal-record]')) KK.calForm.open(KK.state.get().selectedId);
      else if (t.closest('[data-assign-one]')) KK.assignUi.open([KK.state.get().selectedId]);
      else if (t.closest('[data-out-back]')) KK.outForm.back(KK.state.get().selectedId);
      else if (t.closest('[data-out-result]')) KK.outForm.recordResult(KK.state.get().selectedId);
      else if (t.closest('[data-out-due]')) KK.outForm.reschedule(KK.state.get().selectedId);
      else if (t.closest('[data-nc-open]')) KK.nonconformUi.open(t.closest('[data-nc-open]').dataset.ncOpen);
      else if (t.closest('[data-open-trend]')) KK.calTrendUi.open(KK.state.get().selectedId);
      else if (t.closest('[data-open-run]')) { const r = KK.repo.calruns.get(t.closest('[data-open-run]').dataset.openRun); if (r) KK.calRunUi.open(r.locationId, { runId: r.id, assetId: KK.state.get().selectedId }); else KK.toast('ラインの校正の回が見つかりません（消されています）', { kind: 'warn' }); }
      else if (t.closest('[data-del-ev]')) {
        try {
          const snap = await KK.calRecord.remove(t.closest('[data-del-ev]').dataset.delEv);
          KK.toast('校正の記録を消しました', { kind: 'warn', undo: () => KK.repo.restore(snap) });
        } catch (err) { KK.toast(err.message, { kind: 'warn' }); }
      }
      else if (t.closest('[data-add-child]')) KK.assetForm.openNew({ parentId: KK.repo.assets.topOf(KK.state.get().selectedId).id });
      else if (t.closest('[data-open-company]')) KK.directoryUi.openCard(t.closest('[data-open-company]').dataset.openCompany);
      else if (t.closest('[data-open-model]')) KK.setupUi.open({ modelId: t.closest('[data-open-model]').dataset.openModel });
      else if (t.closest('[data-spec-own]')) KK.calSpecDevice.open(KK.state.get().selectedId);
      else if (t.closest('[data-spec-owner]')) { const x = KK.repo.assets.get(KK.state.get().selectedId); KK.calSpecUi.open(KK.calSpec.ownerFor(x), { asset: x }); }
      else if (t.closest('[data-goto]')) KK.ledger.select(t.closest('[data-goto]').dataset.goto, { scroll: true });
      else if (t.closest('[data-latest-cert]')) { if (certList.length) KK.viewer.open(certList, 0); }
      else if (t.closest('[data-ev-cert-open]')) { const items = strip?.items() || []; const certs = KK.attach.certs(items); KK.viewer.open(certs, certs.findIndex((x) => x.id === t.closest('[data-ev-cert-open]').dataset.evCertOpen)); }
      else if (t.closest('[data-cv-all]')) { showAll = !showAll; render(); }
      else if (t.closest('[data-cv-setup]')) { const a = KK.repo.assets.get(KK.state.get().selectedId); if (a) KK.setupUi.open({ categoryId: a.categoryId, focus: 'childview' }); }
      else if (t.closest('[data-att-own]')) { attOwnOpen = true; const h = root.querySelector('[data-att-host]'); h.hidden = false; h.querySelector('input[type=file]')?.click(); }
      else if (t.closest('[data-hero-view]')) { const items = strip?.items() || []; const main = KK.attach.mainPhoto(items); KK.viewer.open(items, items.indexOf(main)); }
    });
    // 外観写真の枠：選ぶ・落とすと外観写真として付ける
    root.addEventListener('change', (e) => { if (e.target.matches('[data-hero-file]')) { strip?.add(e.target.files); e.target.value = ''; } });
    root.addEventListener('dragover', (e) => { const h = e.target.closest('[data-hero]'); if (h) { e.preventDefault(); h.classList.add('is-over'); } });
    root.addEventListener('dragleave', (e) => { e.target.closest('[data-hero]')?.classList.remove('is-over'); });
    root.addEventListener('drop', (e) => { const h = e.target.closest('[data-hero]'); if (!h) return; e.preventDefault(); h.classList.remove('is-over'); strip?.add(e.dataTransfer.files); });
    // Ctrl+V：詳細を開いていて、入力欄や登録の窓にいないときは添付として受け取る
    document.addEventListener('paste', (e) => {
      if (!KK.state.get().selectedId || e.target.closest('input, textarea, .floating')) return;
      const files = [...(e.clipboardData?.files || [])];
      if (files.length && !KK.viewer.isOpen()) { e.preventDefault(); strip?.add(files); }
    });
    KK.bus.on('state:changed', ({ keys }) => { if (keys.includes('selectedId')) { attOwnOpen = false; render(); } });
    KK.bus.on('data:changed', ({ what }) => {
      // 写真・書類だけが変わったときは、その並びだけ描き直す（校正の記録で証明書を付けたときなど）
      if (what === 'attachments') { strip?.refresh(); return; }
      if (KK.state.get().selectedId && !KK.repo.assets.get(KK.state.get().selectedId)) KK.state.set({ selectedId: null }); else render();
    });
    render();
  }

  KK.detail = { mount, render, addFiles: (files) => strip?.add(files) };
})();
