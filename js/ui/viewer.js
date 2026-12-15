/* ── 写真・書類を台帳の中で大きく見る ──
   画面の上に重ねて出す。写真は窓に収まる大きさで、PDF はブラウザの表示機能でその場に出す。
   ← → で前後、Esc で閉じる。ダウンロード・別のタブで開くも付ける。
   items：[{ name, type, blob, kind, date }]（表示の間だけ URL を作り、閉じたら片付ける） */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;

  let st = null; // { items, i, urls, box, back }

  function draw() {
    const x = st.items[st.i];
    const url = st.urls[st.i] || (st.urls[st.i] = URL.createObjectURL(x.blob));
    const n = st.items.length;
    const kind = KK.attach.kindOf(x); const date = KK.attach.dateOf(x);
    st.box.innerHTML = `
      <div class="viewer__bar">
        <span class="tag">${esc(kind)}${kind === KK.attach.CERT && date ? ` ${esc(date)}` : ''}</span>
        <b class="viewer__name" title="${esc(x.name)}">${esc(x.name)}</b>
        <span class="sub">${st.i + 1} / ${n}</span><span class="spacer"></span>
        <a class="btn btn--small" href="${url}" download="${esc(x.name)}" title="ファイルとして保存"><i class="fa-solid fa-download"></i>保存</a>
        <a class="btn btn--small" href="${url}" target="_blank" rel="noopener" title="別のタブで開く（印刷するとき）"><i class="fa-solid fa-up-right-from-square"></i>別のタブ</a>
        <button type="button" class="btn btn--ghost btn--icon viewer__close" data-vclose title="閉じる (Esc)"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="viewer__stage">
        ${n > 1 ? `<button type="button" class="viewer__nav viewer__nav--prev" data-vmove="-1" title="前へ (←)"><i class="fa-solid fa-chevron-left"></i></button>` : ''}
        ${KK.attach.isImage(x) ? `<img class="viewer__img" src="${url}" alt="${esc(x.name)}">`
          : `<iframe class="viewer__pdf" src="${url}" title="${esc(x.name)}"></iframe>`}
        ${n > 1 ? `<button type="button" class="viewer__nav viewer__nav--next" data-vmove="1" title="次へ (→)"><i class="fa-solid fa-chevron-right"></i></button>` : ''}
      </div>`;
    st.box.querySelector('[data-vclose]').focus();
  }

  function move(d) { if (!st || st.items.length < 2) return; st.i = (st.i + d + st.items.length) % st.items.length; draw(); }

  function close() {
    if (!st) return;
    st.box.parentElement.remove();
    st.urls.forEach((u) => u && URL.revokeObjectURL(u));
    const back = st.back; st = null;
    back?.focus?.();
  }

  // Esc・← → は見ている間だけ受け取る（下の画面へは渡さない）
  document.addEventListener('keydown', (e) => {
    if (!st) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); move(e.key === 'ArrowLeft' ? -1 : 1); }
  }, true);

  KK.viewer = {
    open(items, index = 0) {
      if (!items.length) return;
      close();
      const wrap = document.createElement('div');
      wrap.className = 'viewer'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', '写真・書類を見る');
      wrap.innerHTML = '<div class="viewer__box"></div>';
      document.body.appendChild(wrap);
      st = { items, i: Math.max(0, Math.min(index, items.length - 1)), urls: [], box: wrap.querySelector('.viewer__box'), back: document.activeElement };
      wrap.addEventListener('click', (e) => {
        if (e.target === wrap || e.target.closest('[data-vclose]')) close();
        const mv = e.target.closest('[data-vmove]'); if (mv) move(Number(mv.dataset.vmove));
      });
      draw();
    },
    close,
    isOpen: () => !!st
  };
})();
