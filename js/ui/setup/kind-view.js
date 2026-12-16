/* ── 大分類の画面：見分け方と共通の項目 ──
   見分ける項目・重複を調べる範囲・分類ごとの保管庫での見分け方（項目か「番号なし」）を 1 つの画面に並べる。
   どれもお互いに関係するため、ここだけで決められるようにする（ほかの画面へ行かせない）。
   変えると自動で保存し、見分ける項目の未入力・重なりを知らせる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const KF = () => KK.kindFields;
  const S = () => KK.setup;

  function chip(kind, f) {
    const placePill = `<span class="pill">${f.place === 'model' ? '型式で決める' : '機器ごと'}</span>`;
    return KK.setupCatView.chip(kind, null, { key: f.id, label: f.label, placePill, home: 'kind', use: !f.off, kindOff: f.off }, `data-kfield="${esc(f.id)}"`, !f.off);
  }

  function html(kind) {
    const k = KK.kinds.get(kind);
    const idn = KF().identity(kind);
    const cats = KK.repo.categories.list().filter((c) => c.kind === kind);
    const ids = new Set(cats.map((c) => c.id));
    const n = KK.repo.assets.list().filter((a) => ids.has(a.categoryId) && a.state !== 'retired').length;
    const cands = KF().candidates(kind);
    const scopes = KF().SCOPES;
    const fields = KF().list(kind);
    const off = fields.filter((f) => f.off);
    return `
      <div class="sv-head"><h3><i class="fa-solid ${k.icon}"></i>${esc(k.label)}：見分け方と共通の項目</h3>
        <span class="sub">${cats.length} 分類・${n} 台に効きます</span></div>
      <section class="sv-sec">
        <div class="sv-sec__head"><h4><span class="sv-num">1</span>見分け方</h4><span class="sub">表の「番号・名称」に出し、登録で必須にし、重複を調べる項目です</span></div>
        <div class="kv-grid">
          <div class="field"><label>見分ける項目</label>
            <div class="radio-chips" role="radiogroup" aria-label="見分ける項目">${cands.map((f) => `<button type="button" class="fchip radio-chip" data-ident="${esc(f.id)}" aria-pressed="${f.id === idn.id}"><i class="fa-regular fa-circle"></i><i class="fa-solid fa-circle-dot"></i>${esc(f.label)}</button>`).join('')}</div>
            <span class="hint">選べるのは「機器ごと」に入れる「文字」の項目です。ほかの項目で見分けたいときは、下で項目を足してください</span></div>
          <div class="field"><label>重複を調べる範囲</label>
            <div class="seg" role="group" data-dscope>${Object.entries(scopes).map(([key, x]) => `<button type="button" class="seg__btn" data-v="${key}" aria-pressed="${idn.scope === key}">${esc(x.label)}</button>`).join('')}</div>
            <span class="hint">${esc(scopes[idn.scope].hint)}</span></div>
        </div>
      </section>
      ${idn.scope === 'location' ? storeSecHtml(kind, idn, cats, cands) : ''}
      <section class="sv-sec">
        <div class="sv-sec__head"><h4><span class="sv-num">${idn.scope === 'location' ? 3 : 2}</span>共通の項目（${esc(k.label)}のすべての分類に出る）</h4><span class="sub">押すと名前・型・入れる場所を変えられます。つかんで動かすと並べ替えられます（登録の窓・詳細の並びになります）</span></div>
        <div class="fchips">${fields.filter((f) => !f.off).map((f) => chip(kind, f)).join('')}
          <button type="button" class="fchip fchip--add" data-kadd data-fkey="__new_kind"><i class="fa-solid fa-plus"></i>共通の項目を追加</button></div>
        ${off.length ? `<div class="fchips"><span class="fchips__label">使っていない項目（${esc(k.label)}すべて）：</span>${off.map((f) => chip(kind, f)).join('')}</div>` : ''}
        ${diffTableHtml(k, cats)}
        <div class="hint" style="margin-top:var(--space-2)">使わない項目は、項目を押して「${esc(k.label)}すべてで使わない」にします（入れた値は残ります）。分類ごとに使わないときは、その分類の画面で選びます。</div>
      </section>`;
  }

  /**
   * 保管庫での見分け方（分類ごと）。選ぶと、保管庫に置くとき・割り当てるときにどうなるかを同じ行に出す
   * （選んだ結果をその場で見せ、別の画面で確かめなくてよいようにする）。
   * 選べるのは、見分けに使える項目と「番号なし」（製造番号の無い物：保管庫では台数で数え、割り当てるときに番号を付ける）。
   */
  function storeSecHtml(kind, idn, cats, cands) {
    const L = esc(idn.label);
    const opts = [...cands.map((f) => ({ v: f.id, label: f.label })), { v: KK.STORE_NONE, label: '番号なし', icon: 'fa-boxes-stacked' }];
    const effect = (sk) => {
      if (sk === KK.STORE_NONE) return { put: '番号は入れない。台数でまとめて登録', assign: `${L}を付ける` };
      if (sk === idn.id) return { put: `${L}が必須（ラインと同じ）`, assign: `${L}はそのまま` };
      return { put: `${esc(KF().get(kind, sk)?.label || '')}が必須。${L}は空欄でよい`, assign: `${L}を付ける` };
    };
    const stored = (c) => KK.repo.assets.list().filter((a) => a.categoryId === c.id && KK.storage.isIn(a) && a.state !== 'retired').length;
    const row = (c) => {
      const sk = KK.storageKeyOf(c); const fx = effect(sk); const n = stored(c);
      return `<tr><td>${esc(c.name)}${n ? `<span class="sub">（保管庫 ${n} 台）</span>` : ''}</td>
        <td><div class="seg seg--small" role="radiogroup" aria-label="${esc(c.name)}の保管庫での見分け方">${opts.map((o) =>
          `<button type="button" class="seg__btn" role="radio" data-skey="${esc(c.id)}" data-v="${esc(o.v)}" aria-pressed="${sk === o.v}" aria-checked="${sk === o.v}">${o.icon ? `<i class="fa-solid ${o.icon}"></i>` : ''}${esc(o.label)}</button>`).join('')}</div></td>
        <td class="store-keys__fx">${fx.put}</td><td class="store-keys__fx">${fx.assign}</td></tr>`;
    };
    return `<section class="sv-sec">
        <div class="sv-sec__head"><h4><span class="sv-num">2</span>保管庫での見分け方（分類ごと）</h4><span class="sub">ラインに割り当てる前（保管庫）の機器を、何で見分けるかを決めます</span></div>
        <div class="store-flow" aria-hidden="true">
          <span class="store-flow__step"><i class="fa-solid fa-box-archive"></i>保管庫<small>下の表で決めた項目で見分ける</small></span><i class="fa-solid fa-arrow-right store-flow__arrow"></i>
          <span class="store-flow__step"><i class="fa-solid fa-truck-arrow-right"></i>ラインに割り当てる<small>${L}を付ける</small></span><i class="fa-solid fa-arrow-right store-flow__arrow"></i>
          <span class="store-flow__step"><i class="fa-solid fa-location-dot"></i>ライン<small>${L}で見分ける</small></span>
        </div>
        ${cats.length ? `<table class="store-keys"><thead><tr><th>分類</th><th>保管庫で見分ける項目</th><th>保管庫に置くとき</th><th>割り当てるとき</th></tr></thead>
          <tbody>${cats.map(row).join('')}</tbody></table>
          <div class="hint" style="margin-top:var(--space-1)"><i class="fa-solid fa-circle-info"></i> 製造番号の無い物（コンベックスルールなど、保管庫に置くだけの物）は「番号なし」。保管庫では同じ物を 1 行にまとめて台数で表示し、割り当てる台数を選んで割り当てると、1 台ずつ${L}を入れます</div>`
          : '<div class="sub">この大分類の分類はまだありません</div>'}
      </section>`;
  }

  /** 分類ごとの違い：共通の項目のうち、その分類で使わないにしているもの。分類ごとに共通の項目どおりにできる */
  function diffTableHtml(k, cats) {
    const rows = cats.map((c) => ({ c, diffs: S().kindDiffs(c.id) })).filter((r) => r.diffs.length);
    if (!cats.length) return '';
    if (!rows.length) return `<div class="kdiff is-same"><i class="fa-solid fa-circle-check"></i>すべての分類が共通の項目どおりです</div>`;
    return `<div class="kdiff-list"><div class="kdiff-list__h"><i class="fa-solid fa-code-compare"></i>共通の項目と違う分類（その分類で使わない項目）</div>
      <table class="kdiff-table"><tbody>${rows.map(({ c, diffs }) => `<tr><td><button type="button" class="tree-link" data-node="cat:${esc(c.id)}">${esc(c.name)}</button></td>
        <td>${diffs.map((d) => esc(d.label)).join('・')}</td><td>${KK.setupCatView.followBtnHtml(c, diffs)}${KK.setupCatView.noteHtml(c)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  /** 見分け方を変えたら、未入力・重なりも一緒に知らせる */
  async function identityChange(ctl, kind, fn, msg) {
    try {
      const undo = await fn();
      const rep = S().identityReport(kind);
      ctl.done(rep ? `${msg}。${rep}` : msg, undo, rep ? { warn: true } : {});
      ctl.refresh();
    } catch (e) { ctl.warn(e.message); }
  }

  function click(e, ctl, kind) {
    const t = e.target;
    const id = t.closest('[data-ident]');
    if (id) {
      if (id.getAttribute('aria-pressed') === 'true') return;
      identityChange(ctl, kind, () => S().setIdentity(kind, id.dataset.ident), `見分ける項目を「${KF().get(kind, id.dataset.ident).label}」にしました`);
      return;
    }
    const sc = t.closest('[data-dscope] .seg__btn');
    if (sc) {
      if (sc.getAttribute('aria-pressed') === 'true') return;
      identityChange(ctl, kind, () => S().setDupScope(kind, sc.dataset.v), `重複を調べる範囲を「${KF().SCOPES[sc.dataset.v].label}」にしました`);
      return;
    }
    const sk = t.closest('[data-skey]');
    if (sk) { if (sk.getAttribute('aria-pressed') !== 'true') setStoreKey(ctl, kind, sk.dataset.skey, sk.dataset.v); return; }
    const f = t.closest('[data-kfield]');
    if (f) { KK.fieldPop.open({ ctl, kind, catId: null, key: f.dataset.kfield, anchorSel: `[data-kfield="${CSS.escape(f.dataset.kfield)}"]` }); return; }
    if (t.closest('[data-kadd]')) KK.fieldPop.openNew({ ctl, kind, catId: null, anchorSel: '[data-kadd]' });
  }

  /**
   * 保管庫での見分け方を変える。変えたあと、保管庫にある機器で新しい項目が未入力の台数も知らせる
   * （番号なしから製造番号に変えたときなど。表の「〇〇 未入力」で絞り込める）
   */
  function setStoreKey(ctl, kind, catId, v) {
    const c = KK.repo.categories.get(catId); if (!c) return;
    const label = v === KK.STORE_NONE ? '番号なし' : KF().get(kind, v)?.label || v;
    S().setStorageKey(c.id, v).then((undo) => {
      const miss = KK.repo.assets.list().filter((a) => a.categoryId === c.id && KK.storage.isIn(a) && KK.rules.missingIdentity(a)).length;
      const msg = `${c.name}の保管庫での見分け方を「${label}」にしました`;
      ctl.done(miss ? `${msg}。保管庫の ${miss} 台は${label}が未入力です（保管庫の表の「${label} 未入力」で絞り込めます）` : msg, undo, miss ? { warn: true } : {});
      ctl.refresh({ flash: `[data-skey="${c.id}"][data-v="${CSS.escape(v)}"]` });
    }).catch((err) => ctl.warn(err.message));
  }

  function change() {}

  KK.setupKindView = { html, click, change };
})();
