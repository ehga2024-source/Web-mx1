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

  function getSectionBars(ch) {
    const runner = getRunner();
    const sty = runner?.sty;
    const sec = sty?.currentSection || "MAIN A";
    const bars = Math.max(1, Number(sty?.sectionBars?.[sec] || 2));
    return { sec, bars, lengthSteps: bars * 16, ch: Number(ch) || 11 };
  }

  function patternsToClip(sty, sec, ch, lengthSteps) {
    const isDrum = DRUM_CHANNELS.has(Number(ch));
    const arr = sty?.patterns?.[sec]?.[ch] || [];
    const notes = [];
    for (let step = 0; step < lengthSteps; step++) {
      const evs = arr[step];
      if (!Array.isArray(evs)) continue;
      for (const raw of evs) {
        const isObj = raw && typeof raw === "object";
        const note = Number(isObj ? raw.note : raw);
        if (!Number.isFinite(note)) continue;
        notes.push({
          id: `p_${sec}_${ch}_${step}_${note}_${notes.length}`,
          note,
          vel: Math.max(1, Math.min(127, Number(isObj ? (raw.vel ?? 100) : 100))),
          start: step,
          duration: Math.max(0.25, Number(isObj ? (raw.gateSteps ?? 1) : 1)),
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
      chokeMode: isDrum ? "cut-self" : "poly",
      chords: [],
      notes
    };
  }

  function clipToPatterns(clip, sty) {
    if (!clip || !sty) return;
    const sec = clip.section || sty.currentSection || "MAIN A";
    const ch = Number(clip.channel);
    const bars = Math.max(1, Math.ceil((Number(clip.lengthSteps) || 32) / 16));
    sty.sectionBars = { ...(sty.sectionBars || {}), [sec]: Math.max(Number(sty.sectionBars?.[sec] || 1), bars) };
    const totalSteps = Math.max(1, Number(sty.sectionBars[sec] || 2)) * 16;

    sty.patterns = sty.patterns || {};
    sty.patterns[sec] = sty.patterns[sec] || {};
    const nextSteps = Array.from({ length: totalSteps }, () => []);

    for (const n of clip.notes || []) {
      const startStep = Math.max(0, Math.min(totalSteps - 1, Math.floor(Number(n.start) || 0)));
      const gateSteps = Math.max(0.25, Number(n.duration) || 1);
      nextSteps[startStep].push({
        note: Number(n.note),
        vel: Math.max(1, Math.min(127, Math.round(Number(n.vel ?? 100)))),
        gateSteps
      });
    }
    sty.patterns[sec][ch] = nextSteps;
  }

  function getOrSeedClip(ch) {
    const runner = getRunner();
    const creator = getCreator();
    const sty = runner?.sty;
    const { sec, lengthSteps } = getSectionBars(ch);
    if (!creator) return null;

    creator.midiClips = creator.midiClips || {};
    creator.midiClips[sec] = creator.midiClips[sec] || {};
    let clip = creator.midiClips[sec][ch];

    if (!clip) {
      clip = patternsToClip(sty, sec, ch, lengthSteps);
      creator.midiClips[sec][ch] = clip;
    } else {
      clip.section = sec;
      clip.lengthSteps = lengthSteps;
    }
    return clip;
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
          clipToPatterns(this.clip, runner.sty);
          creator?._persistNow?.();
          creator?.onChange?.();
          if (creator?.isOpen) creator._preserveScrollRender?.();
          if (creator) creator.statusMessage = `Cubase Seq 2 volcado a CH${this.clip.channel}.`;
        });
        top.insertBefore(pushBtn, top.querySelector("#mceClose"));
      }
    };

    window.__mx1CubaseEditor = ed;
    return ed;
  }

  window.openMX1CubaseEditor = function (channel) {
    const ed = ensureEditor();
    if (!ed) return false;
    const ch = Number(channel || getActiveChannel()) || 11;
    const { sec, lengthSteps } = getSectionBars(ch);
    const clip = getOrSeedClip(ch);
    ed.open(clip, { channel: ch, section: sec, lengthSteps });
    return true;
  };

  window.__mx1TriggerSeq2Step = function (sec, stepIdx, bpm, audio, sty, creator) {
    const clip = creator?.midiClips?.[sec];
    if (!clip || !audio) return;
    const stepSec = 60 / bpm / 4;
    const ctx = audio.ensureContext?.(false) || audio.ctx || null;

    Object.values(clip).forEach((chClip) => {
      if (!chClip || !Array.isArray(chClip.notes)) return;
      const ch = Number(chClip.channel);
      if (!creator.isChannelAudible?.(ch)) return;
      const isDrum = DRUM_CHANNELS.has(ch);
      const fx = creator.getChannelFx?.(ch) || { volume: 1, cutTail: false };
      const sf2 = creator.getChannelSf2?.(ch) || null;

      for (const n of chClip.notes) {
        const startVal = Number(n.start);
        if (!Number.isFinite(startVal)) continue;
        if (startVal < stepIdx || startVal >= stepIdx + 1) continue;

        const frac = Math.max(0, startVal - stepIdx);
        const delayMs = frac * stepSec * 1000;
        const note = isDrum
          ? Number(n.note)
          : sty.resolvePatternNote(Number(n.note), ch, sty.currentChord, 0, 0);
        const durSec = fx.cutTail
          ? Math.max(0.04, stepSec * 0.4)
          : Math.max(0.06, (Number(n.duration) || 1) * stepSec);
        const padMul = isDrum ? (creator.getDrumNoteVolume?.(note) ?? 1) : 1;
        const effVel = Math.max(1, Math.min(127, Math.round((Number(n.vel) || 100) * fx.volume * padMul)));

        const fire = () => {
          const when = ctx ? ctx.currentTime : undefined;
          audio.triggerChannelNote({
            channel: ch,
            note,
            velocity: effVel,
            durSec,
            when,
            prog: sty.channelPrograms?.[ch] ?? 0,
            bank: sty.channelBanks?.[ch] ?? 0,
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
