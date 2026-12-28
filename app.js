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
    const sectionBars = {
      "INTRO A": 2, "MAIN A": 2, "MAIN B": 2,
      "FILL A": 1, "BREAK": 1, "ENDING A": 2
    };

    const makeEmptyPatterns = (barsMap) => {
      const out = {};
      sections.forEach((sec) => {
        const len = (barsMap[sec] || 2) * 16;
        out[sec] = {};
        channels.forEach((ch) => { out[sec][ch] = Array.from({ length: len }, () => []); });
      });
      return out;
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

      onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); },
      _emit() { this._listeners.forEach((fn) => { try { fn(); } catch (_) {} }); },
      setSection(sec) { if (sections.includes(sec)) { this.currentSection = sec; this._emit(); } },
      setChord(chord) { this.currentChord = chord || "C"; this._emit(); },
      setCreatorFullScreen() {},
      getSectionBars(sec) { return this.sectionBars[sec] || 2; },
      setSectionBars(sec, bars) {
        const clamped = Math.max(1, Math.min(8, Number(bars) || 2));
        this.sectionBars[sec] = clamped;
        const expected = clamped * 16;
        this.patterns[sec] = this.patterns[sec] || {};
        channels.forEach((ch) => {
          const cur = Array.isArray(this.patterns[sec][ch]) ? this.patterns[sec][ch] : [];
          this.patterns[sec][ch] = cur.length < expected
            ? cur.concat(Array.from({ length: expected - cur.length }, () => []))
            : cur.slice(0, expected);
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
        this.channelEditConfig = {};
        this.channelRules = {};
        this.channelSf2 = {};
        this.patterns = makeEmptyPatterns(this.sectionBars);
        this.saveDraftToStorage();
        this._emit();
      },
      getChannelEditConfig(ch) { return this.channelEditConfig[Number(ch)] || { octaveShift: 0, volume: 1 }; },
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
        return this.channelRules[c] || { ntr: c >= 15 ? "melody" : "root", ntt: c >= 15 ? "melody" : "chord" };
      },
      setChannelRule(ch, patch) {
        const c = Number(ch);
        this.channelRules[c] = { ...this.getChannelRule(c), ...(patch || {}) };
        this._emit();
        return this.channelRules[c];
      },
      toggleStepNote(sec, ch, stepIdx, note, meta = {}) {
        const arr = this.patterns?.[sec]?.[Number(ch)];
        if (!Array.isArray(arr) || stepIdx < 0 || stepIdx >= arr.length) return;
        const cell = Array.isArray(arr[stepIdx]) ? arr[stepIdx] : [];
        const idx = cell.findIndex((item) => (typeof item === "object" ? Number(item.note) : Number(item)) === Number(note));
        if (idx >= 0) cell.splice(idx, 1);
        else cell.push({ note: Number(note), vel: Number(meta.vel) || 100, gateSteps: Number(meta.gateSteps) || 1 });
        arr[stepIdx] = cell;
        this._emit();
      },
      updateStepEvent(sec, ch, stepIdx, note, patch = {}) {
        const arr = this.patterns?.[sec]?.[Number(ch)];
        const cell = Array.isArray(arr?.[stepIdx]) ? arr[stepIdx] : [];
        const ev = cell.find((item) => (typeof item === "object" ? Number(item.note) : Number(item)) === Number(note));
        if (ev && typeof ev === "object") {
          if (patch.vel !== undefined) ev.vel = Number(patch.vel) || 100;
          if (patch.gateSteps !== undefined) ev.gateSteps = Number(patch.gateSteps) || 1;
          this._emit();
        }
      },
      getChordVoicing(chord, rootMidi = 60) {
        const isMinor = /m(?!aj)/i.test(String(chord || "C"));
        return isMinor ? [rootMidi, rootMidi + 3, rootMidi + 7] : [rootMidi, rootMidi + 4, rootMidi + 7];
      },
      saveDraftToStorage() {
        try { window.localStorage?.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.exportStylePackage())); } catch (_) {}
      },
      applySnapshot(snap) {
        if (!snap || typeof snap !== "object") return;
        const meta = snap.meta || {};
        this.styleName = meta.styleName || snap.styleName || this.styleName;
        this.tempo = Number(meta.tempo || snap.tempo || this.tempo) || 120;
        this.currentSection = meta.currentSection || snap.currentSection || "MAIN A";
        this.currentChord = meta.currentChord || snap.currentChord || "C";
        this.activePackId = meta.activePackId ?? null;
        this.sectionBars = { ...sectionBars, ...(snap.arrangement?.sectionBars || snap.sectionBars || {}) };
        const basePatterns = makeEmptyPatterns(this.sectionBars);
        const incoming = snap.patterns || {};
        sections.forEach((sec) => {
          const len = (this.sectionBars[sec] || 2) * 16;
          channels.forEach((ch) => {
            const raw = incoming?.[sec]?.[ch];
            if (Array.isArray(raw)) {
              basePatterns[sec][ch] = raw.slice(0, len).concat(Array.from({ length: Math.max(0, len - raw.length) }, () => []));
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
            styleName: this.styleName, tempo: this.tempo, timeSignature: this.timeSignature,
            currentSection: this.currentSection, currentChord: this.currentChord, activePackId: this.activePackId
          },
          arrangement: { sectionBars: { ...this.sectionBars } },
          mixer: { channelPrograms: { ...this.channelPrograms }, channelBanks: { ...this.channelBanks } },
          patterns: JSON.parse(JSON.stringify(this.patterns))
        };
      },
      syncToAudioEngine(audio) {
        audio?.setTempo?.(this.tempo);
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
      ctx = new AudioCtx({ latencyHint: "interactive" });
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.95;
      masterGain.connect(ctx.destination);
      return ctx;
    };

    const unlockFromGesture = () => {
      const c = ensureContext();
      if (c && c.state === "suspended") c.resume().catch(() => {});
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
        osc.connect(g); g.connect(masterGain);
        osc.start(now); osc.stop(now + 0.19);
        return;
      }
      const len = Math.floor(c.sampleRate * (note === 46 ? 0.3 : 0.12));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.32));
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      filter.type = note === 38 || note === 40 ? "bandpass" : "highpass";
      filter.frequency.value = note === 38 || note === 40 ? 1800 : 6500;
      const g = c.createGain();
      g.gain.setValueAtTime(gainVal * 0.7, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (note === 46 ? 0.3 : 0.12));
      src.connect(filter); filter.connect(g); g.connect(masterGain);
      src.start(now);
    };

    const wavRack = window.WavRack ? new window.WavRack() : {
      activeScope: null, setScope(s) { this.activeScope = s; },
      getParams() { return { enabled: true, startPct: 0, endPct: 100, eqLow: 0, eqMid: 0, eqHigh: 0, attack: 0.006, release: 0.14, delay: 0, echo: 0, reverb: 0 }; },
      hasWav() { return false; }, updateParams() {}, clearWav() {}, clearScope() {}, copyScope() {}, decodePendingBuffers() {}, loadWavFile() {}
    };

    const sf2Rack = window.Sf2Rack ? new window.Sf2Rack() : {
      activeScope: null, setScope(s) { this.activeScope = s; }, clearScope() {}, copyScope() {}, getChannelMeta() { return null; }
    };

    return {
      get ctx() { return ensureContext(); },
      get masterGain() { return masterGain; },
      wavRack, sf2Rack, channelSf2: {},
      ensureContext, unlockFromGesture,
      setTempo(bpm) { tempo = Math.max(40, Math.min(280, Number(bpm) || 120)); },
      setChannelProgram() {}, setChannelFx() {}, setSoloChannels() {}, setDrumPadVolume() {}, resetRuntimeState() {},
      async loadStylePackage() {},
      triggerChannelNote({ channel, note, velocity = 100 }) {
        const ch = Number(channel);
        if ((ch === 9 || ch === 10) && typeof wavRack.tryPlay === "function" && wavRack.tryPlay(ch, note, velocity, ensureContext(), masterGain)) return;
        triggerDrumSynth(note, velocity);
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
          const stepIdx = stepCounter % (bars * 16);
          [9, 10, 11, 12, 13, 14, 15, 16].forEach((ch) => {
            (sty?.patterns?.[sec]?.[ch]?.[stepIdx] || []).forEach((ev) => {
              const obj = typeof ev === "object" ? ev : { note: ev, vel: 100 };
              this.triggerChannelNote({ channel: ch, note: obj.note, velocity: obj.vel });
            });
          });
          onStepCallback?.(stepIdx);
          stepCounter++;
          stepTimer = setTimeout(schedule, (60 / tempo / 4) * 1000);
        };
        schedule();
      },
      stopTransport() {
        isPlaying = false;
        clearTimeout(stepTimer);
        stepTimer = null;
        stepCounter = 0;
        onStepCallback?.(-1);
      },
      isPlaying() { return isPlaying; }
    };
  }

  function boot() {
    setBootLog("Inicializando motor de estilo…");
    const sty = typeof window.StyleEngine === "function" ? new window.StyleEngine() : createFallbackStyleEngine();
    const draft = readDraftFromStorage();
    if (draft) { try { sty.applySnapshot(draft); } catch (_) {} }

    setBootLog("Inicializando motor de audio…");
    const audio = typeof window.StyleAudioEngine === "function" ? new window.StyleAudioEngine() : createFallbackAudioEngine();

    setBootLog("Montando interfaz MX1 Style Creator…");
    const app = new window.StyleCreatorApp({
      sty,
      audio,
      isPlayingGetter: () => Boolean(audio.isPlaying?.()),
      onTogglePlay: () => {
        if (audio.isPlaying?.()) { audio.stopTransport?.(); app.setActiveStep(-1); }
        else { audio.startTransport?.(sty, (stepIdx) => app.setActiveStep(stepIdx)); }
      },
      onChange: () => {
        sty.syncToAudioEngine?.(audio);
        if (app._isDrumChannel(app.selectedChannel)) window.DrumKitBridge?.notifyChannelSync?.(app._getActiveDrumChannel());
      }
    });

    window.DrumKitBridge?.bindCreator?.(app);
    sty.syncToAudioEngine?.(audio);
    window.mx1App = { sty, audio, creator: app };
    app.open(false);
    setBootLog("Listo.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { try { boot(); } catch (err) { showBootError(err); } });
  } else {
    try { boot(); } catch (err) { showBootError(err); }
  }
})();
