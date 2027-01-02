(function () {
  "use strict";

  const CHANNELS = [
    { ch: 10, name: "CH10 • Drums", role: "drum", defaultProg: 0 },
    { ch: 9,  name: "CH9 • Perc 2", role: "drum", defaultProg: 0 },
    { ch: 11, name: "CH11 • Bass", role: "bass", defaultProg: 33 },
    { ch: 12, name: "CH12 • Guitar", role: "chord", defaultProg: 25 },
    { ch: 13, name: "CH13 • Chord 2", role: "chord", defaultProg: 0 },
    { ch: 14, name: "CH14 • Pad", role: "pad", defaultProg: 48 },
    { ch: 15, name: "CH15 • Phrase 1", role: "phrase", defaultProg: 56 },
    { ch: 16, name: "CH16 • Phrase 2", role: "phrase", defaultProg: 21 }
  ];

  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);
  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const LIVE_PREVIEW_CHORDS = [
    "C", "Cm", "C7", "Cmaj7", "Cm7", "Csus4", "Cdim", "Caug", "C/E",
    "Db", "Dbm", "Db7", "D", "Dm", "D7", "Dm7",
    "Eb", "Ebm", "Eb7", "E", "Em", "E7", "Em7",
    "F", "Fm", "F7", "Fmaj7", "Fm7",
    "F#", "F#m", "Gb", "Gbm", "G", "Gm", "G7", "Gsus4", "G/B",
    "Ab", "Abm", "Ab7", "A", "Am", "A7", "Am7",
    "Bb", "Bbm", "Bb7", "B", "Bm", "B7", "Bm7b5"
  ];

  const GM_VOICES = [
    { prog: 0, name: "000 • Grand Piano" },
    { prog: 4, name: "004 • Electric Piano 1" },
    { prog: 5, name: "005 • Electric Piano 2" },
    { prog: 16, name: "016 • Drawbar Organ" },
    { prog: 19, name: "019 • Church Organ" },
    { prog: 21, name: "021 • Accordion" },
    { prog: 24, name: "024 • Acoustic Guitar (Nylon)" },
    { prog: 25, name: "025 • Acoustic Guitar (Steel)" },
    { prog: 26, name: "026 • Electric Guitar (Jazz)" },
    { prog: 27, name: "027 • Electric Guitar (Clean)" },
    { prog: 33, name: "033 • Finger Bass" },
    { prog: 34, name: "034 • Pick Bass" },
    { prog: 35, name: "035 • Fretless Bass" },
    { prog: 38, name: "038 • Synth Bass 1" },
    { prog: 40, name: "040 • Violin" },
    { prog: 48, name: "048 • String Ensemble 1" },
    { prog: 52, name: "052 • Choir Aahs" },
    { prog: 56, name: "056 • Trumpet" },
    { prog: 61, name: "061 • Brass Section" },
    { prog: 65, name: "065 • Alto Sax" },
    { prog: 66, name: "066 • Tenor Sax" },
    { prog: 73, name: "073 • Flute" },
    { prog: 80, name: "080 • Lead 1 (Square)" },
    { prog: 81, name: "081 • Lead 2 (Sawtooth)" },
    { prog: 88, name: "088 • Pad 1 (New Age)" },
    { prog: 89, name: "089 • Pad 2 (Warm)" }
  ];

  const DRUM_PADS = [
    { padIndex: 1,  note: 36, defaultName: "PAD 1",  roleHint: "Kick 1" },
    { padIndex: 2,  note: 35, defaultName: "PAD 2",  roleHint: "Kick 2" },
    { padIndex: 3,  note: 38, defaultName: "PAD 3",  roleHint: "Snare" },
    { padIndex: 4,  note: 40, defaultName: "PAD 4",  roleHint: "Snare Rim" },
    { padIndex: 5,  note: 37, defaultName: "PAD 5",  roleHint: "Side Stick" },
    { padIndex: 6,  note: 42, defaultName: "PAD 6",  roleHint: "Closed HH" },
    { padIndex: 7,  note: 44, defaultName: "PAD 7",  roleHint: "Pedal HH" },
    { padIndex: 8,  note: 46, defaultName: "PAD 8",  roleHint: "Open HH" },
    { padIndex: 9,  note: 45, defaultName: "PAD 9",  roleHint: "Low Tom" },
    { padIndex: 10, note: 47, defaultName: "PAD 10", roleHint: "Mid Tom" },
    { padIndex: 11, note: 49, defaultName: "PAD 11", roleHint: "Crash 1" },
    { padIndex: 12, note: 51, defaultName: "PAD 12", roleHint: "Ride 1" }
  ];

  const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const NOTE_NAMES_FLAT  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const BLACK_SEMIS = new Set([1, 3, 6, 8, 10]);
  const NOTE_CLASS_SLUGS = {
    0: "c", 1: "cs", 2: "d", 3: "ds", 4: "e", 5: "f",
    6: "fs", 7: "g", 8: "gs", 9: "a", 10: "as", 11: "b"
  };

  const QUANTIZE_OPTIONS = [
    { value: "0.5", stepSize: 0.5 },
    { value: "1", stepSize: 1 },
    { value: "2", stepSize: 2 },
    { value: "4", stepSize: 4 }
  ];

  const KBD_2OCT_NOTES = Array.from({ length: 24 }, (_, idx) => {
    const midi = 48 + idx;
    return { midi, isBlack: BLACK_SEMIS.has(midi % 12) };
  });

  const DB_NAME = "MX1StyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_BACKUPS = "styleBackups";
  const STORE_MEDIA = "styleMediaAssets";
  const STORE_PACKS = "expansionPacks";
  const FX_STORAGE_KEY = "MX1CreatorFx_v1";
  const MX1_BUNDLE_FORMAT = "mx1-bundle-v1";

  const DEFAULT_FX = Object.freeze({
    volume: 1.0,
    attack: 0.005,
    release: 0.14,
    cutTail: false,
    chorus: 0.0,
    comp: 0.45,
    eq: 0,
    delay: 0.0,
    delayTime: 0.28,
    delayFeedback: 0.35,
    echo: 0.0,
    reverb: 0.0
  });

  const DEFAULT_WAV_FX = Object.freeze({
    enabled: true,
    startPct: 0,
    endPct: 100,
    eqLow: 0,
    eqMid: 0,
    eqHigh: 0,
    attack: 0.006,
    release: 0.14,
    delay: 0,
    delayTime: 0.28,
    delayFeedback: 0.35,
    reverb: 0,
    echo: 0,
    bassDrive: 0,
    bassSub: 0,
    bassComp: 0.35,
    gtrDrive: 0,
    gtrTone: 0,
    gtrChorus: 0
  });

  const SYNCED_CHANNEL_FX_KEYS = new Set([
    "reverb", "delay", "echo", "delayTime", "delayFeedback", "attack", "release"
  ]);

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToNoteLabel(midi, useFlats = false) {
    const m = clampNum(midi, 0, 127, 60);
    const names = useFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
    return `${names[m % 12]}${Math.floor(m / 12) - 1}`;
  }

  const MELODIC_NOTES = Array.from({ length: 49 }, (_, idx) => ({ note: 36 + idx }));

  function parseEv(raw) {
    if (raw && typeof raw === "object") {
      return {
        note: Number(raw.note ?? 60),
        vel: Math.max(1, Math.min(127, Math.round(clampNum(raw.vel ?? raw.velocity, 1, 127, 100)))),
        gateSteps: clampNum(raw.gateSteps ?? raw.gate, 0.25, 32, 1)
      };
    }
    return { note: Number(raw), vel: 100, gateSteps: 1 };
  }

  function cloneStepEvents(stepEvents) {
    if (!Array.isArray(stepEvents)) return [];
    return stepEvents.map((raw) => {
      if (raw && typeof raw === "object") {
        return {
          note: Number(raw.note ?? 60),
          vel: clampNum(Math.round(Number(raw.vel ?? raw.velocity ?? 100)), 1, 127, 100),
          gateSteps: clampNum(Number(raw.gateSteps ?? raw.gate ?? 1), 0.25, 32, 1)
        };
      }
      return { note: Number(raw), vel: 100, gateSteps: 1 };
    });
  }

  function getQuantizeStepSize(quantizeKey) {
    const found = QUANTIZE_OPTIONS.find((q) => q.value === String(quantizeKey));
    if (found) return found.stepSize;
    const num = Number(quantizeKey);
    return Number.isFinite(num) && num > 0 ? num : 1;
  }

  function openCreatorDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_BACKUPS)) db.createObjectStore(STORE_BACKUPS, { keyPath: "id" });
        if (!db.objectStoreNames.contains(STORE_MEDIA)) db.createObjectStore(STORE_MEDIA, { keyPath: "hash" });
        if (!db.objectStoreNames.contains(STORE_PACKS)) db.createObjectStore(STORE_PACKS, { keyPath: "packId" });
      };
      req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  function idbOp(storeName, mode, fn) {
    return openCreatorDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let req;
      try { req = fn(store); } catch (err) { reject(err); return; }
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => reject(tx.error || new Error("Error en IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("Transacción abortada"));
    }));
  }

  const idbPut = (store, val) => idbOp(store, "readwrite", (s) => s.put(val));
  const idbGet = (store, key) => idbOp(store, "readonly", (s) => s.get(key));
  const idbGetAll = (store) => idbOp(store, "readonly", (s) => s.getAll());
  const idbDelete = (store, key) => idbOp(store, "readwrite", (s) => s.delete(key));

  function base64ToBlob(base64, mime = "audio/wav") {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || "audio/wav" });
  }

  function normalizeRackNote(rawNote) {
    if (rawNote === undefined || rawNote === null || rawNote === "" || rawNote === "null") return null;
    const n = Number(rawNote);
    return Number.isFinite(n) ? n : null;
  }

  class StyleCreatorApp {
    constructor(opts = {}) {
      this.sty = opts.sty || null;
      this.audio = opts.audio || null;
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.onTogglePlay = typeof opts.onTogglePlay === "function" ? opts.onTogglePlay : null;
      this.onOpenCubaseEdit = typeof opts.onOpenCubaseEdit === "function" ? opts.onOpenCubaseEdit : null;
      this.isPlayingGetter = typeof opts.isPlayingGetter === "function" ? opts.isPlayingGetter : null;

      this.selectedChannel = 11;
      this.selectedBar = 0;
      this.previewChord = this.sty?.currentChord || "C";
      this.activeStep = -1;
      this.isOpen = false;
      this.isLibraryView = false;

      this.sectionsOpen = false;
      this.wavPanelOpen = false;

      this.acompKbdEnabled = true;
      this.acompEnabled = true;
      this.acompChordMode = "major";
      this.useFlats = false;
      this.pressedKbdNotes = new Set();
      this.activeChordKeys = new Set();

      this.loopBufferSource = null;
      this.loopAudioBuffer = null;
      this.loopName = "";
      this.loopWavBlob = null;

      this.stepEditVel = 100;
      this.stepEditGateSteps = 1.45;
      this.quantizeSteps = "1";
      this.selectedStepForInspect = null;

      this.mutedChannels = new Set();
      this.soloChannels = new Set();
      this._fallbackRules = {};

      this.channelFx = {};
      CHANNELS.forEach((c) => { this.channelFx[c.ch] = { ...DEFAULT_FX }; });

      this.channelSf2 = {};
      SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = null; });

      this.drumNoteVolumes = {};
      DRUM_PADS.forEach((p) => { this.drumNoteVolumes[p.note] = 1.0; });

      this._loadFxState();

      this.savedStyles = [];
      this.installedPacks = [];
      this.lastExpansionInfo = null;
      this.selectedDrumPadNote = 36;
      this.samplingPadSXState = null;
      this.statusMessage = "MX1 Style Creator listo (.MX1.JSON expansión).";
      this._boundKeyDown = (e) => this._handleKeyDown(e);
      this._downloadTimers = new Set();
      this._syncRackScope();
      this._initPersistence();

      this.samplingPadSX = opts.samplingPadSX || window.__mx1SamplingPadSX || null;
      if (!this.samplingPadSX && typeof window.MX1SamplingPadSX === "function") {
        try {
          this.samplingPadSX = new window.MX1SamplingPadSX({
            audioEngine: this.audio,
            isPlaying: () => this._isPlayingNow(),
            getActiveStep: () => (this.activeStep >= 0 ? this.activeStep : 0),
            onTogglePlay: () => this._handlePlayStopInsideCreator(),
            onRecordPadHit: (info) => this._recordSxPadHit(info),
            onPitchChange: (padIndex, note, semitones) => this._handleSxPitchChange(padIndex, note, semitones),
            onChange: () => {
              try { this.onChange(); } catch (_) {}
              if (this.isOpen) {
                try { this._preserveScrollRender(); } catch (_) {}
              }
            }
          });
          window.__mx1SamplingPadSX = this.samplingPadSX;
        } catch (_) {
          this.samplingPadSX = null;
        }
      }
      this._bindSamplingPadSXCallbacks();
      if (this.audio && this.samplingPadSX) {
        try {
          this.samplingPadSX.audioEngine = this.audio;
          this.audio.setSamplingPadSX?.(this.samplingPadSX);
        } catch (_) {}
      }
    }

    _findCubaseEditButton() {
      const candidates = Array.from(document.querySelectorAll("button, [role='button'], a"));
      return candidates.find((el) => {
        if (el.closest("#styleCreatorOverlay")) return false;
        const txt = (el.textContent || "").trim().toLowerCase();
        const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
        return txt === "cubase edit" || aria === "cubase edit";
      }) || null;
    }

    _triggerCubaseEdit() {
      if (typeof this.onOpenCubaseEdit === "function") {
        this.onOpenCubaseEdit();
        return true;
      }
      const globalFn =
        window.openCubaseEdit ||
        window.toggleCubaseEdit ||
        window.__mx1OpenCubaseEdit ||
        null;
      if (typeof globalFn === "function") {
        globalFn();
        return true;
      }
      const btn = this._findCubaseEditButton();
      if (btn) {
        btn.click();
        return true;
      }
      this.statusMessage = "No se encontró el menú Cubase Edit en la página.";
      if (this.isOpen) this._preserveScrollRender();
      return false;
    }

    _bindSamplingPadSXCallbacks() {
      const sx = this.samplingPadSX;
      if (!sx) return;
      sx.audioEngine = this.audio || sx.audioEngine;
      sx.isPlaying = () => this._isPlayingNow();
      sx.getActiveStep = () => (this.activeStep >= 0 ? this.activeStep : 0);
      sx.onTogglePlay = () => this._handlePlayStopInsideCreator();
      sx.onRecordPadHit = (info) => this._recordSxPadHit(info);
      sx.onPitchChange = (padIndex, note, semitones) => this._handleSxPitchChange(padIndex, note, semitones);
    }

    _recordSxPadHit(info = {}) {
      if (!this.sty) return;
      const sec = this.sty.currentSection || "MAIN A";
      const ch = this._isDrumChannel(this.selectedChannel)
        ? this.selectedChannel
        : (this.samplingPadSX?.activeChannel === 9 ? 9 : 10);
      const totalSteps = this._getCurrentSectionBars(sec) * 16;
      const rawStep = Number.isFinite(Number(info.step))
        ? Number(info.step)
        : (this.activeStep >= 0 ? this.activeStep : (this.selectedBar * 16));
      const stepIdx = this._quantizeStepIndex(clampNum(rawStep, 0, Math.max(0, totalSteps - 1), 0));
      const note = Number(info.note) || this.selectedDrumPadNote || 36;
      const vel = clampNum(Math.round(Number(info.velocity ?? this.stepEditVel ?? 115)), 1, 127, 115);

      this.selectedDrumPadNote = note;
      const stepsArr = this._getStepsArray(ch, sec);
      const existing = this._findStepEvent(stepsArr, stepIdx, note);
      if (!existing) {
        this.sty.toggleStepNote(sec, ch, stepIdx, note, { vel, gateSteps: this.stepEditGateSteps });
      }
      this.selectedStepForInspect = { stepIdx, note };
      this._persistNow();
      this.onChange();
      if (this.isOpen) this._refreshSingleCellAndInspector(stepIdx, note);
    }

    _handleSxPitchChange(padIndex, note, semitones) {
      const sxState = this._getSamplingPadSXState();
      if (sxState) {
        this.samplingPadSXState = sxState;
        window.__mx1SamplingPadSXState = sxState;
      }
      this.statusMessage = `SX PAD ${padIndex} (MIDI ${note}): Pitch ${semitones >= 0 ? `+${semitones}` : semitones} st.`;
      this._persistNow();
      this.onChange();
    }

    _normalizeAssignedKitState(rawSx) {
      const src = rawSx && typeof rawSx === "object" ? rawSx : {};
      const kitId = Math.max(1, Math.min(20, Number(src.currentKit ?? src.kitId ?? this.sty?.meta?.sxKitId ?? 1) || 1));
      const kitName = String(
        src.kitName ||
        src.kitNames?.[kitId] ||
        this.samplingPadSX?.getCustomKitName?.(kitId) ||
        this.sty?.meta?.sxKitName ||
        ""
      ).trim();

      const normBase = window.MX1SxBridge?.normalizeState
        ? window.MX1SxBridge.normalizeState({
            ...src,
            currentKit: kitId,
            kitName,
            kitNames: kitName ? { [kitId]: kitName } : {}
          })
        : {
            enabled: Boolean(src.enabled),
            activeChannel: Number(src.activeChannel) === 9 ? 9 : 10,
            currentKit: kitId,
            kitName,
            kitNames: kitName ? { [kitId]: kitName } : {},
            pads: Array.isArray(src.pads) ? src.pads.slice(0, 12) : []
          };

      return {
        ...normBase,
        currentKit: kitId,
        kitName,
        kitNames: kitName ? { [kitId]: kitName } : {}
      };
    }

    _getSamplingPadSXState() {
      let raw = null;
      if (this.samplingPadSX?.exportState) {
        try { raw = this.samplingPadSX.exportState(); } catch (_) {}
      }
      if (!raw) {
        raw = this.sty?.samplingPadSX || this.sty?.mixer?.samplingPadSX || this.samplingPadSXState || window.__mx1SamplingPadSXState || null;
      }
      return this._normalizeAssignedKitState(raw);
    }

    async _exportAssignedSxKitPackage(sxState = null) {
      const norm = this._normalizeAssignedKitState(sxState || this._getSamplingPadSXState());
      const kitId = norm.currentKit;
      if (typeof this.samplingPadSX?.exportKitPackage === "function") {
        try {
          const pkg = await this.samplingPadSX.exportKitPackage(kitId);
          if (pkg && typeof pkg === "object") {
            return {
              ...pkg,
              kitId,
              kitName: norm.kitName || pkg.kitName || ""
            };
          }
        } catch (_) {}
      }
      return {
        format: "mx1-sx-kit-v1",
        kitId,
        kitName: norm.kitName || "",
        exportedAt: new Date().toISOString(),
        pads: norm.pads.map((p, idx) => ({
          padIndex: idx,
          channel: p.channel,
          note: p.note,
          name: p.label || p.customLabel || `PAD ${idx + 1}`,
          fileName: p.fileName || "",
          volume: p.volume,
          loop: p.loop,
          pitchSemitones: p.pitchSemitones,
          pitch: p.pitch,
          audioBase64: null
        }))
      };
    }

    _applySamplingPadSXState(rawSx, { notify = false } = {}) {
      if (!rawSx) return null;
      const norm = this._normalizeAssignedKitState(rawSx);
      this.samplingPadSXState = norm;
      window.__mx1SamplingPadSXState = norm;
      if (this.sty) {
        this.sty.samplingPadSX = norm;
        if (this.sty.mixer) this.sty.mixer.samplingPadSX = norm;
        this.sty.meta = {
          ...(this.sty.meta || {}),
          sxKitId: norm.currentKit,
          sxKitName: norm.kitName || `KIT ${String(norm.currentKit).padStart(2, "0")}`,
          sxBound: true
        };
        if (window.MX1SxBridge?.applyDrumConfigToSty) {
          try { window.MX1SxBridge.applyDrumConfigToSty(this.sty, norm); } catch (_) {}
        }
      }
      if (this.samplingPadSX?.applyState) {
        try { this.samplingPadSX.applyState(norm, { notify }); } catch (_) {}
      }
      try {
        this.audio?.setSamplingPadSX?.(this.samplingPadSX);
        if (norm.enabled) {
          this.audio?.setDrumSamplerMode?.(true, norm.activeChannel || 10);
        }
      } catch (_) {}
      return norm;
    }

    async _restoreAssignedSxKit(sxKitPkg, fallbackState = null, { notify = false } = {}) {
      const targetKit = Math.max(
        1,
        Math.min(20, Number(sxKitPkg?.kitId ?? fallbackState?.currentKit ?? this.samplingPadSX?.currentKit ?? 1) || 1)
      );
      if (sxKitPkg && Array.isArray(sxKitPkg.pads) && typeof this.samplingPadSX?.importKitPackage === "function") {
        try {
          await this.samplingPadSX.importKitPackage(sxKitPkg, {
            targetKit,
            loadAfter: true
          });
        } catch (_) {}
      }
      if (fallbackState) {
        this._applySamplingPadSXState({
          ...fallbackState,
          currentKit: targetKit,
          kitName: sxKitPkg?.kitName ?? fallbackState.kitName ?? "",
          kitNames: (sxKitPkg?.kitName || fallbackState.kitName)
            ? { [targetKit]: sxKitPkg?.kitName || fallbackState.kitName }
            : {}
        }, { notify });
      }
    }

    async _resetSamplingPadSXForNewStyle() {
      const curKit = Math.max(1, Math.min(20, Number(this.samplingPadSX?.currentKit) || 1));
      const emptySx = this._normalizeAssignedKitState({ enabled: false, activeChannel: 10, currentKit: curKit, pads: [] });

      this.samplingPadSXState = emptySx;
      window.__mx1SamplingPadSXState = emptySx;

      if (this.sty) {
        this.sty.samplingPadSX = emptySx;
        if (this.sty.mixer) this.sty.mixer.samplingPadSX = emptySx;
      }

      if (this.samplingPadSX) {
        try {
          if (typeof this.samplingPadSX.applyState === "function") this.samplingPadSX.applyState(emptySx, { notify: false });
          this.samplingPadSX.setEnabled?.(false, 10, false);
        } catch (_) {}
      }

      try {
        this.audio?.setDrumSamplerMode?.(false, 10);
        if (this.audio?.samplingPadSX && this.audio.samplingPadSX !== this.samplingPadSX) {
          this.audio.samplingPadSX.applyState?.(emptySx, { notify: false });
        }
      } catch (_) {}
    }

    async _syncPackSoundsToSamplingPadSX(packOrMappings = null, inlineSamples = null) {
      const sx = this.samplingPadSX;
      if (!sx) return false;

      const scopeId = packOrMappings?.packId || this._getStyleScopeId();
      const wavMappings = Array.isArray(packOrMappings?.wavMappings)
        ? packOrMappings.wavMappings
        : (await this.audio?.wavRack?.exportAssets?.(scopeId).catch(() => [])) || [];

      const drumMappings = wavMappings.filter((m) => {
        const ch = Number(m?.channel);
        return ch === 9 || ch === 10;
      });

      if (!drumMappings.length) return false;

      const currentState = this._getSamplingPadSXState() || { enabled: true, activeChannel: 10, currentKit: sx.currentKit || 1, pads: [] };
      const pads = Array.isArray(currentState.pads) ? currentState.pads.slice() : [];
      let changed = false;

      for (let i = 0; i < DRUM_PADS.length; i++) {
        const base = DRUM_PADS[i];
        const existing = pads.find((p) => Number(p?.padIndex) === base.padIndex) || pads[i] || {};
        const targetNote = Number(existing?.note ?? base.note);

        const match =
          drumMappings.find((m) => Number(m?.note) === targetNote) ||
          drumMappings.find((m) => Number(m?.note) === base.note) ||
          drumMappings[i] ||
          null;

        if (!match) continue;

        const hash = existing.hash || match.hash || match.params?.hash || null;
        const name = existing.name || match.name || match.params?.name || base.defaultName;
        const smp = hash ? (inlineSamples?.[hash] || await idbGet(STORE_MEDIA, hash).catch(() => null)) : null;

        if (existing.hash && existing.hash !== match.hash && !match.hash) continue;

        const mergedPad = {
          ...existing,
          padIndex: base.padIndex,
          note: targetNote,
          name,
          hash,
          mime: existing.mime || smp?.mime || match.mime || "audio/wav",
          hasSample: Boolean(existing.hasSample || hash || smp?.base64),
          params: existing.params || (match.params ? this._deepClone(match.params) : null)
        };

        const existingIdx = pads.findIndex((p) => Number(p?.padIndex) === base.padIndex);
        if (existingIdx >= 0) pads[existingIdx] = mergedPad;
        else pads.push(mergedPad);
        changed = true;
      }

      if (!changed) return false;

      const nextState = {
        ...currentState,
        activePackId: scopeId,
        enabled: currentState.enabled !== false,
        activeChannel: this._isDrumChannel(this.selectedChannel) ? this.selectedChannel : (currentState.activeChannel || 10),
        pads
      };

      this._applySamplingPadSXState(nextState, { notify: false });
      return true;
    }

    _getDrumPads12(stepsArr = []) {
      const sxState = this._getSamplingPadSXState();
      const sxPads = Array.isArray(sxState?.pads) ? sxState.pads : [];
      const usedNotes = new Set();

      const pads = DRUM_PADS.map((base, idx) => {
        const sxPad =
          sxPads.find((p) => Number(p?.padIndex) === base.padIndex) ||
          sxPads[idx] ||
          null;

        const rawNote = Number(sxPad?.note ?? sxPad?.midiNote ?? base.note);
        const note = Number.isFinite(rawNote) ? rawNote : base.note;
        usedNotes.add(note);

        const padNum = Number(sxPad?.padIndex) || base.padIndex;
        const customName = String(sxPad?.name || sxPad?.label || "").trim();
        const title = customName ? `PAD ${padNum} · ${customName}` : `PAD ${padNum}`;

        return {
          padIndex: padNum,
          note,
          title,
          label: `${title} (${note})`,
          shortLabel: title,
          fromSx: Boolean(sxPad)
        };
      });

      const patternNotes = new Set();
      if (Array.isArray(stepsArr)) {
        for (const step of stepsArr) {
          if (!Array.isArray(step)) continue;
          for (const ev of step) {
            const n = Number(parseEv(ev).note);
            if (Number.isFinite(n) && !usedNotes.has(n)) patternNotes.add(n);
          }
        }
      }

      const legacyPads = Array.from(patternNotes)
        .sort((a, b) => a - b)
        .map((note) => ({
          padIndex: null,
          note,
          title: `LEGACY (${note})`,
          label: `LEGACY MIDI (${note})`,
          shortLabel: `MIDI ${note}`,
          fromSx: false,
          isLegacy: true
        }));

      return { pads, legacyPads };
    }

    _supportsSf2Channel(ch = this.selectedChannel) { return SF2_CHANNELS.has(Number(ch)); }
    getChannelSf2(ch = this.selectedChannel) { return this.channelSf2[Number(ch)] || null; }

    async _applySf2ToEngine(ch, file, meta) {
      const c = Number(ch);
      const eng = this.audio;
      const scope = this._getStyleScopeId();
      if (!eng) return null;
      let result = null;
      if (typeof eng.loadChannelSf2 === "function") result = await eng.loadChannelSf2(c, file, { ...meta, scope });
      else if (typeof eng.setChannelSf2 === "function") result = await eng.setChannelSf2(c, file, { ...meta, scope });
      else if (eng.sf2Rack?.loadSf2File) result = await eng.sf2Rack.loadSf2File(c, file, { ...meta, scope });
      else if (eng.sf2Rack?.loadChannelSf2) result = await eng.sf2Rack.loadChannelSf2(c, file, { ...meta, scope });
      return result && typeof result === "object" ? result : meta;
    }

    async _clearSf2InEngine(ch) {
      const c = Number(ch);
      const eng = this.audio;
      if (!eng) return;
      if (typeof eng.clearChannelSf2 === "function") await eng.clearChannelSf2(c);
      else if (eng.sf2Rack?.clearSf2) await eng.sf2Rack.clearSf2(c);
      else if (eng.sf2Rack?.clearChannel) await eng.sf2Rack.clearChannel(c);
    }

    async loadSf2FileForChannel(ch, file) {
      const c = Number(ch);
      if (!this._supportsSf2Channel(c)) {
        this.statusMessage = `SF2 solo disponible en canales 11 a 16 (actual: CH${c}).`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
      if (!file) return false;
      try {
        this._wakeAudio();
        const scope = this._getStyleScopeId();
        const meta = { name: file.name, size: file.size, scope, loadedAt: new Date().toISOString() };
        const saved = await this._applySf2ToEngine(c, file, meta);
        this.channelSf2[c] = saved || meta;
        if (this.sty?.channelSf2) this.sty.channelSf2[c] = { ...this.channelSf2[c] };
        this._persistNow();
        this.onChange();
        this.statusMessage = `SF2 cargado en CH${c}: ${file.name}`;
        if (this.isOpen) this._preserveScrollRender();
        return true;
      } catch (err) {
        this.statusMessage = `Error al cargar SF2 en CH${c}: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
    }

    async clearSf2ForChannel(ch) {
      const c = Number(ch);
      if (!this._supportsSf2Channel(c)) return false;
      await this._clearSf2InEngine(c).catch(() => {});
      this.channelSf2[c] = null;
      if (this.sty?.channelSf2) this.sty.channelSf2[c] = null;
      this._persistNow();
      this.onChange();
      this.statusMessage = `SF2 quitado de CH${c}.`;
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    triggerLoadSf2File(ch = this.selectedChannel) {
      const c = Number(ch);
      if (!this._supportsSf2Channel(c)) {
        this.statusMessage = "SF2 solo disponible en canales 11 a 16.";
        if (this.isOpen) this._preserveScrollRender();
        return;
      }
      let input = document.getElementById("scSf2FileInput");
      if (!input) {
        input = document.createElement("input");
        input.type = "file";
        input.id = "scSf2FileInput";
        input.accept = ".sf2,application/x-soundfont,*/*";
        input.className = "sc-file-input-offscreen";
        document.body.appendChild(input);
      }
      input.onchange = async (e) => {
        const file = e.target.files?.[0];
        if (file) await this.loadSf2FileForChannel(c, file);
        e.target.value = "";
      };
      input.value = "";
      input.click();
    }

    _getStyleScopeId() {
      const id = this.sty?.activePackId || this.sty?.styleInstanceId || this.lastExpansionInfo?.packId;
      if (id) return String(id);
      const name = String(this.sty?.styleName || "default").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_");
      return `style_${name}`;
    }

    _syncRackScope() {
      const scope = this._getStyleScopeId();
      try { this.audio?.wavRack?.setScope?.(scope); } catch (_) {}
      try { this.audio?.sf2Rack?.setScope?.(scope); } catch (_) {}
    }

    _deepClone(obj) { return JSON.parse(JSON.stringify(obj ?? {})); }

    _noteNameFromMidi(midi, useFlats = this.useFlats) {
      const semi = ((Number(midi) % 12) + 12) % 12;
      return useFlats ? NOTE_NAMES_FLAT[semi] : NOTE_NAMES_SHARP[semi];
    }

    _detectChordFromPressedKeys(fallbackMidi) {
      const notes = Array.from(this.activeChordKeys).sort((a, b) => a - b);
      const rootMidi = notes.length ? notes[0] : Number(fallbackMidi);
      const rootName = this._noteNameFromMidi(rootMidi, this.useFlats);

      if (notes.length >= 2) {
        const intervals = new Set(notes.slice(1).map((n) => (((n - rootMidi) % 12) + 12) % 12));
        const hasMinor3 = intervals.has(3);
        const hasMajor3 = intervals.has(4);
        const hasMinor7 = intervals.has(10);
        const hasMajor7 = intervals.has(11);
        if (hasMinor3 && hasMinor7) return `${rootName}m7`;
        if (hasMinor3) return `${rootName}m`;
        if (hasMajor3 && hasMajor7) return `${rootName}maj7`;
        if (hasMajor3 && hasMinor7) return `${rootName}7`;
        if (hasMajor3) return rootName;
      }

      const suffix =
        this.acompChordMode === "minor" ? "m" :
        this.acompChordMode === "7" ? "7" :
        this.acompChordMode === "m7" ? "m7" : "";
      return `${rootName}${suffix}`;
    }

    _wakeAudio() {
      const eng = this.audio || null;
      if (eng) {
        if (typeof eng.unlockFromGesture === "function") eng.unlockFromGesture();
        else if (typeof eng.ensureContext === "function") eng.ensureContext(true);
        if (eng.ctx) eng.wavRack?.decodePendingBuffers?.(eng.ctx);
      }
      this._syncRackScope();
      return eng;
    }

    _isDrumChannel(ch = this.selectedChannel) { return Number(ch) === 10 || Number(ch) === 9; }

    _syncAudioAudibilityAndFx(ch = null) {
      const eng = this.audio;
      if (!eng) return;
      const targets = ch !== null ? [Number(ch)] : CHANNELS.map((c) => c.ch);
      targets.forEach((c) => {
        try {
          eng.setChannelFx?.(c, { ...this.getChannelFx(c), mute: this.mutedChannels.has(c) });
        } catch (_) {}
      });
      try { eng.setSoloChannels?.(Array.from(this.soloChannels)); } catch (_) {}
    }

    isChannelMuted(ch) { return this.mutedChannels.has(Number(ch)); }
    isChannelSolo(ch) { return this.soloChannels.has(Number(ch)); }
    isChannelAudible(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) return false;
      return this.soloChannels.size > 0 ? this.soloChannels.has(c) : true;
    }

    toggleChannelMute(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) { this.mutedChannels.delete(c); this.statusMessage = `Mute desactivado en CH${c}.`; }
      else { this.mutedChannels.add(c); this.statusMessage = `CH${c} silenciado (Mute).`; }
      this._afterChannelStateChange();
    }

    toggleChannelSolo(ch) {
      const c = Number(ch);
      if (this.soloChannels.has(c)) { this.soloChannels.delete(c); this.statusMessage = this.soloChannels.size > 0 ? `Solo quitado de CH${c}.` : "Modo Solo desactivado."; }
      else { this.soloChannels.add(c); this.statusMessage = `Solo activo en CH${c}.`; }
      this._afterChannelStateChange();
    }

    _afterChannelStateChange() {
      this._syncAudioAudibilityAndFx();
      this._persistNow();
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    _getCurrentSectionBars(sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      const raw = this.sty.sectionBars?.[targetSec]
        ?? (typeof this.sty.getSectionBars === "function" ? this.sty.getSectionBars(targetSec) : 2);
      return clampNum(raw, 1, 8, 2);
    }

    _setCurrentSectionBars(targetBars, sec = null) {
      if (!this.sty) return 2;
      const targetSec = sec || this.sty.currentSection || "MAIN A";
      const clampedBars = clampNum(targetBars, 1, 8, 2);
      const expectedLen = clampedBars * 16;
      if (typeof this.sty.setSectionBars === "function") this.sty.setSectionBars(targetSec, clampedBars);
      this.sty.sectionBars = { ...(this.sty.sectionBars || {}), [targetSec]: clampedBars };
      this.sty.patterns = this.sty.patterns || {};
      this.sty.patterns[targetSec] = this.sty.patterns[targetSec] || {};
      CHANNELS.forEach((c) => {
        const existing = Array.isArray(this.sty.patterns[targetSec][c.ch]) ? this.sty.patterns[targetSec][c.ch] : [];
        if (existing.length < expectedLen) this.sty.patterns[targetSec][c.ch] = existing.concat(Array.from({ length: expectedLen - existing.length }, () => []));
        else if (existing.length > expectedLen) this.sty.patterns[targetSec][c.ch] = existing.slice(0, expectedLen);
      });
      if (this.selectedBar >= clampedBars) this.selectedBar = clampedBars - 1;
      return clampedBars;
    }

    _stepSectionBars(delta) {
      const sec = this.sty?.currentSection || "MAIN A";
      const nextBars = this._setCurrentSectionBars(this._getCurrentSectionBars(sec) + Number(delta), sec);
      if (this.selectedBar >= nextBars) this.selectedBar = nextBars - 1;
      this.statusMessage = `${sec}: ${nextBars} compases (C${this.selectedBar + 1}/${nextBars})`;
      this._persistNow();
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    duplicateCurrentToC1() {
      const sec = this.sty?.currentSection || "MAIN A";
      const ch = Number(this.selectedChannel ?? 12);
      const bars = this._getCurrentSectionBars(sec);
      if (bars <= 1) {
        this.statusMessage = `${sec} solo tiene 1 compás; usa +C para añadir C2, C3...`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
      if (typeof this.sty?.duplicateBar1ToAll === "function") this.sty.duplicateBar1ToAll(sec, ch);
      else {
        const stepsArr = this._getStepsArray(ch, sec);
        const totalSteps = bars * 16;
        for (let step = 16; step < totalSteps; step++) stepsArr[step] = cloneStepEvents(stepsArr[step % 16]);
      }
      this._persistNow();
      this.onChange();
      this.statusMessage = `C1 duplicado a C2..C${bars} en CH${ch} (${sec}).`;
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    clearCurrentBar() {
      const sec = this.sty?.currentSection || "MAIN A";
      const ch = Number(this.selectedChannel ?? 12);
      const bars = this._getCurrentSectionBars(sec);
      const barIdx = clampNum(this.selectedBar, 0, Math.max(0, bars - 1), 0);
      const start = barIdx * 16;
      const end = start + 16;
      if (typeof this.sty?.clearBarSteps === "function") this.sty.clearBarSteps(sec, ch, barIdx);
      else {
        const stepsArr = this._getStepsArray(ch, sec);
        for (let step = start; step < end; step++) stepsArr[step] = [];
      }
      if (this.selectedStepForInspect && this.selectedStepForInspect.stepIdx >= start && this.selectedStepForInspect.stepIdx < end) {
        this.selectedStepForInspect = null;
      }
      this._persistNow();
      this.onChange();
      this.statusMessage = `Compás C${barIdx + 1} limpiado en CH${ch} (${sec}).`;
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    _renderBarControlsHtml(bars) {
      const totalBars = clampNum(bars, 1, 8, 2);
      const curBar = clampNum(this.selectedBar, 0, Math.max(0, totalBars - 1), 0);
      const barChips = Array.from({ length: totalBars }, (_, idx) =>
        `<button type="button" class="sc-chip ${idx === curBar ? "is-active" : ""}" data-sc-action="bar-select" data-bar="${idx}">C${idx + 1}</button>`
      ).join("");
      return `
        <div class="sc-bar-stepper" role="group" aria-label="Compases">
          ${barChips}
          <button type="button" class="sc-btn sc-small" data-sc-action="bars-dec" ${totalBars <= 1 ? "disabled" : ""}>-C</button>
          <button type="button" class="sc-btn sc-small" data-sc-action="bars-inc" ${totalBars >= 8 ? "disabled" : ""}>+C</button>
          <button type="button" class="sc-btn sc-small is-mx1" data-sc-action="dup-c1" ${totalBars <= 1 ? "disabled" : ""} title="Duplicar C1 a C2, C3... del canal activo">Dup C1</button>
          <button type="button" class="sc-btn sc-small is-danger" data-sc-action="clear-bar" title="Limpiar solo el compás C${curBar + 1}">Limpiar C${curBar + 1}</button>
          <span class="sc-bar-readout">C${curBar + 1}/${totalBars}</span>
        </div>
      `;
    }

    _preserveScrollRender(fn) {
      const overlay = this._getOverlay();
      const sb = overlay.querySelector(".sc-sidebar");
      const ms = overlay.querySelector(".sc-matrix-scroll");
      const sbTop = sb ? sb.scrollTop : 0;
      const msTop = ms ? ms.scrollTop : 0;
      const msLeft = ms ? ms.scrollLeft : 0;
      if (typeof fn === "function") fn();
      this.render();
      requestAnimationFrame(() => {
        const nOverlay = this._getOverlay();
        const nSb = nOverlay.querySelector(".sc-sidebar");
        const nMs = nOverlay.querySelector(".sc-matrix-scroll");
        if (nSb) nSb.scrollTop = sbTop;
        if (nMs) { nMs.scrollTop = msTop; nMs.scrollLeft = msLeft; }
      });
    }

    _saveFxState() {
      try {
        if (!window.localStorage) return;
        window.localStorage.setItem(FX_STORAGE_KEY, JSON.stringify({
          channelFx: this.channelFx,
          channelSf2: this.channelSf2,
          drumNoteVolumes: this.drumNoteVolumes,
          mutedChannels: Array.from(this.mutedChannels),
          soloChannels: Array.from(this.soloChannels)
        }));
      } catch (_) {}
    }

    _loadFxState() {
      try {
        const raw = window.localStorage?.getItem(FX_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed.channelFx && typeof parsed.channelFx === "object") {
          CHANNELS.forEach((c) => { if (parsed.channelFx[c.ch]) this.channelFx[c.ch] = { ...DEFAULT_FX, ...parsed.channelFx[c.ch] }; });
        }
        if (parsed.channelSf2 && typeof parsed.channelSf2 === "object") {
          SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = parsed.channelSf2[ch] ? { ...parsed.channelSf2[ch] } : null; });
        }
        if (parsed.drumNoteVolumes && typeof parsed.drumNoteVolumes === "object") this.drumNoteVolumes = { ...this.drumNoteVolumes, ...parsed.drumNoteVolumes };
        if (Array.isArray(parsed.mutedChannels)) this.mutedChannels = new Set(parsed.mutedChannels.map(Number));
        if (Array.isArray(parsed.soloChannels)) this.soloChannels = new Set(parsed.soloChannels.map(Number));
      } catch (_) {}
    }

    _persistNow() {
      try {
        const sxState = this._getSamplingPadSXState();
        if (sxState && window.MX1SxBridge?.applyDrumConfigToSty && this.sty) {
          window.MX1SxBridge.applyDrumConfigToSty(this.sty, sxState);
        }
      } catch (_) {}
      try { if (this.sty && typeof this.sty.saveDraftToStorage === "function") this.sty.saveDraftToStorage(); } catch (_) {}
      this._saveFxState();
    }

    getChannelOctave(ch = this.selectedChannel) { return Number(this.sty?.getChannelEditConfig?.(ch)?.octaveShift) || 0; }

    changeChannelOctave(ch = this.selectedChannel, delta = 1) {
      const c = Number(ch);
      let nextOct = 0;
      if (typeof this.sty?.stepChannelOctave === "function") nextOct = Number(this.sty.stepChannelOctave(c, delta).octaveShift) || 0;
      else if (typeof this.sty?.updateChannelEditConfig === "function") {
        nextOct = clampNum(this.getChannelOctave(c) + Number(delta), -2, 2, 0);
        this.sty.updateChannelEditConfig(c, { octaveShift: nextOct });
      }
      this._persistNow();
      this.statusMessage = `Octava de CH${c}: ${nextOct >= 0 ? `+${nextOct}` : nextOct}`;
      this._playChannelPreviewNote(c, 48, this.stepEditVel, this.stepEditGateSteps);
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    async _resetRuntimeAudioState(clearRack = false, preserveLoop = false) {
      if (!preserveLoop) {
        if (this.loopBufferSource) {
          try { this.loopBufferSource.stop(); } catch (_) {}
          try { this.loopBufferSource.disconnect(); } catch (_) {}
          this.loopBufferSource = null;
        }
        this.loopAudioBuffer = null;
        this.loopWavBlob = null;
        this.loopName = "";
      }
      this.mutedChannels.clear();
      this.soloChannels.clear();
      CHANNELS.forEach((c) => { this.channelFx[c.ch] = { ...DEFAULT_FX }; });
      SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = null; });
      DRUM_PADS.forEach((p) => { this.drumNoteVolumes[p.note] = 1.0; this.audio?.setDrumPadVolume?.(p.note, 1.0); });
      this.audio?.resetRuntimeState?.({ preserveWavRack: !clearRack, preserveSf2Rack: !clearRack });
      const scopeId = this._getStyleScopeId();
      if (clearRack) {
        await this.audio?.wavRack?.clearScope?.(scopeId).catch(() => {});
        await this.audio?.sf2Rack?.clearScope?.(scopeId).catch(() => {});
        for (const ch of SF2_CHANNELS) await this._clearSf2InEngine(ch).catch(() => {});
      }
      this._syncAudioAudibilityAndFx();
    }

    async createNewBlankStyle() {
      if (!this.sty) return;
      const prevScope = this._getStyleScopeId();
      const newId = `style_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      if (this.loopBufferSource) {
        try { this.loopBufferSource.stop(); } catch (_) {}
        try { this.loopBufferSource.disconnect(); } catch (_) {}
        this.loopBufferSource = null;
      }
      this.loopAudioBuffer = null;
      this.loopWavBlob = null;
      this.loopName = "";

      if (typeof this.sty.createNewStyle === "function") {
        this.sty.createNewStyle("New MX1 Style", 120, "4/4");
      }
      this.sty.patterns = {};
      SECTIONS.forEach((sec) => {
        this.sty.patterns[sec] = {};
        const bars = this._getCurrentSectionBars(sec);
        CHANNELS.forEach((c) => {
          this.sty.patterns[sec][c.ch] = Array.from({ length: bars * 16 }, () => []);
        });
      });

      this.sty.activePackId = newId;
      this.sty.styleInstanceId = newId;
      this.lastExpansionInfo = null;
      this._syncRackScope();

      await Promise.allSettled([
        this.audio?.wavRack?.clearScope?.(prevScope),
        this.audio?.sf2Rack?.clearScope?.(prevScope),
        this.audio?.wavRack?.clearScope?.(newId),
        this.audio?.sf2Rack?.clearScope?.(newId)
      ]);
      for (const ch of SF2_CHANNELS) await this._clearSf2InEngine(ch).catch(() => {});

      this.mutedChannels.clear();
      this.soloChannels.clear();
      this._fallbackRules = {};
      CHANNELS.forEach((c) => {
        this.channelFx[c.ch] = { ...DEFAULT_FX };
        try { this.audio?.setChannelFx?.(c.ch, { ...DEFAULT_FX, mute: false }); } catch (_) {}
      });
      SF2_CHANNELS.forEach((ch) => {
        this.channelSf2[ch] = null;
        if (this.sty?.channelSf2) this.sty.channelSf2[ch] = null;
        if (this.audio?.channelSf2) this.audio.channelSf2[ch] = null;
      });
      this.drumNoteVolumes = {};
      DRUM_PADS.forEach((p) => {
        this.drumNoteVolumes[p.note] = 1.0;
        this.audio?.setDrumPadVolume?.(p.note, 1.0);
      });
      try { window.localStorage?.removeItem(FX_STORAGE_KEY); } catch (_) {}

      await this._resetSamplingPadSXForNewStyle();

      this.audio?.resetRuntimeState?.({ preserveWavRack: false, preserveSf2Rack: false });
      this.audio?.setTempo?.(this.sty.tempo);
      this._syncAudioAudibilityAndFx();

      this.selectedBar = 0;
      this.selectedDrumPadNote = 36;
      this.selectedStepForInspect = null;
      this.previewChord = this.sty.currentChord || "C";
      this._persistNow();

      this.statusMessage = "Estilo nuevo en blanco (canales, FX, WAV y SF2 reseteados).";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    getChannelFx(ch = this.selectedChannel) {
      const c = Number(ch);
      if (!this.channelFx[c]) this.channelFx[c] = { ...DEFAULT_FX };
      return this.channelFx[c];
    }

    setChannelFx(ch, patch = {}, rerender = false) {
      const c = Number(ch);
      const cur = this.getChannelFx(c);
      const next = {
        volume: patch.volume !== undefined ? clampNum(patch.volume, 0, 1.5, cur.volume) : cur.volume,
        attack: patch.attack !== undefined ? clampNum(patch.attack, 0, 0.5, cur.attack) : cur.attack,
        release: patch.release !== undefined ? clampNum(patch.release, 0.01, 1.5, cur.release) : cur.release,
        cutTail: patch.cutTail !== undefined ? Boolean(patch.cutTail) : cur.cutTail,
        chorus: patch.chorus !== undefined ? clampNum(patch.chorus, 0, 1, cur.chorus) : cur.chorus,
        comp: patch.comp !== undefined ? clampNum(patch.comp, 0, 1, cur.comp) : cur.comp,
        eq: patch.eq !== undefined ? clampNum(patch.eq, -12, 12, cur.eq) : cur.eq,
        delay: patch.delay !== undefined ? clampNum(patch.delay, 0, 1, cur.delay) : cur.delay,
        delayTime: patch.delayTime !== undefined ? clampNum(patch.delayTime, 0.05, 0.9, cur.delayTime) : cur.delayTime,
        delayFeedback: patch.delayFeedback !== undefined ? clampNum(patch.delayFeedback, 0, 0.85, cur.delayFeedback) : cur.delayFeedback,
        echo: patch.echo !== undefined ? clampNum(patch.echo, 0, 1, cur.echo) : cur.echo,
        reverb: patch.reverb !== undefined ? clampNum(patch.reverb, 0, 1, cur.reverb) : cur.reverb
      };
      this.channelFx[c] = next;
      if (typeof this.sty?.updateChannelEditConfig === "function") this.sty.updateChannelEditConfig(c, { volume: next.volume });
      this._syncAudioAudibilityAndFx(c);
      this._persistNow();
      this.onChange();
      if (rerender && this.isOpen) this._preserveScrollRender();
    }

    getDrumNoteVolume(note) {
      const v = this.drumNoteVolumes[Number(note)];
      return Number.isFinite(v) ? v : 1.0;
    }

    setDrumNoteVolume(note, vol) {
      const n = Number(note);
      const clamped = clampNum(vol, 0, 1.5, 1.0);
      this.drumNoteVolumes[n] = clamped;
      this.audio?.setDrumPadVolume?.(n, clamped);
      this._persistNow();
      this.onChange();
    }

    _isPlayingNow() { return this.isPlayingGetter ? Boolean(this.isPlayingGetter()) : false; }

    _handlePlayStopInsideCreator() {
      this._wakeAudio();
      if (this.onTogglePlay) this.onTogglePlay();
      this.statusMessage = this._isPlayingNow() ? "Reproduciendo estilo..." : "Reproducción detenida.";
      this.samplingPadSX?._updateLcd?.();
      if (this.isOpen) this._preserveScrollRender();
    }

    _getChannelRuleSafe(ch) {
      if (typeof this.sty?.getChannelRule === "function") return this.sty.getChannelRule(ch);
      return this._fallbackRules[ch] || { ntr: Number(ch) >= 15 ? "melody" : "root", ntt: Number(ch) >= 15 ? "melody" : "chord", followSlashBass: Number(ch) === 11, keepOctaveWindow: true };
    }

    _setChannelRuleSafe(ch, patch) {
      if (typeof this.sty?.setChannelRule === "function") {
        const res = this.sty.setChannelRule(ch, patch);
        this._persistNow();
        return res;
      }
      this._fallbackRules[ch] = { ...this._getChannelRuleSafe(ch), ...patch };
      this._persistNow();
      return this._fallbackRules[ch];
    }

    _quantizeStepIndex(rawStep) {
      const sec = this.sty?.currentSection || "MAIN A";
      const totalSteps = this._getCurrentSectionBars(sec) * 16;
      const stepSize = getQuantizeStepSize(this.quantizeSteps);
      return clampNum(Math.round(clampNum(rawStep, 0, totalSteps - 1, 0) / stepSize) * stepSize, 0, totalSteps - 1, 0);
    }

    _mergeRecordsById(primaryList, secondaryList) {
      const map = new Map();
      (Array.isArray(secondaryList) ? secondaryList : []).forEach((item) => { if (item?.id) map.set(item.id, { ...item }); });
      (Array.isArray(primaryList) ? primaryList : []).forEach((item) => {
        if (!item?.id) return;
        const prev = map.get(item.id);
        const newer = !prev || (item.createdAt || 0) >= (prev.createdAt || 0);
        const base = newer ? { ...(prev || {}), ...item } : { ...item, ...(prev || {}) };
        base.styleData = newer && item.styleData ? item.styleData : (prev?.styleData || item.styleData);
        map.set(item.id, base);
      });
      return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }

    async _initPersistence() {
      try {
        await this.refreshSavedStyles();
        await this.refreshInstalledPacks();
      } catch (_) {
        this.savedStyles = [];
        this.installedPacks = [];
      }
    }

    async refreshSavedStyles() {
      const list = await idbGetAll(STORE_BACKUPS).catch(() => []);
      this.savedStyles = this._mergeRecordsById(list, this.savedStyles);
      return this.savedStyles;
    }

    async refreshInstalledPacks() {
      const packs = await idbGetAll(STORE_PACKS).catch(() => []);
      this.installedPacks = (Array.isArray(packs) ? packs : []).sort((a, b) => (b.installedAtMs || 0) - (a.installedAtMs || 0));
      if (!this.lastExpansionInfo && this.installedPacks.length) this.lastExpansionInfo = this.installedPacks[0];
      return this.installedPacks;
    }

    async deleteSavedStyle(id) {
      if (!id) return;
      await idbDelete(STORE_BACKUPS, id).catch(() => {});
      this.savedStyles = this.savedStyles.filter((item) => item.id !== id);
      this.statusMessage = "Estilo borrado.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    async deleteInstalledPack(packId) {
      if (!packId) return false;
      const pack = this.installedPacks.find((p) => p.packId === packId);
      if (window.MX1ExpansionLoader?.deletePack) await window.MX1ExpansionLoader.deletePack(packId, { cleanupUnusedMedia: true });
      else await idbDelete(STORE_PACKS, packId).catch(() => {});
      await this.audio?.wavRack?.clearScope?.(packId).catch(() => {});
      await this.audio?.sf2Rack?.clearScope?.(packId).catch(() => {});
      await this.refreshInstalledPacks();
      if (this.lastExpansionInfo?.packId === packId) this.lastExpansionInfo = this.installedPacks[0] || null;
      this.statusMessage = `Pack eliminado${pack?.title ? `: ${pack.title}` : ""}.`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    async _findPackForStyle(styleRecordOrPkg) {
      await this.refreshInstalledPacks().catch(() => {});
      const packId = styleRecordOrPkg?.packId || styleRecordOrPkg?.styleData?.meta?.activePackId || styleRecordOrPkg?.meta?.activePackId || null;
      if (packId) {
        const direct = this.installedPacks.find((p) => p.packId === packId);
        if (direct) return direct;
      }
      const targetName = String(styleRecordOrPkg?.styleData?.meta?.styleName || styleRecordOrPkg?.meta?.styleName || "").trim().toLowerCase();
      if (targetName) {
        return this.installedPacks.find((p) => String(p.title || p.styleData?.meta?.styleName || "").trim().toLowerCase() === targetName) || null;
      }
      return null;
    }

    async _restorePackMediaAndLoop(pack, inlineSamples = null, targetScope = null) {
      if (!pack) return { restoredWav: 0, restoredSf2: 0 };
      const scopeId = targetScope || pack.packId || this._getStyleScopeId();
      this.audio?.wavRack?.setScope?.(scopeId);
      this.audio?.sf2Rack?.setScope?.(scopeId);
      let restoredWav = 0;
      let restoredSf2 = 0;

      if (Array.isArray(pack.wavMappings) && pack.wavMappings.length) {
        if (window.MX1ExpansionLoader?.restoreWavMappingsFromCache) {
          restoredWav = await window.MX1ExpansionLoader.restoreWavMappingsFromCache(pack.wavMappings, this.audio, inlineSamples, scopeId);
        } else if (this.audio?.wavRack?.loadWavFile) {
          for (const map of pack.wavMappings) {
            const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
            if (!smp?.base64) continue;
            const blob = base64ToBlob(smp.base64, smp.mime || "audio/wav");
            const file = new File([blob], map.name || smp.name || "sample.wav", { type: smp.mime || "audio/wav" });
            await this.audio.wavRack.loadWavFile(Number(map.channel), normalizeRackNote(map.note), file, { preserveParams: map.params || null, scope: scopeId });
            restoredWav++;
          }
        }
      }

      if (Array.isArray(pack.sf2Mappings) && pack.sf2Mappings.length) {
        if (window.MX1ExpansionLoader?.restoreSf2MappingsFromCache) {
          restoredSf2 = await window.MX1ExpansionLoader.restoreSf2MappingsFromCache(pack.sf2Mappings, this.audio, inlineSamples, scopeId);
        }
        for (const map of pack.sf2Mappings) {
          const ch = Number(map?.channel);
          if (!SF2_CHANNELS.has(ch)) continue;
          const rackMeta = this.audio?.sf2Rack?.getChannelMeta?.(ch, scopeId);
          this.channelSf2[ch] = rackMeta || { name: map.name || `ch${ch}.sf2`, size: Number(map.size) || 0, hash: map.hash || null, scope: scopeId, loadedAt: map.meta?.loadedAt || new Date().toISOString() };
          if (this.audio?.channelSf2) this.audio.channelSf2[ch] = { ...this.channelSf2[ch] };
        }
      }

      if (pack.loopMeta?.hash && this.audio?.ctx) {
        const smp = await idbGet(STORE_MEDIA, pack.loopMeta.hash).catch(() => null);
        if (smp?.base64) {
          try {
            const loopBlob = base64ToBlob(smp.base64, smp.mime || "audio/wav");
            const decoded = await this.audio.ctx.decodeAudioData(await loopBlob.arrayBuffer());
            if (this.loopBufferSource) {
              try { this.loopBufferSource.stop(); } catch (_) {}
              try { this.loopBufferSource.disconnect(); } catch (_) {}
              this.loopBufferSource = null;
            }
            this.loopWavBlob = loopBlob;
            this.loopName = pack.loopMeta.name || "loop.wav";
            this.loopAudioBuffer = decoded;
          } catch (_) {}
        }
      }
      return { restoredWav, restoredSf2 };
    }

    exportStylePackage() {
      const scopeId = this._getStyleScopeId();
      const sxState = this._getSamplingPadSXState();
      const base = typeof this.sty?.exportStylePackage === "function"
        ? this.sty.exportStylePackage()
        : {
            format: "mx1-style-v1",
            exportedAt: new Date().toISOString(),
            meta: { styleName: this.sty?.styleName || "New MX1 Style", tempo: Number(this.sty?.tempo) || 120, timeSignature: this.sty?.timeSignature || "4/4", currentSection: this.sty?.currentSection || "MAIN A", currentChord: this.sty?.currentChord || "C", activePresetId: this.sty?.activePresetId || null, activePackId: scopeId },
            arrangement: { sectionBars: { ...(this.sty?.sectionBars || {}) } },
            mixer: {
              channelPrograms: { ...(this.sty?.channelPrograms || {}) },
              channelBanks: { ...(this.sty?.channelBanks || {}) },
              channelEditConfig: this._deepClone(this.sty?.channelEditConfig || {}),
              channelRules: this._deepClone(this.sty?.channelRules || {}),
              channelFx: this._deepClone(this.channelFx),
              channelSf2: this._deepClone(this.channelSf2),
              drumNoteVolumes: { ...this.drumNoteVolumes },
              mutedChannels: Array.from(this.mutedChannels),
              soloChannels: Array.from(this.soloChannels),
              samplingPadSX: sxState
            },
            patterns: this._deepClone(this.sty?.patterns || {})
          };

      const merged = {
        ...base,
        format: "mx1-style-v1",
        exportedAt: new Date().toISOString(),
        meta: {
          ...(base.meta || {}),
          activePackId: scopeId,
          sxKitId: sxState.currentKit,
          sxKitName: sxState.kitName || `KIT ${String(sxState.currentKit).padStart(2, "0")}`
        },
        arrangement: { sectionBars: { ...(base.arrangement?.sectionBars || {}) } },
        mixer: {
          ...(base.mixer || {}),
          channelPrograms: { ...(this.sty?.channelPrograms || base.mixer?.channelPrograms || {}) },
          channelBanks: { ...(this.sty?.channelBanks || base.mixer?.channelBanks || {}) },
          channelFx: this._deepClone(this.channelFx),
          channelSf2: this._deepClone(this.channelSf2),
          drumNoteVolumes: { ...this.drumNoteVolumes },
          mutedChannels: Array.from(this.mutedChannels),
          soloChannels: Array.from(this.soloChannels),
          samplingPadSX: sxState
        }
      };

      delete merged.media;
      delete merged.customSamples;
      delete merged.channelSamples;
      delete merged.ots;
      delete merged.otsSlots;
      if (merged.arrangement) delete merged.arrangement.otsState;
      return merged;
    }

    async exportMx1ExpansionFile(customStylePkg = null, customLabel = "") {
      if (!this.sty && !customStylePkg) return null;
      this._persistNow();

      const currentScope = this._getStyleScopeId();
      const rackScope = this.audio?.wavRack?.activeScope || this.audio?.sf2Rack?.activeScope || null;
      const scopeId = customStylePkg?.meta?.activePackId || currentScope || rackScope;
      const stylePkg = customStylePkg || this.exportStylePackage();
      const title = customLabel || stylePkg?.meta?.styleName || "mx1_style";

      if (!customStylePkg && this.sty) {
        this.sty.activePackId = stylePkg.meta?.activePackId || scopeId;
        this.sty.styleInstanceId = this.sty.activePackId;
      }

      if (!customStylePkg && rackScope && rackScope !== scopeId) {
        await this.audio?.wavRack?.copyScope?.(rackScope, scopeId).catch(() => {});
        await this.audio?.sf2Rack?.copyScope?.(rackScope, scopeId).catch(() => {});
        this._syncRackScope();
      }

      const sxState = this._normalizeAssignedKitState(stylePkg?.mixer?.samplingPadSX || this._getSamplingPadSXState());
      const sxKit = customStylePkg?.sxKit || await this._exportAssignedSxKitPackage(sxState);

      const creatorState = {
        channelFx: this._deepClone(this.channelFx),
        channelSf2: this._deepClone(this.channelSf2),
        drumNoteVolumes: { ...this.drumNoteVolumes },
        mutedChannels: Array.from(this.mutedChannels),
        soloChannels: Array.from(this.soloChannels),
        samplingPadSX: sxState,
        sxKitMeta: { kitId: sxKit.kitId, kitName: sxKit.kitName || "" }
      };

      if (window.MX1ExpansionLoader?.buildMx1Bundle && window.MX1ExpansionLoader?.downloadMx1JsonFile) {
        const { safeName, bundle } = await window.MX1ExpansionLoader.buildMx1Bundle({
          stylePkg,
          audioEngine: customStylePkg ? null : this.audio,
          creatorState,
          loopInfo: (!customStylePkg && this.loopAudioBuffer) ? { blob: this.loopWavBlob, audioBuffer: this.loopAudioBuffer, name: this.loopName, isLooping: Boolean(this.loopBufferSource) } : null,
          title,
          scopeId
        });

        bundle.sxKit = sxKit;
        bundle.style = {
          ...(bundle.style || {}),
          sxKit,
          meta: {
            ...(bundle.style?.meta || {}),
            sxKitId: sxKit.kitId,
            sxKitName: sxKit.kitName || `KIT ${String(sxKit.kitId).padStart(2, "0")}`
          }
        };

        const packId = bundle.pack?.packId || scopeId;
        if (!customStylePkg && this.sty) {
          this.sty.activePackId = packId;
          this.sty.styleInstanceId = packId;
          bundle.style.meta = { ...(bundle.style.meta || {}), activePackId: packId };
          this._syncRackScope();
        }

        const sampleHashes = Object.keys(bundle.samples || {});
        for (const h of sampleHashes) {
          const smp = bundle.samples[h];
          if (smp?.hash && smp?.base64) {
            await idbPut(STORE_MEDIA, { hash: smp.hash, name: smp.name || `${smp.hash}.wav`, mime: smp.mime || "audio/wav", size: smp.size || 0, base64: smp.base64, updatedAt: Date.now() }).catch(() => {});
          }
        }

        const packRecord = {
          packId,
          title,
          fileName: `${safeName}.mx1.json`,
          installedAt: new Date().toLocaleString(),
          installedAtMs: Date.now(),
          sampleCount: sampleHashes.length,
          wavMappingCount: bundle.wavMappings.length,
          sf2MappingCount: bundle.sf2Mappings.length,
          hasLoop: Boolean(bundle.loopAsset),
          wavMappings: bundle.wavMappings,
          sf2Mappings: bundle.sf2Mappings,
          loopMeta: bundle.loopAsset ? { hash: bundle.loopAsset.hash, name: bundle.loopAsset.name, isLooping: Boolean(bundle.loopAsset.isLooping) } : null,
          creatorState,
          sxKit,
          styleData: bundle.style
        };

        if (window.MX1ExpansionLoader?.savePackRecord) await window.MX1ExpansionLoader.savePackRecord(packRecord).catch(() => {});
        else await idbPut(STORE_PACKS, packRecord).catch(() => {});
        this.lastExpansionInfo = packRecord;
        await this.refreshInstalledPacks().catch(() => {});
        this._persistNow();

        const fileName = window.MX1ExpansionLoader.downloadMx1JsonFile(bundle, safeName);
        this.statusMessage = `Expansión exportada: ${fileName} (Kit SX #${sxKit.kitId}${sxKit.kitName ? ` · ${sxKit.kitName}` : ""}).`;
        if (this.isOpen) this._preserveScrollRender();
        return bundle;
      }
      return null;
    }

    async installMx1ExpansionFile(file) {
      if (!file) return false;
      const t0 = performance.now();
      try {
        this.statusMessage = `Instalando expansión ${file.name}...`;
        if (this.isOpen) this._preserveScrollRender();
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object") throw new Error("Archivo .mx1/.mx1.json inválido.");
        const isBundle = parsed.format === MX1_BUNDLE_FORMAT || (parsed.style && parsed.samples);
        if (!isBundle) return this.loadFromUploadedFile(file);

        if (window.MX1ExpansionLoader?.installBundleToStorageAndRack) {
          const result = await window.MX1ExpansionLoader.installBundleToStorageAndRack(
            parsed,
            file.name,
            this.audio,
            async (stylePkg, title, packRecord) => {
              this.lastExpansionInfo = packRecord || null;
              return this.applyImportedStyleSnapshot(stylePkg, title, {
                pack: packRecord,
                sxKit: parsed.sxKit || stylePkg?.sxKit || null,
                preserveRack: true,
                preserveLoop: Boolean(parsed.loopAsset?.base64),
                restoreFromPack: false
              });
            }
          );
          if (!result?.ok) return false;

          const cs = parsed.creatorState || {};
          const scopeId = result.packRecord?.packId || this._getStyleScopeId();
          if (cs.channelFx) CHANNELS.forEach((c) => { this.channelFx[c.ch] = { ...DEFAULT_FX, ...(cs.channelFx[c.ch] || {}) }; });
          SF2_CHANNELS.forEach((ch) => {
            const fromRack = this.audio?.sf2Rack?.getChannelMeta?.(ch, scopeId);
            const fromMap = Array.isArray(parsed.sf2Mappings) ? parsed.sf2Mappings.find((m) => Number(m?.channel) === ch) : null;
            if (fromRack) this.channelSf2[ch] = fromRack;
            else if (fromMap) this.channelSf2[ch] = { ...(fromMap.meta || {}), name: fromMap.name || `ch${ch}.sf2`, size: Number(fromMap.size) || 0, hash: fromMap.hash || null, scope: scopeId };
            else this.channelSf2[ch] = cs.channelSf2?.[ch] ? { ...cs.channelSf2[ch] } : null;
            if (this.sty?.channelSf2) this.sty.channelSf2[ch] = this.channelSf2[ch] ? { ...this.channelSf2[ch] } : null;
            if (this.audio?.channelSf2) this.audio.channelSf2[ch] = this.channelSf2[ch] ? { ...this.channelSf2[ch] } : null;
          });
          if (cs.drumNoteVolumes) {
            this.drumNoteVolumes = {};
            DRUM_PADS.forEach((p) => { this.drumNoteVolumes[p.note] = cs.drumNoteVolumes?.[p.note] ?? 1.0; });
          }
          if (Array.isArray(cs.mutedChannels)) this.mutedChannels = new Set(cs.mutedChannels.map(Number));
          if (Array.isArray(cs.soloChannels)) this.soloChannels = new Set(cs.soloChannels.map(Number));

          const sxImported = cs.samplingPadSX || parsed.style?.mixer?.samplingPadSX || this.sty?.samplingPadSX || null;
          const sxKit = parsed.sxKit || parsed.style?.sxKit || result.packRecord?.sxKit || null;
          await this._restoreAssignedSxKit(sxKit, sxImported, { notify: false });
          if ((result.restoredWav ?? 0) === 0 && sxKit?.pads?.some((p) => p?.audioBase64)) {
            await this._restoreAssignedSxKit(sxKit, sxImported, { notify: true });
          }
          await this._syncPackSoundsToSamplingPadSX(result.packRecord || parsed, parsed.samples || null);
          this._syncAudioAudibilityAndFx();

          if (!parsed.loopAsset?.base64) {
            if (this.loopBufferSource) {
              try { this.loopBufferSource.stop(); } catch (_) {}
              try { this.loopBufferSource.disconnect(); } catch (_) {}
              this.loopBufferSource = null;
            }
            this.loopAudioBuffer = null;
            this.loopWavBlob = null;
            this.loopName = "";
          } else if (this.audio?.ctx) {
            try {
              const loopBlob = base64ToBlob(parsed.loopAsset.base64, parsed.loopAsset.mime || "audio/wav");
              if (this.loopBufferSource) {
                try { this.loopBufferSource.stop(); } catch (_) {}
                try { this.loopBufferSource.disconnect(); } catch (_) {}
                this.loopBufferSource = null;
              }
              this.loopWavBlob = loopBlob;
              this.loopName = parsed.loopAsset.name || "loop.wav";
              this.loopAudioBuffer = await this.audio.ctx.decodeAudioData(await loopBlob.arrayBuffer());
            } catch (_) {}
          }

          this.lastExpansionInfo = result.packRecord;
          await this.refreshInstalledPacks();
          this._persistNow();
          const elapsedMs = Math.round(performance.now() - t0);
          const sf2Count = result.restoredSf2 ?? (Array.isArray(parsed.sf2Mappings) ? parsed.sf2Mappings.length : 0);
          const wavTotal = (result.restoredWav ?? 0) + (result.restoredWavRack === undefined ? (result.restoredSxKits || 0) : 0);
          this.statusMessage = `Expansión ${file.name} instalada en ${elapsedMs} ms (${wavTotal} WAV, ${sf2Count} SF2, FX y loop listos).`;
          this.onChange();
          if (this.isOpen) this._preserveScrollRender();
          return true;
        }
        return false;
      } catch (err) {
        this.statusMessage = `Error al instalar .mx1: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
    }

    async applyImportedStyleSnapshot(data, label = "", opts = {}) {
      if (!data || !this.sty) return false;
      let normalized = data;
      let migratedFrom = null;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(data);
        if (!res.ok || !res.style) {
          this.statusMessage = res.error || "Estilo inválido.";
          if (this.isOpen) this._preserveScrollRender();
          return false;
        }
        normalized = res.style;
        migratedFrom = res.migratedFrom;
      }

      const matchedPack = opts.restoreFromPack !== false ? (opts.pack || await this._findPackForStyle(normalized)) : (opts.pack || null);
      const scopeId = matchedPack?.packId || normalized.meta?.activePackId || `style_${Date.now().toString(36)}`;
      normalized.meta = { ...(normalized.meta || {}), activePackId: scopeId };
      this.audio?.wavRack?.setScope?.(scopeId);
      this.audio?.sf2Rack?.setScope?.(scopeId);

      const clearRack = opts.preserveRack !== true && opts.restoreFromPack === false && !matchedPack;
      const preserveLoop = opts.preserveLoop === true || Boolean(matchedPack?.loopMeta?.hash);
      await this._resetRuntimeAudioState(clearRack, preserveLoop);

      const mixer = this._deepClone(normalized.mixer || {});
      const programs = this._deepClone(mixer.channelPrograms || {});
      const banks = this._deepClone(mixer.channelBanks || {});

      this.sty.applySnapshot?.(normalized);
      this.sty.activePackId = scopeId;

      this.channelFx = {};
      CHANNELS.forEach((c) => { this.channelFx[c.ch] = { ...DEFAULT_FX, ...(mixer.channelFx?.[c.ch] || {}) }; });
      this.channelSf2 = {};
      SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = mixer.channelSf2?.[ch] ? { ...mixer.channelSf2[ch] } : null; });
      this.drumNoteVolumes = {};
      DRUM_PADS.forEach((p) => { this.drumNoteVolumes[p.note] = mixer.drumNoteVolumes?.[p.note] ?? 1.0; });
      this.mutedChannels = new Set(Array.isArray(mixer.mutedChannels) ? mixer.mutedChannels.map(Number) : []);
      this.soloChannels = new Set(Array.isArray(mixer.soloChannels) ? mixer.soloChannels.map(Number) : []);

      const sxImported = mixer.samplingPadSX || matchedPack?.creatorState?.samplingPadSX || null;
      const sxKit = opts.sxKit || data?.sxKit || normalized.sxKit || matchedPack?.sxKit || null;
      await this._restoreAssignedSxKit(sxKit, sxImported, { notify: false });

      let restoredWav = 0;
      let restoredSf2 = 0;
      if (opts.restoreFromPack !== false && matchedPack) {
        this.lastExpansionInfo = matchedPack;
        const restored = await this._restorePackMediaAndLoop(matchedPack, null, scopeId);
        restoredWav = restored.restoredWav;
        restoredSf2 = restored.restoredSf2;
        await this._syncPackSoundsToSamplingPadSX(matchedPack, null);
      }

      if (this.audio) {
        this.sty.syncToAudioEngine?.(this.audio);
        await this.audio.loadStylePackage?.(normalized);
        this.sty.channelPrograms = { ...programs };
        this.sty.channelBanks = { ...banks };
        CHANNELS.forEach((c) => { this.audio.setChannelProgram?.(c.ch, programs[c.ch] ?? c.defaultProg, banks[c.ch] ?? 0); });
        DRUM_PADS.forEach((p) => { this.audio.setDrumPadVolume?.(p.note, this.getDrumNoteVolume(p.note)); });
        this._syncAudioAudibilityAndFx();
        if (this.audio.ctx) this.audio.wavRack?.decodePendingBuffers?.(this.audio.ctx);
      }

      this.selectedBar = 0;
      this.selectedStepForInspect = null;
      this.previewChord = this.sty.currentChord || "C";
      this._persistNow();
      this.statusMessage = `Estilo cargado${label ? `: ${label}` : ""}${restoredWav ? ` (${restoredWav} WAV` : ""}${restoredSf2 ? `${restoredWav ? ", " : " ("}${restoredSf2} SF2` : ""}${(restoredWav || restoredSf2) ? " restaurados)" : ""}${migratedFrom ? ` (migrado de ${migratedFrom})` : ""}.`;
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
      return true;
    }

    async loadSavedStyleById(id) {
      await this.refreshSavedStyles();
      const item = this.savedStyles.find((s) => s.id === id);
      if (!item?.styleData) return false;
      const pack = await this._findPackForStyle(item);
      return this.applyImportedStyleSnapshot(item.styleData, item.label, { pack, restoreFromPack: true });
    }

    triggerLoadStyleFile() {
      let input = document.getElementById("scLoadStyleInput");
      if (!input) {
        input = document.createElement("input");
        input.type = "file";
        input.id = "scLoadStyleInput";
        input.accept = ".mx1.json,.mx1,.json,.sty,application/json,*/*";
        input.className = "sc-file-input-offscreen";
        document.body.appendChild(input);
        input.addEventListener("change", async (e) => {
          const file = e.target.files?.[0];
          if (file) {
            if (/\.mx1(\.json)?$/i.test(file.name)) await this.installMx1ExpansionFile(file);
            else await this.loadFromUploadedFile(file);
          }
          e.target.value = "";
        });
      }
      input.value = "";
      input.click();
    }

    async loadFromUploadedFile(file) {
      if (!file) return false;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object") throw new Error("JSON inválido.");
        if (parsed.format === MX1_BUNDLE_FORMAT || (parsed.style && parsed.samples)) return this.installMx1ExpansionFile(file);
        const stylePayload = parsed.styleData && typeof parsed.styleData === "object" ? parsed.styleData : parsed;
        return this.applyImportedStyleSnapshot(stylePayload, parsed.label || parsed.meta?.styleName || parsed.styleName || file.name, {
          sxKit: parsed.sxKit || stylePayload.sxKit || null
        });
      } catch (err) {
        this.statusMessage = `Error al cargar archivo: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
        return false;
      }
    }

    _downloadJson(rawTitle, ext, payload, statusPrefix) {
      this._persistNow();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = String(rawTitle || "mx1_style").toLowerCase().replace(/[^a-z0-9-_]+/gi, "_");
      a.href = url;
      a.download = `${safeName}.${ext}`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      const timer = setTimeout(() => { this._downloadTimers.delete(timer); a.remove(); URL.revokeObjectURL(url); }, 1500);
      this._downloadTimers.add(timer);
      this.statusMessage = `${statusPrefix} (${safeName}.${ext}).`;
      if (this.isOpen) this._preserveScrollRender();
    }

    async saveStyleBackup(label = "") {
      if (!this.sty) return;
      this._persistNow();
      const nowMs = Date.now();
      const activePackId = this._getStyleScopeId();
      const pkg = this.exportStylePackage();
      const clonedPkg = this._deepClone(pkg);
      clonedPkg.meta = { ...(clonedPkg.meta || {}), activePackId };

      const record = {
        id: `mx1_style_${nowMs}`,
        label: label || `${clonedPkg.meta?.styleName || "MX1 Style"} (${clonedPkg.meta?.tempo || 120} BPM)`,
        savedAt: new Date(nowMs).toLocaleString(),
        createdAt: nowMs,
        packId: activePackId,
        styleData: clonedPkg
      };
      const savedIdb = await idbPut(STORE_BACKUPS, record).then(() => true).catch(() => false);
      await this.refreshSavedStyles();
      this.statusMessage = savedIdb ? `Guardado: ${record.label}` : "Error al guardar en navegador.";
      this.onChange();
      if (this.isOpen) this._preserveScrollRender();
    }

    open(wakeAudio = false) {
      this.isOpen = true;
      this.isLibraryView = false;
      this._bindSamplingPadSXCallbacks();
      this._syncRackScope();
      if (wakeAudio) {
        this._wakeAudio();
        this._syncAudioAudibilityAndFx();
      }
      this.sty?.setCreatorFullScreen?.(true);
      const overlay = this._getOverlay();
      overlay.hidden = false;
      overlay.classList.add("open");
      overlay.style.touchAction = "manipulation";
      document.documentElement.classList.add("sc-modal-open");
      document.body.classList.add("sc-modal-open");
      window.removeEventListener("keydown", this._boundKeyDown);
      window.addEventListener("keydown", this._boundKeyDown);
      this.render();
    }

    close() {
      this._persistNow();
      this.isOpen = false;
      this.isLibraryView = true;
      this.pressedKbdNotes.clear();
      this.activeChordKeys.clear();
      if (this.loopBufferSource) {
        try { this.loopBufferSource.stop(); } catch (_) {}
        try { this.loopBufferSource.disconnect(); } catch (_) {}
        this.loopBufferSource = null;
      }
      this._downloadTimers.forEach((timer) => clearTimeout(timer));
      this._downloadTimers.clear();
      this.sty?.setCreatorFullScreen?.(false);
      document.documentElement.classList.remove("sc-modal-open");
      document.body.classList.remove("sc-modal-open");
      const overlay = this._getOverlay();
      overlay.classList.add("open");
      overlay.hidden = false;
      this.renderLibraryView(overlay);
      this.onChange();
    }

    async renderLibraryView(overlay = this._getOverlay()) {
      await Promise.all([this.refreshSavedStyles(), this.refreshInstalledPacks()]).catch(() => {});
      const items = Array.isArray(this.savedStyles) ? this.savedStyles : [];
      const packs = Array.isArray(this.installedPacks) ? this.installedPacks : [];

      overlay.innerHTML = `
        <div class="sc-window" role="dialog" aria-label="Estilos y expansiones MX1">
          <header class="sc-header">
            <div class="sc-title-group">
              <span class="sc-badge is-mx1">MX1 • EXPANSIONES .MX1.JSON</span>
              <span class="sc-status-text">${packs.length} pack(s) • ${items.length} respaldo(s)</span>
            </div>
            <div class="sc-header-actions">
              <button type="button" class="sc-btn is-primary" data-lib-action="open-creator">✎ Editor</button>
              <button type="button" class="sc-btn" data-lib-action="new-style">✚ Nuevo</button>
              <button type="button" class="sc-btn is-mx1" data-lib-action="load-mx1">⬆ Instalar .MX1.JSON</button>
              <button type="button" class="sc-btn" data-lib-action="load-file">📂 Cargar .JSON / .STY</button>
              <button type="button" class="sc-btn" data-lib-action="hide-overlay">Ocultar lista</button>
            </div>
          </header>
          <div class="sc-grid-panel" style="overflow-y:auto;">
            <div class="sc-panel-title">EXPANSIONES .MX1.JSON INSTALADAS</div>
            ${packs.length ? packs.map((p) => `
              <div class="sc-voice-box">
                <div class="sc-panel-header-row">
                  <div>
                    <strong>${this._esc(p.title || p.fileName)}</strong>
                    <div class="sc-sample-status">${this._esc(p.installedAt || "")} • ${p.sampleCount || 0} WAV únicos • ${p.sf2MappingCount || 0} SF2 • ${p.hasLoop ? "Con loop" : "Sin loop"}</div>
                  </div>
                  <div class="sc-row-gap">
                    <button type="button" class="sc-btn sc-small is-mx1" data-lib-action="install-pack" data-pack-id="${this._esc(p.packId)}">Montar Pack</button>
                    <button type="button" class="sc-btn sc-small" data-lib-action="export-pack" data-pack-id="${this._esc(p.packId)}">⬇ .MX1.JSON</button>
                    <button type="button" class="sc-btn sc-small is-danger" data-lib-action="delete-pack" data-pack-id="${this._esc(p.packId)}">🗑</button>
                  </div>
                </div>
              </div>
            `).join("") : `<div class="sc-sample-status">Sin expansiones .MX1.JSON instaladas aún.</div>`}

            <div class="sc-panel-title" style="margin-top:8px;">RESPALDOS DE ESTILO</div>
            ${items.length ? items.map((item) => `
              <div class="sc-voice-box">
                <div class="sc-panel-header-row">
                  <div>
                    <strong>${this._esc(item.label || item.styleData?.meta?.styleName || "Estilo MX1")}</strong>
                    <div class="sc-sample-status">${this._esc(item.savedAt || "")} • ${item.packId ? `Pack ${this._esc(item.packId)}` : "Sin pack"}</div>
                  </div>
                  <div class="sc-row-gap">
                    <button type="button" class="sc-btn sc-small is-primary" data-lib-action="load-id" data-id="${this._esc(item.id)}">Cargar y editar</button>
                    <button type="button" class="sc-btn sc-small" data-lib-action="export-id" data-id="${this._esc(item.id)}">⬇ .STY.JSON</button>
                    <button type="button" class="sc-btn sc-small is-danger" data-lib-action="delete-id" data-id="${this._esc(item.id)}">🗑</button>
                  </div>
                </div>
              </div>
            `).join("") : `<div class="sc-voice-box"><div class="sc-sample-status">Aún no hay estilos guardados.</div></div>`}
          </div>
        </div>
      `;

      overlay.querySelectorAll("[data-lib-action]").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.preventDefault();
          const action = btn.getAttribute("data-lib-action");
          const id = btn.getAttribute("data-id");
          const packId = btn.getAttribute("data-pack-id");

          if (action === "open-creator") this.open(true);
          else if (action === "new-style") { await this.createNewBlankStyle(); this.open(true); }
          else if (action === "load-mx1" || action === "load-file") this.triggerLoadStyleFile();
          else if (action === "hide-overlay") {
            this.isLibraryView = false;
            window.removeEventListener("keydown", this._boundKeyDown);
            overlay.classList.remove("open");
            overlay.hidden = true;
            overlay.innerHTML = "";
          } else if (action === "install-pack" && packId) {
            const pack = this.installedPacks.find((p) => p.packId === packId);
            if (pack?.styleData) {
              const ok = await this.applyImportedStyleSnapshot(pack.styleData, pack.title, { pack, sxKit: pack.sxKit || null, restoreFromPack: true });
              if (ok) this.open(true);
            }
          } else if (action === "export-pack" && packId) {
            const pack = this.installedPacks.find((p) => p.packId === packId);
            if (pack?.styleData) await this.exportMx1ExpansionFile({ ...pack.styleData, sxKit: pack.sxKit || pack.styleData.sxKit || null }, pack.title);
          } else if (action === "delete-pack" && packId) {
            await this.deleteInstalledPack(packId);
            this.renderLibraryView(overlay);
          } else if (action === "load-id" && id) {
            const ok = await this.loadSavedStyleById(id);
            if (ok) this.open(true);
          } else if (action === "export-id" && id) {
            const item = this.savedStyles.find((s) => s.id === id);
            if (item?.styleData) this._downloadJson(item.styleData.meta?.styleName || item.label || "mx1_style", "sty.json", item.styleData, "Estilo MX1 exportado");
          } else if (action === "delete-id" && id) {
            await this.deleteSavedStyle(id);
            this.renderLibraryView(overlay);
          }
        });
      });
    }

    _handleKeyDown(e) {
      if (e.key !== "Escape") return;
      if (this.samplingPadSX?.modalOpen) {
        e.preventDefault();
        this.samplingPadSX.closeModal();
        return;
      }
      if (this.isOpen) { e.preventDefault(); this.close(); }
      else if (this.isLibraryView) {
        e.preventDefault();
        const overlay = this._getOverlay();
        this.isLibraryView = false;
        window.removeEventListener("keydown", this._boundKeyDown);
        overlay.classList.remove("open");
        overlay.hidden = true;
        overlay.innerHTML = "";
      }
    }

    _getOverlay() {
      let overlay = document.getElementById("styleCreatorOverlay");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "styleCreatorOverlay";
        overlay.className = "sc-fullscreen-overlay";
        document.body.appendChild(overlay);
      }
      return overlay;
    }

    setActiveStep(stepIdx) {
      this.activeStep = typeof stepIdx === "number" ? stepIdx : -1;
      if (this.samplingPadSX?.modalOpen) {
        this.samplingPadSX._updateLcd?.();
      }
      if (!this.isOpen) return;
      this._getOverlay().querySelectorAll("[data-step-idx]").forEach((el) => {
        el.classList.toggle("is-playhead", Number(el.getAttribute("data-step-idx")) === this.activeStep);
      });
    }

    async _loadLoopFile(file) {
      const ctx = this._wakeAudio()?.ctx;
      if (!ctx || !file) return;
      try {
        const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
        this.loopWavBlob = file;
        this.loopAudioBuffer = decoded;
        this.loopName = file.name;
        this.statusMessage = `Loop cargado: ${file.name}`;
        this._toggleLoopPlayback(true);
      } catch (err) {
        this.statusMessage = `Error al decodificar loop: ${err?.message || err}`;
        if (this.isOpen) this._preserveScrollRender();
      }
    }

    _toggleLoopPlayback(forceStart = false) {
      if (this.loopBufferSource) {
        try { this.loopBufferSource.stop(); } catch (_) {}
        try { this.loopBufferSource.disconnect(); } catch (_) {}
        this.loopBufferSource = null;
        if (!forceStart) {
          this.statusMessage = "Loop detenido.";
          this._preserveScrollRender();
          return;
        }
      }
      const ctx = this._wakeAudio()?.ctx;
      if (!ctx || !this.loopAudioBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = this.loopAudioBuffer;
      src.loop = true;
      src.connect(this.audio?.masterGain || ctx.destination);
      src.start();
      this.loopBufferSource = src;
      this.statusMessage = `Loop reproduciendo: ${this.loopName || "WAV"}`;
      this._preserveScrollRender();
    }

    _triggerAcompFromMidi(midiNote) {
      if (!this.acompKbdEnabled || !this.sty) return;
      const symbol = this._detectChordFromPressedKeys(midiNote);
      this._wakeAudio();
      if (this.acompEnabled) {
        this.previewChord = symbol;
        this.sty.setChord?.(symbol);
        const voicing = typeof this.sty.getChordVoicing === "function" ? this.sty.getChordVoicing(symbol, midiNote + 12, 0) : [midiNote, midiNote + 4, midiNote + 7];
        const bassNote = clampNum(36 + (Number(midiNote) % 12), 28, 55, 36);
        if (this.isChannelAudible(11)) this.audio?.triggerChannelNote?.({ channel: 11, note: bassNote, velocity: 105, durSec: 0.45, prog: this.sty.channelPrograms?.[11] ?? 33, sf2: this.getChannelSf2(11), bus: "accompaniment" });
        [12, 13, 14].forEach((ch) => {
          if (!this.isChannelAudible(ch)) return;
          voicing.slice(0, 3).forEach((n, idx) => this.audio?.triggerChannelNote?.({ channel: ch, note: n, velocity: 82 - idx * 8, durSec: 0.38, prog: this.sty.channelPrograms?.[ch] ?? 0, sf2: this.getChannelSf2(ch), bus: "accompaniment" }));
        });
      }
      const badge = this._getOverlay().querySelector("#scAcompChordBadge");
      if (badge) badge.textContent = symbol;
    }

    _getChannelInfo(ch = this.selectedChannel) { return CHANNELS.find((c) => c.ch === Number(ch)) || CHANNELS[0]; }

    _getStepsArray(ch = this.selectedChannel, section = null) {
      if (!this.sty) return [];
      const sec = section || this.sty.currentSection || "MAIN A";
      const expectedLen = this._getCurrentSectionBars(sec) * 16;
      this.sty.patterns = this.sty.patterns || {};
      this.sty.patterns[sec] = this.sty.patterns[sec] || {};
      const existing = Array.isArray(this.sty.patterns[sec][ch]) ? this.sty.patterns[sec][ch] : [];
      if (existing.length < expectedLen) this.sty.patterns[sec][ch] = existing.concat(Array.from({ length: expectedLen - existing.length }, () => []));
      return this.sty.patterns[sec][ch];
    }

    _findStepEvent(stepsArr, stepIdx, note) {
      const list = Array.isArray(stepsArr[stepIdx]) ? stepsArr[stepIdx] : [];
      return list.find((item) => parseEv(item).note === note) || null;
    }

    _playChannelPreviewNote(ch, rawNote, velocity = 100, gateSteps = 1) {
      const channel = Number(ch);
      if (!this.isChannelAudible(channel)) return;
      const eng = this._wakeAudio();
      const info = this._getChannelInfo(channel);
      const note = info.role === "drum" ? Number(rawNote) : clampNum(Number(rawNote) + this.getChannelOctave(channel) * 12, 0, 127, 60);
      const fx = this.getChannelFx(channel);
      const padMul = info.role === "drum" ? this.getDrumNoteVolume(note) : 1.0;
      const effVel = clampNum((Number(velocity) || 100) * (info.role === "drum" ? 1.0 : fx.volume) * padMul, 1, 127, 100);
      const stepSec = 60 / (Number(this.sty?.tempo) || 128) / 4;
      const durSec = fx.cutTail ? Math.max(0.05, stepSec * 0.45) : Math.max(0.12, (Number(gateSteps) || 1) * stepSec + fx.release * 0.35);
      eng?.triggerChannelNote?.({
        channel,
        note,
        velocity: effVel,
        durSec,
        prog: this.sty?.channelPrograms?.[channel] ?? info.defaultProg,
        bank: this.sty?.channelBanks?.[channel] ?? 0,
        sf2: this.getChannelSf2(channel),
        bus: info.role === "drum" ? "drums" : (channel === 11 ? "accompaniment" : "lead"),
        preScaledVel: true
      });
    }

    _getInspectedData(stepsArr) {
      if (!this.selectedStepForInspect) return null;
      const matched = this._findStepEvent(stepsArr, this.selectedStepForInspect.stepIdx, this.selectedStepForInspect.note);
      return matched ? { stepIdx: this.selectedStepForInspect.stepIdx, ...parseEv(matched) } : null;
    }

    _renderInspectorHtml(inspected) {
      if (!inspected) return `<div class="sc-sample-status">Toca una nota activa para editar su vel/gate.</div>`;
      return `
        <div class="sc-sample-status">Paso <strong>${inspected.stepIdx + 1}</strong> (${midiToNoteLabel(inspected.note, this.useFlats)} • MIDI ${inspected.note}):</div>
        <div class="sc-row-gap">
          <label class="sc-inline-label">Vel <input type="number" id="scInspectedVel" class="sc-input sc-mini" min="1" max="127" value="${inspected.vel}" /></label>
          <label class="sc-inline-label">Gate <input type="number" id="scInspectedGate" class="sc-input sc-mini" min="0.25" max="16" step="0.25" value="${inspected.gateSteps}" /></label>
        </div>
      `;
    }

    _refreshSingleCellAndInspector(stepIdx, note) {
      const overlay = this._getOverlay();
      const sec = this.sty?.currentSection || "MAIN A";
      const stepsArr = this._getStepsArray(this.selectedChannel, sec);
      const matched = this._findStepEvent(stepsArr, stepIdx, note);
      const ev = matched ? parseEv(matched) : null;
      const active = Boolean(ev);
      const inspected = this._getInspectedData(stepsArr);
      overlay.querySelectorAll(`.sc-step-cell[data-step-idx="${stepIdx}"][data-note="${note}"]`).forEach((cell) => {
        cell.classList.toggle("is-active", active);
        cell.classList.toggle("is-inspected", Boolean(inspected && inspected.stepIdx === stepIdx && inspected.note === note));
        cell.textContent = active ? (ev.gateSteps > 1 ? `●${ev.gateSteps}` : "●") : "";
      });
      const inspBox = overlay.querySelector("#scInspectorBox");
      if (inspBox) {
        inspBox.innerHTML = this._renderInspectorHtml(inspected);
        this._bindInspectorInputs(overlay, inspected);
      }
    }

    _renderVerticalFader(key, label, val, min, max, step, suffix = "") {
      const num = Number(val) || 0;
      const disp = step >= 1 ? `${Math.round(num)}${suffix}` : `${num.toFixed(2)}${suffix}`;
      return `
        <div class="sc-v-fader">
          <span class="sc-v-val">${this._esc(disp)}</span>
          <input type="range" class="sc-v-slider" data-wav-fx="${key}" min="${min}" max="${max}" step="${step}" value="${num}" />
          <span>${this._esc(label)}</span>
        </div>
      `;
    }

    _renderWavDrawerTabHtml(chInfo, activePadObj, wavNote, wavParams) {
      if (!this.wavPanelOpen) return "";
      const isDrum = chInfo.role === "drum";
      const isBass = Number(this.selectedChannel) === 11;
      const isGuitar = Number(this.selectedChannel) === 12;
      const supportsSf2 = this._supportsSf2Channel(this.selectedChannel);
      const currentSf2 = supportsSf2 ? this.getChannelSf2(this.selectedChannel) : null;
      const hasWav = Boolean(this.audio?.wavRack?.hasWav?.(this.selectedChannel, wavNote));
      const chFx = this.getChannelFx(this.selectedChannel);
      const activeVol = isDrum ? this.getDrumNoteVolume(activePadObj.note) : chFx.volume;
      const activeVolPct = Math.round(clampNum(activeVol, 0, 1.5, 1) * 100);
      const volLabel = isDrum ? `Vol ${activePadObj.shortLabel || `PAD ${activePadObj.padIndex || ""}`}` : "Vol";

      const extraFaders = [
        isBass ? this._renderVerticalFader("bassDrive", "Drive", wavParams.bassDrive, 0, 1, 0.02) : "",
        isBass ? this._renderVerticalFader("bassSub", "Sub", wavParams.bassSub, 0, 12, 0.5, "dB") : "",
        isBass ? this._renderVerticalFader("bassComp", "Comp", wavParams.bassComp, 0, 1, 0.02) : "",
        isGuitar ? this._renderVerticalFader("gtrDrive", "Drive", wavParams.gtrDrive, 0, 1, 0.02) : "",
        isGuitar ? this._renderVerticalFader("gtrTone", "Tone", wavParams.gtrTone, -12, 12, 0.5, "dB") : "",
        isGuitar ? this._renderVerticalFader("gtrChorus", "Chrs", wavParams.gtrChorus, 0, 1, 0.02) : ""
      ].join("");

      const fadersHtml = wavParams.enabled ? `
        <div class="sc-vertical-faders-row">
          ${this._renderVerticalFader("startPct", "Inicio", wavParams.startPct, 0, 95, 1, "%")}
          ${this._renderVerticalFader("endPct", "Final", wavParams.endPct, 5, 100, 1, "%")}
          ${this._renderVerticalFader("eqLow", "Low", wavParams.eqLow, -12, 12, 0.5, "dB")}
          ${this._renderVerticalFader("eqMid", "Mid", wavParams.eqMid, -12, 12, 0.5, "dB")}
          ${this._renderVerticalFader("eqHigh", "High", wavParams.eqHigh, -12, 12, 0.5, "dB")}
          ${this._renderVerticalFader("attack", "Atk", wavParams.attack, 0, 0.4, 0.005, "s")}
          ${this._renderVerticalFader("release", "Rel", wavParams.release, 0.01, 1.5, 0.01, "s")}
          ${this._renderVerticalFader("delay", "Dly", wavParams.delay, 0, 1, 0.02)}
          ${this._renderVerticalFader("echo", "Echo", wavParams.echo, 0, 1, 0.02)}
          ${this._renderVerticalFader("reverb", "Rev", wavParams.reverb, 0, 1, 0.02)}
          ${extraFaders}
        </div>
      ` : `<div class="sc-sample-status">FX/EQ apagados (OFF).</div>`;

      const sourceLabel = [
        hasWav ? `WAV: ${this._esc(wavParams.name || "activo")}` : "Sin WAV",
        supportsSf2 ? (currentSf2 ? `SF2: ${this._esc(currentSf2.name || "activo")}` : "Sin SF2") : null
      ].filter(Boolean).join(" • ");

      return `
        <div class="sc-faders-drawer-tab" role="region" aria-label="Pestaña de Faders WAV / SF2 / FX">
          <div class="sc-faders-drawer-header">
            <div class="sc-row-gap">
              <span class="sc-badge is-mx1">FADERS</span>
              <span class="sc-sample-status"><strong>${isDrum ? this._esc(activePadObj.label) : chInfo.name}</strong> • ${sourceLabel}</span>
            </div>
            <div class="sc-row-gap">
              <label class="sc-inline-label" title="${isDrum ? `Volumen de ${activePadObj.label}` : "Volumen general del canal"}">
                ${this._esc(volLabel)} <input type="range" id="scChannelVolSlider" min="0" max="1.5" step="0.01" value="${clampNum(activeVol, 0, 1.5, 1)}" />
                <strong id="scChannelVolVal">${activeVolPct}%</strong>
              </label>
              <button type="button" class="sc-chip ${wavParams.enabled ? "is-active" : ""}" data-sc-action="toggle-wav-enabled">${wavParams.enabled ? "ON" : "OFF"}</button>
              <button type="button" class="sc-btn sc-small is-primary" data-sc-action="load-wav">📂 WAV</button>
              ${supportsSf2 ? `<button type="button" class="sc-btn sc-small is-mx1" data-sc-action="load-sf2">🎼 SF2</button>` : ""}
              <button type="button" class="sc-btn sc-small" data-sc-action="preview-wav">▶ Test</button>
              <button type="button" class="sc-btn sc-small" data-sc-action="reset-wav-fx">↺ Reset</button>
              <button type="button" class="sc-btn sc-small is-danger" data-sc-action="clear-wav">🗑 WAV</button>
              ${supportsSf2 && currentSf2 ? `<button type="button" class="sc-btn sc-small is-danger" data-sc-action="clear-sf2">🗑 SF2</button>` : ""}
              <button type="button" class="sc-btn sc-small is-danger" data-sc-action="toggle-wav-panel" title="Cerrar pestaña">✕</button>
            </div>
          </div>
          ${fadersHtml}
        </div>
      `;
    }

    _renderTwoOctaveKeyboardHtml() {
      if (!this.acompKbdEnabled) {
        return `
          <div class="sc-acomp-kbd-wrap is-collapsed">
            <span class="sc-panel-title">TECLADO ACOMP (2 OCT)</span>
            <button type="button" class="sc-chip" data-sc-action="toggle-acomp-kbd">OFF</button>
          </div>
        `;
      }
      const whites = KBD_2OCT_NOTES.filter((k) => !k.isBlack);
      const blacks = KBD_2OCT_NOTES.filter((k) => k.isBlack);
      const whiteCount = whites.length;
      const blackPosMap = { 49: 0.68, 51: 1.72, 54: 3.68, 56: 4.70, 58: 5.74, 61: 7.68, 63: 8.72, 66: 10.68, 68: 11.70, 70: 12.74 };
      return `
        <div class="sc-acomp-kbd-wrap is-open">
          <div class="sc-acomp-kbd-bar">
            <div class="sc-row-gap">
              <span class="sc-panel-title">TECLADO ACOMP (2 OCT)</span>
              <span class="sc-badge" id="scAcompChordBadge">${this._esc(this.previewChord || "C")}</span>
              <button type="button" class="sc-chip ${this.acompEnabled ? "is-active" : ""}" data-sc-action="toggle-kbd-acomp">ACOMP</button>
              <button type="button" class="sc-btn sc-small" data-sc-action="load-loop">🔁 Loop</button>
              <button type="button" class="sc-btn sc-small" data-sc-action="toggle-loop-play">${this.loopBufferSource ? "■ Loop" : "▶ Loop"}</button>
            </div>
            <button type="button" class="sc-chip is-active" data-sc-action="toggle-acomp-kbd">ON</button>
          </div>
          <div class="sc-kbd-2oct" id="scAcompKeyboard">
            ${whites.map((k) => `<button type="button" class="sc-key-white ${this.pressedKbdNotes.has(k.midi) ? "is-pressed" : ""}" data-kbd-note="${k.midi}">${midiToNoteLabel(k.midi, this.useFlats)}</button>`).join("")}
            ${blacks.map((k) => `<button type="button" class="sc-key-black ${this.pressedKbdNotes.has(k.midi) ? "is-pressed" : ""}" style="left:${((blackPosMap[k.midi] || 50) / whiteCount * 100).toFixed(2)}%" data-kbd-note="${k.midi}">${midiToNoteLabel(k.midi, this.useFlats)}</button>`).join("")}
          </div>
        </div>
      `;
    }

    render() {
      if (!this.isOpen) return;
      this._bindSamplingPadSXCallbacks();
      this._syncRackScope();
      const overlay = this._getOverlay();
      if (!this.sty) {
        overlay.innerHTML = `<div class="sc-window"><div class="sc-header"><h2>MX1 Style Creator</h2></div></div>`;
        return;
      }

      const sec = this.sty.currentSection || "MAIN A";
      const bars = this._getCurrentSectionBars(sec);
      const totalSteps = bars * 16;
      if (this.selectedBar >= bars) this.selectedBar = 0;

      const isPlayingNow = this._isPlayingNow();
      const chInfo = this._getChannelInfo(this.selectedChannel);
      const isDrum = chInfo.role === "drum";
      const stepsArr = this._getStepsArray(this.selectedChannel, sec);
      const currentProg = this.sty.channelPrograms?.[this.selectedChannel] ?? chInfo.defaultProg;
      const currentOct = this.getChannelOctave(this.selectedChannel);
      const rule = this._getChannelRuleSafe(this.selectedChannel);
      const fx = this.getChannelFx(this.selectedChannel);
      const supportsSf2 = this._supportsSf2Channel(this.selectedChannel);
      const currentSf2 = supportsSf2 ? this.getChannelSf2(this.selectedChannel) : null;
      const sxEnabled = Boolean(isDrum && this.samplingPadSX?.isEnabled?.(this.selectedChannel));
      const sxKitNum = this.samplingPadSX?.currentKit || 1;
      const sxKitName = this.samplingPadSX?.getCustomKitName?.(sxKitNum) || "";
      const sxKitLabel = sxKitName
        ? `KIT ${String(sxKitNum).padStart(2, "0")} · ${sxKitName}`
        : `KIT ${String(sxKitNum).padStart(2, "0")}/20`;

      const drumSync = isDrum ? this._getDrumPads12(stepsArr) : { pads: [], legacyPads: [] };
      const allDrumPads = drumSync.pads.concat(drumSync.legacyPads);
      const activePadObj = allDrumPads.find((p) => p.note === this.selectedDrumPadNote) || drumSync.pads[0] || { note: 36, padIndex: 1, shortLabel: "PAD 1", label: "PAD 1 (36)" };
      const barStart = this.selectedBar * 16;
      const barEnd = Math.min(totalSteps, barStart + 16);
      const wavNote = isDrum ? activePadObj.note : null;
      const wavParams = this.audio?.wavRack?.getParams(this.selectedChannel, wavNote) || { ...DEFAULT_WAV_FX, name: "" };

      const noteRows = isDrum
        ? allDrumPads.map((p) => ({ note: p.note, label: p.label, isBlack: false, isOctaveStart: false, toneSlug: p.isLegacy ? "legacy" : "pad" }))
        : MELODIC_NOTES.slice().reverse().map((m) => {
            const semi = ((m.note % 12) + 12) % 12;
            return { note: m.note, isBlack: BLACK_SEMIS.has(semi), isOctaveStart: semi === 0, toneSlug: NOTE_CLASS_SLUGS[semi] || "c", label: `${midiToNoteLabel(m.note, this.useFlats)} (${m.note})` };
          });

      const inspected = this._getInspectedData(stepsArr);

      overlay.innerHTML = `
        <div class="sc-window" role="dialog" aria-modal="true" aria-label="MX1 Style Creator">
          <header class="sc-header">
            <div class="sc-title-group">
              <span class="sc-badge is-mx1">MX1 • STYLE CREATOR</span>
              <button type="button" class="sc-btn ${isPlayingNow ? "is-active" : "is-primary"}" data-sc-action="toggle-play">${isPlayingNow ? "■ STOP" : "▶ START"}</button>
              <button type="button" class="sc-btn" data-sc-action="new-style">✚ New Style</button>
              <input type="text" id="scStyleNameInput" class="sc-input sc-style-name" value="${this._esc(this.sty.styleName || "New MX1 Style")}" />
              <label class="sc-inline-label">BPM <input type="number" id="scTempoInput" class="sc-input sc-tempo" min="40" max="280" value="${Number(this.sty.tempo) || 120}" /></label>
            </div>
            <div class="sc-header-actions">
              <button type="button" class="sc-btn ${this.sectionsOpen ? "is-active" : ""}" data-sc-action="toggle-sections">${this.sectionsOpen ? "▴ Secciones" : "▾ Secciones"}</button>
              <button type="button" class="sc-btn" data-sc-action="save-backup">💾 Guardar</button>
              <button type="button" class="sc-btn is-mx1" data-sc-action="load-mx1">⬆ .MX1.JSON</button>
              <button type="button" class="sc-btn is-mx1" data-sc-action="export-mx1">⬇ .MX1.JSON</button>
              <button type="button" class="sc-btn is-primary" data-sc-action="open-cubase-edit">Cubase Edit</button>
              <button type="button" class="sc-btn" data-sc-action="open-library">📁 Packs</button>
            </div>
          </header>

          ${this.sectionsOpen ? `
            <div class="sc-toolbar">
              <div class="sc-group">${SECTIONS.map((s) => `<button type="button" class="sc-chip ${s === sec ? "is-active" : ""}" data-sc-action="set-section" data-section="${s}">${s}</button>`).join("")}</div>
              <div class="sc-group">
                ${this._renderBarControlsHtml(bars)}
                <select id="scPreviewChordSelect" class="sc-select">${LIVE_PREVIEW_CHORDS.map((c) => `<option value="${c}" ${c === this.previewChord ? "selected" : ""}>${c}</option>`).join("")}</select>
              </div>
            </div>
          ` : ""}

          <div class="sc-body">
            <aside class="sc-sidebar">
              <div class="sc-expansion-box ${this.lastExpansionInfo ? "is-installed" : ""}">
                <div class="sc-panel-header-row"><span class="sc-panel-title">EXPANSIÓN .MX1.JSON</span><span class="sc-badge is-mx1">${this.installedPacks.length} PACK</span></div>
                <div class="sc-sample-status">${this.lastExpansionInfo ? `${this._esc(this.lastExpansionInfo.title)} • ${this.lastExpansionInfo.sampleCount || 0} WAV • ${this.lastExpansionInfo.sf2MappingCount || 0} SF2` : `Scope: ${this._esc(this._getStyleScopeId())}`}</div>
              </div>

              <div class="sc-panel-title">CANALES</div>
              <div class="sc-channel-list">
                ${CHANNELS.map((c) => {
                  const cnt = this._countChannelEvents(c.ch, sec);
                  return `
                    <div class="sc-channel-row ${!this.isChannelAudible(c.ch) ? "is-muted-state" : ""}">
                      <button type="button" class="sc-channel-item ${c.ch === this.selectedChannel ? "is-active" : ""}" data-sc-action="select-channel" data-ch="${c.ch}">
                        <span class="sc-ch-name">${c.name.replace("CH", "")}</span><span class="sc-ch-meta">${cnt}n</span>
                      </button>
                      <button type="button" class="sc-ms-btn sc-mute-btn ${this.isChannelMuted(c.ch) ? "is-active is-danger" : ""}" data-sc-action="toggle-mute" data-ch="${c.ch}">M</button>
                      <button type="button" class="sc-ms-btn sc-solo-btn ${this.isChannelSolo(c.ch) ? "is-active is-primary" : ""}" data-sc-action="toggle-solo" data-ch="${c.ch}">S</button>
                    </div>
                  `;
                }).join("")}
              </div>

              <div class="sc-panel-header-row">
                <span class="sc-panel-title">${isDrum ? "12 PADS SX • WAV / EQ / FX" : "WAV / SF2 / EQ / FX"}</span>
                <button type="button" class="sc-chip ${this.wavPanelOpen ? "is-active" : ""}" data-sc-action="toggle-wav-panel">${this.wavPanelOpen ? "ON" : "OFF"}</button>
              </div>
              ${isDrum && this.samplingPadSX ? `
                <div class="sc-row-gap">
                  <button type="button" class="sc-chip ${sxEnabled ? "is-active" : ""}" data-sc-action="toggle-sx-plugin">SX ${sxEnabled ? "ON" : "OFF"}</button>
                  <button type="button" class="sc-btn sc-small is-mx1" data-sc-action="open-sx-modal">${this._esc(sxKitLabel)}</button>
                </div>
              ` : ""}
              ${supportsSf2 ? `<div class="sc-sample-status">SF2: ${currentSf2 ? this._esc(currentSf2.name || "activo") : "ninguno (ver FADERS)"}</div>` : ""}

              <div class="sc-panel-title">VOZ / OCTAVA</div>
              <div class="sc-voice-box">
                <select id="scVoiceSelect" class="sc-select sc-full">${GM_VOICES.map((v) => `<option value="${v.prog}" ${Number(currentProg) === v.prog ? "selected" : ""}>${v.name}</option>`).join("")}</select>
                <div class="sc-row-gap">
                  <button type="button" class="sc-btn sc-small" data-sc-action="oct-down">− Oct</button>
                  <span class="sc-inline-label"><strong>${currentOct >= 0 ? `+${currentOct}` : currentOct}</strong></span>
                  <button type="button" class="sc-btn sc-small" data-sc-action="oct-up">+ Oct</button>
                  <button type="button" class="sc-btn sc-small ${fx.cutTail ? "is-danger is-active" : ""}" data-sc-action="toggle-cut-tail">✂ Cola</button>
                </div>
              </div>

              <div class="sc-panel-title">REGLAS NTR / NTT</div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <select id="scRuleNtr" class="sc-select"><option value="root" ${rule.ntr === "root" ? "selected" : ""}>Root</option><option value="melody" ${rule.ntr === "melody" ? "selected" : ""}>Melody</option><option value="fixed" ${rule.ntr === "fixed" ? "selected" : ""}>Fixed</option></select>
                  <select id="scRuleNtt" class="sc-select"><option value="chord" ${rule.ntt === "chord" ? "selected" : ""}>Chord</option><option value="melody" ${rule.ntt === "melody" ? "selected" : ""}>Melody</option><option value="bypass" ${rule.ntt === "bypass" ? "selected" : ""}>Bypass</option></select>
                </div>
              </div>

              <div class="sc-panel-title">STEP EDIT</div>
              <div class="sc-voice-box">
                <div class="sc-row-gap">
                  <label class="sc-inline-label">Vel <input type="number" id="scStepVel" class="sc-input sc-mini" min="1" max="127" value="${this.stepEditVel}" /></label>
                  <label class="sc-inline-label">Gate <input type="number" id="scStepGate" class="sc-input sc-mini" min="0.25" max="16" step="0.25" value="${this.stepEditGateSteps}" /></label>
                </div>
                <div id="scInspectorBox">${this._renderInspectorHtml(inspected)}</div>
              </div>
            </aside>

            <section class="sc-grid-panel">
              <div class="sc-grid-header">
                <div class="sc-grid-heading"><strong>${chInfo.name}</strong> — ${sec} (pasos ${barStart + 1}..${barEnd})</div>
                ${this._renderBarControlsHtml(bars)}
                <div class="sc-status-text">${this._esc(this.statusMessage)}</div>
              </div>
              <div class="sc-step-ruler">
                <div class="sc-note-col-head">${isDrum ? "Pad SX (1-12)" : "Tecla / Pad"}</div>
                ${Array.from({ length: 16 }, (_, i) => `<div class="sc-ruler-cell ${barStart + i === this.activeStep ? "is-playhead" : ""}" data-step-idx="${barStart + i}">${Math.floor(i / 4) + 1}.${(i % 4) + 1}</div>`).join("")}
              </div>
              <div class="sc-matrix-scroll">
                ${noteRows.map((row) => `
                  <div class="sc-matrix-row ${!isDrum ? `${row.isBlack ? "is-black-row" : "is-white-row"} ${row.isOctaveStart ? "is-octave-c" : ""}` : ""}">
                    <button type="button" class="sc-note-label ${!isDrum ? `${row.isBlack ? "is-black-key" : "is-white-key"} is-tone-${row.toneSlug}` : ""} ${isDrum && row.note === this.selectedDrumPadNote ? "is-selected-pad" : ""} ${row.toneSlug === "legacy" ? "is-legacy-pad" : ""}" data-sc-action="preview-note" data-note="${row.note}">${this._esc(row.label)}</button>
                    ${Array.from({ length: 16 }, (_, i) => {
                      const stepIdx = barStart + i;
                      const matched = this._findStepEvent(stepsArr, stepIdx, row.note);
                      const ev = matched ? parseEv(matched) : null;
                      const active = Boolean(ev);
                      const isInspected = inspected && inspected.stepIdx === stepIdx && inspected.note === row.note;
                      return `<button type="button" class="sc-step-cell ${active ? "is-active" : ""} ${i % 4 === 0 ? "is-beat" : ""} ${stepIdx === this.activeStep ? "is-playhead" : ""} ${isInspected ? "is-inspected" : ""}" data-sc-action="toggle-step" data-step-idx="${stepIdx}" data-note="${row.note}">${active ? (ev.gateSteps > 1 ? `●${ev.gateSteps}` : "●") : ""}</button>`;
                    }).join("")}
                  </div>
                `).join("")}
              </div>
              ${this._renderTwoOctaveKeyboardHtml()}
            </section>
          </div>
          ${this._renderWavDrawerTabHtml(chInfo, activePadObj, wavNote, wavParams)}
        </div>
      `;
      this._bindEvents(overlay, inspected, wavNote);
    }

    _countChannelEvents(ch, sec) {
      return this._getStepsArray(ch, sec).reduce((sum, step) => sum + (Array.isArray(step) ? step.length : 0), 0);
    }

    _bindInspectorInputs(overlay, inspected) {
      if (!inspected || typeof this.sty?.updateStepEvent !== "function") return;
      const sec = this.sty?.currentSection || "MAIN A";
      const bindField = (selector, patchFn) => {
        const el = overlay.querySelector(selector);
        if (!el) return;
        el.addEventListener("change", () => {
          this.sty.updateStepEvent(sec, this.selectedChannel, inspected.stepIdx, inspected.note, patchFn(el.value));
          this._persistNow();
          this.onChange();
          this._refreshSingleCellAndInspector(inspected.stepIdx, inspected.note);
        });
      };
      bindField("#scInspectedVel", (v) => ({ vel: clampNum(Math.round(Number(v)), 1, 127, 100) }));
      bindField("#scInspectedGate", (g) => ({ gateSteps: clampNum(g, 0.25, 16, 1.45) }));
    }

    _bindEvents(overlay, inspected, wavNote) {
      overlay.querySelectorAll("[data-kbd-note]").forEach((keyEl) => {
        const midi = Number(keyEl.getAttribute("data-kbd-note"));
        const press = (e) => {
          e.preventDefault();
          if (!this.acompKbdEnabled) return;
          this.pressedKbdNotes.add(midi);
          this.activeChordKeys.add(midi);
          keyEl.classList.add("is-pressed");
          this._triggerAcompFromMidi(midi);
        };
        const release = () => {
          this.pressedKbdNotes.delete(midi);
          this.activeChordKeys.delete(midi);
          keyEl.classList.remove("is-pressed");
        };
        keyEl.addEventListener("pointerdown", press);
        keyEl.addEventListener("pointerup", release);
        keyEl.addEventListener("pointerleave", release);
        keyEl.addEventListener("pointercancel", release);
      });

      const chVolSlider = overlay.querySelector("#scChannelVolSlider");
      if (chVolSlider) {
        chVolSlider.addEventListener("input", () => {
          const val = clampNum(chVolSlider.value, 0, 1.5, 1.0);
          if (this._isDrumChannel(this.selectedChannel)) this.setDrumNoteVolume(this.selectedDrumPadNote, val);
          else this.setChannelFx(this.selectedChannel, { volume: val }, false);
          const lbl = overlay.querySelector("#scChannelVolVal");
          if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
        });
      }

      overlay.querySelectorAll("[data-wav-fx]").forEach((slider) => {
        const key = slider.getAttribute("data-wav-fx");
        slider.addEventListener("input", () => {
          const val = Number(slider.value);
          this.audio?.wavRack?.updateParams?.(this.selectedChannel, wavNote, { [key]: val });
          if (SYNCED_CHANNEL_FX_KEYS.has(key)) this.setChannelFx(this.selectedChannel, { [key]: val }, false);
          const valEl = slider.parentElement?.querySelector(".sc-v-val");
          if (valEl) {
            const step = Number(slider.step) || 0.01;
            const suffix = key === "startPct" || key === "endPct" ? "%" : (key.startsWith("eq") || key === "bassSub" || key === "gtrTone" ? "dB" : (key === "attack" || key === "release" ? "s" : ""));
            valEl.textContent = step >= 1 ? `${Math.round(val)}${suffix}` : `${val.toFixed(2)}${suffix}`;
          }
        });
      });

      overlay.querySelectorAll(".sc-step-cell, .sc-note-label").forEach((el) => {
        el.addEventListener("click", (e) => {
          e.preventDefault();
          this._wakeAudio();
          const action = el.getAttribute("data-sc-action");
          const sec = this.sty.currentSection || "MAIN A";
          if (action === "toggle-step") {
            const stepIdx = this._quantizeStepIndex(Number(el.getAttribute("data-step-idx")));
            const note = Number(el.getAttribute("data-note"));
            if (this._isDrumChannel(this.selectedChannel)) this.selectedDrumPadNote = note;
            const matched = this._findStepEvent(this._getStepsArray(this.selectedChannel, sec), stepIdx, note);
            if (matched && this.selectedStepForInspect?.stepIdx === stepIdx && this.selectedStepForInspect?.note === note) {
              this.sty.toggleStepNote(sec, this.selectedChannel, stepIdx, note);
              this.selectedStepForInspect = null;
            } else {
              if (!matched) this.sty.toggleStepNote(sec, this.selectedChannel, stepIdx, note, { vel: this.stepEditVel, gateSteps: this.stepEditGateSteps });
              this.selectedStepForInspect = { stepIdx, note };
              this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
            }
            this._persistNow();
            this.onChange();
            this._refreshSingleCellAndInspector(stepIdx, note);
          } else if (action === "preview-note") {
            const note = Number(el.getAttribute("data-note"));
            if (this._isDrumChannel(this.selectedChannel)) {
              this.selectedDrumPadNote = note;
              this._preserveScrollRender();
            }
            this._playChannelPreviewNote(this.selectedChannel, note, this.stepEditVel, this.stepEditGateSteps);
          }
        });
      });

      overlay.querySelectorAll("[data-sc-action]:not(.sc-step-cell):not(.sc-note-label)").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.preventDefault();
          this._wakeAudio();
          const action = btn.getAttribute("data-sc-action");
          const sec = this.sty.currentSection || "MAIN A";
          switch (action) {
            case "open-library":
            case "close": return this.close();
            case "toggle-play": return this._handlePlayStopInsideCreator();
            case "toggle-sections": return this._preserveScrollRender(() => { this.sectionsOpen = !this.sectionsOpen; });
            case "toggle-wav-panel": return this._preserveScrollRender(() => { this.wavPanelOpen = !this.wavPanelOpen; });
            case "toggle-sx-plugin": {
              if (!this.samplingPadSX) return;
              this._bindSamplingPadSXCallbacks();
              const next = !this.samplingPadSX.isEnabled(this.selectedChannel);
              this.samplingPadSX.setEnabled(next, this.selectedChannel, true);
              if (next) await this._syncPackSoundsToSamplingPadSX(this.lastExpansionInfo, null);
              this.statusMessage = next ? `Sampling Pad SX ACTIVADO en CH${this.selectedChannel}.` : `Sampling Pad SX APAGADO en CH${this.selectedChannel}.`;
              return this._preserveScrollRender();
            }
            case "open-sx-modal": {
              if (!this.samplingPadSX) return;
              this._bindSamplingPadSXCallbacks();
              this.samplingPadSX.setActiveChannel?.(this.selectedChannel);
              await this._syncPackSoundsToSamplingPadSX(this.lastExpansionInfo, null);
              this.samplingPadSX.openModal?.();
              return;
            }
            case "load-sf2": return this.triggerLoadSf2File(this.selectedChannel);
            case "clear-sf2": return this.clearSf2ForChannel(this.selectedChannel);
            case "toggle-wav-enabled": {
              const cur = this.audio?.wavRack?.getParams?.(this.selectedChannel, wavNote) || DEFAULT_WAV_FX;
              this.audio?.wavRack?.updateParams?.(this.selectedChannel, wavNote, { enabled: !cur.enabled });
              return this._preserveScrollRender();
            }
            case "preview-wav": {
              const note = this._isDrumChannel(this.selectedChannel) ? this.selectedDrumPadNote : 60;
              this._playChannelPreviewNote(this.selectedChannel, note, 115, 2);
              return;
            }
            case "toggle-acomp-kbd": this.acompKbdEnabled = !this.acompKbdEnabled; return this._preserveScrollRender();
            case "toggle-kbd-acomp": this.acompEnabled = !this.acompEnabled; return this._preserveScrollRender();
            case "load-loop": {
              let inp = document.getElementById("scLoopFileInput");
              if (!inp) {
                inp = document.createElement("input");
                inp.type = "file";
                inp.id = "scLoopFileInput";
                inp.accept = ".wav,audio/*";
                inp.className = "sc-file-input-offscreen";
                document.body.appendChild(inp);
              }
              inp.onchange = async (ev) => {
                const file = ev.target.files?.[0];
                if (file) await this._loadLoopFile(file);
                inp.value = "";
              };
              inp.click();
              return;
            }
            case "toggle-loop-play": return this._toggleLoopPlayback(false);
            case "load-wav": {
              const n = this._isDrumChannel(this.selectedChannel) ? this.selectedDrumPadNote : null;
              let inp = document.getElementById("scWavFileInput");
              if (!inp) {
                inp = document.createElement("input");
                inp.type = "file";
                inp.id = "scWavFileInput";
                inp.accept = ".wav,audio/*";
                inp.className = "sc-file-input-offscreen";
                document.body.appendChild(inp);
              }
              inp.onchange = async (ev) => {
                const file = ev.target.files?.[0];
                if (file && this.audio?.wavRack) {
                  await this.audio.wavRack.loadWavFile(this.selectedChannel, n, file, { scope: this._getStyleScopeId() });
                  this.statusMessage = `WAV cargado: ${file.name}`;
                  this._preserveScrollRender();
                }
                inp.value = "";
              };
              inp.click();
              return;
            }
            case "reset-wav-fx": {
              const n = this._isDrumChannel(this.selectedChannel) ? this.selectedDrumPadNote : null;
              const cur = this.audio?.wavRack?.getParams?.(this.selectedChannel, n) || {};
              this.audio?.wavRack?.updateParams(this.selectedChannel, n, { ...DEFAULT_WAV_FX, name: cur.name || "" });
              this.setChannelFx(this.selectedChannel, { attack: DEFAULT_WAV_FX.attack, release: DEFAULT_WAV_FX.release, delay: DEFAULT_WAV_FX.delay, delayTime: DEFAULT_WAV_FX.delayTime, delayFeedback: DEFAULT_WAV_FX.delayFeedback, echo: DEFAULT_WAV_FX.echo, reverb: DEFAULT_WAV_FX.reverb }, false);
              return this._preserveScrollRender();
            }
            case "clear-wav": {
              const n = this._isDrumChannel(this.selectedChannel) ? this.selectedDrumPadNote : null;
              await this.audio?.wavRack?.clearWav(this.selectedChannel, n);
              return this._preserveScrollRender();
            }
            case "new-style": return this.createNewBlankStyle();
            case "oct-down": return this.changeChannelOctave(this.selectedChannel, -1);
            case "oct-up": return this.changeChannelOctave(this.selectedChannel, 1);
            case "toggle-cut-tail": {
              const cur = this.getChannelFx(this.selectedChannel);
              return this._preserveScrollRender(() => this.setChannelFx(this.selectedChannel, { cutTail: !cur.cutTail }, false));
            }
            case "save-backup": return this.saveStyleBackup();
            case "load-mx1": return this.triggerLoadStyleFile();
            case "export-mx1": return this.exportMx1ExpansionFile();
            case "open-cubase-edit": return this._triggerCubaseEdit();
            case "set-section":
              this.sty.setSection(btn.getAttribute("data-section"));
              this.selectedBar = 0;
              return this._preserveScrollRender();
            case "bar-select":
              this.selectedBar = clampNum(Number(btn.getAttribute("data-bar")) || 0, 0, Math.max(0, this._getCurrentSectionBars(sec) - 1), 0);
              return this._preserveScrollRender();
            case "bars-dec": return this._stepSectionBars(-1);
            case "bars-inc": return this._stepSectionBars(1);
            case "dup-c1": return this.duplicateCurrentToC1();
            case "clear-bar": return this.clearCurrentBar();
            case "select-channel":
              this.selectedChannel = Number(btn.getAttribute("data-ch")) || 10;
              if (this._isDrumChannel(this.selectedChannel)) this.samplingPadSX?.setActiveChannel?.(this.selectedChannel);
              return this._preserveScrollRender();
            case "toggle-mute": return this.toggleChannelMute(Number(btn.getAttribute("data-ch")));
            case "toggle-solo": return this.toggleChannelSolo(Number(btn.getAttribute("data-ch")));
          }
        });
      });

      overlay.querySelector("#scStyleNameInput")?.addEventListener("change", (e) => {
        this.sty.styleName = e.target.value.trim() || "New MX1 Style";
        this._persistNow();
        this.onChange();
      });
      overlay.querySelector("#scTempoInput")?.addEventListener("change", (e) => {
        this.sty.tempo = clampNum(e.target.value, 40, 280, 120);
        this.audio?.setTempo?.(this.sty.tempo);
        this._persistNow();
        this.onChange();
      });
      overlay.querySelector("#scPreviewChordSelect")?.addEventListener("change", (e) => {
        this.previewChord = e.target.value;
        this.sty.setChord?.(this.previewChord);
      });
      overlay.querySelector("#scVoiceSelect")?.addEventListener("change", (e) => {
        const prog = Number(e.target.value) || 0;
        this.sty.channelPrograms = { ...(this.sty.channelPrograms || {}), [this.selectedChannel]: prog };
        this.audio?.setChannelProgram?.(this.selectedChannel, prog, 0);
        this._persistNow();
        this.onChange();
      });
      overlay.querySelector("#scRuleNtr")?.addEventListener("change", (e) => this._setChannelRuleSafe(this.selectedChannel, { ntr: e.target.value }));
      overlay.querySelector("#scRuleNtt")?.addEventListener("change", (e) => this._setChannelRuleSafe(this.selectedChannel, { ntt: e.target.value }));
      overlay.querySelector("#scStepVel")?.addEventListener("change", (e) => { this.stepEditVel = clampNum(e.target.value, 1, 127, 100); });
      overlay.querySelector("#scStepGate")?.addEventListener("change", (e) => { this.stepEditGateSteps = clampNum(e.target.value, 0.25, 16, 1.45); });
      this._bindInspectorInputs(overlay, inspected);
    }

    _esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }
  }

  window.StyleCreatorApp = StyleCreatorApp;
})();
