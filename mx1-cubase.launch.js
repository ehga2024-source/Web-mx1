(function () {
  "use strict";

  const DRUM_CHANNELS = new Set([9, 10]);

  function getRunner() {
    return window.mx1StyleCreatorRunner || null;
  }

  function getCreator() {
    return getRunner()?.creator || null;
  }

  function getActiveChannel() {
    const c = getCreator();
    return Number(c?.selectedChannel ?? c?.activeChannel ?? 11) || 11;
  }

  function getChannelConfig(ch, sec = null) {
    const channel = Number(ch) || 11;
    const runner = getRunner();
    const sty = runner?.sty;
    const section = sec || sty?.currentSection || "MAIN A";
    const bridged = window.__mx1CubaseBridge?.getState?.(channel, section);
    if (bridged) return bridged;
    if (typeof sty?.getCubaseChannelConfig === "function") {
      return sty.getCubaseChannelConfig(channel, section);
    }
    const bars = Math.max(1, Number(sty?.sectionBars?.[section] || 2));
    return {
      channel,
      section,
      bars,
      totalSteps: bars * 16,
      isDrum: DRUM_CHANNELS.has(channel),
      program: sty?.channelPrograms?.[channel] ?? 0,
      bank: sty?.channelBanks?.[channel] ?? 0,
      editConfig: sty?.getChannelEditConfig?.(channel) || { octaveShift: 0 },
      rule: sty?.getChannelRule?.(channel) || {},
      sf2: sty?.channelSf2?.[channel] || null,
      drumPads: [],
      patterns: sty?.patterns?.[section]?.[channel] || []
    };
  }

  function getSectionBars(ch) {
    const cfg = getChannelConfig(ch);
    return {
      sec: cfg.section,
      bars: Math.max(1, Number(cfg.bars) || 2),
      lengthSteps: Math.max(16, Number(cfg.totalSteps) || 32),
      ch: Number(ch) || 11,
      cfg
    };
  }

  function patternsToClip(sty, sec, ch, lengthSteps) {
    const cfg = getChannelConfig(ch, sec);
    const isDrum = Boolean(cfg.isDrum);
    const arr = Array.isArray(cfg.patterns) && cfg.patterns.length
      ? cfg.patterns
      : (sty?.patterns?.[sec]?.[ch] || []);
    const notes = [];
    for (let step = 0; step < lengthSteps; step++) {
      const evs = arr[step];
      if (!Array.isArray(evs)) continue;
      for (const raw of evs) {
        const isObj = raw && typeof raw === "object";
        const note = Number(isObj ? raw.note : raw);
        if (!Number.isFinite(note)) continue;
        const offsetSteps = isObj ? Math.max(0, Number(raw.offsetSteps) || 0) : 0;
        notes.push({
          id: `p_${sec}_${ch}_${step}_${note}_${notes.length}`,
          note,
          vel: Math.max(1, Math.min(127, Number(isObj ? (raw.vel ?? 100) : 100))),
          start: Number((step + offsetSteps).toFixed(4)),
          duration: Math.max(0.06, Number(isObj ? (raw.gateSteps ?? 1) : 1)),
          _free: offsetSteps > 0,
          chokeGroup: isDrum && (note === 42 || note === 46) ? "hihat" : null
        });
      }
    }
    return {
      id: `clip_${sec}_${ch}`,
      channel: Number(ch),
      section: sec,
      lengthSteps,
      allowOverlap: true,
      freeQuantize: true,
      chokeMode: isDrum ? "cut-self" : "poly",
      chords: [],
      notes
    };
  }

  function clipToPatterns(clip, sty) {
    if (!clip || !sty) return;
    const sec = clip.section || sty.currentSection || "MAIN A";
    const ch = Number(clip.channel);
    const isDrum = DRUM_CHANNELS.has(ch);
    const isBass = ch === 11;

    const clipSteps = Math.max(16, Number(clip.lengthSteps) || 32);
    const barsFromClip = Math.max(1, Math.ceil(clipSteps / 16));
    sty.sectionBars = {
      ...(sty.sectionBars || {}),
      [sec]: Math.max(Number(sty.sectionBars?.[sec] || 1), barsFromClip)
    };
    const totalSteps = Math.max(1, Number(sty.sectionBars[sec] || 2)) * 16;

    const nextSteps = Array.from({ length: totalSteps }, () => []);
    for (const n of clip.notes || []) {
      const exactStart = Math.max(0, Math.min(totalSteps - 0.0001, Number(n.start) || 0));
      const startStep = Math.min(totalSteps - 1, Math.floor(exactStart));
      // Conserva micro-timing exacto del redoble sin cuantizar
      const offsetSteps = Number(Math.max(0, exactStart - startStep).toFixed(4));

      const rawDur = Number(n.duration);
      const minGate = isDrum ? 0.06 : (isBass ? 0.5 : 0.12);
      const maxGate = isDrum ? 8 : 32;
      const gateSteps = Number(
        Math.max(minGate, Math.min(maxGate, Number.isFinite(rawDur) ? rawDur : (isBass ? 2 : 1))).toFixed(4)
      );

      nextSteps[startStep].push({
        note: Number(n.note),
        vel: Math.max(1, Math.min(127, Math.round(Number(n.vel ?? 100)))),
        gateSteps,
        offsetSteps,
        _free: Boolean(n._free || offsetSteps > 0)
      });
    }

    const cfg = getChannelConfig(ch, sec);
    const opts = {
      program: cfg.program,
      bank: cfg.bank,
      octaveShift: cfg.editConfig?.octaveShift ?? cfg.octaveShift ?? 0,
      rule: cfg.rule
    };

    if (typeof window.__mx1CubaseBridge?.applyClip === "function") {
      window.__mx1CubaseBridge.applyClip(ch, sec, nextSteps, opts);
    } else if (typeof sty.applyCubaseClipToChannel === "function") {
      sty.applyCubaseClipToChannel(ch, sec, nextSteps, opts);
    } else {
      sty.patterns = sty.patterns || {};
      sty.patterns[sec] = sty.patterns[sec] || {};
      sty.patterns[sec][ch] = nextSteps;
    }
  }

  function getOrSeedClip(ch) {
    const runner = getRunner();
    const creator = getCreator();
    const sty = runner?.sty;
    const { sec, lengthSteps } = getSectionBars(ch);
    if (!creator) return null;

    creator.midiClips = creator.midiClips || {};
    creator.midiClips[sec] = creator.midiClips[sec] || {};
    const seeded = patternsToClip(sty, sec, ch, lengthSteps);
    const existing = creator.midiClips[sec][ch];

    if (!existing || !Array.isArray(existing.notes) || !existing.notes.length) {
      creator.midiClips[sec][ch] = seeded;
      return seeded;
    }

    existing.section = sec;
    existing.lengthSteps = lengthSteps;
    return existing;
  }

  function ensureEditor() {
    if (window.__mx1CubaseEditor) return window.__mx1CubaseEditor;
    if (typeof window.MX1CubaseEditor !== "function") return null;

    const ed = new window.MX1CubaseEditor({
      getPlayheadStep: () => getRunner()?.currentStep ?? null,
      onChannelSwitch: (ch) => getOrSeedClip(ch),
      onChange: (clip) => {
        const creator = getCreator();
        const sty = getRunner()?.sty;
        if (!creator || !clip) return;
        const sec = clip.section || sty?.currentSection || "MAIN A";
        creator.midiClips = creator.midiClips || {};
        creator.midiClips[sec] = creator.midiClips[sec] || {};
        creator.midiClips[sec][clip.channel] = clip;
        creator._persistNow?.();
      }
    });

    const origOpen = ed.open.bind(ed);
    ed.open = function (clip, meta = {}) {
      origOpen(clip, meta);
      const top = this.overlay?.querySelector(".mce-top");
      if (top && !top.querySelector("#mcePushToStyle")) {
        const pushBtn = document.createElement("button");
        pushBtn.type = "button";
        pushBtn.id = "mcePushToStyle";
        pushBtn.textContent = "Volcar a Grid";
        pushBtn.addEventListener("click", () => {
          const runner = getRunner();
          const creator = getCreator();
          if (!this.clip || !runner?.sty) return;

          const sec = this.clip.section || runner.sty.currentSection || "MAIN A";
          const ch = Number(this.clip.channel);

          clipToPatterns(this.clip, runner.sty);

          // Limpiar clip de Cubase tras volcar para evitar doble disparo con Seq 1
          this.clip.notes = [];
          this.undoStack = [];
          this.selectedId = null;

          if (creator) {
            if (creator.midiClips?.[sec]) {
              delete creator.midiClips[sec][ch];
            }
            creator._persistNow?.();
            creator.onChange?.();
            if (creator.isOpen) creator._preserveScrollRender?.();
            creator.statusMessage = `Cubase Seq 2 volcado a CH${ch} (${sec}) y limpiado.`;
          }
          this.render();
        });
        top.insertBefore(pushBtn, top.querySelector("#mceClose"));
      }
    };

    window.__mx1CubaseEditor = ed;
    return ed;
  }

  window.getMX1SeqMute = function () {
    const runner = getRunner();
    return {
      seq1: Boolean(runner?.muteSeq1),
      seq2: Boolean(runner?.muteSeq2)
    };
  };

  window.setMX1SeqMute = function (seq, muted) {
    const runner = getRunner();
    if (!runner) return;
    if (seq === 1 || seq === "seq1") runner.muteSeq1 = Boolean(muted);
    if (seq === 2 || seq === "seq2") runner.muteSeq2 = Boolean(muted);
    window.__mx1CubaseEditor?._syncControls?.();
  };

  window.openMX1CubaseEditor = function (channel) {
    const ed = ensureEditor();
    if (!ed) return false;
    const ch = Number(channel || getActiveChannel()) || 11;
    const { sec, lengthSteps, cfg } = getSectionBars(ch);
    const clip = getOrSeedClip(ch);
    ed.open(clip, { channel: ch, section: sec, lengthSteps, mode: cfg.isDrum ? "drum" : "key" });
    return true;
  };

  window.__mx1TriggerPatternEvent = function (ev, ch, bpm, audio, sty, creator) {
    if (!ev || !audio) return;
    const runner = getRunner();
    if (runner?.muteSeq1) return;

    const isObj = typeof ev === "object";
    const rawNote = Number(isObj ? ev.note : ev);
    if (!Number.isFinite(rawNote)) return;

    const offsetSteps = isObj ? Math.max(0, Number(ev.offsetSteps) || 0) : 0;
    const stepSec = 60 / Math.max(40, Math.min(280, Number(bpm) || 120)) / 4;
    const delayMs = offsetSteps * stepSec * 1000;
    const ctx = audio.ensureContext?.(false) || audio.ctx || null;

    const cfg = getChannelConfig(ch, sty?.currentSection);
    const isDrum = Boolean(cfg.isDrum);
    const fx = cfg.fx || creator?.getChannelFx?.(ch) || { volume: 1, cutTail: false };
    const sf2 = cfg.sf2 ?? creator?.getChannelSf2?.(ch) ?? null;

    const note = isDrum
      ? rawNote
      : (sty?.resolvePatternNote ? sty.resolvePatternNote(rawNote, ch, sty.currentChord, 0, 0) : rawNote);

    const gateSteps = isObj ? Math.max(0.06, Number(ev.gateSteps) || 1) : 1;
    const durSec = fx.cutTail ? Math.max(0.05, stepSec * 0.45) : Math.max(0.06, gateSteps * stepSec);
    const padMul = isDrum ? (creator?.getDrumNoteVolume?.(note) ?? 1) : 1;
    const velBase = isObj ? (Number(ev.vel ?? 100) || 100) : 100;
    const effVel = Math.max(1, Math.min(127, Math.round(velBase * (fx.volume ?? 1) * padMul)));

    const fire = () => {
      const when = ctx ? ctx.currentTime : undefined;
      audio.triggerChannelNote({
        channel: ch,
        note,
        velocity: effVel,
        durSec,
        when,
        prog: cfg.program ?? sty?.channelPrograms?.[ch] ?? 0,
        bank: cfg.bank ?? sty?.channelBanks?.[ch] ?? 0,
        sf2,
        bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
        preScaledVel: true
      });
    };

    if (delayMs <= 1.5) fire();
    else setTimeout(fire, delayMs);
  };

  window.__mx1TriggerSeq2Step = function (sec, stepIdx, bpm, audio, sty, creator) {
    const runner = getRunner();
    if (runner?.muteSeq2) return;

    const clip = creator?.midiClips?.[sec];
    if (!clip || !audio) return;
    const stepSec = 60 / Math.max(40, Math.min(280, Number(bpm) || 120)) / 4;
    const ctx = audio.ensureContext?.(false) || audio.ctx || null;

    Object.values(clip).forEach((chClip) => {
      if (!chClip || !Array.isArray(chClip.notes)) return;
      const ch = Number(chClip.channel);
      if (creator && !creator.isChannelAudible?.(ch)) return;
      const cfg = getChannelConfig(ch, sec);
      const isDrum = Boolean(cfg.isDrum);
      const fx = cfg.fx || creator?.getChannelFx?.(ch) || { volume: 1, cutTail: false };
      const sf2 = cfg.sf2 ?? creator?.getChannelSf2?.(ch) ?? null;

      for (const n of chClip.notes) {
        const startVal = Number(n.start);
        if (!Number.isFinite(startVal)) continue;
        if (startVal < stepIdx || startVal >= stepIdx + 1) continue;

        const frac = Math.max(0, startVal - stepIdx);
        const delayMs = frac * stepSec * 1000;
        const note = isDrum
          ? Number(n.note)
          : (sty?.resolvePatternNote ? sty.resolvePatternNote(Number(n.note), ch, sty.currentChord, 0, 0) : Number(n.note));
        const durSec = fx.cutTail
          ? Math.max(0.05, stepSec * 0.45)
          : Math.max(0.06, (Number(n.duration) || 1) * stepSec);
        const padMul = isDrum ? (creator?.getDrumNoteVolume?.(note) ?? 1) : 1;
        const effVel = Math.max(1, Math.min(127, Math.round((Number(n.vel) || 100) * (fx.volume ?? 1) * padMul)));

        const fire = () => {
          const when = ctx ? ctx.currentTime : undefined;
          audio.triggerChannelNote({
            channel: ch,
            note,
            velocity: effVel,
            durSec,
            when,
            prog: cfg.program ?? sty?.channelPrograms?.[ch] ?? 0,
            bank: cfg.bank ?? sty?.channelBanks?.[ch] ?? 0,
            sf2,
            bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
            preScaledVel: true
          });
        };

        if (delayMs <= 1.5) fire();
        else setTimeout(fire, delayMs);
      }
    });
  };

  function mountLauncherButton() {
    if (document.getElementById("mx1CubaseLaunchBtn")) return;
    const btn = document.createElement("button");
    btn.id = "mx1CubaseLaunchBtn";
    btn.type = "button";
    btn.textContent = "Cubase Edit";
    btn.style.cssText = [
      "position:fixed",
      "right:12px",
      "bottom:12px",
      "z-index:9998",
      "padding:8px 12px",
      "border-radius:999px",
      "border:1px solid #475569",
      "background:#1e293b",
      "color:#f8fafc",
      "font:600 12px/1 system-ui,sans-serif",
      "box-shadow:0 8px 24px rgba(0,0,0,.45)",
      "cursor:pointer",
      "display:none"
    ].join(";");
    btn.addEventListener("click", () => window.openMX1CubaseEditor());
    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountLauncherButton, { once: true });
  } else {
    mountLauncherButton();
  }
})();
