/* ── 別のタブとの同期 ──
   台帳は全件をメモリに持つため、2 つのタブで開くと、片方の古い内容でもう片方の変更を上書きしてしまう。
   書き込みのたびにほかのタブへ知らせ、知らせを受けたタブは保存先から読み直す。
   画面の状態（開いている設置先など）はタブごとのものなので知らせない。 */
(function () {
  'use strict';
  const KK = window.KK;

  const CHANNEL = 'keisoku-kiki-kanri';
  const LOCAL_META = ['uiState', 'helpChapter'];
  let channel = null;
  let writes = 0; // このタブで書いた回数（読み直しの途中で書いたら、もう一度読む）

  const worthTelling = (ops) => ops.some((o) => o.store !== 'meta' || !LOCAL_META.includes(o.value?.key));

  async function pull() {
    let before;
    do { before = writes; await KK.repo.load(); } while (before !== writes);
    const st = KK.state.get();
    const patch = {};
    if (st.selectedId && !KK.repo.assets.get(st.selectedId)) patch.selectedId = null;
    if (st.locationId !== 'ALL' && !KK.repo.locations.get(st.locationId)) patch.locationId = 'ALL';
    KK.bus.emit('data:changed', { what: 'replace' });
    KK.state.set(patch);
  }

  function start() {
    if (channel || typeof BroadcastChannel === 'undefined') return;
    channel = new BroadcastChannel(CHANNEL);
    const later = KK.util.debounce(() => pull().catch((e) => KK.toast(`別のタブの変更を読み込めませんでした：${e.message}`, { kind: 'danger' })), 60);
    channel.onmessage = later;
    KK.bus.on('db:written', ({ ops }) => { writes++; if (worthTelling(ops)) channel.postMessage('changed'); });
  }

  KK.sync = { start };
})();
