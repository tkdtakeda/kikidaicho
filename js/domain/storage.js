/* ── 保管庫：ラインに割り当てる前・使い終わった測定機器の置き場所 ──
   全社で 1 か所の固定の設置先（id: loc-storage）。削除・付け替え・下への追加はできない。
   設置先ごとに見分ける大分類（測定機器）は、保管庫では分類の「保管庫での見分け方」（製造番号など）で見分け、
   ラインで見分ける項目（管理番号など）は空欄にできる。ラインへの割り当てはまとめて行い、そのときに入れる。
   保管庫での見分け方が「番号なし」の分類（コンベックスルールなど製造番号の無い物）は、保管庫では見分けず台数で数え、
   割り当てるときに管理番号を付ける。保管庫へ戻すと管理番号を外して番号なしに戻す。 */
(function () {
  'use strict';
  const KK = window.KK;
  const U = KK.util;
  const repo = () => KK.repo;
  const R = () => KK.rules;

  const ID = 'loc-storage';
  const ev = (assetId, type, date, text, extra = {}) => ({ id: U.uid('e'), assetId, type, date, text, createdAt: U.nowIso(), ...extra });

  const storage = {
    ID,
    NAME: '保管庫',
    isLoc: (id) => id === ID,
    isIn: (a) => !!a && a.locationId === ID,

    /** 保管庫が無ければ作る（起動時・バックアップの読み込み後） */
    async ensure() {
      const cur = repo().locations.get(ID);
      if (cur && cur.storage && !cur.parentId) return false;
      await repo().commit([repo().put('locations', { ...(cur || { name: storage.NAME }), id: ID, parentId: null, order: -1, storage: true })], 'locations');
      return true;
    },

    /** 割り当て・戻すの対象にできるか（構成の子は親と一緒に動く） */
    movable(a) {
      if (!a) return '見つかりません';
      if (a.state === 'retired') return '廃棄済みです';
      if (a.state === 'out') return '外部に出しています（戻ってきてから）';
      if (a.parentId) return '構成の親と一緒に移動します';
      return '';
    },

    /** ラインで見分ける項目（設置先ごとに重複を調べる大分類なら、割り当てるときに入れる）。不要なら null */
    lineField(a) {
      const cat = R().category(a);
      const idn = KK.kindFields.identity(cat.kind);
      return idn.scope === 'location' ? { id: idn.id, label: KK.fieldLabel(cat, idn.id), format: KK.kindFields.get(cat.kind, idn.id)?.format } : null;
    },
    /** 割り当て後の機器（ラインで見分ける項目に値を入れ、使用中にする） */
    placed(a, locId, value) {
      const lf = storage.lineField(a);
      const base = { ...a, locationId: locId, state: 'active' };
      if (!lf) return base;
      const v = lf.format === 'alnum' ? KK.toAlnum(value) : String(value ?? '').trim();
      return KK.withFieldValue(base, lf.id, v);
    },

    /**
     * 割り当ての検査。items: [{ id, value }]（value はラインで見分ける項目の値）。{ id: メッセージ } を返す（空なら全台合格）。
     * 移す先と番号が重なる機器・この中で番号が重なる機器だけを止める。
     */
    check(items, locId) {
      const err = {};
      if (!locId || storage.isLoc(locId) || !repo().locations.get(locId)) {
        items.forEach((it) => { err[it.id] = '割り当て先を選んでください'; });
        return err;
      }
      const seen = new Map();
      items.forEach((it) => {
        const a = repo().assets.get(it.id);
        const why = storage.movable(a) || (a.state === 'stopped' ? '使用停止中です（停止を解いてから）' : KK.nonconform.stopped(a) ? '校正が不合格のため使用停止です（処置を決めるか、合格を記録してから）' : ''); if (why) { err[it.id] = why; return; }
        const input = storage.placed(a, locId, it.value);
        const e = R().validate(input, a.id);
        const lf = storage.lineField(a);
        const msg = (lf && e[KK.fieldErrKey(lf.id)]) || Object.values(e)[0];
        if (msg) { err[it.id] = msg; return; }
        if (lf) {
          const key = `${R().category(a).kind}|${lf.id}|${KK.util.norm(KK.fieldValue(input, lf.id))}`;
          if (seen.has(key)) { err[it.id] = `${lf.label}「${KK.fieldValue(input, lf.id)}」がこの中で重なっています`; err[seen.get(key)] = err[seen.get(key)] || err[it.id]; }
          else seen.set(key, it.id);
        }
      });
      return err;
    },

    /** まとめてラインに割り当てる。合格した機器だけを移し、{ done, skipped, undo } を返す */
    async assign(items, locId) {
      const err = storage.check(items, locId);
      const today = U.today();
      const path = repo().locations.path(locId);
      const ops = []; const touched = []; const created = [];
      const done = []; const skipped = [];
      items.forEach((it) => {
        if (err[it.id]) { skipped.push({ id: it.id, msg: err[it.id] }); return; }
        const a = repo().assets.get(it.id);
        const next = { ...storage.placed(a, locId, it.value), updatedAt: U.nowIso() };
        const lf = storage.lineField(a);
        const v = lf ? KK.fieldValue(next, lf.id) : '';
        touched.push(a);
        ops.push(repo().put('assets', next));
        const e = ev(a.id, 'move', today, `${repo().locations.path(a.locationId)} → ${path} に割り当て（${v ? `${lf.label} ${v}、` : ''}使用中）`);
        ops.push(repo().put('events', e)); created.push(e.id);
        repo().assets.descendants(a.id).forEach((d) => {
          touched.push(d);
          ops.push(repo().put('assets', { ...d, locationId: locId, state: d.state === 'stored' ? 'active' : d.state, updatedAt: U.nowIso() }));
          const de = ev(d.id, 'move', today, `親と一緒に ${repo().locations.path(d.locationId)} → ${path}`);
          ops.push(repo().put('events', de)); created.push(de.id);
        });
        done.push(a.id);
      });
      if (ops.length) await repo().commit(ops, 'assets');
      return { done, skipped, undo: storage.undoer(touched, created) };
    },

    /**
     * 保管庫へ戻す。保管庫では別の項目（製造番号など）で見分ける分類は、ラインで見分ける項目（管理番号など）の値を外す。
     * { ok, msg, dropped: { label, value }, undo }
     */
    async returnTo(id) {
      const a = repo().assets.get(id);
      const why = storage.movable(a); if (why) return { ok: false, msg: why };
      if (storage.isIn(a)) return { ok: false, msg: '既に保管庫にあります' };
      const cat = R().category(a);
      const lf = storage.lineField(a);
      const sf = KK.storageKeyOf(cat);
      const none = sf === KK.STORE_NONE;
      // 番号なしの分類は必ず外す。別の項目で見分ける分類は、その項目が入っていれば外す
      const dropVal = lf && sf !== lf.id && (none || KK.fieldValue(a, sf)) ? KK.fieldValue(a, lf.id) : '';
      let next = { ...a, locationId: ID, state: a.state === 'stopped' ? 'stopped' : 'stored', updatedAt: U.nowIso() };
      if (dropVal) next = KK.withFieldValue(next, lf.id, '');
      const e = R().validate(next, a.id);
      const sKey = none ? '' : KK.fieldErrKey(sf);
      const msg = (sKey && e[sKey]) || Object.values(e)[0];
      if (msg) return { ok: false, msg: `保管庫に戻せません：${msg}${sKey && e[sKey] && !KK.fieldValue(a, sf) ? `（編集で${KK.fieldLabel(cat, sf)}を入れてください）` : ''}` };
      const today = U.today();
      const ops = [repo().put('assets', next)]; const touched = [a]; const created = [];
      const me = ev(a.id, 'move', today, `${repo().locations.path(a.locationId)} → ${storage.NAME} に戻す（${dropVal ? `${lf.label} ${dropVal} を外す、` : ''}${none ? '番号なし・' : ''}${KK.assetStates[next.state].label}）`);
      ops.push(repo().put('events', me)); created.push(me.id);
      repo().assets.descendants(a.id).forEach((d) => {
        touched.push(d);
        ops.push(repo().put('assets', { ...d, locationId: ID, state: d.state === 'active' ? 'stored' : d.state, updatedAt: U.nowIso() }));
        const de = ev(d.id, 'move', today, `親と一緒に ${repo().locations.path(d.locationId)} → ${storage.NAME}`);
        ops.push(repo().put('events', de)); created.push(de.id);
      });
      await repo().commit(ops, 'assets');
      return { ok: true, dropped: dropVal ? { label: lf.label, value: dropVal } : null, undo: storage.undoer(touched, created) };
    },

    /** 取り消し：機器を元に戻し、作った記録を消す */
    undoer(before, eventIds) {
      return () => repo().commit([
        ...before.map((x) => repo().put('assets', x)),
        ...eventIds.map((id) => repo().del('events', id))
      ], 'assets');
    }
  };

  KK.storage = storage;
})();
