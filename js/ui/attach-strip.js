/* ── 写真・書類の並び（詳細と登録の窓で共通の部品） ──
   1 件を 1 枚の札で見せる：縮小画像（PDF は札）・種類・校正証明書の校正日・名前・代表の★・削除。
   押すと台帳の中で大きく見る（viewer.js）。最後の札で追加（Ctrl+V・ドラッグ＆ドロップ・ファイル選択）。
   校正証明書は毎回の校正で増えるので、並びには最新の 1 枚（「最新」の印）だけを出し、
   それより前は「過去の校正証明書 n 件」に畳む（新しい順）。
   保存のしかたは source に任せる（詳細はすぐ保存、登録の窓は「保存する」でまとめて保存）：
     source = { list() → Promise<[記録]>, add(files), remove(id), update(id, patch), setMain(id), asset() }
   mount(host, source, { onRender(items) }) → { refresh(), add(files) } */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const A = () => KK.attach;
  const ADD_KIND = '__addkind';
  const EDIT_KINDS = '__editkinds';

  function kindOptions(cur) {
    const list = A().kinds();
    const all = list.includes(cur) ? list : [...list, cur];
    return all.map((k) => `<option${k === cur ? ' selected' : ''}>${esc(k)}</option>`).join('') + `<option value="${ADD_KIND}">＋ 種類を追加…</option><option value="${EDIT_KINDS}">✎ 種類の名前を直す・消す…</option>`;
  }

  function cardHtml(x, url, latest) {
    const kind = A().kindOf(x); const img = A().isImage(x);
    const photo = kind === A().PHOTO && img;
    return `<figure class="att${x.isMain ? ' is-main' : ''}" data-att="${esc(x.id)}">
      ${latest ? '<span class="att__latest" title="校正日がいちばん新しい校正証明書">最新</span>' : ''}
      <button type="button" class="att__view" data-att-view title="大きく見る：${esc(x.name)}">${img ? `<img src="${url}" alt="${esc(x.name)}">` : '<span class="att__pdf"><i class="fa-solid fa-file-pdf"></i>PDF</span>'}</button>
      ${photo ? `<button type="button" class="att__star" data-att-main aria-pressed="${!!x.isMain}" title="${x.isMain ? '代表の外観写真（詳細の上に出します）' : '代表の外観写真にする'}"><i class="fa-${x.isMain ? 'solid' : 'regular'} fa-star"></i></button>` : ''}
      <button type="button" class="att__del" data-att-del title="「${esc(x.name)}」を削除"><i class="fa-solid fa-xmark"></i></button>
      <figcaption>
        <select class="att__kind" data-att-kind data-prev="${esc(kind)}" aria-label="種類">${kindOptions(kind)}</select>
        ${kind === A().CERT ? `<input type="date" class="att__date" data-att-date value="${esc(A().dateOf(x))}" aria-label="校正日" title="この証明書の校正日">` : ''}
        <span class="att__name" title="${esc(x.name)}（${esc(KK.util.formatBytes(x.size || 0))}）">${esc(x.name)}</span>
      </figcaption></figure>`;
  }

  function mount(host, source, opts = {}) {
    let items = []; let urls = [];
    let pastOpen = false; // 過去の校正証明書を開いているか（描き直しても保つ）
    let seq = 0; let flashQ = []; // 続けて呼ばれたら最後の 1 回だけ描く（光らせる札はまとめて覚える）
    const box = () => host.querySelector('[data-atts]');

    async function refresh(flash) {
      if (flash) flashQ.push(...[].concat(flash));
      const my = ++seq;
      const list = A().sort(await source.list());
      if (my !== seq) return;
      const main = A().mainPhoto(list);
      items = list.map((x) => ({ ...x, isMain: !!main && x.id === main.id }));
      if (!host.isConnected) return;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls = items.map((x) => (A().isImage(x) ? URL.createObjectURL(x.blob) : ''));
      const latest = A().latestCert(items);
      const isPast = (x) => A().kindOf(x) === A().CERT && x !== latest;
      const card = (x) => cardHtml(x, urls[items.indexOf(x)], x === latest && items.some(isPast));
      const past = items.filter(isPast);
      const flashIds = flashQ.splice(0);
      if (past.some((x) => flashIds.includes(x.id))) pastOpen = true;
      host.innerHTML = `<div class="atts" data-atts tabindex="-1">
        ${items.filter((x) => !isPast(x)).map(card).join('')}
        <label class="atts__add" title="Ctrl+V で貼り付け／ドラッグ＆ドロップ／ファイルを選ぶ（画像・PDF、1 件 10 MB まで）">
          <i class="fa-solid fa-camera"></i><span>${items.length ? '追加' : '外観写真・証明書を追加'}</span><span class="sub">Ctrl+V／ドロップ／<u>選ぶ</u></span>
          <input type="file" multiple hidden accept="image/*,application/pdf"></label></div>
        ${past.length ? `<details class="atts__past" data-att-past${pastOpen ? ' open' : ''}>
          <summary><i class="fa-solid fa-clock-rotate-left"></i>過去の校正証明書 ${past.length} 件<span class="sub">　新しい順。押すと開きます</span></summary>
          <div class="atts">${past.map(card).join('')}</div></details>` : ''}`;
      flashIds.forEach((id) => KK.flash(host.querySelector(`[data-att="${CSS.escape(id)}"]`)));
      opts.onRender?.(items);
    }

    async function add(files) {
      const { ok, msg } = A().pick(await Promise.all([...(files || [])].map(KK.imageFit.shrink)));
      if (msg) KK.toast(msg, { kind: 'warn' });
      if (!ok.length) return;
      const added = await source.add(ok);
      await refresh(added || []);
      // 足した校正証明書は、校正日の欄にすぐ移る（初期値は前回校正日なので、新しい回の証明書なら直してもらう）
      const cert = (added || []).map((id) => items.find((x) => x.id === id)).find((x) => x && A().kindOf(x) === A().CERT);
      const date = cert && host.querySelector(`[data-att="${CSS.escape(cert.id)}"] [data-att-date]`);
      if (date) date.focus();
      return added;
    }
    const idOf = (el) => el.closest('[data-att]')?.dataset.att;
    const run = async (fn, id) => { try { await fn(); await refresh(id); } catch (e) { KK.toast(e.message, { kind: 'warn' }); refresh(); } };

    host.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-att-view]')) { KK.viewer.open(items, items.findIndex((x) => x.id === idOf(t))); return; }
      if (t.closest('[data-att-main]')) { const id = idOf(t); run(() => source.setMain(id), id); return; }
      if (t.closest('[data-att-del]')) run(() => source.remove(idOf(t)));
    });
    host.addEventListener('change', (e) => {
      const t = e.target;
      if (t.type === 'file') { add(t.files); t.value = ''; return; }
      const id = idOf(t); if (!id) return;
      if (t.matches('[data-att-date]')) { run(() => source.update(id, { date: t.value }), id); return; }
      if (!t.matches('[data-att-kind]')) return;
      if (t.value === EDIT_KINDS) { t.value = t.dataset.prev; KK.attachKindsUi.open(); return; }
      if (t.value === ADD_KIND) {
        t.value = t.dataset.prev;
        KK.masters.openAdder(t, {
          placeholder: '例：点検記録', aria: '足す種類',
          async add(text) { const v = await A().addKind(text); return { value: v, label: v, msg: `種類「${v}」を足して選びました` }; }
        });
        return;
      }
      const x = items.find((it) => it.id === id);
      run(() => source.update(id, A().kindPatch(x, t.value, source.asset())), id);
    });
    host.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-att-past]')) pastOpen = e.target.open; }, true);
    host.addEventListener('dragover', (e) => { const b = e.target.closest('[data-atts]'); if (!b) return; e.preventDefault(); b.classList.add('is-over'); });
    host.addEventListener('dragleave', (e) => { e.target.closest('[data-atts]')?.classList.remove('is-over'); });
    host.addEventListener('drop', (e) => { const b = e.target.closest('[data-atts]'); if (!b) return; e.preventDefault(); b.classList.remove('is-over'); add(e.dataTransfer.files); });
    refresh();
    return { refresh, add, items: () => items, box };
  }

  KK.attachStrip = { mount };
})();
