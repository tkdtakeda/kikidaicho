/* ── ラインの校正の窓：機器ごとの入力欄（描画だけ） ──
   1 行 1 項目。数値は回数ぶんの欄（＋−で増減）、〇×は使える印のボタン。判定はその場で出し、根拠を title に添える（1-6）。
   標準器は点ごとの札。押すと候補（期限内だけ選べる。選べない物は薄くして理由）を行の下に開く。
   状態は呼び出し側（calrun-window.js）が持つ。ここは HTML を返すだけ。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, norm } = KK.util;
  const S = () => KK.calSpec;
  const CR = () => KK.calRun;
  const R = KK.rules;

  const RES = {
    ok: { label: '〇', text: '合格', icon: 'fa-check', cls: 'ok' },
    ng: { label: '×', text: '不合格', icon: 'fa-xmark', cls: 'danger' },
    na: { label: '－', text: '該当なし', icon: 'fa-minus', cls: 'muted' }
  };

  /** 判定の札（印＋文字＋色。1-3） */
  function judgeHtml(j) {
    if (!j || !j.result) return `<span class="cr-judge cr-judge--none" title="${esc(j?.reason || '未入力')}">—<small>${esc(j?.reason === '未入力' ? '' : (j?.reason || ''))}</small></span>`;
    const r = RES[j.result];
    return `<span class="cr-judge cr-judge--${r.cls}" title="${esc(j.reason || '')}"><i class="fa-solid ${r.icon}"></i>${esc(r.label)}</span>`;
  }

  /**
   * 前回との比較。値を入れた後にだけ出す（測る前に前回値を見せると、読み取りが引っ張られるため）。
   * 押すと推移の窓が開く。
   */
  function prevHtml(it, cmp) {
    if (!cmp) return '';
    const X = KK.calTrend;
    return `<button type="button" class="tree-link cr-prev" data-trend="${it.id}" title="前回 ${esc(cmp.prev.date)} の記録。押すと推移を見ます">前回 ${esc(X.show(it, cmp.prev.value))}（差 ${esc(X.signed(cmp.delta))}）</button>${cmp.jump
      ? '<span class="cr-jump" title="前回との差が、合格基準の幅の半分を超えています。打ち間違いでなければ、機器の状態を確かめてください（判定は変わりません）"><i class="fa-solid fa-triangle-exclamation"></i>大きく変化・要確認</span>' : ''}`;
  }

  /** 平均・器差と、前回との比較 */
  function statsHtml(it, j, cmp) {
    if (it.kind === 'judge' || !j?.stats) return '';
    const parts = [];
    // 平均は入力より 1 桁多く出す（calSpec の計算どおり）
    if (it.by === 'mean' || j.stats.max !== j.stats.min) parts.push(`平均 ${j.stats.mean}`);
    if (it.target === 'error' && j.errors?.length) parts.push(`器差 ${j.errors.map((x) => (x.startsWith('-') ? x : `+${x}`)).join(' / ')}`);
    const prev = prevHtml(it, cmp);
    return parts.length || prev ? `<div class="cr-stats sub">${esc(parts.join('　'))}${parts.length && prev ? '　' : ''}${prev}</div>` : '';
  }

  function valuesHtml(it, v, digits) {
    if (it.kind === 'judge') {
      return `<div class="seg seg--small cr-marks" role="radiogroup" aria-label="${esc(it.name)}の判定">${(it.marks || []).map((k) => {
        const m = S().MARKS[k];
        return `<button type="button" class="seg__btn cr-mark cr-mark--${m.cls}" data-mark="${k}" aria-pressed="${v.mark === k}" aria-checked="${v.mark === k}" title="${esc(m.text)}（${k === 'ok' ? '1' : k === 'ng' ? '2' : '3'} キー）">${esc(m.label)}<small>${esc(m.text)}</small></button>`;
      }).join('')}</div>`;
    }
    const n = v.values.length;
    return `<div class="cr-vals">${v.values.map((x, k) => `<input class="input num cr-val" data-val="${k}" inputmode="decimal" value="${esc(x)}" placeholder="${k + 1} 回目" aria-label="${esc(it.name)} ${k + 1} 回目"${digits != null ? ` title="小数 ${digits} 桁"` : ''}>`).join('')}
      <span class="cr-reps"><button type="button" class="btn btn--ghost btn--icon" data-reps="-1" ${n > 1 ? '' : 'disabled'} title="回数を減らす（最後の欄を外す）"><i class="fa-solid fa-minus"></i></button><button type="button" class="btn btn--ghost btn--icon" data-reps="1" ${n < S().MAX_REPS ? '' : 'disabled'} title="回数を増やす"><i class="fa-solid fa-plus"></i></button></span></div>`;
  }

  function stdChips(v, date) {
    return (v.stds || []).map((id) => {
      const s = KK.repo.assets.get(id);
      const why = s ? KK.trace.unusableReason(s, date) : '削除された標準器';
      const isM = s && R.category(s).kind === 'measure';
      return `<span class="std-chip ${why ? 'std-chip--danger' : 'std-chip--ok'}${isM ? ' std-chip--measure' : ''}" title="${esc(why || (isM ? '測定機器を標準器として使用' : '校正日の時点で有効'))}"><i class="fa-solid ${why ? 'fa-circle-exclamation' : isM ? 'fa-ruler-combined' : 'fa-scale-balanced'}"></i>${esc(s ? KK.trace.label(s) : '（削除済み）')}
        <button type="button" class="btn btn--ghost btn--icon" data-std-rm="${id}" title="外す"><i class="fa-solid fa-xmark"></i></button></span>`;
    }).join('');
  }

  /** 標準器の候補（行の下に開く） */
  function popHtml(it, pop, date, selfId, chosen) {
    const source = pop.source || it.std?.source || 'standard';
    const q = norm(pop.q || '');
    const list = CR().stdCandidates(it, date, selfId, source).filter((c) => !q || norm(`${c.label} ${R.category(c.asset).name} ${KK.inherit.modelText(c.asset)} ${c.asset.serial}`).includes(q));
    const nOk = list.filter((c) => !c.reason).length;
    return `<div class="cr-pop" data-pop>
      <div class="cr-pop__head"><div class="seg seg--small" role="radiogroup" aria-label="標準器の種類">${Object.entries(S().SOURCES).map(([k, t]) =>
        `<button type="button" class="seg__btn" data-pop-src="${k}" aria-pressed="${source === k}"><i class="fa-solid ${t.icon}"></i>${esc(t.label)}</button>`).join('')}</div>
        <label class="search"><i class="fa-solid fa-magnifying-glass"></i><input class="input" data-pop-q value="${esc(pop.q || '')}" placeholder="番号・名前で探す"></label>
        <span class="sub">${source === 'measure' ? '「標準器として使う」印のある、ラインの測定機器。記録には「ライン名－管理番号」で残します。' : '大分類「標準器」の物。'}選べるのは ${esc(date)} の時点で有効な物 ${nOk} 件</span>
        <button type="button" class="btn btn--ghost btn--icon" data-pop-close title="閉じる（Esc）"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="cr-pop__list">${list.length ? list.map((c) => {
        const on = chosen.includes(c.asset.id);
        return `<label class="std-row${c.reason ? ' is-disabled' : ''}${c.hit ? ' is-hit' : ''}" style="--depth:${c.asset.parentId ? 1 : 0}" title="${esc(c.reason)}">
          <input type="checkbox" data-pick="${c.asset.id}" ${on ? 'checked' : ''} ${c.reason && !on ? 'disabled' : ''}>
          <span class="std-row__name"><b>${esc(c.label)}</b>${c.near ? ' <span class="tag" title="校正する機器と同じラインにある">同じライン</span>' : ''} <span class="sub">${esc(R.category(c.asset).name)} ${esc(KK.inherit.modelText(c.asset))}</span></span>
          ${c.reason ? `<span class="std-row__why"><i class="fa-solid fa-ban"></i>${esc(c.reason)}</span>` : KK.badge(KK.trace.statusAsOf(c.asset, date))}</label>`;
      }).join('') : `<div class="sub std-empty">${source === 'measure' ? '標準器として使う測定機器がありません。使う機器の詳細の ⋮ ›「標準器として使う」で印を付けると、ここに出ます' : '標準器が登録されていません'}${q ? '（探す文字に一致しません）' : ''}</div>`}</div>
    </div>`;
  }

  /** 1 項目の行 */
  function rowHtml(c, it, idx) {
    const v = c.entry.values[it.id]; const a = c.asset; const date = CR().dateOf(c.run, c.entry);
    const digits = S().digitsFor(it, a); const unit = S().unitFor(it, a);
    const j = S().judgeItem(it, v, a);
    const stdErr = c.errors['std:' + it.id];
    const nomText = it.kind === 'judge' ? '' : (it.nominal ? `${KK.num.format(it.nominal, digits).text}${unit ? ` ${unit}` : ''}` : '');
    const range = it.kind === 'judge' ? null : S().parse(it.spec, it.nominal, it.target);
    const specCell = it.kind === 'judge' ? (it.criteria ? `<div class="cr-crit">${esc(it.criteria)}</div>` : '<span class="sub">作業者が判定</span>')
      : `${esc(it.spec || '—')}${it.own ? '<span class="tag" title="この機器だけの合格基準">例外</span>' : ''}${it.target === 'error' ? '<span class="tag">器差</span>' : ''}${it.by === 'mean' ? '<span class="tag">平均</span>' : ''}${range && !range.error && !range.none ? `<div class="sub">${esc(S().rangeText(range, unit))}</div>` : ''}${it.criteria ? `<div class="cr-crit sub">${esc(it.criteria)}</div>` : ''}`;
    return `<tr data-item="${it.id}" class="cr-row${j.result === 'ng' ? ' is-ng' : ''}${c.tried && !j.result ? ' is-missing' : ''}">
      <td class="cr-no">${idx + 1}</td>
      <td class="cr-name">${esc(it.name)}${it.note ? `<div class="sub">${esc(it.note)}</div>` : ''}</td>
      <td class="num">${esc(nomText)}</td>
      <td class="cr-spec">${specCell}</td>
      <td class="cr-in">${valuesHtml(it, v, digits)}${statsHtml(it, j, KK.calTrend.compare(a, it, v, { before: date, except: c.entry.eventId || '' }))}</td>
      <td class="cr-res" data-res>${judgeHtml(j)}</td>
      <td class="cr-std">${it.std?.source || (v.stds || []).length ? `<div class="std-picked">${stdChips(v, date)}<button type="button" class="btn btn--small${(v.stds || []).length ? ' btn--ghost' : ''}" data-std-open title="この点で使った標準器を選ぶ"><i class="fa-solid ${(v.stds || []).length ? 'fa-plus' : 'fa-scale-balanced'}"></i>${(v.stds || []).length ? '' : '選ぶ'}</button></div>` : '<span class="sub cr-std__none" title="校正内容で「使わない」にした項目">－</span><button type="button" class="btn btn--ghost btn--small cr-std__opt" data-std-open title="使ったときだけ結び付ける"><i class="fa-solid fa-plus"></i></button>'}
        ${stdErr ? `<div class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(stdErr)}</div>` : ''}</td></tr>
      ${c.pop && c.pop.itemId === it.id ? `<tr class="cr-poprow"><td colspan="7">${popHtml(it, c.pop, date, a.id, v.stds || [])}</td></tr>` : ''}`;
  }

  /** 機器の入力欄（右側） */
  function deviceHtml(c) {
    const a = c.asset; const spec = S().of(a);
    const date = CR().dateOf(c.run, c.entry);
    const differs = !!c.entry.date && c.entry.date !== c.run.date;
    const state = CR().stateOf(c.run, a);
    const head = `<div class="cr-dev__head">
        <div class="cr-dev__title">${KK.kindTag(a)} ${esc(R.category(a).name)} <b>${esc(R.identity(a))}</b> <span class="sub">${esc(KK.inherit.modelText(a))}・${esc(R.resolutionText(a))}</span>
          ${state === 'done' ? `<span class="badge badge--ok"><i class="fa-solid fa-circle-check"></i>完了（${esc(c.entry.date)}）</span>` : ''}</div>
        <div class="cr-dev__date"><label>この機器の校正日</label>${KK.dateInputHtml('entryDate', date)}
          ${differs ? `<span class="tag tag--warn" title="校正完了日と違う日は、帳票の備考に出ます"><i class="fa-solid fa-note-sticky"></i>既定（${esc(c.run.date)}）と違う：帳票の備考に出ます</span>` : '<span class="sub">既定の校正日のまま</span>'}
          ${CR().needsTemp() ? `<label for="crEntryTemp">温度</label><input id="crEntryTemp" class="input num cr-temp" data-entry-temp inputmode="decimal" value="${esc(c.entry.temp || '')}" placeholder="${esc(c.run.header?.temp || '')}" title="この機器を測ったときの温度。空なら上の温度を使います"><span class="sub">℃</span>` : ''}
          ${c.errors.date ? `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(c.errors.date)}</span>` : ''}</div>
      </div>`;
    if (!spec.items.length && spec.base.length) {
      return `${head}<div class="notice notice--warn cr-nospec"><i class="fa-solid fa-triangle-exclamation"></i><div><b>この機器では、すべての項目を外しています。</b>
        <div><button type="button" class="btn btn--primary" data-open-own><i class="fa-solid fa-user-gear"></i>この機器だけの例外を直す</button></div></div></div>`;
    }
    if (!spec.items.length) {
      return `${head}<div class="notice notice--warn cr-nospec"><i class="fa-solid fa-triangle-exclamation"></i><div><b>校正内容がまだありません。</b>測る項目と合格基準は ${esc(S().ownerFor(a).label)} で決めます（同じ型式の機器で使い回します）。
        <div><button type="button" class="btn btn--primary" data-open-spec><i class="fa-solid fa-list-check"></i>${esc(S().ownerFor(a).label)} の校正内容を決める</button></div></div></div>`;
    }
    return `${head}
      <div class="cr-table-wrap"><table class="cr-table">
        <thead><tr><th>#</th><th>項目</th><th>基準値</th><th>合格基準</th><th>測定値・判定の入力</th><th>判定</th><th>標準器</th></tr></thead>
        <tbody>${spec.items.map((it, i) => rowHtml(c, it, i)).join('')}</tbody></table></div>
      <div class="cr-note"><label>所見</label><textarea class="input input--area" data-entry-note rows="1" placeholder="調整した・部品を替えたなど（帳票に {所見} で出せます）">${esc(c.entry.note || '')}</textarea></div>
      <div class="cr-src sub"><i class="fa-solid fa-list-check"></i>校正内容：${esc(spec.label)} <button type="button" class="tree-link" data-open-spec>直す</button>　この機器だけの例外：${spec.own ? `<b>${spec.own} 項目</b>` : 'なし'} <button type="button" class="tree-link" data-open-own>${spec.own ? '見る・直す' : '決める'}</button></div>`;
  }

  KK.calRunEntry = { deviceHtml, rowHtml, judgeHtml, RES };
})();
