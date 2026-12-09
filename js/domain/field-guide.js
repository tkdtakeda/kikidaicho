/* ── 項目の案内：何とつながっているか・値はどこから来るか・すでにある項目はどれか ──
   「分類と型式」の画面で、項目ごとに次の 2 つを言葉で出すための元になる。
   ・つながり（link）：チップ・列見出しの横に出す短い言葉と、押したときの行き先
     行き先：identity（大分類の見分け方）／kind（大分類の画面）／models（② 型式の表）／companies（会社の台帳）／
            units（単位の選択肢）／basic:<欄>（分類の基本の欄）
   ・値の出どころ（flow）：項目の小窓に出す説明
   項目を足すときは、まず find で「すでにある項目」を探して見せる（なければ新しく作る）。
   組み込み項目の案内は BUILTIN に足せば、画面の変更なしで増やせる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const KF = () => KK.kindFields;
  const nrm = (s) => KK.util.norm(String(s || '').trim());

  const BASIC = '既定は分類の基本';
  /** 組み込み項目の案内（分類の画面でのつながりと、値の出どころ） */
  const BUILTIN = {
    model: { text: '② 型式の表から選ぶ', target: 'models', icon: 'fa-table',
      flow: '機器の登録で、② 型式の表に登録した型式から選びます。選ぶと、メーカー・測定範囲などを型式から引き継ぎます。登録の窓では選ぶだけです（表にない型番は、窓の案内から ② に足します）' },
    maker: { text: '会社の台帳から選ぶ', target: 'companies', icon: 'fa-building',
      flow: '型式を使う分類は ② 型式の表で、型式ごとに会社の台帳から選びます（機器では変えません）。型式を使わない分類は機器ごとに選びます。台帳にない会社は会社の台帳で足します' },
    calibrator: { text: '会社の台帳から選ぶ', target: 'companies', icon: 'fa-building',
      flow: '外部校正の機器だけ、機器ごとに会社の台帳から選びます。台帳にない会社は会社の台帳で足します' },
    range: { text: '', target: null, icon: '',
      flow: '型式を使う分類は ② 型式の表で、型式ごとに入れます（機器では変えません）。型式を使わない分類は機器ごとに入れます' },
    unit: { text: BASIC, target: 'basic:unit', icon: 'fa-sliders',
      flow: '既定は分類の基本で決め、② 型式で変えられます（型式を使わない分類は機器ごと）。単位は、単位を選ぶ欄の「＋ 単位を追加…」で足せます' },
    resolution: { text: BASIC, target: 'basic:resolution', icon: 'fa-sliders',
      flow: '分類の基本で決め、② 型式で変えられます（機器では変えません）。「入力値のまま」も選べます' },
    calType: { text: BASIC, target: 'basic:calType', icon: 'fa-sliders',
      flow: '既定は分類の基本で決め、機器ごとに変えられます。期限の計算と校正の記録に使います' },
    mgmtNo: { flow: '機器ごとに入れます' },
    serial: { flow: '機器ごとに入れます' }
  };

  /** 見分け方に使っていれば、その役目（どの項目にも付く） */
  function role(kind, cat, key) {
    const idn = KF().identity(kind);
    if (idn.id === key) return { text: '見分ける（大分類で決める）', target: 'identity', icon: 'fa-fingerprint', why: '表の「番号・名称」に出し、登録で必須にし、重複を調べます。どの項目で見分けるかは大分類の「見分け方」で決めます' };
    if (cat && idn.scope === 'location' && KK.storageKeyOf(cat) === key) return { text: '保管庫で見分ける（大分類で決める）', target: 'identity', icon: 'fa-fingerprint', why: 'ラインに割り当てる前（保管庫）では、この項目で見分けます。大分類の「見分け方」で分類ごとに決めます' };
    return null;
  }

  const guide = {
    /**
     * チップ・列見出しの横に出すつながり { text, target, icon } または null。
     * catId が null（大分類の画面）なら、同じ画面にあるものや分類ごとの行き先は target を外す
     */
    link(kind, catId, key) {
      const cat = catId ? KK.repo.categories.get(catId) : null;
      const r = role(kind, cat, key);
      if (r) return catId ? r : { ...r, text: r.text.replace('大分類で決める', '上の 1 で決める'), target: null };
      const kf = KF().get(kind, key);
      if (kf?.builtin) {
        const b = BUILTIN[key];
        if (!b || !b.text) return null;
        if (!catId) return b.target === 'companies' ? b : { ...b, text: b.text.replace('分類の基本', '各分類の基本').replace('② ', '各分類の'), target: null };
        return b;
      }
      if (kf && catId) return { text: `${KK.kinds.get(kind).label}すべてに共通`, target: 'kind', icon: 'fa-layer-group' };
      return null;
    },
    /** 小窓に出す「値の出どころ」の説明 */
    flow(kind, catId, key) {
      const cat = catId ? KK.repo.categories.get(catId) : null;
      const kf = KF().get(kind, key);
      const parts = [];
      const r = role(kind, cat, key);
      if (kf?.builtin && BUILTIN[key]) parts.push(BUILTIN[key].flow);
      else {
        const place = kf ? kf.place : (cat?.fields || []).find((f) => f.key === key)?.place;
        parts.push(place === 'model' ? '② 型式の表で型式ごとに入れ、型式を選んだ機器に引き継ぎます（機器では変えません。型式を使わない分類では機器ごとに入れます）' : '機器の登録・編集で 1 台ずつ入れます');
        if (kf) parts.push(`${KK.kinds.get(kind).label}のすべての分類に出る項目です（大分類の画面でまとめて見られます）`);
      }
      if (r) parts.push(r.why);
      return parts.join('。');
    },

    /**
     * 足したい名前で、すでにある項目を探す。返すのは候補の配列：
     * { act: 'open'|'use'|'restore'|'widen', key, label, where, catId? }
     *  open：この分類（大分類の画面では大分類）にある／use：この分類で使っていない／restore：大分類から外した組み込み項目／
     *  widen：ほかの分類だけにある（大分類すべての項目にして使う）
     * 名前が空なら「まだ使っていない項目」（use・restore・widen）だけを返す
     */
    find(kind, catId, q) {
      const n = nrm(q);
      const hit = (label) => !n || nrm(label).includes(n) || (n.length >= 2 && n.includes(nrm(label)));
      const cat = catId ? KK.repo.categories.get(catId) : null;
      const out = [];
      KF().list(kind).forEach((f) => {
        if (!hit(f.label)) return;
        const use = cat ? KK.builtin(cat, f.id).use : true;
        if (use && n) out.push({ act: 'open', key: f.id, label: f.label, place: f.place, where: cat ? 'この分類にあります' : 'この大分類にあります' });
        else if (!use) out.push({ act: 'use', key: f.id, label: f.label, place: f.place, where: 'この分類で使っていない項目です' });
      });
      (cat?.fields || []).forEach((f) => { if (n && hit(f.label)) out.push({ act: 'open', key: f.key, label: f.label, place: f.place || 'asset', where: 'この分類にあります' }); });
      KK.setup.removedBuiltins(kind).forEach((id) => {
        const label = KK.builtinFields.get(id).label;
        if (hit(label)) out.push({ act: 'restore', key: id, label, place: KK.builtinFields.get(id).place, where: `${KK.kinds.get(kind).label}から外した項目です` });
      });
      const seen = new Set(out.map((c) => nrm(c.label)));
      KK.repo.categories.list().filter((c) => c.kind === kind && c.id !== catId).forEach((c) => (c.fields || []).forEach((f) => {
        if (!hit(f.label) || seen.has(nrm(f.label))) return;
        seen.add(nrm(f.label));
        out.push({ act: 'widen', key: f.key, catId: c.id, label: f.label, place: f.place || 'asset', where: `${c.name}だけの項目です` });
      }));
      return out.slice(0, 10);
    },
    /** 名前がすでにある項目とまったく同じか */
    exact: (list, q) => list.find((c) => nrm(c.label) === nrm(q)) || null
  };

  KK.fieldGuide = guide;
})();
