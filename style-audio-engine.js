(function () {
  "use strict";

  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);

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
    reverb: 0.0,
    mute: false
  });

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function createImpulseBuffer(ctx, seconds = 1.6, decay = 2.3) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return impulse;
  }

  class StyleAudioEngine {
    constructor(opts = {}) {
      this.ctx = opts.ctx || null;
      this.masterGain = null;
      this.drumsGain = null;
      this.acmpGain = null;
      this.leadGain = null;

      this.tempo = 120;
      this.pitchBendSemitones = 0;
      this.modulation = 0;

      this.pcmBank = opts.pcmBank || window.korgPcmBank || null;
      this.wavRack = opts.wavRack || (typeof window.MX1WavRack === "function" ? new window.MX1WavRack(this) : null);
      this.sf2Rack = opts.sf2Rack || (typeof window.MX1Sf2Rack === "function" ? new window.MX1Sf2Rack(this) : null);

      this.samplingPadSX = opts.samplingPadSX || window.__mx1SamplingPadSX || null;
      this.drumSamplerEnabled = false;
      this.drumSamplerChannel = 10;

      this.channelPrograms = { 10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65 };
      this.channelBanks = {};
      this.channelFx = {};
      this.channelSf2 = {};
      this.mutedChannels = new Set();
      this.soloChannels = new Set();
      this.drumPadVolumes = new Map();

      this._noiseBuffer = null;
      this._reverbImpulse = null;
      this._channelFxBuses = new Map();
      this._masterRampedIn = false;
      this._resumingPromise = null;
      this._pcmAttached = false;
      this._lastResumeAttemptMs = 0;

      CHANNELS.forEach((ch) => { this.channelFx[ch] = { ...DEFAULT_FX }; });
      SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = null; });

      if (this.samplingPadSX) {
        this.setSamplingPadSX(this.samplingPadSX);
      }
    }

    setSamplingPadSX(plugin) {
      this.samplingPadSX = plugin || null;
      if (this.samplingPadSX) {
        try {
          this.samplingPadSX.audioEngine = this;
          window.__mx1SamplingPadSX = this.samplingPadSX;
        } catch (_) {}
      }
    }

    setDrumSamplerMode(enabled, channel = 10) {
      this.drumSamplerEnabled = Boolean(enabled);
      if (Number(channel) === 9 || Number(channel) === 10) {
        this.drumSamplerChannel = Number(channel);
      }
    }

    getDrumSamplerMode() {
      return { enabled: this.drumSamplerEnabled, channel: this.drumSamplerChannel };
    }

    _applySamplingPadSXFromState(rawSx) {
      const bridge = window.MX1SxBridge;
      const sx = rawSx || window.__mx1SamplingPadSXState || null;
      if (!sx) return null;
      const norm = bridge?.normalizeState ? bridge.normalizeState(sx) : sx;
      window.__mx1SamplingPadSXState = norm;
      const activeCh = norm.activeChannel === 9 || norm.activeChannel === 10 ? norm.activeChannel : 10;
      this.setDrumSamplerMode(Boolean(norm.enabled), activeCh);
      if (this.samplingPadSX?.applyState) {
        try { this.samplingPadSX.applyState(norm, { notify: false }); } catch (_) {}
      }
      return norm;
    }

    _rampMasterGain(target = 0.9, durationSec = 0.03) {
      if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      const g = this.masterGain.gain;
      try {
        g.cancelScheduledValues(now);
        const startVal = !this._masterRampedIn
          ? 0.0001
          : Math.max(0.0001, Number.isFinite(g.value) ? g.value : 0.0001);
        g.setValueAtTime(startVal, now);
        g.linearRampToValueAtTime(target, now + durationSec);
      } catch (_) {
        g.value = target;
      }
      this._masterRampedIn = true;
    }

    _syncRunningContextState() {
      if (!this.ctx || this.ctx.state !== "running") return;
      if (!this._masterRampedIn) this._rampMasterGain(0.9, 0.03);
      if (!this._pcmAttached) {
        this._pcmAttached = true;
        try { this.pcmBank?.attachAudio?.(this.ctx, this.masterGain); } catch (_) {}
      }
      try { this.wavRack?.decodePendingBuffers?.(this.ctx); } catch (_) {}
    }

    ensureContext(resume = false) {
      if (!this.ctx) {
        if (!resume) return null;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        try {
          this.ctx = window.__mx1AudioCtx || (window.__mx1AudioCtx = new AudioCtx());
        } catch (_) {
          return null;
        }
      }

      if (!this.masterGain) {
        try {
          const now = this.ctx.currentTime;
          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.setValueAtTime(0.0001, now);

          this.drumsGain = this.ctx.createGain();
          this.acmpGain = this.ctx.createGain();
          this.leadGain = this.ctx.createGain();

          const limiter = this.ctx.createDynamicsCompressor();
          limiter.threshold.setValueAtTime(-3, now);
          limiter.knee.setValueAtTime(12, now);
          limiter.ratio.setValueAtTime(8, now);
          limiter.attack.setValueAtTime(0.003, now);
          limiter.release.setValueAtTime(0.15, now);

          this.drumsGain.connect(this.masterGain);
          this.acmpGain.connect(this.masterGain);
          this.leadGain.connect(this.masterGain);
          this.masterGain.connect(limiter);
          limiter.connect(this.ctx.destination);
        } catch (_) {
          return this.ctx;
        }
      }

      if (resume && this.ctx.state === "suspended") {
        const nowMs = Date.now();
        if (!this._resumingPromise && nowMs - this._lastResumeAttemptMs > 1500) {
          this._lastResumeAttemptMs = nowMs;
          this._resumingPromise = this.ctx.resume()
            .then(() => this._syncRunningContextState())
            .catch(() => {})
            .finally(() => { this._resumingPromise = null; });
        }
      } else {
        this._syncRunningContextState();
      }

      return this.ctx;
    }

    unlockFromGesture() {
      return this.ensureContext(true);
    }

    _resolveBusDest(busName = "lead", ctx = this.ctx) {
      this.ensureContext(false);
      if (!ctx) return null;
      if (busName === "drums") return this.drumsGain || this.masterGain || ctx.destination;
      if (busName === "accompaniment") return this.acmpGain || this.masterGain || ctx.destination;
      return this.leadGain || this.masterGain || ctx.destination;
    }

    _getReverbImpulse(ctx) {
      if (!this._reverbImpulse || this._reverbImpulse.sampleRate !== ctx.sampleRate) {
        this._reverbImpulse = createImpulseBuffer(ctx, 1.6, 2.3);
      }
      return this._reverbImpulse;
    }

    _ensureChannelFxBus(ctx, ch, destNode) {
      const c = Number(ch);
      const key = `${ctx.sampleRate}:${c}`;
      const existing = this._channelFxBuses.get(key);
      if (existing && existing.ctx === ctx && existing.dest === destNode) return existing;

      const now = ctx.currentTime;
      const delaySend = ctx.createGain();
      delaySend.gain.setValueAtTime(0.0, now);
      const dNode = ctx.createDelay(1.2);
      dNode.delayTime.setValueAtTime(0.28, now);
      const fb = ctx.createGain();
      fb.gain.setValueAtTime(0.32, now);
      delaySend.connect(dNode);
      dNode.connect(fb);
      fb.connect(dNode);
      dNode.connect(destNode);

      const echoSend = ctx.createGain();
      echoSend.gain.setValueAtTime(0.0, now);
      [0.16, 0.32, 0.48].forEach((t, idx) => {
        const eDelay = ctx.createDelay(1.0);
        eDelay.delayTime.setValueAtTime(t, now);
        const eGain = ctx.createGain();
        eGain.gain.setValueAtTime(Math.pow(0.5, idx + 1), now);
        echoSend.connect(eDelay);
        eDelay.connect(eGain);
        eGain.connect(destNode);
      });

      const reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(0.0, now);
      const conv = ctx.createConvolver();
      conv.buffer = this._getReverbImpulse(ctx);
      reverbSend.connect(conv);
      conv.connect(destNode);

      const bus = { ctx, ch: c, dest: destNode, delaySend, dNode, fb, echoSend, reverbSend };
      this._channelFxBuses.set(key, bus);
      return bus;
    }

    setTempo(bpm) { this.tempo = clamp(bpm, 40, 280, 120); }

    setPitchBend(semitones) {
      this.pitchBendSemitones = clamp(semitones, -24, 24, 0);
      this.pcmBank?.setPitchBend?.(this.pitchBendSemitones);
    }

    setModulation(amount) {
      this.modulation = clamp(amount, 0, 1, 0);
      this.pcmBank?.setModulation?.(this.modulation);
    }

    setDrumPadVolume(note, vol) {
      const v = clamp(vol, 0, 1.5, 1);
      this.drumPadVolumes.set(Number(note), v);
      this.pcmBank?.setDrumPadVolume?.(Number(note), v);
    }

    getDrumPadVolume(note) {
      const v = this.drumPadVolumes.get(Number(note));
      return Number.isFinite(v) ? v : 1;
    }

    setChannelFx(ch, patch = {}) {
      const c = Number(ch);
      this.channelFx[c] = { ...(this.channelFx[c] || DEFAULT_FX), ...patch };
      if (patch.mute === true) this.mutedChannels.add(c);
      if (patch.mute === false) this.mutedChannels.delete(c);
    }

    isSf2Channel(ch) { return SF2_CHANNELS.has(Number(ch)); }

    async loadChannelSf2(ch, file, meta = {}) {
      const c = Number(ch);
      if (!this.isSf2Channel(c) || !file) return false;
      this.ensureContext(true);

      const scope = meta.scope || this.sf2Rack?.activeScope || "global";
      let savedMeta = null;
      if (this.sf2Rack?.loadSf2File) {
        const res = await this.sf2Rack.loadSf2File(c, file, { ...meta, scope });
        if (res && typeof res === "object") savedMeta = res;
      } else if (this.sf2Rack?.loadChannelSf2) {
        const res = await this.sf2Rack.loadChannelSf2(c, file, { ...meta, scope });
        if (res && typeof res === "object") savedMeta = res;
      }

      const entry = savedMeta || {
        name: meta.name || file.name || "soundfont.sf2",
        size: Number(file.size) || Number(meta.size) || 0,
        hash: meta.hash || null,
        scope,
        loadedAt: meta.loadedAt || new Date().toISOString()
      };
      this.channelSf2[c] = entry;
      return entry;
    }

    async clearChannelSf2(ch) {
      const c = Number(ch);
      if (!this.isSf2Channel(c)) return false;
      if (this.sf2Rack?.clearSf2) await this.sf2Rack.clearSf2(c);
      else if (this.sf2Rack?.clearChannel) await this.sf2Rack.clearChannel(c);
      this.channelSf2[c] = null;
      return true;
    }

    setChannelProgram(ch, prog, bank = 0) {
      const c = Number(ch);
      this.channelPrograms[c] = Number(prog) || 0;
      this.channelBanks[c] = Number(bank) || 0;
    }

    setSoloChannels(channels = []) {
      this.soloChannels = new Set((Array.isArray(channels) ? channels : []).map(Number));
    }

    isChannelAudible(ch) {
      const c = Number(ch);
      if (this.mutedChannels.has(c)) return false;
      return this.soloChannels.size > 0 ? this.soloChannels.has(c) : true;
    }

    resetRuntimeState(opts = {}) {
      const preserveWavRack = opts.preserveWavRack === true;
      const preserveSf2Rack = opts.preserveSf2Rack === true;
      const preserveSx = opts.preserveSamplingPadSX === true;
      this.drumPadVolumes.clear();
      this.mutedChannels.clear();
      this.soloChannels.clear();
      this.channelBanks = {};
      this.channelPrograms = { 10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65 };
      CHANNELS.forEach((ch) => { this.channelFx[ch] = { ...DEFAULT_FX }; });
      if (!preserveSx) {
        this.drumSamplerEnabled = false;
        this.drumSamplerChannel = 10;
      }
      if (!preserveSf2Rack) {
        SF2_CHANNELS.forEach((ch) => { this.channelSf2[ch] = null; });
        this.sf2Rack?.clearAll?.().catch?.(() => {});
      }
      if (!preserveWavRack) {
        this.wavRack?.clearAll?.().catch?.(() => {});
      }
      try { this.pcmBank?.reset?.(); } catch (_) {}
      try { this.pcmBank?.syncFromAudioEngine?.(this); } catch (_) {}
    }

    _getNoiseBuffer(ctx) {
      if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) return this._noiseBuffer;
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
      return buf;
    }

    _connectSend(ctx, sourceNode, sendBus, level, now) {
      sendBus.gain.setTargetAtTime(level, now, 0.03);
      const send = ctx.createGain();
      send.gain.setValueAtTime(1.0, now);
      sourceNode.connect(send);
      send.connect(sendBus);
    }

    _routeTimeEffects(ctx, sourceNode, destNode, fx, now, ch = 0) {
      const delayMix = clamp(fx.delay, 0, 1, 0);
      const echoMix = clamp(fx.echo, 0, 1, 0);
      const reverbMix = clamp(fx.reverb, 0, 1, 0);
      if (delayMix <= 0.02 && echoMix <= 0.02 && reverbMix <= 0.02) return;

      const bus = this._ensureChannelFxBus(ctx, ch, destNode);
      if (delayMix > 0.02) {
        bus.dNode.delayTime.setTargetAtTime(clamp(fx.delayTime, 0.05, 0.9, 0.28), now, 0.03);
        bus.fb.gain.setTargetAtTime(clamp(fx.delayFeedback, 0, 0.75, 0.32), now, 0.03);
        this._connectSend(ctx, sourceNode, bus.delaySend, delayMix * 0.45, now);
      }
      if (echoMix > 0.02) this._connectSend(ctx, sourceNode, bus.echoSend, echoMix * 0.45, now);
      if (reverbMix > 0.02) this._connectSend(ctx, sourceNode, bus.reverbSend, reverbMix * 0.45, now);
    }

    async loadStylePackage(styleJson) {
      if (!styleJson || typeof styleJson !== "object") return false;

      let normalized = styleJson;
      if (typeof window.validateAndMigrateStyle === "function") {
        const res = window.validateAndMigrateStyle(styleJson);
        if (!res.ok || !res.style) return false;
        normalized = res.style;
      }

      const scopeId = normalized.meta?.activePackId || this.wavRack?.activeScope || "global";
      this.wavRack?.setScope?.(scopeId);
      this.sf2Rack?.setScope?.(scopeId);

      await Promise.allSettled([this.wavRack?._hydratedPromise, this.sf2Rack?._hydratedPromise]);
      const mixer = normalized.mixer || normalized;
      const sxState = mixer.samplingPadSX || normalized.samplingPadSX || null;
      this.resetRuntimeState({ preserveWavRack: true, preserveSf2Rack: true, preserveSamplingPadSX: Boolean(sxState) });

      const meta = normalized.meta || normalized;

      this.setTempo(meta.tempo ?? 120);
      if (mixer.channelPrograms) {
        Object.entries(mixer.channelPrograms).forEach(([ch, prog]) => {
          this.setChannelProgram(ch, prog, mixer.channelBanks?.[ch] ?? 0);
        });
      }
      if (mixer.channelFx) {
        Object.entries(mixer.channelFx).forEach(([ch, fx]) => this.setChannelFx(ch, fx));
      }
      if (mixer.channelSf2) {
        SF2_CHANNELS.forEach((ch) => {
          this.channelSf2[ch] = mixer.channelSf2[ch] ? { ...mixer.channelSf2[ch] } : null;
        });
      }
      if (mixer.drumNoteVolumes) {
        Object.entries(mixer.drumNoteVolumes).forEach(([note, vol]) => this.setDrumPadVolume(note, vol));
      }

      this.mutedChannels = new Set((mixer.mutedChannels || []).map(Number));
      this.soloChannels = new Set((mixer.soloChannels || []).map(Number));

      if (sxState) {
        const norm = this._applySamplingPadSXFromState(sxState);
        const sx = this.samplingPadSX || window.__mx1SamplingPadSX;
        const targetKit = Number(norm?.currentKit || sx?.currentKit || 1);
        const missingBuffers = Array.isArray(sx?.pads)
          && sx.pads.some((p) => (p.loaded || p.sourceType === "custom") && !p.buffer);

        if (sx && typeof sx.loadKit === "function" && (sx.currentKit !== targetKit || missingBuffers)) {
          await sx.loadKit(targetKit).catch(() => {});
        }
      }

      try { this.pcmBank?.syncFromAudioEngine?.(this); } catch (_) {}
      return true;
    }

    playDrum(note, velocity = 100, channel = 10, when = undefined) {
      const ch = Number(channel) === 9 ? 9 : 10;
      const ctx = this.ensureContext(true);
      if (!ctx || !this.isChannelAudible(ch)) return false;

      const padVol = this.getDrumPadVolume(note);
      const fx = this.channelFx[ch] || DEFAULT_FX;
      const vel = clamp(((Number(velocity) || 100) / 127) * padVol * fx.volume, 0.02, 1.2, 0.8);
      const dest = this._resolveBusDest("drums", ctx);

      const sxPlugin = this.samplingPadSX || window.__mx1SamplingPadSX || null;
      if (this.drumSamplerEnabled && sxPlugin?.isEnabled?.(ch)) {
        const played = sxPlugin.playDrumNote(note, Math.round(vel * 127), ch, dest);
        if (played) return true;
      }

      if (this.wavRack?.play({ channel: ch, note, velocity: Math.round(vel * 127), bus: "drums" })) {
        return true;
      }

      if (this.pcmBank?.playDrum) {
        try { this.pcmBank.syncFromAudioEngine?.(this); } catch (_) {}
        return this.pcmBank.playDrum(note, Math.round(vel * 127), true);
      }

      const now = Number.isFinite(Number(when)) ? Math.max(ctx.currentTime, Number(when)) : ctx.currentTime;
      const noise = ctx.createBufferSource();
      noise.buffer = this._getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(note === 38 || note === 40 ? 1100 : 7500, now);

      const g = ctx.createGain();
      const atk = clamp(fx.attack, 0, 0.08, 0.003);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release, 0.04, 0.8, 0.14);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.35 * vel, now + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, now + atk + rel);

      if (!dest) return false;
      noise.connect(hp);
      hp.connect(g);
      g.connect(dest);
      this._routeTimeEffects(ctx, g, dest, fx, now, ch);

      noise.start(now);
      noise.stop(now + atk + rel + 0.02);
      return true;
    }

    triggerChannelNote({ channel, note, velocity = 100, durSec = 0.35, when, prog, bank, sf2, bus = "lead", preScaledVel = false }) {
      const ch = Number(channel);
      if (!this.isChannelAudible(ch)) return false;
      if (ch === 10 || ch === 9) return this.playDrum(note, velocity, ch, when);

      const fx = this.channelFx[ch] || DEFAULT_FX;
      const velNorm = preScaledVel
        ? clamp(velocity / 127, 0.02, 1.2, 0.75)
        : clamp(((Number(velocity) || 100) / 127) * fx.volume, 0.02, 1.2, 0.75);

      const atk = clamp(fx.attack, 0, 0.4, 0.005);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release, 0.02, 1.5, 0.14);
      const totalDur = Math.max(0.08, Number(durSec) + rel);
      const program = prog ?? this.channelPrograms[ch] ?? 0;
      const bankNum = bank ?? this.channelBanks[ch] ?? 0;

      if (this.wavRack?.play({
        channel: ch,
        note,
        velocity: Math.round(velNorm * 127),
        durSec: totalDur,
        rootNote: 60,
        bus,
        pitchBend: this.pitchBendSemitones
      })) {
        return true;
      }

      const sf2Meta = sf2 ?? this.channelSf2[ch];
      const hasRackSf2 = Boolean(this.sf2Rack?.hasSf2?.(ch));
      if (this.isSf2Channel(ch) && (sf2Meta || hasRackSf2) && this.sf2Rack?.playNote) {
        const played = this.sf2Rack.playNote({
          channel: ch,
          note,
          velocity: Math.round(velNorm * 127),
          durSec: totalDur,
          program,
          bank: bankNum,
          sf2: sf2Meta,
          bus,
          pitchBend: this.pitchBendSemitones,
          modulation: this.modulation
        });
        if (played) return true;
      }

      if (this.pcmBank?.playNote) {
        try { this.pcmBank.syncFromAudioEngine?.(this); } catch (_) {}
        return this.pcmBank.playNote(program, note, totalDur, Math.round(velNorm * 127), {
          pitchBend: this.pitchBendSemitones,
          modulation: this.modulation
        });
      }

      const ctx = this.ensureContext(true);
      if (!ctx) return false;

      const now = Number.isFinite(Number(when)) ? Math.max(ctx.currentTime, Number(when)) : ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(midiToFreq(note) * Math.pow(2, this.pitchBendSemitones / 12), now);

      const sustainEnd = Math.max(atk + 0.01, totalDur - rel);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.25 * velNorm, now + atk);
      g.gain.setValueAtTime(0.25 * velNorm, now + sustainEnd);
      g.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const dest = this._resolveBusDest(bus, ctx);
      if (!dest) return false;
      osc.connect(g);
      g.connect(dest);
      this._routeTimeEffects(ctx, g, dest, fx, now, ch);

      osc.start(now);
      osc.stop(now + totalDur + 0.03);
      return true;
    }
  }

  window.StyleAudioEngine = StyleAudioEngine;
})();
