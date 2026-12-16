/* ── 校正の入力（モック共通のデータと描画） ── 固定データ。本体とは関係しない */
window.MC = (function () {
  const devices = [
    { no: 'M-001', cat: 'マイクロメータ', model: 'SM-25D', st: 'done', date: '2026-12-14', res: 'ok' },
    { no: 'M-002', cat: 'マイクロメータ', model: 'SM-50D', st: 'doing', date: '2026-12-16' },
    { no: 'N-001', cat: 'ノギス', model: 'SC-150D', st: 'todo' },
    { no: 'N-002', cat: 'ノギス', model: 'SC-200D', st: 'todo' },
    { no: 'S-001', cat: 'すきまゲージ', model: 'FG-13', st: 'done', date: '2026-12-15', res: 'ok' },
    { no: 'D-001', cat: 'ダイヤルゲージ', model: 'DG-10', st: 'out', note: '外部校正の機器（対象外）' }
  ];
  const points = [
    { name: '外観', kind: 'ox', v: '〇' },
    { name: '摺動', kind: 'ox', v: '〇' },
    { name: '器差 25.000', nom: '25.000', spec: '±0.002', vals: ['25.001', '25.000', ''], std: 'ブロックゲージ①-25' },
    { name: '器差 30.100', nom: '30.100', spec: '±0.002', vals: ['30.101', '30.103', ''], std: 'ブロックゲージ①-30.1' },
    { name: '器差 35.200', nom: '35.200', spec: '±0.002', vals: ['', '', ''], std: 'ブロックゲージ①-35.2' },
    { name: '器差 50.000', nom: '50.000', spec: '±0.003', vals: ['', '', ''], std: '第1加工ライン－M-010', measure: true },
    { name: 'ゼロ点', kind: 'ox', v: '－' }
  ];
  const st = { done: ['ok', 'fa-circle-check', '完了'], doing: ['warn', 'fa-pen', '入力中'], todo: ['muted', 'fa-circle', '未'], out: ['muted', 'fa-ban', '対象外'] };
  const badge = (d) => `<span class="badge badge--${st[d.st][0]}"><i class="fa-solid ${st[d.st][1]}"></i>${st[d.st][2]}</span>`;
  const judge = (p) => {
    const f = p.vals.filter(Boolean); if (!f.length) return '';
    const tol = Number(p.spec.replace('±', '')); const bad = f.some((v) => Math.abs(Number(v) - Number(p.nom)) > tol + 1e-9);
    return bad ? '<span class="ng"><i class="fa-solid fa-xmark"></i>×</span>' : '<span class="ok"><i class="fa-solid fa-check"></i>〇</span>';
  };
  function table(opt = {}) {
    const reps = opt.reps || 3;
    return `<table class="pts"><thead><tr><th>項目</th><th>基準値</th><th>合格基準</th>${Array.from({ length: reps }, (_, i) => `<th>${i + 1} 回目</th>`).join('')}<th>判定</th><th>標準器</th></tr></thead><tbody>
      ${points.map((p) => p.kind === 'ox'
        ? `<tr><td>${p.name}</td><td></td><td class="sub">〇×で判定</td><td colspan="${reps}"><span class="oxbtn">${['〇', '×', '－'].map((x) => `<b class="${x === p.v ? 'on' : ''}">${x}</b>`).join('')}</span></td><td>${p.v === '－' ? '該当なし' : '<span class="ok">〇</span>'}</td><td></td></tr>`
        : `<tr><td>${p.name}</td><td class="num">${p.nom} mm</td><td>${p.spec}</td>${Array.from({ length: reps }, (_, i) => `<td><input value="${p.vals[i] || ''}"></td>`).join('')}<td>${judge(p)}</td><td><span class="std-chip${p.measure ? ' is-measure' : ''}"><i class="fa-solid ${p.measure ? 'fa-ruler-combined' : 'fa-scale-balanced'}"></i>${p.std}</span></td></tr>`).join('')}
      </tbody></table>`;
  }
  return { devices, points, badge, table };
})();
