/* ── バックアップ（書き出し・読み込み） ──
   IndexedDB はこの PC のこのブラウザの中だけにあるため、定期的な書き出しを促す。
   書き出しは ZIP：「台帳.json」（台帳と設定）と「写真・書類」フォルダ（元のファイルのまま）。
   以前の JSON だけの書き出し（写真を文字にして埋め込んだもの）も読み込める。 */
(function () {
  'use strict';
  const KK = window.KK;
  const FORMAT = 'keisoku-kiki-kanri';
  const VERSION = 2; // 2：ZIP（写真は別のファイル）
  const DOC = '台帳.json';
  const FOLDER = '写真・書類';
  /** 一緒に持ち運ぶ設定。設定を増やしたらここに足す（大分類の共通項目 kinds は形が違うので別に扱う） */
  const SETTINGS = {
    units: () => KK.units.list(),
    resSteps: () => KK.num.steps(),
    attachKinds: () => KK.attach.kinds(),
    companyFields: () => KK.repo.settings.get('companyFields', []),
    calHeaderFields: () => KK.calRun.headerFields(),
    // ラインごとの帳票の様式・校正ラベルの大きさ（配列でなく { } の設定）
    reportByLoc: () => KK.repo.settings.get('reportByLoc', {}),
    calLabelSize: () => KK.calLabel.size()
  };

  const dataUrlToBlob = async (url) => (await fetch(url)).blob();
  const readSettings = () => Object.fromEntries(Object.entries(SETTINGS).map(([k, get]) => [k, get()]));
  async function writeSettings(src) {
    for (const k of Object.keys(SETTINGS)) if (src[k] && typeof src[k] === 'object') await KK.repo.settings.set(k, src[k]);
  }

  /** ZIP の中の名前：写真・書類/マイクロメータ M-001/ファイル名（同じ名前は番号を付ける） */
  function fileNamer() {
    const used = new Set();
    const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 80) || '名前なし';
    return (x) => {
      const a = KK.repo.assets.get(x.assetId);
      const dir = `${FOLDER}/${a ? safe(`${KK.rules.category(a).name} ${KK.rules.identity(a)}`) : '機器なし'}`;
      const m = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/.exec(String(x.name || ''));
      const base = safe(m?.[1]); const ext = m?.[2] || '';
      let name = `${dir}/${base}${ext}`;
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${dir}/${base} (${i})${ext}`;
      used.add(name.toLowerCase());
      return name;
    };
  }

  /** ファイルを読み、{ doc, attachments } にする。壊れていれば、台帳に触る前にここで止まる */
  async function parse(file) {
    const zip = await KK.zip.isZip(file) ? await KK.zip.open(file) : null;
    if (zip && !zip.has(DOC)) throw new Error('この台帳の書き出しファイルではありません');
    let doc;
    try { doc = JSON.parse(await (zip ? await zip.read(DOC) : file).text()); }
    catch (e) { throw e instanceof SyntaxError ? new Error('台帳のデータとして読めませんでした') : e; }
    if (doc?.format !== FORMAT) throw new Error('この台帳の書き出しファイルではありません');
    if (doc.version > VERSION) throw new Error(`新しい版（${doc.version}）のファイルです。ツールを更新してください`);
    ['locations', 'categories', 'assets', 'events'].forEach((k) => { if (!Array.isArray(doc[k])) throw new Error(`「${k}」がありません`); });
    const attachments = [];
    for (const { dataUrl, file: name, ...x } of doc.attachments || []) {
      attachments.push({ ...x, blob: name ? await zip.read(name, x.type) : await dataUrlToBlob(dataUrl) });
    }
    return { doc, attachments };
  }

  KK.backupService = {
    lastExport: () => KK.repo.settings.get('lastExport', ''),
    /** 自分で登録したデータがあり、30 日以上書き出していなければ促す */
    needsReminder() {
      if (!KK.repo.assets.list().some((a) => !a.sample)) return false;
      const last = this.lastExport();
      return !last || KK.util.daysBetween(last, KK.util.today()) >= 30;
    },

    /** 書き出しの中身を作る */
    async pack() {
      const data = await KK.repo.dumpAll();
      const nameOf = fileNamer(); const files = [];
      const attachments = data.attachments.map(({ blob, ...x }) => { const file = nameOf(x); files.push({ name: file, blob }); return { ...x, file }; });
      const doc = { format: FORMAT, version: VERSION, schemaVersion: KK.repo.settings.get('schemaVersion', 1), ...readSettings(), kinds: KK.kindFields.dump(), exportedAt: new Date().toISOString(), ...data, attachments };
      const blob = await KK.zip.build([{ name: DOC, blob: new Blob([JSON.stringify(doc)], { type: 'application/json' }) }, ...files]);
      return { blob, assets: data.assets.length, files: files.length };
    },

    /** 書き出し：ファイル名と件数を返す */
    async exportFile() {
      const { blob, assets, files } = await this.pack();
      const name = `測定機器台帳_${KK.util.today()}.zip`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000); // 大きいファイルは保存に時間がかかる
      await KK.repo.settings.set('lastExport', KK.util.today());
      return { name, size: blob.size, assets, files };
    },

    /** 読み込み：内容を検査してから全体を置き換える。取り消し用に元のデータを返す */
    async importFile(file) {
      const { doc, attachments } = await parse(file);
      const before = { ...(await KK.repo.dumpAll()), kinds: KK.kindFields.dump(), settings: readSettings() };
      await KK.repo.replaceAll({ ...doc, attachments });
      // 共通項目：書き出しに含まれていれば戻す。古い版の書き出しは移し替えで作る
      await KK.kindFields.load(doc.kinds || null);
      // 古い版の書き出しなら、読み込んだデータを今の形に移し替える
      if ((doc.schemaVersion || 1) < KK.migrate.latest()) {
        if (!doc.kinds) await KK.repo.settings.set('kindDefs', null);
        await KK.repo.settings.set('schemaVersion', doc.schemaVersion || 1); await KK.migrate.run();
      }
      if (doc.reportTemplates?.length) KK.migrate.notes.push(KK.migrateMeasure.TEMPLATES_NOTE);
      // 単位は、このブラウザで足したものも残す。ほかの設定は書き出したときのものに戻す
      const { units, ...rest } = doc;
      if (Array.isArray(units)) await KK.units.ensure(units);
      await writeSettings({ ...rest, resSteps: rest.resSteps?.length ? rest.resSteps.map(String) : null });
      await KK.storage.ensure();
      return { before, assets: doc.assets.length, exportedAt: doc.exportedAt, notes: [...new Set(KK.migrate.notes.splice(0))] };
    },

    async undoImport(before) {
      await KK.repo.replaceAll(before);
      await KK.kindFields.load(before.kinds || null);
      await writeSettings(before.settings || {});
      await KK.storage.ensure();
    }
  };
})();
