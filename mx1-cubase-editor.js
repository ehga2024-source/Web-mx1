(function () {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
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

  function ensureClip(clip, channel = 11, lengthSteps = 32) {
    if (clip && Array.isArray(clip.notes)) return clip;
    const isDrum = Number(channel) === 9 || Number(channel) === 10;
    return {
      id: `clip_${channel}_${Date.now().toString(36)}`,
      channel: Number(channel),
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
      this.stepPx = 26;
      this.rowH = 20;
      this.snap = 0.5;
      this.minNote = 36;
      this.maxNote = 84;
      this.selectedId = null;
      this.drag = null;
      this.overlay = null;
      this._raf = null;
    }

    open(clip, meta = {}) {
      const ch = Number(meta.channel ?? clip?.channel ?? 11);
      this.clip = ensureClip(clip, ch, meta.lengthSteps ?? 32);
      this.mode = meta.mode || (ch === 9 || ch === 10 ? "drum" : "key");
      this._mount();
      this._syncControls();
      this.overlay.classList.add("is-open");
      this.render();
      this._startLoop();
    }

    close() {
      this.drag = null;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = null;
      this.overlay?.classList.remove("is-open");
    }

    _snapStep(v) {
      if (!this.snap) return Math.max(0, v);
      return Math.max(0, Math.round(v / this.snap) * this.snap);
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
          #mx1CubaseEditorOverlay{position:fixed;inset:0;display:none;z-index:9999;background:rgba(7,10,15,.85);padding:10px;font:12px/1.25 system-ui,sans-serif;color:#dce6f2}
          #mx1CubaseEditorOverlay.is-open{display:flex;align-items:center;justify-content:center}
          .mce-win{width:min(1180px,100%);height:min(740px,94vh);background:#181d26;border:1px solid #323c4e;border-radius:6px;display:flex;flex-direction:column;overflow:hidden}
          .mce-top{display:flex;gap:8px;align-items:center;padding:8px 10px;background:#222936;border-bottom:1px solid #323c4e;flex-wrap:wrap}
          .mce-top button,.mce-top select{background:#2d3646;color:#e6eef8;border:1px solid #47556d;border-radius:4px;padding:4px 8px;cursor:pointer}
          .mce-top button.is-active{background:#2563eb;border-color:#60a5fa}
          .mce-main{flex:1;display:grid;grid-template-columns:122px 1fr 24px;grid-template-rows:28px 1fr;overflow:hidden}
          .mce-corner{background:#1d2430;border-right:1px solid #323c4e;border-bottom:1px solid #323c4e;display:flex;align-items:center;padding:0 6px;font-size:10px;color:#9fb0c7}
          .mce-ruler-wrap{overflow:hidden;border-bottom:1px solid #323c4e;background:#262e3d}
          .mce-vzoom-top{background:#1d2430;border-left:1px solid #323c4e;border-bottom:1px solid #323c4e}
          .mce-keys{overflow:hidden;background:#141922;border-right:1px solid #323c4e;user-select:none}
          .mce-key{display:flex;align-items:center;justify-content:space-between;padding:0 6px;border-bottom:1px solid #202734;font-size:10px;color:#cbd5e1;box-sizing:border-box}
          .mce-key.is-black{background:#0f131a;color:#7c8da6}
          .mce-grid-scroll{overflow:auto;position:relative;background:#1b212c}
          .mce-vzoom{display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:6px 2px;background:#1b212c;border-left:1px solid #323c4e}
          .mce-vzoom input{writing-mode:vertical-lr;direction:rtl;height:140px;cursor:pointer}
          .mce-vel-wrap{height:76px;display:grid;grid-template-columns:122px 1fr 24px;border-top:1px solid #323c4e;background:#131821}
          .mce-vel-lbl{display:flex;align-items:center;padding:0 8px;font-size:10px;color:#94a3b8;border-right:1px solid #323c4e}
          .mce-vel-scroll{overflow:hidden}
          canvas{display:block;touch-action:none}
        </style>
        <div class="mce-win">
          <div class="mce-top">
            <strong id="mceTitle">CUBASE EDITOR</strong>
            <button type="button" id="mceModeKey">Key Editor</button>
            <button type="button" id="mceModeDrum">Drum Map</button>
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
            <button type="button" id="mceZoomHIn">H+</button>
            <button type="button" id="mceZoomHOut">H-</button>
            <button type="button" id="mceDelete">Borrar</button>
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
              <input type="range" id="mceZoomV" min="14" max="34" step="1" value="20" />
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
      this.overlay.querySelector("#mceModeKey").classList.toggle("is-active", this.mode === "key");
      this.overlay.querySelector("#mceModeDrum").classList.toggle("is-active", this.mode === "drum");
      this.overlay.querySelector("#mceChoke").value = this.clip?.chokeMode || "poly";
      this.overlay.querySelector("#mceZoomV").value = String(this.rowH);
      this.overlay.querySelector("#mceChLabel").textContent = `CH${this.clip?.channel ?? ""} · ${this.mode.toUpperCase()}`;
    }

    _bind() {
      const o = this.overlay;
      const gridScroll = o.querySelector("#mceGridScroll");
      const rulerScroll = o.querySelector("#mceRulerScroll");
      const velScroll = o.querySelector("#mceVelScroll");
      const keysEl = o.querySelector("#mceKeys");
      const grid = o.querySelector("#mceGrid");

      gridScroll.addEventListener("scroll", () => {
        rulerScroll.scrollLeft = gridScroll.scrollLeft;
        velScroll.scrollLeft = gridScroll.scrollLeft;
        keysEl.scrollTop = gridScroll.scrollTop;
      });

      o.querySelector("#mceModeKey").addEventListener("click", () => { this.mode = "key"; this._syncControls(); this.render(); });
      o.querySelector("#mceModeDrum").addEventListener("click", () => { this.mode = "drum"; this._syncControls(); this.render(); });
      o.querySelector("#mceSnap").addEventListener("change", (e) => { this.snap = Number(e.target.value); });
      o.querySelector("#mceChoke").addEventListener("change", (e) => {
        if (!this.clip) return;
        this.clip.chokeMode = e.target.value;
        this.onChange(this.clip);
      });
      o.querySelector("#mceZoomHIn").addEventListener("click", () => { this.stepPx = Math.min(60, this.stepPx + 4); this.render(); });
      o.querySelector("#mceZoomHOut").addEventListener("click", () => { this.stepPx = Math.max(14, this.stepPx - 4); this.render(); });
      o.querySelector("#mceZoomV").addEventListener("input", (e) => { this.rowH = Number(e.target.value) || 20; this.render(); });
      o.querySelector("#mceDelete").addEventListener("click", () => {
        if (!this.clip || !this.selectedId) return;
        this.clip.notes = this.clip.notes.filter((n) => n.id !== this.selectedId);
        this.selectedId = null;
        this.render();
        this.onChange(this.clip);
      });
      o.querySelector("#mceClose").addEventListener("click", () => this.close());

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
          this.drag = { mode: "resize", noteId: created.id, startX: (start + duration) * this.stepPx, origStart: start, origDur: duration, origRow: rowIdx };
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
          n.start = this._snapStep(this.drag.origStart + deltaSteps);
          const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / this.rowH)));
          n.note = rows[rowIdx].note;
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
    }

    render(playheadStep = null) {
      if (!this.clip || !this.overlay) return;
      const rows = this._getRows();
      const width = Math.max(640, this.clip.lengthSteps * this.stepPx);
      const height = rows.length * this.rowH;

      const keysEl = this.overlay.querySelector("#mceKeys");
      keysEl.innerHTML = rows.map((r) =>
        `<div class="mce-key ${r.isBlack ? "is-black" : ""}" style="height:${this.rowH}px"><span>${r.label}</span></div>`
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
      vel.height = 76;
      const vctx = vel.getContext("2d");
      vctx.clearRect(0, 0, width, 76);
      for (const n of this.clip.notes) {
        const x = n.start * this.stepPx;
        const bh = Math.max(4, ((n.vel || 100) / 127) * 66);
        vctx.fillStyle = n.id === this.selectedId ? "#60a5fa" : "#475569";
        vctx.fillRect(x, 76 - bh, Math.max(4, Math.min(10, n.duration * this.stepPx)), bh);
      }
    }

    _startLoop() {
      const tick = () => {
        if (!this.overlay?.classList.contains("is-open")) return;
        const step = this.getPlayheadStep?.();
        if (typeof step === "number") this.render(step);
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
  }

  window.MX1CubaseEditor = MX1CubaseEditor;
})();
