(function () {
  "use strict";

  const DB_NAME = "MX1Sf2RackDB";
  const DB_VERSION = 1;
  const STORE_SF2 = "sf2Blobs";
  const META_KEY = "MX1Sf2RackMeta_v1";
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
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

  function parseScopedKey(key) {
    const m = /^(?:style:([^:]+):)?ch:(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    return { scope: m[1] || "global", channel: Number(m[2]) };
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
      this._loadMeta();
      this._hydratedPromise = this._hydrateFromIdb();
    }

    setScope(scopeId = "global") {
      this.activeScope = String(scopeId || "global").trim() || "global";
    }

    static keyFor(ch, scope = "global") {
      const s = String(scope || "global").trim() || "global";
      return `style:${s}:ch:${Number(ch)}`;
    }

    _resolveReadKey(ch) {
      const c = Number(ch);
      const scoped = MX1Sf2Rack.keyFor(c, this.activeScope);
      if (this.rawBlobs.has(scoped) || this.meta[scoped]) return scoped;
      const legacy = `ch:${c}`;
      if (this.rawBlobs.has(legacy) || this.meta[legacy]) return legacy;
      const suffix = `:ch:${c}`;
      for (const k of this.rawBlobs.keys()) {
        if (k.endsWith(suffix)) return k;
      }
      return scoped;
    }

    _loadMeta() {
      try {
        const raw = window.localStorage?.getItem(META_KEY);
        if (raw) this.meta = JSON.parse(raw) || {};
      } catch (_) {
        this.meta = {};
      }
    }

    _saveMeta() {
      try {
        window.localStorage?.setItem(META_KEY, JSON.stringify(this.meta));
      } catch (_) {}
    }

    async _hydrateFromIdb() {
      try {
        const rows = await idbOp("readonly", (s) => s.getAll());
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          if (!row?.key || !row?.arrayBuffer) continue;
          const buf = row.arrayBuffer.slice(0);
          this.rawBlobs.set(row.key, {
            key: row.key,
            name: row.name || `${row.key}.sf2`,
            mime: row.mime || "application/x-soundfont",
            arrayBuffer: buf
          });
          this.parsedInfo.set(row.key, parseSf2HeaderAndSamples(buf));
        }
      } catch (_) {}
    }

    hasSf2(ch) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      const key = this._resolveReadKey(c);
      return this.rawBlobs.has(key) || Boolean(this.meta[key]);
    }

    async loadSf2File(ch, file, meta = {}) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c) || !file) return false;
      const scope = meta.scope || this.activeScope;
      const arrBuf = await file.arrayBuffer();
      const key = MX1Sf2Rack.keyFor(c, scope);
      const mime = file.type || "application/x-soundfont";
      const parsed = parseSf2HeaderAndSamples(arrBuf);

      this.rawBlobs.set(key, {
        key,
        name: meta.name || file.name || `ch${c}.sf2`,
        mime,
        arrayBuffer: arrBuf.slice(0)
      });
      this.parsedInfo.set(key, parsed);

      this.meta[key] = {
        name: meta.name || file.name || `ch${c}.sf2`,
        bankName: parsed.bankName || "",
        sampleCount: parsed.sampleCount || 0,
        headerCount: parsed.sampleHeaders.length,
        size: arrBuf.byteLength,
        hash: meta.hash || null,
        scope,
        loadedAt: meta.loadedAt || new Date().toISOString()
      };
      this._saveMeta();

      await idbOp("readwrite", (s) => s.put({
        key,
        name: this.meta[key].name,
        mime,
        arrayBuffer: arrBuf
      })).catch(() => {});
      return true;
    }

    async clearChannel(ch) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      const key = this._resolveReadKey(c);
      this.rawBlobs.delete(key);
      this.parsedInfo.delete(key);
      delete this.meta[key];
      this._saveMeta();
      await idbOp("readwrite", (s) => s.delete(key)).catch(() => {});
      return true;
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

    async exportAssets(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const rows = await idbOp("readonly", (s) => s.getAll()).catch(() => []);
      const rowMap = new Map();
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r?.key && r?.arrayBuffer) rowMap.set(r.key, r);
        }
      }

      const targetScope = String(scopeId || this.activeScope || "global");
      const allKeys = new Set([...this.rawBlobs.keys(), ...rowMap.keys()]);
      const scopedKeys = Array.from(allKeys).filter((k) => {
        const p = parseScopedKey(k);
        return p && p.scope === targetScope && SF2_CHANNELS.has(p.channel);
      });
      const keysToUse = scopedKeys.length
        ? scopedKeys
        : Array.from(allKeys).filter((k) => {
            const p = parseScopedKey(k);
            return p && p.scope === "global" && SF2_CHANNELS.has(p.channel);
          });

      const assets = [];
      for (const key of keysToUse) {
        const parsed = parseScopedKey(key);
        if (!parsed) continue;
        const entry = this.rawBlobs.get(key) || rowMap.get(key);
        if (!entry?.arrayBuffer) continue;
        const meta = this.meta[key] || {};
        assets.push({
          channel: parsed.channel,
          name: entry.name || meta.name || `ch${parsed.channel}.sf2`,
          mime: entry.mime || "application/x-soundfont",
          arrayBuffer: entry.arrayBuffer,
          meta: { ...meta }
        });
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

    playNote({ channel, note = 60, velocity = 100, durSec = 0.35, program = 0, bus = "lead", pitchBend = 0 }) {
      const ch = Number(channel);
      if (!SF2_CHANNELS.has(ch)) return false;

      const key = this._resolveReadKey(ch);
      const raw = this.rawBlobs.get(key);
      const meta = this.meta[key];
      if (!raw?.arrayBuffer && !meta) return false;

      const ctx = this.audio?.ensureContext?.(true);
      if (!ctx) return false;

      let parsed = this.parsedInfo.get(key);
      if (!parsed && raw?.arrayBuffer) {
        parsed = parseSf2HeaderAndSamples(raw.arrayBuffer);
        this.parsedInfo.set(key, parsed);
      }

      const now = ctx.currentTime;
      const fx = this.audio?.channelFx?.[ch] || {};
      const atk = clamp(fx.attack, 0, 0.4, 0.008);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release, 0.02, 1.5, 0.18);
      const totalDur = Math.max(0.08, Number(durSec) + rel);
      const velNorm = clamp(Number(velocity) / 127, 0.02, 1.5, 0.75);
      const dest = this.audio?._resolveBusDest?.(bus, ctx) || ctx.destination;

      const env = ctx.createGain();
      const sustainEnd = Math.max(atk + 0.01, totalDur - rel);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.45 * velNorm, now + atk);
      env.gain.setValueAtTime(0.45 * velNorm, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(clamp(1800 + (program % 32) * 140 + velNorm * 2600, 400, 11000, 3600), now);
      filter.Q.value = 0.85;

      filter.connect(env);
      env.connect(dest);

      if (typeof this.audio?._routeTimeEffects === "function") {
        this.audio._routeTimeEffects(ctx, env, dest, fx, now);
      }

      const pcm = parsed?.pcmSamples;
      const hdr = this._pickSampleHeader(parsed?.sampleHeaders, Number(note));

      if (pcm && pcm.length > 32 && hdr && hdr.end > hdr.start) {
        const startIdx = Math.max(0, Math.min(pcm.length - 1, hdr.start));
        const endIdx = Math.max(startIdx + 16, Math.min(pcm.length, hdr.end));
        const sliceLen = endIdx - startIdx;

        const srcBuf = ctx.createBuffer(1, sliceLen, hdr.sampleRate || 44100);
        srcBuf.getChannelData(0).set(pcm.subarray(startIdx, endIdx));

        const src = ctx.createBufferSource();
        src.buffer = srcBuf;

        const canLoop = hdr.endLoop > hdr.startLoop && (hdr.endLoop - hdr.startLoop) > 16;
        if (canLoop && !fx.cutTail) {
          src.loop = true;
          src.loopStart = Math.max(0, (hdr.startLoop - startIdx) / (hdr.sampleRate || 44100));
          src.loopEnd = Math.min(srcBuf.duration, (hdr.endLoop - startIdx) / (hdr.sampleRate || 44100));
        }

        const ratio = midiToFreq(Number(note) + Number(pitchBend || 0)) / midiToFreq(hdr.originalPitch || 60);
        src.playbackRate.setValueAtTime(clamp(ratio, 0.125, 8, 1), now);
        src.connect(filter);
        src.start(now);
        src.stop(now + totalDur + 0.03);
        return true;
      }

      // Fallback armónico si el .sf2 no expone cabecera shdr/smpl utilizable
      const osc = ctx.createOscillator();
      osc.type = ch === 11 ? "triangle" : (ch === 12 ? "sawtooth" : "sine");
      osc.frequency.setValueAtTime(midiToFreq(note) * Math.pow(2, Number(pitchBend || 0) / 12), now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + totalDur + 0.03);
      return true;
    }
  }

  window.MX1Sf2Rack = MX1Sf2Rack;
})();
