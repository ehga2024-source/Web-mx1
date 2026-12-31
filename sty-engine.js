(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);
  const DRUM_CHANNELS = new Set([9, 10]);
  const DRAFT_STORAGE_KEY = "MX1ActiveStyleDraft_v1";

  const CHANNEL_META = {
    10: { name: "Drums", role: "drum", defaultProg: 0 },
    9:  { name: "Perc 2", role: "drum", defaultProg: 0 },
    11: { name: "Bass", role: "bass", defaultProg: 33 },
    12: { name: "Guitar", role: "chord", defaultProg: 27 },
    13: { name: "Chord 2", role: "chord", defaultProg: 0 },
    14: { name: "Pad", role: "pad", defaultProg: 48 },
    15: { name: "Phrase 1", role: "phrase", defaultProg: 56 },
    16: { name: "Phrase 2", role: "phrase", defaultProg: 21 }
  };

  const NOTE_TO_SEMI = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4, Fb: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11, Cb: 11
  };

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function deepClone(obj) {
    try {
      return JSON.parse(JSON.stringify(obj ?? {}));
    } catch (_) {
      return {};
    }
  }

  function normalizeStepItem(item) {
    if (item && typeof item === "object") {
      return {
        note: Number(item.note ?? 60),
        vel: clamp(Math.round(Number(item.vel ?? item.velocity ?? 100)), 1, 127, 100),
        gateSteps: clamp(Number(item.gateSteps ?? item.gate ?? 1), 0.25, 32, 1),
        offsetSteps: clamp(Number(item.offsetSteps ?? 0), 0, 0.999, 0)
      };
    }
    return { note: Number(item), vel: 100, gateSteps: 1, offsetSteps: 0 };
  }

  function cloneStepList(list) {
    return Array.isArray(list) ? list.map(normalizeStepItem) : [];
  }

  function parseChordSymbol(symbol) {
    const raw = String(symbol || "C").trim();
    let mainPart = raw;
    let slashBassNote = null;

    const slashIdx = raw.indexOf("/");
    if (slashIdx > 0) {
      mainPart = raw.slice(0, slashIdx).trim();
      const mBass = raw.slice(slashIdx + 1).trim().match(/^([A-G][#b]?)/);
      if (mBass && NOTE_TO_SEMI[mBass[1]] !== undefined) {
        slashBassNote = NOTE_TO_SEMI[mBass[1]];
      }
    }

    const mRoot = mainPart.match(/^([A-G][#b]?)(.*)$/);
    const rootName = mRoot ? mRoot[1] : "C";
    const qualityRaw = mRoot ? mRoot[2].toLowerCase() : "";
    const rootSemi = NOTE_TO_SEMI[rootName] ?? 0;

    let intervals = [0, 4, 7];
    if (qualityRaw.includes("dim")) intervals = [0, 3, 6];
    else if (qualityRaw.includes("aug")) intervals = [0, 4, 8];
    else if (qualityRaw.includes("sus4")) intervals = [0, 5, 7];
    else if (qualityRaw.includes("sus2")) intervals = [0, 2, 7];
    else if (qualityRaw.startsWith("m") && !qualityRaw.startsWith("maj")) {
      intervals = qualityRaw.includes("7") ? [0, 3, 7, 10] : [0, 3, 7];
    } else if (qualityRaw.includes("maj7")) intervals = [0, 4, 7, 11];
    else if (qualityRaw.includes("7")) intervals = [0, 4, 7, 10];

    return {
      symbol: raw,
      rootSemi,
      bassSemi: slashBassNote !== null ? slashBassNote : rootSemi,
      intervals
    };
  }

  function createEmptySectionPatterns(bars) {
    const steps = clamp(bars, 1, 8, 2) * 16;
    const obj = {};
    CHANNELS.forEach((ch) => {
      obj[ch] = Array.from({ length: steps }, () => []);
    });
    return obj;
  }

  function normalizeSamplingPadSxSnapshot(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const bridged = window.MX1SxBridge?.normalizeState ? window.MX1SxBridge.normalizeState(src) : null;
    const defaultNotes = [36, 38, 42, 46, 45, 47, 49, 51, 39, 37, 56, 44];
    const incoming = Array.isArray(src.pads) ? src.pads : [];
    const pads = defaultNotes.map((note, idx) => {
      const item = incoming[idx] && typeof incoming[idx] === "object" ? incoming[idx] : {};
      const base = bridged?.pads?.[idx] || {};
      const ch = DRUM_CHANNELS.has(Number(item.channel)) ? Number(item.channel) : 10;
      const label = String(item.label ?? item.customLabel ?? item.name ?? base.label ?? `PAD ${idx + 1}`).trim().slice(0, 24) || `PAD ${idx + 1}`;
      const vol = Number(item.volume);
      const hash = item.hash || item.params?.hash || base.hash || null;
      return {
        ...base,
        pad: idx + 1,
        padIndex: idx + 1,
        channel: ch,
        note: Number.isFinite(Number(item.note)) ? Number(item.note) : (base.note ?? note),
        mini: idx >= 9,
        label,
        customLabel: label,
        volume: Number.isFinite(vol) ? clamp(vol, 0, 1.5, 1.0) : (base.volume ?? 1.0),
        loop: Boolean(item.loop ?? base.loop),
        loaded: Boolean(item.loaded || hash || base.loaded),
        hasSample: Boolean(item.hasSample || hash || base.hasSample),
        hash,
        mime: item.mime || base.mime || "audio/wav",
        params: item.params && typeof item.params === "object" ? deepClone(item.params) : (base.params || null),
        fileName: String(item.fileName || item.name || base.fileName || "")
      };
    });
    return {
      ...(bridged || {}),
      enabled: src.enabled !== undefined ? Boolean(src.enabled) : (bridged?.enabled ?? true),
      activeChannel: DRUM_CHANNELS.has(Number(src.activeChannel)) ? Number(src.activeChannel) : (bridged?.activeChannel ?? 10),
      pads
    };
  }

  class StyEngine {
    constructor() {
      this._initDefaults("New MX1 Style", 120, "4/4", null);
      this.loadDraftFromStorage();
    }

    _initDefaults(styleName, tempo, timeSignature, presetId) {
      this.styleName = styleName;
      this.tempo = tempo;
      this.timeSignature = timeSignature;
      this.currentSection = "MAIN A";
      this.currentChord = "C";
      this.activePresetId = presetId;
      this.activePackId = null;
      this.styleInstanceId = null;
      this._creatorFullScreen = false;

      this.sectionBars = {
        "INTRO A": 2,
        "MAIN A": 2,
        "MAIN B": 2,
        "FILL A": 1,
        "BREAK": 1,
        "ENDING A": 2
      };

      this.channelPrograms = {
        10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65
      };

      this.channelBanks = {};
      this.channelEditConfig = {};
      this.channelRules = {};
      this.channelFx = {};
      this.channelSf2 = {};

      CHANNELS.forEach((ch) => {
        this.channelBanks[ch] = 0;
        this.channelEditConfig[ch] = { volume: 0.95, pan: 0, octaveShift: 0 };
        this.channelRules[ch] = {
          ntr: ch === 11 || ch < 15 ? "root" : "melody",
          ntt: ch >= 15 ? "melody" : "chord",
          followSlashBass: ch === 11,
          keepOctaveWindow: true
        };
        this.channelFx[ch] = {
          volume: 1.0,
          attack: 0.005,
          release: 0.14,
          cutTail: false,
          chorus: 0.0,
          comp: 0.45,
          eq: 0
        };
      });

      SF2_CHANNELS.forEach((ch) => {
        this.channelSf2[ch] = null;
      });

      this.drumNoteVolumes = {};
      this.mutedChannels = [];
      this.soloChannels = [];
      this.samplingPadSX = normalizeSamplingPadSxSnapshot();

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        this.patterns[sec] = createEmptySectionPatterns(this.sectionBars[sec] || 2);
      });
    }

    _ensureChannelPatternArray(sec, channel) {
      const targetSec = SECTIONS.includes(sec) ? sec : (this.currentSection || "MAIN A");
      const ch = Number(channel);
      const bars = this.getSectionBars(targetSec);
      const totalSteps = bars * 16;

      if (!this.patterns[targetSec] || typeof this.patterns[targetSec] !== "object") {
        this.patterns[targetSec] = createEmptySectionPatterns(bars);
      }
      const cur = Array.isArray(this.patterns[targetSec][ch]) ? this.patterns[targetSec][ch] : [];
      if (cur.length < totalSteps) {
        this.patterns[targetSec][ch] = cur.concat(Array.from({ length: totalSteps - cur.length }, () => []));
      } else if (cur.length > totalSteps) {
        this.patterns[targetSec][ch] = cur.slice(0, totalSteps);
      }
      return this.patterns[targetSec][ch];
    }

    createNewStyle(name = "New MX1 Style", bpm = 120, timeSig = "4/4") {
      this._initDefaults(
        String(name || "New MX1 Style").trim() || "New MX1 Style",
        clamp(bpm, 40, 280, 120),
        timeSig || "4/4",
        null
      );
      this.saveDraftToStorage();
    }

    clearDraftStorage() {
      try { window.localStorage?.removeItem(DRAFT_STORAGE_KEY); } catch (_) {}
      this._initDefaults("New MX1 Style", 120, "4/4", null);
    }

    exportStylePackage() {
      const sxNorm = normalizeSamplingPadSxSnapshot(this.samplingPadSX);

      return {
        format: "mx1-style-v1",
        exportedAt: new Date().toISOString(),
        meta: {
          styleName: this.styleName,
          tempo: this.tempo,
          timeSignature: this.timeSignature,
          currentSection: this.currentSection,
          currentChord: this.currentChord,
          activePresetId: this.activePresetId || null,
          activePackId: this.activePackId || null
        },
        arrangement: {
          sectionBars: { ...this.sectionBars }
        },
        mixer: {
          channelPrograms: { ...this.channelPrograms },
          channelBanks: { ...this.channelBanks },
          channelEditConfig: deepClone(this.channelEditConfig),
          channelRules: deepClone(this.channelRules),
          channelFx: deepClone(this.channelFx),
          channelSf2: deepClone(this.channelSf2),
          drumNoteVolumes: { ...this.drumNoteVolumes },
          mutedChannels: [...this.mutedChannels],
          soloChannels: [...this.soloChannels],
          samplingPadSX: sxNorm
        },
        patterns: deepClone(this.patterns)
      };
    }

    applySnapshot(parsed) {
      if (!parsed || typeof parsed !== "object") return false;

      let normalized = parsed;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(parsed);
        if (!res.ok || !res.style) return false;
        normalized = res.style;
      }

      const meta = normalized.meta || normalized;
      const arr = normalized.arrangement || normalized;
      const mixer = normalized.mixer || normalized;

      const prevName = this.styleName;
      const prevPackId = this.activePackId;

      if (meta.styleName) this.styleName = String(meta.styleName);
      if (meta.tempo !== undefined) this.tempo = clamp(meta.tempo, 40, 280, this.tempo);
      if (meta.timeSignature) this.timeSignature = String(meta.timeSignature);
      if (meta.currentSection && SECTIONS.includes(meta.currentSection)) {
        this.currentSection = meta.currentSection;
      }
      if (meta.currentChord) this.currentChord = String(meta.currentChord);
      this.activePresetId = meta.activePresetId || null;
      this.activePackId = meta.activePackId || (this.styleName === prevName ? prevPackId : null);
      this.styleInstanceId = this.activePackId;

      if (arr.sectionBars && typeof arr.sectionBars === "object") {
        SECTIONS.forEach((sec) => {
          if (arr.sectionBars[sec] !== undefined) {
            this.sectionBars[sec] = clamp(arr.sectionBars[sec], 1, 8, this.sectionBars[sec] || 2);
          }
        });
      }
      if (mixer.channelPrograms && typeof mixer.channelPrograms === "object") {
        this.channelPrograms = { ...this.channelPrograms, ...mixer.channelPrograms };
      }
      if (mixer.channelBanks && typeof mixer.channelBanks === "object") {
        this.channelBanks = { ...this.channelBanks, ...mixer.channelBanks };
      }
      if (mixer.channelEditConfig && typeof mixer.channelEditConfig === "object") {
        CHANNELS.forEach((ch) => {
          if (mixer.channelEditConfig[ch]) {
            this.channelEditConfig[ch] = { ...this.getChannelEditConfig(ch), ...mixer.channelEditConfig[ch] };
          }
        });
      }
      if (mixer.channelRules && typeof mixer.channelRules === "object") {
        CHANNELS.forEach((ch) => {
          if (mixer.channelRules[ch]) {
            this.channelRules[ch] = { ...this.getChannelRule(ch), ...deepClone(mixer.channelRules[ch]) };
          }
        });
      }
      if (mixer.channelFx && typeof mixer.channelFx === "object") {
        CHANNELS.forEach((ch) => {
          if (mixer.channelFx[ch]) {
            this.channelFx[ch] = { ...this.channelFx[ch], ...deepClone(mixer.channelFx[ch]) };
          }
        });
      }

      this.channelSf2 = {};
      SF2_CHANNELS.forEach((ch) => {
        const raw = mixer.channelSf2?.[ch] ?? mixer.channelSf2?.[String(ch)];
        this.channelSf2[ch] = raw && typeof raw === "object" ? deepClone(raw) : null;
      });

      this.drumNoteVolumes = mixer.drumNoteVolumes && typeof mixer.drumNoteVolumes === "object"
        ? { ...mixer.drumNoteVolumes }
        : {};
      this.mutedChannels = Array.isArray(mixer.mutedChannels) ? mixer.mutedChannels.map(Number) : [];
      this.soloChannels = Array.isArray(mixer.soloChannels) ? mixer.soloChannels.map(Number) : [];

      const rawSx = mixer.samplingPadSX || parsed.creatorState?.samplingPadSX || normalized.creatorState?.samplingPadSX || this.samplingPadSX;
      if (window.MX1SxBridge?.applyDrumConfigToSty) {
        window.MX1SxBridge.applyDrumConfigToSty(this, rawSx);
      } else {
        const normSx = normalizeSamplingPadSxSnapshot(rawSx);
        this.samplingPadSX = normSx;
        normSx.pads.forEach((p) => {
          if (DRUM_CHANNELS.has(p.channel)) {
            this.drumNoteVolumes[p.note] = p.volume;
          }
        });
      }

      this.patterns = {};
      SECTIONS.forEach((sec) => {
        const bars = this.getSectionBars(sec);
        const expectedSteps = bars * 16;
        const srcSec = normalized.patterns?.[sec];
        this.patterns[sec] = {};
        CHANNELS.forEach((ch) => {
          const rawList = Array.isArray(srcSec?.[ch]) ? srcSec[ch] : [];
          this.patterns[sec][ch] = Array.from({ length: expectedSteps }, (_, i) => cloneStepList(rawList[i]));
        });
      });

      this.saveDraftToStorage();
      return true;
    }

    saveDraftToStorage() {
      try {
        window.localStorage?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportStylePackage()));
      } catch (_) {}
    }

    loadDraftFromStorage() {
      try {
        const raw = window.localStorage?.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return false;
        return this.applySnapshot(JSON.parse(raw));
      } catch (_) {
        return false;
      }
    }

    setCreatorFullScreen(flag) {
      this._creatorFullScreen = Boolean(flag);
      this.saveDraftToStorage();
    }

    getSectionBars(sec) {
      return clamp(this.sectionBars[sec], 1, 8, 2);
    }

    setSectionBars(sec, bars) {
      const targetSec = SECTIONS.includes(sec) ? sec : (this.currentSection || "MAIN A");
      const clamped = clamp(bars, 1, 8, 2);
      this.sectionBars[targetSec] = clamped;

      if (!this.patterns[targetSec]) {
        this.patterns[targetSec] = createEmptySectionPatterns(clamped);
        this.saveDraftToStorage();
        return;
      }

      CHANNELS.forEach((ch) => this._ensureChannelPatternArray(targetSec, ch));
      this.saveDraftToStorage();
    }

    setSection(sec) {
      if (SECTIONS.includes(sec)) {
        this.currentSection = sec;
        this.saveDraftToStorage();
      }
    }

    setChord(symbol) {
      if (symbol) {
        this.currentChord = String(symbol).trim();
        this.saveDraftToStorage();
      }
    }

    getChannelRule(ch) {
      const c = Number(ch);
      return this.channelRules[c] || {
        ntr: c === 11 || c < 15 ? "root" : "melody",
        ntt: c >= 15 ? "melody" : "chord",
        followSlashBass: c === 11,
        keepOctaveWindow: true
      };
    }

    setChannelRule(ch, patch = {}) {
      const c = Number(ch);
      this.channelRules[c] = { ...this.getChannelRule(c), ...patch };
      this.saveDraftToStorage();
      return this.channelRules[c];
    }

    getChannelEditConfig(ch) {
      return this.channelEditConfig[Number(ch)] || { volume: 0.9, pan: 0, octaveShift: 0 };
    }

    updateChannelEditConfig(ch, patch = {}) {
      const c = Number(ch);
      const cur = this.getChannelEditConfig(c);
      const nextOct = patch.octaveShift !== undefined
        ? clamp(Math.round(Number(patch.octaveShift) || 0), -2, 2, 0)
        : (cur.octaveShift ?? 0);
      this.channelEditConfig[c] = { ...cur, ...patch, octaveShift: nextOct };
      this.saveDraftToStorage();
      return this.channelEditConfig[c];
    }

    stepChannelOctave(ch, delta = 1) {
      const cur = this.getChannelEditConfig(ch);
      return this.updateChannelEditConfig(ch, { octaveShift: (Number(cur.octaveShift) || 0) + Number(delta) });
    }

    toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
      const arr = this._ensureChannelPatternArray(sec, ch);
      const idxStep = Number(stepIdx);
      if (!Number.isInteger(idxStep) || idxStep < 0 || idxStep >= arr.length) return;

      const list = Array.isArray(arr[idxStep]) ? arr[idxStep] : [];
      const targetNote = Number(note);
      const idx = list.findIndex((item) => normalizeStepItem(item).note === targetNote);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push({
          note: targetNote,
          vel: clamp(Math.round(Number(meta.vel ?? 100)), 1, 127, 100),
          gateSteps: clamp(Number(meta.gateSteps ?? 1) || 1, 0.25, 32, 1),
          offsetSteps: clamp(Number(meta.offsetSteps ?? 0), 0, 0.999, 0)
        });
      }
      arr[idxStep] = list;
      this.saveDraftToStorage();
    }

    updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
      const targetSec = SECTIONS.includes(sec) ? sec : (this.currentSection || "MAIN A");
      const arr = this.patterns?.[targetSec]?.[Number(ch)];
      if (!Array.isArray(arr) || !Array.isArray(arr[stepIdx])) return;
      const targetNote = Number(note);
      arr[stepIdx] = arr[stepIdx].map((item) => {
        const cur = normalizeStepItem(item);
        if (cur.note !== targetNote) return item;
        return {
          ...cur,
          vel: patch.vel !== undefined ? clamp(Math.round(Number(patch.vel) || 100), 1, 127, cur.vel) : cur.vel,
          gateSteps: patch.gateSteps !== undefined ? clamp(Number(patch.gateSteps) || 1, 0.25, 32, cur.gateSteps) : cur.gateSteps,
          offsetSteps: patch.offsetSteps !== undefined ? clamp(Number(patch.offsetSteps) || 0, 0, 0.999, cur.offsetSteps) : cur.offsetSteps
        };
      });
      this.saveDraftToStorage();
    }

    clearBarSteps(sec, ch, barIdx) {
      const targetSec = SECTIONS.includes(sec) ? sec : (this.currentSection || "MAIN A");
      const arr = this._ensureChannelPatternArray(targetSec, ch);
      const bars = this.getSectionBars(targetSec);
      const b = clamp(Math.round(Number(barIdx) || 0), 0, Math.max(0, bars - 1), 0);
      const start = b * 16;
      const end = Math.min(arr.length, start + 16);
      for (let i = start; i < end; i++) {
        arr[i] = [];
      }
      this.saveDraftToStorage();
    }

    duplicateBar1ToAll(sec, ch) {
      const targetSec = SECTIONS.includes(sec) ? sec : (this.currentSection || "MAIN A");
      const bars = this.getSectionBars(targetSec);
      if (bars <= 1) return;
      const arr = this._ensureChannelPatternArray(targetSec, ch);
      const bar1 = Array.from({ length: 16 }, (_, i) => cloneStepList(arr[i]));
      for (let b = 1; b < bars; b++) {
        for (let i = 0; i < 16; i++) {
          const targetIdx = b * 16 + i;
          if (targetIdx < arr.length) arr[targetIdx] = cloneStepList(bar1[i]);
        }
      }
      this.saveDraftToStorage();
    }

    resolvePatternNote(rawNote, ch, chordSymbol, transpose = 0, octaveOffset = 0) {
      const noteNum = Number(rawNote);
      if (!Number.isFinite(noteNum)) return 60;
      const channel = Number(ch);
      if (DRUM_CHANNELS.has(channel)) return clamp(noteNum, 0, 127, 36);
      const cfg = this.getChannelEditConfig(channel);
      const totalTranspose = (Number(transpose) || 0) + ((Number(cfg.octaveShift) || 0) + (Number(octaveOffset) || 0)) * 12;
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const rule = this.getChannelRule(channel);

      if (rule.ntr === "fixed" || rule.ntt === "bypass") {
        return clamp(noteNum + totalTranspose, 24, 84, 60);
      }

      const rawChordSemi = (channel === 11 && rule.followSlashBass) ? chord.bassSemi : chord.rootSemi;
      const normSemi = ((Number(rawChordSemi) % 12) + 12) % 12;
      const chordShift = normSemi >= 5 ? (normSemi - 12) : normSemi;
      let midi = noteNum + chordShift + totalTranspose;

      if (rule.keepOctaveWindow !== false) {
        while (midi < 24) midi += 12;
        while (midi > 84) midi -= 12;
      } else {
        midi = clamp(midi, 0, 127, 60);
      }
      return midi;
    }

    getChordVoicing(chordSymbol, topNote = 72, octaveOffset = 0) {
      const chord = parseChordSymbol(chordSymbol || this.currentChord || "C");
      const baseMidi = clamp(topNote, 48, 84, 72) + (Number(octaveOffset) || 0) * 12;
      return chord.intervals.map((iv) => baseMidi + iv);
    }

    getDrumPadsForChannel(channel = 10, section = null) {
      const ch = DRUM_CHANNELS.has(Number(channel)) ? Number(channel) : 10;
      const sec = SECTIONS.includes(section) ? section : (this.currentSection || "MAIN A");
      const sx = normalizeSamplingPadSxSnapshot(this.samplingPadSX);

      const pads = sx.pads
        .filter((p) => Number(p.channel || 10) === ch || ch === 10)
        .map((p, idx) => ({
          padIndex: Number(p.padIndex ?? p.pad ?? idx + 1),
          note: Number(p.note),
          label: String(p.label || p.customLabel || p.fileName || `PAD ${idx + 1}`).trim(),
          volume: Number.isFinite(Number(this.drumNoteVolumes?.[p.note]))
            ? Number(this.drumNoteVolumes[p.note])
            : (p.volume ?? 1.0),
          loaded: Boolean(p.loaded || p.hasSample || p.hash),
          hasSample: Boolean(p.loaded || p.hasSample || p.hash),
          hash: p.hash || null,
          fileName: p.fileName || ""
        }));

      const knownNotes = new Set(pads.map((p) => p.note));
      const steps = this._ensureChannelPatternArray(sec, ch);
      const extraNotes = new Set();
      steps.forEach((list) => {
        if (!Array.isArray(list)) return;
        list.forEach((ev) => {
          const n = normalizeStepItem(ev).note;
          if (Number.isFinite(n) && !knownNotes.has(n)) extraNotes.add(n);
        });
      });

      const extraPads = Array.from(extraNotes)
        .sort((a, b) => a - b)
        .map((note) => ({
          padIndex: null,
          note,
          label: `MIDI ${note}`,
          volume: Number.isFinite(Number(this.drumNoteVolumes?.[note])) ? Number(this.drumNoteVolumes[note]) : 1.0,
          loaded: false,
          hasSample: false,
          hash: null,
          fileName: "",
          isLegacy: true
        }));

      return pads.concat(extraPads);
    }

    getCubaseChannelConfig(channel, section = null) {
      const ch = Number(channel);
      const sec = SECTIONS.includes(section) ? section : (this.currentSection || "MAIN A");
      const meta = CHANNEL_META[ch] || { name: `CH${ch}`, role: "phrase", defaultProg: 0 };
      const isDrum = DRUM_CHANNELS.has(ch);
      const bars = this.getSectionBars(sec);
      const steps = deepClone(this._ensureChannelPatternArray(sec, ch));

      return {
        channel: ch,
        section: sec,
        bars,
        totalSteps: bars * 16,
        name: meta.name,
        role: meta.role,
        isDrum,
        program: Number(this.channelPrograms?.[ch] ?? meta.defaultProg),
        bank: Number(this.channelBanks?.[ch] ?? 0),
        sf2: SF2_CHANNELS.has(ch) ? deepClone(this.channelSf2?.[ch] || null) : null,
        editConfig: deepClone(this.getChannelEditConfig(ch)),
        rule: deepClone(this.getChannelRule(ch)),
        fx: deepClone(this.channelFx?.[ch] || {}),
        muted: this.mutedChannels.includes(ch),
        soloed: this.soloChannels.includes(ch),
        drumPads: isDrum ? this.getDrumPadsForChannel(ch, sec) : [],
        patterns: steps
      };
    }

    applyCubaseClipToChannel(channel, section, clipSteps, opts = {}) {
      const ch = Number(channel);
      const sec = SECTIONS.includes(section) ? section : (this.currentSection || "MAIN A");
      const bars = this.getSectionBars(sec);
      const totalSteps = bars * 16;
      const src = Array.isArray(clipSteps) ? clipSteps : [];
      this.patterns[sec] = this.patterns[sec] || createEmptySectionPatterns(bars);
      this.patterns[sec][ch] = Array.from({ length: totalSteps }, (_, i) => cloneStepList(src[i]));

      if (opts.program !== undefined) {
        this.channelPrograms[ch] = clamp(Math.round(Number(opts.program)), 0, 127, this.channelPrograms[ch] ?? 0);
      }
      if (opts.bank !== undefined) {
        this.channelBanks[ch] = clamp(Math.round(Number(opts.bank)), 0, 16383, this.channelBanks[ch] ?? 0);
      }
      if (opts.octaveShift !== undefined) {
        this.updateChannelEditConfig(ch, { octaveShift: opts.octaveShift });
      }
      if (opts.rule && typeof opts.rule === "object") {
        this.setChannelRule(ch, opts.rule);
      }
      this.saveDraftToStorage();
      return this.patterns[sec][ch];
    }

    syncToAudioEngine(audio) {
      if (!audio) return;
      audio.setTempo?.(this.tempo);
      Object.entries(this.channelPrograms).forEach(([ch, prog]) => {
        audio.setChannelProgram?.(Number(ch), prog, this.channelBanks?.[ch] ?? 0);
      });
      Object.entries(this.channelFx).forEach(([ch, fx]) => {
        const c = Number(ch);
        audio.setChannelFx?.(c, { ...fx, mute: this.mutedChannels.includes(c) });
      });
      if (audio.channelSf2 && typeof audio.channelSf2 === "object") {
        SF2_CHANNELS.forEach((ch) => {
          audio.channelSf2[ch] = this.channelSf2?.[ch] ? { ...this.channelSf2[ch] } : null;
        });
      }
      Object.entries(this.drumNoteVolumes).forEach(([note, vol]) => {
        audio.setDrumPadVolume?.(Number(note), vol);
      });
    }
  }

  window.StyEngine = StyEngine;
})();
