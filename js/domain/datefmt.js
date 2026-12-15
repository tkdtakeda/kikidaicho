/* ── 日付の表示形式 ──
   「日付」型の項目は、入れた日付を、項目ごとに決めた形式で見せる。保存は入れたとおり（2026-12-10／2026-12／2026）で、
   形式を変えても値は変わらない（見せ方だけが変わる）。
   形式は「パターン」の文字で決める。年・月・日などのしるし（トークン）を値に置き換え、それ以外の文字はそのまま出す。
     YYYY 西暦（2026）　YY 西暦の下 2 桁（26）　M 月（1〜12）　MM 月（01〜12）　D 日　DD 日（2 桁）
     G 元号（令和）　E 和暦の年（8。1 年は「元」）
     FYYYY 年度の西暦（2026）　FYY 年度の下 2 桁（26）　FG 年度の元号　FE 年度の和暦の年
     [ ] で囲んだ文字は、しるしとして読まずそのまま出す（例：[FY]FYYYY → FY2026）
   項目の定義に持つ値（日付の項目だけ）：
     dateFmt  表示のパターン。空なら従来どおり 2026-12-10（YYYY-MM-DD）
     fyStart  年度の始まりの月（1〜12）。空なら 4 月
   入力：年・月・日の 3 つの欄は常に出す。必須なのは、表示形式が必要とするところまで
   （年だけ見せる項目は年だけでよく、月・日を入れてもよい。年月まで見せる項目は日が空欄でもよい）。 */
(function () {
  'use strict';
  const KK = window.KK;

  const LEGACY = 'YYYY-MM-DD';
  const DEFAULT_FY_START = 4;
  const RANK = { year: 1, month: 2, day: 3 };
  const LABEL = { year: '年', month: '年と月', day: '年・月・日' };
  /** 長いものから順に（FYYYY が FYY・YYYY に割れないように）。先頭の [ ] はそのまま出す文字 */
  const SRC = '\\[[^\\]]*\\]|FYYYY|FYY|FG|FE|YYYY|YY|MM|M|DD|D|G|E';
  const tokensOf = (pattern) => (String(pattern || '').match(new RegExp(SRC, 'gi')) || []).filter((t) => t[0] !== '[');
  const ERAS = [['令和', '2019-05-01'], ['平成', '1989-01-08'], ['昭和', '1926-12-25'], ['大正', '1912-07-30'], ['明治', '1868-10-23']];
  const MAX_PATTERN = 40;

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  /** 保存された文字（2026 / 2026-12 / 2026-12-10）を { y, m, d, precision } に。正しくなければ null */
  function parse(v) {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(String(v ?? '').trim());
    if (!m) return null;
    const y = Number(m[1]); const mo = m[2] ? Number(m[2]) : null; const d = m[3] ? Number(m[3]) : null;
    if (y < 1) return null;
    if (mo !== null && (mo < 1 || mo > 12)) return null;
    if (d !== null && !KK.util.isValidDate(`${m[1]}-${m[2]}-${m[3]}`)) return null;
    return { y, m: mo, d, precision: d !== null ? 'day' : mo !== null ? 'month' : 'year' };
  }
  const isValid = (v) => parse(v) !== null;

  /** その日（月・年だけなら、その期間の最後の日）の元号と年。明治より前は null */
  function eraAt(y, m, d) {
    const mm = m || 12;
    const iso = `${pad(y, 4)}-${pad(mm)}-${pad(d || lastDay(y, mm))}`;
    for (const [name, start] of ERAS) if (iso >= start) return { name, n: y - Number(start.slice(0, 4)) + 1 };
    return null;
  }
  const eraYear = (e, y) => (e ? (e.n === 1 ? '元' : String(e.n)) : String(y));

  const startOf = (f) => { const n = Number(f?.fyStart); return Number.isInteger(n) && n >= 1 && n <= 12 ? n : DEFAULT_FY_START; };
  /** 年度（西暦）。始まりが 4 月なら 2027-02 は 2026 年度 */
  const fiscalYear = (y, m, start) => (start === 1 || m >= start ? y : y - 1);
  /**
   * 年度の元号と年。元号は年度の最後の日のもの、年は「年度の西暦 − 元号の始まりの年 + 1」
   * （2019 年度＝令和元年度、2018 年度＝平成 30 年度）。そう数えると 0 以下になる年度（1988 年度）は、始まりの日の元号（昭和 63 年度）
   */
  function fiscalEra(fy, start) {
    const yearIn = (e) => fy - Number(ERAS.find(([name]) => name === e.name)[1].slice(0, 4)) + 1;
    const end = start === 1 ? eraAt(fy, 12, 31) : eraAt(fy + 1, start - 1, lastDay(fy + 1, start - 1));
    if (end && yearIn(end) >= 1) return { name: end.name, n: yearIn(end) };
    const first = eraAt(fy, start, 1);
    return first ? { name: first.name, n: yearIn(first) } : null;
  }

  /** パターンが必要とする入力の細かさ：'' | 'year' | 'month' | 'day' */
  function need(pattern) {
    let r = 0;
    tokensOf(pattern).forEach((t) => {
      const u = t.toUpperCase();
      r = Math.max(r, u === 'D' || u === 'DD' ? 3 : (u === 'M' || u === 'MM' || u[0] === 'F') ? 2 : 1);
    });
    return ['', 'year', 'month', 'day'][r];
  }
  const patternOf = (f) => (f && typeof f.dateFmt === 'string' && f.dateFmt.trim() ? f.dateFmt.trim() : '');
  /** 項目の入力で必須の細かさ：'year' | 'month' | 'day'（形式を決めていなければ従来どおり年月日） */
  const required = (f) => { const p = patternOf(f); return p ? (need(p) || 'year') : 'day'; };

  /** 値を項目の形式で見せる（文字のまま。HTML の無害化は呼ぶ側）。直せない値・足りない値はそのまま返す */
  function format(v, f) {
    if (v === '' || v == null) return '';
    const p = parse(v);
    const pat = patternOf(f) || LEGACY;
    // 入っている値が、表示形式の必要とする細かさに足りないとき（形式を変えた後など）は、入っている分だけを出す
    if (!p || RANK[p.precision] < RANK[need(pat) || 'year']) return String(v);
    const start = startOf(f);
    const fy = p.m ? fiscalYear(p.y, p.m, start) : null;
    return pat.replace(new RegExp(SRC, 'gi'), (t) => {
      if (t[0] === '[') return t.slice(1, -1);
      switch (t.toUpperCase()) {
        case 'YYYY': return pad(p.y, 4);
        case 'YY': return pad(p.y % 100);
        case 'MM': return pad(p.m);
        case 'M': return String(p.m);
        case 'DD': return pad(p.d);
        case 'D': return String(p.d);
        case 'G': return eraAt(p.y, p.m, p.d)?.name || '';
        case 'E': return eraYear(eraAt(p.y, p.m, p.d), p.y);
        case 'FYYYY': return pad(fy, 4);
        case 'FYY': return pad(fy % 100);
        case 'FG': return fiscalEra(fy, start)?.name || '';
        case 'FE': return eraYear(fiscalEra(fy, start), fy);
        default: return t;
      }
    });
  }

  /** 設定の検査。問題があればその文、なければ ''（spec は { dateFmt, fyStart }） */
  function check(spec) {
    const pat = patternOf(spec);
    if (typeof spec?.dateFmt === 'string' && spec.dateFmt.trim()) {
      if (pat.length > MAX_PATTERN) return `表示形式は ${MAX_PATTERN} 文字までです`;
      if (!tokensOf(pat).length) return '表示形式に、年・月・日のどれかを入れてください（例：YYYY年M月）';
    }
    if (spec?.fyStart !== '' && spec?.fyStart != null) {
      const n = Number(spec.fyStart);
      if (!(Number.isInteger(n) && n >= 1 && n <= 12)) return '年度の始まりは 1〜12 月で入れてください';
    }
    return '';
  }
  /** 画面から来た値を保存する形にそろえる。{ dateFmt: 文字, fyStart: 数 または '' } */
  function normalize(spec) {
    const n = Number(spec?.fyStart);
    return { dateFmt: typeof spec?.dateFmt === 'string' ? spec.dateFmt.trim() : '', fyStart: Number.isInteger(n) && n >= 1 && n <= 12 ? n : '' };
  }
  /** 年度のしるしを使っているか（年度の始まりの月を聞くか） */
  const usesFiscal = (pattern) => tokensOf(pattern).some((t) => t[0].toUpperCase() === 'F');

  /** 選べる形式（よく使うもの）。上の書き方のパターン */
  const PRESETS = [
    { pattern: 'YYYY-MM-DD', label: '年-月-日' },
    { pattern: 'YYYY/MM/DD', label: '年/月/日' },
    { pattern: 'YYYY年M月D日', label: '年月日' },
    { pattern: 'GE年M月D日', label: '和暦の年月日' },
    { pattern: 'YYYY/MM', label: '年/月' },
    { pattern: 'YYYY年M月', label: '年月' },
    { pattern: 'YYYY', label: '年' },
    { pattern: 'GE年', label: '和暦の年' },
    { pattern: 'FYYYY年度', label: '年度' },
    { pattern: 'FGFE年度', label: '和暦の年度' }
  ];

  KK.dateFmt = { LEGACY, DEFAULT_FY_START, PRESETS, RANK, LABEL, parse, isValid, format, need, required, patternOf, check, normalize, usesFiscal, startOf };
})();
