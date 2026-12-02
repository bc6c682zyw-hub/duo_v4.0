/* Reads the versioned content manifest so future packs can be added without changing app.js. */
(() => {
  'use strict';
  const root = new URL('./content/', document.baseURI);
  const safeRelative = value => {
    if (typeof value !== 'string' || !value.trim() || value.startsWith('/') || value.includes('..')) {
      throw new Error('Invalid relative path in content manifest.');
    }
    return value;
  };
  const loadJson = async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not load ' + new URL(url).pathname + ' (' + response.status + ').');
    return response.json();
  };
  async function loadAllPacks() {
    const manifestUrl = new URL('manifest.json', root);
    const manifest = await loadJson(manifestUrl.href);
    if (!manifest || !Array.isArray(manifest.packs) || !manifest.packs.length) {
      throw new Error('content/manifest.json does not list any vocabulary packs.');
    }
    const entries = [], seenIds = new Set();
    for (const packInfo of manifest.packs) {
      const packFile = safeRelative(packInfo.file);
      const packUrl = new URL(packFile, root);
      const pack = await loadJson(packUrl.href);
      if (!pack || !Array.isArray(pack.entries)) throw new Error('A content pack has no entries list: ' + packFile);
      if (Number.isFinite(Number(packInfo.count)) && pack.entries.length !== Number(packInfo.count)) {
        throw new Error(packFile + ' contains ' + pack.entries.length + ' cards; manifest expects ' + packInfo.count + '.');
      }
      for (const row of pack.entries) {
        const id = String(row.id || '').trim();
        const image = safeRelative(row.image);
        const tr = row.translations || {};
        if (!id || seenIds.has(id)) throw new Error('A content pack has an empty or duplicate card ID: ' + id);
        if (!image.startsWith('images/')) throw new Error('Card image must be inside the pack images folder: ' + image);
        const translations = {
          en:String(row.en || '').trim(),
          arz:String(tr['ar-EG'] || '').trim(),
          arb:String(tr.ar || '').trim(),
          ru:String(tr.ru || '').trim(),
          tg:String(tr.tg || '').trim(),
          uz:String(tr.uz || '').trim()
        };
        const missing = Object.keys(translations).filter(code => !translations[code]);
        if (missing.length) throw new Error('Card ' + id + ' is missing language fields: ' + missing.join(', '));
        seenIds.add(id);
        entries.push({
          id:id,en:translations.en,e:translations.en,
          arz:translations.arz,arb:translations.arb,ru:translations.ru,r:translations.ru,
          tg:translations.tg,uz:translations.uz,
          image:new URL(image,root).href,
          category:String(row.category || 'everyday'),
          source:row.source || null,
          translationStatus:String(row.translation_status || 'review-status-not-specified')
        });
      }
    }
    if (Number.isFinite(Number(manifest.counts && manifest.counts.entries)) &&
        entries.length !== Number(manifest.counts.entries)) {
      throw new Error('The pack total does not match content/manifest.json.');
    }
    window.DUO_CONTENT_MANIFEST = manifest;
    return entries;
  }
  window.DUO_CONTENT_READY = loadAllPacks();
})();
