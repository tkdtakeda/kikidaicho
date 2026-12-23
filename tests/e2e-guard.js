/* ── 守りの確認（本体とは別） ──
   使い方：node tests/e2e-guard.js
   台帳のデータが失われる・誤った状態になる経路だけを確かめる。項目ごとに別のブラウザの保存先を使い、同時に動かす。 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const results = [];
const check = (name, ok, info = '') => results.push({ name, ok: !!ok, info: typeof info === 'string' ? info : JSON.stringify(info) });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-'));

async function openPage(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('画面のエラーが出ていない', false, e.message));
  await page.goto(URL); await page.waitForSelector('body.is-ready');
  return page;
}
const toasts = (page) => page.locator('.toast__msg').allTextContents().then((t) => t.join(' / '));
const load = (page, ...ids) => page.evaluate(async (list) => { for (const id of list) await window.KK.sampleService.load(id); }, ids);

const suites = {
  async バックアップ(ctx) {
    const page = await openPage(ctx);
    await load(page, 'lines', 'standards');
    await page.evaluate(async () => {
      const K = window.KK; const a = K.repo.assets.list()[0];
      await K.attach.addKind('点検記録');
      await K.repo.settings.set('companyFields', [{ key: 'cf1', label: '登録番号', type: 'text' }]);
      const f = (t) => new File([t], '同じ/名前.png', { type: 'image/png' });
      await K.repo.attachments.add(K.attach.make(a, f('one'))); await K.repo.attachments.add(K.attach.make(a, f('two'), { kind: '点検記録' }));
    });
    const dump = () => page.evaluate(async () => {
      const K = window.KK; const d = await K.repo.dumpAll();
      const atts = await Promise.all(d.attachments.map(async (x) => [x.id, x.kind, x.type, await x.blob.text()]));
      return JSON.stringify([d.assets.length, d.events.length, d.models.length, atts.sort(), K.attach.kinds(), K.repo.settings.get('companyFields')]);
    });
    const before = await dump();
    await page.click('.rail__btn[data-panel="backup"]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export]')]);
    const file = path.join(TMP, 'b.zip'); await dl.saveAs(file);
    check('書き出しは ZIP になる', dl.suggestedFilename().endsWith('.zip'), dl.suggestedFilename());
    // ほかの道具でも開けるか（unzip があるときだけ）
    let listed = null; try { listed = require('child_process').execFileSync('unzip', ['-tq', file]).toString(); } catch (e) { if (e.code !== 'ENOENT') listed = `NG ${e.message}`; }
    if (listed) check('一般の ZIP の道具で壊れていないと判定される', /No errors/.test(listed), listed);

    await page.evaluate(async () => { const K = window.KK; await K.sampleService.clear(); await K.repo.settings.set('attachKinds', ['外観写真']); await K.repo.settings.set('companyFields', []); });
    const emptied = await dump();
    await page.setInputFiles('[data-import]', file); await page.waitForFunction(() => window.KK.repo.assets.list().length > 5);
    // 書き込みが終わるまで待つ（最長 5 秒）。混んでいる PC でも結果が変わらないように
    const settle = async (want) => { let d = ''; for (let i = 0; i < 25 && d !== want; i++) { await page.waitForTimeout(200); d = await dump(); } return d === want; };
    check('読み込むと、機器・記録・写真の中身・足した種類・会社の項目がすべて戻る', await settle(before));
    await page.waitForFunction(() => [...document.querySelectorAll('.toast__msg')].some((t) => t.textContent.includes('読み込みました')));
    await page.locator('.toast', { hasText: '読み込みました' }).locator('.toast__undo').click();
    check('読み込みを元に戻すと、設定も含めて元どおりになる', await settle(emptied));

    const bytes = fs.readFileSync(file); const cut = path.join(TMP, 'cut.zip'); fs.writeFileSync(cut, bytes.subarray(0, bytes.length - 400));
    const bad = path.join(TMP, 'bad.zip'); const b2 = Buffer.from(bytes); b2[2000] ^= 0xff; fs.writeFileSync(bad, b2);
    for (const [f, name] of [[cut, '途中で切れた'], [bad, '中身が化けた']]) {
      await page.setInputFiles('[data-import]', f); await page.waitForTimeout(400);
      check(`${name}ファイルは読み込まず、いまの台帳に触らない`, (await toasts(page)).includes('壊れている') && await dump() === emptied, await toasts(page));
    }
    // 以前の JSON だけの書き出し
    const old = await page.evaluate(async () => { const K = window.KK; const d = await K.repo.dumpAll(); return JSON.stringify({ format: 'keisoku-kiki-kanri', version: 1, schemaVersion: K.repo.settings.get('schemaVersion'), units: ['mm', ''], kinds: K.kindFields.dump(), ...d, attachments: [{ id: 'o1', assetId: 'x', type: 'text/plain', name: 'a', dataUrl: 'data:text/plain;base64,b2xk', createdAt: '2026' }] }); });
    const oldFile = path.join(TMP, 'old.json'); fs.writeFileSync(oldFile, old);
    await page.setInputFiles('[data-import]', oldFile); await page.waitForTimeout(500);
    check('以前の JSON の書き出しも読み込める', await page.evaluate(async () => (await (await window.KK.repo.attachments.get('o1'))?.blob.text()) === 'old'), await toasts(page));
  },

  async 写真が多い(ctx) {
    const page = await openPage(ctx);
    const r = await page.evaluate(async () => {
      const K = window.KK; const u = new Uint8Array(9 * 1048576).fill(7);
      for (let i = 0; i < 46; i++) await K.repo.attachments.add({ id: `z${i}`, assetId: 'x', name: 'p.jpg', type: 'image/jpeg', size: u.length, createdAt: '2026', blob: new Blob([u], { type: 'image/jpeg' }) });
      const { blob } = await K.backupService.pack();
      const z = await K.zip.open(blob);
      return { mb: Math.round(blob.size / 1048576), last: (await z.read('写真・書類/機器なし/p (46).jpg')).size === u.length };
    });
    check('写真 414 MB でも書き出せて、最後の 1 枚まで読める', r.mb === 414 && r.last, r);
    const s = await page.evaluate(async () => {
      const mk = async (w, h) => { const c = new OffscreenCanvas(w, h); const g = c.getContext('2d'); const px = g.createImageData(w, h); for (let i = 0; i < px.data.length; i++) px.data[i] = i % 4 === 3 ? 255 : (i / 4 / w * 0.05 + (i * 2654435761 >>> 27)) & 255; g.putImageData(px, 0, 0); return new File([await c.convertToBlob({ type: 'image/png' })], 'big.png', { type: 'image/png' }); };
      const big = await mk(4000, 3000); const small = await mk(800, 600);
      const out = await window.KK.imageFit.shrink(big); const b = await createImageBitmap(out);
      return { w: b.width, h: b.height, name: out.name, smaller: out.size < big.size, same: await window.KK.imageFit.shrink(small) === small };
    });
    check('大きな写真は長い辺 2400px に縮め、小さな写真はそのまま', s.w === 2400 && s.h === 1800 && s.name === 'big.jpg' && s.smaller && s.same, s);
  },

  async 二つのタブ(ctx) {
    const a = await openPage(ctx); await load(a, 'lines'); const b = await openPage(ctx);
    const id = await a.evaluate(() => window.KK.repo.assets.list().find((x) => x.mgmtNo === 'N-001').id);
    await b.evaluate((x) => window.KK.assetForm.openEdit(x), id); await b.waitForSelector('#assetForm');
    await b.fill('#assetForm [data-field="note"]', 'タブ2の備考');
    await a.evaluate(async (x) => { const K = window.KK; await K.repo.commit([K.repo.put('assets', { ...K.repo.assets.get(x), serial: 'TAB1', updatedAt: 'later' })], 'assets'); }, id);
    await b.waitForTimeout(500);
    check('別のタブの変更がすぐに反映される', await b.evaluate((x) => window.KK.repo.assets.get(x).serial, id) === 'TAB1');
    check('入力中の窓はそのまま残る', await b.inputValue('#assetForm [data-field="note"]') === 'タブ2の備考');
    await b.click('#assetForm [data-submit]'); await b.waitForTimeout(300);
    check('別のタブで変わった機器は、黙って上書きせずに知らせる', (await toasts(b)).includes('別の場所で同じ機器が変更') && await b.evaluate((x) => window.KK.repo.assets.get(x).note !== 'タブ2の備考', id), await toasts(b));
    await b.locator('.toast__act').last().click(); await b.waitForSelector('#assetForm', { state: 'detached' }); await a.waitForTimeout(400);
    check('「この内容で上書きする」で保存でき、もう一方のタブにも出る', await a.evaluate((x) => window.KK.repo.assets.get(x).note, id) === 'タブ2の備考');
  },

  async 入力の途中で閉じる(ctx) {
    const page = await openPage(ctx); await load(page, 'lines');
    await page.evaluate(() => window.KK.assetForm.openNew()); await page.waitForSelector('#assetForm');
    await page.keyboard.press('Escape');
    check('何も入れていなければ、知らせずに閉じる', await page.locator('.toast').count() === 0);
    await page.evaluate(() => window.KK.assetForm.openNew()); await page.waitForSelector('#assetForm');
    await page.fill('#assetForm [data-field="note"]', '長い備考'); await page.selectOption('#assetForm [data-field="locationId"]', { label: '第1加工ライン' }).catch(() => page.selectOption('#assetForm [data-field="locationId"]', { index: 2 }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    check('入力の途中で Esc を押すと「入力に戻る」が出る', await page.locator('#assetForm').count() === 0 && (await toasts(page)).includes('保存せずに閉じました'));
    // 別の窓を開いてから戻っても、入力と動きが残る
    await page.evaluate(() => window.KK.assetForm.openEdit(window.KK.repo.assets.list().find((x) => x.mgmtNo === 'N-001').id));
    await page.locator('.toast__act').first().click();
    check('戻ると入力が残っている', await page.inputValue('#assetForm [data-field="note"]') === '長い備考' && await page.locator('#assetForm').count() === 1);
    await page.fill('#assetForm [data-field="mgmtNo"]', 'ZZ-1');
    await page.fill('#assetForm [data-combo="model"] [data-combo-input]', 'SM-25D'); await page.keyboard.press('Enter');
    await page.click('#assetForm [data-submit]'); await page.waitForTimeout(500);
    check('戻った窓からそのまま登録できる（新しい機器として）', await page.evaluate(() => window.KK.repo.assets.list().filter((x) => x.mgmtNo === 'ZZ-1' && x.note === '長い備考').length) === 1, await toasts(page));
    // 校正の記録
    await page.evaluate(() => window.KK.calForm.open(window.KK.repo.assets.list().find((x) => x.mgmtNo === 'N-001').id)); await page.waitForSelector('#calForm');
    await page.fill('#calForm [data-field="note"]', '所見'); await page.keyboard.press('Escape');
    await page.locator('.toast__act').last().click(); await page.click('#calForm [data-seg="result"] [data-val="pass"]');
    check('校正の記録も戻って続けられる', await page.inputValue('#calForm [data-field="note"]') === '所見');
  },

  async 不合格(ctx) {
    const page = await openPage(ctx); await load(page, 'lines', 'standards');
    const id = await page.evaluate(() => { const a = window.KK.repo.assets.list().find((x) => x.mgmtNo === 'N-002' && window.KK.rules.status(x).key === 'soon'); window.KK.state.set({ selectedId: a.id }); return a.id; });
    const now = () => page.evaluate((x) => { const K = window.KK; const a = K.repo.assets.get(x); return { due: K.rules.dueDate(a), st: a.state, key: K.rules.status(a).key }; }, id);
    const first = await now();
    const record = async (result) => {
      await page.click('[data-cal-record]'); await page.waitForSelector('#calForm');
      await page.click('#calForm [data-seg="purpose"] [data-val="periodic"]'); await page.fill('#calForm [data-field="temp"]', '23'); await page.click(`#calForm [data-seg="result"] [data-val="${result}"]`);
      const due = await page.locator('#calForm [data-due]').textContent();
      await page.click('#calForm [data-submit]'); await page.waitForSelector('#calForm', { state: 'detached' }); await page.waitForTimeout(150);
      return due;
    };
    const says = await record('fail'); const failed = await now();
    check('定期校正の不合格は期限を延ばさず、使用停止にする', failed.due === first.due && failed.st === 'active' && failed.key === 'stopped' && says.includes('延ばしません'), { first, failed, says });
    check('詳細と件数ボタンに「使用停止」が出る', (await page.locator('.due-card').textContent()).includes('使用停止') && await page.locator('.chip[data-status="stopped"]').count() === 1);
    await page.screenshot({ path: path.join(TMP, 'fail.png') });
    await page.locator('.toast__undo').last().click(); await page.waitForTimeout(300);
    check('元に戻すと、使用停止も戻る', JSON.stringify(await now()) === JSON.stringify(first), await now());
    await record('fail'); await record('pass'); const passed = await now();
    check('そのあと合格すると使用中に戻り、期限が延びる', passed.st === 'active' && passed.due > first.due, passed);
    const std = await page.evaluate(async () => {
      const K = window.KK; const T = K.trace; const today = K.util.today(); const day = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
      const m = K.repo.assets.list().find((x) => x.mgmtNo === 'N-001');
      const set = K.repo.assets.list().find((x) => x.props?.stdName === 'ブロックゲージ②'); const kid = K.repo.assets.children(set.id)[0];
      const v = (s, date) => K.calRecord.validate(m, { purpose: 'periodic', calType: 'internal', date, result: 'pass', standards: [s.id] }).standards || '';
      const ok = v(set, today);
      await K.calRecord.save(set.id, { purpose: 'periodic', calType: 'internal', date: day(2), result: 'fail', temp: '23' });
      const out = { ok, set: v(set, today), kid: v(kid, today), past: v(set, day(5)) };
      const o = K.repo.assets.get(m.id); await K.calRecord.save(o.id, { purpose: 'periodic', calType: 'internal', date: '2020-01-01', result: 'fail', temp: '23' });
      out.old = K.repo.assets.get(o.id).state;
      return out;
    });
    check('不合格の標準器は、セットも中身も選べない。不合格になる前の日付の校正には使える', !std.ok && std.set.includes('不合格') && std.kid.includes('不合格') && !std.past, std);
    check('古い日付の不合格を後から入れても、今の状態は変えない', std.old === 'active', std);
    await page.evaluate(() => window.KK.calForm.open(window.KK.repo.assets.list().find((x) => x.mgmtNo === 'N-001').id));
    await page.click('#calForm [data-seg="purpose"] [data-val="periodic"]'); await page.click('#calForm [data-std-toggle]');
    check('選択欄では理由を付けて押せなくする', (await page.locator('#calForm .std-row.is-disabled').allTextContents()).some((t) => t.includes('最新の校正が不合格')));
  },

  async 貼り付け(ctx) {
    const page = await openPage(ctx); await load(page, 'standards');
    await page.evaluate(() => window.KK.assetForm.openEdit(window.KK.repo.assets.list().find((x) => x.props?.stdName === 'ブロックゲージ②').id));
    const cell = page.locator('#assetForm [data-ct-row]').last().locator('[data-ct="serial"]'); await cell.focus();
    await page.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'BS-1\t20\r\nBS-2\t25\r\n'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
    check('列の順が違うと、入った列の名前と、呼び寸法が空であることを知らせる', /「製造番号・寸法差」の列.*呼び寸法が空の行が 2 行/.test(await toasts(page)), await toasts(page));
    await page.locator('#assetForm [data-ct-row]').last().locator('[data-ct]').last().focus();
    await page.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', '1\tあふれた値\r\n'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
    check('列が足りずに入らなかった値を知らせる', (await toasts(page)).includes('1 個の値が入りませんでした（あふれた値）'), await toasts(page));
    const icon = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.family.includes('Font Awesome') && f.status === 'loaded').length; });
    check('ネットにつながなくてもアイコンが出る', icon > 0, `読み込めた字形 ${icon}`);
  }
};

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } }); // 日本語のファイル名のため
  await Promise.all(Object.entries(suites).map(async ([name, run]) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, offline: true });
    ctx.setDefaultTimeout(10000);
    try { await run(ctx); } catch (e) { check(`「${name}」が最後まで動く`, false, e.message.slice(0, 300)); }
    await ctx.close();
  }));
  await browser.close();
  results.forEach((r) => console.log(`${r.ok ? '✔' : '✘'} ${r.name}${!r.ok && r.info ? `  [${r.info}]` : ''}`));
  const ng = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - ng} / ${results.length} 合格`);
  if (process.env.KEEP) console.log(TMP); else fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(ng ? 1 : 0);
})();
