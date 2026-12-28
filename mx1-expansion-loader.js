(function () {
  "use strict";

  const DB_NAME = "MX1StyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_MEDIA = "styleMediaAssets";
  const STORE_PACKS = "expansionPacks";
  const MX1_BUNDLE_FORMAT = "mx1-bundle-v1";
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("styleBackups")) {
          db.createObjectStore("styleBackups", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: "hash" });
        }
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: "packId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  function idbOp(storeName, mode, fn) {
    return openDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let req;
      try {
        req = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => reject(tx.error || new Error("Error IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("Transacción abortada"));
    }));
  }

  const idbPut = (store, val) => idbOp(store, "readwrite", (s) => s.put(val));
  const idbGet = (store, key) => idbOp(store, "readonly", (s) => s.get(key));
  const idbGetAll = (store) => idbOp(store, "readonly", (s) => s.getAll());
  const idbDelete = (store, key) => idbOp(store, "readwrite", (s) => s.delete(key));

  function normalizeNote(rawNote) {
    if (rawNote === undefined || rawNote === null || rawNote === "" || rawNote === "null") {
      return null;
    }
    const n = Number(rawNote);
    return Number.isFinite(n) ? n : null;
  }

  async function sha256Hex(buffer) {
    if (window.crypto?.subtle) {
      try {
        const digest = await window.crypto.subtle.digest("SHA-256", buffer);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } catch (_) {}
    }
    const bytes = new Uint8Array(buffer);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}_${bytes.length}`;
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBlob(base64, mime = "audio/wav") {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || "audio/wav" });
  }

  function audioBufferToWavBlob(audioBuffer) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== "function") return null;
    const numChannels = audioBuffer.numberOfChannels || 1;
    const sampleRate = audioBuffer.sampleRate || 44100;
    const length = audioBuffer.length || 0;
    const blockAlign = numChannels * 2;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const s = Math.max(-1, Math.min(1, audioBuffer.getChannelData(ch)[i] || 0));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  async function toWavBlob(entry) {
    if (!entry) return null;
    if (entry instanceof Blob) return entry;
    if (entry instanceof ArrayBuffer) return new Blob([entry], { type: "audio/wav" });
    if (ArrayBuffer.isView(entry)) return new Blob([entry], { type: "audio/wav" });
    if (entry.blob instanceof Blob) return entry.blob;
    if (entry.file instanceof Blob) return entry.file;
    if (entry.arrayBuffer instanceof ArrayBuffer) return new Blob([entry.arrayBuffer], { type: entry.mime || "audio/wav" });
    if (entry.data instanceof Blob) return entry.data;
    if (entry.data instanceof ArrayBuffer) return new Blob([entry.data], { type: entry.mime || "audio/wav" });
    if (ArrayBuffer.isView(entry.data)) return new Blob([entry.data], { type: entry.mime || "audio/wav" });
    const audioBuf = entry.audioBuffer || entry.buffer;
    if (audioBuf && typeof audioBuf.getChannelData === "function") {
      return audioBufferToWavBlob(audioBuf);
    }
    return null;
  }

  async function toBinaryBuffer(entry) {
    if (!entry) return null;
    if (entry instanceof ArrayBuffer) return entry;
    if (ArrayBuffer.isView(entry)) return entry.buffer.slice(entry.byteOffset, entry.byteOffset + entry.byteLength);
    if (entry instanceof Blob) return entry.arrayBuffer();
    if (entry.file instanceof Blob) return entry.file.arrayBuffer();
    if (entry.blob instanceof Blob) return entry.blob.arrayBuffer();
    if (entry.arrayBuffer instanceof ArrayBuffer) return entry.arrayBuffer;
    if (entry.data instanceof ArrayBuffer) return entry.data;
    if (ArrayBuffer.isView(entry.data)) return entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.byteLength);
    return null;
  }

  async function collectRackWavAssets(audioEngine, scopeId = null) {
    const rack = audioEngine?.wavRack || null;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    const assets = [];
    const seen = new Set();

    const addItem = async (rawCh, rawNote, entry, fallbackName = "") => {
      const ch = Number(rawCh);
      if (!Number.isFinite(ch) || !entry) return;
      const note = normalizeNote(rawNote);
      const key = `${ch}:${note ?? "null"}`;
      if (seen.has(key)) return;

      const blob = await toWavBlob(entry);
      if (!blob) return;
      const buf = await blob.arrayBuffer();
      if (!buf.byteLength) return;

      seen.add(key);
      const hash = entry.hash || entry.params?.hash || await sha256Hex(buf);
      const params =
        entry.params ||
        (typeof rack?.getParams === "function" ? JSON.parse(JSON.stringify(rack.getParams(ch, note))) : null);

      assets.push({
        channel: ch,
        note,
        name: entry.name || entry.file?.name || fallbackName || `ch${ch}${note != null ? `_n${note}` : ""}.wav`,
        mime: blob.type || entry.mime || "audio/wav",
        size: buf.byteLength,
        hash,
        buffer: buf,
        params
      });
    };

    if (rack && typeof rack.exportAssets === "function") {
      // Recolección multi-scope sin break: prioriza scopeId, luego activeScope y global sin duplicar.
      const scopes = Array.from(new Set([scopeId, rack.activeScope, "global"].filter(Boolean)));
      for (const sc of scopes) {
        const list = await rack.exportAssets(sc).catch(() => []);
        for (const item of Array.isArray(list) ? list : []) {
          await addItem(item?.channel, item?.note, item, item?.name);
        }
      }
    }

    return assets;
  }

  async function collectRackSf2Assets(audioEngine, creatorState = null, stylePkg = null, scopeId = null) {
    const rack = audioEngine?.sf2Rack || null;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    const assets = [];
    const seenChannels = new Set();

    if (rack && typeof rack.exportAssets === "function") {
      // Recolección multi-scope sin break: mezcla canales de todos los scopes relevantes sin sobrescribir.
      const scopes = Array.from(new Set([scopeId, rack.activeScope, "global"].filter(Boolean)));
      for (const sc of scopes) {
        const list = await rack.exportAssets(sc).catch(() => []);
        for (const item of Array.isArray(list) ? list : []) {
          const ch = Number(item?.channel);
          if (!SF2_CHANNELS.has(ch) || seenChannels.has(ch)) continue;
          const buf = await toBinaryBuffer(item);
          if (!buf || !buf.byteLength) continue;
          seenChannels.add(ch);
          const hash = item.hash || item.meta?.hash || await sha256Hex(buf);
          assets.push({
            channel: ch,
            name: item.name || item.file?.name || `ch${ch}.sf2`,
            mime: item.mime || "application/x-soundfont",
            size: buf.byteLength,
            hash,
            buffer: buf,
            meta: item.meta || null
          });
        }
      }
    }

    const fallbackMap = creatorState?.channelSf2 || stylePkg?.mixer?.channelSf2 || audioEngine?.channelSf2 || {};
    for (const ch of SF2_CHANNELS) {
      if (seenChannels.has(ch)) continue;
      const meta = fallbackMap?.[ch] ?? fallbackMap?.[String(ch)];
      if (!meta || typeof meta !== "object") continue;
      const buf = await toBinaryBuffer(meta);
      if (buf && buf.byteLength) {
        const hash = meta.hash || await sha256Hex(buf);
        seenChannels.add(ch);
        assets.push({
          channel: ch,
          name: meta.name || `ch${ch}.sf2`,
          mime: meta.mime || "application/x-soundfont",
          size: buf.byteLength,
          hash,
          buffer: buf,
          meta
        });
      } else if (meta.hash) {
        seenChannels.add(ch);
        assets.push({
          channel: ch,
          name: meta.name || `ch${ch}.sf2`,
          mime: meta.mime || "application/x-soundfont",
          size: Number(meta.size) || 0,
          hash: meta.hash,
          buffer: null,
          meta
        });
      }
    }

    return assets;
  }

  async function buildMx1Bundle({ stylePkg, audioEngine, creatorState = null, loopInfo = null, title = "", scopeId = null }) {
    const effectiveScope = scopeId || audioEngine?.wavRack?.activeScope || audioEngine?.sf2Rack?.activeScope || null;
    const rawAssets = await collectRackWavAssets(audioEngine, effectiveScope);
    const sf2Assets = await collectRackSf2Assets(audioEngine, creatorState, stylePkg, effectiveScope);
    const samples = {};
    const wavMappings = [];
    const sf2Mappings = [];

    for (const asset of rawAssets) {
      samples[asset.hash] = {
        hash: asset.hash,
        name: asset.name,
        mime: asset.mime || "audio/wav",
        size: asset.size,
        base64: arrayBufferToBase64(asset.buffer)
      };
      wavMappings.push({
        channel: asset.channel,
        note: asset.note,
        hash: asset.hash,
        name: asset.name,
        params: asset.params || null
      });
    }

    for (const asset of sf2Assets) {
      if (asset.buffer && !samples[asset.hash]) {
        samples[asset.hash] = {
          hash: asset.hash,
          name: asset.name,
          mime: asset.mime || "application/x-soundfont",
          size: asset.size,
          base64: arrayBufferToBase64(asset.buffer)
        };
      }
      sf2Mappings.push({
        channel: asset.channel,
        hash: asset.hash,
        name: asset.name,
        size: asset.size,
        meta: asset.meta || null
      });
    }

    let loopAsset = null;
    if (loopInfo?.blob || loopInfo?.audioBuffer) {
      const loopBlob = loopInfo.blob || audioBufferToWavBlob(loopInfo.audioBuffer);
      if (loopBlob) {
        const buf = await loopBlob.arrayBuffer();
        const hash = await sha256Hex(buf);
        loopAsset = {
          hash,
          name: loopInfo.name || "loop.wav",
          mime: loopBlob.type || "audio/wav",
          size: buf.byteLength,
          isLooping: Boolean(loopInfo.isLooping),
          base64: arrayBufferToBase64(buf)
        };
      }
    }

    const packTitle = title || stylePkg?.meta?.styleName || "mx1_style";
    const safeName = String(packTitle).toLowerCase().replace(/[^a-z0-9-_]+/gi, "_") || "mx1_style";
    const packId = stylePkg?.meta?.activePackId || effectiveScope || `pack_${safeName}_${Date.now().toString(36)}`;

    return {
      safeName,
      bundle: {
        format: MX1_BUNDLE_FORMAT,
        bundleVersion: 1,
        exportedAt: new Date().toISOString(),
        pack: {
          packId,
          title: packTitle,
          sampleCount: Object.keys(samples).length,
          wavMappingCount: wavMappings.length,
          sf2MappingCount: sf2Mappings.length,
          hasLoop: Boolean(loopAsset)
        },
        style: {
          ...stylePkg,
          meta: {
            ...(stylePkg?.meta || {}),
            activePackId: packId
          }
        },
        creatorState: creatorState || null,
        wavMappings,
        sf2Mappings,
        samples,
        loopAsset
      }
    };
  }

  function downloadMx1JsonFile(bundle, safeName = "mx1_style") {
    const fileName = `${safeName}.mx1.json`;
    const blob = new Blob([JSON.stringify(bundle)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 2000);
    return fileName;
  }

  async function restoreWavMappingsFromCache(wavMappings, audioEngine, inlineSamples = null, scopeId = null) {
    const rack = audioEngine?.wavRack;
    if (!rack?.loadWavFile || !Array.isArray(wavMappings) || !wavMappings.length) return 0;
    const scope = scopeId || rack.activeScope || "global";

    let restored = 0;
    for (const map of wavMappings) {
      if (!map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;
      const blob = base64ToBlob(smp.base64, smp.mime || "audio/wav");
      const wavFile = new File([blob], map.name || smp.name || "sample.wav", { type: smp.mime || "audio/wav" });
      await rack.loadWavFile(Number(map.channel), normalizeNote(map.note), wavFile, {
        preserveParams: map.params || null,
        scope
      });
      restored++;
    }

    if (audioEngine?.ctx) {
      rack.decodePendingBuffers?.(audioEngine.ctx);
    }
    return restored;
  }

  async function restoreSf2MappingsFromCache(sf2Mappings, audioEngine, inlineSamples = null, scopeId = null) {
    if (!Array.isArray(sf2Mappings) || !sf2Mappings.length || !audioEngine) return 0;
    const rack = audioEngine.sf2Rack;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    const scope = scopeId || rack?.activeScope || "global";
    let restored = 0;
    const restoredMetaByCh = new Map();

    for (const map of sf2Mappings) {
      const ch = Number(map?.channel);
      if (!SF2_CHANNELS.has(ch) || !map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;

      const blob = base64ToBlob(smp.base64, smp.mime || "application/x-soundfont");
      const sf2File = new File([blob], map.name || smp.name || `ch${ch}.sf2`, {
        type: smp.mime || "application/x-soundfont"
      });
      const meta = {
        ...(map.meta || {}),
        hash: map.hash,
        name: sf2File.name,
        size: sf2File.size,
        scope
      };

      let savedMeta = meta;
      if (rack?.loadSf2File) {
        const res = await rack.loadSf2File(ch, sf2File, { ...meta, scope });
        if (res && typeof res === "object") savedMeta = res;
      } else if (typeof audioEngine.loadChannelSf2 === "function") {
        const res = await audioEngine.loadChannelSf2(ch, sf2File, { ...meta, scope });
        if (res && typeof res === "object") savedMeta = res;
      }
      restoredMetaByCh.set(ch, savedMeta);
      restored++;
    }

    audioEngine.channelSf2 = audioEngine.channelSf2 || {};
    for (const [ch, savedMeta] of restoredMetaByCh.entries()) {
      audioEngine.channelSf2[ch] = savedMeta;
    }
    return restored;
  }

  async function installBundleToStorageAndRack(parsed, fileName, audioEngine, applyStyleFn) {
    const stylePkg = parsed.style || parsed.styleData;
    if (!stylePkg) throw new Error("El paquete no contiene datos de estilo.");

    const packId = parsed.pack?.packId || stylePkg.meta?.activePackId || `pack_${Date.now()}`;
    const samples = parsed.samples && typeof parsed.samples === "object" ? parsed.samples : {};
    const sampleEntries = Object.values(samples);

    for (const smp of sampleEntries) {
      if (!smp?.hash || !smp?.base64) continue;
      await idbPut(STORE_MEDIA, {
        hash: smp.hash,
        name: smp.name || `${smp.hash}.wav`,
        mime: smp.mime || "audio/wav",
        size: smp.size || 0,
        base64: smp.base64,
        updatedAt: Date.now()
      }).catch(() => {});
    }

    let loopMeta = null;
    if (parsed.loopAsset?.hash && parsed.loopAsset?.base64) {
      await idbPut(STORE_MEDIA, {
        hash: parsed.loopAsset.hash,
        name: parsed.loopAsset.name || "loop.wav",
        mime: parsed.loopAsset.mime || "audio/wav",
        size: parsed.loopAsset.size || 0,
        base64: parsed.loopAsset.base64,
        updatedAt: Date.now()
      }).catch(() => {});
      loopMeta = {
        hash: parsed.loopAsset.hash,
        name: parsed.loopAsset.name || "loop.wav",
        isLooping: Boolean(parsed.loopAsset.isLooping)
      };
    }

    const title = parsed.pack?.title || stylePkg.meta?.styleName || String(fileName || "mx1_style").replace(/(\.mx1)?\.json$/i, "");
    const wavMappings = Array.isArray(parsed.wavMappings) ? parsed.wavMappings : [];
    const sf2Mappings = Array.isArray(parsed.sf2Mappings) ? parsed.sf2Mappings : [];

    const packRecord = {
      packId,
      title,
      fileName: fileName || `${title}.mx1.json`,
      installedAt: new Date().toLocaleString(),
      installedAtMs: Date.now(),
      sampleCount: sampleEntries.length,
      wavMappingCount: wavMappings.length,
      sf2MappingCount: sf2Mappings.length,
      hasLoop: Boolean(loopMeta),
      wavMappings,
      sf2Mappings,
      loopMeta,
      creatorState: parsed.creatorState || null,
      styleData: {
        ...stylePkg,
        meta: { ...(stylePkg?.meta || {}), activePackId: packId }
      }
    };

    await idbPut(STORE_PACKS, packRecord).catch(() => {});

    const rack = audioEngine?.wavRack;
    const sf2Rack = audioEngine?.sf2Rack;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    if (sf2Rack?._hydratedPromise) await sf2Rack._hydratedPromise.catch(() => {});
    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    const restoredWav = await restoreWavMappingsFromCache(wavMappings, audioEngine, samples, packId);
    const restoredSf2 = await restoreSf2MappingsFromCache(sf2Mappings, audioEngine, samples, packId);

    if (typeof applyStyleFn === "function") {
      const ok = await applyStyleFn(packRecord.styleData, title, packRecord);
      if (!ok) return { ok: false, packRecord, restoredWav, restoredSf2 };
    }

    // Sincronización post-applyStyleFn: re-aplica scope, restaura si faltó algún recurso y decodifica buffers.
    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    let finalWav = restoredWav;
    let finalSf2 = restoredSf2;
    if (wavMappings.length && rack && typeof rack.hasWav === "function") {
      const missingWav = wavMappings.some((m) => !rack.hasWav(Number(m.channel), normalizeNote(m.note)));
      if (missingWav) finalWav = await restoreWavMappingsFromCache(wavMappings, audioEngine, samples, packId);
    }
    if (sf2Mappings.length && sf2Rack && typeof sf2Rack.hasSf2 === "function") {
      const missingSf2 = sf2Mappings.some((m) => !sf2Rack.hasSf2(Number(m.channel), packId));
      if (missingSf2) finalSf2 = await restoreSf2MappingsFromCache(sf2Mappings, audioEngine, samples, packId);
    }

    if (audioEngine) {
      audioEngine.channelSf2 = audioEngine.channelSf2 || {};
      for (const map of sf2Mappings) {
        const ch = Number(map?.channel);
        if (!SF2_CHANNELS.has(ch)) continue;
        const meta = sf2Rack?.getChannelMeta?.(ch, packId) || audioEngine.channelSf2[ch] || {
          name: map.name || `ch${ch}.sf2`,
          size: Number(map.size) || 0,
          hash: map.hash || null,
          scope: packId
        };
        audioEngine.channelSf2[ch] = meta;
      }
      if (audioEngine.ctx) {
        rack?.decodePendingBuffers?.(audioEngine.ctx);
      }
    }

    return { ok: true, packRecord, restoredWav: finalWav, restoredSf2: finalSf2 };
  }

  async function deletePack(packId, opts = {}) {
    if (!packId) return false;
    const cleanupUnusedMedia = opts.cleanupUnusedMedia !== false;

    const targetPack = await idbGet(STORE_PACKS, packId).catch(() => null);
    await idbDelete(STORE_PACKS, packId).catch(() => {});

    if (cleanupUnusedMedia && targetPack) {
      const remainingPacks = await idbGetAll(STORE_PACKS).catch(() => []);
      const usedHashes = new Set();

      for (const p of Array.isArray(remainingPacks) ? remainingPacks : []) {
        if (Array.isArray(p?.wavMappings)) {
          for (const m of p.wavMappings) if (m?.hash) usedHashes.add(m.hash);
        }
        if (Array.isArray(p?.sf2Mappings)) {
          for (const m of p.sf2Mappings) if (m?.hash) usedHashes.add(m.hash);
        }
        if (p?.loopMeta?.hash) usedHashes.add(p.loopMeta.hash);
      }

      const candidateHashes = new Set();
      if (Array.isArray(targetPack.wavMappings)) {
        for (const m of targetPack.wavMappings) if (m?.hash) candidateHashes.add(m.hash);
      }
      if (Array.isArray(targetPack.sf2Mappings)) {
        for (const m of targetPack.sf2Mappings) if (m?.hash) candidateHashes.add(m.hash);
      }
      if (targetPack.loopMeta?.hash) candidateHashes.add(targetPack.loopMeta.hash);

      for (const hash of candidateHashes) {
        if (!usedHashes.has(hash)) {
          await idbDelete(STORE_MEDIA, hash).catch(() => {});
        }
      }
    }

    return true;
  }

  window.MX1ExpansionLoader = {
    FORMAT: MX1_BUNDLE_FORMAT,
    STORE_MEDIA,
    STORE_PACKS,
    collectRackWavAssets,
    collectRackSf2Assets,
    buildMx1Bundle,
    downloadMx1JsonFile,
    restoreWavMappingsFromCache,
    restoreSf2MappingsFromCache,
    installBundleToStorageAndRack,
    deletePack,
    listPacks: () => idbGetAll(STORE_PACKS),
    savePackRecord: (rec) => idbPut(STORE_PACKS, rec)
  };
})();
