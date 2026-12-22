/* ── 帳票の確認 ──
   使い方：node tests/e2e-report.js（SHOT=フォルダ で画面とファイルを残す） */
const { chromium } = require('playwright');
const fs = require('fs'); const os = require('os'); const path = require('path');

const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const OUT = process.env.SHOT || fs.mkdtempSync(path.join(os.tmpdir(), 'kk-'));
let ng = 0; let n = 0;
const check = (name, ok, info = '') => { n++; if (!ok) ng++; console.log(`${ok ? '✔' : '✘'} ${name}${!ok ? `  [${typeof info === 'string' ? info : JSON.stringify(info)}]` : ''}`); };

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, offline: true })).newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => check('画面のエラーが出ていない', false, e.message));
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const paper = () => page.locator('#reportWin [data-paper]').textContent();
  const wait = (ms = 120) => page.waitForTimeout(ms);
  await page.goto(URL); await page.waitForSelector('body.is-ready');
  await page.evaluate(async () => { for (const x of ['round', 'standards']) await window.KK.sampleService.load(x); });
  const day = await page.evaluate(() => { const K = window.KK; const f = (k) => K.dateFmt.format(new Date(Date.parse(K.util.today()) - k * 86400000).toISOString().slice(0, 10), { dateFmt: 'YYYY/MM/DD' }); return [f(2), f(3), f(4)]; });

  // ── 開く ──
  await page.click('.rail__btn[data-panel="report"]'); await page.waitForSelector('#reportWin .rp'); await wait();
  check('最近校正したラインと、最新の校正の回が選ばれて開く', await page.locator('[data-loc] option:checked').textContent().then((t) => t.includes('第3加工ライン')) && (await page.locator('[data-round] option:checked').textContent()).includes('6 台'));
  const row = (no) => page.locator('#reportWin .rp__row', { hasText: no }).first().locator('.rp__cell').allTextContents();
  const info = await page.locator('#reportWin .rp__row', { hasText: '総合判定' }).locator('.rp__cell').allTextContents();
  check('ラインの校正日は最後に校正した日になる', info[info.indexOf('校正日') + 1] === day[0], info);
  check('機器ごとの校正日は備考に残る', (await row('M-301')).pop().includes(`校正日 ${day[2]}`) && (await row('N-301')).pop().includes(`校正日 ${day[1]}`), await row('M-301'));
  check('不合格が 1 台でもあれば総合判定は不合格', info[info.indexOf('総合判定') + 1] === '不合格');
  check('まだの機器を知らせる', (await page.textContent('.rw-miss')).includes('D-302'));
  await shot('r1');

  await page.locator('[data-on]').first().uncheck(); await wait(); // D-301（最後の日の合格）
  check('印を外した機器は紙から消える', !(await paper()).includes('D-301') && (await paper()).includes('5 台（合格 4'));
  await page.locator('[data-on]').first().check();
  await page.click('[data-record]'); await page.waitForSelector('#calForm');
  check('まだの機器を押すと、校正の記録が帳票の上に開く', (await page.textContent('#calForm .floating__title')).includes('D-302'));
  await page.fill('#calForm [data-field="temp"]', '23'); const inp = page.locator('#calForm input[data-m-in]');
  for (const [i, v] of ['2.00', '5.00', '10.00'].entries()) await inp.nth(i).fill(v);
  await page.click('#calForm [data-m-set="ok"]'); await page.click('#calForm [data-submit]'); await page.waitForSelector('#calForm', { state: 'detached' }); await wait();
  check('記録すると、帳票にすぐ載り、ラインの校正日も進む', (await paper()).includes('D-302') && (await page.textContent('[data-list]')).includes('全部の機器の記録があります') && (await page.locator('[data-round] option:checked').textContent()).includes('7 台'));

  // ── 回・期間 ──
  await page.selectOption('[data-round]', { index: 1 }); await wait();
  check('前の回も選べる', !(await page.locator('[data-round] option:checked').textContent()).includes('最新') && (await paper()).includes('校正一覧表'));
  await page.selectOption('[data-round]', 'custom'); await wait();
  check('期間を自分で決められる', await page.locator('.rw-range [data-date]').count() === 2);
  await page.selectOption('[data-round]', { index: 0 }); await wait();

  // ── 編集 ──
  await page.click('#reportWin [data-edit]');
  await page.locator('[data-paper] .rp__cell', { hasText: '校正一覧表' }).click(); await wait();
  const title = page.locator('[data-side] [data-p="text"]');
  check('紙の表題を押すと、その文字の欄に入る', await title.inputValue() === '{ライン名}　校正一覧表' && await title.evaluate((e) => e === document.activeElement));
  await page.click('[data-side] [data-var="ラインの校正日"]'); await wait();
  check('差し込む項目を押すと欄の末尾に入り、紙には値が出る', (await title.inputValue()).endsWith('{ラインの校正日}') && /校正一覧表\d{4}\/\d\d\/\d\d/.test(await paper()));
  await title.fill('点検 {ライン名} {間違い}'); await wait();
  check('知らない項目は、名前を挙げて知らせる', (await page.textContent('[data-warn]')).includes('{間違い}'));
  await page.keyboard.press('Control+z'); await wait(); await page.keyboard.press('Control+z'); await wait();
  check('Ctrl+Z で元に戻る', (await paper()).includes('第3加工ライン　校正一覧表') && !(await page.locator('[data-warn]').isVisible()));

  await page.locator('[data-paper] .rp__cell', { hasText: 'M-301' }).first().click(); await wait();
  check('表のセルを押すと、その列の中身の欄に入る', await page.evaluate(() => document.activeElement.value) === '{管理番号}');
  await page.selectOption('[data-add-item]', { label: '外観' }); await wait();
  check('列は選ぶだけで足せ、測定項目の判定も出せる', (await row('M-301')).pop() === '〇', await row('M-301'));
  await page.locator('.re-card').last().locator('[data-up]').click(); await wait();
  check('列を前へ動かせる', (await row('M-301')).slice(-2)[0] === '〇');
  await page.fill('.re-card:nth-of-type(2) [data-p$=".label"]', '<b>番号</b>'); await wait();
  check('打った文字はそのまま出る（HTML として働かない）', (await paper()).includes('<b>番号</b>'));
  await shot('r2');
  await page.click('[data-side] [data-pick=""]'); await page.click('[data-new="text"]'); await page.fill('[data-side] textarea', '一行目\n二行目 {温度|桁=1}'); await wait();
  check('機器の項目は、ライン全体の文章では使えないと知らせる', (await page.textContent('[data-warn]')).includes('{温度|桁=1}'));
  await page.fill('[data-side] textarea', '一行目\n{発行日|形=YYYY年M月D日}'); await wait(450);
  check('日付の書き方を、その場所だけ変えられる', /\d{4}年\d+月\d+日/.test(await paper()));

  // ── 出力 ──
  const printDoc = () => page.evaluate(() => new Promise((ok) => { const P = window.KK.reportPaper; const keep = P.print; P.print = (l, t) => { P.print = keep; ok({ html: P.printDoc(l, t), pages: l.pages.length, t }); }; document.querySelector('#reportWin [data-print]').click(); }));
  const pdfPages = async (d, name) => { const p = await browser.newPage(); await p.setContent(d.html); const b = await p.pdf({ preferCSSPageSize: true, path: path.join(OUT, `${name}.pdf`) }); await p.close(); return (b.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length; };
  const a = await printDoc(); check('印刷のページ数は、画面と同じ（一覧表・よこ）', a.pages === 1 && await pdfPages(a, 'list') === 1, a.pages);
  const excel = async (name) => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-xlsx]')]); await dl.saveAs(path.join(OUT, `${name}.xlsx`));
    const b64 = fs.readFileSync(path.join(OUT, `${name}.xlsx`)).toString('base64');
    return { file: dl.suggestedFilename(), ...await page.evaluate(async (s) => {
      const z = await window.KK.zip.open(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])); const t = await (await z.read('xl/worksheets/sheet1.xml')).text();
      const d = new DOMParser().parseFromString(t, 'application/xml');
      return { ok: !d.querySelector('parsererror'), text: [...d.querySelectorAll('t')].map((x) => x.textContent), breaks: d.querySelectorAll('brk').length };
    }, b64) };
  };
  const x = await excel('list');
  const seen = await page.evaluate(() => [...document.querySelectorAll('#reportWin .rp__cell')].map((c) => c.textContent).filter(Boolean));
  check('Excel に、紙と同じ文字がすべて入る', x.ok && x.file.endsWith('.xlsx') && JSON.stringify(x.text.slice().sort()) === JSON.stringify(seen.sort()), x.file);

  await page.selectOption('[data-tpl]', { index: 1 }); await wait(450);
  const f3 = await page.locator('#reportWin .rp__row', { hasText: '150.03' }).locator('.rp__cell').allTextContents();
  check('明細に全部の読みと、外れた読みの誤差が出る', f3[3].split(' / ').length === 3 && f3[4] === '+0.03 mm' && f3[5] === '不合格', f3);
  const b = await printDoc(); const x2 = await excel('detail');
  check('ページ数が、画面・印刷・Excel でそろう（成績書・たて）', b.pages > 1 && await pdfPages(b, 'detail') === b.pages && x2.breaks === b.pages - 1, [b.pages, x2.breaks]);
  const over = await page.evaluate(() => [...document.querySelectorAll('#reportWin .rp')].some((p) => { const f = p.querySelector('.rp__foot').getBoundingClientRect().top; return [...p.querySelectorAll('.rp__row')].some((r) => r.getBoundingClientRect().bottom > f); }));
  check('行がページの下にはみ出さない', !over);
  await shot('r3');

  // ── 保存・複製・書き出し ──
  await page.click('[data-tmore]'); await page.locator('.menu__item', { hasText: '複製' }).click(); await wait(450);
  await page.click('#reportWin [data-close]'); await page.reload(); await page.waitForSelector('body.is-ready');
  const kept = await page.evaluate(async () => { const K = window.KK; const l = K.repo.settings.get('reportTemplates'); const z = await K.zip.open((await K.backupService.pack()).blob); const d = JSON.parse(await (await z.read('台帳.json')).text()); return [l.map((t) => t.name), l[0].blocks.at(-1).text.split('\n')[0], d.reportTemplates?.length]; });
  check('作り替えた帳票は残り、バックアップにも入る', kept[0].join() === 'ライン校正一覧表,ライン校正成績書,ライン校正成績書 の写し' && kept[1] === '一行目' && kept[2] === 3, kept);
  await page.evaluate(async () => { await window.KK.sampleService.clear(); window.KK.reportUi.open(); }); await wait();
  check('記録が何もなくても開け、出力は押せない', await page.locator('#reportWin [data-print]').isDisabled());

  await browser.close(); if (!process.env.SHOT) fs.rmSync(OUT, { recursive: true, force: true });
  console.log(`\n${n - ng} / ${n} 合格`); process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(`途中で止まりました：${e.message.slice(0, 700)}`); process.exit(1); });
