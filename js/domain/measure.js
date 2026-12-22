/* ── 校正の測定項目と合否判定 ──
   項目の置き場所は 3 段：型式（models.calItems）→ 無ければ分類（categories.calItems）→ 機器の例外（assets.calOverrides）。
   項目 { id, type: 'value'|'check', label, nominal 基準値, unit, lower, upper, tolUnit 許容の単位, times 測る回数, criterion 判定のしかた }
     value：読み − 基準値（基準値が空なら読みそのもの）が lower〜upper に入れば〇。片側だけでもよい。
            tolUnit は読みと違う単位でもよい（mm で読み µm で許容）。'%' は基準値に対する割合
     times が 2 以上なら読みは [値, 値…]。平均やばらつきは見ず、全部の読みが範囲に入れば〇（1 つでも外れたら×）
     check：作業者が〇×で決める（外観・摺動など）
   例外 { [項目id]: { off: true } | { lower, upper } }　書いていない項目は型式のまま
   記録には、その時点の項目の写しと値・判定を残す（events.measures）。あとで基準を変えても過去の合否は変わらない。
   計算は 10 進のまま行う（0.1 + 0.2 のような 2 進の誤差で合否が変わらないように）。読みは丸めない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const repo = () => KK.repo;

  // ── 10 進の数 { n: BigInt, s: 小数の桁 } ──
  const dec = {
    of(text) {
      const c = KK.num.clean(text); if (!c) return null;
      const [i, f = ''] = c.split('.');
      return { n: BigInt(i.replace('-', '') + f) * (c.startsWith('-') ? -1n : 1n), s: f.length };
    },
    align(a, b) { const s = Math.max(a.s, b.s); return [a.n * 10n ** BigInt(s - a.s), b.n * 10n ** BigInt(s - b.s), s]; },
    sub(a, b) { const [x, y, s] = dec.align(a, b); return { n: x - y, s }; },
    mul: (a, b) => ({ n: a.n * b.n, s: a.s + b.s }),
    cmp(a, b) { const [x, y] = dec.align(a, b); return x < y ? -1 : x > y ? 1 : 0; },
    abs: (a) => ({ n: a.n < 0n ? -a.n : a.n, s: a.s }),
    /** 10 の p 乗をかける */
    shift: (a, p) => (p >= 0 ? { n: a.n * 10n ** BigInt(p), s: a.s } : { n: a.n, s: a.s - p }),
    text(a) {
      const t = String(a.n < 0n ? -a.n : a.n).padStart(a.s + 1, '0');
      const out = a.s ? `${t.slice(0, -a.s)}.${t.slice(-a.s)}`.replace(/\.?0+$/, '') : t;
      return (a.n < 0n ? '-' : '') + out;
    }
  };

  /** 単位どうしの変換（10 の何乗か）。仲間でなければ null */
  const UNITS = { m: ['長さ', 0], cm: ['長さ', -2], mm: ['長さ', -3], μm: ['長さ', -6], nm: ['長さ', -9], N: ['力', 0], mN: ['力', -3], kN: ['力', 3], MN: ['力', 6] };
  const unitKey = (u) => String(u || '').normalize('NFKC');
  function power(from, to) {
    const a = unitKey(from); const b = unitKey(to);
    if (a === b) return 0;
    return UNITS[a] && UNITS[b] && UNITS[a][0] === UNITS[b][0] ? UNITS[a][1] - UNITS[b][1] : null;
  }

  const PCT = '%';
  const isPct = (it) => it.tolUnit === PCT && unitKey(it.unit) !== PCT;
  const tolUnitOf = (it) => it.tolUnit ?? it.unit ?? '';
  const filled = (v) => String(v ?? '').trim() !== '';
  const signed = (t) => (/^[-0]/.test(t) && !/^0\.\d*[1-9]/.test(t) ? t : `+${t}`);

  const MAX_TIMES = 10;
  const timesOf = (it) => (it.type === 'check' ? 1 : Math.min(MAX_TIMES, Math.max(1, Number(it.times) || 1)));
  /** 読みの一覧。足りない分は空（value は文字、または回数分の配列） */
  const readsOf = (it, value) => { const v = Array.isArray(value) ? value : [value]; return Array.from({ length: Math.max(timesOf(it), Array.isArray(value) ? value.length : 1) }, (_, i) => v[i] ?? ''); };

  const measure = {
    PCT, MAX_TIMES, timesOf, readsOf,
    nameOf: (it) => it.label || (filled(it.nominal) ? `${it.nominal}${it.unit ? ` ${it.unit}` : ''}` : '（名前なし）'),

    /** 「±2 µm」「-1〜+2 µm」「24.9〜25.1 mm」のような合格範囲。〇×の項目は判定のしかた */
    rangeText(it) {
      if (it.type === 'check') return it.criterion || '';
      const u = tolUnitOf(it) ? ` ${tolUnitOf(it)}` : '';
      const lo = dec.of(it.lower); const hi = dec.of(it.upper);
      const show = (d) => (filled(it.nominal) ? signed(dec.text(d)) : dec.text(d));
      if (lo && hi) return filled(it.nominal) && lo.n < 0n && dec.cmp(dec.abs(lo), hi) === 0 ? `±${dec.text(hi)}${u}` : `${show(lo)}〜${show(hi)}${u}`;
      return hi ? `${show(hi)}${u} 以下` : lo ? `${show(lo)}${u} 以上` : '';
    },

    /** 項目の判定（全部の読みを合わせたもの）。error は許容からいちばん外れた読みの誤差。reads は読みごとの判定 */
    judge(it, value) {
      const reads = readsOf(it, value).map((v) => measure.judgeOne(it, v));
      const has = (j) => reads.some((r) => r.judge === j);
      const judge = has('bad') ? 'bad' : has('ng') ? 'ng' : has('') ? '' : 'ok';
      const size = (r) => dec.abs(dec.of(r.error.split(' ')[0]));
      const worst = reads.filter((r) => r.error).reduce((a, r) => (!a || (r.judge === 'ng' && a.judge !== 'ng') || (r.judge === a.judge && dec.cmp(size(r), size(a)) > 0) ? r : a), null);
      return { judge, error: worst?.error || '', reads: reads.map((r) => r.judge) };
    },
    /** 読み 1 つの判定。{ judge: 'ok'|'ng'|''（未入力）|'bad'（数値でない）, error: 誤差の文字 } */
    judgeOne(it, value) {
      if (!filled(value)) return { judge: '', error: '' };
      if (it.type === 'check') return { judge: value === 'ok' ? 'ok' : value === 'ng' ? 'ng' : 'bad', error: '' };
      const v = dec.of(value); if (!v) return { judge: 'bad', error: '' };
      const nominal = dec.of(it.nominal);
      let diff = nominal ? dec.sub(v, nominal) : v;
      const lo = dec.of(it.lower); const hi = dec.of(it.upper);
      const inside = (x, k) => (!lo || dec.cmp(x, k(lo)) >= 0) && (!hi || dec.cmp(x, k(hi)) <= 0);
      if (isPct(it)) { // 誤差 × 100 と、許容 × |基準値| を比べる（割り算をしない）
        const base = dec.abs(nominal);
        return { judge: inside(dec.shift(diff, 2), (t) => dec.mul(t, base)) ? 'ok' : 'ng', error: `${signed(dec.text(diff))}${it.unit ? ` ${it.unit}` : ''}` };
      }
      diff = dec.shift(diff, power(it.unit, tolUnitOf(it)) ?? 0);
      return { judge: inside(diff, (t) => t) ? 'ok' : 'ng', error: nominal ? `${signed(dec.text(diff))}${tolUnitOf(it) ? ` ${tolUnitOf(it)}` : ''}` : '' };
    },

    /** 項目 1 つの検査。直すところの文（空なら合格） */
    check(it) {
      if (it.type === 'check') return filled(it.label) ? '' : '項目名を入れてください（例：外観）';
      if (!filled(it.label) && !filled(it.nominal)) return '項目名か基準値を入れてください';
      const bad = [['nominal', '基準値'], ['lower', '下限'], ['upper', '上限']].find(([k]) => filled(it[k]) && !dec.of(it[k]));
      if (bad) return `${bad[1]}は数値で入れてください`;
      if (filled(it.times) && !(/^\d+$/.test(it.times) && Number(it.times) >= 1 && Number(it.times) <= MAX_TIMES)) return `回数は 1〜${MAX_TIMES} で入れてください`;
      const lo = dec.of(it.lower); const hi = dec.of(it.upper);
      if (!lo && !hi) return '下限・上限のどちらかを入れてください';
      if (lo && hi && dec.cmp(lo, hi) > 0) return '下限が上限より大きくなっています';
      if (isPct(it)) return dec.of(it.nominal)?.n ? '' : '許容を % にするには、0 でない基準値が要ります';
      if (power(it.unit, tolUnitOf(it)) === null) return `許容の単位（${tolUnitOf(it) || '単位なし'}）は、${it.unit || '単位なし'} から換算できません`;
      return '';
    },

    /** 型式・分類・機器の項目の決め場所。{ type: 'model'|'category', id, items } */
    ownerOf(a) {
      const m = a.modelId && repo().models.get(a.modelId);
      if (m?.calItems?.length) return { type: 'model', id: m.id, items: m.calItems };
      const c = repo().categories.get(a.categoryId);
      if (c?.calItems?.length) return { type: 'category', id: c.id, items: c.calItems };
      // まだ無いとき：決めるなら型式（型式がなければ分類）
      return { type: m ? 'model' : 'category', id: m ? m.id : a.categoryId, items: [] };
    },
    /** この機器の校正の項目（機器の例外を重ねたもの。使わない項目は除く） */
    itemsFor(a) {
      const ov = a.calOverrides || {};
      return measure.ownerOf(a).items.filter((it) => !ov[it.id]?.off)
        .map((it) => (ov[it.id] ? { ...it, lower: ov[it.id].lower ?? it.lower, upper: ov[it.id].upper ?? it.upper, special: true } : it));
    },
    /** 例外の数（今の項目に効いているもの） */
    overrideCount: (a) => measure.ownerOf(a).items.filter((it) => a.calOverrides?.[it.id]).length,

    /** 読みの表示桁：機器の測定値と同じ単位の項目だけ、機器の桁にそろえる */
    digitsFor: (it, a) => (unitKey(it.unit) === unitKey(KK.rules.resolution(a).unit) ? KK.rules.digits(a) : null),

    /** 入力の集計。values: { [項目id]: 値 } */
    tally(items, values) {
      const js = items.map((it) => measure.judge(it, values[it.id]));
      const n = (k) => js.filter((j) => j.judge === k).length;
      return { total: items.length, ok: n('ok'), ng: n('ng'), missing: js.filter((j) => j.reads.includes('')).length, bad: n('bad') };
    },
    /** 記録に残す写し（入れた項目だけ） */
    snapshot: (items, values) => items.filter((it) => readsOf(it, values[it.id]).some(filled)).map((it) => {
      const reads = readsOf(it, values[it.id]).filter(filled).map((v) => (it.type === 'check' ? v : KK.num.clean(v) ?? v));
      const value = timesOf(it) > 1 ? reads : reads[0];
      const js = reads.map((v) => measure.judgeOne(it, v).judge); // 入れた読みだけで決める（外部校正の写しは途中まででもよい）
      return { ...it, value, judge: js.includes('ng') ? 'ng' : 'ok', error: measure.judge(it, value).error };
    }),
    /** いちばん新しい測定の記録（前回の値として見せる） */
    lastRecord: (a) => KK.trace.calibrations(a).find((e) => e.measures?.length) || null,

    // ── 保存（取り消し用の関数を返す） ──
    async saveItems(type, id, items) {
      const store = type === 'model' ? 'models' : 'categories';
      const cur = repo()[store].get(id); if (!cur) throw new Error('保存先が見つかりません（削除された可能性があります）');
      await repo().commit([repo().put(store, { ...cur, calItems: items })], store);
      return () => repo().commit([repo().put(store, { ...(repo()[store].get(id) || cur), calItems: cur.calItems || [] })], store);
    },
    async saveOverrides(assetId, ov) {
      const cur = repo().assets.get(assetId); if (!cur) throw new Error('機器が見つかりません');
      const put = (x) => repo().commit([repo().put('assets', { ...repo().assets.get(assetId), calOverrides: x, updatedAt: KK.util.nowIso() })], 'assets');
      await put(ov);
      return () => put(cur.calOverrides || {});
    }
  };

  KK.measure = measure;
})();
