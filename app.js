(function () {
  "use strict";

  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = [11, 12, 13, 14, 15, 16];
  const DRUM_CHANNELS = new Set([9, 10]);

  function sanitizeDrumChannel(ch, fallback = 10) {
    const n = Number(ch);
    return DRUM_CHANNELS.has(n) ? n : fallback;
  }

  class MX1StyleCreatorRunner {
    constructor() {
      if (typeof window.StyEngine !== "function") {
        throw new Error("StyEngine no está cargado.");
      }
      if (typeof window.StyleAudioEngine !== "function") {
        throw new Error("StyleAudioEngine no está cargado.");
      }
      if (typeof window.StyleCreatorApp !== "function") {
        throw new Error("StyleCreatorApp no está cargado.");
      }

      this.sty = new window.StyEngine();
      this.audio = new window.StyleAudioEngine({ pcmBank: window.korgPcmBank || null });

      if (!this.audio.sf2Rack && typeof window.MX1Sf2Rack === "function") {
        try {
          this.audio.sf2Rack = new window.MX1Sf2Rack(this.audio);
        } catch (_) {}
      }

      this.isPlaying = false;
      this.muteSeq1 = false;
      this.muteSeq2 = false;
      this.stepTimer = null;
      this._subStepTimers = new Set();
      this.currentStep = 0;

      this.creator = new window.StyleCreatorApp({
        sty: this.sty,
        audio: this.audio,
        onTogglePlay: () => this.togglePlay(),
        isPlayingGetter: () => this.isPlaying,
        onOpenCubaseEdit: (channel) => this._openCubaseEditorOrder(channel)
      });
      this.creator.activeStep = 0;

      this._openCubaseEditorOrder = (channel) => {
        const ch = Number(channel || this.creator?.selectedChannel || this.creator?.activeChannel || 11) || 11;
        if (typeof window.__mx1OpenCubaseEdit === "function") {
          return window.__mx1OpenCubaseEdit(ch);
        }
        if (typeof window.openMX1CubaseEditor === "function") {
          return window.openMX1CubaseEditor(ch);
        }
        return false;
      };

      this._syncSamplingPadSX({ allowKitSync: false });
      this._bindFirstGestureUnlock();

      try {
        this.creator.open();
      } catch (err) {
        console.warn("[MX1Runner] Error al abrir creator:", err);
        this.creator.statusMessage = `Aviso al abrir editor: ${err?.message || err}`;
      }

      this._hydrateRacksOnBoot();
    }

    _getActiveScope() {
      return (
        this.sty?.meta?.activePackId ||
        this.sty?.activePackId ||
        this.creator?._getStyleScopeId?.() ||
        this.audio?.wavRack?.activeScope ||
        this.audio?.sf2Rack?.activeScope ||
        null
      );
    }

    _clearSubStepTimers() {
      for (const id of this._subStepTimers) {
        clearTimeout(id);
      }
      this._subStepTimers.clear();
    }

    _scheduleSubStep(fn, delayMs) {
      if (delayMs <= 1.5) {
        fn();
        return;
      }
      const id = setTimeout(() => {
        this._subStepTimers.delete(id);
        if (this.isPlaying) fn();
      }, delayMs);
      this._subStepTimers.add(id);
    }

    _syncSamplingPadSX({ allowKitSync = true } = {}) {
      const sx = this.creator?.samplingPadSX || window.__mx1SamplingPadSX || null;
      if (!sx) return;
      sx.audioEngine = this.audio;
      if (this.creator && !this.creator.samplingPadSX) this.creator.samplingPadSX = sx;

      const boundKit = Number(this.sty?.meta?.sxKitId || 0) || null;
      const snap = this.sty?.samplingPadSX || window.__mx1SamplingPadSXState || null;
      if (snap && typeof sx.applyState === "function") {
        try {
          sx.applyState(
            { ...snap, currentKit: boundKit || snap.currentKit || sx.currentKit || 1 },
            { notify: false }
          );
        } catch (_) {}
      }

      const activeCh = sanitizeDrumChannel(sx.activeChannel ?? snap?.activeChannel, 10);
      sx.activeChannel = activeCh;

      try {
        this.audio?.setSamplingPadSX?.(sx);
        if (sx.enabled && boundKit) {
          this.audio?.setDrumSamplerMode?.(true, activeCh);
        }
      } catch (_) {}

      if (allowKitSync && boundKit && typeof sx.loadKit === "function" && Number(sx.currentKit) !== boundKit) {
        try { sx.loadKit(boundKit); } catch (_) {}
      }

      if (window.MX1SxBridge?.applyDrumConfigToSty && this.sty) {
        try {
          const state = typeof sx.exportState === "function" ? sx.exportState() : snap;
          if (state) window.MX1SxBridge.applyDrumConfigToSty(this.sty, state);
        } catch (_) {}
      }
    }

    _ensurePcmBank() {
      if (this.audio.pcmBank) return this.audio.pcmBank;
      this.audio.pcmBank = window.korgPcmBank || (
        typeof window.KorgPcmMultiSampler === "function"
          ? new window.KorgPcmMultiSampler({ persistCache: false })
          : null
      );
      return this.audio.pcmBank;
    }

    _unlockAudio() {
      this._ensurePcmBank();
      this._syncSamplingPadSX({ allowKitSync: false });
      const ctx = typeof this.audio.unlockFromGesture === "function"
        ? this.audio.unlockFromGesture()
        : this.audio?.ensureContext?.(true);

      if (ctx?.state === "suspended") {
        try { ctx.resume().catch(() => {}); } catch (_) {}
      }
      try { this.audio?.wavRack?.decodePendingBuffers?.(ctx); } catch (_) {}
      return ctx;
    }

    async _hydrateRacksOnBoot() {
      try {
        await Promise.all([
          this.audio?.wavRack?._hydratedPromise?.catch?.(() => {}),
          this.audio?.sf2Rack?._hydratedPromise?.catch?.(() => {})
        ]);
      } catch (_) {}

      const scope = this._getActiveScope();
      if (scope) {
        try { this.audio?.wavRack?.setScope?.(scope); } catch (_) {}
        try { this.audio?.sf2Rack?.setScope?.(scope); } catch (_) {}
      }
      try { this.creator._syncRackScope?.(); } catch (_) {}
      this._syncSamplingPadSX({ allowKitSync: true });

      const getMeta = this.audio?.sf2Rack?.getChannelMeta;
      if (typeof getMeta === "function") {
        SF2_CHANNELS.forEach((ch) => {
          try {
            const meta = this.audio.sf2Rack.getChannelMeta(ch, scope);
            if (!meta) return;
            if (this.creator.channelSf2) this.creator.channelSf2[ch] = meta;
            if (this.audio.channelSf2) this.audio.channelSf2[ch] = meta;
          } catch (_) {}
        });
      }

      if (this.creator.isOpen) {
        try { this.creator._preserveScrollRender?.(); } catch (_) {}
      }
    }

    _bindFirstGestureUnlock() {
      let unlocked = false;
      const unlock = () => {
        if (unlocked) return;
        unlocked = true;
        this._unlockAudio();
        window.removeEventListener("pointerdown", unlock, true);
        window.removeEventListener("touchstart", unlock, true);
        window.removeEventListener("keydown", unlock, true);
      };

      window.addEventListener("pointerdown", unlock, { capture: true, passive: true });
      window.addEventListener("touchstart", unlock, { capture: true, passive: true });
      window.addEventListener("keydown", unlock, { capture: true });
    }

    togglePlay() {
      if (this.isPlaying) this.stop();
      else this.start();
    }

    async start() {
      this._unlockAudio();
      this._clearSubStepTimers();
      await Promise.allSettled([
        this.audio?.wavRack?._hydratedPromise,
        this.audio?.sf2Rack?._hydratedPromise
      ]);
      try {
        this.audio.resetRuntimeState?.({ preserveWavRack: true, preserveSf2Rack: true });
      } catch (_) {}

      const scope = this._getActiveScope();
      if (scope) {
        try { this.audio?.wavRack?.setScope?.(scope); } catch (_) {}
        try { this.audio?.sf2Rack?.setScope?.(scope); } catch (_) {}
      }

      this._syncSamplingPadSX({ allowKitSync: true });
      try { this.creator._syncRackScope?.(); } catch (_) {}
      try { this.sty.syncToAudioEngine(this.audio); } catch (_) {}
      try { this.creator._syncAudioAudibilityAndFx?.(); } catch (_) {}

      this.isPlaying = true;
      this.currentStep = 0;
      this.creator.activeStep = 0;
      this._tick();
    }

    stop() {
      this.isPlaying = false;
      if (this.stepTimer) {
        clearTimeout(this.stepTimer);
        this.stepTimer = null;
      }
      this._clearSubStepTimers();
      this.currentStep = 0;
      this.creator.activeStep = -1;
      try { this.creator.setActiveStep(-1); } catch (_) {}
    }

    _tick() {
      if (!this.isPlaying) return;

      const sec = this.sty.currentSection || "MAIN A";
      const bars = Math.max(1, Number(this.sty.sectionBars?.[sec] || 2));
      const totalSteps = bars * 16;
      const stepIdx = this.currentStep % totalSteps;

      this.creator.activeStep = stepIdx;
      try { this.creator.setActiveStep(stepIdx); } catch (_) {}
      this._triggerStep(sec, stepIdx);

      const bpm = Math.max(40, Math.min(280, Number(this.sty.tempo) || 120));
      const stepMs = (60 / bpm / 4) * 1000;

      this.currentStep = (stepIdx + 1) % totalSteps;
      this.stepTimer = setTimeout(() => this._tick(), stepMs);
    }

    _triggerStep(sec, stepIdx) {
      const patterns = this.sty.patterns?.[sec];
      const bpm = Math.max(40, Math.min(280, Number(this.sty.tempo) || 120));
      const stepSec = 60 / bpm / 4;
      const ctx = this.audio.ensureContext?.(false) || this.audio.ctx || null;

      if (ctx?.state === "suspended") {
        try { ctx.resume().catch(() => {}); } catch (_) {}
      }

      if (patterns && !this.muteSeq1) {
        MX1_CHANNELS.forEach((ch) => {
          if (!this.creator.isChannelAudible(ch)) return;
          const stepEvents = patterns[ch]?.[stepIdx];
          if (!Array.isArray(stepEvents) || !stepEvents.length) return;

          const isDrum = DRUM_CHANNELS.has(ch);
          const fx = this.creator.getChannelFx(ch);
          const sf2 = this.creator.getChannelSf2?.(ch) || null;

          stepEvents.forEach((raw) => {
            const isObj = raw && typeof raw === "object";
            const rawNote = Number(isObj ? raw.note : raw);
            if (!Number.isFinite(rawNote)) return;

            const offsetSteps = isObj ? Math.max(0, Number(raw.offsetSteps) || 0) : 0;
            const delayMs = offsetSteps * stepSec * 1000;
            const vel = Number(isObj ? (raw.vel ?? 100) : 100);
            const gateSteps = Number(isObj ? (raw.gateSteps ?? 1) : 1);

            const note = isDrum
              ? rawNote
              : this.sty.resolvePatternNote(rawNote, ch, this.sty.currentChord, 0, 0);

            const durSec = fx.cutTail
              ? Math.max(0.05, stepSec * 0.45)
              : Math.max(0.06, gateSteps * stepSec);

            const padMul = isDrum ? this.creator.getDrumNoteVolume(note) : 1;
            const effVel = Math.max(1, Math.min(127, Math.round(vel * fx.volume * padMul)));

            const fire = () => {
              try {
                const when = ctx && ctx.state === "running" ? ctx.currentTime : undefined;
                this.audio.triggerChannelNote({
                  channel: ch,
                  note,
                  velocity: effVel,
                  durSec,
                  when,
                  prog: this.sty.channelPrograms?.[ch] ?? 0,
                  bank: this.sty.channelBanks?.[ch] ?? 0,
                  sf2,
                  bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
                  preScaledVel: true
                });
              } catch (_) {}
            };

            this._scheduleSubStep(fire, delayMs);
          });
        });
      }

      if (!this.muteSeq2 && typeof window.__mx1TriggerSeq2Step === "function") {
        try {
          window.__mx1TriggerSeq2Step(sec, stepIdx, bpm, this.audio, this.sty, this.creator);
        } catch (_) {}
      }
    }
  }

  function mountRunner() {
    if (window.mx1StyleCreatorRunner) return;
    try {
      window.mx1StyleCreatorRunner = new MX1StyleCreatorRunner();
    } catch (err) {
      if (typeof window.__mx1ShowFatal === "function") {
        window.__mx1ShowFatal(err);
      } else {
        console.error(err);
      }
    }
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", mountRunner, { once: true });
  } else {
    mountRunner();
  }
})();
