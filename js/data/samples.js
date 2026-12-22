/* ── サンプルデータ ──
   パターンごとに登録簿へ登録する。乱数の種は固定。日付は今日を基準にずらすので、いつ開いても状態がばらける。
   サンプルの記録にはすべて sample: true を付け、「サンプルだけを消す」で利用者のデータを残して消す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;

  KK.samplePatterns = KK.createRegistry('samplePatterns');

  /** サンプルの会社（架空の名前・連絡先。実在の会社とは関係ありません） */
  const SAMPLE_COMPANIES = {
    'サンプル精機': { short: 'S精機', phone: '000-000-0001', address: '（架空）東京都サンプル区 1-1', url: 'https://example.com/seiki',
      contacts: [{ name: '山田 一郎', dept: '営業部', phone: '000-000-0011', email: 'yamada@example.com', note: '購入・見積' },
        { name: '鈴木 花子', dept: '校正サービス課', phone: '000-000-0012', email: 'suzuki@example.com', note: '修理・校正の受付' }] },
    'サンプルゲージ': { phone: '000-000-0002', contacts: [{ name: '佐藤 次郎', dept: '営業', phone: '000-000-0021', email: 'sato@example.com', note: '' }] },
    'サンプル試験機': { short: 'S試験機', phone: '000-000-0003', accreditation: 'JCSS 0000（架空）',
      contacts: [{ name: '高橋 三郎', dept: 'サービス部', phone: '000-000-0031', email: 'takahashi@example.com', note: '試験機の定期校正・点検' }] },
    'サンプル校正サービス': { short: 'S校正', phone: '000-000-0004', accreditation: 'JCSS 0001（架空）', url: 'https://example.com/calib',
      contacts: [{ name: '伊藤 四郎', dept: '受付', phone: '000-000-0041', email: 'ito@example.com', note: '発送前に連絡' }] }
  };

  // ── サンプルの写真・書類（その場で作る絵と PDF。外部のファイルは使わない） ──
  const DRAW = {
    micro: '<g fill="none" stroke="#2f4a6d" stroke-width="12"><path d="M140 120 v130 a120 120 0 0 0 240 0 v-130"/></g><rect x="360" y="105" width="220" height="40" fill="#8aa0bd"/><rect x="430" y="92" width="150" height="66" rx="10" fill="#2f4a6d"/><rect x="190" y="190" width="120" height="48" rx="6" fill="#d8e0ea" stroke="#2f4a6d" stroke-width="3"/><text x="200" y="224" font-size="26" fill="#2f4a6d" font-family="monospace">12.345</text>',
    caliper: '<rect x="50" y="200" width="540" height="42" fill="#8aa0bd"/><path d="M80 200 v-130 h42 v130 z" fill="#2f4a6d"/><path d="M230 200 v-115 h42 v115 z" fill="#2f4a6d"/><rect x="210" y="242" width="160" height="78" rx="10" fill="#2f4a6d"/><text x="228" y="292" font-size="28" fill="#d8e0ea" font-family="monospace">25.40</text>',
    gbset: '<rect x="70" y="90" width="500" height="300" rx="14" fill="#6b5a45"/><rect x="92" y="112" width="456" height="256" fill="#2b2b2b"/>'
      + Array.from({ length: 9 }, (_, i) => `<rect x="${110 + i * 48}" y="${135 + (i % 3) * 14}" width="34" height="${200 - (i % 3) * 14}" fill="#cfd6df" stroke="#8a96a6" stroke-width="2"/>`).join('')
  };
  const sampleSvg = (title, draw) => new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="#eef2f7"/>${DRAW[draw]}<text x="20" y="455" font-size="22" fill="#5b6b80" font-family="sans-serif">${title}（サンプル写真）</text></svg>`], { type: 'image/svg+xml' });
  /** 1 ページの PDF（英数字だけ。日本語は字形が要るため使わない） */
  function samplePdf(lines) {
    const q = (t) => t.replace(/[\\()]/g, (m) => '\\' + m);
    const content = `BT /F1 16 Tf 60 780 Td ${lines.map((l, i) => `${i ? '0 -26 Td ' : ''}(${q(l)}) Tj`).join(' ')} ET`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
    let out = '%PDF-1.4\n'; const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([out], { type: 'application/pdf' });
  }

  /** 生成の作業台。設置先を名前の経路で用意し、個体と記録を積み上げる */
  function builder(seed) {
    const repo = KK.repo;
    const rnd = U.seeded(seed);
    const today = U.today();
    const out = { locations: [], categories: [], assets: [], events: [], companies: [], models: [], attachments: [] };
    const locByPath = new Map();

    function loc(path) {
      let parentId = null;
      path.forEach((name, i) => {
        const key = path.slice(0, i + 1).join('/');
        let id = locByPath.get(key);
        if (!id) {
          const found = repo.locations.list().find((l) => l.name === name && (l.parentId || null) === parentId);
          if (found) id = found.id;
          else {
            id = U.uid('l');
            out.locations.push({ id, name, parentId, order: out.locations.length, sample: true });
          }
          locByPath.set(key, id);
        }
        parentId = id;
      });
      return parentId;
    }
    /** まだ保存していない設置先も含めて経路名を作る */
    function pathOf(id) {
      const find = (x) => out.locations.find((l) => l.id === x) || repo.locations.get(x);
      const names = [];
      for (let l = find(id), g = 0; l && g < 20; l = find(l.parentId), g++) names.unshift(l.name);
      return names.join(' › ');
    }
    function cat(id) {
      if (!repo.categories.get(id) && !out.categories.some((c) => c.id === id)) {
        const def = KK.defaultCategories.find((c) => c.id === id);
        out.categories.push({ ...JSON.parse(JSON.stringify(def)), sample: true });
      }
      return id;
    }
    /** 会社：名前で探し、なければサンプルとして作る（実在の会社とは関係のない架空の名前を使う） */
    function company(name) {
      if (!name) return null;
      const found = repo.companies.list().find((c) => U.norm(c.name) === U.norm(name)) || out.companies.find((c) => c.name === name);
      if (found) return found.id;
      const extra = SAMPLE_COMPANIES[name] || {};
      const c = { id: U.uid('co'), name, short: '', phone: '', address: '', url: '', accreditation: '', note: 'サンプルの架空の会社です', contacts: [], props: {}, createdAt: U.nowIso(), sample: true, ...extra };
      out.companies.push(c);
      return c.id;
    }
    /** 型式：分類・文字・メーカーが同じなら 1 件にまとめる */
    function model(categoryId, text, makerId, range, props = {}, resolution = null) {
      const parts = KK.directory.splitModel(text);
      const found = [...repo.models.list(), ...out.models].find((m) => m.categoryId === categoryId && m.modelNo === parts.modelNo && m.name === parts.name && (m.makerId || null) === makerId);
      if (found) return found.id;
      const m = { id: U.uid('md'), categoryId, ...parts, makerId, range, unit: null, resolution, props, note: '', createdAt: U.nowIso(), sample: true };
      out.models.push(m);
      return m.id;
    }
    /** 期限までの残り日数を指定して前回校正日を作る（負なら期限切れ） */
    function calForDaysLeft(intervalMonths, daysLeft) {
      const due = new Date(Date.parse(today) + daysLeft * 86400000).toISOString().slice(0, 10);
      return U.addMonths(due, -intervalMonths);
    }
    function asset(a) {
      const def = KK.defaultCategories.find((c) => c.id === a.categoryId);
      const interval = a.intervalMonths || def?.intervalMonths || 12;
      const lastCalDate = a.lastCalDate !== undefined ? a.lastCalDate
        : calForDaysLeft(interval, a.daysLeft ?? Math.round(rnd() * 330 - 20));
      // 型式で決める値（メーカー・測定範囲・最小表示量・型式で決める項目）は型式に持たせる（型式がなければ機器に直接）
      const { range: rangeText, ...all } = a.props || {};
      const range = rangeText ? { ...KK.directory.parseRange(rangeText), unit: null } : null;
      const makerId = company(a.maker);
      const viaModel = new Set([...(def?.fields || []), ...KK.kindFields.custom(def?.kind || 'measure')].filter((f) => f.place === 'model').map((f) => f.key));
      const props = {}; const modelProps = {};
      Object.entries(all).forEach(([k, v]) => { (a.model && viaModel.has(k) ? modelProps : props)[k] = v; });
      const modelId = a.model ? model(a.categoryId, a.model, makerId, range, modelProps, a.modelRes || null) : null;
      // 古いデータの例：型式と違う値を機器が持っている（分類と型式の「直してほしい機器」に出る）
      Object.assign(props, a.legacy?.props || {});
      const x = {
        id: U.uid('a'), createdAt: U.nowIso(), updatedAt: U.nowIso(),
        categoryId: cat(a.categoryId), locationId: a.locationId, parentId: a.parentId || null,
        mgmtNo: a.mgmtNo || '', serial: a.serial || '', model: '', maker: '',
        modelId, makerId: modelId ? null : makerId, range: modelId ? null : range,
        calType: a.calType || null, calibratorId: company(a.calibrator),
        lastCalDate, intervalMonths: a.intervalMonths || null, state: a.state || 'active',
        unit: a.unit ?? null, resolution: a.legacy?.resolution || null,
        note: a.note || '', props, sample: true
      };
      out.assets.push(x);
      const regDate = U.addMonths(lastCalDate || today, -interval * 2);
      out.events.push({ id: U.uid('e'), assetId: x.id, type: 'register', date: regDate < today ? regDate : today, text: `${pathOf(x.locationId)} に登録`, createdAt: U.nowIso(), sample: true });
      if (lastCalDate) {
        [0, 1].forEach((k) => {
          const d = U.addMonths(lastCalDate, -interval * k);
          out.events.push({ id: U.uid('e'), assetId: x.id, type: 'calibration', date: d, text: k === 0 ? '合格' : (rnd() < 0.3 ? '調整後合格' : '合格'), by: a.by || '田中', createdAt: U.nowIso(), sample: true });
        });
      }
      return x;
    }
    /** 写真・書類を付ける（サンプルとして消せる） */
    function attach(x, kind, blob, name, extra = {}) {
      out.attachments.push({ id: U.uid('f'), assetId: x.id, name, type: blob.type, size: blob.size, blob, createdAt: U.nowIso(), kind, sample: true, ...extra });
    }
    return { loc, asset, attach, rnd, out, today };
  }

  // ── パターン：測定機器（ライン別） ──
  KK.samplePatterns.register({
    id: 'lines', order: 1, label: '測定機器（ライン別）', icon: 'fa-ruler-combined',
    desc: '3 ラインに同じ管理番号（M-001 など）があり、期限切れ・期限間近・保管中・廃棄後の番号再利用、型式で表示桁を変えたマイクロメータ、型式と違う値が残った古いデータの例、保管庫の割り当て待ちの機器、精度確認（外部校正）の合格・不合格を含む',
    build() {
      const b = builder(101);
      const lines = [['製造部', '加工課', '第1加工ライン'], ['製造部', '加工課', '第2加工ライン'], ['製造部', '組立課', '組立ライン']];
      const plan = [
        ['cat-micro', 'M-001', 'SM-25D デジタル外側マイクロ', { range: '0-25 mm', tolerance: '2' }],
        ['cat-micro', 'M-002', 'SM-50D デジタル外側マイクロ', { range: '25-50 mm', tolerance: '2' }],
        ['cat-caliper', 'N-001', 'SC-150D デジタルノギス', { range: '0-150 mm', display: 'デジタル' }],
        ['cat-caliper', 'N-002', 'SC-200D デジタルノギス', { range: '0-200 mm', display: 'デジタル' }],
        ['cat-feeler', 'S-001', 'FG-13 すきまゲージ13枚組', { leaves: 13, range: '0.03-0.5 mm' }],
        ['cat-dial', 'D-001', 'DG-10 ダイヤルゲージ', { range: '0-10 mm' }]
      ];
      const daysLeft = [[-9, 14, 120, 200, 6, 90], [-7, 180, 25, 300, -2, 45], [60, 150, 240, 12, 175, 320]];
      lines.forEach((path, li) => {
        const locationId = b.loc(path);
        plan.forEach(([categoryId, mgmtNo, model, props], pi) => {
          if (li === 2 && pi === 5) return;
          b.asset({ categoryId, locationId, mgmtNo, model, maker: categoryId === 'cat-feeler' ? 'サンプルゲージ' : 'サンプル精機', props, daysLeft: daysLeft[li][pi], serial: categoryId === 'cat-dial' ? `DG${8800 + li}` : '',
            ...(li === 1 && categoryId === 'cat-dial' ? { calType: 'external', calibrator: 'サンプル校正サービス', note: 'このダイヤルゲージだけ外部校正に出している（校正区分を上書き）' } : {}) });
        });
      });
      const l2 = b.loc(lines[1]);
      b.asset({ categoryId: 'cat-micro', locationId: l2, mgmtNo: 'M-002', model: 'SM-25D デジタル外側マイクロ', maker: 'サンプル精機', state: 'retired', daysLeft: -400, note: '摩耗のため廃棄。管理番号は後継機で再利用' });
      const m5 = b.asset({ categoryId: 'cat-micro', locationId: b.loc(lines[2]), mgmtNo: 'M-005', model: 'SM-25A アナログ外側マイクロ', maker: 'サンプル精機', modelRes: '0.01', daysLeft: 140, props: { range: '0-25 mm', tolerance: '4' }, note: 'アナログ表示のため、型式（SM-25A）で表示桁を 0.01 mm にしている' });
      b.attach(m5, '外観写真', sampleSvg('アナログ外側マイクロ M-005', 'micro'), 'M-005_外観.svg');
      const n3 = b.asset({ categoryId: 'cat-caliper', locationId: b.loc(['製造部', '加工課']), mgmtNo: 'N-003', model: 'SC-150D デジタルノギス', maker: 'サンプル精機', state: 'stored', daysLeft: 80, note: '予備機。課で保管' });
      b.attach(n3, '外観写真', sampleSvg('デジタルノギス N-003', 'caliper'), 'N-003_外観.svg');
      b.attach(n3, '取扱説明書', samplePdf(['SC-150D Digital Caliper', 'Instruction Manual (sample)', '', '1. Clean the jaws before use.', '2. Press ZERO with the jaws closed.']), 'SC-150D_取扱説明書.pdf');
      // 保管庫：ラインに割り当てる前の機器（マイクロメータ・ノギスは製造番号だけ、ダイヤルゲージは管理番号で見分ける）
      const store = KK.storage.ID;
      b.asset({ categoryId: 'cat-micro', locationId: store, serial: 'SN25-70411', model: 'SM-25D デジタル外側マイクロ', maker: 'サンプル精機', state: 'stored', daysLeft: 200, props: { range: '0-25 mm', tolerance: '2' }, note: '新規購入。割り当て待ち' });
      b.asset({ categoryId: 'cat-micro', locationId: store, serial: 'SN25-70412', model: 'SM-25D デジタル外側マイクロ', maker: 'サンプル精機', state: 'stored', daysLeft: -15, props: { range: '0-25 mm', tolerance: '2' }, legacy: { props: { tolerance: '3' } }, note: '期限切れ。割り当て前に校正が必要。古いデータの例：器差許容値を機器に 3 µm と入れたまま（型式は 2 µm）。「分類と型式」の「直してほしい機器」で直せます' });
      b.asset({ categoryId: 'cat-caliper', locationId: store, serial: 'SC15-33019', model: 'SC-150D デジタルノギス', maker: 'サンプル精機', state: 'stored', daysLeft: 160, props: { range: '0-150 mm', display: 'デジタル' } });
      b.asset({ categoryId: 'cat-dial', locationId: store, mgmtNo: 'D-900', serial: '', model: 'DG-10 ダイヤルゲージ', maker: 'サンプル精機', state: 'stored', daysLeft: 100, props: { range: '0-10 mm' } });
      // 精度確認：社内校正の機器を外部に出した記録（第2加工ラインの M-001 は不合格）
      const pick = (line, no) => b.out.assets.find((x) => x.locationId === b.loc(lines[line]) && x.mgmtNo === no && x.state === 'active');
      const verify = (x, daysAgo, result, note, certNo) => {
        const stop = result === 'fail' ? { stateFrom: x.state, stateTo: 'stopped' } : {};
        if (result === 'fail') x.state = 'stopped'; // 不合格の機器は使用停止にする（KK.calRecord.save と同じ）
        const date = new Date(Date.parse(b.today) - daysAgo * 86400000).toISOString().slice(0, 10);
        // 校正会社は第2加工ラインのダイヤルゲージで作られている（無ければ既存の会社から探す）
        const co = [...b.out.companies, ...KK.repo.companies.list()].find((c) => c.name === 'サンプル校正サービス')?.id || null;
        b.out.events.push({ id: U.uid('e'), assetId: x.id, type: 'calibration', source: 'record', date, createdAt: U.nowIso(), sample: true,
          purpose: 'verify', calType: 'external', calibratorId: co, calibratorLabel: 'サンプル校正サービス', result, certNo, note, updatesDue: false, prevLastCalDate: x.lastCalDate,
          ...stop, standards: [], standardLabels: [], text: `精度確認（外部） サンプル校正サービス ${result === 'pass' ? '合格' : '不合格'} 成績書 ${certNo}${stop.stateTo ? ' → 使用停止' : ''}` });
      };
      // 校正の項目と合格基準（型式ごと）と、測定値の入った定期校正の記録
      const items = (from, tol) => [0, 5, 10, 15, 20, 25].map((n) => ({ id: U.uid('ci'), type: 'value', label: '', nominal: String(from + n), unit: 'mm', lower: `-${tol}`, upper: tol, tolUnit: 'µm' }))
        .concat([['外観', '傷・打痕・さびがないこと'], ['作動', 'スピンドルが全域で滑らかに動くこと']].map(([label, criterion]) => ({ id: U.uid('ci'), type: 'check', label, criterion })));
      b.out.models.forEach((m) => { if (m.modelNo === 'SM-25D') m.calItems = items(0, '2'); if (m.modelNo === 'SM-50D') m.calItems = items(25, '3'); });
      const done = pick(2, 'M-001'); const spec = b.out.models.find((m) => m.id === done.modelId)?.calItems;
      const ev0 = b.out.events.find((e) => e.assetId === done.id && e.type === 'calibration' && e.date === done.lastCalDate);
      if (spec && ev0) {
        const values = Object.fromEntries(spec.map((it, i) => [it.id, it.type === 'check' ? 'ok' : (Number(it.nominal) + [0, 0.001, 0, -0.001, 0.001, 0.002][i]).toFixed(3)]));
        Object.assign(ev0, { source: 'record', purpose: 'periodic', calType: 'internal', calibratorId: null, calibratorLabel: '', result: 'pass', certNo: '', note: '', updatesDue: true,
          prevLastCalDate: U.addMonths(done.lastCalDate, -12), standards: [], standardLabels: [], measures: KK.measure.snapshot(spec, values), text: `定期校正（社内） 合格 測定 ${spec.length} 項目` });
      }
      const asStd = pick(0, 'D-001'); if (asStd) asStd.asStandard = true; // 測定機器を標準器として使う例
      verify(pick(0, 'M-002'), 20, 'pass', '社内校正値と外部校正値の差は 0.5 µm 以内', 'SC-2026-0412');
      verify(pick(1, 'M-001'), 5, 'fail', '25 mm で +6 µm（許容 ±2 µm）。社内校正の結果と食い違うため調査中', 'SC-2026-0457');
      return b.out;
    }
  });

  // ── パターン：標準器（セットと子） ──
  KK.samplePatterns.register({
    id: 'standards', order: 2, label: '標準器（セットと子）', icon: 'fa-scale-balanced',
    desc: 'ブロックゲージセット 2 組と中のゲージ（兄弟）、校正用マイクロ・すきまゲージ。期限切れの標準器を含み、測定機器と一緒に読み込むと「校正に使った標準器」がつながる',
    build() {
      const b = builder(202);
      const room = b.loc(['品質保証部', '品証課', '標準室']);
      // 標準器は「標準器名」で見分ける（セットの中のゲージは「セット名-呼び寸法」）
      const set1 = b.asset({ categoryId: 'cat-gbset', locationId: room, serial: 'BS-210455', model: 'BG-47 0級 47個組', maker: 'サンプル精機', calibrator: 'サンプル校正サービス', daysLeft: 70, props: { stdName: 'ブロックゲージ①', grade: '0級', pieces: 47, certNo: 'JCSS-0123-24' } });
      b.attach(set1, '外観写真', sampleSvg('ブロックゲージセット ①（47 個組）', 'gbset'), 'ブロックゲージ①_外観.svg', { main: true });
      b.attach(set1, '校正証明書', samplePdf(['Calibration Certificate (sample)', 'Certificate No. JCSS-0123-24', 'Item: Gauge block set 47 pcs, grade 0', 'Serial No. BS-210455', `Date of calibration: ${set1.lastCalDate}`, 'Result: within tolerance']), 'JCSS-0123-24_校正証明書.pdf', { date: set1.lastCalDate });
      // 毎回の校正で増える証明書の例：前回・前々回・その前（並びには最新だけを出し、残りは「過去の校正証明書」に畳む）
      const cals = b.out.events.filter((e) => e.assetId === set1.id && e.type === 'calibration').map((e) => e.date).sort().reverse();
      const iv = (Number(cals[0].slice(0, 4)) - Number(cals[1].slice(0, 4))) * 12 + Number(cals[0].slice(5, 7)) - Number(cals[1].slice(5, 7));
      const olds = [1, 2, 3].map((k) => KK.util.addMonths(cals[0], -iv * k));
      olds.forEach((d, i) => b.attach(set1, '校正証明書', samplePdf(['Calibration Certificate (sample)', `Certificate No. JCSS-0123-${23 - i}`, 'Item: Gauge block set 47 pcs, grade 0', 'Serial No. BS-210455', `Date of calibration: ${d}`, 'Result: within tolerance']), `JCSS-0123-${23 - i}_校正証明書.pdf`, { date: d }));
      [1, 2, 5, 10, 20].forEach((n, i) => b.asset({ categoryId: 'cat-gb', locationId: room, parentId: set1.id, serial: `BS-210455-${String(n).padStart(2, '0')}`, lastCalDate: i === 3 ? undefined : '', daysLeft: 12, props: { stdName: `ブロックゲージ①-${n}`, nominal: n, deviation: Number((b.rnd() * 0.2 - 0.1).toFixed(2)) } }));
      const set2 = b.asset({ categoryId: 'cat-gbset', locationId: room, serial: 'BS-198812', model: 'BG-32 1級 32個組', maker: 'サンプル精機', calibrator: 'サンプル校正サービス', daysLeft: 400, props: { stdName: 'ブロックゲージ②', grade: '1級', pieces: 32 } });
      [1, 3, 8].forEach((n) => b.asset({ categoryId: 'cat-gb', locationId: room, parentId: set2.id, serial: `BS-198812-${String(n).padStart(2, '0')}`, lastCalDate: '', props: { stdName: `ブロックゲージ②-${n}`, nominal: n }, ...(n === 8 ? { calType: 'internal', note: 'このゲージだけ社内で比較校正している（校正区分を上書き）' } : {}) }));
      b.asset({ categoryId: 'cat-calmicro', locationId: room, serial: 'CM55102', model: 'CM-25 基準棒付', maker: 'サンプル精機', daysLeft: 35, props: { stdName: '校正用マイクロメータ①', range: '0-25 mm' } });
      b.asset({ categoryId: 'cat-calfeeler', locationId: room, serial: 'TG-7781', model: 'CF-100 校正用すきまゲージ', maker: 'サンプルゲージ', daysLeft: 280, props: { stdName: '校正用すきまゲージ①' } });
      // 標準器名を入れていない標準器（移し替えた直後の状態の例）。表では製造番号を出し、「標準器名 未入力」で絞り込める
      b.asset({ categoryId: 'cat-calfeeler', locationId: room, serial: 'TG-8102', model: 'CF-050 校正用すきまゲージ', maker: 'サンプルゲージ', daysLeft: -20, note: '外部校正に出し忘れ。期限切れの間に使った記録がある' });
      return b.out;
    }
  });

  // ── パターン：試験機器（親・子・孫） ──
  KK.samplePatterns.register({
    id: 'testers', order: 3, label: '試験機器（親・子・孫）', icon: 'fa-gauge-high',
    desc: '引張試験機 › 力計 › ロードセル の 3 階層と、校正日がずれた伸び計（兄弟）',
    build() {
      const b = builder(303);
      const lab = b.loc(['品質保証部', '品証課', '試験室']);
      const t = b.asset({ categoryId: 'cat-tensile', locationId: lab, mgmtNo: 'T-01', serial: 'AG-X-5531', model: 'UT-100 万能試験機', maker: 'サンプル試験機', calibrator: 'サンプル試験機', daysLeft: 75, by: 'サンプル試験機', props: { capacity: 100, grade: '1級' } });
      const f = b.asset({ categoryId: 'cat-force', locationId: lab, parentId: t.id, serial: 'FC-30018', model: 'FC-100 荷重計測系', maker: 'サンプル試験機', lastCalDate: '', props: { capacity: 100 } });
      b.asset({ categoryId: 'cat-loadcell', locationId: lab, parentId: f.id, serial: 'LC-88120', model: 'LC-100 ロードセル', maker: 'サンプル試験機', lastCalDate: '', props: { capacity: 100 } });
      b.asset({ categoryId: 'cat-ext', locationId: lab, parentId: t.id, serial: 'EX-20514', model: 'EX-50 伸び計', maker: 'サンプル試験機', daysLeft: -4, by: 'サンプル試験機', note: '試験機と同日に校正できなかったため期限がずれている', props: { gauge: 50, stroke: 10 } });
      const t2 = b.asset({ categoryId: 'cat-tensile', locationId: lab, mgmtNo: 'T-02', serial: 'AGS-1102', model: 'UT-10 万能試験機', maker: 'サンプル試験機', calibrator: 'サンプル試験機', daysLeft: 210, props: { capacity: 10, grade: '1級' } });
      b.asset({ categoryId: 'cat-force', locationId: lab, parentId: t2.id, serial: 'FC-10077', model: 'FC-10 荷重計測系', maker: 'サンプル試験機', lastCalDate: '', modelRes: 'raw', note: '表示器の桁がレンジで変わるため、型式（FC-10）の最小表示量を「入力値のまま」にしている（分類の 0.01 を引き継がない）' });
      return b.out;
    }
  });

  // ── パターン：大量データ（速さの確認） ──
  KK.samplePatterns.register({
    id: 'bulk', order: 4, label: '大量データ（2,000 個体）', icon: 'fa-database',
    desc: '20 ラインに 100 個体ずつ。一覧・検索・絞り込みの速さを確かめる',
    build() {
      const b = builder(404);
      const cats = ['cat-micro', 'cat-caliper', 'cat-feeler', 'cat-dial'];
      const prefix = { 'cat-micro': 'M', 'cat-caliper': 'N', 'cat-feeler': 'S', 'cat-dial': 'D' };
      for (let l = 1; l <= 20; l++) {
        const locationId = b.loc(['大量サンプル工場', `第${Math.ceil(l / 5)}製造課`, `ライン${String(l).padStart(2, '0')}`]);
        for (let i = 1; i <= 100; i++) {
          const c = cats[i % 4];
          b.asset({ categoryId: c, locationId, mgmtNo: `${prefix[c]}-${String(i).padStart(3, '0')}`, model: '量産型', maker: 'サンプル', daysLeft: Math.round(b.rnd() * 400 - 40) });
        }
      }
      return b.out;
    }
  });

  // ── パターン：1 ライン分の校正（帳票） ──
  KK.samplePatterns.register({
    id: 'round', order: 5, label: 'ライン 1 つ分の校正（帳票用）', icon: 'fa-file-lines',
    desc: '第3加工ラインを 3 日に分けて校正した記録。3 回ずつ測るノギス、不合格 1 台、まだ校正していない 1 台を含み、帳票の見え方を確かめられる',
    build() {
      const b = builder(505); const line = b.loc(['製造部', '加工課', '第3加工ライン']);
      const day = (n) => new Date(Date.parse(b.today) - n * 86400000).toISOString().slice(0, 10);
      const value = (nominal, tol, tolUnit, times = '') => ({ id: U.uid('ci'), type: 'value', label: '', nominal, unit: 'mm', lower: `-${tol}`, upper: tol, tolUnit, times });
      const look = () => ({ id: U.uid('ci'), type: 'check', label: '外観', criterion: '傷・打痕・さびがないこと' });
      const specs = { 'SM-30D': [...['0', '5', '10', '15', '20', '25'].map((n) => value(n, '2', 'µm')), look()], 'SC-180D': [...['50', '100', '150'].map((n) => value(n, '0.02', 'mm', '3')), look()], 'DG-12': [...['2', '5', '10'].map((n) => value(n, '0.01', 'mm')), look()] };
      const M_ = ['cat-micro', 'SM-30D デジタル外側マイクロ', '0-30 mm', 3]; const C_ = ['cat-caliper', 'SC-180D デジタルノギス', '0-180 mm', 2]; const D_ = ['cat-dial', 'DG-12 ダイヤルゲージ', '0-12 mm', 2];
      const plan = [[M_, 'M-301', 4, '22.8'], [M_, 'M-302', 4, '22.8'], [M_, 'M-303', 3, '23.1'], [C_, 'N-301', 3, '23.1'], [C_, 'N-302', 2, '23.4', 'fail'], [D_, 'D-301', 2, '23.4'], [D_, 'D-302', null]];
      plan.forEach(([[categoryId, model, range], mgmtNo, ago, temp, fail]) => {
        const x = b.asset({ categoryId, locationId: line, mgmtNo, model, maker: 'サンプル精機', props: { range }, lastCalDate: ago == null ? U.addMonths(b.today, -11) : fail ? U.addMonths(day(ago), -12) : day(ago), ...(fail ? { state: 'stopped' } : {}) });
        const m = b.out.models.find((k) => k.id === x.modelId); if (!m.calItems) m.calItems = specs[m.modelNo];
        if (ago == null) return;
        b.out.events = b.out.events.filter((e) => !(e.assetId === x.id && e.type === 'calibration' && e.date === day(ago)));
        const digits = categoryId === 'cat-micro' ? 3 : 2; const unit = 10 ** -digits;
        const values = Object.fromEntries(m.calItems.map((it, i) => {
          const read = (k) => (Number(it.nominal) + (fail && i === 2 && k === 1 ? 0.03 : ((i + k) % 3 - 1) * unit)).toFixed(digits);
          return [it.id, it.type === 'check' ? 'ok' : it.times ? [read(0), read(1), read(2)] : read(0)];
        }));
        b.out.events.push({ id: U.uid('e'), assetId: x.id, type: 'calibration', source: 'record', date: day(ago), createdAt: U.nowIso(), sample: true, purpose: 'periodic', calType: 'internal', calibratorId: null, calibratorLabel: '',
          result: fail ? 'fail' : 'pass', certNo: '', note: fail ? '150 mm で許容を外れたため使用停止' : '', updatesDue: !fail, prevLastCalDate: U.addMonths(day(ago), -12), temp, standards: [], standardLabels: [],
          ...(fail ? { stateFrom: 'active', stateTo: 'stopped' } : {}), measures: KK.measure.snapshot(m.calItems, values), text: `定期校正（社内） ${fail ? '不合格' : '合格'} 測定 ${m.calItems.length} 項目` });
      });
      return b.out;
    }
  });

  // ── 読み込み・消去 ──
  KK.sampleService = {
    loaded: () => KK.repo.settings.get('samplesLoaded', []),
    async load(id) {
      const p = KK.samplePatterns.get(id);
      if (this.loaded().includes(id)) throw new Error('このサンプルは読み込み済みです');
      const data = p.build();
      const repo = KK.repo;
      await repo.commit([
        ...data.locations.map((x) => repo.put('locations', x)),
        ...data.categories.map((x) => repo.put('categories', x)),
        ...data.companies.map((x) => repo.put('companies', x)),
        ...data.models.map((x) => repo.put('models', x)),
        ...data.assets.map((x) => repo.put('assets', x)),
        ...data.events.map((x) => repo.put('events', x)),
        ...(data.attachments || []).map((x) => repo.put('attachments', x))
      ], 'sample');
      await repo.settings.set('samplesLoaded', [...this.loaded(), id]);
      await this.linkTraceability();
      return data;
    },
    /**
     * サンプル同士の「校正に使った標準器」をつなぐ。読み込む順番によらず、両方そろった時点でつながる。
     * 対象はサンプルの校正記録で、まだ標準器が付いていないものだけ。
     */
    async linkTraceability() {
      const repo = KK.repo;
      const bySerial = (s) => repo.assets.list().find((a) => a.sample && a.serial === s);
      const plan = {
        'cat-micro': ['BS-210455-01', 'BS-210455-05', 'BS-210455-10'],
        'cat-dial': ['BS-210455-01', 'BS-210455-02'],
        'cat-caliper': ['BS-198812'],
        'cat-calmicro': ['BS-210455-02', 'BS-210455-20']
      };
      const ops = [];
      repo.assets.list().filter((a) => a.sample && a.lastCalDate).forEach((a) => {
        let serials = plan[a.categoryId];
        if (a.categoryId === 'cat-feeler') serials = [KK.util.daysBetween(a.lastCalDate, KK.util.today()) < 20 ? 'TG-8102' : 'TG-7781'];
        if (!serials) return;
        const ids = serials.map(bySerial).filter(Boolean).map((s) => s.id);
        if (!ids.length) return;
        KK.trace.calibrations(a).forEach((e) => {
          if (e.sample && !(e.standards || []).length) ops.push(repo.put('events', { ...e, ...KK.trace.stamp(ids) }));
        });
      });
      if (ops.length) await repo.commit(ops, 'sample');
    },
    count() {
      return KK.repo.assets.list().filter((a) => a.sample).length;
    },
    /** サンプルだけを消す。利用者のデータは残す。取り消し用の写しを返す */
    async clear() {
      const repo = KK.repo;
      const sampleIds = new Set(repo.assets.list().filter((a) => a.sample).map((a) => a.id));
      // 利用者がサンプルのセットに子を入れていたら、そのセット（と上の親）は利用者のデータとして残す
      // （親を外すと、親が必須の分類では親のない子になるため）
      const adopted = new Map();
      repo.assets.list().filter((a) => !a.sample).forEach((a) => repo.assets.ancestors(a.id).forEach((p) => { if (p.sample) adopted.set(p.id, p); }));
      adopted.forEach((p, id) => sampleIds.delete(id));
      const snap = await repo.snapshotAssets([...sampleIds]);
      const ops = [...sampleIds].map((id) => repo.del('assets', id));
      snap.events.forEach((e) => ops.push(repo.del('events', e.id)));
      snap.attachments.forEach((x) => ops.push(repo.del('attachments', x.id)));
      adopted.forEach((p) => ops.push(repo.put('assets', { ...p, sample: false })));
      snap.detached = [...adopted.values()]; // 取り消しでサンプルに戻す
      // 利用者の個体・設置先が残る設置先は消さない
      const keepLoc = new Set();
      repo.assets.list().filter((a) => !sampleIds.has(a.id)).forEach((a) => {
        for (let l = repo.locations.get(a.locationId); l; l = repo.locations.get(l.parentId)) keepLoc.add(l.id);
      });
      repo.locations.list().filter((l) => !l.sample).forEach((l) => {
        for (let p = repo.locations.get(l.parentId); p; p = repo.locations.get(p.parentId)) keepLoc.add(p.id);
      });
      snap.locations = repo.locations.list().filter((l) => l.sample && !keepLoc.has(l.id));
      snap.locations.forEach((l) => ops.push(repo.del('locations', l.id)));
      // 利用者の機器・型式が使っている型式・会社は残す
      const keptAssets = repo.assets.list().filter((a) => !sampleIds.has(a.id));
      const usedModels = new Set(keptAssets.map((a) => a.modelId).filter(Boolean));
      snap.models = repo.models.list().filter((m) => m.sample && !usedModels.has(m.id));
      snap.models.forEach((m) => ops.push(repo.del('models', m.id)));
      const keptModels = repo.models.list().filter((m) => !snap.models.includes(m));
      const usedCompanies = new Set([...keptAssets.flatMap((a) => [a.makerId, a.calibratorId]), ...keptModels.map((m) => m.makerId)].filter(Boolean));
      snap.companies = repo.companies.list().filter((c) => c.sample && !usedCompanies.has(c.id));
      snap.companies.forEach((c) => ops.push(repo.del('companies', c.id)));
      const usedCats = new Set(repo.assets.list().filter((a) => !sampleIds.has(a.id)).map((a) => a.categoryId));
      snap.categories = repo.categories.list().filter((c) => c.sample && !usedCats.has(c.id));
      snap.categories.forEach((c) => ops.push(repo.del('categories', c.id)));
      snap.loaded = this.loaded();
      await repo.commit(ops, 'sample');
      await repo.settings.set('samplesLoaded', []);
      return snap;
    },
    async undoClear(snap) {
      await KK.repo.restore({ ...snap, assets: [...snap.assets, ...snap.detached] });
      await KK.repo.settings.set('samplesLoaded', snap.loaded);
    }
  };
})();
