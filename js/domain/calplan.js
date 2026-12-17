/* ── 校正の予定（月ごと） ──
   次回期限は月末にそろうので、予定は「月」で区切る。
   社内校正はラインごと（ラインの期限＝対象機器で最も早い期限の月に置く）。
   外部校正は機器ごと（外部校正の機器・保管中の機器・外部に出している機器）。保管庫の機器は社内校正の対象外なので外部に入る。
   区切り：期限切れ／今月から n か月／それより先は数だけ／校正日なし。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const R = () => KK.rules;
  const CR = () => KK.calRun;

  /** 外部校正の予定に入れる機器か（構成の子は親と一緒なので入れない） */
  function isExternal(a) {
    if (a.parentId || a.state === 'retired') return false;
    if (a.state === 'stored' || a.state === 'out' || KK.storage.isIn(a)) return true;
    return KK.inherit.calType(a).value === 'external';
  }

  const plan = {
    isExternal,
    /** 外部校正から戻ったのに結果が未記録の機器（戻った日の古い順） */
    pendingResults() {
      return KK.repo.assets.list().map((a) => ({ asset: a, out: KK.outside.resultPending(a) })).filter((x) => x.out)
        .sort((x, y) => (x.out.backDate || '').localeCompare(y.out.backDate || ''));
    },
    /** 月の見出し（2026-12 → 2026年12月（今月）） */
    monthLabel(key, today = U.today()) {
      if (key === 'overdue') return '期限切れ';
      if (key === 'nocal') return '校正日なし';
      if (key === 'later') return 'それより先';
      const [y, m] = key.split('-').map(Number);
      const diff = (y - Number(today.slice(0, 4))) * 12 + (m - Number(today.slice(5, 7)));
      return `${y}年${m}月${diff === 0 ? '（今月）' : diff === 1 ? '（来月）' : ''}`;
    },
    /**
     * 予定を作る。[{ key, label, internal:[{ loc, due, total, inMonth, nocal, run }], external:[{ asset, due }] }]
     * months：今月から何か月分を月ごとに出すか
     */
    build({ months = 6, today = U.today() } = {}) {
      const first = `${today.slice(0, 7)}-01`;
      const monthKeys = Array.from({ length: months }, (_, i) => U.addMonths(first, i).slice(0, 7));
      const keys = ['overdue', ...monthKeys, 'later', 'nocal'];
      const buckets = new Map(keys.map((k) => [k, { key: k, label: plan.monthLabel(k, today), internal: [], external: [] }]));
      const last = monthKeys[monthKeys.length - 1];
      const keyOf = (due) => (!due ? 'nocal' : due < today ? 'overdue' : due.slice(0, 7) > last ? 'later' : due.slice(0, 7));

      CR().lines().forEach((l) => {
        const list = CR().targets(l.id).list;
        const ld = CR().lineDue(l.id, today);
        const key = keyOf(ld?.due);
        const inKey = (a) => keyOf(R().dueDate(a)) === key;
        buckets.get(key).internal.push({ key, loc: l, due: ld?.due || '', total: list.length, inMonth: key === 'later' ? ld.n : list.filter(inKey).length,
          nocal: list.filter((a) => !R().dueDate(a)).length, run: CR().current(l.id) });
      });
      // 結果の記録待ち（戻ったばかり）は先頭の区切りに出すので、ここには入れない
      KK.repo.assets.list().filter((a) => isExternal(a) && !KK.outside.resultPending(a)).forEach((a) => {
        const due = R().dueDate(a);
        buckets.get(keyOf(due)).external.push({ asset: a, due });
      });
      buckets.forEach((b) => {
        b.internal.sort((x, y) => (x.due || '').localeCompare(y.due || '') || x.loc.name.localeCompare(y.loc.name, 'ja'));
        b.external.sort((x, y) => (x.due || '').localeCompare(y.due || '') || R().compareIdentity(x.asset, y.asset));
      });
      return keys.map((k) => buckets.get(k));
    }
  };

  KK.calPlan = plan;
})();
