(function () {
  "use strict";

  const TOTAL_PADS = 12;
  const TOTAL_KITS = 20;
  const DRUM_CHANNELS = new Set([9, 10]);
  const DEFAULT_PAD_NOTES = [36, 38, 42, 40, 39, 46, 45, 47, 56, 37, 51, 49];
  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_DB_VERSION = 1;
  const SX_STORE_PADS = "pads";
  const SX_KITS_META_KEY = "MX1_SX_KITS_META_v1";

  function sanitizeDrumChannel(ch, fallback = 10) {
    const n = Number(ch);
    return DRUM_CHANNELS.has(n) ? n : fallback;
  }

  function sanitizePadLabel(raw, padNum) {
    const clean = String(raw ?? "").trim().slice(0, 24);
    return clean || `PAD ${padNum}`;
  }

  function sanitizeKitName(raw, kitNum) {
    const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || 1));
    const clean = String(raw ?? "").trim().slice(0, 28);
    return clean || `KIT ${String(k).padStart(2, "0")}`;
  }

  function clampSemitones(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n))) : 0;
  }

  function semitonesToRate(semi) {
    return Math.pow(2, clampSemitones(semi) / 12);
  }

  function rateToSemitones(rate) {
    const r = Number(rate);
    if (!Number.isFinite(r) || r <= 0) return 0;
    return clampSemitones(Math.round(Math.log2(r) * 12));
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function bytesToBase64(buffer) {
    if (!buffer) return null;
    try {
      const bytes = new Uint8Array(buffer);
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(bin);
    } catch (_) {
      return null;
    }
  }

  function base64ToArrayBuffer(b64) {
    if (!b64 || typeof b64 !== "string") return null;
    try {
      const bin = atob(b64);
      const len = bin.length;
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    } catch (_) {
      return null;
    }
  }

  function trimLeadingSilence(ctx, buffer, threshold = 0.005) {
    if (!ctx || !buffer) return buffer;
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    let startOffset = 0;
    for (let i = 0; i < length; i++) {
      let maxSample = 0;
      for (let c = 0; c < channels; c++) {
        const val = Math.abs(buffer.getChannelData(c)[i]);
        if (val > maxSample) maxSample = val;
      }
      if (maxSample > threshold) {
        startOffset = Math.max(0, i - 16);
        break;
      }
    }
    if (startOffset === 0 || startOffset >= length - 100) return buffer;
    const trimmed = ctx.createBuffer(channels, length - startOffset, buffer.sampleRate);
    for (let c = 0; c < channels; c++) {
      trimmed.copyToChannel(buffer.getChannelData(c).subarray(startOffset), c);
    }
    return trimmed;
  }

  function openSxDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(SX_DB_NAME, SX_DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(SX_STORE_PADS)) {
            db.createObjectStore(SX_STORE_PADS, { keyPath: "id" });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  const MX1SxBridge = {
    normalizeState(raw) {
      const src = raw && typeof raw === "object" ? raw : {};
      const incoming = Array.isArray(src.pads) ? src.pads : [];
      const currentKit = Math.max(1, Math.min(TOTAL_KITS, Number(src.currentKit) || 1));
      const kitNames = src.kitNames && typeof src.kitNames === "object" ? { ...src.kitNames } : {};
      const kitName = String(src.kitName || kitNames[currentKit] || "").trim();

      const pads = Array.from({ length: TOTAL_PADS }, (_, idx) => {
        const item = incoming[idx] || {};
        const label = sanitizePadLabel(item.label ?? item.name ?? item.customLabel, idx + 1);
        const vol = Number(item.volume);
        const pitchSemitones = item.pitchSemitones !== undefined
          ? clampSemitones(item.pitchSemitones)
          : rateToSemitones(item.pitch ?? 1.0);
        return {
          pad: idx + 1,
          padIndex: idx + 1,
          channel: sanitizeDrumChannel(item.channel, 10),
          note: Number.isFinite(Number(item.note)) ? Number(item.note) : DEFAULT_PAD_NOTES[idx],
          mini: idx >= 9,
          label,
          customLabel: sanitizePadLabel(item.customLabel ?? label, idx + 1),
          volume: Number.isFinite(vol) ? Math.max(0, Math.min(1.5, vol)) : 1.0,
          loop: Boolean(item.loop),
          loaded: Boolean(item.loaded),
          fileName: String(item.fileName || ""),
          sourceType: item.sourceType === "custom" ? "custom" : "empty",
          pitchSemitones,
          pitch: semitonesToRate(pitchSemitones)
        };
      });

      return {
        enabled: src.enabled !== undefined ? Boolean(src.enabled) : false,
        activeChannel: sanitizeDrumChannel(src.activeChannel, 10),
        currentKit,
        kitName: kitName ? sanitizeKitName(kitName, currentKit) : "",
        kitNames,
        pads
      };
    },

    applyDrumConfigToSty(sty, sxState) {
      if (!sty) return null;
      const norm = this.normalizeState(sxState);
      sty.samplingPadSX = norm;
      sty.drumNoteVolumes = sty.drumNoteVolumes && typeof sty.drumNoteVolumes === "object"
        ? { ...sty.drumNoteVolumes }
        : {};
      norm.pads.forEach((p) => {
        if (DRUM_CHANNELS.has(p.channel)) sty.drumNoteVolumes[p.note] = p.volume;
      });
      sty.meta = {
        ...(sty.meta || {}),
        sxKitId: norm.currentKit,
        sxKitName: norm.kitName || sanitizeKitName("", norm.currentKit),
        sxBound: true
      };
      return norm;
    },

    saveAndSync(runnerOrCreator, sxState) {
      const creator = runnerOrCreator?.creator || runnerOrCreator;
      const sty = creator?.sty || runnerOrCreator?.sty;
      const audio = creator?.audio || runnerOrCreator?.audio;
      const norm = this.normalizeState(sxState);

      if (creator) creator.samplingPadSXState = norm;
      if (creator?.samplingPadSX) {
        creator.samplingPadSX.enabled = norm.enabled;
        creator.samplingPadSX.activeChannel = sanitizeDrumChannel(
          creator.samplingPadSX.activeChannel,
          norm.activeChannel
        );
        creator.samplingPadSX.pads.forEach((p, i) => {
          const snap = norm.pads[i];
          if (!snap) return;
          p.channel = sanitizeDrumChannel(snap.channel, p.channel);
          p.note = snap.note;
          p.label = snap.label;
          p.customLabel = snap.customLabel;
          p.name = snap.label;
          p.volume = snap.volume;
          p.loop = snap.loop;
          p.pitchSemitones = snap.pitchSemitones;
          p.pitch = snap.pitch;
          p.sourceType = snap.sourceType || p.sourceType;
        });
      }

      this.applyDrumConfigToSty(sty, norm);
      try { sty?.syncToAudioEngine?.(audio); } catch (_) {}
      try { sty?.saveDraftToStorage?.(); } catch (_) {}
      return norm;
    }
  };
  window.MX1SxBridge = MX1SxBridge;

  class MX1SamplingPadSX {
    constructor(opts = {}) {
      this.audioEngine = opts.audioEngine || null;
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.isPlaying = typeof opts.isPlaying === "function" ? opts.isPlaying : () => false;
      this.getActiveStep = typeof opts.getActiveStep === "function" ? opts.getActiveStep : () => 0;
      this.onTogglePlay = typeof opts.onTogglePlay === "function" ? opts.onTogglePlay : null;
      this.onRecordPadHit = typeof opts.onRecordPadHit === "function" ? opts.onRecordPadHit : null;
      this.onPitchChange = typeof opts.onPitchChange === "function" ? opts.onPitchChange : null;

      this.enabled = false;
      this.modalOpen = false;
      this.recArmed = false;
      this.activeChannel = 10;
      this.currentKit = 1;
      this.selectedPad = 0;
      this.masterVolume = 0.95;
      this.statusMain = "PAD 01: LISTO";
      this.statusSub = "20 kits listos • Carga WAV/audio";
      this.db = null;
      this._outGain = null;
      this._outCtx = null;
      this._syncingMx1 = false;
      this._kitMeta = this._loadKitMeta();

      this.pads = Array.from({ length: TOTAL_PADS }, (_, i) => ({
        index: i,
        pad: i + 1,
        padIndex: i + 1,
        channel: 10,
        mini: i >= 9,
        note: DEFAULT_PAD_NOTES[i],
        name: `PAD ${i + 1}`,
        label: `PAD ${i + 1}`,
        customLabel: "",
        volume: 1.0,
        sourceType: "empty",
        buffer: null,
        rawArrayBuffer: null,
        fileName: "",
        loaded: false,
        loop: false,
        pitchSemitones: 0,
        pitch: 1.0,
        recordedInLoop: false,
        activeSources: []
      }));

      window.__mx1SamplingPadSX = this;
      this._initDB();
    }

    _loadKitMeta() {
      try {
        const raw = JSON.parse(window.localStorage?.getItem(SX_KITS_META_KEY) || "{}");
        return raw && typeof raw === "object" ? raw : {};
      } catch (_) {
        return {};
      }
    }

    _persistKitMeta() {
      try {
        window.localStorage?.setItem(SX_KITS_META_KEY, JSON.stringify(this._kitMeta));
      } catch (_) {}
    }

    _saveKitMeta(kitNum, hasAudio = null, name = null) {
      const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || 1));
      const prev = this._kitMeta[k] && typeof this._kitMeta[k] === "object" ? this._kitMeta[k] : {};
      const nextName = name !== null && name !== undefined
        ? (String(name).trim() ? sanitizeKitName(name, k) : "")
        : (prev.name ? sanitizeKitName(prev.name, k) : "");
      this._kitMeta[k] = {
        ...prev,
        name: nextName,
        hasAudio: hasAudio !== null ? Boolean(hasAudio) : Boolean(prev.hasAudio),
        updatedAt: Date.now()
      };
      this._persistKitMeta();
    }

    getCustomKitName(kitNum = this.currentKit) {
      const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || 1));
      return String(this._kitMeta?.[k]?.name || "").trim();
    }

    getKitName(kitNum = this.currentKit) {
      const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || 1));
      const custom = this.getCustomKitName(k);
      return custom ? sanitizeKitName(custom, k) : `KIT ${String(k).padStart(2, "0")}`;
    }

    renameKit(kitNum, newName) {
      const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || this.currentKit));
      const clean = String(newName ?? "").trim().slice(0, 28);
      this._saveKitMeta(k, null, clean);
      this.statusSub = clean
        ? `KIT ${String(k).padStart(2, "0")} RENOMBRADO: ${clean}`
        : `KIT ${String(k).padStart(2, "0")} RESTAURADO`;
      this._syncKitSelect();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
      return this.getKitName(k);
    }

    isDrumChannel(ch) {
      return DRUM_CHANNELS.has(Number(ch));
    }

    isEnabled(ch = null) {
      if (!this.enabled) return false;
      if (ch === null || ch === undefined) return true;
      return this.isDrumChannel(ch);
    }

    setEnabled(val, ch = 10, openModal = true) {
      this.enabled = Boolean(val);
      if (this.isDrumChannel(ch)) this.activeChannel = Number(ch);
      if (!this.enabled) {
        this.stopAll();
        this.closeModal();
      } else if (openModal) {
        this.openModal();
      }
      try {
        this.audioEngine?.setDrumSamplerMode?.(this.enabled, this.activeChannel);
      } catch (_) {}
      this._syncToMx1();
      this.onChange();
    }

    setActiveChannel(ch) {
      if (this.isDrumChannel(ch)) {
        this.activeChannel = Number(ch);
        this._updateLcd();
        this._syncToMx1();
      }
    }

    exportState() {
      const kitId = this.currentKit;
      const kitName = this.getCustomKitName(kitId);
      return MX1SxBridge.normalizeState({
        enabled: this.enabled,
        activeChannel: this.activeChannel,
        currentKit: kitId,
        kitName,
        kitNames: kitName ? { [kitId]: kitName } : {},
        pads: this.pads.map((p, i) => ({
          pad: i + 1,
          padIndex: i + 1,
          channel: sanitizeDrumChannel(p.channel, 10),
          note: p.note,
          mini: i >= 9,
          label: sanitizePadLabel(p.label ?? p.name, i + 1),
          customLabel: sanitizePadLabel(p.customLabel ?? p.label ?? p.name, i + 1),
          volume: p.volume,
          loop: p.loop,
          loaded: Boolean(p.buffer || p.loaded),
          fileName: p.fileName || "",
          sourceType: p.buffer || p.rawArrayBuffer ? "custom" : "empty",
          pitchSemitones: p.pitchSemitones,
          pitch: p.pitch
        }))
      });
    }

    async exportKitPackage(kitNum = this.currentKit) {
      const k = Math.max(1, Math.min(TOTAL_KITS, Number(kitNum) || 1));
      const allRows = await this.exportAllKitsRaw();
      const kitRows = allRows.filter((r) => Number(r?.kit) === k);

      const padsPayload = Array.from({ length: TOTAL_PADS }, (_, idx) => {
        const dbRow = kitRows.find((r) => Number(r?.padIndex) === idx);
        const livePad = k === this.currentKit ? this.pads[idx] : null;
        const rawBuf = dbRow?.rawArrayBuffer || livePad?.rawArrayBuffer || null;
        const pitchSemitones = clampSemitones(dbRow?.pitchSemitones ?? livePad?.pitchSemitones ?? 0);
        return {
          padIndex: idx,
          channel: sanitizeDrumChannel(dbRow?.channel ?? livePad?.channel, 10),
          note: Number.isFinite(Number(dbRow?.note ?? livePad?.note))
            ? Number(dbRow?.note ?? livePad?.note)
            : DEFAULT_PAD_NOTES[idx],
          name: sanitizePadLabel(dbRow?.name ?? livePad?.label ?? livePad?.name, idx + 1),
          fileName: String(dbRow?.fileName ?? livePad?.fileName ?? ""),
          volume: Number.isFinite(Number(dbRow?.volume ?? livePad?.volume))
            ? Number(dbRow?.volume ?? livePad?.volume)
            : 1.0,
          loop: Boolean(dbRow?.loop ?? livePad?.loop),
          pitchSemitones,
          pitch: semitonesToRate(pitchSemitones),
          audioBase64: rawBuf ? bytesToBase64(rawBuf) : null
        };
      });

      return {
        format: "mx1-sx-kit-v1",
        kitId: k,
        kitName: this.getCustomKitName(k),
        exportedAt: new Date().toISOString(),
        pads: padsPayload
      };
    }

    async importKitPackage(pkg, { targetKit = null, loadAfter = true } = {}) {
      if (!pkg || typeof pkg !== "object" || !Array.isArray(pkg.pads)) return 0;
      const destKit = Math.max(
        1,
        Math.min(TOTAL_KITS, Number(targetKit ?? pkg.kitId ?? this.currentKit) || 1)
      );
      const kitName = String(pkg.kitName || "").trim();
      if (kitName) {
        this._saveKitMeta(destKit, null, kitName);
      }

      const entries = pkg.pads.map((item, idx) => {
        const padIndex = Math.max(0, Math.min(TOTAL_PADS - 1, Number(item?.padIndex ?? idx) || 0));
        const rawArrayBuffer = item?.rawArrayBuffer || base64ToArrayBuffer(item?.audioBase64);
        return {
          kit: destKit,
          padIndex,
          channel: item?.channel,
          note: item?.note,
          name: item?.name ?? item?.label,
          fileName: item?.fileName,
          volume: item?.volume,
          loop: item?.loop,
          pitchSemitones: item?.pitchSemitones,
          rawArrayBuffer
        };
      });

      const written = await this.restoreKitsFromEntries(entries, {
        kitNames: kitName ? { [destKit]: kitName } : null,
        reloadCurrent: false
      });

      if (loadAfter && destKit === this.currentKit) {
        await this.loadKit(destKit);
      } else {
        this._syncKitSelect();
        this._updateLcd();
      }
      return written;
    }

    async exportAllKitsRaw() {
      const db = this.db || await openSxDB();
      if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return [];
      this.db = db;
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

    async restoreKitsFromEntries(entries = [], opts = {}) {
      if (!Array.isArray(entries) || !entries.length) return 0;
      const db = this.db || await openSxDB();
      if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return 0;
      this.db = db;

      const kitNames = opts?.kitNames && typeof opts.kitNames === "object" ? opts.kitNames : null;
      if (kitNames) {
        Object.entries(kitNames).forEach(([k, name]) => {
          const kitNum = Number(k);
          if (kitNum >= 1 && kitNum <= TOTAL_KITS && String(name || "").trim()) {
            this._saveKitMeta(kitNum, null, name);
          }
        });
      }

      const kitsWithAudio = new Set();
      const count = await new Promise((resolve) => {
        try {
          const tx = db.transaction(SX_STORE_PADS, "readwrite");
          const store = tx.objectStore(SX_STORE_PADS);
          let written = 0;
          for (const entry of entries) {
            const kit = Math.max(1, Math.min(TOTAL_KITS, Number(entry?.kit) || 1));
            const padIndex = Math.max(0, Math.min(TOTAL_PADS - 1, Number(entry?.padIndex) || 0));
            const pitchSemitones = clampSemitones(entry?.pitchSemitones ?? 0);
            const rec = {
              id: `${kit}-${padIndex}`,
              kit,
              padIndex,
              channel: sanitizeDrumChannel(entry?.channel, 10),
              note: Number.isFinite(Number(entry?.note)) ? Number(entry.note) : DEFAULT_PAD_NOTES[padIndex],
              name: sanitizePadLabel(entry?.name ?? entry?.label, padIndex + 1),
              fileName: String(entry?.fileName || ""),
              volume: Number.isFinite(Number(entry?.volume)) ? Number(entry.volume) : 1.0,
              sourceType: entry?.rawArrayBuffer ? "custom" : "empty",
              rawArrayBuffer: entry?.rawArrayBuffer || null,
              loop: Boolean(entry?.loop),
              pitchSemitones,
              pitch: semitonesToRate(pitchSemitones)
            };
            store.put(rec);
            written++;
            if (rec.rawArrayBuffer) kitsWithAudio.add(kit);
          }
          tx.oncomplete = () => resolve(written);
          tx.onerror = () => resolve(0);
        } catch (_) {
          resolve(0);
        }
      });

      kitsWithAudio.forEach((k) => this._saveKitMeta(k, true));
      if (opts?.reloadCurrent !== false) {
        await this.loadKit(this.currentKit);
      }
      return count;
    }

    applyState(rawState, { notify = false } = {}) {
      const norm = MX1SxBridge.normalizeState(rawState);
      if (norm.kitNames && typeof norm.kitNames === "object") {
        Object.entries(norm.kitNames).forEach(([k, name]) => {
          const kitNum = Number(k);
          if (kitNum >= 1 && kitNum <= TOTAL_KITS && String(name || "").trim()) {
            this._saveKitMeta(kitNum, null, name);
          }
        });
      }
      if (norm.currentKit && norm.kitName) {
        this._saveKitMeta(norm.currentKit, null, norm.kitName);
      }

      this.enabled = norm.enabled;
      this.activeChannel = norm.activeChannel;
      if (norm.currentKit) this.currentKit = norm.currentKit;

      this.pads.forEach((p, i) => {
        const snap = norm.pads[i];
        if (!snap) return;
        p.channel = sanitizeDrumChannel(snap.channel, p.channel);
        p.note = snap.note;
        p.mini = i >= 9;
        p.label = snap.label;
        p.customLabel = snap.customLabel;
        p.name = snap.label;
        p.volume = snap.volume;
        p.loop = snap.loop;
        p.pitchSemitones = snap.pitchSemitones;
        p.pitch = snap.pitch;
        p.fileName = snap.fileName || p.fileName;
        if (snap.sourceType === "custom" && (p.buffer || p.rawArrayBuffer)) {
          p.sourceType = "custom";
          p.loaded = true;
        } else if (!p.buffer && !p.rawArrayBuffer) {
          p.sourceType = "empty";
          p.loaded = false;
        }
      });

      if (this.modalOpen) {
        this._syncKitSelect();
        this._renderModalPads();
        this._updateLcd();
      }
      if (notify) this.onChange();
      return norm;
    }

    setPadPitchSemitones(padIdx, semitones) {
      const pad = this.pads[padIdx];
      if (!pad) return;
      const semi = clampSemitones(semitones);
      pad.pitchSemitones = semi;
      pad.pitch = semitonesToRate(semi);
      this._savePad(pad);
      this.onPitchChange?.(padIdx + 1, pad.note, semi);
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
    }

    renamePad(padIdx, newLabel) {
      const pad = this.pads[padIdx];
      if (!pad) return;
      const clean = sanitizePadLabel(newLabel, padIdx + 1);
      pad.label = clean;
      pad.customLabel = clean;
      pad.name = clean;
      this._savePad(pad);
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
    }

    setPadChannel(padIdx, ch) {
      const pad = this.pads[padIdx];
      if (!pad) return;
      pad.channel = sanitizeDrumChannel(ch, pad.channel);
      this._savePad(pad);
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
    }

    _syncToMx1() {
      if (this._syncingMx1) return;
      this._syncingMx1 = true;
      try {
        const state = this.exportState();
        window.__mx1SamplingPadSXState = state;
        const runner = window.mx1StyleCreatorRunner;
        const creator = runner?.creator || null;
        if (creator) {
          if (!this.onTogglePlay && typeof creator._handlePlayStopInsideCreator === "function") {
            this.onTogglePlay = () => creator._handlePlayStopInsideCreator();
          }
          if (!this.onRecordPadHit && typeof creator._recordSxPadHit === "function") {
            this.onRecordPadHit = (info) => creator._recordSxPadHit(info);
          }
          if (this.isPlaying === undefined || this.isPlaying.toString().includes("=> false")) {
            if (typeof creator._isPlayingNow === "function") this.isPlaying = () => creator._isPlayingNow();
          }
          if (this.getActiveStep === undefined || this.getActiveStep.toString().includes("=> 0")) {
            this.getActiveStep = () => (creator.activeStep >= 0 ? creator.activeStep : 0);
          }
          MX1SxBridge.saveAndSync(creator, state);
        } else if (runner?.sty) {
          MX1SxBridge.applyDrumConfigToSty(runner.sty, state);
        }
      } finally {
        this._syncingMx1 = false;
      }
    }

    _ensureOutputBus(ctx, destNode) {
      if (!ctx || !destNode) return null;
      if (this._outGain && this._outCtx === ctx) return this._outGain;
      const g = ctx.createGain();
      g.gain.setValueAtTime(this.masterVolume, ctx.currentTime);
      g.connect(destNode);
      this._outGain = g;
      this._outCtx = ctx;
      return g;
    }

    async _initDB() {
      const db = await openSxDB();
      if (!db) return;
      this.db = db;
      await this.loadKit(this.currentKit);
    }

    async loadKit(kit) {
      const kitNum = Math.max(1, Math.min(TOTAL_KITS, Number(kit) || 1));
      this.currentKit = kitNum;

      this.pads.forEach((p, i) => {
        this.stopPad(i);
        p.sourceType = "empty";
        p.label = `PAD ${i + 1}`;
        p.customLabel = "";
        p.name = p.label;
        p.note = DEFAULT_PAD_NOTES[i];
        p.buffer = null;
        p.rawArrayBuffer = null;
        p.loaded = false;
        p.fileName = "";
        p.loop = false;
        p.pitchSemitones = 0;
        p.pitch = 1.0;
        p.volume = 1.0;
        p.recordedInLoop = false;
      });

      const ctx = this.audioEngine?.ctx || null;
      const db = this.db || await openSxDB();
      if (db) {
        this.db = db;
        await new Promise((resolve) => {
          try {
            const tx = db.transaction(SX_STORE_PADS, "readonly");
            const req = tx.objectStore(SX_STORE_PADS).getAll();
            req.onsuccess = async () => {
              const allRows = Array.isArray(req.result) ? req.result : [];
              for (const row of allRows) {
                if (row?.rawArrayBuffer) {
                  this._saveKitMeta(row.kit, true);
                }
              }
              const items = allRows.filter((item) => Number(item.kit) === kitNum);
              for (const item of items) {
                const p = this.pads[item.padIndex];
                if (!p) continue;
                p.channel = sanitizeDrumChannel(item.channel, p.channel);
                if (Number.isFinite(Number(item.note))) p.note = Number(item.note);
                p.loop = Boolean(item.loop);
                p.pitchSemitones = item.pitchSemitones !== undefined
                  ? clampSemitones(item.pitchSemitones)
                  : rateToSemitones(item.pitch ?? 1.0);
                p.pitch = semitonesToRate(p.pitchSemitones);
                p.volume = Number.isFinite(Number(item.volume)) ? Number(item.volume) : 1.0;
                p.fileName = String(item.fileName || "");
                if (item.name) {
                  const clean = sanitizePadLabel(item.name, item.padIndex + 1);
                  p.name = clean;
                  p.label = clean;
                  p.customLabel = clean;
                }
                if (item.rawArrayBuffer) {
                  p.sourceType = "custom";
                  p.rawArrayBuffer = item.rawArrayBuffer;
                  p.loaded = true;
                  if (ctx) {
                    try {
                      const dec = await ctx.decodeAudioData(item.rawArrayBuffer.slice(0));
                      p.buffer = trimLeadingSilence(ctx, dec);
                    } catch (_) {}
                  }
                }
              }
              resolve();
            };
            req.onerror = () => resolve();
          } catch (_) {
            resolve();
          }
        });
      }

      this._syncKitSelect();
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
    }

    _savePad(pad) {
      const hasAudio = Boolean(pad.rawArrayBuffer || pad.buffer);
      this._saveKitMeta(this.currentKit, hasAudio);
      if (!this.db) return;
      try {
        const tx = this.db.transaction(SX_STORE_PADS, "readwrite");
        tx.objectStore(SX_STORE_PADS).put({
          id: `${this.currentKit}-${pad.index}`,
          kit: this.currentKit,
          padIndex: pad.index,
          channel: sanitizeDrumChannel(pad.channel, 10),
          note: Number.isFinite(Number(pad.note)) ? Number(pad.note) : DEFAULT_PAD_NOTES[pad.index],
          name: sanitizePadLabel(pad.label ?? pad.name, pad.index + 1),
          fileName: String(pad.fileName || ""),
          volume: pad.volume,
          sourceType: pad.rawArrayBuffer ? "custom" : "empty",
          rawArrayBuffer: pad.rawArrayBuffer || null,
          loop: pad.loop,
          pitchSemitones: clampSemitones(pad.pitchSemitones),
          pitch: semitonesToRate(pad.pitchSemitones)
        });
      } catch (_) {}
    }

    saveAllPadsToCurrentKit() {
      this.pads.forEach((p) => this._savePad(p));
      this.statusSub = `${this.getKitName(this.currentKit)} GUARDADO`;
      this._updateLcd();
      this._syncToMx1();
    }

    async loadCustomWavToPad(padIdx, file) {
      if (!file) return false;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return false;
      this.statusMain = "OPTIMIZANDO AUDIO...";
      this.statusSub = file.name;
      this._updateLcd();
      try {
        const ab = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab.slice(0));
        const clean = trimLeadingSilence(ctx, decoded);
        const pad = this.pads[padIdx];
        this.stopPad(padIdx);
        pad.sourceType = "custom";
        pad.fileName = file.name;
        pad.loaded = true;
        pad.buffer = clean;
        pad.rawArrayBuffer = ab;

        const baseName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
        const suggested = pad.customLabel || baseName || `PAD ${padIdx + 1}`;
        if (typeof window.prompt === "function") {
          const typed = window.prompt(
            `Nombre para PAD ${padIdx + 1} (se guarda en ${this.getKitName(this.currentKit)}):`,
            suggested
          );
          if (typed !== null) {
            const cleanName = sanitizePadLabel(typed, padIdx + 1);
            pad.name = cleanName;
            pad.label = cleanName;
            pad.customLabel = cleanName;
          }
        } else {
          pad.name = sanitizePadLabel(suggested, padIdx + 1);
          pad.label = pad.name;
          pad.customLabel = pad.name;
        }

        this._savePad(pad);
        this.statusMain = `PAD ${String(padIdx + 1).padStart(2, "0")}: ${pad.label}`;
        this.statusSub = `${this.getKitName(this.currentKit)} | WAV GUARDADO`;
        this._renderModalPads();
        this._updateLcd();
        this._syncToMx1();
        this.onChange();
        return true;
      } catch (_) {
        this.statusMain = "FORMATO NO SOPORTADO";
        this.statusSub = "Prueba con WAV, MP3 o M4A";
        this._updateLcd();
        return false;
      }
    }

    stopPad(idx) {
      const pad = this.pads[idx];
      if (!pad) return;
      pad.activeSources.forEach((s) => { try { s.stop(); } catch (_) {} });
      pad.activeSources = [];
    }

    stopAll() {
      this.pads.forEach((_, i) => this.stopPad(i));
      this.statusSub = "TODOS LOS PADS DETENIDOS";
      this._updateLcd();
    }

    triggerPad(idx, velocity = 115, destNode = null) {
      const pad = this.pads[idx];
      if (!pad) return false;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return false;

      this.selectedPad = idx;
      const ch = sanitizeDrumChannel(pad.channel, this.activeChannel);
      const runner = window.mx1StyleCreatorRunner;
      const creator = runner?.creator || null;
      const fx = creator?.getChannelFx?.(ch) || { volume: 1.0, cutTail: false };

      if (creator && creator.isChannelAudible && !creator.isChannelAudible(ch)) {
        this.statusSub = `CH${ch} MUTEADO`;
        this._updateLcd();
        return false;
      }

      if (pad.buffer) {
        if (pad.loop && pad.activeSources.length > 0) {
          this.stopPad(idx);
        } else {
          const targetDest = destNode || this.audioEngine?.drumsGain || this.audioEngine?.masterGain || ctx.destination;
          const bus = this._ensureOutputBus(ctx, targetDest);
          const src = ctx.createBufferSource();
          src.buffer = pad.buffer;
          src.loop = Boolean(pad.loop);
          src.playbackRate.value = semitonesToRate(pad.pitchSemitones);

          const velScale = Math.max(0.02, Math.min(1.5, ((Number(velocity) || 115) / 127) * (fx.volume ?? 1.0) * (pad.volume ?? 1.0)));
          const velGain = ctx.createGain();
          velGain.gain.value = velScale;

          src.connect(velGain);
          velGain.connect(bus);
          src.start(0);
          pad.activeSources.push(src);
          src.onended = () => {
            pad.activeSources = pad.activeSources.filter((x) => x !== src);
          };
        }
      }

      if (this.recArmed) {
        const recPayload = {
          padIndex: idx + 1,
          note: pad.note,
          velocity: velocity || 115,
          pitch: pad.pitchSemitones || 0
        };
        if (typeof this.onRecordPadHit === "function") {
          this.onRecordPadHit(recPayload);
        } else if (typeof creator?._recordSxPadHit === "function") {
          creator._recordSxPadHit(recPayload);
        }
        pad.recordedInLoop = true;
        const step = Number(this.getActiveStep?.() ?? creator?.activeStep ?? 0);
        this.statusSub = `● REC: PAD ${idx + 1} -> PASO ${Math.max(1, step + 1)}`;
      }

      this._flashVu();
      this._renderModalPads();
      this._updateLcd();
      return true;
    }

    playDrumNote(note, velocity = 100, channel = 10, destNode = null) {
      if (!this.isEnabled(channel)) return false;
      const n = Number(note);
      const idx = DEFAULT_PAD_NOTES.indexOf(n);
      const padIdx = idx >= 0 ? idx : this.selectedPad;
      return this.triggerPad(padIdx, velocity, destNode);
    }

    _flashVu() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const dots = modal.querySelectorAll(".sx-led-dot");
      dots.forEach((dot, i) => {
        setTimeout(() => dot.classList.add("on"), i * 15);
      });
      setTimeout(() => {
        dots.forEach((dot) => dot.classList.remove("on"));
      }, 180);
    }

    _syncKitSelect() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const sel = modal.querySelector("#sxKitSelect");
      if (!sel) return;
      sel.innerHTML = Array.from({ length: TOTAL_KITS }, (_, i) => {
        const k = i + 1;
        const custom = this.getCustomKitName(k);
        const title = custom ? `KIT ${String(k).padStart(2, "0")} • ${custom}` : `KIT ${String(k).padStart(2, "0")}`;
        const mark = this._kitMeta[k]?.hasAudio ? " ●" : "";
        return `<option value="${k}" ${k === this.currentKit ? "selected" : ""}>${escapeHtml(title)}${mark}</option>`;
      }).join("");
    }

    _renderModalPads() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const topRow = modal.querySelector("#sxTopPadsRow");
      const grid = modal.querySelector("#sxPadsGrid");
      if (!topRow || !grid) return;

      const renderPadCard = (pad, idx) => {
        const semi = clampSemitones(pad.pitchSemitones);
        const semiTxt = semi > 0 ? `+${semi}st` : `${semi}st`;
        return `
          <div class="sx-pad ${pad.mini ? "is-mini" : ""} ${idx === this.selectedPad ? "selected" : ""} ${pad.buffer ? "loaded" : ""} ${pad.loop ? "is-loop" : ""} ${pad.recordedInLoop ? "is-recorded" : ""}" data-sx-idx="${idx}">
            <div class="sx-pad-header">
              <span class="sx-pad-number">${String(idx + 1).padStart(2, "0")}</span>
              <span class="sx-pad-loop-tag">${pad.recordedInLoop ? "● LOOP" : `CH${pad.channel}`}</span>
            </div>
            <span class="sx-pad-label">${escapeHtml(pad.label || pad.name || `PAD ${idx + 1}`)}</span>
            <div class="sx-pad-led">${semiTxt}</div>
          </div>
        `;
      };

      topRow.innerHTML = this.pads.slice(9, 12).map((p, i) => renderPadCard(p, i + 9)).join("");
      grid.innerHTML = this.pads.slice(0, 9).map((p, i) => renderPadCard(p, i)).join("");

      const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
      modal.querySelectorAll(".sx-pad").forEach((padEl) => {
        const idx = Number(padEl.getAttribute("data-sx-idx"));
        const onHit = (e) => {
          e.preventDefault();
          this.triggerPad(idx, 118, this.audioEngine?.drumsGain);
          const freshEl = modal.querySelector(`.sx-pad[data-sx-idx="${idx}"]`);
          if (freshEl) {
            freshEl.classList.add("active");
            setTimeout(() => freshEl.classList.remove("active"), 85);
          }
        };
        if (isTouch) padEl.addEventListener("touchstart", onHit, { passive: false });
        else padEl.addEventListener("pointerdown", onHit);
      });
    }

    _updateLcd() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const pad = this.pads[this.selectedPad] || this.pads[0];
      const tipo = pad.buffer ? "WAV CARGADO" : "VACIO";
      const semi = clampSemitones(pad.pitchSemitones);
      const semiTxt = semi > 0 ? `+${semi} st` : `${semi} st`;
      const runner = window.mx1StyleCreatorRunner;
      const playing = Boolean(this.isPlaying?.() ?? runner?.creator?._isPlayingNow?.());

      const kitEl = modal.querySelector("#sxKitDisplay");
      const modeEl = modal.querySelector("#sxModeDisplay");
      const padEl = modal.querySelector("#sxPadInfoDisplay");
      const fileEl = modal.querySelector("#sxFileInfoDisplay");
      const pitchEl = modal.querySelector("#sxPitchCtrl");
      const pitchValEl = modal.querySelector("#sxPitchVal");
      const ch9Btn = modal.querySelector("#sxBtnCh9");
      const ch10Btn = modal.querySelector("#sxBtnCh10");
      const playBtn = modal.querySelector("#sxBtnStartStop");
      const recBtn = modal.querySelector("#sxBtnRecLoop");

      const customKit = this.getCustomKitName(this.currentKit);
      const kitTxt = customKit
        ? `KIT ${String(this.currentKit).padStart(2, "0")}: ${customKit}`
        : `KIT ${String(this.currentKit).padStart(2, "0")}/20`;

      if (kitEl) kitEl.textContent = `CH${pad.channel} • ${kitTxt}`;
      if (modeEl) modeEl.textContent = this.recArmed ? "● REC" : (pad.loop ? "LOOP" : tipo);
      if (padEl) padEl.textContent = `PAD ${String(this.selectedPad + 1).padStart(2, "0")}: ${pad.label || pad.name} (${semiTxt})`;
      if (fileEl) fileEl.textContent = this.statusSub || `${tipo} | VOL ${Math.round(pad.volume * 100)}%`;
      if (pitchEl) pitchEl.value = semi;
      if (pitchValEl) pitchValEl.textContent = semiTxt;
      if (ch9Btn) ch9Btn.textContent = pad.channel === 9 ? "✓ CH9" : "CH9";
      if (ch10Btn) ch10Btn.textContent = pad.channel === 10 ? "✓ CH10" : "CH10";
      if (playBtn) {
        playBtn.textContent = playing ? "■ STOP" : "▶ START";
        playBtn.classList.toggle("is-playing", playing);
      }
      if (recBtn) {
        recBtn.textContent = this.recArmed ? "● REC ON" : "○ REC LOOP";
        recBtn.classList.toggle("is-rec", this.recArmed);
      }
    }

    openModal() {
      let overlay = document.getElementById("sxModalOverlay");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "sxModalOverlay";
        overlay.className = "sx-modal-overlay";
        overlay.innerHTML = `
          <div class="sx-hardware-chassis">
            <div class="sx-modal-topbar">
              <span>MX1 PLUGIN • CH9 / CH10 BATERÍA (20 KITS)</span>
              <div class="sx-topbar-controls" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <button type="button" class="sx-hw-btn" id="sxBtnStartStop">▶ START</button>
                <button type="button" class="sx-hw-btn" id="sxBtnRecLoop">○ REC LOOP</button>
                <select id="sxKitSelect" class="sx-gallery-select"></select>
                <button type="button" class="sx-hw-btn" id="sxBtnRenameKit">RENAME KIT</button>
                <button type="button" class="sx-hw-btn" id="sxBtnSaveKit">SAVE KIT</button>
                <button type="button" class="sx-hw-btn sx-close-btn" id="sxBtnCloseModal">✕ CERRAR (ON)</button>
              </div>
            </div>
            <div class="sx-top-bumpers">
              <div class="sx-bumper"></div>
              <div class="sx-bumper"></div>
              <div class="sx-bumper"></div>
            </div>
            <div class="sx-top-pads-row" id="sxTopPadsRow"></div>
            <div class="sx-pads-grid" id="sxPadsGrid"></div>
            <div class="sx-control-panel">
              <div class="sx-knobs-section">
                <div class="sx-knob-group">
                  <span>MASTER</span>
                  <input type="range" id="sxMasterVol" min="0" max="1.2" step="0.01" value="${this.masterVolume}" class="sx-rotary-slider" />
                </div>
                <div class="sx-knob-group">
                  <span>PITCH <strong id="sxPitchVal">0 st</strong></span>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <button type="button" class="sx-hw-btn" id="sxBtnPitchDown">−</button>
                    <input type="range" id="sxPitchCtrl" min="-12" max="12" step="1" value="0" class="sx-rotary-slider" />
                    <button type="button" class="sx-hw-btn" id="sxBtnPitchUp">+</button>
                    <button type="button" class="sx-hw-btn" id="sxBtnPitchReset">0</button>
                  </div>
                </div>
                <div class="sx-vu-meter">
                  <div class="sx-led-dot"></div>
                  <div class="sx-led-dot"></div>
                  <div class="sx-led-dot"></div>
                  <div class="sx-led-dot peak"></div>
                </div>
              </div>
              <div class="sx-lcd-section">
                <div class="sx-brand-logo">SAMPLING PAD SX</div>
                <div class="sx-lcd-screen">
                  <div class="sx-lcd-top-bar">
                    <span id="sxKitDisplay">CH10 • KIT 01/20</span>
                    <span id="sxModeDisplay">ZERO-LAT</span>
                  </div>
                  <div class="sx-lcd-main-text" id="sxPadInfoDisplay">PAD 01: PAD 1 (0 st)</div>
                  <div class="sx-lcd-sub-text" id="sxFileInfoDisplay">20 kits listos • Carga WAV/audio</div>
                </div>
                <div class="sx-lcd-soft-buttons">
                  <button type="button" class="sx-hw-btn" id="sxBtnLoadAudio">LOAD</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnRenamePad">RENAME</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnCh9">CH9</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnCh10">CH10</button>
                </div>
              </div>
              <div class="sx-nav-section">
                <div class="sx-nav-row">
                  <button type="button" class="sx-hw-btn" id="sxBtnPrevPad">◄ PAD</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnNextPad">PAD ►</button>
                </div>
                <div class="sx-nav-row">
                  <button type="button" class="sx-hw-btn" id="sxBtnLoop">LOOP</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnStopAll">STOP</button>
                </div>
                <div class="sx-nav-row">
                  <button type="button" class="sx-hw-btn" id="sxBtnKitDown">KIT-</button>
                  <button type="button" class="sx-hw-btn" id="sxBtnKitUp">KIT+</button>
                </div>
                <button type="button" class="sx-hw-btn" id="sxBtnClear">CLEAR</button>
              </div>
            </div>
          </div>
          <input type="file" id="sxAudioFileInput" accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.aiff,.caf,.webm" hidden />
        `;
        document.body.appendChild(overlay);
        this._bindModalEvents(overlay);
      }

      this.modalOpen = true;
      overlay.classList.add("open");
      this._syncKitSelect();
      this._renderModalPads();
      this._updateLcd();
    }

    closeModal() {
      const overlay = document.getElementById("sxModalOverlay");
      this.modalOpen = false;
      if (overlay) overlay.classList.remove("open");
      this._syncToMx1();
    }

    _bindModalEvents(overlay) {
      overlay.querySelector("#sxBtnCloseModal")?.addEventListener("click", () => this.closeModal());

      overlay.querySelector("#sxBtnStartStop")?.addEventListener("click", () => {
        const creator = window.mx1StyleCreatorRunner?.creator;
        if (typeof this.onTogglePlay === "function") this.onTogglePlay();
        else if (typeof creator?._handlePlayStopInsideCreator === "function") creator._handlePlayStopInsideCreator();
        this._updateLcd();
      });

      overlay.querySelector("#sxBtnRecLoop")?.addEventListener("click", () => {
        this.recArmed = !this.recArmed;
        this.statusSub = this.recArmed
          ? "● REC ACTIVO: golpea un pad para grabar en el compás"
          : "REC DESACTIVADO";
        this._updateLcd();
      });

      overlay.querySelector("#sxKitSelect")?.addEventListener("change", (e) => {
        this.loadKit(Number(e.target.value) || 1);
      });

      overlay.querySelector("#sxBtnRenameKit")?.addEventListener("click", () => {
        if (typeof window.prompt !== "function") return;
        const current = this.getCustomKitName(this.currentKit);
        const typed = window.prompt(
          `Nuevo nombre para KIT ${String(this.currentKit).padStart(2, "0")} (vacío para quitar):`,
          current
        );
        if (typed !== null) this.renameKit(this.currentKit, typed);
      });

      overlay.querySelector("#sxBtnSaveKit")?.addEventListener("click", () => {
        this.saveAllPadsToCurrentKit();
      });

      const fileInput = overlay.querySelector("#sxAudioFileInput");
      overlay.querySelector("#sxBtnLoadAudio")?.addEventListener("click", () => fileInput?.click());
      fileInput?.addEventListener("change", async (e) => {
        const f = e.target.files?.[0];
        if (f) await this.loadCustomWavToPad(this.selectedPad, f);
        e.target.value = "";
      });

      overlay.querySelector("#sxBtnRenamePad")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        if (!pad || typeof window.prompt !== "function") return;
        const typed = window.prompt(`Nuevo nombre para PAD ${this.selectedPad + 1}:`, pad.label || pad.name);
        if (typed !== null) this.renamePad(this.selectedPad, typed);
      });

      overlay.querySelector("#sxBtnCh9")?.addEventListener("click", () => this.setPadChannel(this.selectedPad, 9));
      overlay.querySelector("#sxBtnCh10")?.addEventListener("click", () => this.setPadChannel(this.selectedPad, 10));

      overlay.querySelector("#sxBtnLoop")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        pad.loop = !pad.loop;
        this._savePad(pad);
        this._renderModalPads();
        this._updateLcd();
        this._syncToMx1();
        this.onChange();
      });

      overlay.querySelector("#sxBtnStopAll")?.addEventListener("click", () => this.stopAll());

      overlay.querySelector("#sxBtnClear")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        this.stopPad(this.selectedPad);
        pad.buffer = null;
        pad.rawArrayBuffer = null;
        pad.sourceType = "empty";
        pad.label = `PAD ${this.selectedPad + 1}`;
        pad.customLabel = "";
        pad.name = pad.label;
        pad.fileName = "";
        pad.loaded = false;
        pad.loop = false;
        pad.pitchSemitones = 0;
        pad.pitch = 1.0;
        pad.recordedInLoop = false;
        this._savePad(pad);
        this._renderModalPads();
        this._updateLcd();
        this._syncToMx1();
        this.onChange();
      });

      overlay.querySelector("#sxBtnPrevPad")?.addEventListener("click", () => {
        this.selectedPad = (this.selectedPad - 1 + TOTAL_PADS) % TOTAL_PADS;
        this._renderModalPads();
        this._updateLcd();
      });

      overlay.querySelector("#sxBtnNextPad")?.addEventListener("click", () => {
        this.selectedPad = (this.selectedPad + 1) % TOTAL_PADS;
        this._renderModalPads();
        this._updateLcd();
      });

      overlay.querySelector("#sxBtnKitDown")?.addEventListener("click", () => {
        this.loadKit(this.currentKit <= 1 ? TOTAL_KITS : this.currentKit - 1);
      });

      overlay.querySelector("#sxBtnKitUp")?.addEventListener("click", () => {
        this.loadKit(this.currentKit >= TOTAL_KITS ? 1 : this.currentKit + 1);
      });

      overlay.querySelector("#sxMasterVol")?.addEventListener("input", (e) => {
        this.masterVolume = Number(e.target.value) || 0;
        if (this._outGain && this.audioEngine?.ctx) {
          this._outGain.gain.setValueAtTime(this.masterVolume, this.audioEngine.ctx.currentTime);
        }
      });

      overlay.querySelector("#sxPitchCtrl")?.addEventListener("input", (e) => {
        this.setPadPitchSemitones(this.selectedPad, Number(e.target.value));
      });
      overlay.querySelector("#sxBtnPitchDown")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        this.setPadPitchSemitones(this.selectedPad, (pad?.pitchSemitones || 0) - 1);
      });
      overlay.querySelector("#sxBtnPitchUp")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        this.setPadPitchSemitones(this.selectedPad, (pad?.pitchSemitones || 0) + 1);
      });
      overlay.querySelector("#sxBtnPitchReset")?.addEventListener("click", () => {
        this.setPadPitchSemitones(this.selectedPad, 0);
      });
    }
  }

  window.MX1SamplingPadSX = MX1SamplingPadSX;
})();
