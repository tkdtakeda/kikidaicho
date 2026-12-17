/* ── 選択肢の一覧（項目の小窓の中） ──
   選択肢の型の項目で、選択肢を 1 行 1 つで見せて直す。
   ・名前を直す（使っている型式・機器の値も一緒に変わる）　・↑↓のボタン／Alt+↑↓で並べ替える
   ・使っている数を行に出し、使っている選択肢は削除できない（押すと理由を出す）　・下の欄で Enter を押すと足す
   描き方と操作だけを持ち、保存は呼び出し側の act(op, ...) に任せる（新しい項目の下書きにも、保存済みの項目にも使う）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;

  /**
   * options：選択肢の並び、useOf(o)：使っている数（なければ 0）、blockOf(o)：削除できない理由
   */
  function html(options, { useOf = () => 0, blockOf = () => '', label = '選択肢 <span class="sub">名前を直すと、使っている型式・機器の値も変わります</span>', useTitle = 'この値を使っている型式・機器', addLabel = '選択肢を足す' } = {}) {
    const n = options.length;
    return `<div class="field optl"><label>${label}</label>
      <ol class="optl__list">${options.map((o, i) => {
        const use = useOf(o); const why = blockOf(o);
        return `<li class="optl__row" data-opt="${esc(o)}">
          <input class="input optl__name" data-opt-name value="${esc(o)}" aria-label="選択肢 ${i + 1}" title="Enter で次へ／Alt+↑↓で並べ替え">
          <span class="optl__use sub" title="${esc(useTitle)}">${use ? `${use} 件` : ''}</span>
          <button type="button" class="btn btn--ghost btn--icon" data-opt-move="-1" title="上へ (Alt+↑)"${i === 0 ? ' disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
          <button type="button" class="btn btn--ghost btn--icon" data-opt-move="1" title="下へ (Alt+↓)"${i === n - 1 ? ' disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
          <button type="button" class="btn btn--ghost btn--icon optl__del${why ? ' is-blocked' : ''}" data-opt-del title="${esc(why || '削除')}"${why ? ' aria-disabled="true"' : ''}><i class="fa-solid fa-trash-can"></i></button></li>`;
      }).join('')}</ol>
      ${n ? '' : '<div class="hint">まだ選択肢がありません。下の欄で足してください</div>'}
      <div class="optl__add"><input class="input" data-opt-new placeholder="${esc(addLabel)}（Enter）" aria-label="${esc(addLabel)}" autocomplete="off">
        <button type="button" class="btn btn--small" data-opt-add><i class="fa-solid fa-plus"></i>追加</button></div></div>`;
  }

  /**
   * 操作をつなぐ。act(op, args, focusSel)：op は 'add'|'rename'|'move'|'remove'。
   * focusSel は、描き直したあとにフォーカスを置く欄（続けて打てるように）
   */
  function wire(box, act) {
    const rowOf = (el) => el.closest('[data-opt]');
    const idx = (row) => [...row.parentElement.children].indexOf(row);
    const nameSel = (i) => `.optl__row:nth-child(${i + 1}) [data-opt-name]`;
    const addNew = () => { const inp = box.querySelector('[data-opt-new]'); if (inp?.value.trim()) act('add', [inp.value], '[data-opt-new]'); };
    const move = (row, d) => { const i = idx(row); const to = i + d; if (to < 0 || to >= row.parentElement.children.length) return; act('move', [row.dataset.opt, to], nameSel(to)); };
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (!t.matches('[data-opt-name]')) return;
      e.stopPropagation();
      const row = rowOf(t);
      if (t.value.trim() !== row.dataset.opt) act('rename', [row.dataset.opt, t.value], nameSel(idx(row)));
    });
    box.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-opt-add]')) { addNew(); return; }
      const mv = t.closest('[data-opt-move]'); if (mv) { move(rowOf(mv), Number(mv.dataset.optMove)); return; }
      const del = t.closest('[data-opt-del]');
      if (del) { const row = rowOf(del); act('remove', [row.dataset.opt], row.nextElementSibling ? nameSel(idx(row)) : '[data-opt-new]'); }
    });
    box.addEventListener('keydown', (e) => {
      const t = e.target;
      if (e.isComposing || e.keyCode === 229) return;
      if (t.matches('[data-opt-new]') && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addNew(); return; }
      if (!t.matches('[data-opt-name]')) return;
      const row = rowOf(t);
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); move(row, e.key === 'ArrowUp' ? -1 : 1); return; }
      if (e.key === 'Enter') {
        // 名前が変わっていれば保存し、次の行（最後なら足す欄）へ
        e.preventDefault(); e.stopPropagation();
        const next = row.nextElementSibling ? nameSel(idx(row) + 1) : '[data-opt-new]';
        if (t.value.trim() !== row.dataset.opt) act('rename', [row.dataset.opt, t.value], next);
        else box.querySelector(next)?.focus();
      }
    });
  }

  KK.optionList = { html, wire };
})();
