/* ── 項目の小窓（分類と型式の窓の中で、チップ・列見出しの近くに開く） ──
   1 つの項目の定義を、その場で変える。変えるたびに自動で保存し、窓の上の帯で「元に戻す」を出す。
   新しく足すときだけ「追加する」で保存する（名前が決まるまで項目にならないため）。
   ctl：{ win(), view(), done(msg, undo), warn(msg), refresh() }（window.js から渡す） */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const S = () => KK.setup;
  const KF = () => KK.kindFields;

  let st = null; // { ctl, kind, catId, key|null, draft? , anchorSel }

  /** 定義を画面用にまとめる（その時点の保存済みの値から作る） */
  function info(kind, catId, key) {
    const cat = KK.repo.categories.get(catId);
    const kf = KF().get(kind, key);
    if (kf) {
      const n = KK.repo.categories.list().filter((c) => c.kind === kind).length;
      const b = cat ? KK.builtin(cat, key) : { use: true, locked: '' };
      return { key, home: 'kind', builtin: kf.builtin, label: kf.builtin ? (kf.label === kf.defaultLabel ? '' : kf.label) : kf.label,
        placeholder: kf.builtin ? kf.defaultLabel : '項目名', shown: kf.label, type: kf.type || 'text', unit: kf.unit || '', digits: kf.digits ?? '',
        options: kf.options || [], dateFmt: kf.dateFmt || '', fyStart: kf.fyStart ?? '', format: kf.format, textual: kf.textual, place: kf.place, typeLabel: kf.typeLabel, use: b.use, locked: b.locked, kindCount: n,
        usage: kf.off ? 'kind' : (b.use ? 'on' : 'cat') };
    }
    const f = (cat?.fields || []).find((x) => x.key === key);
    if (!f) return null;
    return { key, home: 'cat', builtin: false, label: f.label, placeholder: '項目名', shown: f.label, type: f.type || 'text', unit: f.unit || '', digits: f.digits ?? '',
      options: f.options || [], dateFmt: f.dateFmt || '', fyStart: f.fyStart ?? '', format: (f.type || 'text') === 'text' ? (f.format || 'free') : null, textual: (f.type || 'text') === 'text', place: f.place || 'asset', required: !!f.required, use: true, locked: '' };
  }

  const seg = (name, value, opts, disabledWhy = '') => `<div class="seg" role="group" data-p="${name}">${opts.map(([v, label, icon]) =>
    `<button type="button" class="seg__btn" data-v="${v}" aria-pressed="${v === value}" ${disabledWhy ? `disabled title="${esc(disabledWhy)}"` : ''}>${icon ? `<i class="fa-solid ${icon}"></i>` : ''}${esc(label)}</button>`).join('')}</div>`;

  /**
   * 使うか：「使う／{分類}で使わない／{大分類}すべてで使わない」の 1 列（言葉は「使わない」だけ、違いは範囲）。
   * 大分類の画面では分類の行を出さない。見分け方に使う項目は使わないにできない（理由を出す）
   */
  function usageHtml(f, cat, kindLabel, busy) {
    const opts = [['on', '使う', 'fa-eye', '']];
    if (cat) opts.push(['cat', `${cat.name}で使わない`, 'fa-eye-slash', f.locked]);
    opts.push(['kind', `${kindLabel}すべてで使わない`, 'fa-ban', busy ? `${busy}、使わないにはできません` : '']);
    const why = opts.map((o) => o[3]).find(Boolean);
    const hint = f.usage === 'kind' ? `${kindLabel}のどの分類にも出しません。入れた値は残ります`
      : f.usage === 'cat' ? `${cat?.name || ''}の登録・詳細に出しません。ほかの分類はそれぞれの設定のまま。入れた値は残ります`
        : '登録・詳細に出します';
    return `<div class="field"><label>使うか</label>
      <div class="seg seg--stack" role="group" data-p="usage">${opts.map(([v, label, icon, dis]) =>
        `<button type="button" class="seg__btn" data-v="${v}" aria-pressed="${v === f.usage}" ${dis && v !== f.usage ? `disabled title="${esc(dis)}"` : ''}><i class="fa-solid ${icon}"></i>${esc(label)}</button>`).join('')}</div>
      <span class="hint">${esc(hint)}</span>
      ${why ? `<div class="why"><i class="fa-solid fa-circle-info"></i>${esc(why)}</div>` : ''}</div>`;
  }

  // ── 日付の表示形式（日付の項目だけ）──
  /** 見本の文：今日の日付がどう見えるか、入力でどこまで必須か */
  function dateSampleHtml(f) {
    const D = KK.dateFmt; const bad = D.check(f);
    if (bad) return `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(bad)}</span>`;
    const today = KK.util.today(); const need = D.required(f);
    return `今日（${today}）は「<b>${esc(D.format(today, f))}</b>」と見えます。入力は${D.LABEL[need]}までが必須です${need === 'day' ? '' : '（細かい分は省略でき、入れれば残ります）'}`;
  }
  /** 形式の選び方：見本を並べて選ぶ（見たまま選べる）。決めたパターンは下の欄に出し、自分で直せる */
  function dateFmtHtml(f) {
    const D = KK.dateFmt; const today = KK.util.today();
    const cur = D.patternOf(f) || D.LEGACY;
    const preset = D.PRESETS.some((p) => p.pattern === cur);
    return `<div class="field dfmt"><label>表示のしかた <span class="sub">入れた日付は変わらず、見せ方だけが変わります</span></label>
      <div class="dfmt__grid" role="group" aria-label="表示のしかた">${D.PRESETS.map((p) => `<button type="button" class="dfmt__opt" data-dpreset="${esc(p.pattern)}" aria-pressed="${p.pattern === cur}" title="${esc(p.label)}（${esc(p.pattern)}）">${esc(D.format(today, { dateFmt: p.pattern, fyStart: f.fyStart }))}</button>`).join('')}</div>
      ${D.usesFiscal(cur) ? `<div class="dfmt__fy"><label for="fpop-fy">年度の始まり</label><select class="input" id="fpop-fy" data-p="fyStart">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${D.startOf(f) === i + 1 ? ' selected' : ''}>${i + 1} 月</option>`).join('')}</select>
        <span class="hint">${D.startOf(f)} 月〜${D.startOf(f) === 1 ? '12' : D.startOf(f) - 1} 月を 1 つの年度にします</span></div>` : ''}
      <details class="dfmt__adv"${preset ? '' : ' open'}><summary>書式を自分で決める</summary>
        <input class="input" data-p="dateFmt" value="${esc(cur)}" placeholder="例：YYYY年M月" autocomplete="off" aria-label="表示の書式">
        <span class="hint">YYYY＝西暦　M・MM＝月　D・DD＝日　G＝元号　E＝和暦の年　FYYYY＝年度　FG・FE＝年度の和暦　[ ]で囲むとそのまま表示</span></details>
      <div class="hint" data-dsample>${dateSampleHtml(f)}</div></div>`;
  }

  /** 型に応じた細かい設定（単位・桁／選択肢／書式） */
  function detailHtml(f, busyWhy) {
    const parts = [];
    if (!f.builtin) {
      parts.push(`<div class="field"><label>型</label><select class="input" data-p="type" ${busyWhy ? `disabled title="${esc(busyWhy)}"` : ''}>${KK.fieldTypes.list().map((t) => `<option value="${t.id}"${t.id === f.type ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>`);
      if (f.type === 'number') parts.push(`<div class="fpop__row"><div class="field"><label>単位</label><select class="input" data-p="unit">${KK.units.options(f.unit || '', { add: true })}</select></div>
        <div class="field"><label>表示の桁</label><select class="input" data-p="digits" title="入力どおり：打った桁で表示／機器の表示桁：機器の最小表示量にそろえる">${KK.num.fieldDigitOptions(f.digits)}</select></div></div>`);
      if (f.type === 'date') parts.push(dateFmtHtml(f));
      if (f.type === 'select') {
        parts.push(st.key ? KK.optionList.html(f.options || [], { useOf: (o) => S().optionUse(st.kind, st.catId, st.key, o).total, blockOf: (o) => S().optionRemoveBlock(st.kind, st.catId, st.key, o) })
          : KK.optionList.html(f.options || []));
      }
    }
    if (f.textual) parts.push(`<div class="field"><label>書式</label>${seg('format', f.format || 'free', Object.entries(KF().FORMATS).map(([k, x]) => [k, x.label]))}
      <span class="hint">${esc(KF().FORMATS[f.format || 'free'].hint)}</span></div>`);
    return parts.join('');
  }

  function html() {
    const { kind, catId, key } = st;
    const kindLabel = KK.kinds.get(kind).label;
    const cat = KK.repo.categories.get(catId);
    if (!key) return newHtml(kindLabel, cat);
    const f = info(kind, catId, key);
    if (!f) return '';
    const busy = S().identityUse(kind, key);
    const busyWhy = busy ? `${busy}、「文字」「機器ごと」のままにします` : '';
    const where = f.usage === 'kind' ? `${f.builtin ? `最初からある項目（${esc(f.typeLabel)}）・` : ''}${esc(kindLabel)}のすべての分類で使っていません`
      : f.builtin ? `最初からある項目（${esc(f.typeLabel)}）・${esc(kindLabel)}のすべての分類に出ます`
      : f.home === 'kind' ? `${esc(kindLabel)}のすべての分類（${f.kindCount} 分類）に共通の項目です` : `${esc(cat?.name || '')}だけの項目です`;
    const removeWhy = S().removeBlock(kind, catId, key);
    const placeOpts = [['asset', '機器ごと', 'fa-ruler-combined'], ['model', '型式で決める', 'fa-tag']];
    return `
      <div class="fpop__head"><i class="fa-solid fa-pen sub"></i><b>${esc(f.shown)}</b>
        <button type="button" class="btn btn--ghost btn--icon" data-pclose title="閉じる (Esc)"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="fpop__where">${where}</div>
      <div class="fpop__flow"><div class="fpop__flow-h"><i class="fa-solid fa-route"></i>値の出どころ・つながり</div>
        <div>${esc(KK.fieldGuide.flow(kind, catId, key))}</div>
        ${KK.setupCatView.linkHtml(KK.fieldGuide.link(kind, catId, key))}</div>
      <div class="field"><label>項目名</label><input class="input" data-p="label" value="${esc(f.label)}" placeholder="${esc(f.placeholder)}">
        ${f.home === 'kind' ? `<span class="hint">名前は${esc(kindLabel)}のすべての分類で変わります${f.builtin ? '（空欄なら「' + esc(f.placeholder) + '」）' : ''}</span>` : ''}</div>
      ${detailHtml(f, busyWhy)}
      ${f.builtin ? `<div class="field"><label>値を入れる場所</label><div class="why"><i class="fa-solid fa-${f.place === 'model' ? 'tag' : 'ruler-combined'}"></i>${f.place === 'model' ? '型式で決める（型式の表の列）' : '機器ごと（機器の登録で入れる）'}</div></div>`
        : `<div class="field"><label>値を入れる場所</label>${seg('place', f.place, placeOpts, busyWhy)}
          <span class="hint">${f.place === 'model' ? '下の型式の表の列になり、型式を選んだ機器に引き継ぎます' : '機器の登録・編集で 1 台ずつ入れます'}</span></div>`}
      ${!f.builtin && catId ? `<div class="field"><label>どの分類に出すか</label>${seg('scope', f.home === 'kind' ? 'kind' : 'cat', [['cat', `${cat.name}だけ`], ['kind', `${kindLabel}すべて`]], f.home === 'kind' && busy ? `${busy}、${kindLabel}すべてのままにします` : '')}</div>` : ''}
      ${f.home === 'cat' ? `<label class="fpop__check"><input type="checkbox" data-p="required" ${f.required ? 'checked' : ''}><span>登録で必須にする</span></label>` : ''}
      ${f.home === 'kind' ? usageHtml(f, cat, kindLabel, busy) : ''}
      <div class="fpop__foot">
        <span class="hint">並べ替えは、チップ・列見出しをつかんで動かします</span>
        <span class="spacer"></span>
        ${f.builtin ? '' : `<button type="button" class="btn btn--ghost btn--danger" data-pdelete ${removeWhy ? `disabled title="${esc(removeWhy)}"` : `title="${f.home === 'kind' ? `${esc(kindLabel)}のすべての分類から` : 'この分類から'}削除します（入れた値は機器に残り、元に戻せます）"`}>
          <i class="fa-solid fa-trash-can"></i>項目を削除</button>`}
      </div>
      ${removeWhy && !f.builtin ? `<div class="why"><i class="fa-solid fa-circle-info"></i>${esc(removeWhy)}</div>` : ''}`;
  }

  /**
   * 新しい項目：まず名前で「すでにある項目」を探して見せる（この分類・大分類・ほかの分類・使っていない項目）。
   * なければ型・置き場所を決めて「新しく作る」。すでにあるのに作り直す迷いをなくす
   */
  function newHtml(kindLabel, cat) {
    const d = st.draft;
    return `
      <div class="fpop__head"><i class="fa-solid fa-plus sub"></i><b>${d.place === 'model' ? '型式で決める項目を追加' : '項目を追加'}</b>
        <button type="button" class="btn btn--ghost btn--icon" data-pclose title="閉じる (Esc)"><i class="fa-solid fa-xmark"></i></button></div>
      <div class="field"><label>項目名<span class="req">*</span> <span class="sub">まず、すでにある項目から探します</span></label><input class="input" data-d="label" value="${esc(d.label)}" placeholder="${d.place === 'model' ? '例：器差許容値' : '例：購入日'}" autocomplete="off">
        <span class="field-error" data-derr ${d.err ? '' : 'hidden'}><i class="fa-solid fa-circle-exclamation"></i>${esc(d.err || '')}</span></div>
      <div class="ffind" data-ffind>${findHtml(kindLabel)}</div>
      <div data-newpart ${newPartShown() ? '' : 'hidden'}>
        <div class="fpop__flow-h"><i class="fa-solid fa-plus"></i>新しく作るときの設定</div>
        ${detailHtml({ ...d, builtin: false, textual: d.type === 'text', format: d.format || 'free' }, '')}
        <div class="field"><label>値を入れる場所</label>${seg('place', d.place, [['asset', '機器ごと', 'fa-ruler-combined'], ['model', '型式で決める', 'fa-tag']])}</div>
        ${cat ? `<div class="field"><label>どの分類に出すか</label>${seg('scope', d.scope, [['cat', `${cat.name}だけ`], ['kind', `${kindLabel}すべて`]])}</div>` : ''}
      </div>
      <div class="fpop__foot"><span class="spacer"></span>${addBtnHtml()}</div>`;
  }
  const ACT = { open: '開く', use: 'この分類で使う', restore: '使う' };
  /** すでにある項目の一覧（名前を打つたびに描き直す） */
  function findHtml(kindLabel) {
    const q = st.draft.label.trim();
    const list = st.found = KK.fieldGuide.find(st.kind, st.catId, q);
    const exact = KK.fieldGuide.exact(list, q);
    const head = q ? (list.length ? 'すでにある項目' : '') : (list.length ? 'まだ使っていない項目（選ぶとすぐ使えます）' : '');
    const place = (p) => (p === 'model' ? '型式で決める' : '機器ごと');
    return `${head ? `<div class="ffind__h">${head}</div>` : ''}
      ${list.map((c, i) => `<button type="button" class="ffind__item" data-fact="${i}"><span class="ffind__name">${esc(c.label)}</span>
        <span class="sub">${esc(c.where)}・${place(c.place)}</span><span class="ffind__act">${esc(c.act === 'widen' ? `${kindLabel}すべての項目にして使う` : ACT[c.act])}<i class="fa-solid fa-arrow-right"></i></span></button>`).join('')}
      ${q && exact ? '<div class="why"><i class="fa-solid fa-circle-info"></i>同じ名前の項目がすでにあります。上から選んでください</div>'
        : q && !list.length ? '<div class="why"><i class="fa-solid fa-circle-check"></i>同じ名前の項目はありません。下の設定で新しく作れます</div>' : ''}`;
  }
  /** 新しく作る設定は、名前を打ち、同じ名前の項目がないときだけ出す（迷う選択肢を先に見せない） */
  function newPartShown() { const q = st.draft.label.trim(); return !!q && !KK.fieldGuide.exact(st.found || KK.fieldGuide.find(st.kind, st.catId, q), q); }
  function addBtnHtml() {
    const q = st.draft.label.trim(); const ok = newPartShown();
    return `<button type="button" class="btn btn--primary" data-padd ${ok ? '' : `disabled title="${q ? '同じ名前の項目があります' : '項目名を入れてください'}"`}><i class="fa-solid fa-plus"></i>${q ? `「${esc(q)}」を新しく作る` : '新しく作る'}</button>`;
  }
  /** 名前を打ったとき：一覧・新しく作る設定・ボタンだけを描き直す（打っている欄はそのまま） */
  function refreshFind(box) {
    st.draft.label = box.querySelector('[data-d="label"]').value;
    box.querySelector('[data-ffind]').innerHTML = findHtml(KK.kinds.get(st.kind).label);
    box.querySelector('[data-newpart]').hidden = !newPartShown();
    box.querySelector('.fpop__foot').innerHTML = `<span class="spacer"></span>${addBtnHtml()}`;
    position();
  }
  /** すでにある項目を選んだとき */
  function pickFound(c) {
    const { ctl, kind, catId } = st;
    const kindLabel = KK.kinds.get(kind).label;
    const flash = `[data-fkey="${CSS.escape(c.key)}"]`;
    if (c.act === 'open') {
      const anchorSel = catId ? `.${c.place === 'model' ? 'colhead' : 'fchip'}${flash}` : `[data-kfield="${CSS.escape(c.key)}"]`;
      KK.fieldPop.open({ ctl, kind, catId, key: c.key, anchorSel });
      return;
    }
    const job = c.act === 'use' ? () => S().setUse(catId, c.key, true)
      : c.act === 'restore' ? () => S().setUsage(kind, catId, c.key, 'on')
        : () => S().setFieldScope(kind, c.catId, c.key, 'kind');
    const msg = c.act === 'use' ? `「${c.label}」をこの分類で使うようにしました`
      : c.act === 'restore' ? `「${c.label}」を使うようにしました`
        : `「${c.label}」を${kindLabel}すべての項目にしました（${KK.repo.categories.get(c.catId)?.name || ''}で入れた値はそのまま）`;
    close();
    job().then((undo) => { ctl.done(msg, undo); ctl.refresh({ flash }); }).catch((e) => ctl.warn(e.message));
  }

  function host() { return st?.ctl.win()?.querySelector('.setup__view'); }
  function el() { return host()?.querySelector('.fpop'); }

  /** 開いている小窓を、目印の近くに置き直す */
  function position() {
    const box = el(); const h = host(); if (!box || !h) return;
    const a = h.querySelector(st.anchorSel);
    h.querySelectorAll('[aria-expanded="true"]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    if (!a) return;
    a.setAttribute('aria-expanded', 'true');
    const hr = h.getBoundingClientRect(); const ar = a.getBoundingClientRect();
    const left = Math.max(8, Math.min(ar.left - hr.left + h.scrollLeft, h.clientWidth - box.offsetWidth - 8));
    // 目印の下に置く。下に収まらなければ上、どちらにも収まらなければ見える範囲の下端にそろえる
    const below = ar.bottom - hr.top + h.scrollTop + 4;
    const above = ar.top - hr.top + h.scrollTop - box.offsetHeight - 4;
    const bottom = h.scrollTop + h.clientHeight - box.offsetHeight - 4;
    const top = below <= bottom ? below : above >= h.scrollTop ? above : bottom;
    box.style.left = `${left}px`; box.style.top = `${Math.max(h.scrollTop + 4, top)}px`;
  }

  /** 描き直す。入力中の欄（data-p / data-d）にはフォーカスを戻す */
  function draw() {
    const h = host(); if (!h || !st) return;
    const active = document.activeElement;
    const focusSel = st.focus || (active && el()?.contains(active) ? (active.dataset.p ? `[data-p="${active.dataset.p}"]` : active.dataset.d ? `[data-d="${active.dataset.d}"]` : null) : null);
    st.focus = null;
    const body = html();
    if (!body) { close(); return; }
    let box = el();
    if (!box) { box = document.createElement('div'); box.className = 'fpop'; box.setAttribute('role', 'dialog'); h.appendChild(box); wire(box); }
    box.innerHTML = body;
    box.setAttribute('aria-label', st.key ? '項目の設定' : '項目を追加');
    position();
    if (focusSel) box.querySelector(focusSel)?.focus();
  }

  async function run(fn, msg) {
    const ctl = st.ctl;
    try {
      const undo = await fn();
      ctl.done(msg, undo);
      ctl.refresh();
    } catch (e) { ctl.warn(e.message); draw(); }
  }

  function readDraft(box) {
    const d = st.draft;
    box.querySelectorAll('[data-d], select[data-p], input[data-p="dateFmt"]').forEach((x) => { d[x.dataset.d || x.dataset.p] = x.value; });
  }

  async function add(box) {
    readDraft(box);
    const d = st.draft;
    try {
      const { key, undo } = await S().addField(st.kind, st.catId, d);
      st.ctl.done(`項目「${d.label.trim()}」を追加しました`, undo);
      close();
      st0.ctl.refresh({ flash: `[data-fkey="${key}"]` });
    } catch (e) { d.err = e.message; draw(); box.querySelector('[data-d="label"]')?.focus(); }
  }
  let st0 = null; // 閉じたあとも refresh に使う

  /**
   * 選択肢の操作。保存済みの項目は手続きで保存し（元に戻せる）、新しい項目の下書きでは手元の並びを変える
   */
  function optAct(op, args, focusSel) {
    const box = el();
    if (!st.key) {
      readDraft(box);
      const o = st.draft.options; const [a, b] = args; const n = KK.util.norm;
      const v = String(op === 'rename' ? b : a).trim();
      if ((op === 'add' || op === 'rename') && (!v || o.some((x) => x !== a && n(x) === n(v)))) { st.ctl.warn(v ? `「${v}」は既にあります` : '選択肢を入れてください'); return; }
      if (op === 'add') o.push(v);
      else if (op === 'rename') o[o.indexOf(a)] = v;
      else if (op === 'remove') o.splice(o.indexOf(a), 1);
      else if (op === 'move') { o.splice(o.indexOf(a), 1); o.splice(b, 0, a); }
      st.focus = focusSel; draw();
      return;
    }
    const { kind, catId, key } = st;
    const name = info(kind, catId, key).shown;
    const [a, b] = args;
    st.focus = focusSel;
    if (op === 'add') run(() => S().addOption(kind, catId, key, a), `「${name}」に選択肢「${String(a).trim()}」を足しました`);
    else if (op === 'rename') {
      const n = S().optionUse(kind, catId, key, a).total;
      run(() => S().renameOption(kind, catId, key, a, b), `選択肢「${a}」を「${String(b).trim()}」にしました${n ? `（使っている ${n} 件の値も変えました）` : ''}`);
    }
    else if (op === 'move') run(() => S().moveOption(kind, catId, key, a, b), `選択肢「${a}」を ${b + 1} 番目にしました`);
    else if (op === 'remove') run(() => S().removeOption(kind, catId, key, a), `選択肢「${a}」を削除しました`);
  }

  function wire(box) {
    KK.optionList.wire(box, optAct);
    box.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-pclose]')) { close(); return; }
      if (t.closest('[data-padd]')) { add(box); return; }
      const fa = t.closest('[data-fact]'); if (fa) { pickFound(st.found[Number(fa.dataset.fact)]); return; }
      const dp = t.closest('[data-dpreset]');
      if (dp) {
        if (!st.key) { readDraft(box); st.draft.dateFmt = dp.dataset.dpreset; draw(); return; }
        run(() => S().updateField(st.kind, st.catId, st.key, { dateFmt: dp.dataset.dpreset }), `「${info(st.kind, st.catId, st.key).shown}」の表示を「${dp.textContent}」の形にしました`);
        return;
      }
      const sb = t.closest('.seg[data-p] .seg__btn');
      if (sb && !sb.disabled) {
        const k = sb.closest('.seg').dataset.p; const v = sb.dataset.v;
        if (!st.key) { readDraft(box); st.draft[k] = v; draw(); return; }
        if (k === 'usage') { setUsage(v); return; }
        if (k === 'scope') run(() => S().setFieldScope(st.kind, st.catId, st.key, v), v === 'kind' ? `「${info(st.kind, st.catId, st.key).shown}」を${KK.kinds.get(st.kind).label}すべてに出すようにしました` : `「${info(st.kind, st.catId, st.key).shown}」をこの分類だけにしました`);
        else run(() => S().updateField(st.kind, st.catId, st.key, { [k]: v }), `「${info(st.kind, st.catId, st.key).shown}」を変えました`);
        return;
      }
      if (t.closest('[data-pdelete]')) {
        const name = info(st.kind, st.catId, st.key).shown; const ctl = st.ctl;
        S().removeField(st.kind, st.catId, st.key).then((undo) => {
          close();
          KK.toast(`項目「${name}」を削除しました（入れた値は機器に残っています）`, { kind: 'warn', undo: async () => { await undo(); ctl.refresh(); } });
          ctl.done(`項目「${name}」を削除しました`, undo);
          ctl.refresh();
        }).catch((err) => ctl.warn(err.message));
      }
    });
    box.addEventListener('change', (e) => {
      const p = e.target.dataset.p;
      if (!st.key) { readDraft(box); if (e.target.matches('select') || p === 'dateFmt') draw(); return; }
      const name = info(st.kind, st.catId, st.key)?.shown || '';
      if (p === 'required') run(() => S().updateField(st.kind, st.catId, st.key, { required: e.target.checked }), `「${name}」を${e.target.checked ? '必須に' : '必須でなく'}しました`);
      else if (p === 'label') saveLabel(e.target);
      else if (p === 'dateFmt') run(() => S().updateField(st.kind, st.catId, st.key, { dateFmt: e.target.value }), `「${name}」の表示の書式を変えました`);
      else if (p === 'fyStart') run(() => S().updateField(st.kind, st.catId, st.key, { fyStart: e.target.value }), `「${name}」の年度の始まりを ${e.target.value} 月にしました`);
      else if (p) run(() => S().updateField(st.kind, st.catId, st.key, { [p]: e.target.value }), `「${name}」を変えました`);
    });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      if (!st.key && e.target.dataset.d === 'label') {
        e.preventDefault(); e.stopPropagation();
        // 同じ名前の項目があればそれを選ぶ。なければ新しく作る
        const ex = KK.fieldGuide.exact(st.found || [], e.target.value);
        if (ex) pickFound(ex); else if (newPartShown()) add(box);
      }
      else if (e.target.dataset.p === 'label') { e.preventDefault(); e.stopPropagation(); saveLabel(e.target); }
      else if (e.target.dataset.p === 'dateFmt') { e.preventDefault(); e.stopPropagation(); e.target.blur(); }
    });
    box.addEventListener('input', (e) => {
      // 書式を打っている間は、見本だけを描き直す（保存は欄を出たとき・Enter）
      if (e.target.dataset.p === 'dateFmt') {
        const fy = box.querySelector('[data-p="fyStart"]')?.value ?? (st.key ? info(st.kind, st.catId, st.key)?.fyStart : st.draft.fyStart);
        box.querySelector('[data-dsample]').innerHTML = dateSampleHtml({ dateFmt: e.target.value, fyStart: fy });
        return;
      }
      if (e.target.dataset.d !== 'label') return;
      if (st.draft.err) { st.draft.err = ''; box.querySelector('[data-derr]').hidden = true; }
      refreshFind(box);
    });
  }
  /** 使うかを変える（結果の文は範囲を言う） */
  function setUsage(v) {
    const { kind, catId, key } = st;
    const name = info(kind, catId, key).shown;
    const kindLabel = KK.kinds.get(kind).label;
    // 大分類すべてで使わない項目を戻すときは、ほかの分類にも出ることを文で言う
    const wasOff = !!KF().get(kind, key)?.off;
    const catName = catId ? KK.repo.categories.get(catId).name : '';
    const msg = v === 'kind' ? `「${name}」を${kindLabel}すべてで使わないようにしました（入れた値は残っています）`
      : v === 'cat' ? (wasOff ? `「${name}」を${kindLabel}すべてで使うようにし、${catName}だけ使わないようにしました` : `${catName}で「${name}」を使わないようにしました`)
        : (wasOff ? `「${name}」を${kindLabel}すべてで使うようにしました` : `「${name}」を使うようにしました`);
    run(() => S().setUsage(kind, catId, key, v), msg);
  }
  function saveLabel(input) {
    const f = info(st.kind, st.catId, st.key); if (!f) return;
    if (input.value.trim() === (f.label || '')) return;
    run(() => S().updateField(st.kind, st.catId, st.key, { label: input.value }), `項目名を「${input.value.trim() || f.placeholder}」にしました`);
  }

  function close() {
    const box = el(); box?.remove();
    host()?.querySelectorAll('[aria-expanded="true"]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    st = null;
  }

  // Esc は小窓だけを閉じる（フォーカスが窓の外にあっても、窓ごと閉じない）
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !st || !el()) return;
    if (e.target.closest?.('.combo') && e.target.closest('.combo').querySelector('.combo__list:not([hidden])')) return;
    e.stopPropagation(); e.preventDefault();
    const sel = st.anchorSel; const h = host();
    close();
    h?.querySelector(sel)?.focus();
  }, true);

  KK.fieldPop = {
    /** 既存の項目を開く */
    open({ ctl, kind, catId, key, anchorSel }) {
      if (st && st.key === key && st.catId === catId && el()) { close(); return; }
      close();
      st = st0 = { ctl, kind, catId, key, anchorSel };
      draw();
      el()?.querySelector('[data-p="label"]')?.focus();
    },
    /** 新しい項目を足す小窓 */
    openNew({ ctl, kind, catId, place = 'asset', scope = 'cat', anchorSel }) {
      close();
      st = st0 = { ctl, kind, catId, key: null, anchorSel, draft: { label: '', type: 'text', place, scope: catId ? scope : 'kind', unit: '', digits: '', options: [], format: 'free', err: '' } };
      draw();
      el()?.querySelector('[data-d="label"]')?.focus();
    },
    /** 窓を描き直したあとに呼ぶ：開いていれば描き直す */
    redraw() { if (st) draw(); },
    close,
    isOpen: () => !!st && !!el()
  };
})();
