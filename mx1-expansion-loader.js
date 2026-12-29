(function () {
  "use strict";

  const DB_NAME = "MX1StyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_BACKUPS = "styleBackups";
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
        if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
          db.createObjectStore(STORE_BACKUPS, { keyPath: "id" });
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
    const clean = String(base64 || "").includes(",") ? String(base64).split(",").pop() : String(base64 || "");
    const bin = atob(clean);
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

  function _extractBinarySource(entry) {
    if (!entry) return null;
    if (entry instanceof Blob || entry instanceof ArrayBuffer) return entry;
    if (ArrayBuffer.isView(entry)) return entry.buffer.slice(entry.byteOffset, entry.byteOffset + entry.byteLength);
    for (const key of ["blob", "file", "arrayBuffer", "data"]) {
      const val = entry[key];
      if (!val) continue;
      if (val instanceof Blob || val instanceof ArrayBuffer) return val;
      if (ArrayBuffer.isView(val)) return val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength);
    }
    return null;
  }

  async function toWavBlob(entry) {
    const src = _extractBinarySource(entry);
    if (src instanceof Blob) return src;
    if (src instanceof ArrayBuffer) return new Blob([src], { type: entry?.mime || "audio/wav" });
    if (typeof entry?.base64 === "string" && entry.base64) {
      return base64ToBlob(entry.base64, entry?.mime || "audio/wav");
    }
    if (typeof entry?.dataUrl === "string" && entry.dataUrl.includes(",")) {
      return base64ToBlob(entry.dataUrl, entry?.mime || "audio/wav");
    }
    const audioBuf = entry?.audioBuffer || entry?.buffer;
    return audioBuf && typeof audioBuf.getChannelData === "function" ? audioBufferToWavBlob(audioBuf) : null;
  }

  async function toBinaryBuffer(entry, fallbackMime = "application/octet-stream") {
    const src = _extractBinarySource(entry);
    if (src instanceof ArrayBuffer) return src;
    if (src instanceof Blob) return src.arrayBuffer();
    if (typeof entry?.base64 === "string" && entry.base64) {
      return base64ToBlob(entry.base64, entry?.mime || fallbackMime).arrayBuffer();
    }
    if (typeof entry?.dataUrl === "string" && entry.dataUrl.includes(",")) {
      return base64ToBlob(entry.dataUrl, entry?.mime || fallbackMime).arrayBuffer();
    }
    const audioBuf = entry?.audioBuffer || entry?.buffer;
    if (audioBuf && typeof audioBuf.getChannelData === "function") {
      const wav = audioBufferToWavBlob(audioBuf);
      return wav ? wav.arrayBuffer() : null;
    }
    return null;
  }

  async function _waitHydration(rack) {
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
  }

  function _saveMediaRecord(asset, extra = {}) {
    if (!asset?.hash || !asset?.base64) return Promise.resolve();
    return idbPut(STORE_MEDIA, {
      hash: asset.hash,
      name: asset.name || `${asset.hash}.wav`,
      mime: asset.mime || "audio/wav",
      size: asset.size || 0,
      base64: asset.base64,
      updatedAt: Date.now(),
      ...extra
    }).catch(() => {});
  }

  function _collectCandidateScopes(rack, stylePkg, creatorState, scopeId) {
    const scopes = new Set();
    const add = (v) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") scopes.add(String(v));
    };
    add(scopeId);
    add(rack?.activeScope);
    add(stylePkg?.meta?.activePackId);
    add(creatorState?.activePackId);
    add("global");
    if (rack?.scopes && typeof rack.scopes === "object") {
      Object.keys(rack.scopes).forEach(add);
    }
    const sf2Map = creatorState?.channelSf2 || stylePkg?.mixer?.channelSf2 || {};
    Object.values(sf2Map).forEach((m) => add(m?.scope));
    return Array.from(scopes);
  }

  async function _queryRackEntries(rack, scopes) {
    const results = [];
    if (!rack) return results;

    if (typeof rack.exportAssets === "function") {
      for (const sc of scopes) {
        const list = await rack.exportAssets(sc).catch(() => []);
        if (Array.isArray(list)) {
          for (const item of list) results.push({ ...item, _scope: sc });
        }
      }
      if (results.length) return results;
      const fallbackList = await rack.exportAssets().catch(() => []);
      if (Array.isArray(fallbackList)) {
        for (const item of fallbackList) results.push(item);
      }
    }

    const containers = [rack.assets, rack.entries, rack.items, rack.map, rack.cache, rack.slots];
    for (const c of containers) {
      if (!c) continue;
      if (c instanceof Map) {
        for (const [k, v] of c.entries()) results.push(v && typeof v === "object" ? { _key: k, ...v } : { _key: k, value: v });
      } else if (Array.isArray(c)) {
        for (const v of c) if (v) results.push(v);
      } else if (typeof c === "object") {
        for (const [k, v] of Object.entries(c)) {
          if (v && typeof v === "object") results.push({ _key: k, ...v });
        }
      }
    }
    return results;
  }

  function _extractSamplingPadSX(audioEngine, creatorState, stylePkg) {
    const bridge = window.MX1SxBridge;
    const raw =
      creatorState?.samplingPadSX ||
      stylePkg?.mixer?.samplingPadSX ||
      stylePkg?.samplingPadSX ||
      audioEngine?.samplingPadSX?.exportState?.() ||
      window.__mx1SamplingPadSXState ||
      null;
    if (!raw) return null;
    if (bridge?.normalizeState) {
      try { return bridge.normalizeState(raw); } catch (_) {}
    }
    try { return JSON.parse(JSON.stringify(raw)); } catch (_) { return raw; }
  }

  function _syncSamplingPadSXToEngine(audioEngine, sxState, stylePkg = null, packId = null) {
    const normalized = _extractSamplingPadSX(audioEngine, { samplingPadSX: sxState }, stylePkg);
    if (!normalized) return null;
    window.__mx1SamplingPadSXState = normalized;
    if (stylePkg && typeof stylePkg === "object") {
      stylePkg.mixer = { ...(stylePkg.mixer || {}), samplingPadSX: normalized };
      if (packId) stylePkg.meta = { ...(stylePkg.meta || {}), activePackId: packId };
    }
    if (audioEngine?.samplingPadSX?.applyState) {
      try { audioEngine.samplingPadSX.applyState(normalized, { notify: false }); } catch (_) {}
    }
    try {
      audioEngine?.setSamplingPadSX?.(audioEngine.samplingPadSX);
      if (normalized.enabled) {
        audioEngine?.setDrumSamplerMode?.(true, normalized.activeChannel || 10);
      }
    } catch (_) {}
    return normalized;
  }

  async function collectRackWavAssets(audioEngine, scopeId = null, creatorState = null, stylePkg = null) {
    const rack = audioEngine?.wavRack || null;
    await _waitHydration(rack);
    const assets = [];
    const seen = new Set();
    const scopes = _collectCandidateScopes(rack, stylePkg, creatorState, scopeId);

    const rawEntries = await _queryRackEntries(rack, scopes);
    for (const item of rawEntries) {
      const ch = Number(item?.channel ?? item?.ch);
      if (!Number.isFinite(ch)) continue;
      const note = normalizeNote(item?.note);
      const key = `${ch}:${note ?? "null"}`;
      if (seen.has(key)) continue;

      let buf = await toBinaryBuffer(item, "audio/wav");
      let mime = item?.mime || "audio/wav";
      const hashHint = item?.hash || item?.params?.hash || null;

      if ((!buf || !buf.byteLength) && hashHint) {
        const cached = await idbGet(STORE_MEDIA, hashHint).catch(() => null);
        if (cached?.base64) {
          buf = await base64ToBlob(cached.base64, cached.mime || mime).arrayBuffer();
          mime = cached.mime || mime;
        }
      }
      if (!buf || !buf.byteLength) continue;

      seen.add(key);
      const hash = hashHint || await sha256Hex(buf);
      const params =
        item.params ||
        (typeof rack?.getParams === "function" ? JSON.parse(JSON.stringify(rack.getParams(ch, note))) : null);

      assets.push({
        channel: ch,
        note,
        name: item.name || item.file?.name || `ch${ch}${note != null ? `_n${note}` : ""}.wav`,
        mime,
        size: buf.byteLength,
        hash,
        buffer: buf,
        params
      });
    }

    // Rescatar muestras de pads SX que no estén ya en wavRack
    const sxState = _extractSamplingPadSX(audioEngine, creatorState, stylePkg);
    const sxPads = Array.isArray(sxState?.pads) ? sxState.pads : [];
    const sxCh = Number(sxState?.activeChannel) === 9 ? 9 : 10;
    for (const pad of sxPads) {
      const note = normalizeNote(pad?.note ?? pad?.midiNote);
      if (note == null) continue;
      const key = `${sxCh}:${note}`;
      if (seen.has(key)) continue;

      let buf = await toBinaryBuffer(pad, pad?.mime || "audio/wav");
      let mime = pad?.mime || "audio/wav";
      const hashHint = pad?.hash || pad?.params?.hash || null;

      if ((!buf || !buf.byteLength) && hashHint) {
        const cached = await idbGet(STORE_MEDIA, hashHint).catch(() => null);
        if (cached?.base64) {
          buf = await base64ToBlob(cached.base64, cached.mime || mime).arrayBuffer();
          mime = cached.mime || mime;
        }
      }
      if (!buf || !buf.byteLength) continue;

      seen.add(key);
      const hash = hashHint || await sha256Hex(buf);
      assets.push({
        channel: sxCh,
        note,
        name: pad.name || `sx_pad_${pad.padIndex || note}.wav`,
        mime,
        size: buf.byteLength,
        hash,
        buffer: buf,
        params: pad.params || null
      });
    }

    return assets;
  }

  async function collectRackSf2Assets(audioEngine, creatorState = null, stylePkg = null, scopeId = null) {
    const rack = audioEngine?.sf2Rack || null;
    await _waitHydration(rack);
    const assets = [];
    const seenChannels = new Set();
    const scopes = _collectCandidateScopes(rack, stylePkg, creatorState, scopeId);

    const rawEntries = await _queryRackEntries(rack, scopes);
    for (const item of rawEntries) {
      const ch = Number(item?.channel ?? item?.ch);
      if (!SF2_CHANNELS.has(ch) || seenChannels.has(ch)) continue;

      let buf = await toBinaryBuffer(item, "application/x-soundfont");
      let mime = item?.mime || "application/x-soundfont";
      const hashHint = item?.hash || item?.meta?.hash || null;

      if ((!buf || !buf.byteLength) && hashHint) {
        const cached = await idbGet(STORE_MEDIA, hashHint).catch(() => null);
        if (cached?.base64) {
          buf = await base64ToBlob(cached.base64, cached.mime || mime).arrayBuffer();
          mime = cached.mime || mime;
        }
      }
      if (!buf || !buf.byteLength) continue;

      seenChannels.add(ch);
      const hash = hashHint || await sha256Hex(buf);
      assets.push({
        channel: ch,
        name: item.name || item.file?.name || `ch${ch}.sf2`,
        mime,
        size: buf.byteLength,
        hash,
        buffer: buf,
        meta: item.meta || null
      });
    }

    const fallbackMap = creatorState?.channelSf2 || stylePkg?.mixer?.channelSf2 || audioEngine?.channelSf2 || {};
    for (const ch of SF2_CHANNELS) {
      if (seenChannels.has(ch)) continue;
      const meta = fallbackMap?.[ch] ?? fallbackMap?.[String(ch)];
      if (!meta || typeof meta !== "object") continue;

      let buf = await toBinaryBuffer(meta, "application/x-soundfont");
      let mime = meta.mime || "application/x-soundfont";
      if ((!buf || !buf.byteLength) && meta.hash) {
        const cached = await idbGet(STORE_MEDIA, meta.hash).catch(() => null);
        if (cached?.base64) {
          buf = await base64ToBlob(cached.base64, cached.mime || mime).arrayBuffer();
          mime = cached.mime || mime;
        }
      }

      if (buf && buf.byteLength) {
        seenChannels.add(ch);
        assets.push({
          channel: ch,
          name: meta.name || `ch${ch}.sf2`,
          mime,
          size: buf.byteLength,
          hash: meta.hash || await sha256Hex(buf),
          buffer: buf,
          meta
        });
      } else if (meta.hash) {
        seenChannels.add(ch);
        assets.push({
          channel: ch,
          name: meta.name || `ch${ch}.sf2`,
          mime,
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
    const [rawAssets, sf2Assets] = await Promise.all([
      collectRackWavAssets(audioEngine, effectiveScope, creatorState, stylePkg),
      collectRackSf2Assets(audioEngine, creatorState, stylePkg, effectiveScope)
    ]);

    const samples = {};
    const wavMappings = [];
    const sf2Mappings = [];

    for (const asset of rawAssets) {
      if (!asset.buffer || !asset.buffer.byteLength) continue;
      samples[asset.hash] = {
        hash: asset.hash,
        name: asset.name,
        mime: asset.mime || "audio/wav",
        size: asset.size,
        base64: arrayBufferToBase64(asset.buffer)
      };
      wavMappings.push({ channel: asset.channel, note: asset.note, hash: asset.hash, name: asset.name, params: asset.params || null });
    }

    for (const asset of sf2Assets) {
      if (asset.buffer && asset.buffer.byteLength && !samples[asset.hash]) {
        samples[asset.hash] = {
          hash: asset.hash,
          name: asset.name,
          mime: asset.mime || "application/x-soundfont",
          size: asset.size,
          base64: arrayBufferToBase64(asset.buffer)
        };
      }
      if (samples[asset.hash]) {
        sf2Mappings.push({ channel: asset.channel, hash: asset.hash, name: asset.name, size: asset.size, meta: asset.meta || null });
      }
    }

    let loopAsset = null;
    if (loopInfo?.blob || loopInfo?.audioBuffer || loopInfo?.base64) {
      const loopBlob = loopInfo.blob || (loopInfo.audioBuffer ? audioBufferToWavBlob(loopInfo.audioBuffer) : (loopInfo.base64 ? base64ToBlob(loopInfo.base64, loopInfo.mime || "audio/wav") : null));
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
    const sxState = _extractSamplingPadSX(audioEngine, creatorState, stylePkg);
    const normalizedCreatorState = creatorState
      ? { ...creatorState, ...(sxState ? { samplingPadSX: sxState } : {}) }
      : (sxState ? { samplingPadSX: sxState } : null);
    const normalizedStyle = {
      ...stylePkg,
      meta: { ...(stylePkg?.meta || {}), activePackId: packId },
      mixer: {
        ...(stylePkg?.mixer || {}),
        ...(sxState ? { samplingPadSX: sxState } : {})
      }
    };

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
          hasLoop: Boolean(loopAsset),
          hasSamplingPadSX: Boolean(sxState)
        },
        style: normalizedStyle,
        creatorState: normalizedCreatorState,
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
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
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
      await rack.loadWavFile(Number(map.channel), normalizeNote(map.note), wavFile, { preserveParams: map.params || null, scope });
      restored++;
    }
    if (audioEngine?.ctx) rack.decodePendingBuffers?.(audioEngine.ctx);
    return restored;
  }

  function _syncSf2EngineMeta(audioEngine, sf2Mappings, scopeId, byChannelMap = null) {
    if (!audioEngine) return;
    const sf2Rack = audioEngine.sf2Rack;
    audioEngine.channelSf2 = audioEngine.channelSf2 || {};
    for (const map of sf2Mappings) {
      const ch = Number(map?.channel);
      if (!SF2_CHANNELS.has(ch)) continue;
      audioEngine.channelSf2[ch] = byChannelMap?.get(ch) || sf2Rack?.getChannelMeta?.(ch, scopeId) || audioEngine.channelSf2[ch] || {
        name: map.name || `ch${ch}.sf2`,
        size: Number(map.size) || 0,
        hash: map.hash || null,
        scope: scopeId
      };
    }
  }

  async function restoreSf2MappingsFromCache(sf2Mappings, audioEngine, inlineSamples = null, scopeId = null) {
    if (!Array.isArray(sf2Mappings) || !sf2Mappings.length || !audioEngine) return 0;
    const rack = audioEngine.sf2Rack;
    await _waitHydration(rack);
    const scope = scopeId || rack?.activeScope || "global";
    let restored = 0;
    const restoredMetaByCh = new Map();

    for (const map of sf2Mappings) {
      const ch = Number(map?.channel);
      if (!SF2_CHANNELS.has(ch) || !map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;

      const blob = base64ToBlob(smp.base64, smp.mime || "application/x-soundfont");
      const sf2File = new File([blob], map.name || smp.name || `ch${ch}.sf2`, { type: smp.mime || "application/x-soundfont" });
      const meta = { ...(map.meta || {}), hash: map.hash, name: sf2File.name, size: sf2File.size, scope };

      const loader = rack?.loadSf2File?.bind(rack) || (typeof audioEngine.loadChannelSf2 === "function" ? audioEngine.loadChannelSf2.bind(audioEngine) : null);
      const res = loader ? await loader(ch, sf2File, { ...meta, scope }) : null;
      restoredMetaByCh.set(ch, res && typeof res === "object" ? res : meta);
      restored++;
    }

    _syncSf2EngineMeta(audioEngine, sf2Mappings, scope, restoredMetaByCh);
    return restored;
  }

  async function installBundleToStorageAndRack(parsed, fileName, audioEngine, applyStyleFn) {
    const stylePkg = parsed.style || parsed.styleData;
    if (!stylePkg) throw new Error("El paquete no contiene datos de estilo.");

    const packId = parsed.pack?.packId || stylePkg.meta?.activePackId || `pack_${Date.now()}`;
    const samples = parsed.samples && typeof parsed.samples === "object" ? parsed.samples : {};
    const sampleEntries = Object.values(samples);

    await Promise.all(sampleEntries.map((smp) => _saveMediaRecord(smp)));

    let loopMeta = null;
    if (parsed.loopAsset?.hash && parsed.loopAsset?.base64) {
      await _saveMediaRecord(parsed.loopAsset);
      loopMeta = {
        hash: parsed.loopAsset.hash,
        name: parsed.loopAsset.name || "loop.wav",
        isLooping: Boolean(parsed.loopAsset.isLooping)
      };
    }

    const title = parsed.pack?.title || stylePkg.meta?.styleName || String(fileName || "mx1_style").replace(/(\.mx1)?\.json$/i, "");
    const wavMappings = Array.isArray(parsed.wavMappings) ? parsed.wavMappings : [];
    const sf2Mappings = Array.isArray(parsed.sf2Mappings) ? parsed.sf2Mappings : [];
    const sxState = _extractSamplingPadSX(audioEngine, parsed.creatorState, stylePkg);
    const normalizedCreatorState = parsed.creatorState
      ? { ...parsed.creatorState, ...(sxState ? { samplingPadSX: sxState } : {}) }
      : (sxState ? { samplingPadSX: sxState } : null);
    const normalizedStyle = {
      ...stylePkg,
      meta: { ...(stylePkg?.meta || {}), activePackId: packId },
      mixer: {
        ...(stylePkg?.mixer || {}),
        ...(sxState ? { samplingPadSX: sxState } : {})
      }
    };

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
      hasSamplingPadSX: Boolean(sxState),
      wavMappings,
      sf2Mappings,
      loopMeta,
      creatorState: normalizedCreatorState,
      styleData: normalizedStyle
    };

    await idbPut(STORE_PACKS, packRecord).catch(() => {});

    const rack = audioEngine?.wavRack;
    const sf2Rack = audioEngine?.sf2Rack;
    await Promise.all([_waitHydration(rack), _waitHydration(sf2Rack)]);
    rack?.setScope?.(packId);
    sf2Rack?.setScope?.(packId);

    let restoredWav = await restoreWavMappingsFromCache(wavMappings, audioEngine, samples, packId);
    let restoredSf2 = await restoreSf2MappingsFromCache(sf2Mappings, audioEngine, samples, packId);

    if (typeof applyStyleFn === "function") {
      const ok = await applyStyleFn(packRecord.styleData, title, packRecord);
      if (!ok) return { ok: false, packRecord, restoredWav, restoredSf2 };
    }

    rack?.setScope?.(packId);
    sf2Rack?.setScope?.(packId);

    if (wavMappings.length && rack?.hasWav && wavMappings.some((m) => !rack.hasWav(Number(m.channel), normalizeNote(m.note)))) {
      restoredWav = await restoreWavMappingsFromCache(wavMappings, audioEngine, samples, packId);
    }
    if (sf2Mappings.length && sf2Rack?.hasSf2 && sf2Mappings.some((m) => !sf2Rack.hasSf2(Number(m.channel), packId))) {
      restoredSf2 = await restoreSf2MappingsFromCache(sf2Mappings, audioEngine, samples, packId);
    }

    _syncSf2EngineMeta(audioEngine, sf2Mappings, packId);
    _syncSamplingPadSXToEngine(audioEngine, sxState, packRecord.styleData, packId);
    if (audioEngine?.ctx) rack?.decodePendingBuffers?.(audioEngine.ctx);

    return { ok: true, packRecord, restoredWav, restoredSf2 };
  }

  function _collectPackHashes(pack) {
    const hashes = new Set();
    if (!pack) return hashes;
    for (const listKey of ["wavMappings", "sf2Mappings"]) {
      if (Array.isArray(pack[listKey])) {
        for (const m of pack[listKey]) if (m?.hash) hashes.add(m.hash);
      }
    }
    if (pack.loopMeta?.hash) hashes.add(pack.loopMeta.hash);
    return hashes;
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
        for (const h of _collectPackHashes(p)) usedHashes.add(h);
      }
      for (const hash of _collectPackHashes(targetPack)) {
        if (!usedHashes.has(hash)) await idbDelete(STORE_MEDIA, hash).catch(() => {});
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
