/* ── 移し替え（版 11）：校正の測定まわりを 1 つの形にそろえる ──
   並行して作っていた版で入れたデータを、今の形に直す。元の形：
     型式・分類の calItems … { id, type: 'value'|'check', label, nominal, unit, lower, upper, tolUnit, times, criterion }
     機器の calOverrides   … { [項目id]: { off } | { lower, upper } }
     記録の measures       … 項目の写し＋ { value（文字か、回数分の配列）, judge, error }
     不合格の記録の stateFrom / stateTo と、機器の state: 'stopped'
   どちらの版で入れたものにも使えるよう、当てはまるものだけを直す。項目の id は変えない（記録・例外との対応を保つ）。 */
(function () {
  'use strict';
  const KK = window.KK;

  // 10 の何乗か（読みと違う単位で書いた許容を、読みの単位に直す）
  const POWER = { m: 0, cm: -2, mm: -3, μm: -6, nm: -9, N: 0, mN: -3, kN: 3, MN: 6 };
  const LENGTH = new Set(['m', 'cm', 'mm', 'μm', 'nm']);
  const key = (u) => String(u || '').normalize('NFKC');
  const filled = (v) => String(v ?? '').trim() !== '';
  const trim = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  /** 小数の文字を 10 の p 乗倍する（桁を失わない） */
  const shift = (s, p) => trim((Number(s) * 10 ** p).toFixed(Math.max(0, KK.num.decimals(s) - p)));

  /** 許容の値を、読みと同じ単位の文字にする。直せなければ null */
  function tolerance(it, raw) {
    const v = KK.num.clean(raw); if (!v) return v === '' ? '' : null;
    const from = key(it.tolUnit ?? it.unit); const to = key(it.unit);
    if (from === to) return trim(v);
    if (from === '%') {
      const n = KK.num.clean(it.nominal); if (!n) return null;
      return trim(((Math.abs(Number(n)) * Number(v)) / 100).toFixed(KK.num.decimals(n) + KK.num.decimals(v) + 2));
    }
    return POWER[from] !== undefined && POWER[to] !== undefined && LENGTH.has(from) === LENGTH.has(to) ? shift(v, POWER[from] - POWER[to]) : null;
  }
  /** 下限・上限 → 合格基準の書き方（±0.002／-0.001～0.002／<=0.003） */
  function specOf(it, lower, upper) {
    const lo = tolerance(it, lower); const hi = tolerance(it, upper);
    if (lo === null || hi === null) return '';
    if (lo && hi) return filled(it.nominal) && Number(lo) < 0 && Number(lo) === -Number(hi) ? `±${hi}` : `${lo}～${hi}`;
    return hi ? `<=${hi}` : lo ? `>=${lo}` : '';
  }
  const nameOf = (it) => it.label || (filled(it.nominal) ? `${it.nominal}${it.unit ? ` ${it.unit}` : ''}` : '（名前なし）');

  function itemOf(it) {
    const base = { id: it.id, name: nameOf(it), std: { source: '', categoryId: '' } };
    if (it.type === 'check') return KK.calSpec.newItem('judge', { ...base, criteria: it.criterion || '' });
    return KK.calSpec.newItem('measure', { ...base, nominal: KK.num.clean(it.nominal) || '', spec: specOf(it, it.lower, it.upper), target: filled(it.nominal) ? 'error' : 'value',
      reps: Math.min(KK.calSpec.MAX_REPS, Math.max(1, Number(it.times) || 1)), by: 'each', unit: it.unit || '' });
  }
  /** 記録の測定値。合否は記録したときの判定のまま（計算し直さない） */
  function measurementOf(m, e) {
    const it = itemOf(m); const values = [].concat(m.value ?? []).map(String); const stds = e.standards || [];
    const judge = it.kind === 'judge'; const j = judge ? {} : KK.calSpec.judgeItem(it, { values });
    return { itemId: it.id, name: it.name, kind: it.kind, nominal: it.nominal || '', spec: it.spec || '', criteria: it.criteria || '', target: it.target || '', by: it.by || '',
      digits: null, unit: it.unit || '', marks: it.marks || [], values: judge ? [] : values, mark: judge ? (values[0] === 'ng' ? 'ng' : 'ok') : '',
      result: m.judge === 'ng' ? 'ng' : 'ok', stats: j.stats || null, errors: j.errors || [], stds, stdLabels: e.standardLabels || [] };
  }

  const TEMPLATES_NOTE = '前の版の「帳票」で作った様式は、形が違うため移せません。帳票の窓の「様式を直す」で作り直してください';

  async function run() {
    const repo = KK.repo; const ops = []; const notes = KK.migrate.notes;
    const old = new Map(); // 項目 id → 元の項目（機器の例外を直すため）
    const events = repo.assets.list().flatMap((a) => KK.trace.calibrations(a));

    ['models', 'categories'].forEach((store) => repo[store].list().forEach((o) => {
      if (!o.calItems) return;
      o.calItems.forEach((it) => old.set(it.id, it));
      const { calItems, ...rest } = o;
      ops.push(repo.put(store, { ...rest, ...(!o.calSpec?.items?.length && calItems.length ? { calSpec: { items: calItems.map(itemOf) } } : {}) }));
    }));
    const lost = [...old.values()].filter((it) => it.type !== 'check' && !itemOf(it).spec);
    if (lost.length) notes.push(`合格基準を移せなかった測定の項目が ${lost.length} 件あります（${lost.slice(0, 5).map(nameOf).join('・')}）。「分類と型式」の「校正内容」で入れてください`);

    // 標準器として使ったことのある測定機器には、印を付ける（今までどおり選べるように）
    const used = new Set(events.flatMap((e) => [...(e.standards || []), ...(e.measurements || []).flatMap((m) => m.stds || [])]));
    repo.calruns.list().forEach((r) => Object.values(r.entries || {}).forEach((x) => Object.values(x.values || {}).forEach((v) => (v.stds || []).forEach((id) => used.add(id)))));

    const next = new Map(); // 機器 id → 直したあと
    const patch = (a, p) => next.set(a.id, { ...(next.get(a.id) || a), ...p });
    let marked = 0;
    repo.assets.list().forEach((a) => {
      if (used.has(a.id) && a.asStandard === undefined && KK.rules.category(a).kind === 'measure') { patch(a, { asStandard: true }); marked++; }
      if (a.calOverrides) {
        const ov = Object.fromEntries(Object.entries(a.calOverrides).map(([id, o]) => {
          const it = old.get(id);
          if (o.off || o.spec || !it) return [id, o];
          return [id, { spec: specOf(it, o.lower ?? it.lower, o.upper ?? it.upper) }];
        }).filter(([, o]) => o.off || o.spec));
        patch(a, { calOverrides: ov });
      }
      // 使用停止は記録から決めるので、不合格で書き換えていた状態は元に戻す（手で止めた機器はそのまま）
      const stop = KK.trace.calibrations(a).find((e) => e.stateTo === 'stopped');
      if (a.state === 'stopped' && stop) patch(a, { state: stop.stateFrom || (KK.storage.isIn(a) ? 'stored' : 'active') });
    });
    if (marked) notes.push(`測定機器を標準器として選べるのは、「標準器として使う」の印を付けたものだけにしました。使ったことのある ${marked} 台には印を付けてあります（詳細の ⋮ で変えられます）`);
    next.forEach((a) => ops.push(repo.put('assets', a)));

    events.forEach((e) => {
      if (!e.measures && !e.stateTo) return;
      const { measures, stateFrom, stateTo, ...rest } = e;
      ops.push(repo.put('events', { ...rest, ...(measures?.length ? { measurements: measures.map((m) => measurementOf(m, e)) } : {}) }));
    });
    if (ops.length) await repo.commit(ops, 'migrate');

    // 湿度は見出しから外した。使っていた台帳では残す
    const humid = repo.calruns.list().some((r) => !r.sample && filled(r.header?.humid)) || /\{湿度\}/.test(JSON.stringify(repo.reports.list()));
    if (humid && !repo.settings.get('calHeaderFields', null)) await repo.settings.set('calHeaderFields', [...KK.calRun.DEFAULT_HEADER, { id: 'humid', label: '湿度', unit: '%' }]);
    if (repo.settings.get('reportTemplates', null)?.length) notes.push(TEMPLATES_NOTE);
    return ops.length;
  }

  KK.migrateMeasure = { run, TEMPLATES_NOTE };
})();
