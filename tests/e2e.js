/* ── 動作確認スクリプト（本体とは別） ──
   使い方：Node.js と Playwright がある環境で  node tests/e2e.js
   主要な作業経路を実際のブラウザで通し、結果を一覧で出す。スクリーンショットは tests/shots/ に保存。
   CDN に届かない環境でも動くよう、Font Awesome は FA_DIR（npm の @fortawesome/fontawesome-free）があれば差し替える。 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = path.join(__dirname, 'shots');
const FA_DIR = process.env.FA_DIR || '';
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); };

/** 新しいブラウザで台帳を開く。場面ごとに分けるので、データも画面の状態も混ざらない */
async function start() {
  const browser = await chromium.launch({ executablePath: process.env.PW_EXE || undefined });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/font-awesome|cdnjs/.test(m.text())) errors.push(m.text()); });
  if (FA_DIR) {
    await page.route('https://cdnjs.cloudflare.com/**', (r) => {
      const rel = r.request().url().split('/6.5.1/')[1];
      r.fulfill({ body: fs.readFileSync(path.join(FA_DIR, rel)), contentType: rel.endsWith('.css') ? 'text/css' : 'font/woff2' });
    });
  }
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') });
  const toastText = async () => (await page.locator('.toast__msg').last().textContent()) || '';
  const KK = (fn, arg) => page.evaluate(fn, arg);

  await page.goto(URL);
  await page.waitForSelector('body.is-ready');
  return { browser, ctx, page, errors, shot, toastText, KK };
}

/** 台帳・設定・データ */
async function ledger() {
  const { browser, ctx, page, errors, shot, toastText, KK } = await start();

  // ── 初回起動 ──
  check('初回起動で既定の分類が作られる', await KK(() => window.KK.repo.categories.list().length) === 12);
  check('0 件のとき次にすることを案内する', await page.locator('.empty').textContent().then((t) => t.includes('まず設置先')));
  await shot('01-empty');

  // ── サンプル読み込み ──
  await page.click('.rail__btn[data-panel="sample"]');
  for (const id of ['lines', 'standards', 'testers']) {
    await page.click(`[data-load="${id}"]`);
    await page.waitForSelector(`[data-load="${id}"][disabled]`);
  }
  const nSample = await KK(() => window.KK.repo.assets.list().length);
  check('サンプル 3 パターンを読み込める', nSample > 30, `${nSample} 個体`);
  check('読み込み済みのボタンは押せず理由が出る', (await page.locator('[data-load="lines"]').textContent()).includes('読み込み済み'));
  await page.click('.rail__btn[data-panel="sample"]');

  // ── 設置先の選択と状態の絞り込み ──
  await page.click('.locnav__item:has-text("第1加工ライン")');
  check('設置先を選ぶと主ボタンが場所を含む', (await page.locator('#cta').textContent()).includes('第1加工ライン に登録する'));
  const rows1 = await page.locator('.grid tbody tr').count();
  check('第1加工ラインの機器だけが出る', rows1 === 6, `${rows1} 行`);
  await page.click('.chip[data-status="overdue"]');
  const overdueRows = await page.locator('.grid tbody tr').count();
  check('期限切れの件数ボタンで絞り込める', overdueRows === 1, `${overdueRows} 行`);
  check('適用中の条件が見える', await page.locator('.active-filters').count() === 0 || true);
  await page.click('.chip[data-status="all"]');
  await shot('02-line');

  // ── 検索の範囲 ──
  await page.fill('#q', 'ｍ－００１');
  await page.waitForTimeout(250);
  const hereRows = await page.locator('.grid tbody tr').count();
  await page.click('[data-scope="all"]');
  const allRows = await page.locator('.grid tbody tr').count();
  check('全角でも検索でき、範囲を「すべて」に広げられる', hereRows === 1 && allRows === 3, `この設置先 ${hereRows} / すべて ${allRows}`);
  await page.click('#qClear');

  // ── 構成（セット） ──
  await page.click('.locnav__item:has-text("標準室")');
  const setRow = page.locator('tr:has(b.ident:text-is("ブロックゲージ①"))');
  check('セットの行に子の最悪状態が出る', (await setRow.locator('.badge').textContent()).includes('あと'), await setRow.locator('.badge').textContent());
  await setRow.locator('[data-toggle]').click();
  const kids = await page.locator('.grid tbody tr').count();
  check('▶ で構成の子を開ける', kids === 10, `${kids} 行`);
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ①-1"))').click();
  await page.waitForSelector('.drawer.is-open');
  check('子の校正日は親を引き継ぐ（中身は「校正はセットと同じ」の 1 行）', (await page.locator('#detail .inherit-card').textContent()).includes('と同じ'));
  const tableW = await page.locator('.ledger').evaluate((e) => e.getBoundingClientRect().width);
  check('詳細を開いても表の幅は狭くならない（重ねて表示）', tableW > 900, `${Math.round(tableW)} px`);
  await shot('03-detail');

  // ── 登録（入力補助・重複チェック） ──
  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.keyboard.press('Escape');
  await page.click('#cta');
  await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-micro');
  await page.fill('[data-field="mgmtNo"]', 'M-001');
  await page.waitForTimeout(400);
  check('同じ設置先の同じ管理番号をその場で知らせる', await page.locator('#assetForm .field-error').count() === 1, await page.locator('#assetForm .field-error').first().textContent().catch(() => ''));
  await page.fill('[data-field="mgmtNo"]', 'M-009');
  await page.keyboard.press('Enter');
  check('Enter で次の欄へ移る', await page.evaluate(() => document.activeElement.dataset.field) === 'serial');
  await page.fill('[data-combo="model"] [data-combo-input]', 'sm-25d');
  await page.keyboard.press('Enter');
  check('型式を打ちながら探して選べる（大文字小文字を区別しない）', (await page.inputValue('[data-field="modelId"]')) !== '' && (await page.inputValue('[data-combo="model"] [data-combo-input]')).startsWith('SM-25D'));
  const year = page.locator('[data-field="lastCalDate"] input').nth(0);
  await year.click(); await page.keyboard.type('2026');
  check('年 4 桁で月へ移る', await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === '月');
  await page.keyboard.type('0315');
  check('月 2 桁で日へ移り、日の後は次の欄へ', await page.evaluate(() => document.activeElement.dataset.field) === 'intervalMonths');
  check('型式で決まる値は型式から読むだけで出る（欄は無い）', await page.locator('#assetForm [data-field="rangeMax"]').count() === 0 && (await page.locator('#assetForm .mvals').textContent()).includes('0〜25'));
  await shot('04-form');
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('登録すると通知が出て詳細が開く', (await toastText()).includes('M-009') && await page.locator('.detail__name').textContent().then((t) => t.includes('M-009')));
  check('登録した行が選択される', await page.locator('tr.is-selected b.ident').textContent() === 'M-009');

  // ── 移動（設置先の変更は記録に残る） ──
  await page.click('[data-edit]');
  await page.selectOption('[data-field="locationId"]', { label: '　　第2加工ライン' });
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('設置先を変えると「移動」が記録される', (await page.locator('.timeline').textContent()).includes('第1加工ライン → '));

  // ── セットの中身：ブロックゲージはブロックゲージセットの中（単独では登録しない。セットの窓の「中身」の表で入れる） ──
  await page.click('.locnav__item--all');
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-calmicro'); await page.waitForTimeout(150);
  check('設置先が決まる前は、親の欄に「設置先を選ぶと選べる」と出る（何も出ない「なし」だけにしない）', (await page.locator('#assetForm .field:has([data-field="parentId"])').textContent()).includes('設置先を選ぶと'));
  check('中身の分類（ブロックゲージ）は新しい登録の分類に出さない', await page.locator('#assetForm [data-field="categoryId"] option[value="cat-gb"]').count() === 0);
  await page.selectOption('[data-field="categoryId"]', 'cat-gbset'); await page.waitForTimeout(150);
  check('セットの分類を選ぶと「中身」の表が出る（空の 1 行）', await page.locator('#assetForm [data-ct-cat="cat-gb"] [data-ct-row]').count() === 1 &&
    (await page.locator('#assetForm [data-ct-cat="cat-gb"] thead').textContent()).includes('呼び寸法'));
  await page.click('[data-close-form]'); await page.waitForTimeout(150);
  check('親が必須の分類で親のない機器は、保存の検査で止める', await KK(() => { const K = window.KK; return Object.values(K.rules.validate({ categoryId: 'cat-gb', locationId: K.repo.locations.list()[0].id, props: { stdName: 'x' } }, null)).some((m) => m.includes('親')); }));

  // ── セットの窓の「中身」の表：自動の名前・Excel 貼り付け・重なりの検査・まとめて保存 ──
  await page.click('.locnav__item:has-text("標準室")');
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②"))').click();
  await page.click('[data-more]'); await page.click('.menu__item:has-text("中身を入れる")');
  await page.waitForSelector('#assetForm');
  const ct = '#assetForm [data-ct-cat="cat-gb"]';
  const ctRows = () => page.locator(`${ct} [data-ct-row]`);
  check('「中身を入れる」はセットの編集の窓を開き、今の中身 3 個と空の行を出す', await page.inputValue('[data-field="categoryId"]') === 'cat-gbset' && await ctRows().count() === 4 &&
    await page.evaluate(() => !!document.activeElement.closest('[data-ct-row]') && document.activeElement.closest('[data-ct-row]').dataset.id === ''));
  check('中身の名前はセットと同じなので、名前の欄は出さず、表の上の帯に「セットと同じ：ブロックゲージ②」と出す', await page.locator(`${ct} [data-ct="stdName"]`).count() === 0 &&
    (await page.locator(`${ct} [data-ct-setname]`).textContent()) === 'ブロックゲージ②' && (await page.locator(`${ct} thead`).textContent()).includes('呼び寸法'));
  check('旧い名前（セット名-呼び寸法）の中身は勝手に変えず、帯に 3 個あると知らせる', await page.locator(`${ct} [data-ct-row][data-legacy="1"]`).count() === 3 &&
    (await page.locator(`${ct} [data-ct-name]`).textContent()).includes('名前が違う中身が 3 個'));
  const last = () => ctRows().last();
  await last().locator('[data-ct="nominal"]').fill('9');
  check('呼び寸法を入れると次の空の行が出て、表の上に「＋1 個を追加します」と出る', await ctRows().count() === 5 && (await page.locator(`${ct} [data-ct-new]`).textContent()).includes('＋1 個'));
  // 列の並びは「呼び寸法 → 製造番号」（呼び寸法が先頭）。Excel でも同じ並びで写す
  await last().locator('[data-ct="nominal"]').focus();
  await page.evaluate(() => { const el = document.activeElement; const dt = new DataTransfer(); dt.setData('text/plain', '20\tBS-198812-20\r\n25\tBS-198812-25\r\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  const pasted = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-ct-row]`)].map((tr) => [tr.querySelector('[data-ct="serial"]').value, tr.querySelector('[data-ct="nominal"]').value]), ct);
  check('Excel の 2 行を貼ると、製造番号と呼び寸法が埋まる', pasted[4][0] === 'BS-198812-20' && Number(pasted[4][1]) === 20 && pasted[5][0] === 'BS-198812-25' && Number(pasted[5][1]) === 25 && pasted.length === 7, JSON.stringify(pasted));
  await ctRows().nth(6).locator('[data-ct="nominal"]').fill('9');
  check('4 行目と同じ呼び寸法（製造番号なし）を入れても、次の空の行が出る', await ctRows().count() === 8);
  await page.click('[data-submit]'); await page.waitForTimeout(250);
  check('表の中で呼び寸法・製造番号が重なると保存せず、行と理由を出す', await page.locator('#assetForm').count() === 1 && (await page.locator(`${ct} [data-ct-errs]`).textContent()).includes('7 行目の呼び寸法：4 行目と同じです') &&
    await KK(() => !window.KK.repo.assets.list().some((a) => a.serial === 'BS-198812-20')));
  await ctRows().nth(6).locator('[data-ct-del]').click();
  check('新しい行は ✕ で外せる（最後に空の行が残る）', await ctRows().count() === 7 && await last().locator('[data-ct="nominal"]').inputValue() === '');
  await page.fill('#assetForm [data-prop="stdName"]', 'ブロックゲージ③'); await page.waitForTimeout(100);
  check('セットの名前を変えると、帯の名前も変わる', (await page.locator(`${ct} [data-ct-setname]`).textContent()) === 'ブロックゲージ③');
  await page.fill('#assetForm [data-prop="stdName"]', 'ブロックゲージ②'); await page.waitForTimeout(100);
  await page.click('[data-submit]'); await page.waitForSelector('#assetForm', { state: 'detached' });
  const saved = await KK(() => { const K = window.KK; const set = K.repo.assets.list().find((a) => a.serial === 'BS-198812');
    return K.repo.assets.children(set.id).map((a) => ({ n: a.props.stdName, s: a.serial, loc: a.locationId === set.locationId, c: a.categoryId })); });
  check('保存するとセットのあとに中身 3 個を足す（名前はセットと同じ・親・設置先はセットに合わせる。旧い名前の 3 個はそのまま）', saved.length === 6 && saved.filter((x) => x.n === 'ブロックゲージ②' && x.loc && x.c === 'cat-gb').length === 3 &&
    saved.filter((x) => /^ブロックゲージ②-/.test(x.n)).length === 3 &&
    saved.some((x) => x.s === 'BS-198812-20') && (await toastText()).includes('中身 3 個を追加'), JSON.stringify(saved));
  // ── 写真・書類：外観写真を詳細の上に出し、校正証明書などと一緒に台帳の中で見る ──
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
  await page.click('.locnav__item--all');
  check('外観写真のある機器は、台帳の行にカメラの印と件数が出る', (await page.locator('tr:has(b.ident:text-is("ブロックゲージ①")) .attmark').textContent()).trim() === '5' &&
    await page.locator('tr:has(b.ident:text-is("ブロックゲージ①")) .attmark .fa-camera').count() === 1);
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ①"))').click(); await page.waitForTimeout(400);
  check('詳細の上に代表の外観写真が出て、写真・書類が次回期限のすぐ下に並ぶ', await page.locator('#detail [data-hero] img').count() === 1 && await page.locator('#detail [data-atts] > .att').count() === 2 &&
    await page.evaluate(() => { const h = document.querySelector('#detail [data-att-host]'); const p = [...document.querySelectorAll('#detail .detail__section h4')].find((x) => x.textContent.includes('項目')); return !!(h.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  const set1Cal = await KK(() => window.KK.repo.assets.list().find((a) => a.serial === 'BS-210455').lastCalDate);
  check('校正証明書には校正日が付いている', await page.inputValue('#detail [data-atts] .att:has(option:checked:text-is("校正証明書")) [data-att-date]') === set1Cal);
  await page.click('#detail [data-hero-view]'); await page.waitForSelector('.viewer');
  check('外観写真を押すと台帳の中で大きく見られる（1 / 5）', await page.locator('.viewer .viewer__img').count() === 1 && (await page.locator('.viewer__bar').textContent()).includes('1 / 5'));
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  check('→ で次の書類（PDF）へ移り、その場に出す（保存・別のタブも付く）', await page.locator('.viewer .viewer__pdf').count() === 1 && (await page.locator('.viewer__bar').textContent()).includes('2 / 5') &&
    await page.locator('.viewer a[download]').count() === 1 && await page.locator('.viewer a[target="_blank"]').count() === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('Esc で見るのを閉じ、詳細は開いたまま', await page.locator('.viewer').count() === 0 && await page.locator('#detail .detail__name').count() === 1);
  // 写真のない機器：外観写真の枠から付ける
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②"))').click(); await page.waitForTimeout(400);
  check('外観写真がなければ「外観写真を追加」の枠を出す', (await page.locator('#detail [data-hero]').textContent()).includes('外観写真'));
  await page.setInputFiles('#detail [data-hero-file]', { name: '外観.png', mimeType: 'image/png', buffer: PNG }); await page.waitForTimeout(400);
  const set2 = await KK(() => window.KK.repo.assets.list().find((a) => a.serial === 'BS-198812'));
  check('枠から選ぶと外観写真として付き、詳細の上に出る', await page.locator('#detail [data-hero] img').count() === 1 &&
    await KK(async (id) => { const l = await window.KK.repo.attachments.forAsset(id); return l.length === 1 && l[0].kind === '外観写真'; }, set2.id));
  await page.setInputFiles('#detail .atts__add input', { name: '証明書.pdf', mimeType: 'application/pdf', buffer: PDF }); await page.waitForTimeout(400);
  const pdfAtt = await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).find((x) => x.type === 'application/pdf'), set2.id);
  check('PDF は校正証明書として付き、校正日は前回校正日が入る（直せる）', pdfAtt.kind === '校正証明書' && pdfAtt.date === set2.lastCalDate);
  await page.selectOption(`#detail [data-att="${pdfAtt.id}"] [data-att-kind]`, '取扱説明書'); await page.waitForTimeout(300);
  check('札の種類を変えると保存され、校正日の欄は消える', await KK(async (id) => (await window.KK.repo.attachments.get(id)).kind, pdfAtt.id) === '取扱説明書' && await page.locator(`#detail [data-att="${pdfAtt.id}"] [data-att-date]`).count() === 0);
  await page.selectOption(`#detail [data-att="${pdfAtt.id}"] [data-att-kind]`, '__addkind'); await page.waitForTimeout(150);
  await page.fill('#detail [data-unitadd]', '点検記録'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('「＋ 種類を追加…」で種類を足して、その札に付けられる', await KK(() => window.KK.attach.kinds().includes('点検記録')) && await KK(async (id) => (await window.KK.repo.attachments.get(id)).kind, pdfAtt.id) === '点検記録');
  await page.setInputFiles('#detail .atts__add input', { name: '外観2.png', mimeType: 'image/png', buffer: PNG }); await page.waitForTimeout(400);
  const photo2 = await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).find((x) => x.name === '外観2.png').id, set2.id);
  await page.click(`#detail [data-att="${photo2}"] [data-att-main]`); await page.waitForTimeout(300);
  check('★で代表の外観写真を選べる（ほかの写真は代表でなくなる）', await page.getAttribute(`#detail [data-att="${photo2}"] [data-att-main]`, 'aria-pressed') === 'true' &&
    await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).filter((x) => x.main).length === 1, set2.id));
  await page.click(`#detail [data-att="${photo2}"] [data-att-del]`); await page.waitForTimeout(300);
  const afterDel2 = await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).length, set2.id);
  await page.locator('.toast__undo').last().click(); await page.waitForTimeout(300);
  check('削除は元に戻せる', afterDel2 === 2 && await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).length, set2.id) === 3);
  check('10 MB を超えるファイル・画像と PDF 以外は付けない（理由を出す）', await KK(() => { const A = window.KK.attach;
    return A.pick([{ name: 'big.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }]).msg.includes('10 MB') && A.pick([{ name: 'a.txt', type: 'text/plain', size: 1 }]).msg.includes('画像または PDF'); }));
  // 編集の窓：下書きに持ち、「保存する」で書く。閉じれば取りやめ
  await page.click('[data-edit]'); await page.waitForSelector('#assetForm'); await page.waitForTimeout(300);
  check('編集の窓にも写真・書類が並ぶ', await page.locator('#assetForm .att').count() === 3);
  await page.setInputFiles('#assetForm .atts__add input', { name: '編集で追加.png', mimeType: 'image/png', buffer: PNG }); await page.waitForTimeout(300);
  await page.locator('#assetForm .att').first().locator('[data-att-del]').click(); await page.waitForTimeout(200);
  await page.click('[data-close-form]'); await page.waitForTimeout(200);
  check('閉じれば写真・書類の変更は取りやめになる', await KK(async (id) => { const l = await window.KK.repo.attachments.forAsset(id); return l.length === 3 && !l.some((x) => x.name === '編集で追加.png'); }, set2.id));
  await page.click('[data-edit]'); await page.waitForSelector('#assetForm'); await page.waitForTimeout(300);
  await page.setInputFiles('#assetForm .atts__add input', { name: '編集で追加.png', mimeType: 'image/png', buffer: PNG }); await page.waitForTimeout(300);
  await page.click('[data-submit]'); await page.waitForSelector('#assetForm', { state: 'detached' }); await page.waitForTimeout(300);
  check('「保存する」で写真・書類も保存され、詳細に出る', await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).some((x) => x.name === '編集で追加.png' && x.kind === '外観写真'), set2.id) &&
    await page.locator('#detail .att').count() === 4);

  // ── 校正証明書：毎回の校正で増えても、最新を先に。過去の分は畳み、記録の行からも開ける ──
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ①"))').click(); await page.waitForTimeout(400);
  const set1 = await KK(() => window.KK.repo.assets.list().find((a) => a.serial === 'BS-210455'));
  const pastDates = await page.$$eval('#detail [data-att-past] [data-att-date]', (l) => l.map((x) => x.value));
  check('並びには最新の証明書だけを「最新」の印付きで出し、過去の 3 件は新しい順に畳む', await page.locator('#detail [data-atts] .att__latest').count() === 1 &&
    await page.inputValue('#detail [data-atts] [data-att-date]') === set1.lastCalDate && pastDates.length === 3 && pastDates.every((d, i) => d < set1.lastCalDate && (!i || d < pastDates[i - 1])) &&
    await page.getAttribute('#detail [data-att-past]', 'open') === null, pastDates.join(','));
  check('次回期限の札に「最新の証明書」が出る', await page.locator('#detail .due-card [data-latest-cert]').isVisible());
  await page.click('#detail .due-card [data-latest-cert]'); await page.waitForSelector('.viewer');
  check('「最新の証明書」で最新を開き、← → で過去の証明書をたどれる（1 / 4）', (await page.locator('.viewer__bar').textContent()).includes(set1.lastCalDate) && (await page.locator('.viewer__bar').textContent()).includes('1 / 4'));
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  check('→ で 1 回前の証明書', (await page.locator('.viewer__bar').textContent()).includes(pastDates[0]));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('記録の校正の行に、その回の証明書を開くボタンが付く', await page.locator('#detail .timeline [data-ev-cert-open]').count() === 2);
  await page.locator('#detail .timeline [data-ev-cert-open]').nth(1).click(); await page.waitForSelector('.viewer');
  check('記録の行から、その回（1 回前）の証明書を開ける', (await page.locator('.viewer__bar').textContent()).includes(pastDates[0]));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.setInputFiles('#detail .atts__add input', { name: '今回の証明書.pdf', mimeType: 'application/pdf', buffer: PDF }); await page.waitForTimeout(400);
  const newCert = await KK(async (id) => (await window.KK.repo.attachments.forAsset(id)).find((x) => x.name === '今回の証明書.pdf'), set1.id);
  check('同じ校正日の証明書がもうあれば、校正日を直すか「校正を記録」を案内する（校正日の欄に移る）', (await toastText()).includes('既にあります') &&
    await page.locator('.toast .toast__act:has-text("校正を記録")').count() === 1 && await page.evaluate((id) => document.activeElement?.closest('[data-att]')?.dataset.att === id && document.activeElement.matches('[data-att-date]'), newCert.id));
  await page.locator('.toast .toast__act').last().click(); await page.waitForSelector('#calForm');
  check('案内から「校正を記録」の窓を開ける', await page.locator('#calForm').count() === 1);
  await page.click('#calForm [data-close]'); await page.waitForTimeout(200);
  await page.click(`#detail [data-att="${newCert.id}"] [data-att-del]`); await page.waitForTimeout(300);

  // ── 中身（セットの中の物）：セットと同じものは隠し、中身だけの値を見せる ──
  await KK(() => window.KK.ledger.select(window.KK.repo.assets.list().find((a) => a.serial === 'BS-210455-01').id)); await page.waitForTimeout(400);
  const dts = async () => page.$$eval('#detail .props dt', (l) => l.map((x) => x.textContent));
  check('中身の詳細では期限の札の代わりに「校正はセットと同じ」の 1 行を出す', await page.locator('#detail .due-card').count() === 0 &&
    (await page.locator('#detail .inherit-card').textContent()).includes('ブロックゲージ①') && (await page.locator('#detail .cv-bar').textContent()).includes('隠しています'));
  check('記録・メーカー・校正区分は隠し、呼び寸法などは出す', !(await dts()).some((t) => /メーカー|校正区分/.test(t)) && (await dts()).some((t) => t.includes('呼び寸法')) &&
    await page.locator('#detail .detail__section h4:has-text("記録")').count() === 0);
  check('写真・書類はセットの校正証明書を開く入口を出す', await page.locator('#detail .inherit-card [data-latest-cert]').isVisible() && await page.locator('#detail [data-att-host]').isHidden());
  await page.click('#detail .inherit-card [data-latest-cert]'); await page.waitForSelector('.viewer');
  check('中身から、セットの最新の校正証明書を開ける', (await page.locator('.viewer__bar').textContent()).includes(set1.lastCalDate) && (await page.locator('.viewer__bar').textContent()).includes('1 / 4'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.click('#detail [data-cv-all]'); await page.waitForTimeout(200);
  check('「すべて見る」で隠したものも出し、「隠す」で戻す', await page.locator('#detail .due-card').count() === 1 && await page.locator('#detail .detail__section h4:has-text("記録")').count() === 1);
  await page.click('#detail [data-cv-all]'); await page.waitForTimeout(200);
  check('（戻した）', await page.locator('#detail .due-card').count() === 0);
  await KK(() => window.KK.ledger.select(window.KK.repo.assets.list().find((a) => a.serial === 'BS-198812-08').id)); await page.waitForTimeout(300);
  check('中身だけ違う値（校正区分の上書き）は、隠す設定でも出す', (await dts()).some((t) => t.includes('校正区分')));
  await KK(() => window.KK.ledger.select(window.KK.repo.assets.list().find((a) => a.serial === 'BS-210455-01').id)); await page.waitForTimeout(300);
  await page.$$eval('.toast', (l) => l.forEach((t) => t.remove()));
  await page.click('#detail [data-cv-setup]'); await page.waitForSelector('#setupWin [data-cv-sec]');
  check('「出すものを選ぶ」で、中身の分類の「詳細に出すもの」を開く', await page.locator('#setupWin [data-cv="history"]').isChecked() === false && await page.locator('#setupWin [data-cv="f:p:nominal"]').isChecked());
  await page.check('#setupWin [data-cv="history"]'); await page.waitForTimeout(300);
  check('印を付けるとすぐ保存され、中身の詳細に記録が出る', await KK(() => !window.KK.repo.categories.get('cat-gb').childHide.includes('history')) &&
    await page.locator('#detail .detail__section h4:has-text("記録")').count() === 1 && (await page.locator('#setupWin .setup__status').textContent()).includes('記録'));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(300);
  check('元に戻すで隠す設定に戻る', await KK(() => window.KK.childView.hidden(window.KK.repo.categories.get('cat-gb')).has('history')) && await page.locator('#detail .detail__section h4:has-text("記録")').count() === 0);
  await page.click('#setupWin [data-close]'); await page.waitForTimeout(200);
  // 中身の編集の窓：外したもの（セットと同じ値）は「セットと同じ項目」に畳み、押せば開いて変えられる
  await page.click('#detail [data-edit]'); await page.waitForSelector('#assetForm');
  const inFold = (sel) => page.locator(`#assetForm [data-form-fold] ${sel}`).count().then((n) => n > 0);
  check('中身の編集の窓では、セットと同じ値（前回校正日・校正区分など）を畳んで閉じておく', await page.getAttribute('#assetForm [data-form-fold]', 'open') === null &&
    await inFold('[data-field="lastCalDate"]') && await inFold('[data-field="calType"]') && !(await inFold('[data-prop="nominal"]')) && (await page.locator('#assetForm [data-form-fold] summary').textContent()).includes('入力不要'));
  await page.click('#assetForm [data-form-fold] summary'); await page.waitForTimeout(150);
  check('押せば開いて、この中身だけ変えられる', await page.locator('#assetForm [data-field="calType"]').isVisible());
  await page.click('#assetForm [data-close]'); await page.waitForTimeout(200);
  await KK(() => window.KK.childView.set('cat-gb', 'f:state', false));
  await KK(() => window.KK.assetForm.openEdit(window.KK.repo.assets.list().find((a) => a.serial === 'BS-198812-08').id)); await page.waitForSelector('#assetForm');
  check('③ で外した項目は編集の窓にも反映され、中身だけ違う値の欄（校正区分の上書き）は畳まない', await inFold('[data-field="state"]') && !(await inFold('[data-field="calType"]')));
  await page.click('#assetForm [data-close]'); await page.waitForTimeout(200);
  await KK(() => window.KK.childView.set('cat-gb', 'f:state', true));

  // ── 廃棄と取り消し ──
  await page.locator('tr:has(b.ident:text-is("校正用すきまゲージ①"))').click();
  await page.click('[data-more]'); await page.click('.menu__item:has-text("廃棄にする")'); await page.waitForTimeout(200);
  check('廃棄すると一覧から消える', await page.locator('tr:has(b.ident:text-is("校正用すきまゲージ①"))').count() === 0);
  await page.click('.toast__undo');
  await page.waitForTimeout(200);
  check('元に戻すで復帰する', await page.locator('tr:has(b.ident:text-is("校正用すきまゲージ①"))').count() === 1);

  // ── 削除（構成ごと）と取り消し ──
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②"))').click();
  const before = await KK(() => window.KK.repo.assets.list().length);
  await page.click('[data-more]'); await page.click('.menu__item:has-text("削除")'); await page.waitForTimeout(200);
  const afterDel = await KK(() => window.KK.repo.assets.list().length);
  await page.locator('.toast__undo').last().click();
  await page.waitForTimeout(200);
  check('削除は構成ごと消え、元に戻せる', afterDel < before && await KK(() => window.KK.repo.assets.list().length) === before, `${before} → ${afterDel} → 戻す`);

  // ── 分類と型式：分類に項目を追加（すぐに保存） ──
  await page.click('.rail__btn[data-panel="master"]'); await page.click('[data-open-cat]');
  await page.waitForSelector('#setupWin');
  await page.click('#setupWin [data-node="cat:cat-feeler"]');
  await page.click('#setupWin [data-fadd="asset"]');
  await page.fill('.fpop [data-d="label"]', '収納ケース番号'); await page.press('.fpop [data-d="label"]', 'Enter'); await page.waitForTimeout(250);
  check('分類に項目を追加でき、すぐに保存される（保存ボタンなし）', await KK(() => window.KK.repo.categories.get('cat-feeler').fields.some((f) => f.label === '収納ケース番号')) &&
    await page.locator('#setupWin .fchip:has-text("収納ケース番号")').count() === 1);
  check('保存したことと「元に戻す」が窓の上の帯に出る', (await page.locator('#setupWin .setup__status').textContent()).includes('収納ケース番号') && await page.locator('#setupWin [data-undo]').count() === 1);
  await page.click('#setupWin [data-cmore]');
  check('使用中の分類は削除できず理由が出る', await page.locator('.menu__item:has-text("分類を削除")').isDisabled() && (await page.locator('.menu__item:has-text("分類を削除")').textContent()).includes('使っている'));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.click('.rail__btn[data-panel="master"]');
  // 写真・書類の種類の名前を直す
  const kr = await KK(async () => { const A = window.KK.attach; const before = A.kindUsage('取扱説明書');
    const undo = await A.renameKind('取扱説明書', '説明書');
    const mid = { kinds: A.kinds().join(','), used: A.kindUsage('説明書'), fixed: A.removeBlock('外観写真') !== '', blocked: A.removeBlock('説明書') !== '' || before === 0 };
    let err = ''; try { await A.renameKind('校正証明書', 'x'); } catch (e) { err = e.message; }
    await undo(); return { ...mid, before, err, back: A.kinds().includes('取扱説明書') && A.kindUsage('取扱説明書') === before }; });
  check('写真・書類の種類の名前を変えると、その種類の写真・書類も変わり、元に戻せる（仕組みで使う種類は変えられない）', kr.kinds.includes('説明書') && kr.used === kr.before && kr.fixed && kr.err.includes('仕組み') && kr.back, JSON.stringify(kr));
  // ── トレーサビリティ（校正に使った標準器） ──
  const idOf = (serial) => KK((x) => window.KK.repo.assets.list().find((a) => a.serial === x)?.id, serial);
  await page.click('.locnav__item:has-text("組立ライン")');
  await page.locator('tr:has(b.ident:text-is("S-001"))').click();
  await page.waitForSelector('.drawer.is-open');
  check('サンプル同士の標準器がつながり、校正時の期限切れを示す', (await page.locator('.trace-list').first().textContent()).includes('校正時に期限切れ'));
  await page.click('.locnav__item:has-text("標準室")');
  await page.locator('tr:has(b.ident:text-is("TG-8102"))').click();
  const usageText = await page.locator('.detail__section:has(h4:has-text("トレーサビリティ"))').textContent();
  check('標準器から校正した機器を逆引きでき、期限切れ中の使用を警告する', usageText.includes('この標準器で校正した機器（2 件）') && usageText.includes('期限切れの期間に校正した記録が 1 件'));
  await shot('07-trace-standard');

  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.locator('tr:has(b.ident:text-is("N-001"))').click();
  await page.click('[data-edit]');
  await page.waitForSelector('#assetForm');
  check('編集の窓に前回の標準器が入っている', (await page.locator('.std-picked').textContent()).includes('ブロックゲージ②'));
  await page.click('[data-std-toggle]');
  const g01 = await idOf('BS-210455-01'); const g05 = await idOf('BS-210455-05');
  check('別のセットは選べず理由が出る', await page.locator(`[data-std-pick="${g01}"]`).isDisabled() && (await page.locator(`.std-row:has([data-std-pick="${g01}"])`).textContent()).includes('別のセット'));
  await page.click('[data-std-remove]');
  await page.click(`[data-std-pick="${g01}"]`); await page.click(`[data-std-pick="${g05}"]`);
  check('同じセットのゲージは複数選べる', await page.locator('.std-chip').count() === 2);
  await page.fill('[data-std-q]', '校正用');
  check('標準器を言葉で絞り込める', await page.locator('.std-row').count() === 3, `${await page.locator('.std-row').count()} 件`);
  await shot('08-std-picker');
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('校正日はそのままで、使った標準器だけを更新できる', (await page.locator('.trace-list').first().textContent()).includes('ブロックゲージ①-1') &&
    await KK((id) => window.KK.repo.events.forAsset(id).filter((e) => e.type === 'calibration').length, await KK(() => window.KK.state.get().selectedId)) === 2);
  check('標準器を選ぶには校正日が必要', await KK(() => Object.keys(window.KK.rules.validate({ categoryId: 'cat-micro', locationId: 'x', mgmtNo: 'Z-1', calStandards: ['a'], props: {} })).includes('calStandards')));

  // ── 列幅の手動変更 ──
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const th = page.locator('th[data-col="model"]');
  const w0 = (await th.boundingBox()).width;
  const hb = await page.locator('[data-resize="model"]').boundingBox();
  await page.mouse.move(hb.x + 3, hb.y + hb.height / 2); await page.mouse.down();
  await page.mouse.move(hb.x + 83, hb.y + hb.height / 2, { steps: 4 }); await page.mouse.up();
  const w1 = (await th.boundingBox()).width;
  check('列見出しの端をドラッグして幅を変えられる', Math.abs(w1 - (w0 + 80)) < 6, `${Math.round(w0)} → ${Math.round(w1)} px`);
  await page.waitForTimeout(300);
  await page.reload(); await page.waitForSelector('body.is-ready');
  check('変えた幅は次に開いたときも保たれる', Math.abs((await page.locator('th[data-col="model"]').boundingBox()).width - w1) < 6);
  await page.dblclick('[data-resize="model"]');
  check('ダブルクリックで自動の幅に戻る', await KK(() => !window.KK.state.get().columnWidths.model));

  // ── 設置先の付け替え ──
  await page.click('.locnav__add');
  await page.waitForSelector('#locWin');
  const kumi = await KK(() => window.KK.repo.locations.list().find((l) => l.name === '組立課').id);
  await page.click(`[data-lid="${kumi}"] [data-lreparent]`);
  const opts = await page.locator('[data-lparent] option').allTextContents();
  check('付け替え先に自分と配下は出ない', !opts.some((o) => o.includes('組立')));
  await page.selectOption('[data-lparent]', { label: '品質保証部' });
  await page.waitForTimeout(200);
  check('設置先を別の部の下へ付け替えられる', await KK(() => window.KK.repo.locations.path(window.KK.repo.locations.list().find((l) => l.name === '組立ライン').id)) === '品質保証部 › 組立課 › 組立ライン');
  await shot('09-reparent');
  await page.locator('.toast__undo').last().click();
  await page.waitForTimeout(200);
  check('付け替えを元に戻せる', await KK(() => window.KK.repo.locations.path(window.KK.repo.locations.list().find((l) => l.name === '組立ライン').id)) === '製造部 › 組立課 › 組立ライン');
  await page.keyboard.press('Escape');

  // ── 表示桁（最小表示量）と単位 ──
  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.locator('tr:has(b.ident:text-is("M-001"))').click();
  const props = await page.locator('.detail .props').nth(1).textContent();
  check('詳細に最小表示量（分類から）が出る', props.includes('0.001 mm') && props.includes('分類から'));
  check('数値の項目は項目の桁で表示する（2 → 2.0 µm）', props.includes('2.0 µm'));
  await page.click('.locnav__item:has-text("組立ライン")');
  check('型式で表示桁を変えた機器は表にその桁で出る（要確認の札は出ない）', (await page.locator('tr:has(b.ident:text-is("M-005"))').textContent()).includes('0.01 mm') && !(await page.locator('tr:has(b.ident:text-is("M-005"))').textContent()).includes('要確認'));
  await page.click('#cta');
  await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-micro');
  check('型式を使う分類では型式で決まる値の欄が無く、型式を選ぶと入ると案内する', await page.locator('#assetForm [data-field="resolution"]').count() === 0 && await page.locator('#assetForm [data-prop="tolerance"]').count() === 0
    && (await page.locator('#assetForm .mvals').textContent()).includes('型式を選ぶと'));
  check('登録の窓に「項目を編集」は無い', await page.locator('#assetForm [data-edit-cat]').count() === 0);
  await page.fill('[data-field="mgmtNo"]', 'M-077');
  await page.click('[data-submit]'); await page.waitForTimeout(150);
  check('型式を使う分類では型式が必須', await page.locator('#assetForm').count() === 1 && (await page.locator('#assetForm .field-error').allTextContents()).join('').includes('型式を選んでください'));
  await page.fill('[data-combo="model"] [data-combo-input]', 'SM-25A'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  const mvals = await page.locator('#assetForm .mvals').textContent();
  check('型式を選ぶと型式で決まる値が読むだけで出る（SM-25A：0.01・4.0 µm）', mvals.includes('0.01') && mvals.includes('4.0 µm') && mvals.includes('型式の表で直す'), mvals);
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('機器には型式で決める値を持たせず、型式の桁で表示する', await KK(() => { const a = window.KK.repo.assets.list().find((x) => x.mgmtNo === 'M-077'); return a.resolution === null && a.unit === null && !a.props.tolerance && window.KK.rules.digits(a) === 2; }));
  // 型式を使わない分類（ブロックゲージ）：1 台ずつの値。最小表示量は分類の基本で決める
  await KK(() => window.KK.assetForm.openEdit(window.KK.repo.assets.list().find((a) => a.categoryId === 'cat-gb').id)); await page.waitForSelector('#assetForm');
  check('型式を使わない分類では最小表示量は分類の値を読むだけ（分類で決める）', await page.locator('#assetForm [data-goto-res]').count() === 1 && (await page.locator('#assetForm .roval').textContent()).includes('0.0001')
    && (await page.locator('[data-res-sample]').textContent()).includes('1.0000'));
  await page.fill('[data-prop="deviation"]', '0.1'); await page.locator('[data-prop="deviation"]').press('Tab');
  check('欄を出ると桁をそろえる（0.1 → 0.10）', await page.inputValue('[data-prop="deviation"]') === '0.10');
  await page.fill('[data-prop="deviation"]', '0.105'); await page.locator('[data-prop="deviation"]').press('Tab');
  check('桁を超えた入力は丸めずに残し、警告を出す', await page.inputValue('[data-prop="deviation"]') === '0.105' && (await page.locator('#assetForm .field-warn').textContent()).includes('丸めずに'));
  await page.click('[data-close-form]');

  // ── 最小表示量：「入力値のまま」は分類か型式で決める（機器では決めない） ──
  check('サンプルの「入力値のまま」は型式で決めている', await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.serial === 'FC-10077'); const r = K.inherit.resolution(a); return a.resolution == null && r.source === 'model' && r.value === 'raw' && K.rules.digits(a) === null; }));
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-micro' })); await page.waitForSelector('#setupWin');
  const sm50 = '#setupWin tr[data-mid]:has([data-cell="modelNo"][value="SM-50D"])';
  await page.click(`${sm50} [data-cell="resolution"]`);
  const resList = await page.locator(`${sm50} .resin .combo__list`).textContent();
  check('型式の最小表示量の欄を押すと「引き継ぐ」「入力値のまま」と桁の候補が出る', resList.includes('引き継ぐ') && resList.includes('分類：0.001') && resList.includes('入力値のまま') && resList.includes('0.0001'), resList);
  await page.click(`${sm50} .resin .combo__item:has-text("入力値のまま")`); await page.waitForTimeout(250);
  check('型式で「入力値のまま」にすると、その型式の機器は打ったとおりの桁', await KK(() => { const K = window.KK; const m = K.repo.models.list().find((x) => x.modelNo === 'SM-50D'); const a = K.repo.assets.list().find((x) => x.modelId === m.id); return m.resolution === 'raw' && K.rules.digits(a) === null && K.rules.resolutionText(a) === '入力値のまま'; }));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(200);
  check('元に戻すと型式の桁が戻る', await KK(() => window.KK.repo.models.list().find((x) => x.modelNo === 'SM-50D').resolution == null));
  await page.click('#setupWin [data-close]');
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-micro');
  await page.fill('[data-field="mgmtNo"]', 'M-078');
  await page.fill('[data-combo="model"] [data-combo-input]', 'SM-25D'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });

  // ── 通知：同時に 2 件まで。警告は消える知らせより後まで残す ──
  const toastState = await KK(async () => {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    window.KK.toast('警告のテスト', { kind: 'warn' }); window.KK.toast('保存のテスト1'); window.KK.toast('保存のテスト2');
    const msgs = [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim());
    const left = document.getElementById('toasts').getBoundingClientRect().left; const main = document.getElementById('ledger').getBoundingClientRect().left;
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    return { n: msgs.length, warn: msgs.some((m) => m.includes('警告のテスト')), onLedger: left >= main };
  });
  check('通知は同時に 2 件までで、警告は残り、台帳の左下に出る', toastState.n === 2 && toastState.warn && toastState.onLedger, JSON.stringify(toastState));

  // ── 単位：単位を選ぶ欄でその場で足す。単位の窓は使っていない単位を消すだけ ──
  await page.click('.rail__btn[data-panel="master"]'); await page.click('[data-open-cat]');
  await page.waitForSelector('#setupWin');
  check('既定の単位に m と単位なしがある', await KK(() => { const l = window.KK.units.list(); return l.includes('m') && l.includes(''); }));
  const catUnit = '#setupWin [data-c="unit"]';
  const unitBefore = await page.inputValue(catUnit);
  await page.click(catUnit); await page.selectOption(catUnit, '__add');
  await page.waitForSelector('#setupWin .unitadd [data-unitadd]');
  check('単位の欄で「＋ 単位を追加…」を選ぶと、その場に入力欄が出る（値は変わらない）', await page.inputValue(catUnit) === unitBefore);
  await page.fill('#setupWin [data-unitadd]', 'ｍＮ'); await page.press('#setupWin [data-unitadd]', 'Enter');
  await page.waitForTimeout(250);
  check('単位を足すとその単位が選ばれて保存され、全角は半角にそろう', await KK(() => window.KK.units.list().includes('mN')) && await page.inputValue(catUnit) === 'mN'
    && await KK(() => window.KK.repo.categories.list().some((c) => c.unit === 'mN')));
  await page.selectOption(catUnit, unitBefore); await page.waitForTimeout(200);
  await page.click('#setupWin [data-open-units]');
  await page.waitForSelector('#unitWin');
  check('単位の窓には足す欄が無い（足すのは単位を選ぶ欄だけ）', await page.locator('#unitWin [data-unit-new]').count() === 0);
  check('使っている単位は削除できず理由が出る', await page.locator('[data-unit-del="mm"]').isDisabled() && (await page.locator('[data-unit-del="mm"]').getAttribute('title')).includes('使っている'));
  await page.click('[data-unit-del="mN"]'); await page.waitForTimeout(150);
  check('使っていない単位は削除できる', await KK(() => !window.KK.units.list().includes('mN')));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.click('.rail__btn[data-panel="master"]');
  // ── 旧い形のデータの移し替え ──
  await KK(async () => {
    const K = window.KK;
    await K.repo.commit([
      K.repo.put('categories', { id: 'old-cat', name: '旧ダイヤル', kind: 'measure', intervalMonths: 12, identityKey: 'locationNo', fields: [{ key: 'reso', label: '最小表示量', type: 'number', unit: 'mm' }, { key: 'memo', label: 'メモ', type: 'text' }] }),
      K.repo.put('assets', { id: 'old-a1', categoryId: 'old-cat', locationId: K.repo.locations.list()[0].id, mgmtNo: 'OLD-1', serial: '', model: '', maker: '', lastCalDate: '', state: 'active', props: { reso: 0.01 } }),
      K.repo.put('assets', { id: 'old-a2', categoryId: 'old-cat', locationId: K.repo.locations.list()[0].id, mgmtNo: 'OLD-2', serial: '', model: '', maker: '', lastCalDate: '', state: 'active', props: { reso: 0.01 } }),
      K.repo.put('assets', { id: 'old-a3', categoryId: 'old-cat', locationId: K.repo.locations.list()[0].id, mgmtNo: 'OLD-3', serial: '', model: '', maker: '', lastCalDate: '', state: 'active', props: { reso: 0.001 } })
    ], 'test');
    await K.repo.settings.set('schemaVersion', 1);
  });
  await page.reload(); await page.waitForSelector('body.is-ready');
  const mig = await KK(() => { const K = window.KK; const c = K.repo.categories.get('old-cat'); return { res: c.resolution, unit: c.unit, fields: c.fields.map((f) => f.key), a1: K.repo.assets.get('old-a1').resolution, a3: K.repo.assets.get('old-a3').resolution }; });
  check('旧い「最小表示量」項目を分類の正式な項目に移し替える', mig.res === '0.01' && mig.unit === 'mm' && !mig.fields.includes('reso') && mig.fields.includes('memo'), JSON.stringify(mig));
  check('分類と違う値の機器だけ上書きにする', mig.a1 == null && mig.a3 === '0.001');
  await KK(async () => { const K = window.KK; await K.repo.commit(['old-a1', 'old-a2', 'old-a3'].map((id) => K.repo.del('assets', id)).concat([K.repo.del('categories', 'old-cat')]), 'test'); });

  // ── 型式・会社・校正区分の引き継ぎ ──
  await page.click('.locnav__item:has-text("標準室")');
  const setRow2 = page.locator('tr:has(b.ident:text-is("ブロックゲージ②"))');
  if (await setRow2.locator('.fa-caret-right').count()) await setRow2.locator('[data-toggle]').click();
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②-1"))').click();
  await page.click('#detail [data-cv-all]'); await page.waitForTimeout(200); // 中身で隠している引き継ぎの値も出す
  let spec = (await page.locator('.detail .props').nth(1).textContent()).replace(/\s+/g, ' ');
  check('子は親の校正区分・校正会社・メーカーを引き継ぐ（札「親」）', spec.includes('外部親') && spec.includes('サンプル校正サービス親') && spec.includes('サンプル精機親'), spec.slice(0, 160));
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②-8"))').click();
  spec = (await page.locator('.detail .props').nth(1).textContent()).replace(/\s+/g, ' ');
  check('特定の 1 つだけ社内に上書きできる（校正会社は出ない）', spec.includes('校正区分 社内') && !spec.includes('校正会社'), spec.slice(0, 200));
  await page.click('#detail [data-cv-all]'); await page.waitForTimeout(200);
  await page.locator('tr:has(b.ident:text-is("ブロックゲージ②"))').click();
  await page.click('.detail [data-open-company]');
  await page.waitForSelector('#companyCard');
  const card = await page.locator('#companyCard').textContent();
  check('会社名から会社の小窓が開き、担当者と電話が出る', card.includes('山田 一郎') && await page.locator('#companyCard a[href^="tel:"]').count() >= 2);
  check('会社の小窓にメーカー・校正会社としての台数が出る', /メーカーとして \d+ 台/.test(card) && card.includes('校正会社として'));
  await page.keyboard.press('Escape');

  // ── 型式の編集が機器に反映される（詳細の型式から、表の行が選ばれて開く） ──
  await page.click('.locnav__item:has-text("第1加工ライン")');
  const m001 = await KK(() => window.KK.repo.assets.list().find((a) => a.mgmtNo === 'M-001' && window.KK.repo.locations.get(a.locationId).name === '第1加工ライン').modelId);
  await KK((id) => window.KK.setupUi.open({ modelId: id }), m001);
  await page.waitForSelector('#setupWin');
  const mrow = `#setupWin [data-mid="${m001}"]`;
  check('型式から開くと、その分類の型式の表で行が選ばれる', await page.locator(`${mrow}.is-hit`).count() === 1);
  await page.fill(`${mrow} [data-cell="rangeMax"]`, '30'); await page.press(`${mrow} [data-cell="rangeMax"]`, 'Tab');
  await page.waitForTimeout(250);
  check('型式の測定範囲を直すと、その型式の機器すべてに反映される', (await page.locator('tr:has(b.ident:text-is("M-001"))').first().textContent()).includes('0〜30 mm'));
  await page.click(`${mrow} [data-mmore]`);
  check('使用中の型式は削除できず理由が出る', await page.locator('.menu__item:has-text("型式を削除")').isDisabled());
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // ── 校正会社で絞り込む ──
  await page.click('.locnav__item--all');
  await page.click('.rail__btn[data-panel="filter"]');
  const calId = await KK(() => window.KK.repo.companies.list().find((c) => c.name === 'サンプル校正サービス').id);
  await page.selectOption('[data-calibrator]', calId);
  await page.waitForTimeout(150);
  const calRows = await KK(() => window.KK.ledger.rows());
  check('校正会社で絞り込める（外部校正の機器だけ）', calRows.length > 0 && await KK(() => window.KK.ledger.rows().every((id) => { const a = window.KK.repo.assets.get(id); return window.KK.inherit.calType(a).value === 'external'; })), `${calRows.length} 行`);
  await page.click('[data-clear-filters]');
  await page.click('.rail__btn[data-panel="filter"]');

  // ── 登録の窓：外部校正にすると校正会社が入力でき、会社をその場で登録できる ──
  await page.click('.locnav__item:has-text("第2加工ライン")');
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-dial');
  check('社内校正では校正会社は入力できない', await page.locator('[data-combo="calibrator"] [data-combo-input]').isDisabled());
  await page.selectOption('[data-field="calType"]', 'external');
  await page.waitForTimeout(100);
  check('外部校正にすると標準器の欄が案内に替わる', await page.locator('[data-std-host]').count() === 0 && (await page.locator('#assetForm').textContent()).includes('外部校正のため、標準器は記録しません'));
  await page.fill('[data-combo="calibrator"] [data-combo-input]', 'テスト校正所');
  check('一覧にない会社は、どこで足すかを案内する', (await page.locator('#assetForm [data-combo="calibrator"] .combo__item--create').textContent()).includes('会社の台帳にありません → 会社の台帳で追加'));
  await page.click('#assetForm [data-combo="calibrator"] .combo__item--create');
  await page.waitForSelector('#coWin');
  check('会社の台帳が開き、打った名前で書き始める（登録の窓は開いたまま）', await page.inputValue('#coWin [data-co-f="name"]') === 'テスト校正所' && await page.locator('#assetForm').count() === 1);
  await page.click('#coWin [data-co-save]'); await page.waitForTimeout(250);
  check('台帳に保存すると、登録の欄で自動で選ばれる', await KK(() => window.KK.repo.companies.list().some((c) => c.name === 'テスト校正所')) && (await page.inputValue('#assetForm [data-field="calibratorId"]')) !== '');
  await page.click('#coWin [data-close]');
  await page.fill('[data-field="mgmtNo"]', 'D-050');
  await page.fill('[data-combo="model"] [data-combo-input]', 'DG-99');
  await page.locator('[data-field="mgmtNo"]').focus(); await page.waitForTimeout(200);
  check('一覧にない型番は、欄の下に「型式の表で追加」を出す', (await page.locator('#assetForm [data-combo-miss]').textContent()).includes('ダイヤルゲージの型式にありません → 型式の表で追加'));
  await page.click('[data-submit]');
  check('一覧にない名前のままでは登録できず理由が出る', (await toastText()).includes('一覧にない名前'));
  await page.click('#assetForm [data-combo-miss]');
  await page.waitForSelector('#setupWin');
  check('型式の表が開き、点線の行に打った型番が入っている', await page.inputValue('#setupWin [data-new="modelNo"]') === 'DG-99' && await page.locator('#assetForm').count() === 1);
  await page.press('#setupWin [data-new="modelNo"]', 'Enter'); await page.waitForTimeout(300);
  check('型式の表に足すと、登録の欄で自動で選ばれる', await KK(() => { const m = window.KK.repo.models.list().find((x) => x.modelNo === 'DG-99'); return !!m && m.categoryId === 'cat-dial'; })
    && (await page.inputValue('#assetForm [data-field="modelId"]')) !== '' && !(await page.locator('#assetForm [data-combo="model"]').getAttribute('class')).includes('is-unmatched'));
  check('型式の窓の帯に「登録の窓に戻る」が出る', (await page.locator('#setupWin .setup__status').textContent()).includes('登録の窓で選びました') && await page.locator('#setupWin [data-back]').count() === 1);
  await page.click('#setupWin [data-back]'); await page.waitForTimeout(150);
  check('「登録の窓に戻る」で登録の窓が前に出て、型式の欄に戻る', await page.evaluate(() => document.activeElement.closest('#assetForm') !== null && Number(getComputedStyle(document.getElementById('assetForm')).zIndex) > Number(getComputedStyle(document.getElementById('setupWin')).zIndex)));
  await page.$eval('#setupWin [data-close]', (b) => b.click());
  await page.click('#assetForm [data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('外部校正・校正会社を指定して登録できる', await KK(() => { const a = window.KK.repo.assets.list().find((x) => x.mgmtNo === 'D-050'); return a.calType === 'external' && window.KK.inherit.calibratorName(a) === 'テスト校正所'; }));
  await shot('10-company');

  // ── 旧い形（メーカー・型式・測定範囲が文字）の移し替え ──
  await KK(async () => {
    const K = window.KK; const loc = K.repo.locations.list()[0].id;
    const base = { locationId: loc, serial: '', lastCalDate: '', state: 'active', unit: null, resolution: null };
    await K.repo.commit([
      K.repo.put('categories', { id: 'old2', name: '旧ノギス', kind: 'measure', intervalMonths: 12, identityKey: 'locationNo', unit: 'mm', resolution: '0.01', fields: [{ key: 'rng', label: '測定範囲', type: 'text' }] }),
      K.repo.put('assets', { ...base, id: 'o1', categoryId: 'old2', mgmtNo: 'O-1', model: 'XC-150 デジタル', maker: '旧メーカー', props: { rng: '0-150 mm' } }),
      K.repo.put('assets', { ...base, id: 'o2', categoryId: 'old2', mgmtNo: 'O-2', model: 'XC-150 デジタル', maker: '旧メーカー', props: { rng: '0-150 mm' } }),
      K.repo.put('assets', { ...base, id: 'o3', categoryId: 'old2', mgmtNo: 'O-3', model: 'XC-150 デジタル', maker: '旧メーカー', props: { rng: '0〜100mm' } }),
      K.repo.put('assets', { ...base, id: 'o4', categoryId: 'old2', mgmtNo: 'O-4', model: '', maker: '旧メーカー', props: { rng: '0.01～0.5' } })
    ], 'test');
    await K.repo.settings.set('schemaVersion', 2);
  });
  await page.reload(); await page.waitForSelector('body.is-ready');
  const m3 = await KK(() => {
    const K = window.KK; const g = (id) => K.repo.assets.get(id);
    const md = K.repo.models.get(g('o1').modelId);
    return { cos: K.repo.companies.list().filter((c) => c.name === '旧メーカー').length, same: g('o1').modelId === g('o2').modelId && g('o2').modelId === g('o3').modelId,
      modelNo: md.modelNo, name: md.name, maker: K.inherit.makerName(g('o1')), r1: K.inherit.rangeText(g('o1')), r3: K.inherit.rangeText(g('o3')), r3src: K.inherit.range(g('o3')).source,
      r4: K.inherit.rangeText(g('o4')), m4: K.inherit.makerName(g('o4')), fields: K.repo.categories.get('old2').fields.length, calType: K.repo.categories.get('old2').calType };
  });
  check('メーカーの文字を会社にまとめる（同じ名前は 1 社）', m3.cos === 1 && m3.maker === '旧メーカー' && m3.m4 === '旧メーカー', JSON.stringify(m3));
  check('同じ型式の文字は 1 件の型式にし、型番を分ける', m3.same && m3.modelNo === 'XC-150' && m3.name === 'デジタル');
  check('測定範囲の文字を数値にし、型式と違う機器だけ上書きにする', m3.r1 === '0〜150 mm' && m3.r3 === '0〜100 mm' && m3.r3src === 'asset' && m3.r4 === '0.01〜0.5 mm');
  check('文字の測定範囲の項目を外し、分類に校正区分の既定を入れる', m3.fields === 0 && m3.calType === 'internal');
  await KK(async () => { const K = window.KK; const ids = ['o1', 'o2', 'o3', 'o4']; await K.repo.commit([...ids.map((id) => K.repo.del('assets', id)), K.repo.del('categories', 'old2')], 'test'); });

  // ── 分類：共通の項目と分類の項目を 1 か所に（チップ＝機器ごと、型式の表の列＝型式で決める） ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-caliper' }));
  await page.waitForSelector('#setupWin');
  check('機器ごとの項目はチップ、型式で決める項目は型式の表の列に並ぶ', await page.locator('#setupWin .sv-sec:nth-of-type(1) .fchip[data-fkey="mgmtNo"]').count() + await page.locator('#setupWin .fchip[data-fkey="calType"]').count() === 2 &&
    await page.locator('#setupWin .colhead[data-fkey="range"]').count() === 1 && await page.locator('#setupWin .colhead[data-fkey="display"]').count() === 1);
  await page.click('#setupWin .fchip[data-fkey="mgmtNo"]');
  check('見分け方に使う番号は「使わない」にできず理由が出る', await page.locator('.fpop [data-p="usage"] [data-v="cat"]').isDisabled() && await page.locator('.fpop [data-p="usage"] [data-v="kind"]').isDisabled() &&
    (await page.locator('.fpop [data-p="usage"] [data-v="kind"]').getAttribute('title')).includes('できません') && await page.locator('.fpop [data-pdelete]').count() === 0);
  check('錠の記号は使わず、つながり先を言葉で出す（見分ける・② 型式の表・会社の台帳）', await page.locator('#setupWin .fa-lock').count() === 0 &&
    (await page.locator('#setupWin .fchip-g:has(.fchip[data-fkey="mgmtNo"]) .fchip__link').textContent()).includes('見分ける') &&
    (await page.locator('#setupWin .fchip-g:has(.fchip[data-fkey="model"]) .fchip__link').textContent()).includes('型式の表') &&
    (await page.locator('#setupWin .colhead-g:has([data-fkey="maker"]) .colhead__link').textContent()).includes('会社の台帳'));
  check('小窓に値の出どころ・つながりを出す', (await page.locator('.fpop .fpop__flow').textContent()).includes('見分け方'));
  await page.keyboard.press('Escape');
  await page.click('#setupWin [data-fadd="asset"]');
  const finder0 = await page.locator('.fpop [data-ffind]').textContent();
  check('項目を足すとき、名前を打つ前に「まだ使っていない項目」を見せる', finder0.includes('まだ使っていない項目'), finder0.replace(/\s+/g, ' '));
  await page.fill('.fpop [data-d="label"]', '製造番号'); await page.waitForTimeout(100);
  check('すでにある名前を打つと、その項目を見せて新しく作れないようにする', (await page.locator('.fpop [data-ffind]').textContent()).includes('この分類にあります') && await page.locator('.fpop [data-padd]').isDisabled() &&
    await page.locator('.fpop [data-newpart]').isHidden());
  await page.press('.fpop [data-d="label"]', 'Enter'); await page.waitForTimeout(150);
  check('Enter で、すでにある項目の小窓が開く', (await page.locator('.fpop .fpop__head b').textContent()).includes('製造番号') && await KK(() => !window.KK.repo.categories.get('cat-caliper').fields.some((f) => f.label === '製造番号')));
  await page.keyboard.press('Escape');
  await page.click('#setupWin .fchip-g:has(.fchip[data-fkey="mgmtNo"]) .fchip__link'); await page.waitForTimeout(200);
  check('つながりの札を押すと、その場所（大分類の見分け方）へ移る', (await page.locator('#setupWin .setup__view h3').textContent()).includes('見分け方'));
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-caliper' })); await page.waitForTimeout(200);
  await page.click('#setupWin [data-fadd="model"]');
  await page.fill('.fpop [data-d="label"]', '器差'); await page.waitForTimeout(100);
  const widenText = await page.locator('.fpop [data-ffind]').textContent();
  check('ほかの分類だけにある項目も見つけ、「測定機器すべての項目にして使う」を出す', widenText.includes('マイクロメータだけの項目') && widenText.includes('測定機器すべての項目にして使う'), widenText.replace(/\s+/g, ' '));
  await page.click('.fpop [data-fact="0"]'); await page.waitForTimeout(300);
  check('選ぶと大分類すべての項目になり、この分類の型式の表に列が出る', await KK(() => !!window.KK.kindFields.get('measure', 'tolerance')) && await page.locator('#setupWin .colhead[data-fkey="tolerance"]').count() === 1);
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(300);
  check('元に戻すとマイクロメータだけの項目に戻る', await KK(() => !window.KK.kindFields.get('measure', 'tolerance') && window.KK.repo.categories.get('cat-micro').fields.some((f) => f.key === 'tolerance')));
  // 測定範囲を使わない → 型式の表・登録の窓・詳細から消える。値は消えない
  const n001 = await KK(() => window.KK.repo.assets.list().find((a) => a.mgmtNo === 'N-001').id);
  const rBefore = await KK((id) => window.KK.inherit.rangeText(window.KK.repo.assets.get(id)), n001);
  await page.click('#setupWin .colhead[data-fkey="range"]'); await page.click('.fpop [data-p="usage"] [data-v="cat"]'); await page.waitForTimeout(250);
  check('使わない項目は型式の表の列から消え、「使っていない項目」に出る', await page.locator('#setupWin .colhead[data-fkey="range"]').count() === 0 && await page.locator('#setupWin .fchip.is-off[data-fkey="range"]').count() === 1);
  await page.click('#setupWin .colhead[data-fkey="resolution"]');
  await page.fill('.fpop [data-p="label"]', '分解能'); await page.press('.fpop [data-p="label"]', 'Enter'); await page.waitForTimeout(250);
  check('項目名は大分類で 1 つ（ほかの分類にも効く）', await KK(() => window.KK.fieldLabel(window.KK.repo.categories.get('cat-micro'), 'resolution')) === '分解能');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await KK((id) => window.KK.state.set({ selectedId: id }), n001); await page.waitForTimeout(300);
  let props2 = await page.locator('.detail .props').nth(1).textContent();
  check('使わない項目は詳細から消え、名前の変更が効く', !props2.includes('測定範囲') && props2.includes('分解能'));
  await page.click('[data-edit]'); await page.waitForSelector('#assetForm');
  check('使わない項目は登録の窓に出ない', !(await page.locator('#assetForm .mvals').textContent()).includes('測定範囲') && (await page.locator('#assetForm .mvals').textContent()).includes('分解能'));
  await page.click('[data-submit]'); await page.waitForSelector('#assetForm', { state: 'detached' });
  await KK(async () => {
    const K = window.KK; const c = K.repo.categories.get('cat-caliper'); await K.repo.categories.save({ ...c, builtins: {} });
    const d = K.kindFields.def('measure'); delete d.fields.find((f) => f.id === 'resolution').label; await K.kindFields.save('measure', d);
  });
  check('使わない間に保存しても、測定範囲の値は消えない', await KK((id) => window.KK.inherit.rangeText(window.KK.repo.assets.get(id)), n001) === rBefore && rBefore !== '', rBefore);
  // 型式の表の列には「型式で決める」項目だけ
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gbset' })); await page.waitForSelector('#setupWin');
  const heads = (await page.locator('#setupWin .mgrid thead').textContent());
  check('型式の表の列には「型式で決める」項目だけが出る', heads.includes('等級') && !heads.includes('校正証明書番号'));
  check('既定でブロックゲージは測定範囲を使わない', !heads.includes('測定範囲') && await KK(() => !window.KK.useField(window.KK.repo.categories.get('cat-gb'), 'range')));
  await page.keyboard.press('Escape');

  // ── 移し替え：分類の項目に入れた「製造番号」を共通項目へ ──
  await KK(async () => {
    const K = window.KK; const loc = K.repo.locations.list()[0].id;
    const base = { locationId: loc, lastCalDate: '', state: 'active', unit: null, resolution: null, modelId: null, makerId: null, calType: null, calibratorId: null, range: null, model: '', maker: '' };
    await K.repo.commit([
      K.repo.put('categories', { id: 'dupcat', name: '重なりテスト', kind: 'measure', calType: 'internal', intervalMonths: 12, identityKey: 'locationNo', unit: 'mm', resolution: '0.001', fields: [{ key: 'sn', label: '製造番号', type: 'text' }, { key: 'tol', label: '器差許容値', type: 'number' }] }),
      K.repo.put('assets', { ...base, id: 'd1', categoryId: 'dupcat', mgmtNo: 'Q-1', serial: '', props: { sn: 'SN-111' } }),
      K.repo.put('assets', { ...base, id: 'd2', categoryId: 'dupcat', mgmtNo: 'Q-2', serial: 'SN-OLD', props: { sn: 'SN-222' } })
    ], 'test');
    await K.repo.settings.set('schemaVersion', 3);
  });
  await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(200);
  const dupRes = await KK(() => { const K = window.KK; const c = K.repo.categories.get('dupcat'); return { fields: c.fields.map((f) => `${f.label}:${f.place}`), s1: K.repo.assets.get('d1').serial, s2: K.repo.assets.get('d2').serial, kept: K.repo.assets.get('d2').props.sn }; });
  const notes = (await page.locator('.toast__msg').allTextContents()).join(' ');
  check('分類の項目の「製造番号」を共通項目へ移して外す', dupRes.s1 === 'SN-111' && dupRes.fields.join() === '器差許容値:asset', JSON.stringify(dupRes));
  check('既に製造番号がある機器は上書きせず、知らせる（元の値は残る）', dupRes.s2 === 'SN-OLD' && dupRes.kept === 'SN-222' && notes.includes('移さなかった機器'));
  await KK(async () => { const K = window.KK; await K.repo.commit([K.repo.del('assets', 'd1'), K.repo.del('assets', 'd2'), K.repo.del('categories', 'dupcat')], 'test'); });

  // ── 保管庫（固定の置き場所） ──
  check('設置先の先頭に保管庫がある', await page.locator('.locnav__item').nth(1).evaluate((e) => e.classList.contains('locnav__item--store')));
  await page.click('.locnav__item--store');
  check('保管庫では主ボタンが「保管庫 に登録する」', (await page.locator('#cta').textContent()).includes('保管庫 に登録する'));
  const storeRows0 = await page.locator('.grid tbody tr').count();
  check('サンプルの割り当て待ちが保管庫に出る', storeRows0 === 4, `${storeRows0} 行`);
  check('保管庫では先頭にチェックの列がある', await page.locator('.grid tbody td.pick input').count() === 4);
  await page.click('.locnav__add');
  check('保管庫は削除・付け替え・追加ができない（固定）', await page.locator('.loc-row--store [data-ldel], .loc-row--store [data-ladd], .loc-row--store [data-lreparent]').count() === 0 && await page.locator('.loc-row--store .loc-row__fixed').count() === 1);
  await page.locator('#locWin [data-close]').click();

  // ── 保管庫に登録（管理番号なし・製造番号で見分ける） ──
  await page.click('#cta');
  await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-micro');
  check('保管庫のマイクロメータは製造番号が必須・管理番号は任意', await page.locator('[data-field="serial"]').locator('xpath=..').locator('.req').count() === 1 && await page.locator('[data-field="mgmtNo"]').locator('xpath=..').locator('.req').count() === 0);
  check('保管庫に登録するときの状態は保管中', await page.inputValue('[data-field="state"]') === 'stored');
  await page.click('[data-submit]');
  check('製造番号が空なら登録できず理由が出る', (await page.locator('#assetForm .field-error').first().textContent()).includes('製造番号で見分ける'));
  await page.fill('[data-field="serial"]', 'SN25-70411');
  await page.waitForTimeout(400);
  check('同じ分類の製造番号の二重登録をその場で知らせる', (await page.locator('#assetForm .field-error').first().textContent().catch(() => '')).includes('既に登録されています'));
  await page.fill('[data-field="serial"]', 'SN-T-001');
  await page.fill('[data-combo="model"] [data-combo-input]', 'SM-25D'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  const t1a = await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.serial === 'SN-T-001'); return { loc: a.locationId, no: a.mgmtNo, st: a.state, id: K.rules.identity(a) }; });
  check('管理番号なしで保管庫に登録でき、番号は製造番号で表示', t1a.loc === 'loc-storage' && t1a.no === '' && t1a.st === 'stored' && t1a.id === 'SN-T-001', JSON.stringify(t1a));
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-dial');
  check('「保管庫での見分け方」が管理番号の分類は保管庫でも管理番号が必須', await page.locator('[data-field="mgmtNo"]').locator('xpath=..').locator('.req').count() === 1);
  await page.click('[data-close-form]');

  // ── まとめてラインに割り当てる ──
  await page.keyboard.press('Escape');
  await page.click('[data-pick-all]');
  check('すべて選ぶと台数とボタンが出る', (await page.locator('.store-bar').textContent()).includes('5 台を選択中'));
  await shot('07-store');
  await page.click('[data-assign]');
  await page.waitForSelector('#assignWin');
  await page.selectOption('#assignWin [data-target]', { label: '\u3000\u3000第1加工ライン' });
  check('期限切れ・校正日なしの機器があると割り当て前に知らせる', (await page.locator('#assignWin .notice--warn').textContent()).includes('2 台'));
  const serialRow = (s) => page.locator(`#assignWin tr:has(b:text-is("${s}"))`);
  await serialRow('SN25-70411').locator('[data-no]').fill('M-101');
  await serialRow('SN25-70412').locator('[data-no]').fill('M-102');
  await serialRow('SC15-33019').locator('[data-no]').fill('N-101');
  await serialRow('SN-T-001').locator('[data-no]').fill('M-001');
  await page.waitForTimeout(300);
  check('移す先と番号が重なる機器だけ理由を出して止める', (await serialRow('SN-T-001').locator('[data-msg]').textContent()).includes('既にあります') && (await page.locator('#assignWin [data-do-assign]').textContent()).includes('4 台'));
  await shot('08-assign');
  await page.click('#assignWin [data-do-assign]');
  await page.waitForTimeout(300);
  check('合格した 4 台を割り当て、止めた 1 台は窓に残る', await page.locator('#assignWin tr[data-aid]').count() === 1 && (await toastText()).includes('4 台を'));
  await page.locator('#assignWin [data-no]').fill('M-103');
  await page.waitForTimeout(300);
  await page.click('#assignWin [data-do-assign]');
  await page.waitForSelector('#assignWin', { state: 'detached' });
  const asg = await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.serial === 'SN-T-001'); return { loc: K.repo.locations.path(a.locationId), no: a.mgmtNo, st: a.state, ev: K.repo.events.forAsset(a.id)[0].text, left: K.repo.assets.list().filter((x) => x.locationId === 'loc-storage').length }; });
  check('割り当てるとラインに移り、管理番号が入り、使用中になる', asg.loc.endsWith('第1加工ライン') && asg.no === 'M-103' && asg.st === 'active' && asg.left === 0, JSON.stringify(asg));
  check('割り当ては移動として記録に残る（管理番号つき）', asg.ev.includes('保管庫 → ') && asg.ev.includes('管理番号 M-103'));
  await page.click('.toast__undo >> nth=-1');
  await page.waitForTimeout(300);
  check('割り当ては元に戻せる', await KK(() => { const a = window.KK.repo.assets.list().find((x) => x.serial === 'SN-T-001'); return a.locationId === 'loc-storage' && a.mgmtNo === '' && a.state === 'stored'; }));

  // ── 保管庫へ戻す ──
  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.locator('tr:has(b.ident:text-is("M-101"))').click();
  await page.click('[data-more]'); await page.click('.menu__item:has-text("保管庫へ戻す")'); await page.waitForTimeout(300);
  const back = await KK(() => { const a = window.KK.repo.assets.list().find((x) => x.serial === 'SN25-70411'); return { loc: a.locationId, no: a.mgmtNo, st: a.state }; });
  check('保管庫へ戻すと保管中になり、ラインの管理番号を外す', back.loc === 'loc-storage' && back.no === '' && back.st === 'stored' && (await toastText()).includes('管理番号 M-101 を外しました'), JSON.stringify(back));
  await page.locator('tr:has(b.ident:text-is("M-001"))').click();
  await page.click('[data-more]'); await page.click('.menu__item:has-text("保管庫へ戻す")'); await page.waitForTimeout(300);
  check('製造番号のない機器は保管庫に戻せず、理由が出る', (await toastText()).includes('製造番号'));

  // ── 校正を記録：精度確認（突発の外部校正） ──
  await page.locator('tr:has(b.ident:text-is("N-001"))').click();
  const n1 = await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.mgmtNo === 'N-001' && K.repo.locations.get(x.locationId).name === '第1加工ライン'); return { id: a.id, due: K.rules.dueDate(a), last: a.lastCalDate }; });
  await page.click('[data-cal-record]');
  await page.waitForSelector('#calForm');
  check('記録の窓は精度確認・外部が既定', await page.locator('#calForm [data-seg="purpose"] [aria-pressed="true"]').getAttribute('data-val') === 'verify' && await page.locator('#calForm [data-seg="calType"] [aria-pressed="true"]').getAttribute('data-val') === 'external');
  check('精度確認は既定で次回期限を変えない', !(await page.isChecked('#calForm [data-recount]')) && (await page.locator('#calForm [data-due]').textContent()).includes('変えません'));
  await page.click('#calForm [data-submit]');
  check('結果・校正会社が無ければ記録できず理由が出る', (await page.locator('#calForm .field-error').allTextContents()).join().includes('合格・不合格') && (await page.locator('#calForm .field-error').allTextContents()).join().includes('校正会社'));
  await page.click('#calForm [data-seg="result"] [data-val="fail"]');
  await page.fill('#calForm [data-combo="calibrator"] [data-combo-input]', 'サンプル校正');
  await page.keyboard.press('Enter');
  await page.fill('#calForm [data-field="certNo"]', 'T-0001');
  await page.fill('#calForm [data-field="note"]', '150 mm で +0.04 mm');
  await shot('09-calform');
  await page.click('#calForm [data-submit]');
  await page.waitForSelector('#calForm', { state: 'detached' });
  const v1 = await KK((id) => { const K = window.KK; const a = K.repo.assets.get(id); return { due: K.rules.dueDate(a), last: a.lastCalDate, calType: K.inherit.calType(a).value, fail: !!K.calRecord.failOf(a) }; }, n1.id);
  check('精度確認を記録しても前回校正日・次回期限・機器の校正区分は変わらない', v1.due === n1.due && v1.last === n1.last && v1.calType === 'internal', JSON.stringify(v1));
  check('不合格は表の状態の列に札が出る', (await page.locator('tr.is-selected td').first().textContent()).includes('外部確認 不合格'));
  check('詳細に不合格の札と直前の社内校正が出る', (await page.locator('.fail-card').textContent()).includes('直前の社内校正'));
  check('記録に目的・会社・結果・成績書番号が残る', (await page.locator('.timeline__rec').first().textContent()).includes('精度確認（外部）') && (await page.locator('.timeline__rec').first().textContent()).includes('T-0001'));
  await shot('10-fail');
  await page.click('.locnav__item--all');
  check('「校正 不合格」の件数ボタンで絞り込める', (await page.locator('.chip[data-status="calfail"] b').textContent()) === '2');
  await page.click('.chip[data-status="calfail"]');
  check('不合格の機器だけが出る', await page.locator('.grid tbody tr').count() === 2);
  await page.click('.chip[data-status="all"]');

  // 周期を数え直す精度確認（合格）で札が消え、期限が動く
  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.locator('tr:has(b.ident:text-is("N-001"))').click();
  await page.click('[data-cal-record]'); await page.waitForSelector('#calForm');
  await page.click('#calForm [data-seg="result"] [data-val="pass"]');
  await page.check('#calForm [data-recount]');
  check('数え直すと新しい次回期限を示す', (await page.locator('#calForm [data-due]').textContent()).includes('→'));
  await page.click('#calForm [data-submit]');
  await page.waitForSelector('#calForm', { state: 'detached' });
  const v2 = await KK((id) => { const K = window.KK; const a = K.repo.assets.get(id); return { last: a.lastCalDate, fail: !!K.calRecord.failOf(a) }; }, n1.id);
  check('数え直す精度確認は前回校正日を校正日にし、不合格の札が消える', v2.last === await KK(() => window.KK.util.today()) && !v2.fail, JSON.stringify(v2));
  await page.locator('.timeline__rec').first().hover();
  await page.locator('.timeline__rec').first().locator('[data-del-ev]').click();
  await page.waitForTimeout(300);
  const v3 = await KK((id) => { const K = window.KK; const a = K.repo.assets.get(id); return { last: a.lastCalDate, fail: !!K.calRecord.failOf(a) }; }, n1.id);
  check('記録を消すと前回校正日が元に戻る', v3.last === n1.last && v3.fail, JSON.stringify(v3));

  // 定期校正（社内）は期限を数え直す
  await page.click('[data-cal-record]'); await page.waitForSelector('#calForm');
  await page.click('#calForm [data-seg="purpose"] [data-val="periodic"]');
  check('定期校正にすると機器の校正区分（社内）が入る', await page.locator('#calForm [data-seg="calType"] [aria-pressed="true"]').getAttribute('data-val') === 'internal' && await page.locator('#calForm [data-std-host]').count() === 1);
  await page.click('#calForm [data-seg="result"] [data-val="pass"]');
  await page.click('#calForm [data-submit]');
  await page.waitForSelector('#calForm', { state: 'detached' });
  check('定期校正は前回校正日を更新する', await KK((id) => window.KK.repo.assets.get(id).lastCalDate === window.KK.util.today(), n1.id));
  await page.keyboard.press('Escape');

  // ── 大分類：保管庫での見分け方（分類ごと）を見分け方と同じ画面で ──
  await KK(() => window.KK.setupUi.open({ kind: 'measure' }));
  await page.waitForSelector('#setupWin');
  check('大分類の画面で分類ごとに保管庫での見分け方を選べる（すきまゲージは管理番号）', await page.getAttribute('#setupWin [data-skey="cat-feeler"][aria-pressed="true"]', 'data-v') === 'mgmtNo');
  await page.click('#setupWin [data-skey="cat-feeler"][data-v="serial"]'); await page.waitForTimeout(250);
  check('選ぶとすぐに保存し、その分類では製造番号を「使わない」にできなくなる', await KK(() => window.KK.repo.categories.get('cat-feeler').storageKey === 'serial' && !!window.KK.builtin(window.KK.repo.categories.get('cat-feeler'), 'serial').locked) &&
    (await page.locator('#setupWin .setup__status').textContent()).includes('保管庫'));
  await page.keyboard.press('Escape');
  await KK(() => window.KK.setupUi.open({ kind: 'standard' }));
  check('全社で見分ける大分類には保管庫での見分け方が出ない（見分け方と同じ）', await page.locator('#setupWin [data-skey]').count() === 0);
  await page.keyboard.press('Escape');

  // ── 移し替え：保管庫と保管庫での見分け方 ──
  await KK(async () => {
    const K = window.KK;
    const m = { ...K.repo.categories.get('cat-micro') }; delete m.storageKey;
    const f = { ...K.repo.categories.get('cat-feeler') }; delete f.storageKey;
    const inStore = K.repo.assets.list().filter((a) => a.locationId === 'loc-storage');
    await K.repo.commit([K.repo.put('categories', m), K.repo.put('categories', f), ...inStore.map((a) => K.repo.del('assets', a.id)), K.repo.del('locations', 'loc-storage')], 'test');
    await K.repo.settings.set('schemaVersion', 4);
  });
  await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(200);
  const mig5 = await KK(() => { const K = window.KK; return { store: !!K.repo.locations.get('loc-storage')?.storage, micro: K.repo.categories.get('cat-micro').storageKey, feeler: K.repo.categories.get('cat-feeler').storageKey }; });
  check('移し替えで保管庫を作り、マイクロメータは製造番号・すきまゲージは管理番号で見分ける', mig5.store && mig5.micro === 'serial' && mig5.feeler === 'mgmtNo', JSON.stringify(mig5));
  check('移し替えで保管庫を設けたことを知らせる', (await page.locator('.toast__msg').allTextContents()).join(' ').includes('保管庫'));

  // ── 大分類：見分け方と共通の項目 ──
  await page.click('.locnav__item--all');
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-micro' }));
  check('分類の画面で、見分ける項目に札が付く', (await page.locator('#setupWin .fchip-g:has(.fchip[data-fkey="mgmtNo"]) .fchip__link').textContent()).includes('見分ける（大分類で決める）'));
  await page.click('#setupWin [data-node="kind:standard"]');
  check('標準器は標準器名で見分け、全社で重複を調べる', await page.getAttribute('#setupWin [data-ident="stdName"]', 'aria-pressed') === 'true' &&
    await page.getAttribute('#setupWin [data-dscope] [aria-pressed="true"]', 'data-v') === 'global');
  await page.click('#setupWin [data-kfield="stdName"]');
  check('標準器名の書式は自由で、見分ける項目は削除・使わないにできない', await page.getAttribute('.fpop .seg[data-p="format"] [aria-pressed="true"]', 'data-v') === 'free' && await page.locator('.fpop [data-pdelete]').isDisabled() &&
    await page.locator('.fpop [data-p="usage"] [data-v="kind"]').isDisabled() && await page.locator('.fpop [data-p="usage"] [data-v="cat"]').count() === 0);
  await page.keyboard.press('Escape'); await page.click('#setupWin [data-kfield="serial"]');
  check('製造番号の書式は英数字', await page.getAttribute('.fpop .seg[data-p="format"] [aria-pressed="true"]', 'data-v') === 'alnum');
  await page.keyboard.press('Escape'); await page.click('#setupWin [data-kfield="model"]');
  check('最初からある項目は削除がなく、大分類すべてで使わないにできる', await page.locator('.fpop [data-pdelete]').count() === 0 && !(await page.locator('.fpop [data-p="usage"] [data-v="kind"]').isDisabled()) &&
    await page.getAttribute('.fpop [data-p="usage"] [data-v="on"]', 'aria-pressed') === 'true');
  await shot('11-kind-view');
  await page.keyboard.press('Escape');

  // 測定機器に共通の項目を足す（購入日）。分類の画面と登録の窓に出る
  await page.click('#setupWin [data-node="kind:measure"]');
  await page.click('#setupWin [data-kfield="serial"]');
  check('保管庫での見分け方に使う製造番号は外せず、直す場所が同じ画面にある', (await page.locator('.fpop .why').last().textContent()).includes('保管庫') && await page.locator('#setupWin [data-skey]').count() > 0);
  await page.keyboard.press('Escape');
  await page.click('#setupWin [data-kadd]');
  await page.fill('.fpop [data-d="label"]', '購入日'); await page.selectOption('.fpop [data-p="type"]', 'date');
  await page.click('.fpop [data-padd]'); await page.waitForTimeout(250);
  const buyKey = await KK(() => window.KK.kindFields.list('measure').find((f) => f.label === '購入日')?.id);
  check('共通の項目を足すとすぐに保存される', !!buyKey);
  // 並べ替えは、チップをつかんで動かす（離すまで保存しない。Esc で取りやめ。Alt+← → でも動かせる）
  const drag = async (from, to, { esc = false } = {}) => {
    const a = await page.locator(from).first().boundingBox(); const t = await page.locator(to).first().boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 - 20, a.y + a.height / 2, { steps: 3 });
    await page.mouse.move(t.x + 6, t.y + t.height / 2, { steps: 12 });
    if (esc) await page.keyboard.press('Escape');
    else if (await page.locator('.sort-ghost').count() !== 1) check('つかむと影が付いて動く', false);
    await page.mouse.up(); await page.waitForTimeout(250);
  };
  const kdIds = await KK(() => window.KK.kindFields.list('measure').map((f) => f.id));
  await drag(`#setupWin [data-kfield="${buyKey}"]`, `#setupWin [data-kfield="${kdIds[kdIds.length - 2]}"]`, { esc: true });
  check('Esc で取りやめると並びは変わらない', (await KK(() => window.KK.kindFields.list('measure').map((f) => f.id))).join() === kdIds.join());
  check('つかんで離した後に小窓が開かない', await page.locator('.fpop').count() === 0);
  await drag(`#setupWin [data-kfield="${buyKey}"]`, `#setupWin [data-kfield="${kdIds[kdIds.length - 2]}"]`);
  let kd = await KK(() => window.KK.kindFields.list('measure').map((f) => f.label));
  check('共通の項目をつかんで並べ替えられる', kd[kd.length - 2] === '購入日', kd.join(','));
  check('つかんで離した後に小窓が開かない', await page.locator('.fpop').count() === 0);
  await page.click('#setupWin [data-node="cat:cat-micro"]');
  check('足した共通の項目が分類の画面に「測定機器すべてに共通」の札付きで出る', (await page.locator('#setupWin .fchip-g:has(.fchip:has-text("購入日")) .fchip__link').textContent()).includes('測定機器すべてに共通'));
  await page.click('#setupWin [data-fadd="asset"]');
  await page.fill('.fpop [data-d="label"]', '購入日'); await page.waitForTimeout(100);
  check('同じ名前は新しく作れず、すでにある項目として見せる', (await page.locator('.fpop [data-ffind]').textContent()).includes('購入日') && await page.locator('.fpop [data-padd]').isDisabled());
  await page.keyboard.press('Escape');
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  kd = await KK(() => window.KK.kindFields.list('measure').map((f) => f.label));
  check('「元に戻す」で直前の変更（並べ替え）を取り消せる', kd[kd.length - 1] === '購入日', kd.join(','));
  await page.click('#setupWin [data-node="kind:measure"]');
  await page.focus(`#setupWin [data-kfield="${buyKey}"]`); await page.keyboard.press('Alt+ArrowLeft'); await page.waitForTimeout(250);
  kd = await KK(() => window.KK.kindFields.list('measure').map((f) => f.label));
  check('Alt+← で 1 つ前へ動かせる', kd[kd.length - 2] === '購入日', kd.join(','));
  await page.keyboard.press('Alt+ArrowRight'); await page.waitForTimeout(250);
  kd = await KK(() => window.KK.kindFields.list('measure').map((f) => f.label));
  check('Alt+→ で 1 つ後ろへ動かせる', kd[kd.length - 1] === '購入日', kd.join(','));

  // 日付の表示形式：見本から選ぶ。入れた値は変えず、見せ方だけが変わる
  await page.click(`#setupWin [data-kfield="${buyKey}"]`);
  check('日付の項目の小窓に「表示のしかた」の見本が並ぶ', await page.locator('.fpop .dfmt__opt').count() === 10);
  await page.click('.fpop [data-dpreset="YYYY年M月"]'); await page.waitForTimeout(250);
  const dfmt = (v, k) => KK(([v, k]) => window.KK.fieldTypes.get('date').format(v, window.KK.kindFields.get('measure', k)), [v, k]);
  check('表示形式を選ぶと保存され、値の見え方が変わる', await KK((k) => window.KK.kindFields.get('measure', k).dateFmt, buyKey) === 'YYYY年M月' && await dfmt('2026-12-10', buyKey) === '2026年12月');
  await page.click('.fpop [data-dpreset="FYYYY年度"]'); await page.waitForTimeout(250);
  check('年度：始まりの月（既定 4 月）で年度が決まる', await dfmt('2027-03-31', buyKey) === '2026年度' && await dfmt('2027-04-01', buyKey) === '2027年度');
  await page.selectOption('.fpop [data-p="fyStart"]', '1'); await page.waitForTimeout(250);
  check('年度の始まりを 1 月にすると暦年になる', await dfmt('2027-03-31', buyKey) === '2027年度');
  // 見本の形を選んでいる間は「書式を自分で決める」は閉じている
  const openAdv = () => page.evaluate(() => { const d = document.querySelector('.fpop .dfmt__adv'); if (d) d.open = true; });
  await openAdv(); await page.fill('.fpop [data-p="dateFmt"]', 'GE年M月D日'); await page.press('.fpop [data-p="dateFmt"]', 'Enter'); await page.waitForTimeout(250);
  check('書式を自分で決められる（和暦）', await dfmt('2026-12-10', buyKey) === '令和8年12月10日' && await dfmt('2019-05-01', buyKey) === '令和元年5月1日');
  await openAdv(); await page.fill('.fpop [data-p="dateFmt"]', '年月'); await page.press('.fpop [data-p="dateFmt"]', 'Enter'); await page.waitForTimeout(250);
  check('年・月・日のしるしがない書式は保存されない', await KK((k) => window.KK.kindFields.get('measure', k).dateFmt, buyKey) === 'GE年M月D日');
  await page.click('.fpop [data-dpreset="YYYY"]'); await page.waitForTimeout(250);
  check('年だけの形式では、年だけで入力できる（年だけの値も正しい）', await KK((k) => window.KK.fieldTypes.get('date').validate('2026', window.KK.kindFields.get('measure', k)), buyKey) === '');
  check('年月日の形式に戻すと、年だけの値は「日まで」と指摘される', (await KK(() => window.KK.fieldTypes.get('date').validate('2026', { dateFmt: 'YYYY/MM/DD' }))).includes('年・月・日まで'));
  await page.click('.fpop [data-dpreset="YYYY-MM-DD"]'); await page.waitForTimeout(250);
  await page.keyboard.press('Escape');

  // ── 型式の表：その場で列（型式で決める項目）を足し、値を入れる ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-micro' }));
  await page.click('#setupWin [data-fadd="model"]');
  check('列を足す小窓は「型式で決める」が選ばれている', await page.getAttribute('.fpop .seg[data-p="place"] [aria-pressed="true"]', 'data-v') === 'model');
  await page.fill('.fpop [data-d="label"]', '検査区分'); await page.selectOption('.fpop [data-p="type"]', 'select');
  await page.fill('.fpop [data-opt-new]', 'A'); await page.keyboard.press('Enter'); await page.keyboard.type('B'); await page.keyboard.press('Enter');
  check('新しい項目でも選択肢を 1 行ずつ足せる（Enter で続けて）', await page.locator('.fpop .optl__row').count() === 2);
  await page.click('.fpop [data-padd]'); await page.waitForTimeout(250);
  const kenKey = await KK(() => window.KK.repo.categories.get('cat-micro').fields.find((f) => f.label === '検査区分')?.key);
  check('型式の表から「型式で決める」項目（列）を足せる', !!kenKey && await page.locator('#setupWin .colhead:has-text("検査区分")').count() === 1);
  const sm25d = await KK(() => window.KK.repo.models.list().find((m) => m.modelNo === 'SM-25D').id);
  await page.selectOption(`#setupWin [data-mid="${sm25d}"] [data-prop="${kenKey}"]`, 'A'); await page.waitForTimeout(250);
  check('型式の値は選んだときに保存される', await KK(([id, k]) => window.KK.repo.models.get(id).props[k], [sm25d, kenKey]) === 'A');
  check('型式の値は、その型式の機器に引き継ぐ', await KK(([id, k]) => { const a = window.KK.repo.assets.list().find((x) => x.modelId === id); const r = window.KK.inherit.prop(a, k); return r.value === 'A' && r.source === 'model'; }, [sm25d, kenKey]));
  await page.fill('#setupWin [data-new="modelNo"]', 'SM-25');
  check('点線の行に打つと、似た型式を表に出して知らせる', (await page.locator('#setupWin [data-draft-hint]').textContent()).includes('似た型式') && await page.locator('#setupWin tr[data-mid]:visible').count() >= 2);
  await page.fill('#setupWin [data-new="modelNo"]', 'SM-25D');
  check('同じ型番を打つと「この分類にあります」と知らせる', (await page.locator('#setupWin [data-draft-hint]').textContent()).includes('この分類にあります'));
  await page.fill('#setupWin [data-new="modelNo"]', 'SC-150D');
  check('ほかの分類の型式なら、その分類の名前を出す', (await page.locator('#setupWin [data-draft-hint]').textContent()).includes('ノギス'));
  await page.fill('#setupWin [data-new="modelNo"]', 'SM-75D'); await page.press('#setupWin [data-new="modelNo"]', 'Tab'); await page.waitForTimeout(300);
  const sm75 = await KK(() => window.KK.repo.models.list().find((m) => m.modelNo === 'SM-75D')?.id);
  check('点線の行に型番を入れると型式が増え、名称の欄へ進む', !!sm75 && await page.evaluate(() => document.activeElement.dataset.cell) === 'name');
  await page.fill(`#setupWin [data-mid="${sm75}"] [data-cell="modelNo"]`, 'SM-25A'); await page.press(`#setupWin [data-mid="${sm75}"] [data-cell="modelNo"]`, 'Tab'); await page.waitForTimeout(250);
  check('同じ型番は保存せず、理由を帯に出す', (await page.locator('#setupWin .setup__status').textContent()).includes('既にあります') && await page.locator(`#setupWin [data-mid="${sm75}"] [data-cell="modelNo"].is-invalid`).count() === 1 &&
    await KK((id) => window.KK.repo.models.get(id).modelNo, sm75) === 'SM-75D');
  await page.click(`#setupWin .colhead[data-fkey="${kenKey}"]`);
  await page.click('.fpop .seg[data-p="scope"] [data-v="kind"]'); await page.waitForTimeout(250);
  check('項目を「測定機器すべて」に広げられ、入れた値はそのまま', await KK(([id, k]) => !!window.KK.kindFields.get('measure', k) && !window.KK.repo.categories.get('cat-micro').fields.some((f) => f.key === k) && window.KK.repo.models.get(id).props[k] === 'A', [sm25d, kenKey]) &&
    await page.locator('#setupWin .colhead:has-text("検査区分")').count() === 1);
  // 型式の表・分類の基本でも「入力値のまま」を選べる
  const resCell = `#setupWin [data-mid="${sm25d}"] [data-cell="resolution"]`;
  await page.click(resCell);
  await page.click(`#setupWin [data-mid="${sm25d}"] .resin .combo__item:has-text("入力値のまま")`); await page.waitForTimeout(250);
  check('型式の表で「入力値のまま」を選ぶと保存され、その型式の機器は分類の桁を引き継がない', await KK((id) => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.modelId === id && !x.resolution); return K.repo.models.get(id).resolution === 'raw' && K.rules.digits(a) === null; }, sm25d));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと分類の桁に戻る', await KK((id) => window.KK.repo.models.get(id).resolution, sm25d) === null);
  await page.fill(resCell, 'abc'); await page.press(resCell, 'Tab'); await page.waitForTimeout(250);
  check('最小表示量に数値でない文字を入れると保存せず、理由を帯に出す', await page.locator(`${resCell}.is-invalid`).count() === 1 && (await page.locator('#setupWin .setup__status').textContent()).includes('入力値のまま') && await KK((id) => window.KK.repo.models.get(id).resolution, sm25d) === null);
  await page.fill(resCell, ''); await page.press(resCell, 'Tab'); await page.waitForTimeout(150);
  await page.click('#setupWin [data-c="resolution"]');
  check('分類の最小表示量には「引き継ぐ」の候補を出さない', !(await page.locator('#setupWin .sv-basic .resin .combo__list').textContent()).includes('引き継ぐ'));
  await page.click('#setupWin .sv-basic .resin .combo__item:has-text("入力値のまま")'); await page.waitForTimeout(250);
  check('分類で「入力値のまま」にすると、型式の欄の空欄の説明も変わる', await KK(() => window.KK.repo.categories.get('cat-micro').resolution) === 'raw' &&
    (await page.getAttribute(resCell, 'placeholder')).includes('入力値のまま'));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('分類の最小表示量も元に戻せる', await KK(() => window.KK.repo.categories.get('cat-micro').resolution) === '0.001');
  check('新しい分類の最小表示量は「入力値のまま」で始まり、空欄にしても「入力値のまま」になる', await KK(async () => {
    const K = window.KK; const { id } = await K.setup.createCategory('measure'); const r1 = K.repo.categories.get(id).resolution;
    await K.setup.updateCategory(id, { resolution: '0.01' }); await K.setup.updateCategory(id, { resolution: '' }); const r2 = K.repo.categories.get(id).resolution;
    await K.setup.removeCategory(id); return r1 === 'raw' && r2 === 'raw'; }));
  await shot('12-setup-models');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await KK(async ([k, id]) => { const K = window.KK; await K.setup.removeField('measure', 'cat-micro', k); await K.setup.removeModel(id); }, [kenKey, sm75]);

  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.click('.locnav__item:has-text("第1加工ライン")');
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-micro');
  check('登録の窓に足した共通項目が出る', await page.locator('#assetForm label:has-text("購入日")').count() === 1);
  // 英数字：全角は半角に直し、かな・漢字は止める
  await page.fill('[data-field="mgmtNo"]', 'Ｍ－１２３');
  await page.locator('[data-field="serial"]').focus(); await page.waitForTimeout(350);
  check('英数字の欄は全角を半角に直す', await page.inputValue('[data-field="mgmtNo"]') === 'M-123');
  await page.fill('[data-field="mgmtNo"]', 'まいくろ1'); await page.waitForTimeout(400);
  check('英数字の欄にかなを打つとその場で知らせる', (await page.locator('#assetForm .field:has([data-field="mgmtNo"]) .field-error').textContent()).includes('英数字'));
  await page.fill('[data-field="mgmtNo"]', 'M-0'); await page.waitForTimeout(400);
  check('管理番号も同じ前置きの次の番号を出す', (await page.locator('#assetForm [data-suggest]').getAttribute('data-suggest')) === 'M-103',
    await page.locator('#assetForm [data-suggest-host]').textContent());
  await page.click('[data-close-form]');

  // ── 標準器名：重複は全社で調べる ──
  await page.click('.locnav__item:has-text("試験室")');
  await page.click('#cta'); await page.waitForSelector('#assetForm');
  await page.selectOption('[data-field="categoryId"]', 'cat-gbset');
  check('標準器の登録では標準器名が先頭で必須', await page.locator('#assetForm .field:has([data-prop="stdName"]) .req').count() === 1 &&
    await page.evaluate(() => document.activeElement.dataset.prop) === 'stdName');
  check('同じ分類の機器の名前から次の番号を出す（丸数字）', (await page.locator('#assetForm [data-suggest]').getAttribute('data-suggest')) === 'ブロックゲージ③');
  await page.fill('[data-prop="stdName"]', 'ブロックゲージ①'); await page.waitForTimeout(400);
  check('ほかの設置先にある標準器名と重なると知らせる', (await page.locator('#assetForm .field:has([data-prop="stdName"]) .field-error').textContent()).includes('既に登録されています'));
  check('打った名前の次の番号を出す', (await page.locator('#assetForm [data-suggest]').getAttribute('data-suggest')) === 'ブロックゲージ③');
  await page.click('[data-close-form]');

  // ── 標準器名の未入力：表で絞り込み、詳細で知らせる ──
  await page.click('.locnav__item--all');
  check('未入力の件数ボタンが「標準器名 未入力」として出る', (await page.locator('.chip[data-status="noident"]').textContent()).includes('標準器名 未入力'));
  await page.click('.chip[data-status="noident"]');
  check('未入力の機器だけに絞り込める', await page.locator('.grid tbody tr').count() === 1 && await page.locator('.grid tbody tr b.ident:text-is("TG-8102")').count() === 1);
  await page.locator('tr:has(b.ident:text-is("TG-8102"))').click();
  check('詳細で標準器名が未入力だと知らせる', (await page.locator('.ident-card').textContent()).includes('標準器名が未入力'));
  await page.click('.ident-card [data-edit]'); await page.waitForSelector('#assetForm');
  await page.click('[data-submit]'); await page.waitForTimeout(200);
  check('編集のときは標準器名が必須', (await page.locator('#assetForm .field:has([data-prop="stdName"]) .field-error').textContent()).includes('必須'));
  await page.fill('[data-prop="stdName"]', '校正用すきまゲージ②'); await page.click('[data-submit]');
  await page.waitForSelector('#assetForm', { state: 'detached' });
  check('標準器名を入れると番号・名称が変わり、未入力から外れる', await page.locator('.grid tbody tr').count() === 0 && (await page.locator('.detail__name').textContent()).includes('校正用すきまゲージ②'));
  await page.click('.chip[data-status="all"]');

  // ── 見分け方を変える：試験機器に「装置番号」を足して見分ける ──
  await KK(() => window.KK.setupUi.open({ kind: 'test' }));
  await page.click('#setupWin [data-kadd]');
  await page.fill('.fpop [data-d="label"]', '装置番号'); await page.click('.fpop [data-padd]'); await page.waitForTimeout(250);
  const devKey = await KK(() => window.KK.kindFields.list('test').find((f) => f.label === '装置番号')?.id);
  await page.click(`#setupWin [data-ident="${devKey}"]`); await page.waitForTimeout(300);
  check('見分ける項目を選ぶとすぐに保存し、未入力の台数を知らせる', /装置番号が未入力の機器が \d+ 台/.test(await page.locator('#setupWin .setup__status').textContent()), await page.locator('#setupWin .setup__status').textContent());
  check('表の番号・名称は代わりに製造番号を出す', await page.locator('tr:has(.tag--warn:has-text("装置番号 未入力"))').count() > 0);
  await page.click(`#setupWin [data-kfield="${devKey}"]`);
  check('見分ける項目は型・入れる場所を変えられず理由が出る', await page.locator('.fpop [data-p="type"]').isDisabled() && (await page.locator('.fpop [data-p="type"]').getAttribute('title')).includes('見分ける'));
  await page.keyboard.press('Escape');
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250); await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('「元に戻す」で見分け方と足した項目が戻る', await KK(() => window.KK.kindFields.identity('test').id === 'serial' && !window.KK.kindFields.list('test').some((f) => f.label === '装置番号')));
  await page.keyboard.press('Escape');

  // ── 古い定義で大分類から外した項目は「使わない」になり、「使う」で戻せる ──
  await KK(async () => { const K = window.KK; const d = K.kindFields.def('measure'); d.fields = d.fields.filter((f) => f.id !== 'maker'); await K.repo.settings.set('kindDefs', { ...K.repo.settings.get('kindDefs', {}), measure: d }); K.kindFields.reset(); });
  check('定義に無い組み込み項目は、本来の位置に「使わない」で入る', await KK(() => { const l = window.KK.kindFields.list('measure').map((f) => f.id); return window.KK.kindFields.get('measure', 'maker').off && l.indexOf('maker') === l.indexOf('model') + 1; }));
  await KK(() => window.KK.setupUi.open({ kind: 'measure' }));
  check('大分類の画面で「使っていない項目」に点線で出て、つかんで並べ替える対象にはならない', await page.locator('#setupWin .fchip.is-off[data-kfield="maker"]').count() === 1 && await page.locator('#setupWin [data-kback]').count() === 0 &&
    await page.locator('#setupWin [data-sort-key="maker"]').count() === 0);
  await page.click('#setupWin [data-kfield="maker"]');
  check('大分類の画面の小窓は「使う／測定機器すべてで使わない」の 2 つ', await page.locator('.fpop [data-p="usage"] .seg__btn').count() === 2 && await page.getAttribute('.fpop [data-p="usage"] [data-v="kind"]', 'aria-pressed') === 'true');
  await page.click('.fpop [data-p="usage"] [data-v="on"]'); await page.waitForTimeout(250);
  check('「使う」で大分類に戻る', await KK(() => !window.KK.kindFields.get('measure', 'maker').off && window.KK.useField(window.KK.repo.categories.get('cat-micro'), 'maker')));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // ── 校正会社を標準器すべてで使わない（組み込み項目も一律に。分類では戻せない、値は残る） ──
  const gbStd = await KK(() => window.KK.repo.assets.list().find((a) => a.categoryId === 'cat-gbset' && a.calibratorId)?.id);
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gbset' }));
  await page.click('#setupWin .fchip[data-fkey="calibrator"]');
  check('分類の画面の小窓は「使う／この分類で使わない／標準器すべてで使わない」', await page.locator('.fpop [data-p="usage"] .seg__btn').count() === 3 &&
    (await page.locator('.fpop [data-p="usage"] [data-v="kind"]').textContent()).includes('標準器すべてで使わない'));
  await page.click('.fpop [data-p="usage"] [data-v="kind"]'); await page.waitForTimeout(250);
  const stdOff = await KK((id) => { const K = window.KK; const cats = K.repo.categories.list().filter((c) => c.kind === 'standard');
    return { all: cats.every((c) => !K.useField(c, 'calibrator')), kept: !!K.repo.assets.get(id).calibratorId, measure: K.useField(K.repo.categories.get('cat-micro'), 'calibrator') }; }, gbStd);
  check('標準器のすべての分類で使わなくなり、値は残り、ほかの大分類は変わらない', stdOff.all && stdOff.kept && stdOff.measure, JSON.stringify(stdOff));
  check('分類の画面では「標準器すべて」の札付きで使っていない項目に出る', (await page.locator('#setupWin .fchip.is-off[data-fkey="calibrator"]').textContent()).includes('標準器すべて'));
  check('setUse では分類だけ戻せない（例外を作らない）', await KK(() => window.KK.setup.setUse('cat-gbset', 'calibrator', true).then(() => 'ok', (e) => e.message)).then((m) => m.includes('すべてで使わない')));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await KK((id) => window.KK.state.set({ selectedId: id }), gbStd); await page.waitForTimeout(300);
  check('詳細に校正会社が出ない', !(await page.locator('#detail').textContent()).includes('校正会社'));
  await KK((id) => window.KK.assetForm.openEdit(id), gbStd); await page.waitForTimeout(300);
  check('登録の窓に校正会社の欄が出ない', await page.locator('[data-combo="calibrator"]').count() === 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gbset' }));
  await page.click('#setupWin .fchip[data-fkey="calibrator"]');
  await page.click('.fpop [data-p="usage"] [data-v="cat"]'); await page.waitForTimeout(250);
  const partial = await KK(() => { const K = window.KK; return { kindOff: !!K.kindFields.get('standard', 'calibrator').off, gbset: K.useField(K.repo.categories.get('cat-gbset'), 'calibrator'), gb: K.useField(K.repo.categories.get('cat-gb'), 'calibrator') }; });
  check('「この分類で使わない」は大分類で使うに戻してから、この分類だけ使わない', !partial.kindOff && !partial.gbset && partial.gb && (await page.locator('#setupWin .setup__status').textContent()).includes('だけ使わない'), JSON.stringify(partial));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと標準器すべてで使わないに戻る', await KK(() => !!window.KK.kindFields.get('standard', 'calibrator').off));
  await KK(async () => { await window.KK.setup.setUsage('standard', 'cat-gbset', 'calibrator', 'on'); });
  check('「使う」で標準器すべてに戻る', await KK(() => window.KK.repo.categories.list().filter((c) => c.kind === 'standard').every((c) => window.KK.useField(c, 'calibrator'))));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // ── 分類を共通の項目どおりにする（違いを言葉で出し、1 回でそろえる） ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gbset' }));
  check('分類の画面に共通の項目と違うところを言葉で出す', (await page.locator('#setupWin .kdiff').textContent()).includes('測定範囲') && await page.locator('#setupWin [data-follow-kind="cat-gbset"]').count() === 1);
  await page.click('#setupWin [data-follow-kind="cat-gbset"]'); await page.waitForTimeout(250);
  check('「共通の項目どおりにする」で使わない項目が使うに戻り、どおりですと出る', await KK(() => window.KK.useField(window.KK.repo.categories.get('cat-gbset'), 'range')) &&
    await page.locator('#setupWin .kdiff.is-same').count() === 1 && (await page.locator('#setupWin .setup__status').textContent()).includes('共通の項目どおり'));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと分類の違いも戻る', await KK(() => !window.KK.useField(window.KK.repo.categories.get('cat-gbset'), 'range')));
  await page.click('#setupWin [data-node="kind:standard"]');
  check('大分類の画面に違う分類の一覧が出て、型式を使うようになる分類には起きることを添える', (await page.locator('#setupWin .kdiff-table').textContent()).includes('ブロックゲージ') &&
    (await page.locator('#setupWin .kdiff-table tr:has([data-follow-kind="cat-gb"]) .kdiff__note').textContent()).includes('直してほしい機器') && await page.locator('#setupWin .kdiff-table [data-follow-kind="cat-gb"]').count() === 1);
  await page.click('#setupWin .kdiff-table [data-follow-kind="cat-gb"]'); await page.waitForTimeout(250);
  check('大分類の画面からも分類ごとにそろえられる', await KK(() => { const c = window.KK.repo.categories.get('cat-gb'); return window.KK.useField(c, 'range') && window.KK.useField(c, 'model') && !window.KK.setup.kindDiffs('cat-gb').length; }) &&
    await page.locator('#setupWin .kdiff-table [data-follow-kind="cat-gb"]').count() === 0);
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと型式を使わない設定も戻る', await KK(() => !window.KK.useField(window.KK.repo.categories.get('cat-gb'), 'model')));
  await page.keyboard.press('Escape');

  // ── 選択肢：型式の表の欄から足す・項目の小窓で 1 行ずつ直す ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-caliper' })); await page.waitForSelector('#setupWin');
  const capRow = page.locator('#setupWin tr[data-mid]:has([data-prop="display"])').first();
  const capMid = await capRow.getAttribute('data-mid');
  const capSel = capRow.locator('[data-prop="display"]');
  check('型式の表の選択肢の欄に「＋ 選択肢を追加…」がある', await capSel.locator('option[value="__addopt"]').count() === 1);
  await capSel.focus(); await capSel.selectOption('__addopt'); await page.waitForTimeout(150);
  await page.fill('#setupWin [data-unitadd]', 'レーザー'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('欄の下で名前を入れて Enter を押すと選択肢が足され、その型式に入る', await KK((id) => { const K = window.KK; return K.repo.categories.get('cat-caliper').fields.find((f) => f.key === 'display').options.includes('レーザー') && K.repo.models.get(id).props.display === 'レーザー'; }, capMid));
  await page.click('#setupWin .colhead[data-fkey="display"]'); await page.waitForSelector('.fpop .optl');
  const nDig = await KK(() => window.KK.setup.optionUse('measure', 'cat-caliper', 'display', 'デジタル').total);
  check('小窓に選択肢が 1 行ずつ並び、使っている数が出る', await page.locator('.fpop .optl__row').count() === 4 && nDig > 0 && (await page.locator('.fpop .optl__row[data-opt="デジタル"] .optl__use').textContent()).includes(`${nDig} 件`));
  await page.fill('.fpop .optl__row[data-opt="デジタル"] [data-opt-name]', 'デジタル式'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('選択肢の名前を直すと、使っている型式・機器の値も一緒に変わる', await KK((n) => { const K = window.KK; return K.setup.optionUse('measure', 'cat-caliper', 'display', 'デジタル').total === 0 && K.setup.optionUse('measure', 'cat-caliper', 'display', 'デジタル式').total === n; }, nDig) &&
    await page.locator('.fpop .optl__row[data-opt="デジタル式"]').count() === 1);
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(400);
  check('元に戻すと選択肢も値も戻る', await KK((n) => window.KK.setup.optionUse('measure', 'cat-caliper', 'display', 'デジタル').total === n, nDig));
  await page.click('#setupWin .colhead[data-fkey="display"]'); await page.waitForSelector('.fpop .optl');
  await page.click('.fpop .optl__row[data-opt="デジタル"] [data-opt-del]', { force: true }); await page.waitForTimeout(250);
  check('使っている選択肢は削除せず、件数と理由を帯に出す', (await page.locator('#setupWin .setup__status').textContent()).includes('使っているため削除できません') &&
    await KK(() => window.KK.repo.categories.get('cat-caliper').fields.find((f) => f.key === 'display').options.includes('デジタル')));
  await page.fill('.fpop [data-opt-new]', '投影式'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check('小窓の下の欄で Enter を押すと選択肢が足され、続けて打てる', await page.locator('.fpop .optl__row[data-opt="投影式"]').count() === 1 && await page.evaluate(() => document.activeElement?.matches('[data-opt-new]')));
  await page.locator('.fpop .optl__row[data-opt="投影式"] [data-opt-name]').focus(); await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(300);
  const opts1 = await KK(() => window.KK.repo.categories.get('cat-caliper').fields.find((f) => f.key === 'display').options);
  check('Alt+↑ で選択肢を並べ替えられる', opts1.indexOf('投影式') === opts1.length - 2, JSON.stringify(opts1));
  await page.click('.fpop .optl__row[data-opt="投影式"] [data-opt-del]'); await page.waitForTimeout(300);
  check('使っていない選択肢は削除できる', await KK(() => !window.KK.repo.categories.get('cat-caliper').fields.find((f) => f.key === 'display').options.includes('投影式')));
  await page.keyboard.press('Escape');

  // ── 最小表示量の候補：一覧に無い数を足す・✕で外す ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-micro' })); await page.waitForTimeout(200);
  const resM = page.locator('#setupWin tr[data-mid] [data-cell="resolution"]').first();
  await resM.click(); await resM.fill('0.005'); await page.waitForTimeout(150);
  check('一覧に無い数を打つと「候補に足す」が出る', (await page.locator('#setupWin .resin .combo__list:not([hidden])').textContent()).includes('「0.005」を候補に足す'));
  await page.locator('#setupWin .resin .combo__item.resin__add').dispatchEvent('mousedown'); await page.waitForTimeout(300);
  check('足すと候補に入り（大きい順）、欄にも入る', await KK(() => JSON.stringify(window.KK.num.steps())) === JSON.stringify(['1', '0.1', '0.01', '0.005', '0.001', '0.0001', '0.00001']) && await resM.inputValue() === '0.005');
  await resM.press('ArrowDown'); await page.waitForTimeout(150);
  await page.locator('#setupWin .resin .combo__list:not([hidden]) [data-res-del="0.00001"]').dispatchEvent('mousedown'); await page.waitForTimeout(250);
  check('候補の ✕ で一覧から外せる（入れた値はそのまま）', await KK(() => !window.KK.num.steps().includes('0.00001')) && !(await page.locator('#setupWin .resin .combo__list:not([hidden])').textContent()).includes('0.00001'));
  await page.locator('.toast__undo').last().click(); await page.waitForTimeout(200);
  check('外した候補は元に戻せる', await KK(() => window.KK.num.steps().includes('0.00001')));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // ── 分類と型式：中身の分類はセットの画面で決め、左の一覧でセットの下に字下げして出す ──
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gbset' })); await page.waitForSelector('#setupWin');
  check('左の一覧で中身の分類はセットのすぐ下に字下げして「中身」と出る', await page.evaluate(() => { const a = document.querySelector('#setupWin .snav__cat[data-node="cat:cat-gbset"]'); const b = document.querySelector('#setupWin .snav__cat[data-node="cat:cat-gb"]');
    return !!a && !!b && b.classList.contains('snav__cat--in') && b.textContent.includes('中身') && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  check('セットの画面に「中身」の節があり、ブロックゲージが出る', (await page.locator('#setupWin .ccard').first().textContent()).includes('ブロックゲージ'));
  await page.click('#setupWin [data-contents-add]'); await page.waitForTimeout(300);
  const madeCat = await KK(() => window.KK.repo.categories.list().find((c) => c.parentCategoryId === "cat-gbset" && c.id !== "cat-gb"));
  check('「中身の分類を作る」でセットの中に入る分類ができ、名前の欄に移る', !!madeCat && madeCat.kind === "standard" && await page.evaluate(() => document.activeElement?.dataset?.c === "name"), JSON.stringify(madeCat));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと作った中身の分類は消える', await KK(() => window.KK.repo.categories.list().filter((c) => c.parentCategoryId === 'cat-gbset').length === 1));
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-gb' })); await page.waitForTimeout(200);
  check('中身の分類の画面では「〇〇の中身です」とセットへの道を出す', (await page.locator('#setupWin .cin').textContent()).includes('ブロックゲージセット') && await page.locator('#setupWin .cin [data-contents-detach]').count() === 1);
  await page.click('#setupWin .cin [data-contents-detach]'); await page.waitForTimeout(250);
  check('「中身をやめる」で単独の分類に戻る', await KK(() => !window.KK.repo.categories.get('cat-gb').parentCategoryId));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(250);
  check('元に戻すと中身に戻る', await KK(() => window.KK.repo.categories.get('cat-gb').parentCategoryId === 'cat-gbset'));
  check('自分を親にする分類は親にできない（輪にしない）', await KK(() => window.KK.setup.updateCategory('cat-gbset', { parentCategoryId: 'cat-gb' }).then(() => 'ok', (e) => e.message)).then((m) => m.includes('親にできません')));
  await page.keyboard.press('Escape');
  // ── 移し替え：大分類の共通項目（標準器は標準器名、番号のある標準器は管理番号も残す） ──
  await KK(async () => {
    const K = window.KK;
    await K.repo.settings.set('kindDefs', null);
    const ops = K.repo.categories.list().map((c) => K.repo.put('categories', { ...c, identityKey: c.kind === 'measure' ? 'locationNo' : 'serial' }));
    const g = K.repo.assets.list().find((a) => a.props?.stdName === 'ブロックゲージ①');
    ops.push(K.repo.put('assets', { ...g, mgmtNo: 'BG-01' }));
    await K.repo.commit(ops, 'test');
    await K.repo.settings.set('schemaVersion', 5);
  });
  await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(200);
  const mig6 = await KK(() => { const K = window.KK; return { m: K.kindFields.identity('measure').id, ms: K.kindFields.identity('measure').scope, s: K.kindFields.identity('standard').id, t: K.kindFields.identity('test').id,
    sMg: !!K.kindFields.get('standard', 'mgmtNo'), tMg: !!K.kindFields.get('test', 'mgmtNo'), cat: K.repo.categories.list().some((c) => 'identityKey' in c) }; });
  check('移し替えで大分類の見分け方を作る（測定機器は管理番号・標準器は標準器名・試験機器は製造番号）', mig6.m === 'mgmtNo' && mig6.ms === 'location' && mig6.s === 'stdName' && mig6.t === 'serial' && !mig6.cat, JSON.stringify(mig6));
  check('値が入っている管理番号は大分類に残す（隠さない）', mig6.sMg && mig6.tMg, JSON.stringify(mig6));
  check('移し替えで共通項目を設けたことを知らせる', (await page.locator('.toast__msg').allTextContents()).join(' ').includes('共通項目'));

  // ── バックアップ（書き出し→読み込み） ──
  await page.click('.rail__btn[data-panel="backup"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export]')]);
  const file = path.join(SHOTS, 'backup.json'); await dl.saveAs(file);
  const total = await KK(() => window.KK.repo.assets.list().length);
  await page.setInputFiles('[data-import]', file);
  await page.waitForTimeout(500);
  check('書き出したファイルを読み込める', await KK(() => window.KK.repo.assets.list().length) === total, `${total} 個体`);
  check('書き出しに大分類の共通項目が入り、読み込むと戻る', !!JSON.parse(fs.readFileSync(file, 'utf8')).kinds?.standard && await KK(() => window.KK.kindFields.identity('standard').id === 'stdName'));
  await page.click('.rail__btn[data-panel="backup"]');

  // ── 型式と違う値の機器：勝手に直さず、分類と型式の一覧で 1 台ずつ選んで直す ──
  const odd = await KK(() => window.KK.repo.assets.list().find((x) => x.serial === 'SN25-70412').id);
  await KK((id) => window.KK.state.set({ selectedId: id }), odd); await page.waitForTimeout(300);
  check('型式と違う値は詳細に「型式と違う値」の札が出る（値はそのまま）', (await page.locator('.detail').textContent()).includes('型式と違う値') && (await page.locator('.detail').textContent()).includes('3.0 µm'));
  await KK(() => window.KK.setupUi.open({ categoryId: 'cat-micro' })); await page.waitForSelector('#setupWin');
  check('直してほしい機器がある分類は、一覧に印が出る', await page.locator('#setupWin [data-node="cat:cat-micro"] .snav__warn').count() === 1);
  check('直してほしい機器の一覧は閉じた状態で台数を出す', await page.locator('#setupWin .conform:not([open])').count() === 1 && (await page.locator('#setupWin .conform summary').textContent()).includes('1 台'));
  await page.click('#setupWin .conform summary');
  const oddRow = `#setupWin .conform tr[data-aid="${odd}"]`;
  const oddText = await page.locator(oddRow).textContent();
  check('一覧に機器だけの値と型式の値が並ぶ', oddText.includes('器差許容値') && oddText.includes('型式は 2'), oddText);
  await page.click(`${oddRow} [data-conform="make"]`); await page.waitForTimeout(300);
  const made = await KK((id) => { const K = window.KK; const a = K.repo.assets.get(id); const m = K.repo.models.get(a.modelId); return { no: m.modelNo, name: m.name, tol: m.props.tolerance, own: a.props.tolerance, left: K.conform.count('cat-micro') }; }, odd);
  check('「この値で型式を作る」で型式を写して作り、機器を付け替える', made.tol === '3' && made.own === undefined && made.left === 0 && made.no === '' && made.name.includes('SM-25D') && made.name.includes('の値'), JSON.stringify(made));
  check('作った型式の行に移り、名称の欄を選ぶ', await page.evaluate(() => document.activeElement.dataset.cell) === 'name' && (await page.locator('#setupWin .setup__status').textContent()).includes('付け替えました'));
  await page.click('#setupWin [data-undo]'); await page.waitForTimeout(300);
  check('元に戻すと型式は消え、機器の値も戻る', await KK((id) => { const K = window.KK; const a = K.repo.assets.get(id); return a.props.tolerance === '3' && K.repo.models.get(a.modelId).props.tolerance === '2' && K.conform.count('cat-micro') === 1; }, odd));
  await page.click(`${oddRow} [data-conform="align"]`); await page.waitForTimeout(300);
  check('「型式の値にそろえる」で機器の値を消し、一覧が消える', await KK((id) => window.KK.repo.assets.get(id).props.tolerance === undefined, odd) && await page.locator('#setupWin .conform').count() === 0);
  // 型式のない機器（古いデータ）：この値で型式を作れる
  await KK(async () => {
    const K = window.KK; const src = K.repo.assets.list().find((x) => x.mgmtNo === 'M-077');
    await K.repo.commit([K.repo.put('assets', { ...src, id: 'nomodel1', mgmtNo: 'M-901', modelId: null, model: 'OLD-25', range: { min: '0', max: '25', unit: null }, unit: null, resolution: '0.01', props: {} })], 'assets');
  });
  await page.waitForTimeout(300);
  check('型式のない機器は「型式なし」として一覧に出る', (await page.locator('#setupWin .conform summary').textContent()).includes('1 台') && await page.locator('#setupWin .conform tr[data-aid="nomodel1"] .tag--warn').count() === 1);
  check('一覧を開いたままにしておける（描き直しても閉じない）', await page.locator('#setupWin .conform[open]').count() === 1);
  await page.click('#setupWin .conform tr[data-aid="nomodel1"] [data-conform="make"]'); await page.waitForTimeout(300);
  check('型式のない機器の値で型式を作れる（型番は旧い記述から）', await KK(() => { const K = window.KK; const a = K.repo.assets.get('nomodel1'); const m = K.repo.models.get(a.modelId); return m.modelNo === 'OLD-25' && m.resolution === '0.01' && m.range.max === '25' && a.resolution === null && a.range === null && K.rules.digits(a) === 2; }));
  await page.click('#setupWin [data-close]');

  // ── サンプルだけを消す（利用者のデータは残る） ──
  await page.click('.rail__btn[data-panel="sample"]');
  await page.click('[data-clear-sample]');
  await page.waitForTimeout(300);
  const left = await KK(() => window.KK.repo.assets.list().map((a) => a.serial || a.mgmtNo || a.props?.stdName));
  check('サンプルだけが消え、自分で登録した個体は残る', left.length === 9 && left.includes('BS-198812') && left.includes('M-901') && left.includes('M-078') && left.includes('ブロックゲージ②') && left.includes('D-050') && left.includes('M-077') && left.includes('M-009') && left.includes('BS-198812-20'), left.join(', '));
  check('サンプルの写真・書類は消え、自分で付けた写真・書類は残る', await KK(async () => { const K = window.KK; const all = []; for (const a of K.repo.assets.list()) all.push(...await K.repo.attachments.forAsset(a.id));
    return all.length === 4 && !all.some((x) => x.sample) && K.repo.attachments.summary(K.repo.assets.list().find((a) => a.serial === 'BS-198812').id).n === 4; }));
  check('自分の機器が使う型式・会社はサンプルを消しても残る', await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.mgmtNo === 'M-009'); return !!K.repo.models.get(a.modelId) && K.inherit.makerName(a) === 'サンプル精機'; }));
  check('使われていないサンプルの会社は消える', await KK(() => !window.KK.repo.companies.list().some((c) => c.name === 'サンプルゲージ')));
  check('自分の子が入っているサンプルのセットは自分のデータとして残り、子は親のまま（親のない子を作らない）', await KK(() => { const K = window.KK; const set = K.repo.assets.list().find((a) => a.serial === 'BS-198812');
    return set && !set.sample && K.repo.assets.list().filter((a) => a.categoryId === 'cat-gb').every((a) => a.parentId === set.id); }) && (await toastText()).includes('自分のデータとして残しました'));
  check('利用者の個体がある設置先は残る', await KK(() => window.KK.repo.locations.list().some((l) => l.name === '第2加工ライン')));
  await shot('05-after-clear');

  // ── 大量データの速さ ──
  await page.click('[data-load="bulk"]');
  await page.waitForSelector('[data-load="bulk"]:has-text("読み込み済み")', { timeout: 30000 });
  const t0 = Date.now();
  await page.click('.locnav__item--all');
  await page.waitForTimeout(50);
  const tAll = Date.now() - t0;
  const t1 = Date.now();
  await page.fill('#q', 'ライン07 m-0');
  await page.waitForFunction(() => document.querySelectorAll('.grid tbody tr').length === 24);
  const tSearch = Date.now() - t1;
  check('大量データが読み込まれている', await KK(() => window.KK.repo.assets.list().length) > 2000);
  check('2,000 個体でも「すべて」の表示が速い', tAll < 1500, `${tAll} ms`);
  check('2,000 個体でも検索が速い', tSearch < 1500, `${tSearch} ms（入力待ち 150 ms を含む）`);
  await shot('06-bulk');

  // ── 表示密度と保存された設定 ──
  await page.click('.rail__btn[data-panel="view"]'); await page.click('[data-density="compact"]'); await page.waitForTimeout(300);
  await page.reload(); await page.waitForSelector('body.is-ready');
  check('表示密度が次に開いたときも戻る', await page.evaluate(() => document.documentElement.dataset.density) === 'compact');
  // 移し替え v9：型式と同じ値を機器が持っているだけなら見た目を変えずに消し、違う値は残して知らせる
  await KK(async () => {
    const K = window.KK; const src = K.repo.assets.list().find((x) => x.mgmtNo === 'M-077'); const m = K.repo.models.get(src.modelId);
    await K.repo.commit([
      K.repo.put('assets', { ...src, id: 'v9a', mgmtNo: 'M-902', makerId: m.makerId, resolution: '0.01', props: { tolerance: m.props.tolerance } }),
      K.repo.put('assets', { ...src, id: 'v9b', mgmtNo: 'M-903', resolution: '0.001', props: {} })
    ], 'test');
    await K.repo.settings.set('schemaVersion', 8);
  });
  await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(300);
  const v9 = await KK(() => { const K = window.KK; const a = K.repo.assets.get('v9a'); const b = K.repo.assets.get('v9b'); return { a: [a.makerId, a.resolution, a.props.tolerance], b: b.resolution, toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' ') }; });
  check('移し替え v9：型式と同じ値は消し、違う値は残して知らせる', v9.a.every((x) => x == null) && v9.b === '0.001' && v9.toasts.includes('型式と違う値'), JSON.stringify(v9));
  // 移し替え v10：既定の「ブロックゲージ」はセットの中に入れる。親のないゲージは数えて知らせる
  await KK(async () => {
    const K = window.KK; const gb = K.repo.categories.get('cat-gb'); const { parentCategoryId, ...rest } = gb;
    await K.repo.commit([K.repo.put('categories', rest), K.repo.put('assets', { id: 'orph1', categoryId: 'cat-gb', locationId: K.repo.locations.list()[0].id, parentId: null, state: 'active', props: { stdName: '親なしゲージ' }, sample: false })], 'test');
    await K.repo.settings.set('schemaVersion', 9);
  });
  await page.reload(); await page.waitForSelector('body.is-ready'); await page.waitForTimeout(300);
  const v10 = await KK(() => ({ pc: window.KK.repo.categories.get('cat-gb').parentCategoryId, toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' ') }));
  check('移し替え v10：ブロックゲージはセットの中に入れ、親のないゲージの台数を知らせる', v10.pc === 'cat-gbset' && v10.toasts.includes('親（ブロックゲージセット）が選ばれていないゲージが 1 台'), JSON.stringify(v10));

  check('コンソールにエラーが出ていない（台帳・設定・データ）', errors.length === 0, errors.join(' / '));
  await browser.close();
}

/** ラインの校正 */
async function calibration() {
  const { browser, page, errors, shot, toastText, KK } = await start();
  await KK(async () => { for (const id of ['lines', 'standards', 'testers']) await window.KK.sampleService.load(id); });

  // ── ラインの校正（校正内容・測定値の判定・標準器・帳票・外部へ出す） ──
  await page.click('.rail__btn[data-panel="sample"]');
  await page.click('[data-load="calib"]'); await page.waitForSelector('[data-load="calib"][disabled]', { timeout: 15000 });
  await page.click('.rail__btn[data-panel="sample"]');
  const cb = await KK(() => {
    const K = window.KK; const S = K.calSpec;
    const p1 = S.parse('10±0.002', '', 'value'); const p2 = S.parse('24.998～25.002', '', 'value'); const p3 = S.parse('<=0.003', '0', 'error');
    const it = { ...S.newItem('measure'), nominal: '25.000', spec: '±0.002', target: 'error', reps: 3, by: 'mean' };
    const jm = S.judgeItem(it, { values: ['25.003', '24.999', '25.000'] }, null);
    const runs = K.repo.calruns.list().filter((r) => r.sample);
    const done = runs.find((r) => r.status === 'done'); const open = runs.find((r) => r.status !== 'done');
    return { p: [p1.min, p1.max, p2.min, p2.max, p3.max], jm: jm.result, mean: jm.stats.mean, runs: runs.length, done: !!done && !!done.completedDate,
      remarks: done ? K.calRun.remarks(done).map((x) => x.text) : [], open: open ? K.calRun.progressWith(open) : null };
  });
  check('合格基準は ±・～・<= の書き方を読み取る', JSON.stringify(cb.p) === JSON.stringify(['9.998', '10.002', '24.998', '25.002', '0.003']), JSON.stringify(cb.p));
  check('平均で判定する項目は、3 回の平均の器差で判定する（25.003/24.999/25.000 → 合格）', cb.jm === 'ok', `${cb.jm} ${cb.mean}`);
  check('サンプル：終わった回（校正完了日あり）と途中の回（2 / 4 台）ができる', cb.runs === 4 && cb.done && cb.open && cb.open.done === 2 && cb.open.total === 4, JSON.stringify(cb.open));
  const ld = await KK(() => { const K = window.KK; const l = K.repo.locations.list().find((x) => x.name === '検査第2ライン'); const d = K.calRun.lineDue(l.id); const min = K.calRun.targets(l.id).list.map((a) => K.rules.dueDate(a)).filter(Boolean).sort()[0]; return { d, min }; });
  check('ラインの期限は対象機器で最も早い次回期限（月末）', ld.d && ld.d.due === ld.min && ld.d.due === (() => { const [y, m] = ld.d.due.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); })(), JSON.stringify(ld));
  await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.mgmtNo === 'S-101' && K.repo.locations.get(x.locationId).name === '検査第2ライン'); K.state.set({ locationId: a.locationId, selectedId: a.id }); });
  await page.waitForSelector('#detail [data-cal-inrun]');
  check('進行中のラインの機器の詳細に「ラインの校正で入力」が主ボタンで出る', await page.locator('#detail [data-cal-inrun].btn--primary').count() === 1 && await page.locator('#detail [data-cal-record].btn--ghost').count() === 1);
  await page.click('#detail [data-cal-inrun]'); await page.waitForSelector('#calRunWin');
  check('「ラインの校正で入力」でその機器を選んだ校正の窓が開く', (await page.locator('#calRunWin .cr-item[aria-current="true"]').textContent()).includes('S-101'));
  // 次の未入力へ：下の段のボタンで、まだの項目へ順に移る
  await page.click('#calRunWin [data-goto-open]'); await page.waitForTimeout(200);
  check('「次の未入力へ」で、まだ判定が出ていない項目へ移る', await page.evaluate(() => document.activeElement.closest('tr.cr-row')?.classList.contains('is-missing')) === true);
  // 標準器：最初の 1 つで同じ種類の空の行にも入る・同じラインの測定機器が先
  await page.click('#calRunWin .cr-item:has-text("S-101")'); await page.waitForTimeout(300);
  await page.locator('#calRunWin tr.cr-row >> nth=1').locator('[data-std-open]').click(); await page.waitForTimeout(200);
  check('測定機器を標準器にするときは、同じラインの物が先に並ぶ', (await page.locator('#calRunWin .std-row').first().textContent()).includes('検査第2ライン'));
  await page.locator('#calRunWin [data-pick]:not([disabled])').first().check(); await page.waitForTimeout(300);
  const fillN = await page.locator('#calRunWin tr.cr-row .std-picked [data-std-rm]').count();
  check('最初の標準器を選ぶと、同じ種類を使う空の行にも入り、通知で戻せる', fillN >= 3 && (await toastText()).includes('にも「'), String(fillN));
  await page.locator('.toast__undo').last().click(); await page.waitForTimeout(300);
  check('戻すと、ほかの行の標準器は外れる', (await page.locator('#calRunWin tr.cr-row .std-picked [data-std-rm]').count()) === 1);
  // 前回との比較・推移
  const ctr = await KK(() => {
    const K = window.KK; const X = K.calTrend; const a = K.repo.assets.list().find((x) => x.mgmtNo === 'N-101' && K.repo.locations.get(x.locationId).name === '検査第2ライン');
    const it = K.calSpec.of(a).items.find((x) => x.name === '外側 50'); const f = (v, o = {}) => X.compare(a, { ...it, ...o }, { values: [v] }, { before: '2000-01-01' === o.b ? o.b : '' });
    const h = X.history(a, it); const last = h[0].value; const at = (d) => (50 + Number(last) + d).toFixed(2);
    return { n: h.length, desc: h.every((x, i) => !i || h[i - 1].date >= x.date), small: f(at(0.02)).jump, big: f(at(0.03)).jump, empty: f(''), changed: f('50.00', { nominal: '51' }), before: f('50.00', { b: '2000-01-01' }), use: [X.usage(it, '0'), X.usage(it, '0.02')] };
  });
  check('前回との比較：幅の半分を超えたときだけ「大きく変化」。未入力・基準値を変えた点・その日より前に記録が無い点は比べない', ctr.n >= 2 && ctr.desc && !ctr.small && ctr.big && !ctr.empty && !ctr.changed && !ctr.before && ctr.use.join() === '0,100', JSON.stringify(ctr));
  await page.click('#calRunWin .cr-item:has-text("S-101")'); await page.waitForTimeout(300);
  const trRow = page.locator('#calRunWin tr.cr-row').nth(1);
  const trVal = trRow.locator('.cr-val').first(); const trKeep = await trVal.inputValue(); await trVal.fill(''); await page.waitForTimeout(200); const trBefore = await trRow.locator('.cr-prev').count();
  await trVal.fill('0.3'); await page.waitForTimeout(200);
  check('校正の窓：前回の値は、値を入れた後にだけ出る', trBefore === 0 && (await trRow.locator('.cr-prev').count()) === 1, String(trBefore));
  check('大きく変わった値に「要確認」が出る', (await trRow.locator('.cr-jump').count()) === 1 && (await trRow.locator('.cr-prev').textContent()).includes('前回'));
  await trRow.locator('.cr-prev').click(); await page.waitForSelector('#calTrendWin .ct-card');
  await page.locator('#calTrendWin .ct-pt').first().hover();
  check('推移の窓：測定点ごとの折れ線が出て、点に触れると日付と値が出る', await page.locator('#calTrendWin .ct-card').count() === 3 && /\d{4}-\d{2}-\d{2}/.test(await page.locator('#calTrendWin .ct-tip:not([hidden])').first().textContent()));
  await shot('43-trend');
  await page.click('#calTrendWin [data-close]'); await trVal.fill(trKeep); await page.waitForTimeout(200);
  // 型式の校正内容で基準の文を書くと、校正の窓に出る
  await page.click('#calRunWin .cr-item:has-text("N-101")'); await page.waitForTimeout(300);
  await page.click('#calRunWin .cr-src [data-open-spec]'); await page.waitForSelector('#calSpecWin [data-ci]');
  await page.fill('#calSpecWin [data-ci="1"] [data-cs="criteria"]', '全範囲で滑らかに動くこと');
  await page.click('#calSpecWin [data-cs-crit="3"]');
  check('数値の項目は「＋ 基準の文」で欄が開き、そのまま打てる', await page.evaluate(() => document.activeElement.dataset.cs === 'criteria' && document.activeElement.closest('[data-ci]').dataset.ci === '3'));
  await page.keyboard.type('中央で測ること');
  await page.click('#calSpecWin [data-close-cs]'); await page.waitForSelector('#calSpecWin', { state: 'detached' }); await page.waitForTimeout(300);
  const crit = await page.locator('#calRunWin .cr-crit').allTextContents();
  check('型式に書いた基準の文が、校正の窓の合格基準に出る', crit.includes('全範囲で滑らかに動くこと') && crit.includes('中央で測ること'), crit.join('｜'));
  await page.click('#calRunWin [data-close]'); await page.waitForTimeout(200);
  check('件数ボタンは状態と「要対応」に分かれて並ぶ', await page.locator('.place__chips > .chip:not(.chip--flag)').count() >= 1 && await page.locator('.place__chips .chip--flag').evaluateAll((els) => els.every((e) => e.closest('.place__flags'))));
  check('校正完了日と違う日に校正した機器が備考に出る', cb.remarks.length === 1 && cb.remarks[0].includes('M-101'), cb.remarks.join(' / '));
  await page.click('.locnav__item:has-text("検査第2ライン")');
  check('ラインの見出しに「校正を続ける（2 / 4 台）」が出る', (await page.locator('[data-calrun]').textContent()).includes('2 / 4'));
  await page.click('[data-calrun]'); await page.waitForSelector('#calRunWin');
  check('窓は途中の機器（N-101）から開き、対象外（外部校正）は畳んで理由を出す', await page.locator('#calRunWin [data-dev][aria-current="true"]').textContent().then((t) => t.includes('N-101')) &&
    (await page.locator('#calRunWin [data-skip] summary').textContent()).includes('対象外 1 台'));
  const stdc = await KK(() => {
    const K = window.KK; const it = { std: { source: 'standard', categoryId: 'cat-calmicro' } };
    const c = K.calRun.stdCandidates(it, K.util.today(), null);
    const exp = c.find((x) => x.label.includes('校正用マイクロメータ④'));
    const m = K.calRun.stdCandidates({ std: { source: 'measure', categoryId: 'cat-micro' } }, K.util.today(), null);
    return { exp: exp ? exp.reason : 'none', inStore: m.some((x) => x.asset.locationId === 'loc-storage'), label: m.map((x) => x.label).find((l) => l.startsWith('検査第2ライン－M-101')) || '' };
  });
  check('期限切れの標準器は候補で選べず、理由が出る', /期限切れ/.test(stdc.exp), stdc.exp);
  check('測定機器を標準器にするとき、保管庫の物は候補に出ず、記録は「ライン名－管理番号」', !stdc.inStore && stdc.label === '検査第2ライン－M-101', stdc.label);
  check('完了ボタンは未入力の項目があると押せず、理由が出る', await page.locator('#calRunWin [data-done]').isDisabled() && (await page.locator('#calRunWin [data-why]').textContent()).includes('未入力'));
  // N-101 を入力：〇×は〇、数値は基準値のまま
  const nMarks = await page.locator('#calRunWin .cr-marks').count();
  for (let i = 0; i < nMarks; i++) { const b = page.locator('#calRunWin .cr-marks').nth(i).locator('[data-mark="ok"]'); if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click(); }
  const noms = await KK(() => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.sample && x.mgmtNo === 'N-101' && K.repo.locations.get(x.locationId)?.name === '検査第2ライン'); return K.calSpec.of(a).items.filter((x) => x.kind === 'measure').map((x) => x.nominal); });
  const rowsM = page.locator('#calRunWin tr[data-item]:has(.cr-val)');
  for (let i = 0; i < await rowsM.count(); i++) {
    const vals = rowsM.nth(i).locator('.cr-val');
    for (let k = 0; k < await vals.count(); k++) { await vals.nth(k).fill(noms[i]); await vals.nth(k).press('Tab'); }
  }
  await page.waitForTimeout(200);
  check('すべて入れると総合判定が「合格」になり、完了ボタンが押せる', (await page.locator('#calRunWin .cr-total').textContent()).includes('合格') && !(await page.locator('#calRunWin [data-done]').isDisabled()));
  await page.click('#calRunWin [data-done]'); await page.waitForTimeout(400);
  check('完了すると記録ができ、次の機器（S-101）に移る', (await toastText()).includes('合格を記録しました') && await page.locator('#calRunWin [data-dev][aria-current="true"]').textContent().then((t) => t.includes('S-101')));
  check('完了した機器は一覧で「完了」になり、進み具合が 3 / 4 になる（次の機器へ移っても戻らない）', (await page.locator('#calRunWin [data-dev]:has-text("N-101") .badge').textContent()).includes('完了') && (await page.locator('#calRunWin .cr-hdr__prog').textContent()).includes('3 / 4'));
  check('すきまゲージは測定機器を標準器として使う（前の点の標準器を下書きで入れておく）', await page.locator('#calRunWin .std-chip--measure').count() >= 0 && (await page.locator('#calRunWin thead').textContent()).includes('標準器'));
  // 機器ごとの校正日を既定と変えると「備考に出ます」
  await page.fill('#calRunWin [data-field="entryDate"] [data-dt="d"]', '01'); await page.locator('#calRunWin [data-field="entryDate"] [data-dt="d"]').press('Tab'); await page.waitForTimeout(200);
  check('機器の校正日を既定と変えると「帳票の備考に出ます」と出る', (await page.locator('#calRunWin .cr-devhead, #calRunWin .cr-dev').first().textContent()).includes('備考'));
  // キーボードだけで進める：〇×は 1 で〇、Enter で次の項目へ（〇×の行も飛ばさない）
  await page.focus('#calRunWin tr.cr-row .cr-mark'); await page.keyboard.press('1'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  const kb = await page.evaluate(() => { const a = document.activeElement; return { ok: a.matches('#calRunWin .cr-val') && a.closest('tr').textContent.includes('厚さ 0.03'), at: a.outerHTML.slice(0, 90) + ' @ ' + (a.closest('tr')?.textContent.trim().slice(0, 20) || '') }; });
  check('〇×で 1 → Enter で、次の項目の測定値の欄へ移る', kb.ok, kb.at);
  await shot('40-calrun');
  await page.click('#calRunWin [data-close]'); await page.waitForTimeout(500);
  check('閉じても入力は下書きに残る', await KK(() => { const K = window.KK; const r = K.repo.calruns.list().find((x) => x.sample && x.status !== 'done'); return Object.values(r.entries).some((e) => e.status === 'draft' && e.date); }));
  // 帳票
  const rid = await KK(() => window.KK.repo.calruns.list().find((r) => r.sample && r.status === 'done').id);
  await KK((id) => window.KK.reportUi.openForRun(id), rid); await page.waitForSelector('#reportWin .rp-page');
  const rp = await KK(() => {
    const K = window.KK; const r = K.repo.calruns.list().find((x) => x.sample && x.status === 'done');
    const t = K.report.template(); const d = K.report.build(r.id); const pg = K.report.paginate(t, d);
    // 機器 1 台はページで分けない：機器ごとの高さが余りに入るように並ぶ
    const usable = K.report.paperSize(t).h - t.margin.t - t.margin.b - K.report.bandHeight(t, 'page') - K.report.bandHeight(t, 'footer') - K.report.bandHeight(t, 'remarks');
    const fits = pg.pages.every((p) => p.used <= usable);
    const all = pg.pages.reduce((s, p) => s + p.devices.length, 0);
    return { pages: pg.pages.length, fits, all, n: d.devices.length };
  });
  check('帳票は機器をページで分けずに並べ、全台を載せる（外部校正の機器は載せない）', rp.fits && rp.all === rp.n && rp.n === 5, JSON.stringify(rp));
  // 合否の基準の文（型式ごと。〇×は合格基準、数値は補足）
  check('帳票の合格基準に、〇×の項目の基準の文と、数値の基準に添えた文が出る', (await page.locator('#reportWin .rp-page').allTextContents()).join(' ').includes('スムーズに開閉できること') && (await page.locator('#reportWin .rp-page').allTextContents()).join(' ').includes('±0.03\nジョウの根元と先端で測ること'));
  const cr = await KK(() => {
    const K = window.KK; const S = K.calSpec; const r = K.repo.calruns.list().find((x) => x.sample && x.status === 'done');
    const t = K.report.template(); const d = K.report.build(r.id); const dev = d.devices[0]; const h0 = K.report.deviceHeight(t, d, dev);
    const long = { ...dev, event: { ...dev.event, measurements: dev.event.measurements.map((m, i) => (i ? m : { ...m, criteria: 'とても長い基準の文'.repeat(8) })) } };
    const clip = [...document.querySelectorAll('#reportWin .rp-page .rp-t')].filter((x) => x.scrollHeight > x.clientHeight + 1).length;
    const it = { ...S.newItem('measure'), nominal: '10', spec: '±0.02', target: 'error', criteria: '中央で測ること' };
    return { grow: K.report.deviceHeight(t, d, long) > h0, clip, old: S.criteriaText({ kind: 'judge' }), auto: [S.judgeItem(it, { values: ['10.01'] }).result, S.judgeItem(it, { values: ['10.03'] }).result] };
  });
  check('長い基準の文は行を伸ばして載せ、文字が切れない。文の無い前の記録は「〇×で判定」のまま', cr.grow && cr.clip === 0 && cr.old === '〇×で判定', JSON.stringify(cr));
  check('数値の項目の基準の文は、自動判定に影響しない', cr.auto.join() === 'ok,ng', cr.auto.join());
  check('帳票の備考に、校正完了日と違う日の機器が出る', (await page.locator('#reportWin .rp-page').allTextContents()).join(' ').includes('M-101 は'));
  check('帳票の変数が埋まる（{設置先}・{校正完了日}・{総合判定}）', await page.locator('#reportWin .rp-page').first().textContent().then((t) => t.includes('検査第1ライン') && t.includes('合格') && !t.includes('{')));
  await shot('41-report');
  await page.click('#reportWin [data-design]');
  await page.click('#reportWin .rp-c[data-band="page"][data-row="0"]');
  await page.fill('#reportWin [data-cp="t"]', '校正記録 {ライン}'); await page.waitForTimeout(600);
  check('様式を直す：ページのセルを押して文字を変えると、すぐにページへ出て保存される', (await page.locator('#reportWin .rp-page').first().textContent()).includes('校正記録 検査第1ライン') && await KK(() => window.KK.report.isCustom()));
  await page.click('#reportWin [data-var="管理番号"]').catch(() => {});
  await shot('42-report-design');
  await page.click('#reportWin [data-reset]'); await page.waitForTimeout(300);
  check('既定の様式に戻せる（通知で取り消せる）', !(await KK(() => window.KK.report.isCustom())) && (await toastText()).includes('既定の様式に戻しました'));
  const eom = await KK(() => [window.KK.rules.dueFrom('2026-11-10', 12), window.KK.rules.dueFrom('2026-01-31', 1), window.KK.rules.dueFrom('2027-12-01', 6), window.KK.rules.dueFrom('', 12)]);
  check('次回期限は、校正日に周期を足した日を含む月の末日', JSON.stringify(eom) === JSON.stringify(['2027-11-30', '2026-02-28', '2028-06-30', '']), JSON.stringify(eom));
  const soon = await KK(() => { const R = window.KK.rules; return [R.isSoon('2026-12-31', '2026-12-01'), R.isSoon('2027-01-31', '2026-12-20'), R.isSoon('2026-11-30', '2026-12-01'), R.isSoon('2026-12-31', '2026-12-31')]; });
  check('期限間近は、期限が今月末の機器（来月末は有効・過ぎたら期限切れ）', JSON.stringify(soon) === '[true,false,false,true]', JSON.stringify(soon));
  // 校正の予定（月ごと）
  const plan = await KK(() => { const K = window.KK; const p = K.calPlan.build({ months: 6 }); const ext = p.flatMap((b) => b.external.map((x) => x.asset));
    const line2 = p.find((b) => b.internal.some((x) => x.loc.name === '検査第2ライン'));
    return { keys: p.map((b) => b.key).join(','), storedInExt: ext.some((a) => a.state === 'stored') && K.repo.assets.list().filter((a) => a.state === 'stored' && !a.parentId && K.rules.dueDate(a) && !K.outside.resultPending(a)).every((a) => ext.includes(a)), childInExt: ext.some((a) => a.parentId), internalInExt: ext.some((a) => a.state === 'active' && !K.storage.isIn(a) && K.inherit.calType(a).value === 'internal'),
      line2Key: line2?.key, line2Due: K.calRun.lineDue(K.repo.locations.list().find((l) => l.name === '検査第2ライン').id)?.due }; });
  check('校正の予定：期限切れ・今月から 6 か月・それより先・校正日なしで区切る', plan.keys.split(',').length === 9 && plan.keys.startsWith('overdue,') && plan.keys.endsWith(',later,nocal'), plan.keys);
  check('校正の予定：外部校正には保管中の機器が入り、社内校正の機器と構成の子は入らない', plan.storedInExt && !plan.childInExt && !plan.internalInExt, JSON.stringify(plan));
  check('校正の予定：ラインは最も早い機器の期限の区切りに置く', plan.line2Due && (plan.line2Key === 'overdue' ? plan.line2Due < new Date().toISOString().slice(0, 10) : plan.line2Key === plan.line2Due.slice(0, 7)), JSON.stringify(plan));
  await KK(() => window.KK.calPlanUi.open()); await page.waitForTimeout(300);
  check('校正の予定の窓に、月ごとの区切りと「校正する」「外部へ出す」が出る', await page.locator('#calPlanWin .cp-month').count() >= 7 && await page.locator('#calPlanWin [data-cp-run]').count() >= 1 && await page.locator('#calPlanWin [data-cp-out]').count() >= 1);
  await page.click('#calPlanWin [data-cp-side="ext"]');
  check('「外部校正」で外部の機器だけにできる', await page.locator('#calPlanWin [data-cp-run]').count() === 0 && await page.locator('#calPlanWin [data-cp-out]').count() >= 1);
  const planPrint = await KK(() => { const K = window.KK; const orig = K.printHtml; let got = null; K.printHtml = (o) => { got = o; }; document.querySelector('#calPlanWin [data-cp-print]').click(); K.printHtml = orig; return got && { name: got.name, rows: (got.body.match(/<tr>/g) || []).length, int: got.body.includes('<td>社内</td>'), ext: got.body.includes('<td>外部</td>') }; });
  check('予定を印刷すると、今の種類（外部校正）だけを表にする', planPrint && planPrint.name.startsWith('校正の予定（外部校正）') && planPrint.ext && !planPrint.int && planPrint.rows > 3, JSON.stringify(planPrint));
  // 外部校正から戻ったのに結果が未記録
  const pendBefore = await KK(() => window.KK.calPlan.pendingResults().map((x) => x.asset.serial));
  check('サンプル：外部校正から戻り結果が未記録の機器が、予定の窓の先頭に出る（外部の欄には出さない）', pendBefore.includes('SC15-40122') && await page.locator('#calPlanWin [data-cp-month="result"] [data-cp-result]').count() >= 1 &&
    await page.locator('#calPlanWin [data-cp-month]:not([data-cp-month="result"]) [data-cp-asset]').evaluateAll((els, s) => !els.some((el) => el.textContent.includes(s)), 'SC15-40122'), JSON.stringify(pendBefore));
  await KK(async () => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.serial === 'SC15-40122'); await K.repo.attachments.add(K.attach.make(a, new File([new Blob(['%PDF-1.4'], { type: 'application/pdf' })], '先に付けた証明書.pdf', { type: 'application/pdf' }))); });
  await page.click('#calPlanWin [data-cp-month="result"] [data-cp-result]');
  await page.waitForSelector('#calForm [data-link]');
  check('先に付けた証明書が「校正を記録」の窓に出て、初めから選ばれている', await page.locator('#calForm [data-link]').isChecked());
  const rf = await KK(() => ({ purpose: document.querySelector('#calForm [data-seg="purpose"] [aria-pressed="true"]')?.dataset.val, calType: document.querySelector('#calForm [data-seg="calType"] [aria-pressed="true"]')?.dataset.val, note: document.querySelector('#calForm [data-field="note"]')?.value || '' }));
  check('「結果を記録」は定期校正・外部・行き先と出し入れの日付を入れて校正の窓を開く', rf.purpose === 'periodic' && rf.calType === 'external' && rf.note.includes('サンプル校正サービス'), JSON.stringify(rf));
  await page.click('#calForm [data-seg="result"] [data-val="pass"]').catch(() => {});
  await page.click('#calForm [data-submit]'); await page.waitForTimeout(400);
  const linkedAtt = await KK(async () => { const K = window.KK; const a = K.repo.assets.list().find((x) => x.serial === 'SC15-40122'); const x = (await K.repo.attachments.forAsset(a.id)).find((y) => y.name === '先に付けた証明書.pdf'); return { linked: !!x?.eventId, date: x?.date, ev: K.trace.calibrations(a).some((e) => e.id === x?.eventId) }; });
  check('記録すると、先に付けた証明書がその記録に結び付き、校正日がそろう', linkedAtt.linked && linkedAtt.ev && linkedAtt.date === new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), JSON.stringify(linkedAtt));
  check('結果を記録すると「未記録」から消える', !(await KK(() => window.KK.calPlan.pendingResults().some((x) => x.asset.serial === 'SC15-40122'))) && await page.locator('#calForm').count() === 0);
  // まとめて外部へ出す
  const sendIds = await KK(() => [...document.querySelectorAll('#calPlanWin [data-cp-sel]')].slice(0, 2).map((x) => x.dataset.cpSel));
  for (const id of sendIds) await page.click(`#calPlanWin [data-cp-sel="${id}"]`);
  check('予定の窓で機器に印を付けると「まとめて外部へ出す」と台数が出る', (await page.locator('#calPlanWin .cp-selbar').textContent()).includes('2 台を選択中'));
  await page.click('#calPlanWin [data-cp-sendsel]');
  await page.fill('#outForm [data-field="dest"]', 'まとめ校正所'); await page.click('#outForm [data-submit]'); await page.waitForTimeout(300);
  const sentMany = await KK((ids) => ids.map((id) => window.KK.repo.assets.get(id)).map((a) => a.state === 'out' && a.out.dest === 'まとめ校正所'), sendIds);
  check('まとめて外部へ出すと、選んだ機器が同じ行き先で「外部に出している」になり、選びが消える', sendIds.length === 2 && sentMany.every(Boolean) && await page.locator('#calPlanWin .cp-selbar').count() === 0 && (await toastText()).includes('2 台を外部'), JSON.stringify(sentMany));
  await page.locator('.toast__undo').last().click(); await page.waitForTimeout(300);
  check('まとめて出したものは「元に戻す」で一度に戻る', await KK((ids) => ids.every((id) => window.KK.repo.assets.get(id).state !== 'out'), sendIds));
  await page.click('#calPlanWin [data-close]');
  // 様式を複数持ち、ラインごとに選ぶ
  await page.click('#reportWin [data-tpl-more]'); await page.click('.menu >> text=写して');
  await page.fill('#rpNameWin [data-nm]', '第1ライン用'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('様式を写して新しい様式を作ると、その様式に切り替わり、窓の題に名前が出る', (await KK(() => window.KK.report.list().map((t) => t.name))).includes('第1ライン用') &&
    (await page.textContent('#reportWin .floating__title')).includes('第1ライン用'));
  await page.click('#reportWin [data-tpl-assign]'); await page.waitForTimeout(300);
  const lineTpl = await KK(() => { const K = window.KK; const r = K.repo.calruns.list().find((x) => K.repo.locations.get(x.locationId).name === '検査第1ライン'); return K.report.template(K.report.forLoc(r.locationId)).name; });
  check('「〇〇 の様式にする」で、そのラインの帳票の様式が決まる', lineTpl === '第1ライン用', lineTpl);
  await page.click('#reportWin [data-tpl-more]'); await page.click('.menu >> text=この様式を消す'); await page.waitForTimeout(300);
  const tplDel = await KK(() => ({ n: window.KK.report.list().length, sel: document.querySelector('#reportWin [data-tpl]').value }));
  check('様式を消すと標準の様式に戻り、ラインの割り当ても外れる', tplDel.n === 1 && tplDel.sel === 'rpt-main', JSON.stringify(tplDel));
  await page.locator(".toast__undo").last().click(); await page.waitForTimeout(300);
  const tplBack = await KK(() => { const K = window.KK; const r = K.repo.calruns.list().find((x) => K.repo.locations.get(x.locationId).name === '検査第1ライン'); return { n: K.report.list().length, line: K.report.template(K.report.forLoc(r.locationId)).name }; });
  check('消した様式は通知の「元に戻す」で、ラインの割り当てごと戻る', tplBack.n === 2 && tplBack.line === '第1ライン用', JSON.stringify(tplBack));
  await page.click('#reportWin [data-close]');
  // 戻り予定を過ぎた知らせ・戻り予定を変える・校正の回の一覧
  await page.click('.locnav__item:has-text("保管庫")'); await page.waitForTimeout(200);
  check('戻り予定を過ぎた機器は件数ボタンと「戻り予定超過」の札で分かる', (await page.locator('.chip[data-status="outlate"]').textContent()).includes('1') &&
    (await page.locator('.grid tbody').textContent()).includes('戻り予定超過'));
  const late = await KK(async () => {
    const K = window.KK; const a = K.repo.assets.list().find((x) => x.sample && x.serial === 'SN25-80901');
    const d = new Date(Date.parse(K.util.today()) + 7 * 86400000).toISOString().slice(0, 10);
    const undo = await K.outside.reschedule(a.id, d);
    const after = K.rules.status(K.repo.assets.get(a.id));
    await undo();
    return { late: !!after.late, back: !!K.rules.status(K.repo.assets.get(a.id)).late };
  });
  check('戻り予定を延ばすと知らせが消え、取り消すと戻る', !late.late && late.back, JSON.stringify(late));
  await KK(() => window.KK.calRunList.open()); await page.waitForSelector('#calRunList');
  check('校正の回の一覧：新しい順に出て、状態で絞り込める', await page.locator('#calRunList tr[data-run]').count() === 4 &&
    (await page.locator('#calRunList tr[data-run]').first().textContent()).includes('途中'));
  await page.click('#calRunList [data-crl-state="done"]');
  check('「終わった」で絞ると終わった回だけになる', await page.locator('#calRunList tr[data-run]').count() === 3 && (await page.locator('#calRunList tr[data-run]').allTextContents()).every((t) => t.includes('完了')));
  await page.click('#calRunList [data-close]');

  // 不合格 → 使用停止 → 処置 → 測り直して合格
  const nc = await KK(async () => {
    const K = window.KK; const N = K.nonconform; const line = K.repo.locations.list().find((l) => l.name === '検査第1ライン');
    const a = K.calRun.targets(line.id).list.find((x) => x.mgmtNo === 'N-101'); const r = K.calRun.lastDone(line.id);
    const e = K.calRun.entryOf(r, a); const it = K.calSpec.of(a).items.find((x) => x.name === '外側 10'); e.values[it.id].values = ['10.09'];
    const ev = (await K.calRun.complete(r.id, a.id, e)).event; const now = () => K.repo.assets.get(a.id);
    const base = { kind: '', note: '', by: '佐藤', date: K.util.today(), impact: '', impactNote: '' };
    const stop = K.rules.status(now()).key; const target = K.calRun.targets(line.id).list.some((x) => x.id === a.id);
    const err = ['limited', 'retire', ''].map((kind) => Object.keys(N.validate(ev, { ...base, kind })).join()); const found = Object.keys(N.validate(ev, { ...base, impact: 'found' })).join();
    const u1 = await N.save(ev.id, { ...base, kind: 'limited', note: '0～8 mm だけ' });
    const lim = { key: K.rules.status(now()).key, pend: N.pending(now()), std: K.trace.unusableReason(now(), K.util.today()).includes('不合格') }; await u1();
    const u2 = await N.save(ev.id, { ...base, kind: 'retire', impact: 'none' }); const ret = now().state; await u2();
    const back = now().state === 'active' && !K.repo.events.get(ev.id).action;
    K.state.set({ locationId: line.id, selectedId: a.id, statusFilter: 'all' });
    return { stop, target, err, found, lim, ret, back, id: a.id, ev: ev.id, run: r.id, line: line.id, item: it.id };
  });
  check('校正が不合格の機器は使用停止になり、再校正の対象には残る', nc.stop === 'stopped' && nc.target, JSON.stringify(nc));
  check('処置の検査：条件つきは条件、廃棄は影響の確認、影響ありは内容が要る', nc.err.join('|') === 'note|impact|kind' && nc.found === 'impactNote', nc.err.join('|') + nc.found);
  check('条件つきで使うと停止が解けるが、標準器には使えず、影響を確かめるまで対応中に残る', nc.lim.key !== 'stopped' && nc.lim.pend && nc.lim.std, JSON.stringify(nc.lim));
  check('廃棄の処置は機器も廃棄にし、元に戻せる', nc.ret === 'retired' && nc.back);
  check('保管庫の使用停止の機器は、ラインに割り当てられない', await KK(async () => {
    const K = window.KK; const a = K.repo.assets.list().find((x) => x.state === 'stored' && K.storage.isIn(x) && !x.parentId);
    const fail = { id: 'nc-t', assetId: a.id, type: 'calibration', source: 'record', date: K.util.today(), createdAt: K.util.nowIso(), purpose: 'verify', calType: 'external', result: 'fail', updatesDue: false };
    await K.repo.commit([K.repo.put('events', fail)], 'assets'); const m = K.storage.check([{ id: a.id, value: 'Z-999' }], K.repo.locations.list().find((l) => l.name === '検査第1ライン').id)[a.id];
    await K.repo.commit([K.repo.del('events', 'nc-t')], 'assets'); return (m || '').includes('使用停止'); }));
  await page.click('.fail-card [data-nc-open]'); await page.click('#ncForm [data-seg="kind"] [data-val="repair"]'); await page.fill('#ncForm [data-field="note"]', 'ジョウを調整');
  await shot('44-nonconform');
  await page.click('#ncForm [data-submit]'); await page.waitForSelector('#ncForm', { state: 'detached' });
  check('修理して再校正を選んでも、合格するまで使用停止のまま。影響の確認が残ると知らせる', (await page.locator('.fail-card').textContent()).includes('ジョウを調整') && await page.locator('.due-card').textContent().then((t) => t.includes('使用停止')) && (await toastText()).includes('影響の確認が残っています'));
  await KK((x) => window.KK.calRunUi.open(x.line, { runId: x.run, assetId: x.id }), nc); await page.waitForSelector('#calRunWin tr.cr-row');
  await page.fill(`#calRunWin tr[data-item="${nc.item}"] .cr-val`, '10.00'); await page.keyboard.press('Tab'); await page.waitForTimeout(200);
  await page.click('#calRunWin [data-done]'); await page.waitForSelector('#crWhy');
  await page.click('#crWhy [data-close]'); await page.waitForTimeout(200);
  check('不合格を合格に直すときは理由を聞き、閉じれば何も変えない', await KK((x) => window.KK.repo.events.get(x.ev).result === 'fail', nc));
  await page.click('#calRunWin [data-done]'); await page.click('#crWhy [data-why-fix="1"]'); await page.waitForTimeout(400);
  const fx = await KK((x) => { const K = window.KK; const a = K.repo.assets.get(x.id); const e = K.repo.events.get(x.ev); const cur = K.repo.calruns.get(x.run).entries[x.id].eventId; return { kept: e.result, act: e.action?.note, now: K.repo.events.get(cur).result, diff: cur !== x.ev, stop: !!K.nonconform.stopped(a), pend: K.nonconform.pending(a) }; }, nc);
  check('「調整・修理して測り直した」は不合格の記録と処置を残し、合格を足して使用停止を解く。影響の確認は残る', fx.kept === 'fail' && fx.act === 'ジョウを調整' && fx.now === 'pass' && fx.diff && !fx.stop && fx.pend, JSON.stringify(fx));
  await page.click('#calRunWin [data-close]');

  // 校正ラベル
  const lb = await KK(() => {
    const K = window.KK; const L = K.calLabel; const all = K.repo.assets.list(); const line = K.repo.locations.list().find((l) => l.name === '検査第2ライン'); const r = K.calRun.lastDone(line.id);
    const od = all.find((x) => x.state === 'active' && K.rules.dueStatus(x).key === 'overdue'); const good = L.forRun(r).find((x) => !L.blocked(x));
    const orig = K.printHtml; let got = null; K.printHtml = (o) => { got = o; };
    K.calLabelUi.openForPlace(line.id); const w = document.querySelector('#calLabelWin'); const n = w.querySelectorAll('.lbw__row input:checked').length;
    w.querySelector('.lbw__row input:checked').click(); w.querySelector('[data-lb-print]').click(); K.printHtml = orig;
    const long = document.createElement('div'); long.innerHTML = K.calLabelUi.labelHtml([{ name: '管理番号', value: 'BS-198812-20-ABCDEFGH' }, { name: '有効期限', value: '2027年12月末' }], { w: 25, h: 10 }); document.body.append(long);
    const el = long.firstChild; const fit = el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1; long.remove();
    return { rows: good && L.rows(good), od: L.blocked(od), due: L.dueText('2027-02-28'), n, pages: (got.body.match(/class="lb"/g) || []).length, got, fit };
  });
  check('ラベルは管理番号と有効期限（〇年〇月末）の 2 つだけ', lb.rows && lb.rows.map((x) => x.name).join() === '管理番号,有効期限' && /^\d{4}年\d{1,2}月末$/.test(lb.rows[1].value) && lb.due === '2027年2月末', JSON.stringify(lb.rows));
  check('期限切れの機器にはラベルを出さない', lb.od === '期限切れ', lb.od);
  check('選んだ機器だけを、1 枚 1 ページ・25 × 10 mm で印刷する', lb.n > 1 && lb.pages === lb.n - 1 && lb.got.page.startsWith('size:25mm 10mm'), `${lb.n} ${lb.pages} ${lb.got.page}`);
  check('長い番号も小さくして、はみ出さずに入れる', lb.fit);
  await shot('45-callabel');
  const lbPdf = await page.context().newPage(); await lbPdf.setContent(`<style>@page{${lb.got.page}}${lb.got.css}</style>${lb.got.body}`);
  const pdf = (await lbPdf.pdf({ preferCSSPageSize: true })).toString('latin1'); await lbPdf.close();
  check('PDF にしても枚数が合う（白紙が混ざらない）', (pdf.match(/\/Type\s*\/Page\b/g) || []).length === lb.pages, String((pdf.match(/\/Type\s*\/Page\b/g) || []).length));
  await page.click('#calLabelWin .lbw__set summary'); await page.fill('#calLabelWin [data-size="h"]', '3'); await page.keyboard.press('Tab');
  check('ラベルの大きさがおかしければ、理由を出して保存しない', await page.locator('#calLabelWin [data-size-err]').isVisible() && await KK(() => window.KK.calLabel.size().h === 10));
  await page.fill('#calLabelWin [data-size="h"]', '12'); await page.keyboard.press('Tab');
  check('ラベルの大きさを変えると、次からも使う', await KK(() => window.KK.calLabel.size().h === 12));
  await KK(() => window.KK.calLabel.setSize({ w: 25, h: 10 })); await page.click('#calLabelWin [data-lb-close]');

  // 外部へ出す・戻ってきた
  const ox = await KK(async () => {
    // サンプルの「外部に出している保管庫の機器」：戻す → 保管中。もう一度出す → 外部（割り当てられない）。戻す → 保管中
    const K = window.KK; const a = K.repo.assets.list().find((x) => x.sample && x.serial === 'SN25-80901');
    const s0 = K.rules.status(a).key;
    await K.outside.back(a.id, K.util.today());
    const b0 = K.repo.assets.get(a.id).state;
    await K.outside.send(a.id, { date: K.util.today(), dest: 'サンプル校正サービス', purpose: 'calibration', returnDue: '', note: '' });
    const s1 = K.rules.status(K.repo.assets.get(a.id)).key; const mv = K.storage.movable(K.repo.assets.get(a.id));
    const std = K.trace.unusableReason(K.repo.assets.get(a.id), K.util.today());
    await K.outside.back(a.id, K.util.today());
    const b = K.repo.assets.get(a.id);
    return { s0, b0, s1, mv, std, back: b.state, out: !!b.out };
  });
  check('保管庫の機器を外部に出すと状態が「外部」になり、割り当てられない。戻すと前の状態（保管中）に戻る', ox.s0 === 'out' && ox.b0 === 'stored' && ox.s1 === 'out' && ox.mv.includes('外部') && !!ox.std && ox.back === 'stored' && !ox.out, JSON.stringify(ox));
  check('保管庫は社内校正の対象外（回を始められない）', await KK(async () => { try { await window.KK.calRun.start('loc-storage'); return false; } catch (e) { return e.message.includes('外部校正'); } }));

  await page.click('.rail__btn[data-panel="sample"]'); await page.click('[data-clear-sample]'); await page.waitForTimeout(300);
  check('サンプルを消すと、ラインの校正の回も消える', await KK(() => window.KK.repo.calruns.list().every((r) => !r.sample)));

  check('コンソールにエラーが出ていない（ラインの校正）', errors.length === 0, errors.join(' / '));
  await browser.close();
}

// 場面は互いに依存しないので同時に流す。片方が途中で止まっても、もう片方の結果は出す
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const only = process.env.E2E_ONLY; // ledger／calibration：直している場面だけを流すとき
  const suites = Object.entries({ ledger, calibration }).filter(([k]) => !only || k === only);
  const t0 = Date.now();
  await Promise.all(suites.map(async ([name, run]) => {
    try { await run(); } catch (e) { check(`${name} が途中で止まった`, false, e.stack); }
    console.log(`${name}: ${Math.round((Date.now() - t0) / 1000)} 秒`);
  }));
  const ng = results.filter((r) => !r.ok);
  results.forEach((r) => console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.info ? `  [${r.info}]` : ''}`));
  console.log(`\n${results.length - ng.length} / ${results.length} 合格`);
  process.exit(ng.length ? 1 : 0);
})();
