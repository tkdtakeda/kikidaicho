/* ── 中身（セットの中の物）の詳細と編集の窓に出すもの ──
   詳細では隠し、編集の窓（中身を 1 個ずつ直す窓）では「セットと同じ項目」に畳む（押せば開いて変えられる）。
   セットの中身は、校正日・校正区分・メーカー・登録の記録などがセット（親）と同じことが多い。
   同じものを 1 個ずつ見せると、中身だけが持つ値（呼び寸法・寸法差など）が埋もれるので、
   中身の分類ごとに「詳細に出すもの」を選べるようにする。
   ・分類の childHide：隠すものの鍵の並び（未設定なら DEFAULT_HIDE）
       区画：due（期限の札）・history（記録）・att（写真・書類）・trace（トレーサビリティ）
       項目：f:<項目の id>（組み込み・追加した項目）・f:p:<分類の項目の key>・f:category・f:state・f:idText・f:note
   ・隠すと決めたものでも、中身が自分の値を持つとき（親と違うとき）は出す
       期限の札：中身だけの前回校正日がある／メーカー・校正区分・校正会社：中身だけの値がある／記録：中身だけの校正の記録がある
   ・中身だけに付けた写真・書類は、隠していても出す（詳細の側で判断する） */
(function () {
  'use strict';
  const KK = window.KK;
  const R = () => KK.rules;

  const DEFAULT_HIDE = ['due', 'history', 'att', 'f:maker', 'f:calType', 'f:calibrator'];
  const SECTIONS = [
    { key: 'due', label: '期限の札', hint: '次回期限・前回校正・校正周期（セットと同じ）' },
    { key: 'history', label: '記録', hint: '登録・変更・校正の履歴' },
    { key: 'att', label: '写真・書類', hint: '代わりにセットの校正証明書を開く入口を出します' },
    { key: 'trace', label: 'トレーサビリティ', hint: '校正に使った標準器・この標準器で校正した機器' }
  ];
  const SPEC = ['model', 'maker', 'range', 'unit', 'resolution', 'calType', 'calibrator'];
  /** 親の値を引き継ぐ項目：中身が自分の値を持つかどうか */
  const OWN = {
    'f:unit': (a) => KK.inherit.unit(a).source === 'asset',
    'f:maker': (a) => KK.inherit.maker(a).source === 'asset',
    'f:calType': (a) => KK.inherit.calType(a).source === 'asset',
    'f:calibrator': (a) => KK.inherit.calibrator(a).source === 'asset',
    due: (a) => !!a.lastCalDate,
    history: (a) => KK.repo.events.forAsset(a.id).some((e) => e.type === 'calibration')
  };

  const cv = {
    DEFAULT_HIDE,
    /** 中身の分類か */
    isContents: (cat) => !!cat?.parentCategoryId,
    /** この機器に「出すもの」の決まりを当てるか（中身の分類で、セットに入っている） */
    applies: (a) => !!a?.parentId && cv.isContents(R().category(a)),
    hidden: (cat) => new Set(Array.isArray(cat?.childHide) ? cat.childHide : DEFAULT_HIDE),
    /** 選べるもの：[{ key, label, hint?, group: 'sec' | 'field' }] */
    items(cat) {
      const use = (id) => KK.useField(cat, id);
      const idn = KK.kindFields.identity(cat.kind).id;
      const common = KK.kindFields.list(cat.kind).filter((f) => (f.textual || !f.builtin) && f.id !== idn && use(f.id));
      return [
        ...SECTIONS.map((s) => ({ ...s, group: 'sec' })),
        { key: 'f:category', label: '分類' },
        ...common.map((f) => ({ key: `f:${f.id}`, label: KK.fieldLabel(cat, f.id) })),
        ...SPEC.filter(use).map((id) => ({ key: `f:${id}`, label: KK.fieldLabel(cat, id), hint: OWN[`f:${id}`] ? 'セットから引き継ぐ値' : '' })),
        ...(cat.fields || []).map((f) => ({ key: `f:p:${f.key}`, label: f.label })),
        { key: 'f:state', label: '状態' }, { key: 'f:idText', label: '見分け方' }, { key: 'f:note', label: '備考' }
      ].map((x) => ({ group: 'field', ...x }));
    },
    /** 隠すと決めたか（機器の値は見ない） */
    isHidden: (a, key) => cv.applies(a) && cv.hidden(R().category(a)).has(key),
    /** 詳細に出すか。隠すと決めても、中身が自分の値を持てば出す */
    shows(a, key) {
      if (!cv.isHidden(a, key)) return true;
      return !!OWN[key]?.(a);
    },
    /** 出す・隠すを切り替える。取り消しの関数を返す */
    async set(catId, key, show) {
      const cat = KK.repo.categories.get(catId);
      const next = cv.hidden(cat);
      if (show) next.delete(key); else next.add(key);
      return KK.setup.updateCategory(catId, { childHide: [...next] });
    }
  };

  KK.childView = cv;
})();
