(function () {
  "use strict";

  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = [11, 12, 13, 14, 15, 16];
  const DRUM_CHANNELS = new Set([10, 9]);

  class MX1StyleCreatorRunner {
    constructor() {
      this.sty = new window.StyEngine();
      this.audio = new window.StyleAudioEngine({ pcmBank: window.korgPcmBank || null });

      if (!this.audio.sf2Rack && typeof window.MX1Sf2Rack === "function") {
        this.audio.sf2Rack = new window.MX1Sf2Rack(this.audio);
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

      this._bindFirstGestureUnlock();
      this.creator.open();
      this._hydrateRacksOnBoot();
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
      const ctx = typeof this.audio.unlockFromGesture === "function"
        ? this.audio.unlockFromGesture()
        : this.audio?.ensureContext?.(true);

      if (ctx?.state === "suspended") ctx.resume().catch(() => {});
      this.audio?.wavRack?.decodePendingBuffers?.(ctx);
      return ctx;
    }

    _syncDrumKitState() {
      const creator = this.creator;
      if (!creator) return;

      if (DRUM_CHANNELS.has(Number(creator.selectedChannel))) {
        creator.drumKitChannel = Number(creator.selectedChannel);
      } else if (!DRUM_CHANNELS.has(Number(creator.drumKitChannel))) {
        creator.drumKitChannel = 10;
      }

      creator._syncRackScope?.();
    }

    async _hydrateRacksOnBoot() {
      await Promise.all([
        this.audio?.wavRack?._hydratedPromise?.catch?.(() => {}),
        this.audio?.sf2Rack?._hydratedPromise?.catch?.(() => {})
      ]);

      this._syncDrumKitState();

      const getMeta = this.audio?.sf2Rack?.getChannelMeta;
      if (typeof getMeta === "function") {
        SF2_CHANNELS.forEach((ch) => {
          const meta = this.audio.sf2Rack.getChannelMeta(ch);
          if (!meta) return;
          if (this.creator.channelSf2) this.creator.channelSf2[ch] = meta;
          if (this.audio.channelSf2) this.audio.channelSf2[ch] = meta;
        });
      }

      // Sincroniza pads del SPD-SX con los WAV ya cargados en CH10/CH9 si existen
      const scope = this.creator._getStyleScopeId?.();
      if (Array.isArray(this.creator.sxPads) && this.audio?.wavRack?.hasWav) {
        const drumCh = Number(this.creator.drumKitChannel) || 10;
        this.creator.sxPads.forEach((pad) => {
          if (this.audio.wavRack.hasWav(drumCh, pad.note, scope)) {
            pad.loaded = true;
          }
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
      this._syncDrumKitState();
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

      // Apaga loops activos del SPD-SX al detener el transporte sin cerrar el overlay
      if (Array.isArray(this.creator?.sxPads)) {
        this.creator.sxPads.forEach((pad) => {
          pad.loop = false;
        });
      }
      this.audio?.stopAll?.();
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

    _getDrumPadConfig(ch, note) {
      const pads = this.creator?.sxPads;
      if (!Array.isArray(pads)) return null;
      const activeCh = Number(this.creator?.drumKitChannel) || 10;
      if (Number(ch) !== activeCh && Number(ch) !== 10) return null;
      return pads.find((p) => Number(p.note) === Number(note)) || null;
    }

    _triggerStep(sec, stepIdx) {
      const patterns = this.sty.patterns?.[sec];
      if (!patterns) return;

      const bpm = Math.max(40, Math.min(280, Number(this.sty.tempo) || 120));
      const stepSec = 60 / bpm / 4;
      const sxMaster = Number.isFinite(Number(this.creator?.sxMasterVol))
        ? Number(this.creator.sxMasterVol)
        : 1;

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
          const vel = Number(isObj ? (raw.vel ?? 100) : 100);
          const gateSteps = Number(isObj ? (raw.gateSteps ?? 1) : 1);

          const note = isDrum
            ? rawNote
            : this.sty.resolvePatternNote(rawNote, ch, this.sty.currentChord, 0, 0);

          const sxPad = isDrum ? this._getDrumPadConfig(ch, note) : null;
          const effectiveGate = sxPad?.loop ? Math.max(gateSteps, 2) : gateSteps;

          const durSec = fx.cutTail
            ? Math.max(0.05, stepSec * 0.45)
            : Math.max(0.08, effectiveGate * stepSec);

          const padMul = isDrum ? this.creator.getDrumNoteVolume(note) : 1;
          const sxMul = isDrum ? (sxMaster * (Number(sxPad?.pitch) || 1)) : 1;
          const effVel = Math.max(1, Math.min(127, Math.round(vel * fx.volume * padMul * sxMul)));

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
