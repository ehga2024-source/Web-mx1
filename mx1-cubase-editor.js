(function () {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
  const DRUM_CHANNELS = new Set([9, 10]);
  const CHANNEL_META = [
    { ch: 10, label: "CH10 · Drums", mode: "drum" },
    { ch: 9, label: "CH9 · Perc", mode: "drum" },
    { ch: 11, label: "CH11 · Bass", mode: "key" },
    { ch: 12, label: "CH12 · Acc 1", mode: "key" },
    { ch: 13, label: "CH13 · Acc 2", mode: "key" },
    { ch: 14, label: "CH14 · Acc 3", mode: "key" },
    { ch: 15, label: "CH15 · Lead", mode: "key" },
    { ch: 16, label: "CH16 · Pad", mode: "key" }
  ];

  const FALLBACK_DRUM_MAP = [
    { note: 36, label: "PAD 1" },
    { note: 38, label: "PAD 2" },
    { note: 42, label: "PAD 3" },
    { note: 46, label: "PAD 4" },
    { note: 45, label: "PAD 5" },
    { note: 47, label: "PAD 6" },
    { note: 49, label: "PAD 7" },
    { note: 51, label: "PAD 8" },
    { note: 39, label: "PAD 9" },
    { note: 37, label: "PAD 10" },
    { note: 56, label: "PAD 11" },
    { note: 44, label: "PAD 12" }
  ];

  function midiToLabel(note) {
    const n = Number(note);
    if (!Number.isFinite(n)) return "";
    return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
  }

  function cloneNotes(notes) {
    return (Array.isArray(notes) ? notes : []).map((n) => ({ ...n }));
  }

  function ensureClip(clip, channel = 11, lengthSteps = 32, section = "MAIN A") {
    if (clip && Array.isArray(clip.notes)) {
      clip.channel = Number(channel);
      clip.section = clip.section || section;
      clip.lengthSteps = Number(lengthSteps) || clip.lengthSteps || 32;
      clip.allowOverlap = true;
      return clip;
    }
    const ch = Number(channel);
    const isDrum = DRUM_CHANNELS.has(ch);
    return {
      id: `clip_${section}_${ch}_${Date.now().toString(36)}`,
      channel: ch,
      section,
      lengthSteps: Number(lengthSteps) || 32,
      allowOverlap: true,
      freeQuantize: true,
      chokeMode: isDrum ? "cut-self" : "poly",
      chords: [],
      notes: []
    };
  }

  class MX1CubaseEditor {
    constructor(opts = {}) {
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.onChannelSwitch = typeof opts.onChannelSwitch === "function" ? opts.onChannelSwitch : null;
      this.getPlayheadStep = typeof opts.getPlayheadStep === "function" ? opts.getPlayheadStep : () => null;
      this.clip = null;
      this.mode = "key";
      this.tool = "draw";
      this.stackOverlap = false;
      this.moveOnly = false;
      this.zoomAxis = "h";
      this.previewEnabled = true;
      this.muteSeq1Channel = false;
      this.stepPx = 28;
      this.rowH = 18;
      this.snap = 0;
      this.minNote = 0;
      this.maxNote = 127;
      this.selectedId = null;
      this.drag = null;
      this.panDrag = null;
      this.velDrag = null;
      this.undoStack = [];
      this.overlay = null;
      this._raf = null;
      this._lastPreviewKey = "";
      this._lastPreviewAt = 0;
    }

    _getRunner() {
      return window.mx1StyleCreatorRunner || null;
    }

    _getChannelConfig(ch = this.clip?.channel, sec = this.clip?.section) {
      const channel = Number(ch) || 11;
      const section = sec || this._getRunner()?.sty?.currentSection || "MAIN A";
      const bridgeState = window.__mx1CubaseBridge?.getState?.(channel, section);
      if (bridgeState) return bridgeState;

      const sty = this._getRunner()?.sty;
      if (typeof sty?.getCubaseChannelConfig === "function") {
        return sty.getCubaseChannelConfig(channel, section);
      }
      return {
        channel,
        section,
        isDrum: DRUM_CHANNELS.has(channel),
        program: sty?.channelPrograms?.[channel] ?? 0,
        bank: sty?.channelBanks?.[channel] ?? 0,
        editConfig: sty?.getChannelEditConfig?.(channel) || { octaveShift: 0 },
        rule: sty?.getChannelRule?.(channel) || {},
        sf2: sty?.channelSf2?.[channel] || null,
        drumPads: []
      };
    }

    _syncModeWithChannelConfig(explicitMode = null) {
      const cfg = this._getChannelConfig();
      if (explicitMode === "drum" || explicitMode === "key") {
        this.mode = explicitMode;
      } else {
        this.mode = cfg.isDrum ? "drum" : "key";
      }
    }

    open(clip, meta = {}) {
      const ch = Number(meta.channel ?? clip?.channel ?? 11);
      const sec = meta.section || clip?.section || this._getRunner()?.sty?.currentSection || "MAIN A";
      const cfg = this._getChannelConfig(ch, sec);
      const len = meta.lengthSteps ?? clip?.lengthSteps ?? cfg.totalSteps ?? 32;
      this.clip = ensureClip(clip, ch, len, sec);
      this._syncModeWithChannelConfig(meta.mode || null);
      this.undoStack = [];
      this._mount();
      this._syncControls();
      this.overlay.classList.add("is-open");
      this.render();
      this._scrollToDefaultOctave();
      this._startLoop();
    }

    setClip(clip, meta = {}) {
      const ch = Number(meta.channel ?? clip?.channel ?? this.clip?.channel ?? 11);
      const sec = meta.section || clip?.section || this._getRunner()?.sty?.currentSection || "MAIN A";
      const cfg = this._getChannelConfig(ch, sec);
      const len = meta.lengthSteps ?? clip?.lengthSteps ?? cfg.totalSteps ?? this.clip?.lengthSteps ?? 32;
      this.clip = ensureClip(clip, ch, len, sec);
      this._syncModeWithChannelConfig(meta.mode || null);
      this.selectedId = null;
      this.undoStack = [];
      this._syncControls();
      this.render();
      this._scrollToDefaultOctave();
    }

    _scrollToDefaultOctave() {
      if (this.mode !== "key" || !this.overlay) return;
      const gridScroll = this.overlay.querySelector("#mceGridScroll");
      const keysEl = this.overlay.querySelector("#mceKeys");
      if (!gridScroll) return;
      const cfg = this._getChannelConfig();
      const octShift = Number(cfg?.editConfig?.octaveShift ?? cfg?.octaveShift ?? 0) || 0;
      const baseNote = Array.isArray(this.clip?.notes) && this.clip.notes.length
        ? Number(this.clip.notes[0].note)
        : (60 + octShift * 12);
      const clamped = Math.max(this.minNote, Math.min(this.maxNote, Number.isFinite(baseNote) ? baseNote : 60));
      const rowIdx = this.maxNote - clamped;
      const top = Math.max(0, rowIdx * this.rowH - gridScroll.clientHeight * 0.45);
      gridScroll.scrollTop = top;
      if (keysEl) keysEl.scrollTop = top;
    }

    close() {
      this.drag = null;
      this.panDrag = null;
      this.velDrag = null;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = null;
      this.overlay?.classList.remove("is-open");
    }

    _emitChange() {
      if (!this.clip) return;
      this.clip.freeQuantize = this.snap === 0;
      this.clip.allowOverlap = true;
      this.onChange(this.clip);
    }

    _adjustZoom(deltaSign) {
      const gridScroll = this.overlay?.querySelector("#mceGridScroll");
      const keysEl = this.overlay?.querySelector("#mceKeys");
      const prevScrollLeft = gridScroll ? gridScroll.scrollLeft : 0;
      const prevScrollTop = gridScroll ? gridScroll.scrollTop : 0;
      const prevStepPx = this.stepPx;
      const prevRowH = this.rowH;

      if (this.zoomAxis === "v") {
        this.rowH = Math.max(10, Math.min(34, this.rowH + deltaSign * 2));
      } else {
        this.stepPx = Math.max(12, Math.min(68, this.stepPx + deltaSign * 4));
      }

      this._syncControls();
      this.render();

      if (gridScroll) {
        const ratioX = prevStepPx ? this.stepPx / prevStepPx : 1;
        const ratioY = prevRowH ? this.rowH / prevRowH : 1;
        gridScroll.scrollLeft = Math.max(0, prevScrollLeft * ratioX);
        gridScroll.scrollTop = Math.max(0, prevScrollTop * ratioY);
        if (keysEl) keysEl.scrollTop = gridScroll.scrollTop;
      }
    }

    _pushUndo() {
      if (!this.clip) return;
      this.undoStack.push(cloneNotes(this.clip.notes));
      if (this.undoStack.length > 40) this.undoStack.shift();
    }

    _undo() {
      if (!this.clip || !this.undoStack.length) return;
      this.clip.notes = this.undoStack.pop();
      this.selectedId = null;
      this.render();
      this._emitChange();
    }

    _snapStep(v) {
      const raw = Math.max(0, Number(v) || 0);
      if (!this.snap || this.snap <= 0) return raw;
      return Math.round(raw / this.snap) * this.snap;
    }

    _getRunner() {
      return window.mx1StyleCreatorRunner || null;
    }

    _isPlaying() {
      const runner = this._getRunner();
      if (typeof runner?.isPlaying === "boolean") return runner.isPlaying;
      return Boolean(runner?.creator?.isPlayingGetter?.());
    }

    _togglePlay() {
      const runner = this._getRunner();
      if (typeof runner?.togglePlay === "function") {
        runner.togglePlay();
      } else if (typeof runner?.creator?.onTogglePlay === "function") {
        runner.creator.onTogglePlay();
      }
      this._syncControls();
    }

    _switchChannel(nextCh) {
      const ch = Number(nextCh);
      if (!Number.isFinite(ch) || !this.clip) return;

      const runner = this._getRunner();
      const creator = runner?.creator;
      const sty = runner?.sty;
      const sec = sty?.currentSection || this.clip.section || "MAIN A";
      const cfg = this._getChannelConfig(ch, sec);
      const lengthSteps = Number(cfg?.totalSteps) || (Math.max(1, Number(sty?.sectionBars?.[sec] || 2)) * 16);

      if (creator) {
        creator.selectedChannel = ch;
        creator.activeChannel = ch;
        creator.midiClips = creator.midiClips || {};
        creator.midiClips[sec] = creator.midiClips[sec] || {};
        creator.midiClips[sec][this.clip.channel] = this.clip;
      }

      if (typeof this.onChannelSwitch === "function") {
        const nextClip = this.onChannelSwitch(ch, sec, lengthSteps);
        if (nextClip) {
          this.setClip(nextClip, { channel: ch, section: sec, lengthSteps, mode: cfg.isDrum ? "drum" : "key" });
          return;
        }
      }

      const stored = creator?.midiClips?.[sec]?.[ch] || null;
      this.setClip(stored, { channel: ch, section: sec, lengthSteps, mode: cfg.isDrum ? "drum" : "key" });
    }

    _findHitNote(note, step, preferSelected = true) {
      if (!this.clip || !Array.isArray(this.clip.notes)) return null;
      const matches = this.clip.notes.filter((n) =>
        n.note === note && step >= n.start - 0.14 && step <= n.start + Math.max(0.16, n.duration) + 0.14
      );
      if (!matches.length) return null;
      if (preferSelected && this.selectedId) {
        const selMatch = matches.find((n) => n.id === this.selectedId);
        if (selMatch) return selMatch;
      }
      return matches[matches.length - 1];
    }

    _bringNoteToFront(noteId) {
      if (!this.clip || !Array.isArray(this.clip.notes)) return;
      const idx = this.clip.notes.findIndex((n) => n.id === noteId);
      if (idx >= 0 && idx < this.clip.notes.length - 1) {
        const [item] = this.clip.notes.splice(idx, 1);
        this.clip.notes.push(item);
      }
    }

    _createRoll() {
      if (!this.clip) return;
      this._pushUndo();
      const rows = this._getRows();
      const sel = this.clip.notes.find((n) => n.id === this.selectedId);
      const note = sel ? sel.note : (this.mode === "drum" ? (rows[0]?.note ?? 36) : 60);
      const startBase = sel ? Number(sel.start) || 0 : Math.max(0, this.clip.lengthSteps - 4);
      const spanSteps = sel ? Math.max(0.5, Math.min(8, Number(sel.duration) || 2)) : 2;
      const rollStep = this.snap > 0 && this.snap <= 0.5 ? this.snap : 0.125;
      const count = Math.max(4, Math.min(32, Math.round(spanSteps / rollStep)));

      if (sel && !this.stackOverlap) {
        this.clip.notes = this.clip.notes.filter((n) => n.id !== sel.id);
      }

      let lastCreated = null;
      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const bounce = i % 2 === 0 ? 7 : -7;
        const vel = Math.max(38, Math.min(127, Math.round(54 + t * 66 + bounce)));
        const start = Number(Math.min(this.clip.lengthSteps - rollStep, startBase + i * rollStep).toFixed(4));
        const created = {
          id: `n_${Math.random().toString(36).slice(2, 8)}`,
          note,
          vel,
          start,
          duration: Math.max(0.06, Number((rollStep * 0.85).toFixed(4))),
          _free: true,
          chokeGroup: null
        };
        this.clip.notes.push(created);
        lastCreated = created;
      }

      if (lastCreated) {
        this.selectedId = lastCreated.id;
        // Al crear redoble con Encimar activo, activa Solo Mover para poder acomodar/encimar sin crear cuadritos extras
        if (this.stackOverlap) {
          this.moveOnly = true;
          this._syncControls();
        }
        this._previewNote(note, 118, 0.4, `roll_${note}`);
      }
      this.render();
      this._emitChange();
    }

    _previewNote(note, vel = 108, durSteps = 1, throttleKey = "") {
      if (!this.previewEnabled || !this.clip) return;
      const now = performance.now();
      if (throttleKey && throttleKey === this._lastPreviewKey && now - this._lastPreviewAt < 50) {
        return;
      }
      this._lastPreviewKey = throttleKey;
      this._lastPreviewAt = now;

      const ch = Number(this.clip.channel) || 11;
      if (typeof window.__mx1CubaseBridge?.previewNote === "function") {
        window.__mx1CubaseBridge.previewNote(ch, Number(note), Number(vel) || 108, Number(durSteps) || 1);
        return;
      }

      const runner = this._getRunner();
      const audio = runner?.audio || runner?.creator?.audio;
      if (!audio || typeof audio.triggerChannelNote !== "function") return;

      const cfg = this._getChannelConfig(ch, this.clip.section);
      const isDrum = Boolean(cfg.isDrum);
      const sty = runner?.sty || runner?.creator?.sty;
      const creator = runner?.creator;
      const bpm = Math.max(40, Math.min(280, Number(cfg.tempo ?? sty?.tempo) || 120));
      const stepSec = 60 / bpm / 4;

      try { audio.unlockFromGesture?.(); } catch (_) {}

      const resolvedNote = isDrum
        ? Number(note)
        : (sty?.resolvePatternNote ? sty.resolvePatternNote(Number(note), ch, sty.currentChord, 0, 0) : Number(note));

      const fx = cfg.fx || creator?.getChannelFx?.(ch) || { volume: 1, cutTail: false };
      const padMul = isDrum ? (creator?.getDrumNoteVolume?.(resolvedNote) ?? 1) : 1;
      const effVel = Math.max(1, Math.min(127, Math.round((Number(vel) || 108) * (fx.volume ?? 1) * padMul)));
      const durSec = Math.max(0.08, Math.min(1.5, (Number(durSteps) || 1) * stepSec));

      try {
        audio.triggerChannelNote({
          channel: ch,
          note: resolvedNote,
          velocity: effVel,
          durSec,
          prog: cfg.program ?? sty?.channelPrograms?.[ch] ?? 0,
          bank: cfg.bank ?? sty?.channelBanks?.[ch] ?? 0,
          sf2: cfg.sf2 ?? creator?.getChannelSf2?.(ch) ?? null,
          bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
          preScaledVel: true
        });
      } catch (_) {}
    }

    _getRows() {
      if (this.mode === "drum") {
        const cfg = this._getChannelConfig();
        const bridgePads = Array.isArray(cfg?.drumPads) ? cfg.drumPads : [];
        const sxPads = Array.isArray(window.__mx1SamplingPadSX?.pads)
          ? window.__mx1SamplingPadSX.pads
          : (Array.isArray(this._getRunner()?.sty?.samplingPadSX?.pads)
              ? this._getRunner().sty.samplingPadSX.pads
              : []);

        const sourcePads = bridgePads.length ? bridgePads : sxPads;

        if (sourcePads.length) {
          const rows = sourcePads.map((p, idx) => {
            const padNum = Number(p.padIndex ?? p.pad ?? idx + 1);
            const note = Number(p.note);
            const loaded = Boolean(p.loaded || p.hasSample || p.hash);
            const cleanFile = String(p.fileName || "").replace(/\.[^.]+$/, "").trim();
            const labelBase = String(p.label || p.customLabel || cleanFile || `PAD ${padNum}`).trim();
            return {
              note,
              padIndex: padNum,
              loaded,
              label: `${loaded ? "● " : "○ "}P${padNum} · ${labelBase}`,
              subLabel: midiToLabel(note),
              isBlack: idx % 2 === 1,
              isC: false
            };
          });

          const knownNotes = new Set(rows.map((r) => r.note));
          const clipNotes = Array.isArray(this.clip?.notes) ? this.clip.notes : [];
          const extraNotes = Array.from(new Set(
            clipNotes.map((n) => Number(n.note)).filter((n) => Number.isFinite(n) && !knownNotes.has(n))
          )).sort((a, b) => a - b);

          extraNotes.forEach((n, idx) => {
            rows.push({
              note: n,
              padIndex: null,
              loaded: false,
              label: `MIDI ${n} · ${midiToLabel(n)}`,
              subLabel: "",
              isBlack: idx % 2 === 1,
              isC: false
            });
          });
          return rows;
        }

        return FALLBACK_DRUM_MAP.map((item, idx) => ({
          note: item.note,
          padIndex: idx + 1,
          loaded: false,
          label: item.label,
          subLabel: midiToLabel(item.note),
          isBlack: idx % 2 === 1,
          isC: false
        }));
      }

      const rows = [];
      for (let m = this.maxNote; m >= this.minNote; m--) {
        const pc = ((m % 12) + 12) % 12;
        const isBlack = BLACK_PITCH_CLASSES.has(pc);
        const isC = pc === 0;
        const lbl = midiToLabel(m);
        rows.push({
          note: m,
          label: lbl,
          showLabel: isC || !isBlack,
          isBlack,
          isC
        });
      }
      return rows;
    }

    _mount() {
      if (this.overlay) return;
      const el = document.createElement("div");
      el.id = "mx1CubaseEditorOverlay";
      const chOptions = CHANNEL_META.map(
        (m) => `<option value="${m.ch}">${m.label}</option>`
      ).join("");
      el.innerHTML = `
        <style>
          #mx1CubaseEditorOverlay{position:fixed;inset:0;display:none;z-index:9999;background:rgba(7,10,15,.9);padding:8px;font:12px/1.25 system-ui,sans-serif;color:#dce6f2}
          #mx1CubaseEditorOverlay.is-open{display:flex;align-items:center;justify-content:center}
          .mce-win{width:min(1260px,100%);height:min(800px,96vh);background:#181d26;border:1px solid #323c4e;border-radius:6px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.65)}
          .mce-top{display:flex;gap:6px;align-items:center;padding:8px 10px;background:#222936;border-bottom:1px solid #323c4e;flex-wrap:wrap}
          .mce-top button,.mce-top select{background:#2d3646;color:#e6eef8;border:1px solid #47556d;border-radius:4px;padding:5px 8px;cursor:pointer;font-size:11px}
          .mce-top button.is-active{background:#2563eb;border-color:#60a5fa}
          .mce-top button.is-stack{background:#7c3aed;border-color:#c4b5fd;color:#fff}
          .mce-top button.is-move-only{background:#0f766e;border-color:#5eead4;color:#ecfeff;font-weight:700}
          .mce-top button.is-play{background:#16a34a;border-color:#4ade80;color:#fff;font-weight:700}
          .mce-top button.is-stop{background:#dc2626;border-color:#f87171;color:#fff;font-weight:700}
          .mce-top button.is-danger{background:#451a1a;border-color:#ef4444;color:#fecaca}
          .mce-zoom-switch{display:inline-flex;align-items:center;border:1px solid #47556d;border-radius:4px;overflow:hidden;background:#1b2230}
          .mce-zoom-switch button{border:none;border-radius:0;padding:5px 7px;background:transparent}
          .mce-zoom-switch button.is-axis{background:#0f766e;color:#ecfeff;font-weight:700}
          .mce-main{flex:1;display:grid;grid-template-columns:148px 1fr 22px;grid-template-rows:28px 1fr;overflow:hidden}
          .mce-corner{background:#1a202c;border-right:1px solid #323c4e;border-bottom:1px solid #323c4e;display:flex;align-items:center;padding:0 4px;font-size:9px;color:#9fb0c7;font-weight:600;white-space:nowrap;overflow:hidden}
          .mce-ruler-wrap{overflow:hidden;border-bottom:1px solid #323c4e;background:#262e3d}
          .mce-vzoom-top{background:#1a202c;border-left:1px solid #323c4e;border-bottom:1px solid #323c4e}
          .mce-keys{overflow:hidden;background:#0f131a;border-right:1px solid #323c4e;user-select:none}
          .mce-key{display:flex;align-items:center;justify-content:flex-end;padding:0 4px;border-bottom:1px solid #94a3b8;font-size:9px;color:#0f172a;background:linear-gradient(90deg,#cbd5e1 0%,#f8fafc 30%,#e2e8f0 100%);box-sizing:border-box;cursor:pointer;position:relative;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
          .mce-key.is-black{background:linear-gradient(90deg,#090c12 0%,#1e293b 85%,#0f172a 100%);color:#e2e8f0;width:64%;border-radius:0 3px 3px 0;border-bottom:1px solid #020617;border-right:1px solid #475569;z-index:2;justify-content:flex-start}
          .mce-key.is-c{font-weight:700;background:linear-gradient(90deg,#93c5fd 0%,#ffffff 35%,#e2e8f0 100%);border-bottom:1px solid #334155}
          .mce-key.is-drum{width:100%;background:#151b26;color:#cbd5e1;border-radius:0;border-right:none;border-bottom:1px solid #202734;justify-content:space-between;padding-left:4px}
          .mce-key.is-drum.is-black{background:#10151e;color:#8fa3be}
          .mce-key:hover{filter:brightness(1.12)}
          .mce-grid-scroll{overflow:auto;position:relative;background:#1b212c;scrollbar-gutter:stable}
          .mce-grid-scroll.is-pan{cursor:grab}
          .mce-grid-scroll.is-panning{cursor:grabbing}
          .mce-vzoom{display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:6px 2px;background:#1b212c;border-left:1px solid #323c4e}
          .mce-vzoom input{writing-mode:vertical-lr;direction:rtl;height:140px;cursor:pointer}
          .mce-vel-wrap{height:84px;display:grid;grid-template-columns:148px 1fr 22px;border-top:1px solid #323c4e;background:#131821}
          .mce-vel-lbl{display:flex;align-items:center;padding:0 5px;font-size:9px;color:#94a3b8;border-right:1px solid #323c4e}
          .mce-vel-scroll{overflow:hidden}
          canvas{display:block;touch-action:none}
        </style>
        <div class="mce-win">
          <div class="mce-top">
            <strong id="mceTitle">CUBASE SEQ 2</strong>
            <button type="button" id="mcePlayStop" class="is-play">Start</button>
            <select id="mceChannel" title="Canal MIDI">${chOptions}</select>
            <button type="button" id="mceModeKey">Key Editor</button>
            <button type="button" id="mceModeDrum">Drum Map</button>
            <button type="button" id="mceToolDraw" class="is-active">Lápiz</button>
            <button type="button" id="mceMoveOnly" title="Mover y encimar cuadritos existentes sin crear nuevos">Solo Mover</button>
            <button type="button" id="mceStack" title="Encimar cuadritos existentes sin crear nuevos">Encimar</button>
            <button type="button" id="mceToolPan">Mover Vista</button>
            <button type="button" id="mceToolErase">Borrador</button>
            <button type="button" id="mcePreview" class="is-active">Preescucha</button>
            <button type="button" id="mceMuteSeq1">Mute Seq1</button>
            <button type="button" id="mceMuteSeq2">Mute Seq2</button>
            <select id="mceSnap" title="Quantize / Snap">
              <option value="0" selected>Free (Redobles)</option>
              <option value="0.25">1/64</option>
              <option value="0.5">1/32</option>
              <option value="1">1/16</option>
              <option value="2">1/8</option>
              <option value="4">1/4</option>
            </select>
            <button type="button" id="mceRoll">Redoble</button>
            <select id="mceChoke">
              <option value="poly">Poly</option>
              <option value="cut-self">Cut-Self</option>
              <option value="legato">Legato</option>
            </select>
            <button type="button" id="mceQuantize">Cuantizar</button>
            <button type="button" id="mceDup">Duplicar</button>
            <button type="button" id="mceUndo">Deshacer</button>
            <div class="mce-zoom-switch" title="Interruptor de zoom H/V">
              <button type="button" id="mceZoomAxisH" class="is-axis">H</button>
              <button type="button" id="mceZoomAxisV">V</button>
              <button type="button" id="mceZoomMinus">−</button>
              <button type="button" id="mceZoomPlus">+</button>
            </div>
            <button type="button" id="mceDelete">Borrar</button>
            <button type="button" id="mceClearAll" class="is-danger">Borrar Todo</button>
            <button type="button" id="mceClose" style="margin-left:auto">Cerrar</button>
          </div>
          <div class="mce-main">
            <div class="mce-corner" id="mceChLabel">CH</div>
            <div class="mce-ruler-wrap" id="mceRulerScroll"><canvas id="mceRuler"></canvas></div>
            <div class="mce-vzoom-top"></div>
            <div class="mce-keys" id="mceKeys"></div>
            <div class="mce-grid-scroll" id="mceGridScroll"><canvas id="mceGrid"></canvas></div>
            <div class="mce-vzoom">
              <span>+</span>
              <input type="range" id="mceZoomV" min="10" max="34" step="1" value="18" />
              <span>-</span>
            </div>
          </div>
          <div class="mce-vel-wrap">
            <div class="mce-vel-lbl">Vel</div>
            <div class="mce-vel-scroll" id="mceVelScroll"><canvas id="mceVel"></canvas></div>
            <div></div>
          </div>
        </div>
      `;
      document.body.appendChild(el);
      this.overlay = el;
      this._bind();
    }

    _syncControls() {
      const o = this.overlay;
      if (!o) return;
      const playing = this._isPlaying();
      const playBtn = o.querySelector("#mcePlayStop");
      playBtn.textContent = playing ? "Stop" : "Start";
      playBtn.classList.toggle("is-play", !playing);
      playBtn.classList.toggle("is-stop", playing);

      const chSelect = o.querySelector("#mceChannel");
      if (chSelect && this.clip) chSelect.value = String(this.clip.channel);

      const seqMute = window.getMX1SeqMute?.() || { seq1: false, seq2: false };
      const cfg = this._getChannelConfig();
      const oct = Number(cfg?.editConfig?.octaveShift ?? cfg?.octaveShift ?? 0) || 0;
      const octTxt = oct ? ` · Oct ${oct >= 0 ? `+${oct}` : oct}` : "";

      o.querySelector("#mceModeKey").classList.toggle("is-active", this.mode === "key");
      o.querySelector("#mceModeDrum").classList.toggle("is-active", this.mode === "drum");
      o.querySelector("#mceToolDraw").classList.toggle("is-active", this.tool === "draw" && !this.moveOnly);
      o.querySelector("#mceMoveOnly").classList.toggle("is-move-only", this.moveOnly);
      o.querySelector("#mceStack").classList.toggle("is-stack", this.stackOverlap);
      o.querySelector("#mceToolPan").classList.toggle("is-active", this.tool === "pan");
      o.querySelector("#mceToolErase").classList.toggle("is-active", this.tool === "erase");
      o.querySelector("#mceZoomAxisH").classList.toggle("is-axis", this.zoomAxis === "h");
      o.querySelector("#mceZoomAxisV").classList.toggle("is-axis", this.zoomAxis === "v");
      o.querySelector("#mcePreview").classList.toggle("is-active", this.previewEnabled);
      o.querySelector("#mceMuteSeq1").classList.toggle("is-active", Boolean(this.muteSeq1Channel || seqMute.seq1));
      o.querySelector("#mceMuteSeq2").classList.toggle("is-active", Boolean(seqMute.seq2));
      o.querySelector("#mceSnap").value = String(this.snap);
      o.querySelector("#mceChoke").value = this.clip?.chokeMode || "poly";
      o.querySelector("#mceZoomV").value = String(this.rowH);
      o.querySelector("#mceChLabel").textContent = `CH${this.clip?.channel ?? ""} · ${this.clip?.section || "MAIN A"}${octTxt}`;

      const gridScroll = o.querySelector("#mceGridScroll");
      if (gridScroll) {
        gridScroll.classList.toggle("is-pan", this.tool === "pan");
      }
    }

    _bind() {
      const o = this.overlay;
      const gridScroll = o.querySelector("#mceGridScroll");
      const rulerScroll = o.querySelector("#mceRulerScroll");
      const velScroll = o.querySelector("#mceVelScroll");
      const keysEl = o.querySelector("#mceKeys");
      const grid = o.querySelector("#mceGrid");
      const vel = o.querySelector("#mceVel");

      gridScroll.addEventListener("scroll", () => {
        rulerScroll.scrollLeft = gridScroll.scrollLeft;
        velScroll.scrollLeft = gridScroll.scrollLeft;
        keysEl.scrollTop = gridScroll.scrollTop;
      });

      o.querySelector("#mcePlayStop").addEventListener("click", () => this._togglePlay());
      o.querySelector("#mceChannel").addEventListener("change", (e) => this._switchChannel(e.target.value));
      o.querySelector("#mceModeKey").addEventListener("click", () => { this.mode = "key"; this._syncControls(); this.render(); this._scrollToDefaultOctave(); });
      o.querySelector("#mceModeDrum").addEventListener("click", () => { this.mode = "drum"; this._syncControls(); this.render(); });
      o.querySelector("#mceToolDraw").addEventListener("click", () => { this.tool = "draw"; this.moveOnly = false; this._syncControls(); });
      o.querySelector("#mceMoveOnly").addEventListener("click", () => {
        this.moveOnly = !this.moveOnly;
        if (this.moveOnly) this.tool = "draw";
        this._syncControls();
      });
      o.querySelector("#mceStack").addEventListener("click", () => {
        this.stackOverlap = !this.stackOverlap;
        // Al encimar cuadritos existentes, bloqueamos crear nuevos por defecto
        if (this.stackOverlap) {
          this.moveOnly = true;
          this.tool = "draw";
        }
        this._syncControls();
      });
      o.querySelector("#mceToolPan").addEventListener("click", () => { this.tool = "pan"; this.moveOnly = false; this._syncControls(); });
      o.querySelector("#mceToolErase").addEventListener("click", () => { this.tool = "erase"; this.moveOnly = false; this._syncControls(); });
      o.querySelector("#mceZoomAxisH").addEventListener("click", () => { this.zoomAxis = "h"; this._syncControls(); });
      o.querySelector("#mceZoomAxisV").addEventListener("click", () => { this.zoomAxis = "v"; this._syncControls(); });
      o.querySelector("#mceZoomMinus").addEventListener("click", () => this._adjustZoom(-1));
      o.querySelector("#mceZoomPlus").addEventListener("click", () => this._adjustZoom(1));
      o.querySelector("#mcePreview").addEventListener("click", () => {
        this.previewEnabled = !this.previewEnabled;
        this._syncControls();
      });
      o.querySelector("#mceMuteSeq1").addEventListener("click", () => {
        const cur = Boolean(window.getMX1SeqMute?.().seq1);
        window.setMX1SeqMute?.(1, !cur);
        this._syncControls();
      });
      o.querySelector("#mceMuteSeq2").addEventListener("click", () => {
        const cur = Boolean(window.getMX1SeqMute?.().seq2);
        window.setMX1SeqMute?.(2, !cur);
        this._syncControls();
      });
      o.querySelector("#mceSnap").addEventListener("change", (e) => {
        this.snap = Number(e.target.value);
        this._emitChange();
      });
      o.querySelector("#mceRoll").addEventListener("click", () => this._createRoll());
      o.querySelector("#mceChoke").addEventListener("change", (e) => {
        if (!this.clip) return;
        this.clip.chokeMode = e.target.value;
        this._emitChange();
      });
      o.querySelector("#mceQuantize").addEventListener("click", () => {
        if (!this.clip || !this.snap || this.snap <= 0) return;
        this._pushUndo();
        const q = this.snap;
        this.clip.notes.forEach((n) => {
          n.start = Math.max(0, Math.round(n.start / q) * q);
          n.duration = Math.max(q, Math.round(n.duration / q) * q);
          n._free = false;
        });
        this.render();
        this._emitChange();
      });
      o.querySelector("#mceDup").addEventListener("click", () => {
        if (!this.clip || !this.selectedId) return;
        const src = this.clip.notes.find((n) => n.id === this.selectedId);
        if (!src) return;
        this._pushUndo();
        const copy = {
          ...src,
          id: `n_${Math.random().toString(36).slice(2, 8)}`,
          start: this.stackOverlap ? src.start : Math.min(this.clip.lengthSteps - 0.25, src.start + src.duration),
          _free: this.snap === 0
        };
        this.clip.notes.push(copy);
        this.selectedId = copy.id;
        this._previewNote(copy.note, copy.vel, copy.duration, `dup_${copy.note}`);
        this.render();
        this._emitChange();
      });
      o.querySelector("#mceUndo").addEventListener("click", () => this._undo());
      o.querySelector("#mceZoomV").addEventListener("input", (e) => { this.rowH = Number(e.target.value) || 18; this.render(); });
      o.querySelector("#mceDelete").addEventListener("click", () => {
        if (!this.clip || !this.selectedId) return;
        this._pushUndo();
        this.clip.notes = this.clip.notes.filter((n) => n.id !== this.selectedId);
        this.selectedId = null;
        this.render();
        this._emitChange();
      });
      o.querySelector("#mceClearAll").addEventListener("click", () => {
        if (!this.clip || !this.clip.notes.length) return;
        this._pushUndo();
        this.clip.notes = [];
        this.selectedId = null;
        this.render();
        this._emitChange();
      });
      o.querySelector("#mceClose").addEventListener("click", () => this.close());

      keysEl.addEventListener("pointerdown", (e) => {
        const keyEl = e.target.closest(".mce-key");
        if (!keyEl) return;
        const note = Number(keyEl.dataset.note);
        if (Number.isFinite(note)) this._previewNote(note, 112, 1.5, `key_${note}`);
      });

      grid.addEventListener("pointerdown", (e) => {
        if (!this.clip) return;

        if (this.tool === "pan" || e.button === 1) {
          this.panDrag = {
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: gridScroll.scrollLeft,
            scrollTop: gridScroll.scrollTop
          };
          gridScroll.classList.add("is-panning");
          grid.setPointerCapture(e.pointerId);
          return;
        }

        const rows = this._getRows();
        const rect = grid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const step = x / this.stepPx;
        const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / this.rowH)));
        const note = rows[rowIdx].note;

        const hit = this._findHitNote(note, step, true);

        if (this.tool === "erase") {
          if (hit) {
            this._pushUndo();
            this.clip.notes = this.clip.notes.filter((n) => n.id !== hit.id);
            if (this.selectedId === hit.id) this.selectedId = null;
            this.render();
            this._emitChange();
          }
          return;
        }

        if (hit) {
          this._pushUndo();
          this.selectedId = hit.id;
          this._bringNoteToFront(hit.id);
          const edgeX = (hit.start + hit.duration) * this.stepPx;
          this.drag = {
            mode: Math.abs(x - edgeX) <= 8 ? "resize" : "move",
            noteId: hit.id,
            startX: x,
            origStart: hit.start,
            origDur: hit.duration,
            origRow: rowIdx
          };
          this._previewNote(hit.note, hit.vel, hit.duration, `hit_${hit.id}`);
          grid.setPointerCapture(e.pointerId);
          this.render();
          return;
        }

        // Con Solo Mover o Encimar activo, no se crean cuadritos nuevos en espacios vacíos
        if (this.moveOnly || this.stackOverlap) {
          this._previewNote(note, 96, 0.35, `empty_${note}`);
          return;
        }

        this._pushUndo();
        const start = this._snapStep(step);
        const duration = this.mode === "drum"
          ? Math.max(0.12, this.snap > 0 ? Math.max(this.snap, 0.25) : 0.2)
          : Math.max(0.15, this.snap > 0 ? Math.max(this.snap, 0.5) : 0.4);
        const created = {
          id: `n_${Math.random().toString(36).slice(2, 8)}`,
          note,
          vel: 108,
          start,
          duration,
          _free: this.snap === 0,
          chokeGroup: null
        };
        this.clip.notes.push(created);
        this.selectedId = created.id;
        this.drag = {
          mode: "resize",
          noteId: created.id,
          startX: (start + duration) * this.stepPx,
          origStart: start,
          origDur: duration,
          origRow: rowIdx
        };
        this._previewNote(created.note, created.vel, created.duration, `new_${created.id}`);
        grid.setPointerCapture(e.pointerId);
        this.render();
      });

      grid.addEventListener("pointermove", (e) => {
        if (this.panDrag) {
          gridScroll.scrollLeft = Math.max(0, this.panDrag.scrollLeft - (e.clientX - this.panDrag.startX));
          gridScroll.scrollTop = Math.max(0, this.panDrag.scrollTop - (e.clientY - this.panDrag.startY));
          return;
        }
        if (!this.drag || !this.clip) return;
        const rows = this._getRows();
        const rect = grid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const n = this.clip.notes.find((item) => item.id === this.drag.noteId);
        if (!n) return;
        const deltaSteps = (x - this.drag.startX) / this.stepPx;
        if (this.drag.mode === "resize") {
          const minDur = this.snap > 0 ? Math.min(0.25, this.snap) : 0.08;
          n.duration = Math.max(minDur, this._snapStep(this.drag.origDur + deltaSteps));
        } else {
          const prevNote = n.note;
          n.start = this._snapStep(this.drag.origStart + deltaSteps);
          const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / this.rowH)));
          n.note = rows[rowIdx].note;
          if (n.note !== prevNote) {
            this._previewNote(n.note, n.vel, 0.75, `drag_${n.note}`);
          }
        }
        n._free = this.snap === 0;
        this.render();
      });

      const finish = () => {
        if (this.panDrag) {
          this.panDrag = null;
          gridScroll.classList.remove("is-panning");
          return;
        }
        if (!this.drag) return;
        this.drag = null;
        this._emitChange();
      };
      grid.addEventListener("pointerup", finish);
      grid.addEventListener("pointercancel", finish);

      vel.addEventListener("pointerdown", (e) => {
        if (!this.clip || !this.clip.notes.length) return;
        const rect = vel.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const step = x / this.stepPx;
        const target =
          this.clip.notes.find((n) => step >= n.start - 0.3 && step <= n.start + Math.max(1, n.duration) + 0.3) ||
          this.clip.notes.find((n) => n.id === this.selectedId);
        if (!target) return;
        this._pushUndo();
        this.selectedId = target.id;
        this.velDrag = { noteId: target.id };
        vel.setPointerCapture(e.pointerId);
        this._updateVelFromEvent(e, rect, target);
      });

      vel.addEventListener("pointermove", (e) => {
        if (!this.velDrag || !this.clip) return;
        const target = this.clip.notes.find((n) => n.id === this.velDrag.noteId);
        if (!target) return;
        this._updateVelFromEvent(e, vel.getBoundingClientRect(), target);
      });

      const finishVel = () => {
        if (!this.velDrag) return;
        this.velDrag = null;
        this._emitChange();
      };
      vel.addEventListener("pointerup", finishVel);
      vel.addEventListener("pointercancel", finishVel);
    }

    _updateVelFromEvent(e, rect, noteObj) {
      const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const ratio = 1 - y / Math.max(1, rect.height);
      noteObj.vel = Math.max(1, Math.min(127, Math.round(ratio * 127)));
      this._previewNote(noteObj.note, noteObj.vel, 0.5, `vel_${noteObj.id}`);
      this.render();
    }

    render(playheadStep = null) {
      if (!this.clip || !this.overlay) return;
      const rows = this._getRows();
      const width = Math.max(640, this.clip.lengthSteps * this.stepPx);
      const height = rows.length * this.rowH;

      const keysEl = this.overlay.querySelector("#mceKeys");
      keysEl.innerHTML = rows.map((r) => {
        const cls = [
          "mce-key",
          this.mode === "drum" ? "is-drum" : "",
          r.isBlack ? "is-black" : "",
          r.isC ? "is-c" : ""
        ].filter(Boolean).join(" ");
        const text = this.mode === "drum" ? r.label : (r.showLabel ? r.label : "");
        const right = this.mode === "drum" && r.subLabel
          ? `<span style="opacity:.55;font-size:8px;margin-left:4px">${r.subLabel}</span>`
          : "";
        return `<div class="${cls}" data-note="${r.note}" style="height:${this.rowH}px" title="${r.label} (MIDI ${r.note})"><span style="overflow:hidden;text-overflow:ellipsis">${text}</span>${right}</div>`;
      }).join("");

      const ruler = this.overlay.querySelector("#mceRuler");
      ruler.width = width;
      ruler.height = 28;
      const rctx = ruler.getContext("2d");
      rctx.fillStyle = "#262e3d";
      rctx.fillRect(0, 0, width, 28);
      for (let bar = 0; bar * 16 < this.clip.lengthSteps; bar++) {
        const bx = bar * 16 * this.stepPx;
        rctx.fillStyle = bar % 2 === 0 ? "#364154" : "#2f394b";
        rctx.fillRect(bx, 0, 16 * this.stepPx - 1, 28);
        rctx.fillStyle = "#f8fafc";
        rctx.fillText(`Bar ${bar + 1}`, bx + 6, 17);
      }

      const grid = this.overlay.querySelector("#mceGrid");
      grid.width = width;
      grid.height = height;
      const gctx = grid.getContext("2d");
      const rowIndexByNote = new Map(rows.map((r, i) => [r.note, i]));

      rows.forEach((r, idx) => {
        gctx.fillStyle = r.isBlack ? "#151a23" : "#1e2532";
        gctx.fillRect(0, idx * this.rowH, width, this.rowH);
        gctx.strokeStyle = r.isC ? "#475569" : "#293242";
        gctx.beginPath();
        gctx.moveTo(0, (idx + 1) * this.rowH);
        gctx.lineTo(width, (idx + 1) * this.rowH);
        gctx.stroke();
      });

      for (let s = 0; s <= this.clip.lengthSteps; s++) {
        const x = s * this.stepPx;
        gctx.strokeStyle = s % 16 === 0 ? "#64748b" : s % 4 === 0 ? "#3b4659" : "#262e3d";
        gctx.beginPath();
        gctx.moveTo(x, 0);
        gctx.lineTo(x, height);
        gctx.stroke();
      }

      for (const n of this.clip.notes) {
        const rIdx = rowIndexByNote.get(n.note);
        if (rIdx === undefined) continue;
        const x = n.start * this.stepPx;
        const w = Math.max(7, n.duration * this.stepPx);
        const y = rIdx * this.rowH + 2;
        const h = Math.max(8, this.rowH - 4);
        const isSel = n.id === this.selectedId;

        gctx.fillStyle = this.mode === "drum" ? (isSel ? "#34d399" : "#10b981") : (isSel ? "#93c5fd" : "#60a5fa");
        gctx.fillRect(x, y, w, h);
        gctx.strokeStyle = "#0f172a";
        gctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

        gctx.fillStyle = "#0f172a";
        gctx.fillText(this.mode === "key" ? midiToLabel(n.note) : "", x + 4, y + h - 4);
        gctx.fillStyle = "#ecfeff";
        gctx.fillRect(x + w - 4, y + 1, 3, h - 2);
      }

      if (typeof playheadStep === "number" && playheadStep >= 0) {
        const px = (playheadStep % this.clip.lengthSteps) * this.stepPx;
        gctx.strokeStyle = "#ef4444";
        gctx.lineWidth = 2;
        gctx.beginPath();
        gctx.moveTo(px, 0);
        gctx.lineTo(px, height);
        gctx.stroke();
        gctx.lineWidth = 1;
      }

      const vel = this.overlay.querySelector("#mceVel");
      vel.width = width;
      vel.height = 84;
      const vctx = vel.getContext("2d");
      vctx.clearRect(0, 0, width, 84);
      for (const n of this.clip.notes) {
        const x = n.start * this.stepPx;
        const bh = Math.max(4, ((n.vel || 100) / 127) * 74);
        vctx.fillStyle = n.id === this.selectedId ? "#60a5fa" : "#475569";
        vctx.fillRect(x, 84 - bh, Math.max(6, Math.min(14, n.duration * this.stepPx)), bh);
      }
    }

    _startLoop() {
      const tick = () => {
        if (!this.overlay?.classList.contains("is-open")) return;
        this._syncControls();
        const step = this.getPlayheadStep?.();
        if (typeof step === "number") this.render(step);
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
  }

  window.MX1CubaseEditor = MX1CubaseEditor;
})();
