(function () {
  "use strict";

  const TOTAL_PADS = 12;
  const DRUM_CHANNELS = new Set([9, 10]);
  const DEFAULT_PAD_NOTES = [36, 38, 42, 40, 39, 46, 45, 47, 56, 37, 51, 49];
  const DEFAULT_PAD_MAP = [
    "s20_kick", "s20_snare", "s20_hh_cl",
    "s20_rim", "s20_clap", "s20_hh_op",
    "s20_tom_lo", "s20_tom_hi", "s20_cowbell",
    "s20_conga", "s20_timbale", "s20_crash"
  ];

  function sanitizeDrumChannel(ch, fallback = 10) {
    const n = Number(ch);
    return DRUM_CHANNELS.has(n) ? n : fallback;
  }

  function sanitizePadLabel(raw, padNum) {
    const clean = String(raw ?? "").trim().slice(0, 24);
    return clean || `PAD ${padNum}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function makeNoise(ctx, durationSec) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  async function buildSPD20StyleGallery(sampleRate) {
    const sr = sampleRate || 44100;
    const presets = [
      {
        id: "s20_kick", name: "S20 KICK PUNCH", dur: 0.42,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const click = ctx.createOscillator();
          const g = ctx.createGain();
          const cg = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(160, 0);
          osc.frequency.exponentialRampToValueAtTime(42, 0.16);
          g.gain.setValueAtTime(0.95, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.4);
          click.type = "triangle";
          click.frequency.setValueAtTime(1400, 0);
          click.frequency.exponentialRampToValueAtTime(120, 0.025);
          cg.gain.setValueAtTime(0.45, 0);
          cg.gain.exponentialRampToValueAtTime(0.001, 0.025);
          osc.connect(g); g.connect(out);
          click.connect(cg); cg.connect(out);
          osc.start(0); osc.stop(0.41);
          click.start(0); click.stop(0.03);
        }
      },
      {
        id: "s20_snare", name: "S20 SNARE DRY", dur: 0.26,
        render: (ctx, out) => {
          const noise = makeNoise(ctx, 0.26);
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass"; bp.frequency.value = 2100; bp.Q.value = 0.9;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.75, 0);
          ng.gain.exponentialRampToValueAtTime(0.001, 0.23);
          noise.connect(bp); bp.connect(ng); ng.connect(out);
          noise.start(0);
          const body = ctx.createOscillator();
          const bg = ctx.createGain();
          body.type = "triangle";
          body.frequency.setValueAtTime(220, 0);
          body.frequency.exponentialRampToValueAtTime(105, 0.08);
          bg.gain.setValueAtTime(0.55, 0);
          bg.gain.exponentialRampToValueAtTime(0.001, 0.09);
          body.connect(bg); bg.connect(out);
          body.start(0); body.stop(0.1);
        }
      },
      {
        id: "s20_hh_cl", name: "S20 HAT CLOSED", dur: 0.11,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.11);
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass"; hp.frequency.value = 7200;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.45, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.075);
          n.connect(hp); hp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_rim", name: "S20 RIMSHOT", dur: 0.12,
        render: (ctx, out) => {
          const o1 = ctx.createOscillator();
          const o2 = ctx.createOscillator();
          const g = ctx.createGain();
          o1.type = "square"; o2.type = "triangle";
          o1.frequency.setValueAtTime(620, 0);
          o1.frequency.exponentialRampToValueAtTime(240, 0.045);
          o2.frequency.setValueAtTime(1250, 0);
          o2.frequency.exponentialRampToValueAtTime(420, 0.035);
          g.gain.setValueAtTime(0.5, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.09);
          o1.connect(g); o2.connect(g); g.connect(out);
          o1.start(0); o2.start(0); o1.stop(0.1); o2.stop(0.1);
        }
      },
      {
        id: "s20_clap", name: "S20 HAND CLAP", dur: 0.24,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.24);
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass"; bp.frequency.value = 1650; bp.Q.value = 1.4;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.01, 0);
          [0, 0.012, 0.024].forEach((t) => {
            g.gain.setValueAtTime(0.7, t);
            g.gain.exponentialRampToValueAtTime(0.08, t + 0.01);
          });
          g.gain.exponentialRampToValueAtTime(0.001, 0.22);
          n.connect(bp); bp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_hh_op", name: "S20 HAT OPEN", dur: 0.42,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.42);
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass"; hp.frequency.value = 6000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.42, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.39);
          n.connect(hp); hp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_tom_lo", name: "S20 TOM LOW", dur: 0.34,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(118, 0);
          osc.frequency.exponentialRampToValueAtTime(52, 0.26);
          g.gain.setValueAtTime(0.78, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.32);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.33);
        }
      },
      {
        id: "s20_tom_hi", name: "S20 TOM HIGH", dur: 0.26,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(215, 0);
          osc.frequency.exponentialRampToValueAtTime(102, 0.19);
          g.gain.setValueAtTime(0.7, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.24);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.25);
        }
      },
      {
        id: "s20_cowbell", name: "S20 COWBELL", dur: 0.24,
        render: (ctx, out) => {
          const o1 = ctx.createOscillator();
          const o2 = ctx.createOscillator();
          const bp = ctx.createBiquadFilter();
          const g = ctx.createGain();
          o1.type = "square"; o2.type = "square";
          o1.frequency.value = 545; o2.frequency.value = 815;
          bp.type = "bandpass"; bp.frequency.value = 720; bp.Q.value = 2.0;
          g.gain.setValueAtTime(0.45, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.22);
          o1.connect(bp); o2.connect(bp); bp.connect(g); g.connect(out);
          o1.start(0); o2.start(0); o1.stop(0.23); o2.stop(0.23);
        }
      },
      {
        id: "s20_conga", name: "S20 CONGA OPEN", dur: 0.3,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(290, 0);
          osc.frequency.exponentialRampToValueAtTime(175, 0.16);
          g.gain.setValueAtTime(0.68, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.28);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.29);
        }
      },
      {
        id: "s20_timbale", name: "S20 TIMBALE", dur: 0.22,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(390, 0);
          osc.frequency.exponentialRampToValueAtTime(230, 0.14);
          g.gain.setValueAtTime(0.6, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.2);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.21);
        }
      },
      {
        id: "s20_crash", name: "S20 CRASH", dur: 0.65,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.65);
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass"; hp.frequency.value = 3400;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.45, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.62);
          n.connect(hp); hp.connect(g); g.connect(out);
          n.start(0);
        }
      }
    ];

    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return presets.map((p) => ({ id: p.id, name: p.name, buffer: null }));

    return Promise.all(presets.map(async (p) => {
      try {
        const off = new OfflineCtx(1, Math.floor(sr * p.dur), sr);
        p.render(off, off.destination);
        const buffer = await off.startRendering();
        return { id: p.id, name: p.name, buffer };
      } catch (_) {
        return { id: p.id, name: p.name, buffer: null };
      }
    }));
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

  const MX1SxBridge = window.MX1SxBridge || {
    normalizeState(raw) {
      const src = raw && typeof raw === "object" ? raw : {};
      const incoming = Array.isArray(src.pads) ? src.pads : [];
      const pads = Array.from({ length: TOTAL_PADS }, (_, idx) => {
        const item = incoming[idx] || {};
        const label = sanitizePadLabel(item.label ?? item.name ?? item.customLabel, idx + 1);
        const vol = Number(item.volume);
        return {
          pad: idx + 1,
          channel: sanitizeDrumChannel(item.channel, 10),
          note: Number.isFinite(Number(item.note)) ? Number(item.note) : DEFAULT_PAD_NOTES[idx],
          mini: idx >= 9,
          label,
          customLabel: sanitizePadLabel(item.customLabel ?? label, idx + 1),
          volume: Number.isFinite(vol) ? Math.max(0, Math.min(1.5, vol)) : 1.0,
          loop: Boolean(item.loop),
          loaded: Boolean(item.loaded),
          fileName: String(item.fileName || ""),
          sampleId: item.sampleId || DEFAULT_PAD_MAP[idx],
          sourceType: item.sourceType || "gallery",
          pitch: Number.isFinite(Number(item.pitch)) ? Math.max(0.5, Math.min(1.5, Number(item.pitch))) : 1.0
        };
      });
      return {
        enabled: src.enabled !== undefined ? Boolean(src.enabled) : false,
        activeChannel: sanitizeDrumChannel(src.activeChannel, 10),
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
          p.pitch = snap.pitch;
          p.sampleId = snap.sampleId || p.sampleId;
          p.sourceType = snap.sourceType || p.sourceType;
        });
      }
      this.applyDrumConfigToSty(sty, norm);
      try { sty?.syncToAudioEngine?.(audio); } catch (_) {}
      try { sty?.saveDraftToStorage?.(); } catch (_) {}
      try { creator?._persistNow?.(); } catch (_) {}
      return norm;
    }
  };
  window.MX1SxBridge = MX1SxBridge;

  class MX1SamplingPadSX {
    constructor(opts = {}) {
      this.audioEngine = opts.audioEngine || null;
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.enabled = false;
      this.modalOpen = false;
      this.activeChannel = 10;
      this.currentKit = 1;
      this.selectedPad = 0;
      this.masterVolume = 0.95;
      this.statusMain = "PAD 01: LISTO";
      this.statusSub = "Galería estilo SPD-20 lista";
      this.gallery = [];
      this.db = null;
      this._galleryReady = null;
      this._outGain = null;
      this._outCtx = null;

      this.pads = Array.from({ length: TOTAL_PADS }, (_, i) => ({
        index: i,
        pad: i + 1,
        channel: 10,
        mini: i >= 9, // Solo ergonomía/diseño: misma función que los demás pads
        note: DEFAULT_PAD_NOTES[i],
        name: `PAD ${i + 1}`,
        label: `PAD ${i + 1}`,
        customLabel: "",
        volume: 1.0,
        sourceType: "gallery",
        sampleId: DEFAULT_PAD_MAP[i],
        buffer: null,
        rawArrayBuffer: null,
        fileName: "",
        loaded: false,
        loop: false,
        pitch: 1.0,
        activeSources: []
      }));

      this._initDB();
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
      } else {
        this._ensureGallery(true).then(() => {
          if (this.modalOpen) this._syncGallerySelect();
        });
        if (openModal) this.openModal();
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
      return MX1SxBridge.normalizeState({
        enabled: this.enabled,
        activeChannel: this.activeChannel,
        pads: this.pads.map((p, i) => ({
          pad: i + 1,
          channel: sanitizeDrumChannel(p.channel, 10),
          note: p.note,
          mini: i >= 9,
          label: sanitizePadLabel(p.label ?? p.name, i + 1),
          customLabel: sanitizePadLabel(p.customLabel ?? p.label ?? p.name, i + 1),
          volume: p.volume,
          loop: p.loop,
          loaded: Boolean(p.buffer || p.loaded),
          fileName: p.fileName || "",
          sampleId: p.sampleId,
          sourceType: p.sourceType,
          pitch: p.pitch
        }))
      });
    }

    applyState(rawState, { notify = false } = {}) {
      const norm = MX1SxBridge.normalizeState(rawState);
      this.enabled = norm.enabled;
      this.activeChannel = norm.activeChannel;
      this.pads.forEach((p, i) => {
        const snap = norm.pads[i];
        if (!snap) return;
        p.channel = sanitizeDrumChannel(snap.channel, 10);
        p.note = snap.note;
        p.mini = i >= 9;
        p.label = snap.label;
        p.customLabel = snap.customLabel;
        p.name = snap.label;
        p.volume = snap.volume;
        p.loop = snap.loop;
        p.pitch = snap.pitch;
        p.fileName = snap.fileName || p.fileName;
        if (snap.sampleId) p.sampleId = snap.sampleId;
        if (snap.sourceType) p.sourceType = snap.sourceType;
      });
      if (this.modalOpen) {
        this._syncGallerySelect();
        this._renderModalPads();
        this._updateLcd();
      }
      if (notify) this.onChange();
      return norm;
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
      const state = this.exportState();
      window.__mx1SamplingPadSXState = state;
      const runner = window.mx1StyleCreatorRunner;
      if (runner?.creator) {
        MX1SxBridge.saveAndSync(runner.creator, state);
      } else if (runner?.sty) {
        MX1SxBridge.applyDrumConfigToSty(runner.sty, state);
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

    async _ensureGallery(resumeCtx = false) {
      const ctx = this.audioEngine?.ensureContext?.(resumeCtx);
      const sr = ctx?.sampleRate || 44100;
      if (!this._galleryReady) {
        this._galleryReady = buildSPD20StyleGallery(sr).then((items) => {
          this.gallery = items;
          this.pads.forEach((pad, idx) => {
            if (pad.sourceType === "gallery" && !pad.buffer) {
              const found = items.find((s) => s.id === pad.sampleId) || items[0];
              if (found) {
                pad.buffer = found.buffer;
                if (!pad.customLabel) {
                  pad.name = `PAD ${idx + 1}`;
                  pad.label = `PAD ${idx + 1}`;
                }
              }
            }
          });
          return items;
        }).catch(() => []);
      }
      return this._galleryReady;
    }

    _initDB() {
      if (!window.indexedDB) return;
      try {
        const req = indexedDB.open("SamplingPadSX_SPD20Synth_DB", 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains("pads")) db.createObjectStore("pads", { keyPath: "id" });
        };
        req.onsuccess = async (e) => {
          this.db = e.target.result;
          await this._ensureGallery(false);
          await this.loadKit(this.currentKit);
        };
        req.onerror = () => {
          this.db = null;
        };
      } catch (_) {
        this.db = null;
      }
    }

    async loadKit(kit) {
      this.currentKit = Number(kit) || 1;
      await this._ensureGallery(false);
      this.pads.forEach((p, i) => {
        this.stopPad(i);
        const sample = this.gallery.find((s) => s.id === DEFAULT_PAD_MAP[i]) || this.gallery[0];
        p.sourceType = sample ? "gallery" : "empty";
        p.sampleId = sample ? sample.id : null;
        p.label = p.customLabel || `PAD ${i + 1}`;
        p.name = p.label;
        p.buffer = sample ? sample.buffer : null;
        p.rawArrayBuffer = null;
        p.loaded = false;
        p.fileName = "";
        p.loop = false;
        p.pitch = 1.0;
        p.volume = 1.0;
      });

      const ctx = this.audioEngine?.ctx || null;
      if (this.db && ctx) {
        await new Promise((resolve) => {
          try {
            const tx = this.db.transaction("pads", "readonly");
            const req = tx.objectStore("pads").getAll();
            req.onsuccess = async () => {
              const items = (req.result || []).filter((item) => item.kit === this.currentKit);
              for (const item of items) {
                const p = this.pads[item.padIndex];
                if (!p) continue;
                p.channel = sanitizeDrumChannel(item.channel, p.channel);
                p.loop = Boolean(item.loop);
                p.pitch = Number(item.pitch) || 1.0;
                p.volume = Number.isFinite(Number(item.volume)) ? Number(item.volume) : 1.0;
                p.sourceType = item.sourceType || "gallery";
                p.sampleId = item.sampleId || null;
                if (item.name) {
                  const clean = sanitizePadLabel(item.name, item.padIndex + 1);
                  p.name = clean;
                  p.label = clean;
                  p.customLabel = clean;
                }
                if (item.sourceType === "custom" && item.rawArrayBuffer) {
                  try {
                    const dec = await ctx.decodeAudioData(item.rawArrayBuffer.slice(0));
                    p.buffer = trimLeadingSilence(ctx, dec);
                    p.rawArrayBuffer = item.rawArrayBuffer;
                    p.loaded = true;
                  } catch (_) {}
                } else if (item.sourceType === "gallery") {
                  const s = this.gallery.find((x) => x.id === item.sampleId);
                  if (s) p.buffer = s.buffer;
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
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
    }

    _savePad(pad) {
      if (!this.db) return;
      try {
        const tx = this.db.transaction("pads", "readwrite");
        tx.objectStore("pads").put({
          id: `${this.currentKit}-${pad.index}`,
          kit: this.currentKit,
          padIndex: pad.index,
          channel: sanitizeDrumChannel(pad.channel, 10),
          name: sanitizePadLabel(pad.label ?? pad.name, pad.index + 1),
          volume: pad.volume,
          sourceType: pad.sourceType,
          sampleId: pad.sampleId,
          rawArrayBuffer: pad.sourceType === "custom" ? pad.rawArrayBuffer : null,
          loop: pad.loop,
          pitch: pad.pitch
        });
      } catch (_) {}
    }

    async applyGallerySample(padIdx, sampleId) {
      await this._ensureGallery(true);
      const sample = this.gallery.find((s) => s.id === sampleId) || this.gallery[0];
      if (!sample) return;
      const pad = this.pads[padIdx];
      this.stopPad(padIdx);
      pad.sourceType = "gallery";
      pad.sampleId = sample.id;
      pad.buffer = sample.buffer;
      pad.rawArrayBuffer = null;
      pad.loaded = false;
      this._savePad(pad);
      this._renderModalPads();
      this._updateLcd();
      this._syncToMx1();
      this.onChange();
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
          const typed = window.prompt(`Nombre para PAD ${padIdx + 1} (se guarda en MX1):`, suggested);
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
        this.statusSub = "PHONE AUDIO | WAV CARGADO";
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
          src.playbackRate.value = Number(pad.pitch) || 1.0;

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
        setTimeout(() => dot.classList.remove("on"), 140);
      });
    }

    _syncGallerySelect() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const sel = modal.querySelector("#sxGallerySelect");
      if (!sel || !this.gallery.length) return;
      const pad = this.pads[this.selectedPad] || this.pads[0];
      sel.innerHTML = this.gallery.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === pad.sampleId ? "selected" : ""}>${escapeHtml(g.name)}</option>`).join("");
    }

    _renderModalPads() {
      const modal = document.getElementById("sxModalOverlay");
      if (!modal) return;
      const topRow = modal.querySelector("#sxTopPadsRow");
      const grid = modal.querySelector("#sxPadsGrid");
      if (!topRow || !grid) return;

      const renderPadCard = (pad, idx) => `
        <div class="sx-pad ${pad.mini ? "is-mini" : ""} ${idx === this.selectedPad ? "selected" : ""} ${pad.buffer ? "loaded" : ""} ${pad.loop ? "is-loop" : ""}" data-sx-idx="${idx}">
          <div class="sx-pad-header">
            <span class="sx-pad-number">${String(idx + 1).padStart(2, "0")}</span>
            <span class="sx-pad-loop-tag">CH${pad.channel}</span>
          </div>
          <span class="sx-pad-label">${escapeHtml(pad.label || pad.name || `PAD ${idx + 1}`)}</span>
          <div class="sx-pad-led"></div>
        </div>
      `;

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
      const tipo = pad.sourceType === "custom" ? "PHONE AUDIO" : (pad.buffer ? "SPD20 SYNTH" : "VACIO");
      const kitEl = modal.querySelector("#sxKitDisplay");
      const modeEl = modal.querySelector("#sxModeDisplay");
      const padEl = modal.querySelector("#sxPadInfoDisplay");
      const fileEl = modal.querySelector("#sxFileInfoDisplay");
      const pitchEl = modal.querySelector("#sxPitchCtrl");
      const selEl = modal.querySelector("#sxGallerySelect");
      const ch9Btn = modal.querySelector("#sxBtnCh9");
      const ch10Btn = modal.querySelector("#sxBtnCh10");

      if (kitEl) kitEl.textContent = `CH${pad.channel} • KIT ${String(this.currentKit).padStart(2, "0")}`;
      if (modeEl) modeEl.textContent = pad.loop ? "LOOP" : tipo;
      if (padEl) padEl.textContent = `PAD ${String(this.selectedPad + 1).padStart(2, "0")}: ${escapeHtml(pad.label || pad.name)}`;
      if (fileEl) fileEl.textContent = this.statusSub || `${tipo} | VOL ${Math.round(pad.volume * 100)}%`;
      if (pitchEl) pitchEl.value = pad.pitch;
      if (selEl && pad.sampleId && selEl.querySelector(`option[value="${pad.sampleId}"]`)) selEl.value = pad.sampleId;
      if (ch9Btn) ch9Btn.textContent = pad.channel === 9 ? "✓ CH9" : "CH9";
      if (ch10Btn) ch10Btn.textContent = pad.channel === 10 ? "✓ CH10" : "CH10";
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
              <span>MX1 PLUGIN • CH9 / CH10 BATERÍA</span>
              <button type="button" class="sx-hw-btn sx-close-btn" id="sxBtnCloseModal">✕ CERRAR (ON)</button>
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
                  <span>PITCH</span>
                  <input type="range" id="sxPitchCtrl" min="0.5" max="1.5" step="0.01" value="1.0" class="sx-rotary-slider" />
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
                    <span id="sxKitDisplay">CH10 • KIT 01</span>
                    <span id="sxModeDisplay">ZERO-LAT</span>
                  </div>
                  <div class="sx-lcd-main-text" id="sxPadInfoDisplay">PAD 01: PAD 1</div>
                  <div class="sx-lcd-sub-text" id="sxFileInfoDisplay">Galería estilo SPD-20 lista</div>
                </div>
                <div class="sx-gallery-row">
                  <button type="button" class="sx-hw-btn" id="sxBtnPrevSound">◄ SND</button>
                  <select id="sxGallerySelect" class="sx-gallery-select"></select>
                  <button type="button" class="sx-hw-btn" id="sxBtnNextSound">SND ►</button>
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
      this._ensureGallery(true).then(() => {
        this._syncGallerySelect();
        this._renderModalPads();
        this._updateLcd();
      });
    }

    closeModal() {
      const overlay = document.getElementById("sxModalOverlay");
      this.modalOpen = false;
      if (overlay) overlay.classList.remove("open");
      this._syncToMx1();
    }

    _bindModalEvents(overlay) {
      overlay.querySelector("#sxBtnCloseModal")?.addEventListener("click", () => this.closeModal());

      overlay.querySelector("#sxGallerySelect")?.addEventListener("change", async (e) => {
        await this.applyGallerySample(this.selectedPad, e.target.value);
        this.triggerPad(this.selectedPad, 115, this.audioEngine?.drumsGain);
      });

      const stepSound = async (delta) => {
        await this._ensureGallery(true);
        if (!this.gallery.length) return;
        const pad = this.pads[this.selectedPad];
        const cur = this.gallery.findIndex((s) => s.id === pad.sampleId);
        const next = ((cur >= 0 ? cur : 0) + delta + this.gallery.length) % this.gallery.length;
        await this.applyGallerySample(this.selectedPad, this.gallery[next].id);
        this.triggerPad(this.selectedPad, 115, this.audioEngine?.drumsGain);
      };

      overlay.querySelector("#sxBtnPrevSound")?.addEventListener("click", () => stepSound(-1));
      overlay.querySelector("#sxBtnNextSound")?.addEventListener("click", () => stepSound(1));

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
        pad.pitch = 1.0;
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
        this.loadKit(this.currentKit <= 1 ? 10 : this.currentKit - 1);
      });

      overlay.querySelector("#sxBtnKitUp")?.addEventListener("click", () => {
        this.loadKit(this.currentKit >= 10 ? 1 : this.currentKit + 1);
      });

      overlay.querySelector("#sxMasterVol")?.addEventListener("input", (e) => {
        this.masterVolume = Number(e.target.value) || 0;
        if (this._outGain && this.audioEngine?.ctx) {
          this._outGain.gain.setValueAtTime(this.masterVolume, this.audioEngine.ctx.currentTime);
        }
      });

      overlay.querySelector("#sxPitchCtrl")?.addEventListener("input", (e) => {
        const pad = this.pads[this.selectedPad];
        pad.pitch = Number(e.target.value) || 1.0;
        this._savePad(pad);
        this._updateLcd();
        this._syncToMx1();
      });
    }
  }

  window.MX1SamplingPadSX = MX1SamplingPadSX;
})();
