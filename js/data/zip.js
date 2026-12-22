/* ── ZIP の組み立てと読み取り（圧縮なし） ──
   写真を 1 つの長い文字にまとめると、ブラウザの文字の長さの上限（約 5 億文字）を超えて書き出せなくなる。
   ファイルを 1 つずつ並べるだけの ZIP にすると、上限に当たらず、エクスプローラーでもそのまま開ける。
   中身を書き換えるのはこのファイルの役目ではない（何を入れるかは backup.js が決める）。 */
(function () {
  'use strict';
  const KK = window.KK;

  const LIMIT = 0xffffffff;   // ZIP64 を使わない ZIP の上限（4 GB）
  const MAX_FILES = 0xffff;
  const UTF8 = 0x0800;        // 名前が UTF-8 であることの印
  const SIG = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 };

  const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const crcOf = async (blob) => crc32(new Uint8Array(await blob.arrayBuffer()));

  /** [バイト数, 値] の並びを書く（リトルエンディアン） */
  function pack(fields) {
    const v = new DataView(new ArrayBuffer(fields.reduce((n, [w]) => n + w, 0)));
    let at = 0;
    fields.forEach(([w, x]) => { if (w === 2) v.setUint16(at, x, true); else v.setUint32(at, x, true); at += w; });
    return v.buffer;
  }

  /** entries: [{ name, blob }] → ZIP の Blob */
  async function build(entries) {
    if (entries.length > MAX_FILES) throw new Error(`写真・書類が多すぎます（${MAX_FILES.toLocaleString()} 件まで）`);
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const body = []; const central = [];
    let offset = 0; let centralSize = 0;
    for (const { name, blob } of entries) {
      const nm = new TextEncoder().encode(name);
      const common = [[2, 20], [2, UTF8], [2, 0], [2, time], [2, date], [4, await crcOf(blob)], [4, blob.size], [4, blob.size], [2, nm.length], [2, 0]];
      body.push(pack([[4, SIG.local], ...common]), nm, blob);
      central.push(pack([[4, SIG.central], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), nm);
      offset += 30 + nm.length + blob.size; centralSize += 46 + nm.length;
      if (offset + centralSize > LIMIT) throw new Error('写真・書類の合計が 4 GB を超えるため、1 つのファイルに書き出せません');
    }
    const end = pack([[4, SIG.end], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, centralSize], [4, offset], [2, 0]]);
    return new Blob([...body, ...central, end], { type: 'application/zip' });
  }

  const viewOf = async (blob) => new DataView(await blob.arrayBuffer());

  /** 先頭の印で ZIP かどうかを見る */
  async function isZip(file) { return file.size > 22 && (await viewOf(file.slice(0, 4))).getUint32(0, true) === SIG.local; }

  /** ZIP を開く。{ has(name), read(name, type) → Promise<Blob> }。read は壊れていないかも確かめる */
  async function open(file) {
    const broken = () => new Error('ファイルが壊れているか、途中までしか保存されていません');
    const base = Math.max(0, file.size - 22 - 0xffff);
    const tail = await viewOf(file.slice(base));
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== SIG.end) e--;
    if (e < 0) throw broken();
    const count = tail.getUint16(e + 10, true); const size = tail.getUint32(e + 12, true); const start = tail.getUint32(e + 16, true);
    const c = await viewOf(file.slice(start, start + size));
    const files = new Map();
    for (let i = 0, p = 0; i < count; i++) {
      if (p + 46 > c.byteLength || c.getUint32(p, true) !== SIG.central) throw broken();
      const n = c.getUint16(p + 28, true);
      files.set(new TextDecoder().decode(new Uint8Array(c.buffer, p + 46, n)),
        { method: c.getUint16(p + 10, true), crc: c.getUint32(p + 16, true), size: c.getUint32(p + 24, true), at: c.getUint32(p + 42, true) });
      p += 46 + n + c.getUint16(p + 30, true) + c.getUint16(p + 32, true);
    }
    return {
      has: (name) => files.has(name),
      async read(name, type = '') {
        const f = files.get(name);
        if (!f) throw new Error(`「${name}」が入っていません`);
        if (f.method !== 0) throw new Error('圧縮し直した ZIP は読めません。書き出したままのファイルを選んでください');
        const h = await viewOf(file.slice(f.at, f.at + 30));
        if (h.byteLength < 30) throw broken();
        const from = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        const blob = file.slice(from, from + f.size, type);
        if (blob.size !== f.size || await crcOf(blob) !== f.crc) throw broken();
        return blob;
      }
    };
  }

  KK.zip = { build, open, isZip };
})();
