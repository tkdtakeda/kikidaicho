/* ── 校正の測定値と合格基準の確認 ──
   使い方：node tests/e2e-measure.js（SHOT=フォルダ で画面を残す） */
const { chromium } = require('playwright');
const path = require('path');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
let ng = 0; let n = 0;
const check = (name, ok, info = '') => { n++; if (!ok) ng++; console.log(`${ok ? '✔' : '✘'} ${name}${!ok ? `  [${typeof info === 'string' ? info : JSON.stringify(info)}]` : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, offline: true })).newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => check('画面のエラーが出ていない', false, e.message));
  const shot = async (name) => { if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, `${name}.png`) }); };
  const toast = async () => (await page.locator('.toast__msg').allTextContents()).pop() || '';
  await page.goto(URL); await page.waitForSelector('body.is-ready');

  // ── 判定（画面なし） ──
  const J = await page.evaluate(() => {
    const M = window.KK.measure; const it = (o) => ({ type: 'value', unit: 'mm', tolUnit: 'µm', nominal: '25', lower: '-2', upper: '2', ...o });
    const j = (o, v) => { const r = M.judge(it(o), v); return `${r.judge}:${r.error}`; };
    return {
      edge: [j({}, '25.002'), j({}, '24.998'), j({}, '25.0021'), j({}, '24.9979')], float: j({ nominal: '0.1', lower: '-0.2', upper: '0.2', tolUnit: 'mm' }, '0.3'),
      full: j({}, '２５．００１'), text: j({}, 'abc'), empty: j({}, ''), one: [j({ nominal: '', lower: '', upper: '3', unit: 'µm' }, '3'), j({ nominal: '', lower: '', upper: '3', unit: 'µm' }, '3.1')],
      pct: [j({ nominal: '-200', tolUnit: '%', lower: '-1', upper: '1' }, '-202'), j({ nominal: '-200', tolUnit: '%', lower: '-1', upper: '1' }, '-202.1')], kn: j({ nominal: '1', unit: 'kN', tolUnit: 'N', lower: '-5', upper: '5' }, '1.006'),
      text2: [M.rangeText(it({})), M.rangeText(it({ lower: '-1' })), M.rangeText(it({ lower: '' })), M.rangeText(it({ nominal: '', lower: '24.9', upper: '25.1', tolUnit: 'mm' }))],
      bad: [M.check(it({ lower: '3' })), M.check(it({ lower: '', upper: '' })), M.check(it({ tolUnit: 'N' })), M.check(it({ tolUnit: '%', nominal: '' })), M.check(it({}))]
    };
  });
  check('mm の読みを µm の許容で判定し、境目ちょうどは合格', J.edge.join() === 'ok:+2 µm,ok:-2 µm,ng:+2.1 µm,ng:-2.1 µm', J.edge);
  check('0.3 − 0.1 が 0.2 になり、計算の誤差で不合格にならない', J.float === 'ok:+0.2 mm', J.float);
  check('全角は受け付け、文字は「数値で」、空は未入力', J.full.startsWith('ok') && J.text === 'bad:' && J.empty === ':', J);
  check('基準値なし・上限だけでも判定できる', J.one.join() === 'ok:,ng:', J.one);
  check('負の基準値の % と、kN・N の換算が正しい', J.pct[0].startsWith('ok') && J.pct[1].startsWith('ng') && J.kn === 'ng:+6 N', J);
  check('合格範囲の書き方', J.text2.join('|') === '±2 µm|-1〜+2 µm|+2 µm 以下|24.9〜25.1 mm', J.text2);
  check('矛盾した基準は理由を言って止める', J.bad.slice(0, 4).every(Boolean) && !J.bad[4], J.bad);

  // ── 項目を決める ──
  await page.evaluate(async () => { await window.KK.sampleService.load('lines'); await window.KK.sampleService.load('standards'); });
  const ids = await page.evaluate(() => {
    const K = window.KK; const f = (line, no) => K.repo.assets.list().find((a) => a.mgmtNo === no && a.state === 'active' && K.repo.locations.get(a.locationId)?.name === line);
    return { cal: f('組立ライン', 'N-001').id, mic: f('第1加工ライン', 'M-002').id, dial: f('第1加工ライン', 'D-001').id, micro3: f('組立ライン', 'M-001').id };
  });
  const select = (id) => page.evaluate((x) => { window.KK.state.set({ selectedId: x }); }, id);
  await select(ids.cal);
  await page.click('.detail__body [data-calspec]');
  await page.waitForSelector('#calSpec');
  check('基準のない機器の詳細から、型式の基準を決める窓が開く', (await page.textContent('#calSpec .floating__head')).includes('SC-150D'));
  await page.click('#calSpec [data-add="value"]');
  await page.fill('#calSpec [data-k="nominal"]', '50'); await page.selectOption('#calSpec [data-k="tolUnit"]', { label: 'mm' });
  await page.fill('#calSpec [data-k="upper"]', '0.02'); await page.keyboard.press('Tab');
  check('上限を入れると、下限に − の同じ値が入る', await page.inputValue('#calSpec [data-k="lower"]') === '-0.02');
  await page.focus('#calSpec [data-k="nominal"]');
  const paste = (t) => page.evaluate((x) => { const dt = new DataTransfer(); dt.setData('text/plain', x); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, t);
  await paste('50\r\n100\r\n150\r\n');
  check('Excel の列を貼ると行が足りない分は増え、単位と許容は前の行と同じ', await page.locator('#calSpec tr[data-row]').count() === 3 && await page.locator('#calSpec [data-k="upper"]').last().inputValue() === '0.02');
  await page.click('#calSpec [data-add="check"]');
  await page.click('#calSpec [data-submit]');
  check('名前のない〇×の行は、理由を出して保存しない', (await page.textContent('#calSpec')).includes('項目名を入れてください'));
  await page.locator('#calSpec tr[data-row]').last().locator('[data-k="label"]').fill('外観'); await page.locator('#calSpec tr[data-row]').last().locator('[data-k="criterion"]').fill('傷がないこと');
  await shot('m1-spec');
  await page.click('#calSpec [data-submit]'); await page.waitForSelector('#calSpec', { state: 'detached' });
  const inherit = await page.evaluate((id) => { const K = window.KK; const a = K.repo.assets.get(id); return [K.measure.itemsFor(a).length, K.repo.assets.list().filter((x) => x.modelId === a.modelId && K.measure.itemsFor(x).length === 4).length]; }, ids.cal);
  check('同じ型式の機器すべてに同じ項目が効く', inherit[0] === 4 && inherit[1] > 1, inherit);

  // ── 機器の例外 ──
  await page.click('.detail__body [data-calspec^="asset:"]'); await page.waitForSelector('#calSpec [data-ov]');
  await page.locator('#calSpec [data-use]').nth(2).click();
  await page.locator('#calSpec [data-ov="upper"]').first().fill('0.05'); await page.locator('#calSpec [data-ov="lower"]').first().fill('-0.05');
  await shot('m2-override');
  await page.click('#calSpec [data-submit]'); await page.waitForSelector('#calSpec', { state: 'detached' });
  const ov = await page.evaluate((id) => { const K = window.KK; const l = K.measure.itemsFor(K.repo.assets.get(id)); return [l.length, K.measure.rangeText(l[0]), K.measure.rangeText(l[1])].join('|'); }, ids.cal);
  check('この機器だけ、範囲を変え・項目を外せる', ov === '3|±0.05 mm|±0.02 mm', ov);

  // ── 測定値の入力 ──
  await page.evaluate((id) => window.KK.calForm.open(id), ids.cal); await page.waitForSelector('#calForm [data-m-in]');
  await page.waitForTimeout(100);
  check('項目のある社内校正の機器は、定期校正で開き、最初に温度を入れられる', await page.evaluate(() => document.activeElement.matches('[data-field="temp"]') && document.querySelector('#calForm [data-seg="purpose"] [aria-pressed="true"]').dataset.val === 'periodic'));
  const pressed = () => page.locator('#calForm [data-seg="result"] [aria-pressed="true"]').getAttribute('data-val').catch(() => '');
  await page.click('#calForm [data-submit]'); check('温度がないと記録しない', (await page.textContent('#calForm')).includes('温度を入れてください'));
  await page.fill('#calForm [data-field="temp"]', '23.5'); await page.locator('#calForm [data-m-in]').first().focus();
  await page.keyboard.type('50.04'); await page.keyboard.press('Enter'); await page.keyboard.type('100.03');
  check('不合格の項目があると全体が不合格になり、合格は押せない', await pressed() === 'fail' && await page.locator('#calForm [data-seg="result"] [data-val="pass"]').isDisabled());
  await shot('m3-fail');
  await page.keyboard.press('Control+A'); await page.keyboard.type('100.01'); await page.keyboard.press('Enter');
  check('不合格を直すと、残りがある間は合否を決めない', await page.locator('#calForm [data-seg="result"] [aria-pressed="true"]').count() === 0);
  await page.click('#calForm [data-submit]'); await page.waitForTimeout(200);
  check('未入力があると、記録せず理由を出す', (await page.textContent('#calForm')).includes('未入力が 1 項目'));
  await page.keyboard.press('1');
  check('〇×は 1 で〇。すべて合格なら全体が合格になる', await pressed() === 'pass' && (await page.textContent('#calForm [data-m-sum]')).includes('3 項目すべて合格'));
  await page.click('#calForm [data-seg="result"] [data-val="fail"]');
  check('測定値が合格でも、作業者が不合格にできる', await pressed() === 'fail');
  await page.click('#calForm [data-seg="result"] [data-val="pass"]');

  // ── 標準器 ──
  await page.click('#calForm [data-std-toggle]');
  const late = page.locator('#calForm .std-row.is-disabled', { hasText: '期限切れ' });
  check('期限切れの標準器は選べず、理由が出る', await late.count() > 0 && await late.first().locator('input').isDisabled());
  await page.click('#calForm [data-std-from="measure"]');
  check('測定機器から選べるのは印を付けたものだけで、「ライン名－管理番号」で出る', await page.locator('#calForm .std-row').count() === 1 && (await page.textContent('#calForm .std-row')).includes('第1加工ライン－D-001'), await page.locator('#calForm .std-row').allTextContents());
  await page.click(`#calForm [data-std-pick="${ids.dial}"]`);
  await shot('m4-std');
  const bad = await page.evaluate(({ cal, dial }) => { const K = window.KK; const a = K.repo.assets.get(cal); const d = K.repo.assets.get(dial); return K.trace.unusable([d.id], '2031-01-01', true) + '|' + K.trace.unusable([d.id], '2031-01-01'); }, ids);
  check('期限は今日でなく校正日で判定する（台帳への過去の入力では止めない）', /期限切れ/.test(bad.split('|')[0]) && !bad.split('|')[1], bad);
  await page.click('#calForm [data-submit]'); await page.waitForSelector('#calForm', { state: 'detached' });
  const ev = await page.evaluate((id) => { const K = window.KK; const e = K.trace.calibrations(K.repo.assets.get(id))[0]; return { r: e.result, m: e.measures?.map((x) => `${x.value}/${x.judge}/${x.upper || ''}`), s: e.standardLabels }; }, ids.cal);
  check('測定値・判定・その時点の基準・標準器の名前が記録に残る', ev.r === 'pass' && ev.m.join() === '50.04/ok/0.05,100.01/ok/0.02,ok/ok/' && JSON.stringify(ev.s).includes('第1加工ライン－D-001'), ev);
  await page.locator('.detail__body .mrec summary').first().click(); await page.locator('.detail__body .mrec').first().scrollIntoViewIfNeeded(); await shot('m5-history');

  // ── 記録は基準を変えても変わらない・編集で消えない ──
  const keep = await page.evaluate(async (id) => {
    const K = window.KK; const a = K.repo.assets.get(id); const m = K.repo.models.get(a.modelId);
    await K.measure.saveItems('model', m.id, m.calItems.map((x) => (x.type === 'value' ? { ...x, lower: '0', upper: '0' } : x)));
    return K.trace.calibrations(K.repo.assets.get(id))[0].measures[1].judge;
  }, ids.cal);
  check('あとで基準を変えても、過去の合否は変わらない', keep === 'ok');
  await page.evaluate((id) => window.KK.assetForm.open(id), ids.dial).catch(() => {});
  if (!await page.locator('#assetForm').count()) { await select(ids.dial); await page.click('.detail [data-edit]'); }
  await page.fill('#assetForm textarea', '編集の確認'); await page.click('#assetForm [data-submit]'); await page.waitForTimeout(400);
  check('登録の窓で編集しても、「標準器として使う」が残る', await page.evaluate((id) => { const a = window.KK.repo.assets.get(id); return a.asStandard === true && a.note === '編集の確認'; }, ids.dial));

  // ── 不合格の記録・開いたまま基準を変える ──
  await page.evaluate((id) => window.KK.calForm.open(id), ids.mic); await page.waitForSelector('#calForm [data-m-in]');
  await page.fill('#calForm [data-field="temp"]', '22'); await page.locator('#calForm input[data-m-in]').first().fill('25.001');
  await page.evaluate(async (id) => { const K = window.KK; const m = K.repo.models.get(K.repo.assets.get(id).modelId); await K.measure.saveItems('model', m.id, m.calItems.slice(0, 2)); }, ids.mic);
  await page.waitForTimeout(200);
  check('記録の途中で基準を変えても、入れた値は残る', await page.locator('#calForm input[data-m-in]').count() === 2 && await page.locator('#calForm input[data-m-in]').first().inputValue() === '25.001');
  await page.locator('#calForm input[data-m-in]').nth(1).fill('30.009'); await page.click('#calForm [data-submit]'); await page.waitForSelector('#calForm', { state: 'detached' });
  check('不合格の記録で、機器が使用停止になる', await page.evaluate((id) => window.KK.repo.assets.get(id).state, ids.mic) === 'stopped', await toast());

  // ── 繰り返し測定・続けて記録 ──
  const rep = await page.evaluate(async ({ cal }) => {
    const K = window.KK; const a = K.repo.assets.get(cal); const m = K.repo.models.get(a.modelId);
    const base = { type: 'value', label: '', unit: 'mm', lower: '-0.02', upper: '0.02', tolUnit: 'mm' };
    await K.measure.saveItems('model', m.id, [{ ...base, id: 'r1', nominal: '50', times: '3' }, { ...base, id: 'r2', nominal: '100' }]);
    const b = K.repo.assets.list().find((x) => x.modelId === a.modelId && x.id !== a.id && x.state === 'active' && K.calRecord.queue(x, K.util.today()).length);
    await K.calForm.open(b.id); return { id: b.id, no: b.mgmtNo, next: K.calRecord.queue(b, K.util.today())[0].id, j: K.measure.judge({ ...base, nominal: '50', times: '3' }, ['50.01', '49.97', '50']) };
  }, ids);
  check('繰り返しは平均せず、1 つでも外れたら不合格。誤差はいちばん外れた読み', rep.j.judge === 'ng' && rep.j.error === '-0.03 mm', rep.j);
  await page.waitForSelector('#calForm [data-r="2"]');
  await page.fill('#calForm [data-field="temp"]', '21.5'); await page.keyboard.press('Enter');
  await page.locator('#calForm [data-m-in]').first().focus();
  await page.keyboard.type('50.01'); await page.keyboard.press('Enter'); await page.keyboard.type('50.03'); await page.keyboard.press('Enter');
  check('回数分の欄を Enter で進み、外れた読みだけに印が付く', await page.locator('#calForm [data-rj="ng"]').count() === 1 && await page.locator('#calForm [data-r="1"]').getAttribute('data-rj') === 'ng');
  await page.keyboard.type('50'); await page.locator('#calForm [data-r="1"]').fill('50.02'); await page.locator('#calForm tr[data-m="r2"] [data-m-in]').fill('100');
  await shot('m7-repeat');
  await page.click('#calForm [data-submit-next]'); await page.waitForFunction((id) => window.KK.state.get().selectedId === id, rep.next); await page.waitForTimeout(100);
  check('「記録して次へ」で同じラインの次の機器が開き、温度と日付を引き継ぐ', await page.inputValue('#calForm [data-field="temp"]') === '21.5' && await page.locator('#calForm').count() === 1);
  const er = await page.evaluate((id) => { const e = window.KK.trace.calibrations(window.KK.repo.assets.get(id))[0]; return [e.temp, JSON.stringify(e.measures[0].value), e.result]; }, rep.id);
  check('温度と全部の読みが記録に残る', er.join('|') === '21.5|["50.01","50.02","50.00"]|pass', er);
  await page.evaluate((id) => window.KK.calForm.open(id), rep.next); await page.waitForTimeout(100);
  check('同じ日に入れた温度は、勝手に入れず候補として出す', await page.inputValue('#calForm [data-field="temp"]') === '' && (await page.textContent('#calForm [data-temp-hint]')).includes('21.5 ℃ を使う'));
  await page.click('#calForm [data-close]');

  // ── 型式の表・サンプル・後片付け ──
  await page.evaluate(() => window.KK.setupUi.open({ categoryId: 'cat-micro' })); await page.waitForSelector('#setupWin .mgrid');
  check('型式の表に、校正の基準の項目数が出る', /[28] 項目/.test(await page.textContent('#setupWin .mgrid')));
  await shot('m6-setup');
  const rec = await page.evaluate((id) => window.KK.trace.calibrations(window.KK.repo.assets.get(id))[0].measures?.length, ids.micro3);
  check('サンプルに測定値の入った記録がある', rec === 8, String(rec));
  const left = await page.evaluate(async () => { const K = window.KK; await K.sampleService.clear(); return K.repo.assets.list().length + K.repo.models.list().length; });
  check('サンプルだけのクリアで、基準も一緒に消える', left === 0, String(left));

  await browser.close();
  console.log(`\n${n - ng} / ${n} 合格`); process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(`途中で止まりました：${e.message.slice(0, 600)}`); process.exit(1); });
