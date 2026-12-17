/* ── 写真・書類の種類を直す（小さな窓） ──
   選択肢の一覧（KK.optionList）を使い、名前を変える・並べ替える・消す・足すを 1 か所でできるようにする。
   名前を変えると、その種類の写真・書類も一緒に変わる。使っている種類と、仕組みで使う種類（外観写真・校正証明書・その他）は消せない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const A = () => KK.attach;

  let win = null;
  let unsub = null;

  function render(focusSel) {
    const box = win.querySelector('.floating__body');
    box.innerHTML = `${KK.optionList.html(A().kinds(), { useOf: (k) => A().kindUsage(k), blockOf: (k) => A().removeBlock(k), label: '種類 <span class="sub">名前を直すと、その種類の写真・書類も一緒に変わります</span>', useTitle: 'この種類の写真・書類の数', addLabel: '種類を足す' })}
      <div class="hint"><i class="fa-solid fa-lock"></i> 外観写真・校正証明書・その他 は仕組みで使うため、名前を変えたり消したりできません。</div>`;
    // 仕組みで使う種類は名前の欄を読み取りだけにする（押しても変わらないことを見て分かるように）
    box.querySelectorAll('[data-opt]').forEach((row) => {
      const why = A().fixedReason(row.dataset.opt);
      if (why) { const inp = row.querySelector('[data-opt-name]'); inp.readOnly = true; inp.title = why; inp.classList.add('is-fixed'); }
    });
    if (focusSel) box.querySelector(focusSel)?.focus();
  }

  async function act(op, args, focusSel) {
    try {
      if (op === 'add') { const v = await A().addKind(args[0]); KK.toast(`種類「${v}」を足しました`, { kind: 'ok' }); }
      if (op === 'rename') {
        const [from, to] = args; const n = A().kindUsage(from);
        // Enter で変えたあと、描き直しで欄を離れたときの change でもう一度来るので、変え済みなら何もしない
        if (!A().kinds().includes(from) || String(to).trim() === from) { if (win) render(focusSel); return; }
        const undo = await A().renameKind(from, to);
        KK.toast(`種類「${from}」を「${String(to).trim()}」にしました${n ? `（写真・書類 ${n} 件も変えました）` : ''}`, { undo });
      }
      if (op === 'move') await A().moveKind(args[0], args[1]);
      if (op === 'remove') { const undo = await A().removeKind(args[0]); KK.toast(`種類「${args[0]}」を消しました`, { kind: 'warn', undo }); }
    } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
    if (win) render(focusSel);
  }

  function open() {
    if (win) { render(); KK.flash(win); return; }
    win = KK.floating({ id: 'attachKindsWin', title: '写真・書類の種類', icon: 'fa-tags', width: 460, body: '',
      foot: '<span class="sub foot__hint">Enter で次へ／Alt+↑↓で並べ替え。すぐ保存します</span><button type="button" class="btn" data-x>閉じる</button>',
      onClose: () => { win = null; if (unsub) unsub(); unsub = null; } });
    KK.optionList.wire(win.querySelector('.floating__body'), act);
    win.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) win.close(); });
    unsub = KK.bus.on('data:changed', () => { if (win && !win.contains(document.activeElement)) render(); });
    render('[data-opt-new]');
  }

  KK.attachKindsUi = { open };
})();
