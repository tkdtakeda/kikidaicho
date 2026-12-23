/* ── 校正ラベル（機器に貼る小さな札）の中身と決まり ──
   載せるのは「管理番号」「有効期限」の 2 つだけ（それぞれ見出しと値の二段）。小さいので、増やすと読めなくなる。
   使えると誤解される札を作らないため、使用停止・期限切れ・校正日なし・廃棄の機器には出さない。画面に依存しない。 */
(function () {
  'use strict';
  const KK = window.KK;
  const R = KK.rules;
  const KEY = 'calLabelSize';
  const DEFAULT = { w: 25, h: 10 };
  const LIMIT = { w: [15, 80], h: [8, 30] };

  const label = {
    DEFAULT, LIMIT,
    /** 札の大きさ（mm）。w：長さ、h：幅（テープの向き） */
    size: () => ({ ...DEFAULT, ...KK.repo.settings.get(KEY, {}) }),
    checkSize(k, v) { const [lo, hi] = LIMIT[k]; return Number.isFinite(v) && v >= lo && v <= hi ? '' : `${lo}～${hi} mm で入れてください`; },
    setSize: (s) => KK.repo.settings.set(KEY, { w: s.w, h: s.h }),

    /** 番号の見出しと値。見分ける番号が無い機器（保管庫など）は製造番号を使う */
    ident(a) {
      const sp = R.idSpec(a);
      if (!sp.none && !R.missingIdentity(a)) return { name: sp.label, value: R.identity(a) };
      const serial = String(a.serial || '').trim();
      return serial ? { name: '製造番号', value: serial } : null;
    },
    /** 期限の月（期限は月末と決めている） */
    dueText: (due) => `${+due.slice(0, 4)}年${+due.slice(5, 7)}月末`,
    /** 札を出せない理由。出せるなら '' */
    blocked(a) {
      if (a.state === 'retired') return '廃棄済み';
      if (a.state === 'stopped' || KK.nonconform.stopped(a)) return '使用停止';
      if (!R.dueDate(a)) return '校正日が未入力';
      if (R.dueStatus(a).key === 'overdue') return '期限切れ';
      return label.ident(a) ? '' : '番号が未入力';
    },
    /** 札の中身：[{ name 見出し, value 値 }] */
    rows: (a) => [label.ident(a), { name: '有効期限', value: label.dueText(R.dueDate(a)) }],

    /** その回で合格した機器 */
    forRun: (run) => KK.calRun.reportAssets(run).filter((a) => run.entries[a.id]?.result === 'pass'),
    /** 設置先（配下を含む）の機器。構成の子は親と一緒に校正するので除く */
    forPlace(locId) {
      const ids = new Set(); const walk = (id) => { ids.add(id); KK.repo.locations.children(id).forEach((l) => walk(l.id)); };
      if (KK.repo.locations.get(locId)) walk(locId);
      return KK.repo.assets.list().filter((a) => !a.parentId && a.state !== 'retired' && (!ids.size || ids.has(a.locationId))).sort(R.compareIdentity);
    }
  };
  KK.calLabel = label;
})();
