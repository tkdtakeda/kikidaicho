/* ── 外観写真の縮小 ──
   スマートフォンの写真は 1 枚 3〜10 MB あり、台帳とバックアップがすぐに大きくなる。
   長い辺が MAX_EDGE を超える写真だけを縮める（A4 の書類を撮っても読める大きさ）。
   縮めても小さくならないもの・縮められない形式は、元のまま返す。 */
(function () {
  'use strict';
  const KK = window.KK;

  const MAX_EDGE = 2400;
  const QUALITY = 0.85;
  const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  async function shrink(file) {
    if (!TYPES.includes(file.type) || typeof OffscreenCanvas === 'undefined') return file;
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { return file; }
    try {
      const k = MAX_EDGE / Math.max(bmp.width, bmp.height);
      if (k >= 1) return file;
      const cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); // 透明な部分が黒くならないように
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, cv.width, cv.height);
      const out = await cv.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
      if (out.size >= file.size) return file;
      return new File([out], `${(file.name || '写真').replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
    } finally { bmp.close(); }
  }

  KK.imageFit = { MAX_EDGE, shrink };
})();
