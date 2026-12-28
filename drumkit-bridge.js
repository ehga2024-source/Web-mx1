(function (global) {
  "use strict";

  const PAD_TO_DRUM_NOTE = [36, 38, 42, 40, 39, 46, 45, 47, 43];

  const DrumKitBridge = {
    padToNote(padIdx) {
      return PAD_TO_DRUM_NOTE[padIdx] ?? 36;
    },

    getApp() {
      return global.styleCreatorApp || null;
    },

    getDrumChannel() {
      const app = this.getApp();
      if (!app) return 10;
      if (typeof app._getActiveDrumChannel === "function") {
        return app._getActiveDrumChannel();
      }
      const ch = Number(app.selectedChannel);
      return ch === 9 || ch === 10 ? ch : 10;
    },

    getWavEntry(note, channelOverride = null) {
      const app = this.getApp();
      const ch = channelOverride ?? this.getDrumChannel();
      const rack = app?.audio?.wavRack;
      if (!rack) return null;
      if (typeof rack.getEntry === "function") {
        return rack.getEntry(ch, note) || null;
      }
      return rack.entries?.[ch]?.[note] || null;
    },

    getSoundLabelForPad(padIdx) {
      const note = this.padToNote(padIdx);
      const ch = this.getDrumChannel();
      const entry = this.getWavEntry(note, ch);
      if (entry && (entry.name || entry.label)) {
        return String(entry.name || entry.label).toUpperCase();
      }
      const gmNames = {
        36: "KICK",
        38: "SNARE",
        42: "HAT CL",
        40: "RIM",
        39: "CLAP",
        46: "HAT OP",
        45: "TOM LO",
        47: "TOM MID",
        43: "TOM HI"
      };
      return `${gmNames[note] || `NOTE ${note}`} • CH${String(ch).padStart(2, "0")}`;
    },

    triggerChannelDrum(note, vel = 118, audioCtx = null, masterGain = null, fallbackFn = null) {
      const app = this.getApp();
      const ch = this.getDrumChannel();
      const n = Number(note);

      const wavEntry = this.getWavEntry(n, ch);
      const buffer = wavEntry?.buffer || wavEntry?.audioBuffer || null;
      if (buffer && audioCtx && masterGain) {
        if (audioCtx.state === "suspended") audioCtx.resume();
        const src = audioCtx.createBufferSource();
        src.buffer = buffer;
        const g = audioCtx.createGain();
        const mul = typeof wavEntry.gain === "number" ? wavEntry.gain : 1;
        g.gain.value = Math.max(0.05, Math.min(1.25, (vel / 127) * mul));
        src.connect(g);
        g.connect(masterGain);
        src.start(0);
        return { channel: ch, note: n, source: `WAV-CH${String(ch).padStart(2, "0")}` };
      }

      if (app && typeof app._playChannelPreviewNote === "function") {
        app._playChannelPreviewNote(ch, n, vel, 0.45);
        return { channel: ch, note: n, source: `CH-${String(ch).padStart(2, "0")}` };
      }

      if (typeof fallbackFn === "function") fallbackFn();
      return { channel: ch, note: n, source: "FALLBACK" };
    },

    notifyChannelSync(channel) {
      global.dispatchEvent(
        new CustomEvent("drumkit:channel-sync", { detail: { channel: Number(channel) } })
      );
    }
  };

  global.DrumKitBridge = DrumKitBridge;
})(window);
