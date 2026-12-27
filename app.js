(function () {
  "use strict";

  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = [11, 12, 13, 14, 15, 16];

  class MX1StyleCreatorRunner {
    constructor() {
      this.sty = new window.StyEngine();
      this.pcm = window.korgPcmBank || null;
      this.audio = new window.StyleAudioEngine({ pcmBank: this.pcm });

      if (!this.audio.sf2Rack && typeof window.MX1Sf2Rack === "function") {
        this.audio.sf2Rack = new window.MX1Sf2Rack(this.audio);
      }

      this.isPlaying = false;
      this.stepTimer = null;
      this.currentStep = 0;
      this._userInteracted = false;

      this.creator = new window.StyleCreatorApp({
        sty: this.sty,
        audio: this.audio,
        onTogglePlay: () => this.togglePlay(),
        isPlayingGetter: () => this.isPlaying
      });

      this._bindFirstGestureUnlock();
      this.creator.open();
      this._hydrateRacksOnBoot();
    }

    async _hydrateRacksOnBoot() {
      await Promise.all([
        this.audio?.wavRack?._hydratedPromise?.catch?.(() => {}),
        this.audio?.sf2Rack?._hydratedPromise?.catch?.(() => {})
      ]);
      this.creator._syncRackScope?.();
      if (this.audio?.sf2Rack?.getChannelMeta) {
        SF2_CHANNELS.forEach((ch) => {
          const meta = this.audio.sf2Rack.getChannelMeta(ch);
          if (meta) {
            if (this.creator?.channelSf2) this.creator.channelSf2[ch] = meta;
            if (this.audio?.channelSf2) this.audio.channelSf2[ch] = meta;
          }
        });
      }
      if (this.creator.isOpen) this.creator._preserveScrollRender?.();
    }

    _bindFirstGestureUnlock() {
      const unlock = () => {
        if (this._userInteracted) return;
        this._userInteracted = true;

        if (!this.audio.pcmBank) {
          this.audio.pcmBank = window.korgPcmBank || (
            typeof window.KorgPcmMultiSampler === "function"
              ? new window.KorgPcmMultiSampler({ persistCache: false })
              : null
          );
        }

        const ctx = typeof this.audio.unlockFromGesture === "function"
          ? this.audio.unlockFromGesture()
          : this.audio?.ensureContext?.(true);

        if (ctx && ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        this.audio?.wavRack?.decodePendingBuffers?.(ctx);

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
      this._userInteracted = true;
      if (!this.audio.pcmBank) {
        this.audio.pcmBank = window.korgPcmBank || (
          typeof window.KorgPcmMultiSampler === "function"
            ? new window.KorgPcmMultiSampler({ persistCache: false })
            : null
        );
      }
      const ctx = typeof this.audio.unlockFromGesture === "function"
        ? this.audio.unlockFromGesture()
        : this.audio.ensureContext(true);
      this.audio?.wavRack?.decodePendingBuffers?.(ctx);

      this.audio.resetRuntimeState?.({ preserveWavRack: true, preserveSf2Rack: true });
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
          const ev = typeof raw === "object"
            ? { note: Number(raw.note), vel: Number(raw.vel ?? 100), gateSteps: Number(raw.gateSteps ?? 1) }
            : { note: Number(raw), vel: 100, gateSteps: 1 };

          const note = isDrum
            ? ev.note
            : this.sty.resolvePatternNote(ev.note, ch, this.sty.currentChord, 0, 0);

          const durSec = fx.cutTail
            ? Math.max(0.05, stepSec * 0.45)
            : Math.max(0.08, ev.gateSteps * stepSec);

          const padMul = isDrum ? this.creator.getDrumNoteVolume(note) : 1;
          const effVel = Math.max(1, Math.min(127, Math.round(ev.vel * fx.volume * padMul)));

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

  window.addEventListener("DOMContentLoaded", () => {
    window.mx1StyleCreatorRunner = new MX1StyleCreatorRunner();
  });
})();
