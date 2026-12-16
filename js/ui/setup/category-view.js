/* ── 分類の画面：基本・① 1 台ずつ入れる項目・② 型式の表 ──
   ② の表は「列＝型式で決める項目、行＝型式」。項目を決める場所と、型式ごとの値を入れる場所を同じ表にする。
   列見出しを押すと項目の小窓が開き、表の右端の ＋ で列（＝型式で決める項目）を足せる。
   値は欄を出たとき（Enter・Tab）に自動で保存し、窓の上の帯で「元に戻す」を出す。
   最後の行（点線）に型番か名称を入れると、新しい型式として登録する。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, norm } = KK.util;
  const KF = () => KK.kindFields;
  const S = () => KK.setup;
  const I = () => KK.inherit;
  const D = () => KK.directory;

  const MODEL_BUILTINS = ['maker', 'range', 'unit', 'resolution'];

  /** 分類の項目の一覧（大分類の共通の項目 → 分類だけの項目） */
  function items(cat) {
    const kind = cat.kind;
    const idn = KF().identity(kind);
    const sk = KK.storageKeyOf(cat);
    const custom = new Map(KK.catFields(cat).map((f) => [f.key, f]));
    const fromKind = KF().list(kind).map((f) => {
      const b = KK.builtin(cat, f.id);
      return { key: f.id, label: f.label, builtin: f.builtin, home: 'kind', place: f.place, use: b.use, locked: b.locked, kindOff: b.kindOff,
        ident: f.id === idn.id, storage: idn.scope === 'location' && sk === f.id && sk !== idn.id, def: custom.get(f.id) || f };
    });
    const own = (cat.fields || []).map((f) => ({ key: f.key, label: f.label, builtin: false, home: 'cat', place: f.place || 'asset', use: true, required: !!f.required, def: f }));
    return [...fromKind, ...own];
  }

  /** つながりの小さな札。行き先があれば押せる（押すとその場所へ移る） */
  function linkHtml(link, cls = 'fchip__link') {
    if (!link) return '';
    const body = `${link.icon ? `<i class="fa-solid ${link.icon}"></i>` : ''}${esc(link.text)}`;
    return link.target
      ? `<button type="button" class="${cls}" data-goto="${esc(link.target)}" title="押すと、つながっている場所へ移ります">${body}<i class="fa-solid fa-arrow-right fchip__go"></i></button>`
      : `<span class="${cls} is-static">${body}</span>`;
  }
  /**
   * 項目のチップ：左は項目名（押すと小窓）、右は「何とつながっているか」（押すとその場所へ）。
   * 錠などの記号で区別せず、つながり先を言葉で出す（見ただけで、考えるべき項目か・どこで決まるかが分かるように）
   */
  function chip(kind, catId, it, extraAttrs = '', sortable = false) {
    const link = it.use === false ? null : KK.fieldGuide.link(kind, catId, it.key);
    const kindLabel = KK.kinds.get(kind).label;
    // 使っていない範囲を札で言う（大分類すべてか、この分類だけか）。言葉は「使わない」だけにそろえる
    const offPill = it.use === false && it.kindOff && catId ? `<span class="pill">${esc(kindLabel)}すべて</span>` : '';
    const pills = [it.required ? '<span class="pill">必須</span>' : '', it.placePill || '', offPill].join('');
    // 並べ替えられるチップ：つかむ印を付け、同じ置き場所（home）のものどうしで入れ替える（sortable.js）
    const sort = sortable && it.use !== false ? ` data-sort-key="${esc(it.key)}" data-sort-home="${it.home || 'kind'}"` : '';
    const grip = sort ? '<i class="fa-solid fa-grip-vertical fchip__grip" aria-hidden="true"></i>' : '';
    const tip = it.use === false
      ? (it.kindOff ? `${kindLabel}すべてで使っていません。押すと「使う」に戻せます（${kindLabel}のすべての分類に出ます）` : 'この分類では使っていません。押すと「使う」に戻せます')
      : `押すと名前・型・入れる場所・使うかを変えられます${sort ? '。つかんで動かすと並べ替えられます（Alt+← →）' : ''}`;
    return `<span class="fchip-g${link ? ' has-link' : ''}"${sort}><button type="button" class="fchip${it.use === false ? ' is-off' : ''}" data-fkey="${esc(it.key)}" ${extraAttrs}
      title="${esc(tip)}">${grip}${esc(it.label)}${pills}</button>${linkHtml(link)}</span>`;
  }
  /** 同じ置き場所のチップが 2 つ以上あるときだけ、並べ替えの印を付ける */
  const sortableIn = (list) => { const n = {}; list.forEach((it) => { n[it.home] = (n[it.home] || 0) + 1; }); return (it) => n[it.home] > 1; };

  // ── 基本 ──
  function basicHtml(cat) {
    const kinds = KK.kinds.list();
    const used = KK.repo.categories.usage(cat.id);
    return `
      <div class="sv-head">
        <input class="input sv-name" data-c="name" value="${esc(cat.name)}" aria-label="分類名">
        <span class="sub">${used} 台・型式 ${KK.repo.models.forCategory(cat.id).length} 件</span>
        <span class="spacer"></span>
        <button type="button" class="btn btn--ghost btn--icon" data-cmore title="その他の操作（分類の削除など）"><i class="fa-solid fa-ellipsis-vertical"></i></button>
      </div>
      <div class="sv-basic">
        <div class="field"><label>大分類</label><select class="input" data-c="kind" ${used ? 'disabled title="機器が登録されている分類は、大分類を変えられません"' : ''}>${kinds.map((k) => `<option value="${k.id}"${k.id === cat.kind ? ' selected' : ''}>${esc(k.label)}</option>`).join('')}</select></div>
        <div class="field"><label>校正周期（既定）</label><div class="unit-input"><input class="input" data-c="intervalMonths" inputmode="numeric" value="${esc(cat.intervalMonths)}"><span class="unit">か月</span></div></div>
        <div class="field"><label>校正区分（既定）</label><select class="input" data-c="calType">${Object.entries(KK.calTypes).map(([k, t]) => `<option value="${k}"${(cat.calType || 'internal') === k ? ' selected' : ''}>${t.label}</option>`).join('')}</select></div>
        <div class="field"><label>測定値の単位（既定）</label><div class="unit-input"><select class="input" data-c="unit">${KK.units.options(cat.unit ?? '', { add: true })}</select>
          <button type="button" class="btn btn--ghost btn--icon" data-open-units title="使っていない単位を整理する（足すときは欄の「＋ 単位を追加…」）"><i class="fa-solid fa-broom"></i></button></div></div>
        <div class="field"><label>最小表示量（既定）</label>${KK.resInput.html({ attrs: 'data-c="resolution"', value: cat.resolution })}</div>
        ${KK.useField(cat, 'model') ? '' : `<div class="field"><label>校正内容（型式を使わないため分類で）</label>${calSpecBtn('categories', cat.id, cat.calSpec?.items)}</div>`}
        <div class="field"><label>&nbsp;</label><span class="hint">${KK.num.digitsOf(cat.resolution) != null ? `表示桁：小数 ${KK.num.digitsOf(cat.resolution)} 桁（1 → ${esc(KK.num.format('1', KK.num.digitsOf(cat.resolution)).text)}）。型式で変えられます（機器では変えません）` : '入力値のまま：打ったとおりの桁で表示します。型式で桁を決めることもできます'}</span></div>
      </div>`;
  }

  // ── ① 1 台ずつ入れる項目 ──
  /** 型式を使わない分類では、型式で決める項目も 1 台ずつ入れる（最小表示量だけは分類の基本で決める） */
  function assetSecHtml(cat, list) {
    const viaModel = KK.useField(cat, 'model');
    const on = list.filter((it) => it.use && (it.place === 'asset' || (!viaModel && it.key !== 'resolution')));
    const off = list.filter((it) => !it.use);
    const can = sortableIn(on);
    return `<section class="sv-sec">
      <div class="sv-sec__head"><h4><span class="sv-num">1</span>1 台ずつ入れる項目</h4><span class="sub">機器の登録・編集で入れます。押すと名前・型・入れる場所を変えられ、つかんで動かすと並べ替えられます</span></div>
      <div class="fchips">${on.map((it, i) => `${i && on[i - 1].home !== it.home ? '<span class="fchips__sep" title="ここから「この分類だけ」の項目（並べ替えは、仕切りの左右それぞれの中でできます）" aria-hidden="true"></span>' : ''}${chip(cat.kind, cat.id, it, '', can(it))}`).join('')}<button type="button" class="fchip fchip--add" data-fadd="asset" data-fkey="__new_asset"><i class="fa-solid fa-plus"></i>項目を追加</button></div>
      ${off.length ? `<div class="fchips"><span class="fchips__label">使っていない項目：</span>${off.map((it) => chip(cat.kind, cat.id, it)).join('')}</div>` : ''}
      ${kindDiffHtml(cat)}
    </section>`;
  }
  /**
   * 大分類の共通の項目との違い。違いを言葉で並べ、1 回で共通の項目どおりにできるようにする（見比べなくて済むように）。
   * 違いがなければ「どおりです」と出す（そろっていることも見て分かるように）
   */
  function kindDiffHtml(cat) {
    const kindLabel = KK.kinds.get(cat.kind).label;
    const diffs = S().kindDiffs(cat.id);
    if (!diffs.length) return `<div class="kdiff is-same"><i class="fa-solid fa-circle-check"></i>${esc(kindLabel)}の共通の項目どおりです</div>`;
    return `<div class="kdiff"><i class="fa-solid fa-code-compare"></i><span>${esc(kindLabel)}の共通の項目と違うところ：${diffs.map((d) => `<b>${esc(d.label)}</b>`).join('・')}（この分類で使わない）</span>
      ${followBtnHtml(cat, diffs)}${noteHtml(cat)}</div>`;
  }
  const noteHtml = (cat) => { const n = S().followNote(cat.id); return n ? `<span class="kdiff__note"><i class="fa-solid fa-triangle-exclamation"></i>そろえると、${esc(n)}</span>` : ''; };
  const followBtnHtml = (cat, diffs) => `<button type="button" class="btn btn--small" data-follow-kind="${esc(cat.id)}" title="${esc(diffs.map((d) => d.label).join('・'))}を「使う」に戻します（入れた値はそのまま。元に戻せます）"><i class="fa-solid fa-equals"></i>共通の項目どおりにする</button>`;

  // ── ② 型式の表 ──
  const OPT_ADD = '__addopt';
  function colHead(cat, it, sortable = false) {
    const sort = sortable ? ` data-sort-key="${esc(it.key)}" data-sort-home="${it.home}"` : '';
    return `<th${sort}><div class="colhead-g"><button type="button" class="colhead" data-fkey="${esc(it.key)}" title="押すと名前・型・使う／使わないを変えられます${sort ? '。つかんで動かすと列を並べ替えられます（Alt+← →）' : ''}">${sort ? '<i class="fa-solid fa-grip-vertical colhead__grip" aria-hidden="true"></i>' : ''}${esc(it.label)}${it.def?.unit && !it.builtin ? ` <span class="sub">${esc(it.def.unit)}</span>` : ''}<i class="fa-solid fa-gear"></i></button>
      ${linkHtml(KK.fieldGuide.link(cat.kind, cat.id, it.key), 'colhead__link')}</div></th>`;
  }
  function cellHtml(it, m, cat) {
    const unitLabel = KK.units.label(m.unit ?? cat.unit ?? '');
    if (it.key === 'maker') return KK.combo.html({ name: 'mdMaker', field: 'makerId', id: m.makerId, label: I().companyName(m.makerId), placeholder: '会社名で探す' });
    if (it.key === 'range') return `<div class="range-row"><input class="input" data-cell="rangeMin" inputmode="decimal" value="${esc(m.range?.min ?? '')}" placeholder="下限" aria-label="${esc(it.label)}の下限"><span>〜</span>
      <input class="input" data-cell="rangeMax" inputmode="decimal" value="${esc(m.range?.max ?? '')}" placeholder="上限" aria-label="${esc(it.label)}の上限"><span class="unit" data-range-unit>${esc(unitLabel === KK.units.NONE_LABEL ? '' : unitLabel)}</span></div>`;
    if (it.key === 'unit') return `<select class="input" data-cell="unit" aria-label="${esc(it.label)}">${KK.units.options(m.unit ?? null, { inherit: I().inheritLabel('category', KK.units.label(cat.unit ?? '')), add: true })}</select>`;
    if (it.key === 'resolution') return KK.resInput.html({ attrs: 'data-cell="resolution"', value: m.resolution, inherit: { source: 'category', value: cat.resolution }, label: it.label });
    const ctx = { categoryId: cat.id, resolution: m.resolution, unit: m.unit, modelId: null, props: {} };
    const input = KK.fieldTypes.get(it.def.type)?.input(it.def, m.props?.[it.key] ?? '', ctx) || '';
    // 選択肢：一覧にないときは、その場で足せる（「＋ 選択肢を追加…」）
    return it.def.type === 'select' ? input.replace(/<\/select>$/, `<option value="${OPT_ADD}">＋ 選択肢を追加…</option></select>`) : input;
  }
  /** 校正内容の札：押すと型式（型式を使わない分類は分類）の校正内容の窓を開く */
  function calSpecBtn(store, id, items) {
    const sum = KK.calSpec.summary(items);
    return `<button type="button" class="btn btn--small${sum ? '' : ' btn--ghost cs-empty'}" data-calspec="${store}:${id}" title="${sum ? '校正内容を見る・直す' : '社内校正で測る項目と合格基準を決める'}"><i class="fa-solid fa-list-check"></i>${sum ? esc(sum) : '＋ 決める'}</button>`;
  }
  function rowHtml(m, cols, cat) {
    const n = D().modelUsage(m.id);
    return `<tr data-mid="${m.id}" data-q="${esc(norm(`${m.modelNo} ${m.name} ${I().companyName(m.makerId)}`))}">
      <td class="col-key"><input class="input" data-cell="modelNo" value="${esc(m.modelNo || '')}" placeholder="（型番なし）" aria-label="型番"></td>
      <td class="col-name"><input class="input" data-cell="name" value="${esc(m.name || '')}" aria-label="名称"></td>
      ${cols.map((it) => `<td data-col="${esc(it.key)}">${cellHtml(it, m, cat)}</td>`).join('')}
      <td class="col-cal">${calSpecBtn('models', m.id, m.calSpec?.items)}</td>
      <td class="col-n" title="この型式を使っている機器">${n} 台</td>
      <td class="col-add"><button type="button" class="btn btn--ghost btn--icon" data-mmore title="その他の操作（機器を表示・削除）"><i class="fa-solid fa-ellipsis-vertical"></i></button></td></tr>`;
  }
  function modelSecHtml(cat, list, q) {
    if (!KK.useField(cat, 'model')) {
      return `<section class="sv-sec"><div class="sv-sec__head"><h4><span class="sv-num">2</span>型式</h4></div>
        <div class="notice notice--info"><i class="fa-solid fa-circle-info"></i><span>この分類は型式を使いません。メーカー・測定範囲などは ① で 1 台ずつ入れ、最小表示量は上の基本で決めます。① の「型式」を押して「使う」にすると、ここに型式の表が出ます。</span></div></section>`;
    }
    const cols = list.filter((it) => it.place === 'model' && it.use);
    const canCol = sortableIn(cols);
    const models = KK.repo.models.forCategory(cat.id);
    const span = cols.length + 5;
    return `<section class="sv-sec sv-sec--grow">
      <div class="sv-sec__head"><h4><span class="sv-num">2</span>型式と、型式で決める項目</h4><span class="sub">列が項目、行が型式です。型式を選んだ機器は、この値を引き継ぎます。列見出しをつかんで動かすと、列を並べ替えられます</span>
        <label class="search"><i class="fa-solid fa-magnifying-glass"></i><input class="input" data-mq value="${esc(q)}" placeholder="型番・名称・メーカーで探す" aria-label="型式を探す"></label></div>
      <div class="mgrid-wrap" data-combo-fixed><table class="mgrid"><thead><tr>
        <th class="col-key">型番</th><th>名称</th>${cols.map((it) => colHead(cat, it, canCol(it))).join('')}<th class="col-cal" title="社内校正で測る項目・合格基準（型式ごと）">校正内容</th><th class="col-n">台数</th>
        <th class="col-add"><button type="button" class="colhead" data-fadd="model" data-fkey="__new_model" title="型式で決める項目（列）を足す"><i class="fa-solid fa-plus"></i>列</button></th></tr></thead>
        <tbody>${models.map((m) => rowHtml(m, cols, cat)).join('')}
          <tr class="is-draft" data-draft><td class="col-key"><input class="input" data-new="modelNo" placeholder="＋ 型番" aria-label="新しい型式の型番"></td>
            <td><input class="input" data-new="name" placeholder="名称" aria-label="新しい型式の名称"></td><td colspan="${span - 2}" class="sub" data-draft-hint>${DRAFT_HINT}</td></tr>
        </tbody></table>
        ${models.length ? '' : '<div class="mgrid-empty">この分類の型式はまだありません。点線の行に型番か名称を入れると追加できます。</div>'}</div>
    </section>`;
  }

  // ── 型式とずれている機器（古いデータ）──
  /**
   * 値を入れる場所を 1 つにしたため、機器が自分で持っている型式の値・型式のない機器を一覧にする。
   * 勝手に直さず、1 台ずつ「そろえる」か「この値で型式を作る」を選んでもらう。今はこの機器の値で表示している
   */
  function conformHtml(cat, open) {
    const list = KK.conform.list(cat.id);
    if (!list.length) return '';
    const viaModel = KK.conform.usesModel(cat);
    const row = (x) => {
      const a = x.asset;
      const what = x.noModel ? '<span class="tag tag--warn">型式なし</span>' : esc(I().modelLabel(KK.repo.models.get(a.modelId)) || '');
      const diffs = x.diffs.map((d) => `${esc(d.label)} <b>${esc(d.own)}</b>${d.base ? `<span class="sub">（${x.toCategory ? '分類' : '型式'}は ${esc(d.base)}）</span>` : ''}`).join('、') || '<span class="sub">（この機器の値はありません）</span>';
      const acts = x.toCategory
        ? '<button type="button" class="btn btn--small" data-conform="align"><i class="fa-solid fa-arrows-rotate"></i>分類の値にそろえる</button>'
        : `${x.noModel ? '<button type="button" class="btn btn--small" data-conform="edit"><i class="fa-solid fa-pen"></i>型式を選ぶ</button>'
          : '<button type="button" class="btn btn--small" data-conform="align"><i class="fa-solid fa-arrows-rotate"></i>型式の値にそろえる</button>'}
          <button type="button" class="btn btn--small" data-conform="make"><i class="fa-solid fa-plus"></i>この値で型式を作る</button>`;
      return `<tr data-aid="${a.id}"><td class="conform__who">${esc(KK.rules.identity(a) || '（名前なし）')}<span class="sub">${esc(KK.repo.locations.path(a.locationId))}</span></td>
        <td>${what}</td><td>${diffs}</td><td class="conform__act">${acts}</td></tr>`;
    };
    return `<details class="conform" data-conform-box ${open ? 'open' : ''}>
      <summary><i class="fa-solid fa-triangle-exclamation"></i><b>直してほしい機器が ${list.length} 台あります</b>
        <span class="sub">${viaModel ? '型式と違う値を持つ機器・型式のない機器です。今はこの機器の値で表示しています' : '最小表示量は分類の基本で決めます。この機器だけ違う値を持っています'}</span></summary>
      <table class="conform__list"><thead><tr><th>機器</th><th>型式</th><th>この機器だけの値</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>
    </details>`;
  }

  function html(cat, q = '', opt = {}) {
    const list = items(cat);
    // 中身の分類は ③ で「詳細に出すもの」を選ぶ。セットの分類は ③ で中身を決める（中身の中身は作らない：入れ子は 1 段）
    return basicHtml(cat) + inNoticeHtml(cat) + conformHtml(cat, opt.conformOpen) + assetSecHtml(cat, list) + modelSecHtml(cat, list, q) + (cat.parentCategoryId ? childViewSecHtml(cat) : contentsSecHtml(cat));
  }

  // ── セットの中身（入れ子の分類）──
  // 関係は親（セット）の画面の 1 か所で決める。子の画面は「どのセットの中身か」を言い、セットへ戻れるようにする
  const contentsOf = (cat) => KK.repo.categories.list().filter((c) => c.parentCategoryId === cat.id);
  /** 分類を「セット → 中身」の順に並べる（中身は depth 1 以上）。親が一覧に無い中身は上の段に出す */
  function withContents(cats) {
    const ids = new Set(cats.map((c) => c.id));
    const out = []; const seen = new Set();
    const walk = (c, depth) => {
      if (seen.has(c.id)) return; seen.add(c.id); out.push({ c, depth });
      cats.filter((x) => x.parentCategoryId === c.id).forEach((x) => walk(x, depth + 1));
    };
    cats.filter((c) => !c.parentCategoryId || !ids.has(c.parentCategoryId)).forEach((c) => walk(c, 0));
    cats.forEach((c) => walk(c, 0)); // 輪になっていても漏らさない
    return out;
  }
  /** 中身の分類の上に出す知らせ：どのセットの中身か・どこで登録するか */
  function inNoticeHtml(cat) {
    const p = KK.repo.categories.get(cat.parentCategoryId); if (!p) return '';
    const orphans = S().orphanCount(cat.id);
    return `<div class="notice notice--info cin"><i class="fa-solid fa-box-open"></i>
      <span>「<b>${esc(p.name)}</b>」の中身です。機器は <b>${esc(p.name)}の登録の窓</b>の「中身」の表で、1 行 1 個で入れます（単独では登録しません）。ここでは中身が持つ項目を決めます。
      ${orphans ? `<br><i class="fa-solid fa-triangle-exclamation"></i> セットに入っていない機器が ${orphans} 台あります。詳細の「編集」でセットを選んでください` : ''}</span>
      <span class="cin__acts"><button type="button" class="btn btn--small" data-node="cat:${esc(p.id)}"><i class="fa-solid fa-arrow-up"></i>${esc(p.name)}を開く</button>
      <button type="button" class="btn btn--ghost btn--small" data-contents-detach="${esc(cat.id)}" title="この分類を${esc(p.name)}の中身でなくします（機器の親子はそのまま）">中身をやめる</button></span></div>`;
  }
  /** ③（中身の分類）詳細に出すもの：セットと同じものを外して、中身だけの値を見やすくする */
  function childViewSecHtml(cat) {
    const CV = KK.childView;
    const hidden = CV.hidden(cat);
    const p = KK.repo.categories.get(cat.parentCategoryId);
    const chip = (x) => `<label class="cvchip${hidden.has(x.key) ? '' : ' is-on'}"${x.hint ? ` title="${esc(x.hint)}"` : ''}><input type="checkbox" data-cv="${esc(x.key)}"${hidden.has(x.key) ? '' : ' checked'}>${esc(x.label)}</label>`;
    const all = CV.items(cat);
    return `<section class="sv-sec" data-cv-sec>
      <div class="sv-sec__head"><h4><span class="sv-num">3</span>詳細と編集の窓に出すもの</h4>
        <span class="sub">出すものに印を付けます。外したものは、詳細では隠し、中身の編集の窓では「${esc(p?.name || 'セット')}と同じ項目」に畳みます（押せば開いて変えられます）。項目の印は${esc(p?.name || 'セット')}の登録の窓の「中身」の表の列にも効きます（${esc(p?.name || 'セット')}名などの見分ける項目・必須の項目はいつも出します）。中身だけ違う値を持つときは、外していても出します</span></div>
      <div class="cvgrp"><span class="cvgrp__label">区画</span>${all.filter((x) => x.group === 'sec').map(chip).join('')}</div>
      <div class="cvgrp"><span class="cvgrp__label">項目</span>${all.filter((x) => x.group === 'field').map(chip).join('')}</div>
    </section>`;
  }

  /** ③ 中身：このセットの中に入る物（分類）。足す・ほかの分類を中身にする・やめる */
  function contentsSecHtml(cat) {
    const list = contentsOf(cat);
    const adoptable = KK.repo.categories.list().filter((c) => c.id !== cat.id && c.kind === cat.kind && !c.parentCategoryId && !contentsOf(c).length && c.id !== cat.parentCategoryId);
    const cardHtml = (c) => {
      // 中身の表の列（セットの窓で 1 行ずつ入れるもの）。メーカー・校正区分などはセット・分類の値に従う
      const fields = KK.contentsTable.columns(c, null).cols.filter((x) => !x.opt).map((x) => esc(x.label));
      return `<div class="ccard"><div class="ccard__head"><i class="fa-solid fa-box-open"></i><button type="button" class="tree-link" data-node="cat:${esc(c.id)}">${esc(c.name)}</button>
          <span class="sub">${KK.repo.categories.usage(c.id)} 個</span><span class="spacer"></span>
          <button type="button" class="btn btn--ghost btn--small" data-contents-detach="${esc(c.id)}" title="${esc(c.name)}を中身でなくします（機器の親子はそのまま）">中身をやめる</button></div>
        <div class="sub">中身の表の列：${fields.join('・') || '（なし）'}　<button type="button" class="tree-link" data-node="cat:${esc(c.id)}">項目を変える<i class="fa-solid fa-arrow-right"></i></button></div></div>`;
    };
    return `<section class="sv-sec">
      <div class="sv-sec__head"><h4><span class="sv-num">3</span>中身（${esc(cat.name)}の中に入る物）</h4>
        <span class="sub">${list.length ? `登録の窓の「中身」の表で、${esc(cat.name)}と一緒に 1 行 1 個で入れます` : 'セットのように中に物が入るときに使います（例：ブロックゲージセット → ブロックゲージ）'}</span></div>
      ${list.map(cardHtml).join('')}
      <div class="ccard__add">
        <button type="button" class="btn btn--small" data-contents-add="${esc(cat.id)}"><i class="fa-solid fa-plus"></i>中身の分類を作る</button>
        ${adoptable.length ? `<select class="input input--small" data-contents-adopt="${esc(cat.id)}" aria-label="ほかの分類を中身にする"><option value="">ほかの分類を中身にする…</option>${adoptable.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>` : ''}
      </div>
    </section>`;
  }

  const DRAFT_HINT = '型番か名称を入れると、すでにある型式を上に出します。なければ新しい型式として追加します（型番は空欄でもかまいません）';
  /**
   * 点線の行に打った言葉で、すでにある型式を知らせる（この分類は表を絞って見せ、ほかの分類は名前を出す）。
   * 「すでにあるのか、新しく作るのか」を、追加する前に分かるようにする
   */
  function draftHint(cat, text) {
    const n = norm(String(text || '').trim());
    if (!n) return DRAFT_HINT;
    const label = (m) => esc(I().modelLabel(m));
    const here = KK.repo.models.forCategory(cat.id).filter((m) => norm(`${m.modelNo} ${m.name}`).includes(n));
    const exact = here.find((m) => norm(m.modelNo) === n || (!m.modelNo && norm(m.name) === n));
    if (exact) return `<i class="fa-solid fa-circle-check"></i> 「${label(exact)}」はこの分類にあります（上の行）。値は上の行で直せます`;
    const others = KK.repo.models.list().filter((m) => m.categoryId !== cat.id && norm(`${m.modelNo} ${m.name}`).includes(n)).slice(0, 3)
      .map((m) => `${esc(KK.repo.categories.get(m.categoryId)?.name || '')}（${label(m)}）`);
    const parts = [];
    if (here.length) parts.push(`<i class="fa-solid fa-magnifying-glass"></i> 似た型式が ${here.length} 件あります（上に表示）`);
    if (others.length) parts.push(`ほかの分類にあります：${others.join('、')}`);
    parts.push(`<b>Enter で新しい型式として追加</b>`);
    return parts.join('。');
  }

  /** 型式の表を探す言葉で絞る（描き直さない） */
  function filterRows(root, q) {
    const n = norm(q.trim());
    root.querySelectorAll('.mgrid tbody tr[data-mid]').forEach((tr) => { tr.hidden = !!n && !tr.dataset.q.includes(n); });
  }

  /** 行の欄から、型式に入れる値を読む */
  function readCell(el, m, cat) {
    const cell = el.dataset.cell;
    if (cell === 'modelNo' || cell === 'name') return { [cell]: el.value.trim() };
    if (cell === 'rangeMin' || cell === 'rangeMax') {
      const row = el.closest('tr');
      const v = (x) => { const s = row.querySelector(`[data-cell="${x}"]`).value.trim(); return KK.num.clean(s) ?? s; };
      return { range: { min: v('rangeMin'), max: v('rangeMax'), unit: null } };
    }
    if (cell === 'unit') return { unit: el.value === '__inherit' ? null : el.value };
    if (cell === 'resolution') {
      const r = KK.num.parseRes(el.value);
      if (r === null) throw new Error(KK.num.RES_ERROR);
      return { resolution: r || null };
    }
    if (el.dataset.field === 'makerId') return { makerId: el.value || null };
    const host = el.closest('[data-prop]');
    if (host) {
      const key = host.dataset.prop;
      const f = items(cat).find((it) => it.key === key)?.def;
      const t = KK.fieldTypes.get(f?.type || 'text');
      const v = t.read(host);
      const bad = t.validate ? t.validate(v, f) : '';
      if (bad) throw Object.assign(new Error(`${f.label}：${bad}`), { soft: true });
      return { props: { [key]: v } };
    }
    return null;
  }

  KK.setupCatView = { OPT_ADD, html, items, withContents, contentsOf, readCell, filterRows, draftHint, chip, linkHtml, followBtnHtml, noteHtml, MODEL_BUILTINS };
})();
