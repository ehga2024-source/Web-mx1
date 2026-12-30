(function () {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const DRUM_CHANNELS = new Set([9, 10]);
  const DRUM_MAP = [
    { note: 49, label: "Crash Cymbal" },
    { note: 56, label: "Cowbell" },
    { note: 51, label: "Ride Cymbal" },
    { note: 47, label: "High Tom" },
    { note: 45, label: "Low-Mid Tom" },
    { note: 46, label: "Open Hi-Hat" },
    { note: 43, label: "Low Tom" },
    { note: 44, label: "Pedal Hi-Hat" },
    { note: 42, label: "Closed Hi-Hat" },
    { note: 37, label: "Side Stick" },
    { note: 38, label: "Acoustic Snare" },
    { note: 36, label: "Bass Drum" }
  ];

  function midiToLabel(note) {
    const n = Number(note);
    if (!Number.isFinite(n)) return "";
    return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
  }

  function cloneNotes(notes) {
    return (Array.isArray(notes) ? notes : []).map((n) => ({ ...n }));
  }

  function ensureClip(clip, channel = 11, lengthSteps = 32) {
    if (clip && Array.isArray(clip.notes)) return clip;
    const ch = Number(channel);
    const isDrum = DRUM_CHANNELS.has(ch);
    return {
      id: `clip_${ch}_${Date.now().toString(36)}`,
      channel: ch,
      lengthSteps: Number(lengthSteps) || 32,
      allowOverlap: true,
      chokeMode: isDrum ? "cut-self" : "poly",
      chords: [],
      notes: []
    };
  }

  class MX1CubaseEditor {
    constructor(opts = {}) {
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.getPlayheadStep = typeof opts.getPlayheadStep === "function" ? opts.getPlayheadStep : () => null;
      this.clip = null;
      this.mode = "key"; // "key" | "drum"
      this.tool = "draw"; // "draw" | "erase"
      this.previewEnabled = true;
      this.muteSeq1Channel = false;
      this.stepPx = 26;
      this.rowH = 22;
      this.snap = 0.5;
      this.minNote = 36;
      this.maxNote = 84;
      this.selectedId = null;
      this.drag = null;
      this.velDrag = null;
      this.undoStack = [];
      this.overlay = null;
      this._raf = null;
      this._lastPreviewKey = "";
      this._lastPreviewAt = 0;
    }

    open(clip, meta = {}) {
      const ch = Number(meta.channel ?? clip?.channel ?? 11);
      this.clip = ensureClip(clip, ch, meta.lengthSteps ?? 32);
      this.mode = meta.mode || (DRUM_CHANNELS.has(ch) ? "drum" : "key");
      this.undoStack = [];
      this._mount();
      this._syncControls();
      this.overlay.classList.add("is-open");
      this.render();
      this._startLoop();
    }

    close() {
      this.drag = null;
      this.velDrag = null;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = null;
      this.overlay?.classList.remove("is-open");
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
      this.onChange(this.clip);
    }

    _snapStep(v) {
      if (!this.snap) return Math.max(0, v);
      return Math.max(0, Math.round(v / this.snap) * this.snap);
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

    _previewNote(note, vel = 108, durSteps = 1, throttleKey = "") {
      if (!this.previewEnabled || !this.clip) return;
      const now = performance.now();
      if (throttleKey && throttleKey === this._lastPreviewKey && now - this._lastPreviewAt < 75) {
        return;
      }
      this._lastPreviewKey = throttleKey;
      this._lastPreviewAt = now;

      const runner = this._getRunner();
      const audio = runner?.audio || runner?.creator?.audio;
      if (!audio || typeof audio.triggerChannelNote !== "function") return;

      const ch = Number(this.clip.channel) || 11;
      const isDrum = DRUM_CHANNELS.has(ch);
      const sty = runner?.sty || runner?.creator?.sty;
      const creator = runner?.creator;
      const bpm = Math.max(40, Math.min(280, Number(sty?.tempo) || 120));
      const stepSec = 60 / bpm / 4;

      try { audio.unlockFromGesture?.(); } catch (_) {}

      const resolvedNote = isDrum
        ? Number(note)
        : (sty?.resolvePatternNote ? sty.resolvePatternNote(Number(note), ch, sty.currentChord, 0, 0) : Number(note));

      const fx = creator?.getChannelFx?.(ch) || { volume: 1, cutTail: false };
      const padMul = isDrum ? (creator?.getDrumNoteVolume?.(resolvedNote) ?? 1) : 1;
      const effVel = Math.max(1, Math.min(127, Math.round((Number(vel) || 108) * fx.volume * padMul)));
      const durSec = Math.max(0.09, Math.min(1.5, (Number(durSteps) || 1) * stepSec));

      try {
        audio.triggerChannelNote({
          channel: ch,
          note: resolvedNote,
          velocity: effVel,
          durSec,
          prog: sty?.channelPrograms?.[ch] ?? 0,
          bank: sty?.channelBanks?.[ch] ?? 0,
          sf2: creator?.getChannelSf2?.(ch) || null,
          bus: isDrum ? "drums" : (ch === 11 ? "accompaniment" : "lead"),
          preScaledVel: true
        });
      } catch (_) {}
    }

    _applyMuteSeq1() {
      const creator = this._getRunner()?.creator;
      const ch = Number(this.clip?.channel);
      if (!creator || !Number.isFinite(ch)) return;
      if (this.muteSeq1Channel) {
        if (creator.mutedChannels && typeof creator.mutedChannels.add === "function") {
          creator.mutedChannels.add(ch);
        } else if (Array.isArray(creator.mutedChannels) && !creator.mutedChannels.includes(ch)) {
          creator.mutedChannels.push(ch);
        }
      } else {
        if (creator.mutedChannels && typeof creator.mutedChannels.delete === "function") {
          creator.mutedChannels.delete(ch);
        } else if (Array.isArray(creator.mutedChannels)) {
          creator.mutedChannels = creator.mutedChannels.filter((x) => Number(x) !== ch);
        }
      }
      creator._syncAudioAudibilityAndFx?.();
      if (creator.isOpen) creator._preserveScrollRender?.();
    }

    _getRows() {
      if (this.mode === "drum") {
        const sxPads = window.__mx1SamplingPadSX?.pads;
        return DRUM_MAP.map((item, idx) => {
          const pad = Array.isArray(sxPads) ? sxPads.find((p) => Number(p?.note) === item.note) : null;
          return {
            note: item.note,
            label: pad?.label || pad?.name || item.label,
            isBlack: idx % 2 === 1
          };
        });
      }
      const rows = [];
      for (let m = this.maxNote; m >= this.minNote; m--) {
        const lbl = midiToLabel(m);
        rows.push({ note: m, label: lbl, isBlack: lbl.includes("#") });
      }
      return rows;
    }

    _mount() {
      if (this.overlay) return;
      const el = document.createElement("div");
      el.id = "mx1CubaseEditorOverlay";
      el.innerHTML = `
        <style>
          #mx1CubaseEditorOverlay{position:fixed;inset:0;display:none;z-index:9999;background:rgba(7,10,15,.88);padding:8px;font:12px/1.25 system-ui,sans-serif;color:#dce6f2}
          #mx1CubaseEditorOverlay.is-open{display:flex;align-items:center;justify-content:center}
          .mce-win{width:min(1220px,100%);height:min(780px,96vh);background:#181d26;border:1px solid #323c4e;border-radius:6px;display:flex;flex-direction:column;overflow:hidden}
          .mce-top{display:flex;gap:6px;align-items:center;padding:8px 10px;background:#222936;border-bottom:1px solid #323c4e;flex-wrap:wrap}
          .mce-top button,.mce-top select{background:#2d3646;color:#e6eef8;border:1px solid #47556d;border-radius:4px;padding:5px 8px;cursor:pointer;font-size:11px}
          .mce-top button.is-active{background:#2563eb;border-color:#60a5fa}
          .mce-top button.is-play{background:#16a34a;border-color:#4ade80;color:#fff;font-weight:700}
          .mce-top button.is-stop{background:#dc2626;border-color:#f87171;color:#fff;font-weight:700}
          .mce-top button.is-danger{background:#451a1a;border-color:#ef4444;color:#fecaca}
          .mce-main{flex:1;display:grid;grid-template-columns:132px 1fr 26px;grid-template-rows:28px 1fr;overflow:hidden}
          .mce-corner{background:#1d2430;border-right:1px solid #323c4e;border-bottom:1px solid #323c4e;display:flex;align-items:center;padding:0 6px;font-size:10px;color:#9fb0c7}
          .mce-ruler-wrap{overflow:hidden;border-bottom:1px solid #323c4e;background:#262e3d}
          .mce-vzoom-top{background:#1d2430;border-left:1px solid #323c4e;border-bottom:1px solid #323c4e}
          .mce-keys{overflow:hidden;background:#141922;border-right:1px solid #323c4e;user-select:none}
          .mce-key{display:flex;align-items:center;justify-content:space-between;padding:0 6px;border-bottom:1px solid #202734;font-size:10px;color:#cbd5e1;box-sizing:border-box;cursor:pointer}
          .mce-key.is-black{background:#0f131a;color:#7c8da6}
          .mce-key:hover{background:#263246}
          .mce-grid-scroll{overflow:auto;position:relative;background:#1b212c}
          .mce-vzoom{display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:6px 2px;background:#1b212c;border-left:1px solid #323c4e}
          .mce-vzoom input{writing-mode:vertical-lr;direction:rtl;height:140px;cursor:pointer}
          .mce-vel-wrap{height:84px;display:grid;grid-template-columns:132px 1fr 26px;border-top:1px solid #323c4e;background:#131821}
          .mce-vel-lbl{display:flex;align-items:center;padding:0 8px;font-size:10px;color:#94a3b8;border-right:1px solid #323c4e}
          .mce-vel-scroll{overflow:hidden}
          canvas{display:block;touch-action:none}
        </style>
        <div class="mce-win">
          <div class="mce-top">
            <strong id="mceTitle">CUBASE SEQ 2</strong>
            <button type="button" id="mcePlayStop" class="is-play">Start</button>
            <button type="button" id="mceModeKey">Key Editor</button>
            <button type="button" id="mceModeDrum">Drum Map</button>
            <button type="button" id="mceToolDraw" class="is-active">Lápiz</button>
            <button type="button" id="mceToolErase">Borrador</button>
            <button type="button" id="mcePreview" class="is-active">Preescucha</button>
            <button type="button" id="mceMuteSeq1">Mute Seq1</button>
            <select id="mceSnap">
              <option value="0">Snap Off</option>
              <option value="0.25">1/64</option>
              <option value="0.5" selected>1/32</option>
              <option value="1">1/16</option>
              <option value="2">1/8</option>
              <option value="4">1/4</option>
            </select>
            <select id="mceChoke">
              <option value="poly">Poly</option>
              <option value="cut-self">Cut-Self</option>
              <option value="legato">Legato</option>
            </select>
            <button type="button" id="mceQuantize">Cuantizar</button>
            <button type="button" id="mceDup">Duplicar</button>
            <button type="button" id="mceUndo">Deshacer</button>
            <button type="button" id="mceZoomHIn">H+</button>
            <button type="button" id="mceZoomHOut">H-</button>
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
              <input type="range" id="mceZoomV" min="14" max="34" step="1" value="22" />
              <span>-</span>
            </div>
          </div>
          <div class="mce-vel-wrap">
            <div class="mce-vel-lbl">Dynamics / Vel</div>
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

      o.querySelector("#mceModeKey").classList.toggle("is-active", this.mode === "key");
      o.querySelector("#mceModeDrum").classList.toggle("is-active", this.mode === "drum");
      o.querySelector("#mceToolDraw").classList.toggle("is-active", this.tool === "draw");
      o.querySelector("#mceToolErase").classList.toggle("is-active", this.tool === "erase");
      o.querySelector("#mcePreview").classList.toggle("is-active", this.previewEnabled);
      o.querySelector("#mceMuteSeq1").classList.toggle("is-active", this.muteSeq1Channel);
      o.querySelector("#mceChoke").value = this.clip?.chokeMode || "poly";
      o.querySelector("#mceZoomV").value = String(this.rowH);
      o.querySelector("#mceChLabel").textContent = `CH${this.clip?.channel ?? ""} · ${this.mode.toUpperCase()}`;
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
      o.querySelector("#mceModeKey").addEventListener("click", () => { this.mode = "key"; this._syncControls(); this.render(); });
      o.querySelector("#mceModeDrum").addEventListener("click", () => { this.mode = "drum"; this._syncControls(); this.render(); });
      o.querySelector("#mceToolDraw").addEventListener("click", () => { this.tool = "draw"; this._syncControls(); });
      o.querySelector("#mceToolErase").addEventListener("click", () => { this.tool = "erase"; this._syncControls(); });
      o.querySelector("#mcePreview").addEventListener("click", () => {
        this.previewEnabled = !this.previewEnabled;
        this._syncControls();
      });
      o.querySelector("#mceMuteSeq1").addEventListener("click", () => {
        this.muteSeq1Channel = !this.muteSeq1Channel;
        this._applyMuteSeq1();
        this._syncControls();
      });
      o.querySelector("#mceSnap").addEventListener("change", (e) => { this.snap = Number(e.target.value); });
      o.querySelector("#mceChoke").addEventListener("change", (e) => {
        if (!this.clip) return;
        this.clip.chokeMode = e.target.value;
        this.onChange(this.clip);
      });
      o.querySelector("#mceQuantize").addEventListener("click", () => {
        if (!this.clip) return;
        this._pushUndo();
        const q = this.snap || 1;
        this.clip.notes.forEach((n) => {
          n.start = Math.max(0, Math.round(n.start / q) * q);
          n.duration = Math.max(q, Math.round(n.duration / q) * q);
        });
        this.render();
        this.onChange(this.clip);
      });
      o.querySelector("#mceDup").addEventListener("click", () => {
        if (!this.clip || !this.selectedId) return;
        const src = this.clip.notes.find((n) => n.id === this.selectedId);
        if (!src) return;
        this._pushUndo();
        const copy = {
          ...src,
          id: `n_${Math.random().toString(36).slice(2, 8)}`,
          start: Math.min(this.clip.lengthSteps - 0.5, src.start + src.duration)
        };
        this.clip.notes.push(copy);
        this.selectedId = copy.id;
        this._previewNote(copy.note, copy.vel, copy.duration, `dup_${copy.note}`);
        this.render();
        this.onChange(this.clip);
      });
      o.querySelector("#mceUndo").addEventListener("click", () => this._undo());
      o.querySelector("#mceZoomHIn").addEventListener("click", () => { this.stepPx = Math.min(60, this.stepPx + 4); this.render(); });
      o.querySelector("#mceZoomHOut").addEventListener("click", () => { this.stepPx = Math.max(14, this.stepPx - 4); this.render(); });
      o.querySelector("#mceZoomV").addEventListener("input", (e) => { this.rowH = Number(e.target.value) || 22; this.render(); });
      o.querySelector("#mceDelete").addEventListener("click", () => {
        if (!this.clip || !this.selectedId) return;
        this._pushUndo();
        this.clip.notes = this.clip.notes.filter((n) => n.id !== this.selectedId);
        this.selectedId = null;
        this.render();
        this.onChange(this.clip);
      });
      o.querySelector("#mceClearAll").addEventListener("click", () => {
        if (!this.clip || !this.clip.notes.length) return;
        this._pushUndo();
        this.clip.notes = [];
        this.selectedId = null;
        this.render();
        this.onChange(this.clip);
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
        const rows = this._getRows();
        const rect = grid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const step = x / this.stepPx;
        const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / this.rowH)));
        const note = rows[rowIdx].note;

        const hit = this.clip.notes.find((n) =>
          n.note === note && step >= n.start - 0.15 && step <= n.start + n.duration + 0.15
        );

        if (this.tool === "erase") {
          if (hit) {
            this._pushUndo();
            this.clip.notes = this.clip.notes.filter((n) => n.id !== hit.id);
            if (this.selectedId === hit.id) this.selectedId = null;
            this.render();
            this.onChange(this.clip);
          }
          return;
        }

        this._pushUndo();

        if (hit) {
          this.selectedId = hit.id;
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
        } else {
          const start = this._snapStep(step);
          const duration = this.mode === "drum" ? Math.max(this.snap || 0.5, 1) : Math.max(this.snap || 1, 4);
          const created = {
            id: `n_${Math.random().toString(36).slice(2, 8)}`,
            note,
            vel: 108,
            start,
            duration,
            chokeGroup: this.mode === "drum" && (note === 42 || note === 46) ? "hihat" : null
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
        }
        grid.setPointerCapture(e.pointerId);
        this.render();
      });

      grid.addEventListener("pointermove", (e) => {
        if (!this.drag || !this.clip) return;
        const rows = this._getRows();
        const rect = grid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const n = this.clip.notes.find((item) => item.id === this.drag.noteId);
        if (!n) return;
        const deltaSteps = (x - this.drag.startX) / this.stepPx;
        if (this.drag.mode === "resize") {
          n.duration = Math.max(this.snap || 0.25, this._snapStep(this.drag.origDur + deltaSteps));
        } else {
          const prevNote = n.note;
          n.start = this._snapStep(this.drag.origStart + deltaSteps);
          const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / this.rowH)));
          n.note = rows[rowIdx].note;
          if (n.note !== prevNote) {
            this._previewNote(n.note, n.vel, 0.75, `drag_${n.note}`);
          }
        }
        this.render();
      });

      const finish = () => {
        if (!this.drag) return;
        this.drag = null;
        this.onChange(this.clip);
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
        this.onChange(this.clip);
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
      keysEl.innerHTML = rows.map((r) =>
        `<div class="mce-key ${r.isBlack ? "is-black" : ""}" data-note="${r.note}" style="height:${this.rowH}px"><span>${r.label}</span></div>`
      ).join("");

      const ruler = this.overlay.querySelector("#mceRuler");
      ruler.width = width;
      ruler.height = 28;
      const rctx = ruler.getContext("2d");
      rctx.fillStyle = "#262e3d";
      rctx.fillRect(0, 0, width, 28);
      for (let bar = 0; bar * 16 < this.clip.lengthSteps; bar++) {
        const bx = bar * 16 * this.stepPx;
        rctx.fillStyle = "#364154";
        rctx.fillRect(bx, 0, 16 * this.stepPx - 1, 28);
        rctx.fillStyle = "#f8fafc";
        rctx.fillText(`Bar ${bar + 1}`, bx + 6, 16);
      }

      const grid = this.overlay.querySelector("#mceGrid");
      grid.width = width;
      grid.height = height;
      const gctx = grid.getContext("2d");
      const rowIndexByNote = new Map(rows.map((r, i) => [r.note, i]));

      rows.forEach((r, idx) => {
        gctx.fillStyle = r.isBlack ? "#161b24" : "#1f2633";
        gctx.fillRect(0, idx * this.rowH, width, this.rowH);
        gctx.strokeStyle = "#293242";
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
        const w = Math.max(8, n.duration * this.stepPx);
        const y = rIdx * this.rowH + 2;
        const h = Math.max(8, this.rowH - 4);
        const isSel = n.id === this.selectedId;

        gctx.fillStyle = this.mode === "drum" ? (isSel ? "#34d399" : "#10b981") : (isSel ? "#86efac" : "#4ade80");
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
