/* ── 写真・書類（添付）の決まり ──
   機器ごとに、外観写真・校正証明書・取扱説明書などを付ける。本体（blob）は IndexedDB の attachments に置く。
   記録：{ id, assetId, eventId?, name, type, size, blob, createdAt, kind, date?, main? }
   ・kind：種類（設定 attachKinds の文字。既定は 外観写真・校正証明書・取扱説明書・その他。利用者が足せる）
   ・date：校正証明書の校正日（校正の記録から付けたものは、その記録の日）
   ・main：代表の外観写真（詳細の上に大きく出す）。無ければ最初の外観写真
   古い記録（kind が無い）は、校正の記録に付けたもの → 校正証明書、画像 → 外観写真、PDF → 校正証明書 と読む。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;

  const PHOTO = '外観写真';
  const CERT = '校正証明書';
  const OTHER = 'その他';
  const DEFAULT_KINDS = [PHOTO, CERT, '取扱説明書', OTHER];
  /** 仕組みが名前で見分けている種類（名前を変える・消すことはできない） */
  const FIXED = [PHOTO, CERT, OTHER];
  const MAX = 10 * 1024 * 1024;

  const isImage = (x) => String(x?.type || '').startsWith('image/');
  const isPdf = (x) => x?.type === 'application/pdf';

  const attach = {
    PHOTO, CERT, MAX,
    isImage, isPdf,
    kinds: () => KK.repo.settings.get('attachKinds', DEFAULT_KINDS.slice()),
    /** 種類を足す（同じ名前は足さない）。足した名前を返す */
    async addKind(text) {
      const v = String(text || '').trim();
      if (!v) throw new Error('種類の名前を入れてください');
      const list = attach.kinds();
      if (list.some((k) => U.norm(k) === U.norm(v))) throw new Error(`「${v}」は既にあります`);
      await KK.repo.settings.set('attachKinds', [...list, v]);
      return v;
    },
    /** 名前を変えられない・消せない理由（無ければ空） */
    fixedReason: (k) => (FIXED.includes(k) ? `「${k}」は仕組みで使う種類のため、名前を変えたり消したりできません` : ''),
    /** その種類を使っている写真・書類の数 */
    kindUsage: (k) => KK.repo.attachments.kindCounts().get(k) || 0,
    removeBlock(k) { const f = attach.fixedReason(k); if (f) return f; const n = attach.kindUsage(k); return n ? `${n} 件の写真・書類が使っているため消せません（先に種類を変えてください）` : ''; },
    /** 種類の名前を変える（使っている写真・書類の種類も一緒に変える）。取り消し用の関数を返す */
    async renameKind(from, to) {
      const v = String(to || '').trim();
      const why = attach.fixedReason(from); if (why) throw new Error(why);
      if (!v) throw new Error('種類の名前を入れてください');
      const list = attach.kinds();
      if (list.some((k) => k !== from && U.norm(k) === U.norm(v))) throw new Error(`「${v}」は既にあります`);
      const touched = (await KK.repo.attachments.all()).filter((x) => x.kind === from);
      if (touched.length) await KK.repo.commit(touched.map((x) => KK.repo.put('attachments', { ...x, kind: v })), 'attachments');
      await KK.repo.settings.set('attachKinds', list.map((k) => (k === from ? v : k)));
      return async () => {
        if (touched.length) await KK.repo.commit(touched.map((x) => KK.repo.put('attachments', x)), 'attachments');
        await KK.repo.settings.set('attachKinds', list);
      };
    },
    /** 並べ替える */
    async moveKind(k, to) {
      const list = attach.kinds().filter((x) => x !== k); list.splice(Math.max(0, Math.min(to, list.length)), 0, k);
      await KK.repo.settings.set('attachKinds', list);
    },
    /** 種類を消す（使っていないものだけ）。取り消し用の関数を返す */
    async removeKind(k) {
      const why = attach.removeBlock(k); if (why) throw new Error(why);
      const list = attach.kinds();
      await KK.repo.settings.set('attachKinds', list.filter((x) => x !== k));
      return () => KK.repo.settings.set('attachKinds', list);
    },
    /** ファイルから種類を見当づける（画像 → 外観写真、PDF → 校正証明書） */
    guess: (f) => (isImage(f) ? PHOTO : isPdf(f) ? CERT : OTHER),
    kindOf: (x) => x.kind || (x.eventId ? CERT : attach.guess(x)),
    dateOf: (x) => x.date || (x.eventId ? KK.repo.events.get(x.eventId)?.date || '' : ''),
    /** 付けられるファイルだけを選ぶ。{ ok: [File], msg: 付けられなかった理由 } */
    pick(files) {
      const all = [...(files || [])];
      const typed = all.filter((f) => isImage(f) || isPdf(f));
      const ok = typed.filter((f) => f.size <= MAX);
      const msg = !all.length ? '' : !typed.length ? '画像または PDF を選んでください'
        : ok.length < typed.length ? `10 MB を超えるファイルは付けられません（${typed.filter((f) => f.size > MAX).map((f) => f.name).join('、')}）`
          : ok.length < all.length ? '画像・PDF 以外のファイルは付けませんでした' : '';
      return { ok, msg };
    },
    /**
     * 添付の記録を作る。種類は見当で決め、校正証明書には前回校正日を入れておく（あとで直せる）
     */
    make(asset, file, extra = {}) {
      const kind = extra.kind || attach.guess(file);
      return {
        id: U.uid('f'), assetId: asset?.id || null, name: file.name || `${kind}_${U.today()}.${isPdf(file) ? 'pdf' : 'png'}`,
        type: file.type, size: file.size, blob: file, createdAt: U.nowIso(), kind,
        ...(kind === CERT ? { date: extra.date ?? (asset?.lastCalDate || '') } : {}), ...extra
      };
    },
    /**
     * 並び：種類の順（外観写真が先）→ 付けた順。
     * 校正証明書だけは校正日の新しい順（毎回の校正で増えていくので、いちばん見る最新を先頭にする）
     */
    sort(list) {
      const order = attach.kinds();
      const rank = (x) => { const i = order.indexOf(attach.kindOf(x)); return i < 0 ? order.length : i; };
      const byDate = (a, b) => (attach.dateOf(b) || '').localeCompare(attach.dateOf(a) || '') || String(b.createdAt).localeCompare(String(a.createdAt));
      return list.slice().sort((a, b) => rank(a) - rank(b)
        || (attach.kindOf(a) === CERT && attach.kindOf(b) === CERT ? byDate(a, b) : String(a.createdAt).localeCompare(String(b.createdAt))));
    },
    /** 校正証明書だけを新しい順に */
    certs: (list) => attach.sort(list.filter((x) => attach.kindOf(x) === CERT)),
    /** いちばん新しい校正証明書（無ければ null） */
    latestCert: (list) => attach.certs(list)[0] || null,
    /** その回の校正の証明書：記録から付けたもの、または校正日が同じもの */
    forEvent: (list, e) => attach.certs(list).filter((x) => x.eventId === e.id || (!x.eventId && attach.dateOf(x) === e.date)),
    /** 代表の外観写真 */
    mainPhoto(list) {
      const photos = list.filter((x) => attach.kindOf(x) === PHOTO && isImage(x));
      return photos.find((x) => x.main) || photos[0] || null;
    },
    /** 種類を変えたときに一緒に変える値（校正証明書にしたら校正日を入れる、外観写真でなくなったら代表を外す） */
    kindPatch(x, kind, asset) {
      const p = { kind };
      if (kind === CERT && !attach.dateOf(x)) p.date = asset?.lastCalDate || '';
      if (kind !== PHOTO) p.main = false;
      return p;
    }
  };

  KK.attach = attach;
})();
