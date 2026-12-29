(function () {
  "use strict";

  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = [11, 12, 13, 14, 15, 16];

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
      this.stepTimer = null;
      this.currentStep = 0;

      this.creator = new window.StyleCreatorApp({
        sty: this.sty,
        audio: this.audio,
        onTogglePlay: () => this.togglePlay(),
        isPlayingGetter: () => this.isPlaying
      });

      this._syncSamplingPadSX();

      this._bindFirstGestureUnlock();
      this.creator.open();
      this._hydrateRacksOnBoot();
    }

    _syncSamplingPadSX() {
      const sx = this.creator?.samplingPadSX || window.__mx1SamplingPadSX || null;
      if (!sx) return;
      sx.audioEngine = this.audio;
      if (this.creator && !this.creator.samplingPadSX) this.creator.samplingPadSX = sx;
      try {
        this.audio?.setSamplingPadSX?.(sx);
        if (sx.enabled) {
          this.audio?.setDrumSamplerMode?.(true, sx.activeChannel || 10);
        }
      } catch (_) {}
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
      this._syncSamplingPadSX();
      const ctx = typeof this.audio.unlockFromGesture === "function"
        ? this.audio.unlockFromGesture()
        : this.audio?.ensureContext?.(true);

      if (ctx?.state === "suspended") ctx.resume().catch(() => {});
      this.audio?.wavRack?.decodePendingBuffers?.(ctx);
      return ctx;
    }

    async _hydrateRacksOnBoot() {
      await Promise.all([
        this.audio?.wavRack?._hydratedPromise?.catch?.(() => {}),
        this.audio?.sf2Rack?._hydratedPromise?.catch?.(() => {})
      ]);

      this.creator._syncRackScope?.();
      this._syncSamplingPadSX();

      const getMeta = this.audio?.sf2Rack?.getChannelMeta;
      if (typeof getMeta === "function") {
        SF2_CHANNELS.forEach((ch) => {
          const meta = this.audio.sf2Rack.getChannelMeta(ch);
          if (!meta) return;
          if (this.creator.channelSf2) this.creator.channelSf2[ch] = meta;
          if (this.audio.channelSf2) this.audio.channelSf2[ch] = meta;
        });
      }

      if (this.creator.isOpen) this.creator._preserveScrollRender?.();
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

    start() {
      this._unlockAudio();
      this.audio.resetRuntimeState?.({ preserveWavRack: true, preserveSf2Rack: true });
      this._syncSamplingPadSX();
      this.creator._syncRackScope?.();
      this.sty.syncToAudioEngine(this.audio);
      this.creator._syncAudioAudibilityAndFx?.();

      this.isPlaying = true;
      this.currentStep = 0;
      this._tick();
    }

    stop() {
      this.isPlaying = false;
      if (this.stepTimer) {
        clearTimeout(this.stepTimer);
        this.stepTimer = null;
      }
      this.currentStep = 0;
      this.creator.setActiveStep(-1);
    }

    _tick() {
      if (!this.isPlaying) return;

      const sec = this.sty.currentSection || "MAIN A";
      const bars = Math.max(1, Number(this.sty.sectionBars?.[sec] || 2));
      const totalSteps = bars * 16;
      const stepIdx = this.currentStep % totalSteps;

      this.creator.setActiveStep(stepIdx);
      this._triggerStep(sec, stepIdx);

      const bpm = Math.max(40, Math.min(280, Number(this.sty.tempo) || 120));
      const stepMs = (60 / bpm / 4) * 1000;

      this.currentStep = (stepIdx + 1) % totalSteps;
      this.stepTimer = setTimeout(() => this._tick(), stepMs);
    }

    _triggerStep(sec, stepIdx) {
      const patterns = this.sty.patterns?.[sec];
      if (!patterns) return;

      const bpm = Math.max(40, Math.min(280, Number(this.sty.tempo) || 120));
      const stepSec = 60 / bpm / 4;

      MX1_CHANNELS.forEach((ch) => {
        if (!this.creator.isChannelAudible(ch)) return;
        const stepEvents = patterns[ch]?.[stepIdx];
        if (!Array.isArray(stepEvents) || !stepEvents.length) return;

        const isDrum = ch === 10 || ch === 9;
        const fx = this.creator.getChannelFx(ch);
        const sf2 = this.creator.getChannelSf2?.(ch) || null;

        stepEvents.forEach((raw) => {
          const isObj = raw && typeof raw === "object";
          const rawNote = Number(isObj ? raw.note : raw);
          const vel = Number(isObj ? (raw.vel ?? 100) : 100);
          const gateSteps = Number(isObj ? (raw.gateSteps ?? 1) : 1);

          const note = isDrum
            ? rawNote
            : this.sty.resolvePatternNote(rawNote, ch, this.sty.currentChord, 0, 0);

          const durSec = fx.cutTail
            ? Math.max(0.05, stepSec * 0.45)
            : Math.max(0.08, gateSteps * stepSec);

          const padMul = isDrum ? this.creator.getDrumNoteVolume(note) : 1;
          const effVel = Math.max(1, Math.min(127, Math.round(vel * fx.volume * padMul)));

          this.audio.triggerChannelNote({
            channel: ch,
            note,
            velocity: effVel,
            durSec,
            prog: this.sty.channelPrograms?.[ch] ?? 0,
            bank: this.sty.channelBanks?.[ch] ?? 0,
            sf2,
            bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
            preScaledVel: true
          });
        });
      });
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
        throw err;
      }
    }
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", mountRunner, { once: true });
  } else {
    mountRunner();
  }
})();
