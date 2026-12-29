(function () {
  "use strict";

  const DB_NAME = "MX1Sf2RackDB";
  const DB_VERSION = 1;
  const STORE_SF2 = "sf2Blobs";
  const META_KEY = "MX1Sf2RackMeta_v1";
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);
  const MAX_ACTIVE_VOICES = 20;

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  async function computeBufferHash(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) return null;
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

  function openSf2DB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_SF2)) {
          db.createObjectStore(STORE_SF2, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo MX1Sf2RackDB"));
    });
  }

  function idbOp(mode, fn) {
    return openSf2DB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SF2, mode);
      const store = tx.objectStore(STORE_SF2);
      const req = fn(store);
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => reject(tx.error);
    }));
  }

  function makeDefaultMeta() {
    return {
      enabled: true,
      name: "",
      bankName: "",
      hash: null,
      size: 0,
      sampleCount: 0,
      headerCount: 0,
      scope: "global",
      loadedAt: null,
      eqLow: 0,
      eqMid: 0,
      eqHigh: 0,
      attack: 0.008,
      release: 0.18,
      delay: 0,
      delayTime: 0.28,
      delayFeedback: 0.35,
      reverb: 0,
      echo: 0
    };
  }

  function parseScopedKey(key) {
    const m = /^(?:style:([^:]+):)?ch:(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    return {
      scope: m[1] || "global",
      channel: Number(m[2]),
      slotKey: `ch:${Number(m[2])}`
    };
  }

  function parseSf2HeaderAndSamples(arrayBuffer) {
    const info = { bankName: "", sampleCount: 0, pcmSamples: null, sampleHeaders: [] };
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 12) return info;

    const view = new DataView(arrayBuffer);
    const readStr = (off, len) => {
      let s = "";
      for (let i = 0; i < len; i++) {
        const c = view.getUint8(off + i);
        if (c === 0) break;
        s += String.fromCharCode(c);
      }
      return s;
    };

    if (readStr(0, 4) !== "RIFF" || readStr(8, 4) !== "sfbk") return info;

    let pos = 12;
    while (pos + 8 <= arrayBuffer.byteLength) {
      const id = readStr(pos, 4);
      const size = view.getUint32(pos + 4, true);
      const dataStart = pos + 8;
      const dataEnd = Math.min(arrayBuffer.byteLength, dataStart + size);

      if (id === "LIST" && dataStart + 4 <= dataEnd) {
        const listType = readStr(dataStart, 4);
        let sub = dataStart + 4;
        while (sub + 8 <= dataEnd) {
          const subId = readStr(sub, 4);
          const subSize = view.getUint32(sub + 4, true);
          const subStart = sub + 8;
          const subEnd = Math.min(dataEnd, subStart + subSize);

          if (listType === "INFO" && subId === "INAM") {
            info.bankName = readStr(subStart, subEnd - subStart).trim();
          }
          if (listType === "sdta" && subId === "smpl") {
            const byteLen = subEnd - subStart;
            const sampleCount = Math.floor(byteLen / 2);
            info.sampleCount = sampleCount;
            if (sampleCount > 0) {
              const f32 = new Float32Array(sampleCount);
              for (let i = 0; i < sampleCount; i++) {
                f32[i] = view.getInt16(subStart + i * 2, true) / 32768;
              }
              info.pcmSamples = f32;
            }
          }
          if (listType === "pdta" && subId === "shdr") {
            const recSize = 46;
            const count = Math.floor((subEnd - subStart) / recSize);
            for (let i = 0; i < count; i++) {
              const o = subStart + i * recSize;
              if (o + recSize > subEnd) break;
              const name = readStr(o, 20).trim();
              const start = view.getUint32(o + 20, true);
              const end = view.getUint32(o + 24, true);
              const startLoop = view.getUint32(o + 28, true);
              const endLoop = view.getUint32(o + 32, true);
              const sampleRate = view.getUint32(o + 36, true) || 44100;
              const originalPitch = view.getUint8(o + 40) || 60;
              const sampleType = view.getUint16(o + 44, true);
              if (end > start && sampleType !== 0x8000) {
                info.sampleHeaders.push({
                  name,
                  start,
                  end,
                  startLoop,
                  endLoop,
                  sampleRate,
                  originalPitch: originalPitch >= 0 && originalPitch <= 127 ? originalPitch : 60
                });
              }
            }
          }
          sub = subStart + subSize + (subSize % 2);
        }
      }
      pos = dataStart + size + (size % 2);
    }
    return info;
  }

  class MX1Sf2Rack {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.activeScope = "global";
      this.rawBlobs = new Map();
      this.parsedInfo = new Map();
      this.meta = {};
      this._activeVoices = new Set();
      this._loadMeta();
      this._hydratedPromise = this._hydrateFromIdb();
    }

    setScope(scopeId = "global") {
      this.activeScope = String(scopeId || "global").trim() || "global";
    }

    static slotKeyFor(ch) {
      return `ch:${Number(ch)}`;
    }

    static keyFor(ch, scope = "global") {
      const s = String(scope || "global").trim() || "global";
      return `style:${s}:${MX1Sf2Rack.slotKeyFor(ch)}`;
    }

    _hasBinary(key) {
      return Boolean(this.rawBlobs.get(key)?.arrayBuffer);
    }

    _resolveReadKey(ch, scope = this.activeScope) {
      const c = Number(ch);
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const scoped = MX1Sf2Rack.keyFor(c, targetScope);
      if (this._hasBinary(scoped) || this.meta[scoped]) return scoped;

      const globalScoped = MX1Sf2Rack.keyFor(c, "global");
      if (this._hasBinary(globalScoped) || this.meta[globalScoped]) return globalScoped;

      const legacy = MX1Sf2Rack.slotKeyFor(c);
      if (this._hasBinary(legacy) || this.meta[legacy]) return legacy;

      return scoped;
    }

    _loadMeta() {
      try {
        const raw = window.localStorage?.getItem(META_KEY);
        this.meta = raw ? (JSON.parse(raw) || {}) : {};
      } catch (_) {
        this.meta = {};
      }
    }

    _saveMeta() {
      try {
        window.localStorage?.setItem(META_KEY, JSON.stringify(this.meta));
      } catch (_) {}
    }

    async _readAllIdbMap() {
      const rows = await idbOp("readonly", (s) => s.getAll()).catch(() => []);
      const map = new Map();
      for (const r of Array.isArray(rows) ? rows : []) {
        if (r?.key && r?.arrayBuffer) map.set(r.key, r);
      }
      return map;
    }

    async _hydrateFromIdb() {
      try {
        const rowMap = await this._readAllIdbMap();
        if (!rowMap.size) return;
        let dirty = false;

        for (const row of rowMap.values()) {
          const buf = row.arrayBuffer.slice(0);
          const parsed = parseSf2HeaderAndSamples(buf);
          const hash = row.hash || this.meta[row.key]?.hash || await computeBufferHash(buf);

          this.rawBlobs.set(row.key, {
            key: row.key,
            name: row.name || `${row.key}.sf2`,
            mime: row.mime || "application/x-soundfont",
            hash,
            arrayBuffer: buf
          });
          this.parsedInfo.set(row.key, parsed);

          const scope = parseScopedKey(row.key)?.scope || "global";
          const curMeta = this.meta[row.key] || makeDefaultMeta();
          this.meta[row.key] = {
            ...makeDefaultMeta(),
            ...curMeta,
            name: row.name || curMeta.name || `${row.key}.sf2`,
            bankName: parsed.bankName || curMeta.bankName || "",
            sampleCount: parsed.sampleCount || curMeta.sampleCount || 0,
            headerCount: parsed.sampleHeaders.length || curMeta.headerCount || 0,
            size: buf.byteLength,
            hash,
            scope
          };
          dirty = true;
        }
        if (dirty) this._saveMeta();
      } catch (_) {}
    }

    async copyScope(fromScope, toScope) {
      await this._hydratedPromise.catch(() => {});
      const src = String(fromScope || "global");
      const dst = String(toScope || "global");
      if (src === dst) return;

      const prefix = `style:${src}:`;
      const rowMap = await this._readAllIdbMap();
      const keys = new Set([...this.rawBlobs.keys(), ...rowMap.keys(), ...Object.keys(this.meta)]);

      for (const key of keys) {
        const parsed = parseScopedKey(key);
        if (!parsed) continue;
        const matchesSource = key.startsWith(prefix) || (src === "global" && !String(key).startsWith("style:"));
        if (!matchesSource) continue;

        const dstKey = MX1Sf2Rack.keyFor(parsed.channel, dst);
        const raw = this.rawBlobs.get(key) || rowMap.get(key);
        if (raw?.arrayBuffer) {
          const bufCopy = raw.arrayBuffer.slice(0);
          const record = {
            key: dstKey,
            name: raw.name,
            mime: raw.mime || "application/x-soundfont",
            hash: raw.hash,
            arrayBuffer: bufCopy
          };
          this.rawBlobs.set(dstKey, record);
          if (this.parsedInfo.has(key)) this.parsedInfo.set(dstKey, this.parsedInfo.get(key));
          await idbOp("readwrite", (s) => s.put(record)).catch(() => {});
        }
        if (this.meta[key]) {
          this.meta[dstKey] = { ...JSON.parse(JSON.stringify(this.meta[key])), scope: dst };
        }
      }
      this._saveMeta();
    }

    getParams(ch, scope = this.activeScope) {
      const c = Number(ch);
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const key = this._resolveReadKey(c, targetScope);
      if (!this.meta[key]) {
        const writeKey = MX1Sf2Rack.keyFor(c, targetScope);
        this.meta[writeKey] = { ...makeDefaultMeta(), scope: targetScope };
        return this.meta[writeKey];
      }
      return this.meta[key];
    }

    getChannelMeta(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return null;
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const key = this._resolveReadKey(c, targetScope);
      const m = this.meta[key];
      const raw = this.rawBlobs.get(key);
      if (!m && !raw) return null;
      return {
        ...makeDefaultMeta(),
        ...(m || {}),
        name: m?.name || raw?.name || `ch${c}.sf2`,
        hash: m?.hash || raw?.hash || null,
        size: m?.size || raw?.arrayBuffer?.byteLength || 0,
        scope: parseScopedKey(key)?.scope || targetScope
      };
    }

    updateParams(ch, patch = {}, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return null;
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const readKey = this._resolveReadKey(c, targetScope);
      const writeKey = MX1Sf2Rack.keyFor(c, targetScope);
      const next = {
        ...makeDefaultMeta(),
        ...(this.meta[readKey] || {}),
        ...patch,
        scope: targetScope
      };

      next.eqLow = clamp(next.eqLow, -12, 12, 0);
      next.eqMid = clamp(next.eqMid, -12, 12, 0);
      next.eqHigh = clamp(next.eqHigh, -12, 12, 0);
      next.attack = clamp(next.attack, 0, 0.4, 0.008);
      next.release = clamp(next.release, 0.01, 1.5, 0.18);
      next.delay = clamp(next.delay, 0, 1, 0);
      next.delayTime = clamp(next.delayTime, 0.05, 0.9, 0.28);
      next.delayFeedback = clamp(next.delayFeedback, 0, 0.85, 0.35);
      next.reverb = clamp(next.reverb, 0, 1, 0);
      next.echo = clamp(next.echo, 0, 1, 0);

      this.meta[writeKey] = next;
      this._saveMeta();
      return next;
    }

    hasSf2(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      return this._hasBinary(this._resolveReadKey(c, scope));
    }

    async loadSf2File(ch, file, opts = {}) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c) || !file) return false;
      const scope = opts.scope || this.activeScope;
      const arrBuf = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
      const key = MX1Sf2Rack.keyFor(c, scope);
      const mime = file.type || opts.mime || "application/x-soundfont";
      const fileName = opts.name || file.name || `ch${c}.sf2`;
      const hash = opts.hash || await computeBufferHash(arrBuf);
      const parsed = parseSf2HeaderAndSamples(arrBuf);

      const record = {
        key,
        name: fileName,
        mime,
        hash,
        arrayBuffer: arrBuf.slice(0)
      };
      this.rawBlobs.set(key, record);
      this.parsedInfo.set(key, parsed);

      const preserved = opts.preserveParams && typeof opts.preserveParams === "object"
        ? { ...makeDefaultMeta(), ...opts.preserveParams }
        : { ...makeDefaultMeta(), ...(this.meta[key] || {}) };

      const nextMeta = {
        ...preserved,
        enabled: true,
        name: fileName,
        bankName: parsed.bankName || opts.bankName || "",
        sampleCount: parsed.sampleCount || 0,
        headerCount: parsed.sampleHeaders.length || 0,
        size: arrBuf.byteLength,
        hash,
        scope,
        loadedAt: opts.loadedAt || new Date().toISOString()
      };

      this.meta[key] = nextMeta;
      this._saveMeta();

      await idbOp("readwrite", (s) => s.put({
        key,
        name: fileName,
        mime,
        hash,
        arrayBuffer: arrBuf.slice(0)
      })).catch(() => {});

      return nextMeta;
    }

    async clearSf2(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      const key = this._resolveReadKey(c, scope);
      this.rawBlobs.delete(key);
      this.parsedInfo.delete(key);
      delete this.meta[key];
      this._saveMeta();
      await idbOp("readwrite", (s) => s.delete(key)).catch(() => {});
      return true;
    }

    async clearChannel(ch, scope = this.activeScope) {
      return this.clearSf2(ch, scope);
    }

    async clearScope(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const prefix = `style:${String(scopeId || "global")}:`;
      const keys = [...new Set([...this.rawBlobs.keys(), ...Object.keys(this.meta)])]
        .filter((k) => k.startsWith(prefix));
      for (const k of keys) {
        this.rawBlobs.delete(k);
        this.parsedInfo.delete(k);
        delete this.meta[k];
        await idbOp("readwrite", (s) => s.delete(k)).catch(() => {});
      }
      this._saveMeta();
    }

    async clearAll() {
      await this._hydratedPromise.catch(() => {});
      this.rawBlobs.clear();
      this.parsedInfo.clear();
      this.meta = {};
      this._saveMeta();
      await idbOp("readwrite", (s) => s.clear()).catch(() => {});
    }

    async listScopes() {
      await this._hydratedPromise.catch(() => {});
      const rowMap = await this._readAllIdbMap();
      const scopes = new Set();
      for (const k of new Set([...this.rawBlobs.keys(), ...rowMap.keys(), ...Object.keys(this.meta)])) {
        const parsed = parseScopedKey(k);
        if (parsed?.scope) scopes.add(parsed.scope);
      }
      return Array.from(scopes);
    }

    async exportAssets(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const rowMap = await this._readAllIdbMap();
      const targetScope = String(scopeId || this.activeScope || "global");
      const allKeys = new Set([...this.rawBlobs.keys(), ...rowMap.keys(), ...Object.keys(this.meta)]);

      const scopedKeys = Array.from(allKeys).filter((k) => {
        const p = parseScopedKey(k);
        return p && p.scope === targetScope && SF2_CHANNELS.has(p.channel);
      });

      const seenChannels = new Set();
      const assets = [];

      const pushKey = async (key, parsed, effectiveScope) => {
        if (seenChannels.has(parsed.channel)) return;
        const entry = this.rawBlobs.get(key) || rowMap.get(key);
        const params = { ...makeDefaultMeta(), ...(this.meta[key] || {}) };
        if (!entry?.arrayBuffer) return;

        const bufCopy = entry.arrayBuffer.slice(0);
        const mime = entry.mime || "application/x-soundfont";
        const name = entry.name || params.name || `ch${parsed.channel}.sf2`;
        const hash = params.hash || entry.hash || await computeBufferHash(bufCopy);
        const blob = new Blob([bufCopy], { type: mime });

        seenChannels.add(parsed.channel);
        assets.push({
          channel: parsed.channel,
          note: null,
          name,
          mime,
          hash,
          blob,
          arrayBuffer: bufCopy,
          params: { ...params, name, hash, scope: effectiveScope },
          meta: { ...params, name, hash, scope: effectiveScope }
        });
      };

      for (const key of scopedKeys) {
        const parsed = parseScopedKey(key);
        if (parsed) await pushKey(key, parsed, targetScope);
      }

      // Fallback para SF2 cargados en "global" o sin prefijo si el scope actual no los tiene
      if (targetScope !== "global") {
        for (const key of allKeys) {
          const parsed = parseScopedKey(key);
          if (parsed && parsed.scope === "global" && SF2_CHANNELS.has(parsed.channel)) {
            await pushKey(key, parsed, "global");
          }
        }
      }

      return assets;
    }

    _pickSampleHeader(headers, targetNote) {
      if (!Array.isArray(headers) || !headers.length) return null;
      let best = headers[0];
      let bestDist = Math.abs((best.originalPitch ?? 60) - targetNote);
      for (let i = 1; i < headers.length; i++) {
        const h = headers[i];
        const dist = Math.abs((h.originalPitch ?? 60) - targetNote);
        if (dist < bestDist) {
          best = h;
          bestDist = dist;
        }
      }
      return best;
    }

    _trimVoicesIfNeeded() {
      if (this._activeVoices.size < MAX_ACTIVE_VOICES) return;
      const oldest = this._activeVoices.values().next().value;
      if (oldest) {
        try { oldest.stop(); } catch (_) {}
        this._activeVoices.delete(oldest);
      }
    }

    playNote({ channel, note = 60, velocity = 100, durSec = 0.35, program = 0, bus = "lead", pitchBend = 0 }) {
      const ch = Number(channel);
      if (!SF2_CHANNELS.has(ch)) return false;

      const key = this._resolveReadKey(ch);
      const raw = this.rawBlobs.get(key);
      if (!raw?.arrayBuffer) return false;

      const ctx = this.audio?.ensureContext?.(true);
      if (!ctx) return false;

      this._trimVoicesIfNeeded();

      let parsed = this.parsedInfo.get(key);
      if (!parsed) {
        parsed = parseSf2HeaderAndSamples(raw.arrayBuffer);
        this.parsedInfo.set(key, parsed);
      }

      const now = ctx.currentTime;
      const fx = this.audio?.channelFx?.[ch] || {};
      const p = this.getParams(ch);
      if (p.enabled === false) return false;

      const atk = clamp(fx.attack ?? p.attack, 0, 0.4, 0.008);
      const rel = Math.max(0.02, fx.cutTail ? 0.04 : clamp(fx.release ?? p.release, 0.02, 1.5, 0.18));
      const totalDur = Math.max(0.08, Number(durSec) + rel);
      const velNorm = clamp(Number(velocity) / 127, 0.02, 1.15, 0.75);
      const dest = this.audio?._resolveBusDest?.(bus, ctx) || this.audio?.masterGain || ctx.destination;

      const low = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 120;
      low.gain.value = clamp(p.eqLow, -12, 12, 0);

      const mid = ctx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1100;
      mid.Q.value = 1.0;
      mid.gain.value = clamp(p.eqMid, -12, 12, 0);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(
        clamp(1800 + (program % 32) * 140 + velNorm * 2600 + (p.eqHigh || 0) * 180, 400, 11000, 3600),
        now
      );
      filter.Q.value = 0.85;

      const env = ctx.createGain();
      const sustainEnd = Math.max(atk + 0.01, totalDur - rel);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.55 * velNorm, now + atk);
      env.gain.setValueAtTime(0.55 * velNorm, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      low.connect(mid);
      mid.connect(filter);
      filter.connect(env);
      env.connect(dest);

      if (this.audio?._routeTimeEffects) {
        this.audio._routeTimeEffects(ctx, env, dest, {
          reverb: Math.max(p.reverb || 0, fx.reverb || 0),
          delay: Math.max(p.delay || 0, fx.delay || 0),
          echo: Math.max(p.echo || 0, fx.echo || 0),
          delayTime: p.delayTime ?? fx.delayTime ?? 0.28,
          delayFeedback: p.delayFeedback ?? fx.delayFeedback ?? 0.35
        }, now, ch);
      }

      const pcm = parsed?.pcmSamples;
      const hdr = this._pickSampleHeader(parsed?.sampleHeaders, Number(note));

      if (pcm && pcm.length > 32) {
        const startIdx = hdr ? Math.max(0, Math.min(pcm.length - 1, hdr.start)) : 0;
        const endIdx = hdr
          ? Math.max(startIdx + 16, Math.min(pcm.length, hdr.end))
          : Math.min(pcm.length, 44100);
        const sliceLen = endIdx - startIdx;
        const sampleRate = hdr?.sampleRate || 44100;
        const origPitch = hdr?.originalPitch || 60;

        const srcBuf = ctx.createBuffer(1, sliceLen, sampleRate);
        srcBuf.getChannelData(0).set(pcm.subarray(startIdx, endIdx));

        const src = ctx.createBufferSource();
        src.buffer = srcBuf;

        const canLoop = hdr && hdr.endLoop > hdr.startLoop && (hdr.endLoop - hdr.startLoop) > 16;
        if (canLoop && !fx.cutTail) {
          src.loop = true;
          src.loopStart = Math.max(0, (hdr.startLoop - startIdx) / sampleRate);
          src.loopEnd = Math.min(srcBuf.duration, (hdr.endLoop - startIdx) / sampleRate);
        }

        const ratio = midiToFreq(Number(note) + Number(pitchBend || 0)) / midiToFreq(origPitch);
        src.playbackRate.setValueAtTime(clamp(ratio, 0.125, 8, 1), now);
        src.connect(low);

        this._activeVoices.add(src);
        src.onended = () => {
          this._activeVoices.delete(src);
          try { src.disconnect(); } catch (_) {}
        };

        src.start(now);
        src.stop(now + totalDur + 0.03);
        return true;
      }

      const osc = ctx.createOscillator();
      osc.type = ch === 11 ? "triangle" : (ch === 12 ? "sawtooth" : "sine");
      osc.frequency.setValueAtTime(midiToFreq(note) * Math.pow(2, Number(pitchBend || 0) / 12), now);
      osc.connect(low);

      this._activeVoices.add(osc);
      osc.onended = () => {
        this._activeVoices.delete(osc);
        try { osc.disconnect(); } catch (_) {}
      };

      osc.start(now);
      osc.stop(now + totalDur + 0.03);
      return true;
    }
  }

  window.MX1Sf2Rack = MX1Sf2Rack;
})();
