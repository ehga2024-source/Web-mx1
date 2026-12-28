(function () {
  "use strict";

  const DRAFT_STORAGE_KEY = "MX1StyleDraft_v1";

  function setBootLog(msg) {
    const el = document.getElementById("scBootLog");
    if (el) el.textContent = String(msg || "");
  }

  function showBootError(err) {
    const overlay = document.getElementById("styleCreatorOverlay");
    const message = err?.stack || err?.message || String(err || "Error desconocido");
    if (!overlay) return;
    overlay.hidden = false;
    overlay.classList.add("open");
    overlay.innerHTML = `
      <div class="sc-window" style="padding:16px;gap:8px;">
        <strong>Error al iniciar MX1 Style Creator</strong>
        <pre style="white-space:pre-wrap;color:#fca5a5;margin:0;font-size:12px;">${escapeHtml(message)}</pre>
      </div>
    `;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function readDraftFromStorage() {
    try {
      const raw = window.localStorage?.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function createFallbackStyleEngine() {
    const sections = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
    const channels = [9, 10, 11, 12, 13, 14, 15, 16];

    const makeEmptyPatterns = (sectionBars) => {
      const out = {};
      sections.forEach((sec) => {
        const len = (sectionBars[sec] || 2) * 16;
        out[sec] = {};
        channels.forEach((ch) => {
          out[sec][ch] = Array.from({ length: len }, () => []);
        });
      });
      return out;
    };

    const sectionBars = {
      "INTRO A": 2,
      "MAIN A": 2,
      "MAIN B": 2,
      "FILL A": 1,
      "BREAK": 1,
      "ENDING A": 2
    };

    const engine = {
      styleName: "New MX1 Style",
      tempo: 120,
      timeSignature: "4/4",
      currentSection: "MAIN A",
      currentChord: "C",
      activePresetId: null,
      activePackId: null,
      styleInstanceId: `style_${Date.now().toString(36)}`,
      sectionBars: { ...sectionBars },
      channelPrograms: { 9: 0, 10: 0, 11: 33, 12: 25, 13: 0, 14: 48, 15: 56, 16: 21 },
      channelBanks: { 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0 },
      channelEditConfig: {},
      channelRules: {},
      channelSf2: {},
      patterns: makeEmptyPatterns(sectionBars),
      _listeners: new Set(),

      onChange(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
      },
      _emit() {
        this._listeners.forEach((fn) => {
          try { fn(); } catch (_) {}
        });
      },
      setSection(sec) {
        if (sections.includes(sec)) {
          this.currentSection = sec;
          this._emit();
        }
      },
      setChord(chord) {
        this.currentChord = chord || "C";
        this._emit();
      },
      setCreatorFullScreen() {},
      getSectionBars(sec) {
        return this.sectionBars[sec] || 2;
      },
      setSectionBars(sec, bars) {
        const clamped = Math.max(1, Math.min(8, Number(bars) || 2));
        this.sectionBars[sec] = clamped;
        const expected = clamped * 16;
        this.patterns[sec] = this.patterns[sec] || {};
        channels.forEach((ch) => {
          const cur = Array.isArray(this.patterns[sec][ch]) ? this.patterns[sec][ch] : [];
          if (cur.length < expected) {
            this.patterns[sec][ch] = cur.concat(Array.from({ length: expected - cur.length }, () => []));
          } else if (cur.length > expected) {
            this.patterns[sec][ch] = cur.slice(0, expected);
          }
        });
        this._emit();
      },
      createNewStyle(name = "New MX1 Style", tempo = 120, timeSignature = "4/4") {
        this.styleName = name;
        this.tempo = tempo;
        this.timeSignature = timeSignature;
        this.currentSection = "MAIN A";
        this.currentChord = "C";
        this.sectionBars = { ...sectionBars };
        this.channelPrograms = { 9: 0, 10: 0, 11: 33, 12: 25, 13: 0, 14: 48, 15: 56, 16: 21 };
        this.channelBanks = { 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0 };
        this.channelEditConfig = {};
        this.channelRules = {};
        this.channelSf2 = {};
        this.patterns = makeEmptyPatterns(this.sectionBars);
        this.saveDraftToStorage();
        this._emit();
      },
      getChannelEditConfig(ch) {
        return this.channelEditConfig[Number(ch)] || { octaveShift: 0, volume: 1 };
      },
      updateChannelEditConfig(ch, patch) {
        const c = Number(ch);
        this.channelEditConfig[c] = { ...this.getChannelEditConfig(c), ...(patch || {}) };
        this._emit();
      },
      stepChannelOctave(ch, delta) {
        const c = Number(ch);
        const cur = this.getChannelEditConfig(c);
        const next = Math.max(-2, Math.min(2, (Number(cur.octaveShift) || 0) + Number(delta || 0)));
        this.channelEditConfig[c] = { ...cur, octaveShift: next };
        this._emit();
        return this.channelEditConfig[c];
      },
      getChannelRule(ch) {
        const c = Number(ch);
        return this.channelRules[c] || {
          ntr: c >= 15 ? "melody" : "root",
          ntt: c >= 15 ? "melody" : "chord",
          followSlashBass: c === 11,
          keepOctaveWindow: true
        };
      },
      setChannelRule(ch, patch) {
        const c = Number(ch);
        this.channelRules[c] = { ...this.getChannelRule(c), ...(patch || {}) };
        this._emit();
        return this.channelRules[c];
      },
      toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
        const c = Number(ch);
        const arr = this.patterns?.[sec]?.[c];
        if (!Array.isArray(arr) || stepIdx < 0 || stepIdx >= arr.length) return;
        const cell = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
        const idx = cell.findIndex((item) => (typeof item === "object" ? Number(item.note) : Number(item)) === Number(note));
        if (idx >= 0) {
          cell.splice(idx, 1);
        } else {
          cell.push({
            note: Number(note),
            vel: Math.max(1, Math.min(127, Number(meta.vel) || 100)),
            gateSteps: Math.max(0.25, Math.min(16, Number(meta.gateSteps) || 1))
          });
        }
        arr[stepIdx] = cell;
        this._emit();
      },
      updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
        const c = Number(ch);
        const arr = this.patterns?.[sec]?.[c];
        if (!Array.isArray(arr) || stepIdx < 0 || stepIdx >= arr.length) return;
        const cell = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
        const ev = cell.find((item) => (typeof item === "object" ? Number(item.note) : Number(item)) === Number(note));
        if (ev && typeof ev === "object") {
          if (patch.vel !== undefined) ev.vel = Math.max(1, Math.min(127, Number(patch.vel) || 100));
          if (patch.gateSteps !== undefined) ev.gateSteps = Math.max(0.25, Math.min(16, Number(patch.gateSteps) || 1));
          this._emit();
        }
      },
      getChordVoicing(chord, rootMidi = 60) {
        const sym = String(chord || "C");
        const isMinor = /m(?!aj)/i.test(sym);
        return isMinor ? [rootMidi, rootMidi + 3, rootMidi + 7] : [rootMidi, rootMidi + 4, rootMidi + 7];
      },
      saveDraftToStorage() {
        try {
          window.localStorage?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportStylePackage()));
        } catch (_) {}
      },
      applySnapshot(snap) {
        if (!snap || typeof snap !== "object") return;
        const meta = snap.meta || {};
        this.styleName = meta.styleName || snap.styleName || this.styleName;
        this.tempo = Number(meta.tempo || snap.tempo || this.tempo) || 120;
        this.timeSignature = meta.timeSignature || snap.timeSignature || "4/4";
        this.currentSection = meta.currentSection || snap.currentSection || "MAIN A";
        this.currentChord = meta.currentChord || snap.currentChord || "C";
        this.activePresetId = meta.activePresetId ?? null;
        this.activePackId = meta.activePackId ?? null;
        this.sectionBars = { ...sectionBars, ...(snap.arrangement?.sectionBars || snap.sectionBars || {}) };
        const mixer = snap.mixer || {};
        this.channelPrograms = { ...this.channelPrograms, ...(mixer.channelPrograms || {}) };
        this.channelBanks = { ...this.channelBanks, ...(mixer.channelBanks || {}) };
        this.channelEditConfig = JSON.parse(JSON.stringify(mixer.channelEditConfig || {}));
        this.channelRules = JSON.parse(JSON.stringify(mixer.channelRules || {}));
        this.channelSf2 = JSON.parse(JSON.stringify(mixer.channelSf2 || {}));
        const basePatterns = makeEmptyPatterns(this.sectionBars);
        const incoming = snap.patterns || {};
        sections.forEach((sec) => {
          const len = (this.sectionBars[sec] || 2) * 16;
          channels.forEach((ch) => {
            const raw = incoming?.[sec]?.[ch];
            if (Array.isArray(raw)) {
              basePatterns[sec][ch] = raw.slice(0, len).concat(
                Array.from({ length: Math.max(0, len - raw.length) }, () => [])
              );
            }
          });
        });
        this.patterns = basePatterns;
        this._emit();
      },
      exportStylePackage() {
        return {
          format: "mx1-style-v1",
          exportedAt: new Date().toISOString(),
          meta: {
            styleName: this.styleName,
            tempo: this.tempo,
            timeSignature: this.timeSignature,
            currentSection: this.currentSection,
            currentChord: this.currentChord,
            activePresetId: this.activePresetId,
            activePackId: this.activePackId
          },
          arrangement: { sectionBars: { ...this.sectionBars } },
          mixer: {
            channelPrograms: { ...this.channelPrograms },
            channelBanks: { ...this.channelBanks },
            channelEditConfig: JSON.parse(JSON.stringify(this.channelEditConfig)),
            channelRules: JSON.parse(JSON.stringify(this.channelRules)),
            channelSf2: JSON.parse(JSON.stringify(this.channelSf2))
          },
          patterns: JSON.parse(JSON.stringify(this.patterns))
        };
      },
      syncToAudioEngine(audio) {
        if (!audio) return;
        audio.setTempo?.(this.tempo);
        channels.forEach((ch) => {
          audio.setChannelProgram?.(ch, this.channelPrograms[ch] ?? 0, this.channelBanks[ch] ?? 0);
        });
      }
    };

    return engine;
  }

  function createFallbackAudioEngine() {
    let ctx = null;
    let masterGain = null;
    let tempo = 120;
    let isPlaying = false;
    let stepTimer = null;
    let stepCounter = 0;
    let onStepCallback = null;

    const ensureContext = () => {
      if (ctx) return ctx;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.85;
      masterGain.connect(ctx.destination);
      return ctx;
    };

    const unlockFromGesture = () => {
      const c = ensureContext();
      if (c && c.state === "suspended") {
        c.resume().catch(() => {});
      }
    };

    const triggerDrumSynth = (note, vel = 100) => {
      const c = ensureContext();
      if (!c || !masterGain) return;
      const now = c.currentTime;
      const gainVal = Math.max(0.02, Math.min(1, (Number(vel) || 100) / 127)) * 0.55;

      if (note === 35 || note === 36) {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        g.gain.setValueAtTime(gainVal, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.19);
        return;
      }

      if (note === 38 || note === 40 || note === 37 || note === 39) {
        const len = Math.floor(c.sampleRate * 0.14);
        const buf = c.createBuffer(1, len, c.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
        const src = c.createBufferSource();
        src.buffer = buf;
        const filter = c.createBiquadFilter();
        filter.type = "highpass";
        filter.frequency.value = note === 37 ? 1800 : 900;
        const g = c.createGain();
        g.gain.setValueAtTime(gainVal * 0.8, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(filter);
        filter.connect(g);
        g.connect(masterGain);
        src.start(now);
        return;
      }

      const isOpen = note === 46;
      const len = Math.floor(c.sampleRate * (isOpen ? 0.32 : 0.06));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.3));
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = note === 49 || note === 57 ? 5200 : 7800;
      const g = c.createGain();
      g.gain.setValueAtTime(gainVal * 0.5, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isOpen ? 0.32 : 0.06));
      src.connect(filter);
      filter.connect(g);
      g.connect(masterGain);
      src.start(now);
    };

    const triggerToneSynth = (channel, note, vel = 100, durSec = 0.25) => {
      const c = ensureContext();
      if (!c || !masterGain) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = Number(channel) === 11 ? "triangle" : "sawtooth";
      const freq = 440 * Math.pow(2, (Number(note) - 69) / 12);
      osc.frequency.setValueAtTime(freq, now);

      const filter = c.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(Number(channel) === 11 ? 900 : 2200, now);

      const peak = Math.max(0.01, Math.min(0.35, ((Number(vel) || 100) / 127) * 0.22));
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.06, durSec));

      osc.connect(filter);
      filter.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + Math.max(0.08, durSec + 0.02));
    };

    const wavRack = window.WavRack ? new window.WavRack() : {
      activeScope: null,
      setScope(s) { this.activeScope = s; },
      getParams() { return { enabled: true, startPct: 0, endPct: 100, eqLow: 0, eqMid: 0, eqHigh: 0, attack: 0.006, release: 0.14, delay: 0, echo: 0, reverb: 0 }; },
      hasWav() { return false; },
      updateParams() {},
      clearWav() {},
      clearScope() {},
      copyScope() {},
      decodePendingBuffers() {},
      loadWavFile() {}
    };

    const sf2Rack = window.Sf2Rack ? new window.Sf2Rack() : {
      activeScope: null,
      setScope(s) { this.activeScope = s; },
      clearScope() {},
      copyScope() {},
      getChannelMeta() { return null; }
    };

    return {
      get ctx() { return ensureContext(); },
      get masterGain() { return masterGain; },
      wavRack,
      sf2Rack,
      channelSf2: {},
      ensureContext,
      unlockFromGesture,
      setTempo(bpm) { tempo = Math.max(40, Math.min(280, Number(bpm) || 120)); },
      setChannelProgram() {},
      setChannelFx() {},
      setSoloChannels() {},
      setDrumPadVolume() {},
      resetRuntimeState() {},
      async loadStylePackage() {},
      triggerChannelNote({ channel, note, velocity = 100, durSec = 0.25 }) {
        const ch = Number(channel);
        if (ch === 9 || ch === 10) {
          if (typeof wavRack.tryPlay === "function" && wavRack.tryPlay(ch, note, velocity, ensureContext(), masterGain)) {
            return;
          }
          triggerDrumSynth(note, velocity);
        } else {
          if (typeof wavRack.tryPlay === "function" && wavRack.tryPlay(ch, null, velocity, ensureContext(), masterGain, note, durSec)) {
            return;
          }
          triggerToneSynth(ch, note, velocity, durSec);
        }
      },
      startTransport(sty, cb) {
        if (isPlaying) return;
        unlockFromGesture();
        isPlaying = true;
        onStepCallback = cb;
        const schedule = () => {
          if (!isPlaying) return;
          const sec = sty?.currentSection || "MAIN A";
          const bars = sty?.getSectionBars?.(sec) || 2;
          const totalSteps = bars * 16;
          const stepIdx = stepCounter % totalSteps;
          [9, 10, 11, 12, 13, 14, 15, 16].forEach((ch) => {
            const evs = sty?.patterns?.[sec]?.[ch]?.[stepIdx];
            if (!Array.isArray(evs)) return;
            evs.forEach((ev) => {
              const obj = typeof ev === "object" ? ev : { note: ev, vel: 100, gateSteps: 1 };
              this.triggerChannelNote({
                channel: ch,
                note: obj.note,
                velocity: obj.vel,
                durSec: (60 / tempo / 4) * (obj.gateSteps || 1)
              });
            });
          });
          if (typeof onStepCallback === "function") onStepCallback(stepIdx);
          stepCounter++;
          const stepMs = (60 / tempo / 4) * 1000;
          stepTimer = setTimeout(schedule, stepMs);
        };
        schedule();
      },
      stopTransport() {
        isPlaying = false;
        if (stepTimer) {
          clearTimeout(stepTimer);
          stepTimer = null;
        }
        stepCounter = 0;
        if (typeof onStepCallback === "function") onStepCallback(-1);
      },
      isPlaying() {
        return isPlaying;
      }
    };
  }

  function boot() {
    setBootLog("Inicializando motor de estilo…");
    const sty = typeof window.StyleEngine === "function"
      ? new window.StyleEngine()
      : createFallbackStyleEngine();

    const draft = readDraftFromStorage();
    if (draft && typeof sty.applySnapshot === "function") {
      try { sty.applySnapshot(draft); } catch (_) {}
    }

    setBootLog("Inicializando motor de audio…");
    const audio = typeof window.StyleAudioEngine === "function"
      ? new window.StyleAudioEngine()
      : createFallbackAudioEngine();

    setBootLog("Montando interfaz MX1 Style Creator…");
    const app = new window.StyleCreatorApp({
      sty,
      audio,
      isPlayingGetter: () => Boolean(audio.isPlaying?.()),
      onTogglePlay: () => {
        if (audio.isPlaying?.()) {
          audio.stopTransport?.();
          app.setActiveStep(-1);
        } else {
          audio.startTransport?.(sty, (stepIdx) => app.setActiveStep(stepIdx));
        }
      },
      onChange: () => {
        sty.syncToAudioEngine?.(audio);
        if (app._isDrumChannel(app.selectedChannel)) {
          window.DrumKitBridge?.notifyChannelSync?.(app._getActiveDrumChannel());
        }
      }
    });

    if (window.DrumKitBridge?.bindCreator) {
      window.DrumKitBridge.bindCreator(app);
    }

    sty.syncToAudioEngine?.(audio);
    window.mx1App = { sty, audio, creator: app };

    app.open(false);
    setBootLog("Listo.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      try { boot(); } catch (err) { showBootError(err); }
    });
  } else {
    try { boot(); } catch (err) { showBootError(err); }
  }
})();
