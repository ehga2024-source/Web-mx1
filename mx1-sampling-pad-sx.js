(function () {
  "use strict";

  const TOTAL_PADS = 9;
  const DRUM_CHANNELS = new Set([9, 10]);
  const DEFAULT_PAD_NOTES = [36, 38, 42, 40, 39, 46, 45, 47, 56];
  const DEFAULT_PAD_MAP = [
    "s20_kick", "s20_snare", "s20_hh_cl",
    "s20_rim", "s20_clap", "s20_hh_op",
    "s20_tom_lo", "s20_tom_hi", "s20_cowbell"
  ];

  function makeNoise(ctx, durationSec) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  async function buildSPD20StyleGallery(sampleRate) {
    const sr = sampleRate || 44100;
    const presets = [
      {
        id: "s20_kick", name: "S20 KICK PUNCH", dur: 0.42,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const click = ctx.createOscillator();
          const g = ctx.createGain();
          const cg = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(160, 0);
          osc.frequency.exponentialRampToValueAtTime(42, 0.16);
          g.gain.setValueAtTime(0.95, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.4);
          click.type = "triangle";
          click.frequency.setValueAtTime(1400, 0);
          click.frequency.exponentialRampToValueAtTime(120, 0.025);
          cg.gain.setValueAtTime(0.45, 0);
          cg.gain.exponentialRampToValueAtTime(0.001, 0.025);
          osc.connect(g); g.connect(out);
          click.connect(cg); cg.connect(out);
          osc.start(0); osc.stop(0.41);
          click.start(0); click.stop(0.03);
        }
      },
      {
        id: "s20_snare", name: "S20 SNARE DRY", dur: 0.26,
        render: (ctx, out) => {
          const noise = makeNoise(ctx, 0.26);
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass"; bp.frequency.value = 2100; bp.Q.value = 0.9;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.75, 0);
          ng.gain.exponentialRampToValueAtTime(0.001, 0.23);
          noise.connect(bp); bp.connect(ng); ng.connect(out);
          noise.start(0);
          const body = ctx.createOscillator();
          const bg = ctx.createGain();
          body.type = "triangle";
          body.frequency.setValueAtTime(220, 0);
          body.frequency.exponentialRampToValueAtTime(105, 0.08);
          bg.gain.setValueAtTime(0.55, 0);
          bg.gain.exponentialRampToValueAtTime(0.001, 0.09);
          body.connect(bg); bg.connect(out);
          body.start(0); body.stop(0.1);
        }
      },
      {
        id: "s20_hh_cl", name: "S20 HAT CLOSED", dur: 0.11,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.11);
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass"; hp.frequency.value = 7200;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.45, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.075);
          n.connect(hp); hp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_rim", name: "S20 RIMSHOT", dur: 0.12,
        render: (ctx, out) => {
          const o1 = ctx.createOscillator();
          const o2 = ctx.createOscillator();
          const g = ctx.createGain();
          o1.type = "square"; o2.type = "triangle";
          o1.frequency.setValueAtTime(620, 0);
          o1.frequency.exponentialRampToValueAtTime(240, 0.045);
          o2.frequency.setValueAtTime(1250, 0);
          o2.frequency.exponentialRampToValueAtTime(420, 0.035);
          g.gain.setValueAtTime(0.5, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.09);
          o1.connect(g); o2.connect(g); g.connect(out);
          o1.start(0); o2.start(0); o1.stop(0.1); o2.stop(0.1);
        }
      },
      {
        id: "s20_clap", name: "S20 HAND CLAP", dur: 0.24,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.24);
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass"; bp.frequency.value = 1650; bp.Q.value = 1.4;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.01, 0);
          [0, 0.012, 0.024].forEach((t) => {
            g.gain.setValueAtTime(0.7, t);
            g.gain.exponentialRampToValueAtTime(0.08, t + 0.01);
          });
          g.gain.exponentialRampToValueAtTime(0.001, 0.22);
          n.connect(bp); bp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_hh_op", name: "S20 HAT OPEN", dur: 0.42,
        render: (ctx, out) => {
          const n = makeNoise(ctx, 0.42);
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass"; hp.frequency.value = 6000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.42, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.39);
          n.connect(hp); hp.connect(g); g.connect(out);
          n.start(0);
        }
      },
      {
        id: "s20_tom_lo", name: "S20 TOM LOW", dur: 0.34,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(118, 0);
          osc.frequency.exponentialRampToValueAtTime(52, 0.26);
          g.gain.setValueAtTime(0.78, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.32);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.33);
        }
      },
      {
        id: "s20_tom_hi", name: "S20 TOM HIGH", dur: 0.26,
        render: (ctx, out) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(215, 0);
          osc.frequency.exponentialRampToValueAtTime(102, 0.19);
          g.gain.setValueAtTime(0.7, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.24);
          osc.connect(g); g.connect(out);
          osc.start(0); osc.stop(0.25);
        }
      },
      {
        id: "s20_cowbell", name: "S20 COWBELL", dur: 0.24,
        render: (ctx, out) => {
          const o1 = ctx.createOscillator();
          const o2 = ctx.createOscillator();
          const bp = ctx.createBiquadFilter();
          const g = ctx.createGain();
          o1.type = "square"; o2.type = "square";
          o1.frequency.value = 545; o2.frequency.value = 815;
          bp.type = "bandpass"; bp.frequency.value = 720; bp.Q.value = 2.0;
          g.gain.setValueAtTime(0.45, 0);
          g.gain.exponentialRampToValueAtTime(0.001, 0.22);
          o1.connect(bp); o2.connect(bp); bp.connect(g); g.connect(out);
          o1.start(0); o2.start(0); o1.stop(0.23); o2.stop(0.23);
        }
      }
    ];

    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return presets.map((p) => ({ id: p.id, name: p.name, buffer: null }));

    return Promise.all(presets.map(async (p) => {
      const off = new OfflineCtx(1, Math.floor(sr * p.dur), sr);
      p.render(off, off.destination);
      const buffer = await off.startRendering();
      return { id: p.id, name: p.name, buffer };
    }));
  }

  function trimLeadingSilence(ctx, buffer, threshold = 0.005) {
    if (!ctx || !buffer) return buffer;
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    let startOffset = 0;
    for (let i = 0; i < length; i++) {
      let maxSample = 0;
      for (let c = 0; c < channels; c++) {
        const val = Math.abs(buffer.getChannelData(c)[i]);
        if (val > maxSample) maxSample = val;
      }
      if (maxSample > threshold) {
        startOffset = Math.max(0, i - 16);
        break;
      }
    }
    if (startOffset === 0 || startOffset >= length - 100) return buffer;
    const trimmed = ctx.createBuffer(channels, length - startOffset, buffer.sampleRate);
    for (let c = 0; c < channels; c++) {
      trimmed.copyToChannel(buffer.getChannelData(c).subarray(startOffset), c);
    }
    return trimmed;
  }

  class MX1SamplingPadSX {
    constructor(opts = {}) {
      this.audioEngine = opts.audioEngine || null;
      this.onChange = typeof opts.onChange === "function" ? opts.onChange : () => {};
      this.enabled = false;
      this.activeChannel = 10;
      this.currentKit = 1;
      this.selectedPad = 0;
      this.masterVolume = 0.95;
      this.gallery = [];
      this.db = null;
      this._galleryReady = null;
      this._outGain = null;
      this._outCtx = null;

      this.pads = Array.from({ length: TOTAL_PADS }, (_, i) => ({
        index: i,
        note: DEFAULT_PAD_NOTES[i],
        name: `PAD ${i + 1}`,
        sourceType: "gallery",
        sampleId: DEFAULT_PAD_MAP[i],
        buffer: null,
        rawArrayBuffer: null,
        loop: false,
        pitch: 1.0,
        activeSources: []
      }));

      this._initDB();
    }

    isDrumChannel(ch) {
      return DRUM_CHANNELS.has(Number(ch));
    }

    isEnabled(ch = null) {
      if (!this.enabled) return false;
      if (ch === null || ch === undefined) return true;
      return this.isDrumChannel(ch);
    }

    setEnabled(val, ch = 10) {
      this.enabled = Boolean(val);
      if (this.isDrumChannel(ch)) this.activeChannel = Number(ch);
      if (!this.enabled) this.stopAll();
      else this._ensureGallery();
      this.audioEngine?.setDrumSamplerMode?.(this.enabled, this.activeChannel);
      this.onChange();
    }

    setActiveChannel(ch) {
      if (this.isDrumChannel(ch)) this.activeChannel = Number(ch);
    }

    _ensureOutputBus(ctx, destNode) {
      if (!ctx || !destNode) return null;
      if (this._outGain && this._outCtx === ctx) return this._outGain;
      const g = ctx.createGain();
      g.gain.setValueAtTime(this.masterVolume, ctx.currentTime);
      g.connect(destNode);
      this._outGain = g;
      this._outCtx = ctx;
      return g;
    }

    async _ensureGallery() {
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return [];
      if (!this._galleryReady) {
        this._galleryReady = buildSPD20StyleGallery(ctx.sampleRate).then((items) => {
          this.gallery = items;
          this.pads.forEach((pad) => {
            if (pad.sourceType === "gallery" && !pad.buffer) {
              const found = items.find((s) => s.id === pad.sampleId) || items[0];
              if (found) {
                pad.buffer = found.buffer;
                pad.name = found.name;
              }
            }
          });
          return items;
        });
      }
      return this._galleryReady;
    }

    _initDB() {
      if (!window.indexedDB) return;
      const req = indexedDB.open("SamplingPadSX_SPD20Synth_DB", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("pads")) db.createObjectStore("pads", { keyPath: "id" });
      };
      req.onsuccess = async (e) => {
        this.db = e.target.result;
        await this._ensureGallery();
        await this.loadKit(this.currentKit);
      };
    }

    async loadKit(kit) {
      this.currentKit = Number(kit) || 1;
      await this._ensureGallery();
      this.pads.forEach((p, i) => {
        this.stopPad(i);
        const sample = this.gallery.find((s) => s.id === DEFAULT_PAD_MAP[i]) || this.gallery[0];
        p.sourceType = sample ? "gallery" : "empty";
        p.sampleId = sample ? sample.id : null;
        p.name = sample ? sample.name : `PAD ${i + 1}`;
        p.buffer = sample ? sample.buffer : null;
        p.rawArrayBuffer = null;
        p.loop = false;
        p.pitch = 1.0;
      });

      if (this.db && this.audioEngine?.ctx) {
        await new Promise((resolve) => {
          const tx = this.db.transaction("pads", "readonly");
          const req = tx.objectStore("pads").getAll();
          req.onsuccess = async () => {
            const items = (req.result || []).filter((item) => item.kit === this.currentKit);
            for (const item of items) {
              const p = this.pads[item.padIndex];
              if (!p) continue;
              p.loop = Boolean(item.loop);
              p.pitch = Number(item.pitch) || 1.0;
              p.sourceType = item.sourceType || "gallery";
              p.sampleId = item.sampleId || null;
              if (item.sourceType === "custom" && item.rawArrayBuffer) {
                try {
                  const dec = await this.audioEngine.ctx.decodeAudioData(item.rawArrayBuffer.slice(0));
                  p.buffer = trimLeadingSilence(this.audioEngine.ctx, dec);
                  p.name = item.name;
                  p.rawArrayBuffer = item.rawArrayBuffer;
                } catch (_) {}
              } else if (item.sourceType === "gallery") {
                const s = this.gallery.find((x) => x.id === item.sampleId);
                if (s) { p.buffer = s.buffer; p.name = s.name; }
              }
            }
            resolve();
          };
          req.onerror = () => resolve();
        });
      }
      this.onChange();
    }

    _savePad(pad) {
      if (!this.db) return;
      const tx = this.db.transaction("pads", "readwrite");
      tx.objectStore("pads").put({
        id: `${this.currentKit}-${pad.index}`,
        kit: this.currentKit,
        padIndex: pad.index,
        name: pad.name,
        sourceType: pad.sourceType,
        sampleId: pad.sampleId,
        rawArrayBuffer: pad.sourceType === "custom" ? pad.rawArrayBuffer : null,
        loop: pad.loop,
        pitch: pad.pitch
      });
    }

    async applyGallerySample(padIdx, sampleId) {
      await this._ensureGallery();
      const sample = this.gallery.find((s) => s.id === sampleId) || this.gallery[0];
      if (!sample) return;
      const pad = this.pads[padIdx];
      this.stopPad(padIdx);
      pad.sourceType = "gallery";
      pad.sampleId = sample.id;
      pad.name = sample.name;
      pad.buffer = sample.buffer;
      pad.rawArrayBuffer = null;
      this._savePad(pad);
      this.onChange();
    }

    async loadCustomWavToPad(padIdx, file) {
      if (!file) return false;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return false;
      const ab = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      const clean = trimLeadingSilence(ctx, decoded);
      const pad = this.pads[padIdx];
      this.stopPad(padIdx);
      pad.sourceType = "custom";
      pad.name = file.name.replace(/\.[^/.]+$/, "").toUpperCase();
      pad.buffer = clean;
      pad.rawArrayBuffer = ab;
      this._savePad(pad);
      this.onChange();
      return true;
    }

    stopPad(idx) {
      const pad = this.pads[idx];
      if (!pad) return;
      pad.activeSources.forEach((s) => { try { s.stop(); } catch (_) {} });
      pad.activeSources = [];
    }

    stopAll() {
      this.pads.forEach((_, i) => this.stopPad(i));
    }

    triggerPad(idx, velocity = 110, destNode = null) {
      const pad = this.pads[idx];
      if (!pad || !pad.buffer) return false;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return false;

      if (pad.loop && pad.activeSources.length > 0) {
        this.stopPad(idx);
        return true;
      }

      const targetDest = destNode || this.audioEngine?.drumsGain || this.audioEngine?.masterGain || ctx.destination;
      const bus = this._ensureOutputBus(ctx, targetDest);
      const src = ctx.createBufferSource();
      src.buffer = pad.buffer;
      src.loop = Boolean(pad.loop);
      src.playbackRate.value = Number(pad.pitch) || 1.0;

      const velGain = ctx.createGain();
      velGain.gain.value = Math.max(0.02, Math.min(1.25, (Number(velocity) || 110) / 127));

      src.connect(velGain);
      velGain.connect(bus);
      src.start(0);
      pad.activeSources.push(src);
      src.onended = () => {
        pad.activeSources = pad.activeSources.filter((x) => x !== src);
      };
      return true;
    }

    playDrumNote(note, velocity = 100, channel = 10, destNode = null) {
      if (!this.isEnabled(channel)) return false;
      const n = Number(note);
      const idx = DEFAULT_PAD_NOTES.indexOf(n);
      const padIdx = idx >= 0 ? idx : this.selectedPad;
      return this.triggerPad(padIdx, velocity, destNode);
    }

    renderHtml() {
      const pad = this.pads[this.selectedPad] || this.pads[0];
      return `
        <div class="sx-plugin-box" id="mx1SamplingPadSX">
          <div class="sx-plugin-top">
            <strong>SAMPLING PAD SX</strong>
            <span>CH${this.activeChannel} • KIT ${String(this.currentKit).padStart(2, "0")}</span>
            <div class="sx-row">
              <button type="button" class="sc-btn sc-small" data-sx-action="kit-down">KIT-</button>
              <button type="button" class="sc-btn sc-small" data-sx-action="kit-up">KIT+</button>
              <button type="button" class="sc-btn sc-small is-mx1" data-sx-action="load-wav">LOAD WAV</button>
              <button type="button" class="sc-btn sc-small" data-sx-action="loop">${pad.loop ? "LOOP ON" : "LOOP"}</button>
              <button type="button" class="sc-btn sc-small is-danger" data-sx-action="stop">STOP</button>
            </div>
          </div>
          <div class="sx-pads-grid">
            ${this.pads.map((p) => `
              <button type="button" class="sx-pad ${p.index === this.selectedPad ? "is-selected" : ""} ${p.buffer ? "is-loaded" : ""}" data-sx-pad="${p.index}">
                <span class="sx-pad-num">0${p.index + 1} (${p.note})</span>
                <span class="sx-pad-name">${p.name}</span>
              </button>
            `).join("")}
          </div>
          <div class="sx-controls-bar">
            <label class="sc-inline-label">SND
              <select class="sc-select" id="sxGallerySelect">
                ${this.gallery.map((g) => `<option value="${g.id}" ${g.id === pad.sampleId ? "selected" : ""}>${g.name}</option>`).join("")}
              </select>
            </label>
            <label class="sc-inline-label">PITCH <input type="range" id="sxPitchRange" min="0.5" max="1.5" step="0.01" value="${pad.pitch}" /></label>
            <label class="sc-inline-label">VOL <input type="range" id="sxVolRange" min="0" max="1.2" step="0.01" value="${this.masterVolume}" /></label>
          </div>
        </div>
      `;
    }

    bindEvents(container, onAfterRender) {
      if (!container) return;
      this._ensureGallery().then(() => {
        const sel = container.querySelector("#sxGallerySelect");
        if (sel && this.gallery.length && sel.options.length !== this.gallery.length) {
          const curId = this.pads[this.selectedPad]?.sampleId;
          sel.innerHTML = this.gallery.map((g) => `<option value="${g.id}" ${g.id === curId ? "selected" : ""}>${g.name}</option>`).join("");
        }
      });

      container.querySelectorAll("[data-sx-pad]").forEach((btn) => {
        btn.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          const idx = Number(btn.getAttribute("data-sx-pad"));
          this.selectedPad = idx;
          this.triggerPad(idx, 118, this.audioEngine?.drumsGain);
          btn.classList.add("is-hit");
          setTimeout(() => btn.classList.remove("is-hit"), 90);
          if (typeof onAfterRender === "function") onAfterRender();
        });
      });

      container.querySelector("[data-sx-action='kit-down']")?.addEventListener("click", async () => {
        await this.loadKit(this.currentKit <= 1 ? 10 : this.currentKit - 1);
        if (typeof onAfterRender === "function") onAfterRender();
      });

      container.querySelector("[data-sx-action='kit-up']")?.addEventListener("click", async () => {
        await this.loadKit(this.currentKit >= 10 ? 1 : this.currentKit + 1);
        if (typeof onAfterRender === "function") onAfterRender();
      });

      container.querySelector("[data-sx-action='loop']")?.addEventListener("click", () => {
        const pad = this.pads[this.selectedPad];
        pad.loop = !pad.loop;
        this._savePad(pad);
        if (typeof onAfterRender === "function") onAfterRender();
      });

      container.querySelector("[data-sx-action='stop']")?.addEventListener("click", () => {
        this.stopAll();
      });

      container.querySelector("[data-sx-action='load-wav']")?.addEventListener("click", () => {
        let inp = document.getElementById("sxPluginFileInput");
        if (!inp) {
          inp = document.createElement("input");
          inp.type = "file";
          inp.id = "sxPluginFileInput";
          inp.accept = "audio/*,.wav,.mp3,.m4a,.ogg,.flac";
          inp.className = "sc-file-input-offscreen";
          document.body.appendChild(inp);
        }
        inp.onchange = async (ev) => {
          const f = ev.target.files?.[0];
          if (f) {
            await this.loadCustomWavToPad(this.selectedPad, f);
            if (typeof onAfterRender === "function") onAfterRender();
          }
          inp.value = "";
        };
        inp.click();
      });

      container.querySelector("#sxGallerySelect")?.addEventListener("change", async (e) => {
        await this.applyGallerySample(this.selectedPad, e.target.value);
        this.triggerPad(this.selectedPad, 115, this.audioEngine?.drumsGain);
        if (typeof onAfterRender === "function") onAfterRender();
      });

      container.querySelector("#sxPitchRange")?.addEventListener("input", (e) => {
        const pad = this.pads[this.selectedPad];
        pad.pitch = Number(e.target.value) || 1.0;
        this._savePad(pad);
      });

      container.querySelector("#sxVolRange")?.addEventListener("input", (e) => {
        this.masterVolume = Number(e.target.value) || 0;
        if (this._outGain && this.audioEngine?.ctx) {
          this._outGain.gain.setValueAtTime(this.masterVolume, this.audioEngine.ctx.currentTime);
        }
      });
    }
  }

  window.MX1SamplingPadSX = MX1SamplingPadSX;
})();
