/* ── サンプル：ラインの校正（測定値・判定・標準器・帳票） ──
   2 本の検査ラインに、校正内容（型式ごと）を決めた機器を置く。
   検査第1ラインは校正が終わった回（1 台だけ前日に校正 → 帳票の備考に出る）、検査第2ラインは途中の回。
   すきまゲージは、ラインのマイクロメータを標準器として測る（記録は「ライン名－管理番号」）。
   期限切れの校正用マイクロメータは、標準器の候補で選べないことを確かめる例。
   ほかのサンプルと同じく sample: true を付け、「サンプルだけを消す」で消える。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;

  const J = (name, criteria, marks = ['ok', 'ng']) => ({ kind: 'judge', name, criteria, marks });
  const LOOK = '測定に影響するきず・さび・変形がないこと';
  const M = (name, nominal, spec, extra = {}) => ({ kind: 'measure', name, nominal, spec, target: 'error', digits: '', reps: 1, by: 'each', std: { source: 'standard', categoryId: 'cat-gbset' }, ...extra });

  /** 型番 → 校正内容 */
  const SPECS = {
    'SM-25D': [J('外観', LOOK), J('摺動（スピンドルの送り）', '全範囲で引っ掛かりなく回ること', ['ok', 'ng', 'na']), M('ゼロ点', '0.000', '±0.002', { std: { source: '', categoryId: '' } }),
      M('器差 5.000', '5.000', '±0.002'), M('器差 10.000', '10.000', '±0.002'), M('器差 20.000', '20.000', '±0.002'), M('器差 25.000', '25.000', '±0.002', { reps: 3, by: 'mean', note: '3 回測って平均で判定' })],
    'SC-150D': [J('外観', LOOK), J('摺動', 'スムーズに開閉できること'), M('ゼロ点', '0.00', '±0.02', { std: { source: '', categoryId: '' } }), M('外側 10', '10.00', '±0.02'), M('外側 50', '50.00', '±0.02'), M('外側 100', '100.00', '±0.03', { reps: 2, criteria: 'ジョウの根元と先端で測ること' }), J('内側測定面のすき間', '測定面を閉じたとき、光が漏れないこと', ['ok', 'ng', 'na'])],
    'FG-13': [J('外観（さび・曲がり）', LOOK), M('厚さ 0.03', '0.03', '±0.005', { target: 'value', digits: '3', std: { source: 'measure', categoryId: 'cat-micro' } }),
      M('厚さ 0.10', '0.10', '±0.005', { target: 'value', digits: '3', std: { source: 'measure', categoryId: 'cat-micro' } }), M('厚さ 0.50', '0.50', '±0.008', { target: 'value', digits: '3', std: { source: 'measure', categoryId: 'cat-micro' } })],
    'DG-10': [J('外観', LOOK), J('指針の戻り', '指針が元の位置に戻ること', ['ok', 'ng', 'na']), M('器差 1.00', '1.00', '±0.01', { std: { source: 'standard', categoryId: 'cat-calmicro' } }), M('器差 5.00', '5.00', '±0.01', { std: { source: 'standard', categoryId: 'cat-calmicro' } }), M('器差 10.00', '10.00', '±0.015', { std: { source: 'standard', categoryId: 'cat-calmicro' } })]
  };

  KK.samplePatterns.register({
    id: 'calib', order: 3.5, label: 'ラインの校正（測定値と帳票）', icon: 'fa-clipboard-check',
    desc: '検査第1ライン（校正済み・1 台だけ前日に校正して備考に出る）と検査第2ライン（途中）。型式ごとの校正内容、複数回の測定と平均、〇×・該当なし、測定機器を標準器にした例（すきまゲージ）、期限切れで選べない標準器、外部に出している保管庫の機器を含む',
    build() {
      const kit = KK.sampleKit; const b = kit.builder(505);
      const room = b.loc(['品質保証部', '品証課', '標準室']);
      const l1 = b.loc(['品質保証部', '検査課', '検査第1ライン']);
      const l2 = b.loc(['品質保証部', '検査課', '検査第2ライン']);
      b.asset({ categoryId: 'cat-gbset', locationId: room, serial: 'BS-300101', model: 'BG-47 0級 47個組', maker: 'サンプル精機', calibrator: 'サンプル校正サービス', daysLeft: 230, props: { stdName: 'ブロックゲージ③', grade: '0級', pieces: 47 } });
      b.asset({ categoryId: 'cat-calmicro', locationId: room, serial: 'CM60311', model: 'CM-25 基準棒付', maker: 'サンプル精機', calibrator: 'サンプル校正サービス', daysLeft: 160, props: { stdName: '校正用マイクロメータ③', range: '0-25 mm' } });
      b.asset({ categoryId: 'cat-calmicro', locationId: room, serial: 'CM60499', model: 'CM-25 基準棒付', maker: 'サンプル精機', calibrator: 'サンプル校正サービス', daysLeft: -12, note: '期限切れ（外部校正に出し忘れ）。ラインの校正の標準器の候補では薄くなり、選べない', props: { stdName: '校正用マイクロメータ④', range: '0-25 mm' } });
      const plan = [
        ['cat-micro', 'M-101', 'SM-25D デジタル外側マイクロ', { range: '0-25 mm', tolerance: '2' }],
        ['cat-micro', 'M-102', 'SM-25D デジタル外側マイクロ', { range: '0-25 mm', tolerance: '2' }],
        ['cat-caliper', 'N-101', 'SC-150D デジタルノギス', { range: '0-150 mm', display: 'デジタル' }],
        ['cat-feeler', 'S-101', 'FG-13 すきまゲージ13枚組', { leaves: 13, range: '0.03-0.5 mm' }],
        ['cat-dial', 'D-101', 'DG-10 ダイヤルゲージ', { range: '0-10 mm' }]
      ];
      [l1, l2].forEach((loc, li) => plan.forEach(([categoryId, mgmtNo, model, props], i) => {
        if (li === 1 && i === 4) return;
        b.asset({ categoryId, locationId: loc, mgmtNo, model, maker: categoryId === 'cat-feeler' ? 'サンプルゲージ' : 'サンプル精機', props, daysLeft: li === 0 ? 300 + i : [-6, 9, 21, -3][i] }).asStandard = mgmtNo === 'M-101'; // すきまゲージの厚さを測る標準器として使う
      }));
      // 外部校正の機器（ラインの校正では「対象外」に出る）
      b.asset({ categoryId: 'cat-dial', locationId: l2, mgmtNo: 'D-190', model: 'DG-10 ダイヤルゲージ', maker: 'サンプル精機', calType: 'external', calibrator: 'サンプル校正サービス', daysLeft: 120, note: '外部校正の機器（ラインの校正の対象外）' });
      // 保管庫から外部に出している機器
      const x = b.asset({ categoryId: 'cat-micro', locationId: KK.storage.ID, serial: 'SN25-80901', model: 'SM-25D デジタル外側マイクロ', maker: 'サンプル精機', state: 'stored', daysLeft: -30, props: { range: '0-25 mm', tolerance: '2' }, note: '保管庫の予備。期限が切れたため外部校正に出している' });
      x.state = 'out';
      x.out = { date: U.addMonths(b.today, -1), dest: 'サンプル校正サービス', destId: null, returnDue: new Date(Date.parse(b.today) - 5 * 86400000).toISOString().slice(0, 10), purpose: 'calibration', note: '発送伝票 12-3456（サンプル）。戻り予定を過ぎている例（台帳の「戻り予定を過ぎた」に出る）', prevState: 'stored' };
      // 外部校正から戻ったが、結果（証明書・合否）をまだ記録していない機器（台帳の「校正結果 未記録」・予定の窓の先頭に出る）
      const y = b.asset({ categoryId: 'cat-caliper', locationId: KK.storage.ID, serial: 'SC15-40122', model: 'SC-150D デジタルノギス', maker: 'サンプル精機', state: 'stored', daysLeft: -8, props: { range: '0-150 mm', display: 'デジタル' }, note: '保管庫の予備。外部校正から戻ったが、結果の記録がまだ' });
      const backDate = new Date(Date.parse(b.today) - 2 * 86400000).toISOString().slice(0, 10);
      y.lastOut = { date: new Date(Date.parse(b.today) - 16 * 86400000).toISOString().slice(0, 10), dest: 'サンプル校正サービス', destId: null, returnDue: backDate, purpose: 'calibration', note: '', prevState: 'stored', backDate };
      return b.out;
    },

    /** 読み込んだあと：型式に校正内容を入れ、2 本のラインの回を作る（日付は今日を基準にずらす） */
    async after(data) {
      const repo = KK.repo; const rnd = U.seeded(5050);
      // 型式の校正内容（サンプルの型式で、まだ決めていないものだけ）
      const ops = [];
      repo.models.list().filter((m) => m.sample && SPECS[m.modelNo] && !m.calSpec?.items?.length).forEach((m) => {
        ops.push(repo.put('models', { ...m, calSpec: { items: SPECS[m.modelNo].map((it) => ({ ...KK.calSpec.newItem(it.kind), ...JSON.parse(JSON.stringify(it)) })) } }));
      });
      if (ops.length) await repo.commit(ops, 'sample');
      const ids = new Set(data.assets.map((a) => a.id));
      const lineOf = (name) => repo.locations.list().find((l) => l.name === name && l.sample);
      const fill = (r, a, entryDate) => {
        const e = KK.calRun.entryOf(r, a);
        KK.calSpec.of(a).items.forEach((it) => {
          const v = e.values[it.id];
          if (it.kind === 'judge') { v.mark = it.marks.includes('na') && /内側/.test(it.name) ? 'na' : 'ok'; return; }
          const d = KK.calSpec.digitsFor(it, a) ?? 3; const step = 10 ** -d;
          const range = KK.calSpec.parse(it.spec, it.nominal, it.target);
          const width = Number(range.max) - Number(range.min);
          v.values = v.values.map(() => {
            const off = Math.round(((rnd() - 0.5) * width * 0.6) / step) * step;
            return (Number(it.nominal) + off).toFixed(d);
          });
          const cand = KK.calRun.stdCandidates(it, KK.calRun.dateOf(r, e), a.id).filter((c) => !c.reason && (c.hit || !it.std?.categoryId) && ids.has(c.asset.id));
          v.stds = it.std?.source ? cand.slice(0, 1).map((c) => c.asset.id) : [];
        });
        if (entryDate) e.date = entryDate;
        return e;
      };
      const runFor = async (line, date, doneCount, prevDate) => {
        if (!line) return;
        let r = await KK.calRun.start(line.id);
        r = { ...r, date, sample: true, header: { by: '田中', approver: '佐藤', temp: '20.5' } };
        await KK.calRun.save(r);
        const list = KK.calRun.targets(line.id).list;
        for (let i = 0; i < Math.min(doneCount, list.length); i++) {
          const cur = repo.calruns.get(r.id);
          const e = fill(cur, list[i], prevDate && i === 1 ? prevDate : '');
          await KK.calRun.complete(r.id, list[i].id, e);
        }
        // 途中の回：次の機器を入力中にしておく
        if (doneCount < list.length) {
          const cur = repo.calruns.get(r.id); const a = list[doneCount]; const e = fill(cur, a);
          const first = KK.calSpec.of(a).items.find((it) => it.kind === 'measure');
          KK.calSpec.of(a).items.forEach((it) => { if (it !== first) { const v = e.values[it.id]; v.mark = ''; v.values = v.values.map(() => ''); } });
          await KK.calRun.save({ ...cur, entries: { ...cur.entries, [a.id]: { ...e, status: 'draft' } } });
        }
      };
      // 前の 2 回（約 1 年前・2 年前）。前回との比較と推移の例。標準器の記録を始める前の回とし、標準器は付けない
      const past = async (line, back, bias) => {
        const list = KK.calRun.targets(line.id).list;
        const dates = new Map(list.map((a) => [a.id, U.addMonths(a.lastCalDate, -back)]));
        // 測定値のない同じ頃の記録（台帳のサンプルが作ったもの）と重ねない
        const dup = list.flatMap((a) => KK.trace.calibrations(a).filter((e) => e.sample && !e.source && e.date >= dates.get(a.id)).map((e) => repo.del('events', e.id)));
        if (dup.length) await repo.commit(dup, 'sample');
        let r = await KK.calRun.start(line.id);
        r = { ...r, date: [...dates.values()].sort().pop(), sample: true, header: { by: '田中', approver: '佐藤', temp: '20.1' } };
        await KK.calRun.save(r);
        for (const a of list) {
          const cur = repo.calruns.get(r.id); const e = KK.calRun.entryOf(cur, a); e.date = dates.get(a.id);
          KK.calSpec.of(a).items.forEach((it) => {
            const v = e.values[it.id]; v.stds = [];
            if (it.kind === 'judge') { v.mark = 'ok'; return; }
            const d = KK.calSpec.digitsFor(it, a) ?? 3; const range = KK.calSpec.parse(it.spec, it.nominal, it.target);
            v.values = v.values.map(() => (Number(it.nominal) + ((Number(range.max) - Number(range.min)) / 2) * bias).toFixed(d));
          });
          await KK.calRun.complete(r.id, a.id, e);
        }
      };
      const line2 = lineOf('検査第2ライン');
      if (line2 && !repo.calruns.forLocation(line2.id).length) { await past(line2, 12, 0); await past(line2, 0, 0.5); }
      const d1 = new Date(Date.parse(U.today()) - 20 * 86400000).toISOString().slice(0, 10);
      const d0 = new Date(Date.parse(d1) - 86400000).toISOString().slice(0, 10);
      await runFor(lineOf('検査第1ライン'), d1, 99, d0);
      await runFor(lineOf('検査第2ライン'), U.today(), 2, '');
    }
  });
})();
