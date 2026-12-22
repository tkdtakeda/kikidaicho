/* ── 帳票の窓 ──
   左：この回に校正した機器（まだの機器は「校正を記録」へ）／中央：できあがりの紙／右：レイアウトの編集（押したときだけ）。
   ラインと校正の回を選べば、あとはそのまま印刷・Excel にできる。見えているものが、そのまま出る。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const D = () => KK.reportData; const T = () => KK.reportTemplates;

  let win = null; let st = null; let ed = null;
  const $ = (s) => win.querySelector(s);
  const show = (d) => KK.dateFmt.format(d, { dateFmt: 'YYYY/M/D' });

  // ── ひな形の変更（自動で保存・元に戻す） ──
  const template = () => st.all.find((t) => t.id === st.tid) || st.all[0];
  const persist = KK.util.debounce((all) => T().save(all).catch((e) => KK.toast(`帳票を保存できませんでした：${e.message}`, { kind: 'danger' })), 300);
  /** 同じ欄を続けて打っている間（same が同じ）は、1 回分として戻せるようにする */
  function change(fn, same) {
    if (!same || st.same !== same) { st.undo.push(JSON.stringify([st.all, st.tid])); if (st.undo.length > 100) st.undo.shift(); }
    st.same = same || null; st.redo = [];
    fn(); persist(st.all); drawPaper(); drawBar();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify([st.all, st.tid])); [st.all, st.tid] = JSON.parse(from.pop()); st.same = null;
    if (!template().blocks.some((b) => b.id === st.sel)) st.sel = '';
    persist(st.all); draw();
  }

  // ── データ ──
  function locationOptions() {
    const out = []; const walk = (id, depth) => KK.repo.locations.children(id).forEach((l) => { if (l.id !== KK.storage.ID) { out.push(`<option value="${esc(l.id)}"${l.id === st.loc ? ' selected' : ''}>${'　'.repeat(depth)}${esc(l.name)}</option>`); walk(l.id, depth + 1); } });
    walk(null, 0); return out.join('');
  }
  /** 開いたときの設置先：いま見ているライン。全体を見ていれば、いちばん最近校正したライン */
  function firstLocation() {
    const cur = KK.state.get().locationId; if (cur !== 'ALL' && cur !== KK.storage.ID) return cur;
    const all = KK.repo.locations.list().filter((l) => l.id !== KK.storage.ID);
    const leaf = all.filter((l) => !KK.repo.locations.children(l.id).length).map((l) => [l.id, D().rounds(l.id)[0]?.to || '']).sort((a, b) => b[1].localeCompare(a[1]));
    return leaf[0]?.[0] || all[0]?.id || '';
  }
  function setLocation(id) { st.loc = id; st.rounds = id ? D().rounds(id) : []; setRound(0); }
  function setRound(i) { st.round = i; const r = st.rounds[i]; if (r) { st.from = r.from; st.to = r.to; } st.off = new Set(); }
  function collect() {
    st.found = st.loc && st.from && st.to ? D().candidates(st.loc, st.from, st.to) : { done: [], missing: [] };
    st.data = D().build(st.loc, st.found.done.filter((x) => !st.off.has(x.asset.id)));
  }

  // ── 描く ──
  function drawTop() {
    const custom = st.round === 'custom';
    $('[data-top]').innerHTML = `<label class="rw-pick">設置先<select class="input" data-loc>${locationOptions()}</select></label>
      <label class="rw-pick">校正の回<select class="input" data-round>${st.rounds.map((r, i) => `<option value="${i}"${i === st.round ? ' selected' : ''}>${r.from === r.to ? show(r.to) : `${show(r.from)} 〜 ${show(r.to)}`}（${r.count} 台）${i ? '' : '・最新'}</option>`).join('')}${st.rounds.length ? '' : '<option value="">記録がありません</option>'}<option value="custom"${custom ? ' selected' : ''}>期間を決める…</option></select></label>
      ${custom ? `<span class="rw-range">${KK.dateInputHtml('from', st.from)}<span>〜</span>${KK.dateInputHtml('to', st.to)}</span>` : ''}
      <span class="spacer"></span>
      <label class="rw-pick">帳票<select class="input" data-tpl>${st.all.map((t) => `<option value="${esc(t.id)}"${t.id === template().id ? ' selected' : ''}>${esc(t.name || '（名前なし）')}</option>`).join('')}</select></label>
      <button type="button" class="btn btn--ghost btn--icon" data-tmore title="帳票を足す・複製・削除"><i class="fa-solid fa-ellipsis-vertical"></i></button>`;
  }
  function drawBar() {
    $('[data-edit]').setAttribute('aria-pressed', st.edit); $('[data-edit]').classList.toggle('is-on', st.edit);
    $('[data-undo]').hidden = $('[data-redo]').hidden = !st.edit;
    $('[data-undo]').disabled = !st.undo.length; $('[data-redo]').disabled = !st.redo.length;
    const none = !st.data.rows.length; ['print', 'xlsx'].forEach((k) => { const b = $(`[data-${k}]`); b.disabled = none; b.title = none ? '載せる機器がありません' : ''; });
    const o = $('[data-tpl]').selectedOptions[0]; if (o) o.textContent = template().name || '（名前なし）';
  }
  function drawList() {
    const { done, missing } = st.found;
    const row = ({ asset, event }) => `<label class="rw-item"><input type="checkbox" data-on="${esc(asset.id)}" ${st.off.has(asset.id) ? '' : 'checked'}><span class="rw-item__n"><b>${esc(KK.rules.identity(asset))}</b> <span class="sub">${esc(KK.rules.category(asset).name)}</span></span><span class="sub">${show(event.date).slice(5)}</span>${event.result === 'fail' ? '<i class="fa-solid fa-circle-xmark is-ng" title="不合格"></i>' : '<i class="fa-solid fa-circle-check is-ok" title="合格"></i>'}</label>`;
    $('[data-list]').innerHTML = `${missing.length ? `<details class="rw-miss" ${missing.length <= 6 ? 'open' : ''}><summary><i class="fa-solid fa-triangle-exclamation"></i>まだの機器 ${missing.length} 台</summary>${missing.map((a) => `<button type="button" class="rw-item" data-record="${esc(a.id)}" title="校正を記録する"><span class="rw-item__n"><b>${esc(KK.rules.identity(a) || '（番号なし）')}</b> <span class="sub">${esc(KK.rules.category(a).name)}</span></span><i class="fa-solid fa-pen"></i></button>`).join('')}</details>` : done.length ? '<div class="rw-all"><i class="fa-solid fa-circle-check"></i>全部の機器の記録があります</div>' : ''}
      <div class="re-label">載せる機器（${done.length - st.off.size} 台）</div>${done.map(row).join('') || '<p class="sub">この期間の校正の記録がありません</p>'}`;
  }
  function drawPaper() {
    collect();
    const host = $('[data-paper]'); const at = host.scrollTop; const l = KK.reportPaper.layout(template(), st.data); st.layout = l;
    const room = host.clientWidth - 40; const w = l.size.w * 96 / 25.4;
    host.innerHTML = `<div class="rw-pages${st.edit ? ' is-edit' : ''}" style="zoom:${Math.min(1.25, room / w).toFixed(3)}">${KK.reportPaper.pagesHtml(l)}</div>`;
    host.scrollTop = at; mark();
    const warn = $('[data-warn]'); warn.hidden = !l.unknown.length;
    warn.innerHTML = l.unknown.length ? `<i class="fa-solid fa-triangle-exclamation"></i>値の分からない項目があります：${l.unknown.map(esc).join('、')}（名前が違うか、この場所では使えません。このまま出すと、文字のまま出ます）` : '';
  }
  const mark = () => win.querySelectorAll('[data-paper] [data-block]').forEach((r) => r.classList.toggle('is-sel', st.edit && r.dataset.block === st.sel));
  function select(id, focus) { st.sel = id; st.same = null; mark(); ed.draw(focus ? '.re-form [data-scope]' : ''); if (id) win.querySelector(`[data-paper] [data-block="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }); }
  function draw() {
    collect(); drawTop(); drawList();
    $('[data-side]').hidden = !st.edit; drawPaper(); if (st.edit) ed.draw(); drawBar();
  }

  // ── 出力 ──
  const fileTitle = () => [template().name, st.data.name, st.data.date].filter(Boolean).join('_').replace(/[\\/:*?"<>|]/g, ' ');
  async function toExcel() {
    try {
      const blob = await KK.xlsx.build(st.layout, { name: st.data.name || template().name });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${fileTitle()}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      KK.toast(`Excel に書き出しました：${a.download}`);
    } catch (e) { KK.toast(`Excel に書き出せませんでした：${e.message}`, { kind: 'danger' }); }
  }
  function moreMenu(anchor) {
    const add = (t, label) => { change(() => { st.all.push(t); st.tid = t.id; }); st.sel = ''; st.edit = true; draw(); KK.toast(`「${t.name}」を${label}。右で中身を変えられます`); };
    const names = new Set(st.all.map((t) => t.name)); const unique = (n) => { let x = n; for (let i = 2; names.has(x); i++) x = `${n} ${i}`; return x; };
    KK.menu(anchor, [
      ...T().samples.map((s) => ({ icon: 'fa-plus', label: `足す：${s.label}`, run: () => { const t = s.make(); t.name = unique(t.name); add(t, '足しました'); } })),
      { sep: true },
      { icon: 'fa-copy', label: 'この帳票を複製する', run: () => { const t = JSON.parse(JSON.stringify(template())); t.id = KK.util.uid('rt'); t.name = unique(`${t.name} の写し`); add(t, '作りました'); } },
      { icon: 'fa-trash-can', label: 'この帳票を削除する', danger: true, disabled: st.all.length < 2, reason: '最後の 1 つは消せません',
        run: () => { const t = template(); change(() => { st.all = st.all.filter((x) => x !== t); st.tid = st.all[0].id; }); st.sel = ''; draw(); const mine = st; KK.toast(`「${t.name}」を削除しました`, { kind: 'warn', undo: () => { if (win && st === mine) step(st.undo, st.redo); else return T().save([...T().list(), t]); } }); } }
    ]);
  }

  function wire() {
    win.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-loc]')) { setLocation(t.value); draw(); }
      else if (t.matches('[data-round]')) { if (t.value === 'custom') { st.round = 'custom'; draw(); win.querySelector('[data-field="from"] input')?.focus(); } else { setRound(Number(t.value) || 0); draw(); } }
      else if (t.matches('[data-tpl]')) { st.tid = t.value; st.sel = ''; st.same = null; draw(); KK.repo.settings.set('reportLast', st.tid).catch(() => {}); }
      else if (t.matches('[data-on]')) { if (t.checked) st.off.delete(t.dataset.on); else st.off.add(t.dataset.on); drawPaper(); drawBar(); $('[data-list] .re-label').textContent = `載せる機器（${st.data.rows.length} 台）`; }
    });
    win.addEventListener('input', (e) => {
      const d = e.target.closest('.rw-range [data-date]'); if (!d) return;
      const v = KK.readDateInput(d); if (KK.util.isValidDate(v)) { st[d.dataset.field] = v; collect(); drawList(); drawPaper(); drawBar(); }
    });
    win.addEventListener('click', (e) => {
      const q = (s) => e.target.closest(s);
      if (q('[data-print]')) KK.reportPaper.print(st.layout, fileTitle());
      else if (q('[data-xlsx]')) toExcel();
      else if (q('[data-edit]')) { st.edit = !st.edit; st.sel = ''; draw(); }
      else if (q('[data-undo]')) step(st.undo, st.redo); else if (q('[data-redo]')) step(st.redo, st.undo);
      else if (q('[data-tmore]')) moreMenu(q('[data-tmore]'));
      else if (q('[data-record]')) KK.calForm.open(q('[data-record]').dataset.record, { purpose: 'periodic' });
      else if (st.edit && q('[data-paper]')) { const b = q('[data-block]'); if (b) { st.sel = b.dataset.block; st.same = null; mark(); ed.focusPart(q('[data-part]')?.dataset.part ?? ''); } else select(''); }
    });
    win.addEventListener('keydown', (e) => {
      if (!st.edit || !(e.ctrlKey || e.metaKey)) return; const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) step(st.redo, st.undo); else step(st.undo, st.redo); }
    });
    KK.wireFormAssist(win);
    st.resize = KK.util.debounce(() => { if (win) drawPaper(); }, 150); window.addEventListener('resize', st.resize);
  }

  function open({ locationId } = {}) {
    if (win) { if (locationId) { setLocation(locationId); draw(); } return; }
    st = { all: JSON.parse(JSON.stringify(T().list())), tid: KK.repo.settings.get('reportLast', ''), sel: '', edit: false, undo: [], redo: [], same: null, off: new Set(), rounds: [], round: 0, from: '', to: '' };
    win = KK.floating({ id: 'reportWin', title: '帳票', icon: 'fa-file-lines', width: window.innerWidth - 32,
      body: `<div class="rw"><div class="rw__top" data-top></div><div class="rw__list" data-list></div><div class="rw__mid"><div class="notice notice--warn" data-warn hidden></div><div class="rw__paper" data-paper></div></div><aside class="rw__side" data-side hidden></aside></div>`,
      foot: `<button type="button" class="btn" data-edit aria-pressed="false"><i class="fa-solid fa-pen-ruler"></i>レイアウトを編集</button><button type="button" class="btn btn--ghost btn--icon" data-undo title="元に戻す（Ctrl+Z）"><i class="fa-solid fa-rotate-left"></i></button><button type="button" class="btn btn--ghost btn--icon" data-redo title="やり直す（Ctrl+Y）"><i class="fa-solid fa-rotate-right"></i></button>
        <span class="spacer"></span><button type="button" class="btn" data-xlsx><i class="fa-solid fa-file-excel"></i>Excel に書き出す</button><button type="button" class="btn btn--primary" data-print><i class="fa-solid fa-print"></i>印刷・PDF</button>`,
      onClose: () => { window.removeEventListener('resize', st.resize); win = null; } });
    win.classList.add('floating--fill'); win.style.left = '16px'; win.style.right = 'auto';
    ed = KK.reportEditor.mount($('[data-side]'), { template, data: () => st.data, selected: () => st.sel, select, change });
    wire(); setLocation(locationId || firstLocation()); draw();
  }

  // 開いたまま校正を記録したら、載せる機器を読み直す
  KK.bus.on('data:changed', ({ what }) => {
    if (!win) return;
    if (what === 'replace') { st.all = JSON.parse(JSON.stringify(T().list())); st.undo = []; st.redo = []; st.sel = ''; if (st.edit) ed.draw(); if (!KK.repo.locations.get(st.loc)) { setLocation(firstLocation()); draw(); return; } }
    const now = D().rounds(st.loc); const keep = st.round; st.rounds = now;
    if (keep !== 'custom') { const r = now.findIndex((x) => x.from <= st.to && x.to >= st.from); const off = st.off; setRound(Math.max(r, 0)); st.off = off; }
    collect(); drawTop(); drawList(); drawPaper(); drawBar();
  });

  KK.reportUi = { open };
})();
