/* ── 大分類の画面：見分け方と共通の項目 ──
   見分ける項目・重複を調べる範囲・分類ごとの保管庫での見分け方を 1 つの画面に並べる。
   どれもお互いに関係するため、ここだけで決められるようにする（ほかの画面へ行かせない）。
   変えると自動で保存し、見分ける項目の未入力・重なりを知らせる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const KF = () => KK.kindFields;
  const S = () => KK.setup;

  function chip(kind, f) {
    const idn = KF().identity(kind);
    const pills = [f.id === idn.id ? '<span class="pill pill--ident">見分ける</span>' : '',
      `<span class="pill">${f.place === 'model' ? '型式で決める' : '機器ごと'}</span>`].join('');
    return `<button type="button" class="fchip" data-fkey="${esc(f.id)}" data-kfield="${esc(f.id)}" title="押すと名前・型・入れる場所を変えられます">${f.builtin ? '<i class="fa-solid fa-lock" title="組み込みの項目"></i>' : ''}${esc(f.label)}${pills}</button>`;
  }

  function html(kind) {
    const k = KK.kinds.get(kind);
    const idn = KF().identity(kind);
    const cats = KK.repo.categories.list().filter((c) => c.kind === kind);
    const ids = new Set(cats.map((c) => c.id));
    const n = KK.repo.assets.list().filter((a) => ids.has(a.categoryId) && a.state !== 'retired').length;
    const cands = KF().candidates(kind);
    const scopes = KF().SCOPES;
    const removed = S().removedBuiltins(kind);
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
      ${idn.scope === 'location' ? `<section class="sv-sec">
        <div class="sv-sec__head"><h4><span class="sv-num">2</span>保管庫での見分け方（分類ごと）</h4><span class="sub">ラインに割り当てる前は、${esc(idn.label)}の代わりにこの項目で見分けます</span></div>
        ${cats.length ? `<table class="store-keys"><tbody>${cats.map((c) => `<tr><td>${esc(c.name)}</td><td><select class="input" data-skey="${c.id}" aria-label="${esc(c.name)}の保管庫での見分け方">${cands.map((f) => `<option value="${esc(f.id)}"${KK.storageKeyOf(c) === f.id ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select></td>
          <td class="sub">${KK.storageKeyOf(c) === idn.id ? `保管庫でも${esc(idn.label)}が必須` : `保管庫では${esc(idn.label)}を空欄にできます`}</td></tr>`).join('')}</tbody></table>` : '<div class="sub">この大分類の分類はまだありません</div>'}
      </section>` : ''}
      <section class="sv-sec">
        <div class="sv-sec__head"><h4><span class="sv-num">${idn.scope === 'location' ? 3 : 2}</span>共通の項目（${esc(k.label)}のすべての分類に出る）</h4><span class="sub">押すと名前・型・入れる場所を変えられます。並びは登録の窓・詳細の並びです</span></div>
        <div class="fchips">${KF().list(kind).map((f) => chip(kind, f)).join('')}
          <button type="button" class="fchip fchip--add" data-kadd data-fkey="__new_kind"><i class="fa-solid fa-plus"></i>共通の項目を追加</button></div>
        ${removed.length ? `<div class="fchips"><span class="fchips__label">外した項目：</span>${removed.map((id) => `<button type="button" class="btn btn--ghost btn--small" data-kback="${id}" title="この大分類に戻す（機器に残っている値も見えるようになる）"><i class="fa-solid fa-rotate-left"></i>${esc(KK.builtinFields.get(id).label)}を戻す</button>`).join('')}</div>` : ''}
        <div class="hint" style="margin-top:var(--space-2)">分類ごとに使わない項目は、その分類の画面で項目を押して「使う」を外します。</div>
      </section>`;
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
    const f = t.closest('[data-kfield]');
    if (f) { KK.fieldPop.open({ ctl, kind, catId: null, key: f.dataset.kfield, anchorSel: `[data-kfield="${CSS.escape(f.dataset.kfield)}"]` }); return; }
    if (t.closest('[data-kadd]')) { KK.fieldPop.openNew({ ctl, kind, catId: null, anchorSel: '[data-kadd]' }); return; }
    const back = t.closest('[data-kback]');
    if (back) {
      const label = KK.builtinFields.get(back.dataset.kback).label;
      S().restoreBuiltin(kind, back.dataset.kback).then((undo) => { ctl.done(`「${label}」を戻しました`, undo); ctl.refresh({ flash: `[data-kfield="${back.dataset.kback}"]` }); }).catch((err) => ctl.warn(err.message));
    }
  }

  function change(e, ctl, kind) {
    const sk = e.target.closest('[data-skey]');
    if (!sk) return;
    const c = KK.repo.categories.get(sk.dataset.skey);
    S().setStorageKey(c.id, sk.value).then((undo) => {
      ctl.done(`${c.name}の保管庫での見分け方を「${KF().get(kind, sk.value).label}」にしました`, undo);
      ctl.refresh({ flash: `[data-skey="${c.id}"]` });
    }).catch((err) => ctl.warn(err.message));
  }

  KK.setupKindView = { html, click, change };
})();
