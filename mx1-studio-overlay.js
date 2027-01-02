(function () {
  "use strict";

  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_DB_VERSION = 1;
  const SX_STORE_PADS = "pads";

  function openSxDBReadOnly() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(SX_DB_NAME, SX_DB_VERSION);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  const SxClass = window.MX1SamplingPadSX;
  if (SxClass && !SxClass.prototype.__mx1OverlayPatched) {
    SxClass.prototype.__mx1OverlayPatched = true;

    const origInitDB = SxClass.prototype._initDB;
    SxClass.prototype._initDB = async function (...args) {
      window.__mx1SamplingPadSX = this;
      if (typeof origInitDB === "function") return origInitDB.apply(this, args);
    };

    const origOpenModal = SxClass.prototype.openModal;
    if (typeof origOpenModal === "function") {
      SxClass.prototype.openModal = function (...args) {
        const scOverlay = document.getElementById("styleCreatorOverlay");
        if (scOverlay) scOverlay.style.zIndex = "900";
        const res = origOpenModal.apply(this, args);
        const modal = document.getElementById("sxModalOverlay");
        if (modal) modal.style.zIndex = "100030";
        return res;
      };
    }

    const origCloseModal = SxClass.prototype.closeModal;
    if (typeof origCloseModal === "function") {
      SxClass.prototype.closeModal = function (...args) {
        const res = origCloseModal.apply(this, args);
        const scOverlay = document.getElementById("styleCreatorOverlay");
        if (scOverlay) scOverlay.style.zIndex = "";
        return res;
      };
    }

    if (!SxClass.prototype.exportAllKitsRaw) {
      SxClass.prototype.exportAllKitsRaw = async function () {
        const db = this.db || await openSxDBReadOnly();
        if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return [];
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(SX_STORE_PADS, "readonly");
            const req = tx.objectStore(SX_STORE_PADS).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => resolve([]);
          } catch (_) {
            resolve([]);
          }
        });
      };
    }
  }

  const Loader = window.MX1ExpansionLoader;
  if (Loader && !Loader.__mx1OverlayPatched) {
    Loader.__mx1OverlayPatched = true;

    const origBuild = Loader.buildMx1Bundle;
    const origInstall = Loader.installBundleToStorageAndRack;

    async function collectAllSxRows() {
      const sx = window.__mx1SamplingPadSX;
      if (typeof sx?.exportAllKitsRaw === "function") {
        const rows = await sx.exportAllKitsRaw().catch(() => []);
        if (Array.isArray(rows) && rows.length) return rows;
      }
      const db = await openSxDBReadOnly();
      if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return [];
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(SX_STORE_PADS, "readonly");
          const req = tx.objectStore(SX_STORE_PADS).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        } catch (_) {
          resolve([]);
        }
      });
    }

    Loader.collectAllSamplingPadSxAssets = async function (audioEngine) {
      const rows = await collectAllSxRows();
      const sx = audioEngine?.samplingPadSX || window.__mx1SamplingPadSX;
      const activeKit = Number(sx?.currentKit) || 1;
      const assets = [];

      for (const row of rows) {
        const buf = row?.rawArrayBuffer;
        if (!buf || !buf.byteLength) continue;
        const kit = Number(row.kit) || 1;
        const padIndex = Number(row.padIndex) || 0;
        const digest = window.crypto?.subtle
          ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf)))
              .map((b) => b.toString(16).padStart(2, "0")).join("")
          : `sx_${kit}_${padIndex}_${buf.byteLength}`;

        assets.push({
          kit,
          padIndex,
          channel: Number(row.channel) === 9 ? 9 : 10,
          note: row.note ?? null,
          name: row.fileName || row.name || `kit${kit}_pad${padIndex + 1}.wav`,
          mime: "audio/wav",
          size: buf.byteLength,
          hash: digest,
          buffer: buf,
          params: {
            name: row.name || `PAD ${padIndex + 1}`,
            volume: Number(row.volume ?? 1),
            loop: Boolean(row.loop),
            pitchSemitones: Number(row.pitchSemitones ?? 0)
          }
        });
      }

      if (Array.isArray(sx?.pads)) {
        for (let i = 0; i < sx.pads.length; i++) {
          const pad = sx.pads[i];
          const exists = assets.some((a) => a.kit === activeKit && a.padIndex === i);
          if (exists || !pad?.rawArrayBuffer?.byteLength) continue;
          const buf = pad.rawArrayBuffer;
          const digest = window.crypto?.subtle
            ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf)))
                .map((b) => b.toString(16).padStart(2, "0")).join("")
            : `sx_mem_${activeKit}_${i}_${buf.byteLength}`;
          assets.push({
            kit: activeKit,
            padIndex: i,
            channel: Number(pad.channel) === 9 ? 9 : 10,
            note: pad.note ?? null,
            name: pad.fileName || pad.label || `kit${activeKit}_pad${i + 1}.wav`,
            mime: "audio/wav",
            size: buf.byteLength,
            hash: digest,
            buffer: buf,
            params: {
              name: pad.label || pad.name || `PAD ${i + 1}`,
              volume: Number(pad.volume ?? 1),
              loop: Boolean(pad.loop),
              pitchSemitones: Number(pad.pitchSemitones ?? 0)
            }
          });
        }
      }
      return assets;
    };

    if (typeof origBuild === "function") {
      Loader.buildMx1Bundle = async function (opts = {}) {
        const res = await origBuild.call(this, opts);
        const bundle = res?.bundle;
        if (!bundle) return res;

        const sxAssets = await this.collectAllSamplingPadSxAssets(opts.audioEngine);
        bundle.samples = bundle.samples || {};
        bundle.sxKitMappings = Array.isArray(bundle.sxKitMappings) ? bundle.sxKitMappings : [];

        for (const a of sxAssets) {
          if (!bundle.samples[a.hash]) {
            const bytes = new Uint8Array(a.buffer);
            let bin = "";
            for (let i = 0; i < bytes.length; i += 0x8000) {
              bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            bundle.samples[a.hash] = {
              hash: a.hash,
              name: a.name,
              mime: a.mime,
              size: a.size,
              base64: btoa(bin)
            };
          }
          bundle.sxKitMappings.push({
            kit: a.kit,
            padIndex: a.padIndex,
            channel: a.channel,
            note: a.note,
            hash: a.hash,
            name: a.name,
            params: a.params
          });
        }
        if (bundle.pack) {
          bundle.pack.sampleCount = Object.keys(bundle.samples).length;
          bundle.pack.sxKitMappingCount = bundle.sxKitMappings.length;
        }
        return res;
      };
    }

    if (typeof origInstall === "function") {
      Loader.installBundleToStorageAndRack = async function (parsed, fileName, audioEngine, applyStyleFn) {
        const result = await origInstall.call(this, parsed, fileName, audioEngine, applyStyleFn);
        const mappings = Array.isArray(parsed?.sxKitMappings) ? parsed.sxKitMappings : [];
        const samples = parsed?.samples || {};
        if (mappings.length && window.indexedDB) {
          const db = await openSxDBReadOnly();
          if (db?.objectStoreNames.contains(SX_STORE_PADS)) {
            await new Promise((resolve) => {
              try {
                const tx = db.transaction(SX_STORE_PADS, "readwrite");
                const store = tx.objectStore(SX_STORE_PADS);
                for (const m of mappings) {
                  const smp = samples[m.hash];
                  if (!smp?.base64) continue;
                  const bin = atob(smp.base64.includes(",") ? smp.base64.split(",").pop() : smp.base64);
                  const buf = new Uint8Array(bin.length);
                  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
                  const kit = Number(m.kit) || 1;
                  const padIndex = Number(m.padIndex) || 0;
                  store.put({
                    id: `${kit}-${padIndex}`,
                    kit,
                    padIndex,
                    channel: Number(m.channel) === 9 ? 9 : 10,
                    note: m.note ?? null,
                    name: m.params?.name || m.name || `PAD ${padIndex + 1}`,
                    fileName: m.name || `kit${kit}_pad${padIndex + 1}.wav`,
                    volume: Number(m.params?.volume ?? 1),
                    sourceType: "custom",
                    rawArrayBuffer: buf.buffer,
                    loop: Boolean(m.params?.loop),
                    pitchSemitones: Number(m.params?.pitchSemitones ?? 0),
                    pitch: Math.pow(2, Number(m.params?.pitchSemitones ?? 0) / 12)
                  });
                }
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
              } catch (_) {
                resolve();
              }
            });
            const sx = audioEngine?.samplingPadSX || window.__mx1SamplingPadSX;
            if (typeof sx?.loadKit === "function") await sx.loadKit(sx.currentKit || 1).catch(() => {});
          }
        }
        return result;
      };
    }
  }

  window.MX1MidiOverlay = {
    createClip(channel, lengthSteps = 16, chokeMode = "poly") {
      return {
        id: `clip_${channel}_${Date.now().toString(36)}`,
        channel: Number(channel),
        lengthSteps: Number(lengthSteps) || 16,
        allowOverlap: true,
        chokeMode,
        notes: []
      };
    },
    addNote(clip, { note, vel = 100, start = 0, duration = 2, chokeGroup = null }) {
      clip.notes.push({
        id: `n_${Math.random().toString(36).slice(2, 8)}`,
        note: Number(note),
        vel: Number(vel),
        start: Number(start),
        duration: Math.max(0.25, Number(duration)),
        chokeGroup
      });
      return clip;
    }
  };
})();
