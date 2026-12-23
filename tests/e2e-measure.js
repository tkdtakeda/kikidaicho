/* ── 校正の測定まわりの確認（本体とは別） ──
   使い方：node tests/e2e-measure.js
   機器ごとの例外・標準器の印・温度・不合格の期限・手での使用停止・Excel・前の版のデータの移し替えを確かめる。
   項目ごとに別のブラウザの保存先を使い、同時に動かす。 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const results = [];
const check = (name, ok, info = '') => results.push({ name, ok: !!ok, info: typeof info === 'string' ? info : JSON.stringify(info) });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-'));

async function openPage(ctx, ...samples) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('画面のエラーが出ていない', false, e.message));
  await page.goto(URL); await page.waitForSelector('body.is-ready');
  await page.evaluate(async (list) => { for (const id of list) await window.KK.sampleService.load(id); }, samples);
  return page;
}
const toasts = (page) => page.locator('.toast__msg').allTextContents().then((t) => t.join(' / '));
const select = (page, no) => page.evaluate((n) => { const a = window.KK.repo.assets.list().find((x) => x.mgmtNo === n); window.KK.state.set({ selectedId: a.id }); return a.id; }, no);
const menu = async (page, label) => { await page.click('[data-more]'); await page.getByText(label, { exact: true }).click(); await page.waitForTimeout(250); };
/** 検査第2ラインの回を開く（サンプルでは途中まで済んでいる） */
const openLine2 = (page) => page.evaluate(() => { const K = window.KK; const l = K.repo.locations.list().find((x) => x.name === '検査第2ライン'); const r = K.calRun.current(l.id); K.calRunUi.open(l.id, { runId: r.id }); return { loc: l.id, run: r.id }; });

const suites = {
  async 機器ごとの例外(ctx) {
    const page = await openPage(ctx, 'calib'); const id = await select(page, 'M-102');
    const of = () => page.evaluate((x) => { const K = window.KK; const s = K.calSpec.of(K.repo.assets.get(x)); return { n: s.items.length, base: s.base.length, own: s.own, spec: s.items.filter((i) => i.own).map((i) => i.spec) }; }, id);
    const first = await of();
    await page.click('[data-spec-own]'); await page.waitForSelector('#calSpecDevWin');
    const box = page.locator('#calSpecDevWin [data-own-spec]').nth(1);
    await box.fill('へん'); await box.press('Tab'); await page.waitForTimeout(150);
    check('例外：読めない合格基準は保存せず、欄の下に理由を出す', (await of()).own === 0 && await page.locator('#calSpecDevWin [data-own-hint] .field-error').count() === 1);
    await box.fill('±0.003'); await box.press('Tab'); await page.waitForTimeout(250);
    await page.locator('#calSpecDevWin [data-own-use]').first().uncheck(); await page.waitForTimeout(250);
    const own = await of();
    check('例外：この機器だけ合格基準を変え、測らない項目を決められる', own.n === first.n - 1 && own.own === 2 && own.spec[0] === '±0.003', own);
    check('例外：同じ型式のほかの機器は変わらない', await page.evaluate(() => { const K = window.KK; return K.calSpec.of(K.repo.assets.list().find((x) => x.mgmtNo === 'M-101')).own; }) === 0);
    await page.waitForTimeout(200); await page.screenshot({ path: path.join(TMP, 'own.png') });
    await page.locator('.toast__undo').last().click(); await page.waitForTimeout(250);
    check('例外：元に戻せる', (await of()).own === 1, await of());
  },

  async 標準器の印(ctx) {
    const page = await openPage(ctx, 'calib');
    const cands = () => page.evaluate(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.mgmtNo === 'S-101'); return K.calRun.stdCandidates({ std: { source: 'measure' } }, K.util.today(), a.id).map((c) => c.label); });
    const before = await cands();
    check('印のある測定機器だけが、標準器の候補に出る', before.length > 0 && before.every((x) => x.endsWith('M-101')), before);
    await select(page, 'M-102'); await menu(page, '標準器として使う');
    check('⋮ で印を付けると候補に出て、詳細に記録の名前が出る', (await cands()).some((x) => x.endsWith('－M-102')) && (await page.locator('.detail').first().textContent()).includes('検査第1ライン－M-102'), await cands());
    // 1 台ずつの記録でも、標準器と測定機器を切り替えて選べる
    await page.evaluate(() => window.KK.calForm.open(window.KK.repo.assets.list().find((x) => x.mgmtNo === 'S-101').id, { purpose: 'periodic' }));
    await page.click('#calForm [data-std-toggle]'); await page.click('#calForm [data-std-from="measure"]');
    const row = page.locator('#calForm .std-row', { hasText: 'M-102' }); await row.locator('input').check();
    check('校正の記録で、測定機器を標準器に選べる', (await page.locator('#calForm .std-picked').textContent()).includes('検査第1ライン－M-102'));
    await page.click('#calForm [data-close-cal]'); await menu(page, '標準器として使うのをやめる');
    check('印を外すと候補から消える', !(await cands()).some((x) => x.endsWith('M-102')));
  },

  async 温度と日またぎ(ctx) {
    const page = await openPage(ctx, 'calib'); const ids = await openLine2(page); await page.waitForSelector('#calRunWin, .floating');
    await page.fill('[data-hdr="temp"]', ''); await page.waitForTimeout(150);
    check('温度が空なら完了できず、温度の欄へ移るボタンが出る', await page.locator('[data-goto-temp]').count() === 1 && await page.locator('[data-done]').isDisabled());
    await page.click('[data-goto-temp]');
    check('押すと温度の欄に移る', await page.evaluate(() => document.activeElement.dataset.hdr) === 'temp');
    check('湿度の欄は出ない', await page.locator('[data-hdr="humid"]').count() === 0);
    await page.fill('[data-hdr="temp"]', '21.5'); await page.waitForTimeout(700);
    const r = await page.evaluate(async ({ run }) => {
      const K = window.KK; const C = K.calRun; const cur = K.repo.calruns.get(run); const a = C.targets(cur.locationId).list.find((x) => cur.entries[x.id]?.status !== 'done');
      const e = C.entryOf(cur, a); const day = (n) => new Date(Date.parse(cur.date) - n * 86400000).toISOString().slice(0, 10);
      K.calSpec.of(a).items.forEach((it) => { const v = e.values[it.id]; v.stds = []; if (it.kind === 'judge') v.mark = 'ok'; else v.values = v.values.map(() => it.nominal); });
      e.date = day(1); e.temp = '19.8';
      const res = await C.complete(run, a.id, e); const now = K.repo.calruns.get(run);
      return { temp: res.event.temp, header: now.header.temp, remark: C.remarks(now).map((x) => x.text).join() };
    }, ids);
    check('別の日に測った機器は、その日の温度が記録と備考に残る', r.temp === '19.8' && r.header === '21.5' && r.remark.includes('（温度 19.8 ℃）'), r);
    await page.evaluate(() => { const K = window.KK; const e = K.repo.assets.list().flatMap((x) => K.trace.calibrations(x)).find((x) => x.temp === '19.8'); const l = K.repo.assets.get(e.assetId).locationId; const o = K.calRun.targets(l).list.find((x) => x.id !== e.assetId); K.calForm.open(o.id, { purpose: 'periodic' }); });
    await page.click('#calForm [data-seg="result"] [data-val="pass"]'); await page.click('#calForm [data-submit]');
    check('1 台ずつの社内校正でも温度は必須', (await page.locator('#calForm .field-error').allTextContents()).some((t) => t.includes('温度を入れてください')));
    await page.click('#calForm [data-seg="calType"] [data-val="external"]');
    check('外部校正では温度を求めない', await page.locator('#calForm [data-field="temp"]').count() === 0);
  },

  async 不合格と期限(ctx) {
    const page = await openPage(ctx, 'calib'); const ids = await openLine2(page);
    const r = await page.evaluate(async ({ run }) => {
      const K = window.KK; const C = K.calRun; const cur = K.repo.calruns.get(run); const a = C.targets(cur.locationId).list.find((x) => cur.entries[x.id]?.status !== 'done');
      const due = () => K.rules.dueDate(K.repo.assets.get(a.id)); const first = due();
      const fill = (mark) => { const e = C.entryOf(K.repo.calruns.get(run), a); e.temp = '20'; K.calSpec.of(a).items.forEach((it) => { const v = e.values[it.id]; v.stds = []; if (it.kind === 'judge') v.mark = mark; else v.values = v.values.map(() => it.nominal); }); return e; };
      await C.complete(run, a.id, fill('ng')); const fail = { due: due(), key: K.rules.status(K.repo.assets.get(a.id)).key };
      await C.complete(run, a.id, fill('ok')); const pass = due();
      await C.complete(run, a.id, fill('ng')); return { first, fail, pass, again: due() };
    }, ids);
    check('ラインの校正：不合格は期限を延ばさず使用停止。合格に直すと延び、不合格に直すと戻る', r.fail.due === r.first && r.fail.key === 'stopped' && r.pass > r.first && r.again === r.first, r);
  },

  async 手で使用停止(ctx) {
    const page = await openPage(ctx, 'calib'); const id = await select(page, 'M-101');
    await menu(page, '使用停止にする（故障など）');
    const s = await page.evaluate((x) => { const K = window.KK; const a = K.repo.assets.get(x); return { key: K.rules.status(a).key, why: K.trace.unusableReason(a, K.util.today()), label: K.calLabel.blocked(a), run: K.calRun.targets(a.locationId).skipped.some((y) => y.asset.id === x) }; }, id);
    check('手で止めた機器は、標準器・ラベル・ラインの校正の対象から外れる', s.key === 'stopped' && s.why === '使用停止中' && s.label === '使用停止' && s.run, s);
    await menu(page, '使用停止を解く');
    check('使用停止を解ける', await page.evaluate((x) => window.KK.repo.assets.get(x).state, id) === 'active');
  },

  async Excel(ctx) {
    const page = await openPage(ctx, 'calib');
    await page.evaluate(() => { const K = window.KK; const r = K.repo.calruns.list().find((x) => x.status === 'done' && K.repo.locations.get(x.locationId).name === '検査第1ライン'); K.reportUi.openForRun(r.id); });
    await page.waitForSelector('#reportWin .rp-page');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#reportWin [data-xlsx]')]);
    const file = path.join(TMP, 'r.xlsx'); await dl.saveAs(file); if (process.env.XLSX_OUT) fs.copyFileSync(file, process.env.XLSX_OUT);
    const bytes = [...fs.readFileSync(file)];
    const x = await page.evaluate(async (b) => {
      const z = await window.KK.zip.open(new Blob([new Uint8Array(b)])); const t = async (n) => (await z.read(n)).text();
      const doc = new DOMParser().parseFromString(await t('xl/worksheets/sheet1.xml'), 'application/xml'); const st = new DOMParser().parseFromString(await t('xl/styles.xml'), 'application/xml');
      return { bad: doc.querySelectorAll('parsererror').length + st.querySelectorAll('parsererror').length, breaks: doc.querySelectorAll('brk').length, text: [...doc.querySelectorAll('t')].map((n) => n.textContent) };
    }, bytes);
    const html = await page.evaluate(() => ({ pages: document.querySelectorAll('#reportWin .rp-page').length, text: [...document.querySelectorAll('#reportWin .rp-page td')].map((n) => n.textContent.trim()).filter(Boolean) }));
    check('Excel は .xlsx で出て、ページの分け方が PDF と同じ', dl.suggestedFilename().endsWith('.xlsx') && !x.bad && x.breaks === html.pages - 1, { name: dl.suggestedFilename(), breaks: x.breaks, pages: html.pages });
    const norm = (l) => l.map((s) => s.replace(/\s+/g, '')).filter(Boolean).join('|');
    check('Excel の文字は、画面の帳票と順番まで同じ', norm(x.text) === norm(html.text), { x: x.text.length, h: html.text.length });
  },

  async 前の版の移し替え(ctx) {
    const page = await openPage(ctx, 'lines');
    const ids = await page.evaluate(async () => {
      const K = window.KK; const g = (n) => K.repo.assets.list().find((x) => x.mgmtNo === n); const a = g('M-001'); const b = g('N-001'); const d = g('D-001'); const m = K.repo.models.get(a.modelId);
      const items = [{ id: 'i1', type: 'value', label: '', nominal: '5', unit: 'mm', lower: '-2', upper: '2', tolUnit: 'µm', times: '3' }, { id: 'i2', type: 'value', label: '測定力', nominal: '', unit: 'N', lower: '5', upper: '10', tolUnit: 'N' },
        { id: 'i3', type: 'value', label: '割合', nominal: '200', unit: 'mm', lower: '', upper: '0.5', tolUnit: '%' }, { id: 'i4', type: 'check', label: '外観', criterion: '傷がないこと' }];
      const ops = [K.repo.put('models', { ...m, calItems: items }), K.repo.put('assets', { ...a, calOverrides: { i1: { lower: '-3', upper: '3' }, i4: { off: true } } }),
        K.repo.put('assets', { ...b, state: 'stopped', lastCalDate: '2026-02-01' }),
        K.repo.put('events', { id: 'o1', assetId: a.id, type: 'calibration', source: 'record', date: a.lastCalDate, createdAt: 'z', purpose: 'periodic', calType: 'internal', result: 'pass', updatesDue: true, temp: '23', standards: [d.id], standardLabels: ['第1加工ライン－D-001'],
          measures: [{ ...items[0], value: ['5.001', '5.000', '4.999'], judge: 'ok', error: '+1 µm' }, { ...items[3], value: 'ok', judge: 'ok' }] }),
        K.repo.put('events', { id: 'o2', assetId: b.id, type: 'calibration', source: 'record', date: '2099-01-01', createdAt: 'z', purpose: 'periodic', calType: 'internal', result: 'fail', updatesDue: false, stateFrom: 'active', stateTo: 'stopped', standards: [] })];
      await K.repo.commit(ops, 'assets'); await K.repo.settings.set('schemaVersion', 10); await K.repo.settings.set('reportTemplates', [{ id: 'x' }]);
      return { a: a.id, b: b.id, d: d.id };
    });
    await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(400);
    const r = await page.evaluate((id) => {
      const K = window.KK; const [a, b, d] = [id.a, id.b, id.d].map((x) => K.repo.assets.get(x)); const s = K.calSpec.of(a); const e = K.repo.events.get('o1');
      return { base: s.base.map((i) => [i.kind, i.spec || i.criteria, i.target || '', i.reps || 0].join(' ')), own: s.items[0].spec, n: s.items.length, m: e.measurements.map((x) => [x.name, x.values.join('/'), x.mark, x.result, x.spec].join(' ')), old: !!e.measures || !!K.repo.models.get(a.modelId).calItems,
        stop: [b.state, K.rules.status(b).key], mark: d.asStandard };
    }, ids);
    check('前の版の合格基準（µm・%・片側・〇×）を今の形に移す', r.base[0] === 'measure ±0.002 error 3' && r.base[1] === 'measure 5～10 value 1' && r.base[2] === 'measure <=1 error 1' && r.base[3].startsWith('judge 傷がないこと') && !r.old, r);
    check('前の版の機器の例外・測定値・標準器の印を移す', r.own === '±0.003' && r.n === 3 && r.m[0] === '5 mm 5.001/5.000/4.999  ok ±0.002' && r.m[1].includes('外観') && r.mark === true, r);
    check('前の版で不合格により止まっていた機器は、記録から決まる使用停止になる', r.stop.join() === 'active,stopped', r.stop);
    check('移せない帳票の様式は知らせる', (await toasts(page)).includes('様式は、形が違うため移せません'), await toasts(page));
  }
};

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  await Promise.all(Object.entries(suites).map(async ([name, run]) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, offline: true });
    ctx.setDefaultTimeout(10000);
    try { await run(ctx); } catch (e) { check(`「${name}」が最後まで動く`, false, e.message.slice(0, 400)); }
    await ctx.close();
  }));
  await browser.close();
  results.forEach((r) => console.log(`${r.ok ? '✔' : '✘'} ${r.name}${!r.ok && r.info ? `  [${r.info}]` : ''}`));
  const ng = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - ng} / ${results.length} 合格`);
  if (process.env.KEEP) console.log(TMP); else fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(ng ? 1 : 0);
})();
