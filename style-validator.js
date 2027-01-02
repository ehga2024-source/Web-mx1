(function () {
  "use strict";

  const MX1_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const MX1_SF2_CHANNELS = [11, 12, 13, 14, 15, 16];
  const SX_DRUM_CHANNELS = new Set([9, 10]);
  const SX_DEFAULT_NOTES = [36, 38, 42, 40, 39, 46, 45, 47, 56, 37, 51, 49];
  const SX_DEFAULT_MAP = [
    "s20_kick", "s20_snare", "s20_hh_cl",
    "s20_rim", "s20_clap", "s20_hh_op",
    "s20_tom_lo", "s20_tom_hi", "s20_cowbell",
    "s20_conga", "s20_timbale", "s20_crash"
  ];

  const DEFAULT_SECTION_BARS = Object.freeze({
    "INTRO A": 2,
    "MAIN A": 2,
    "MAIN B": 2,
    "FILL A": 1,
    "BREAK": 1,
    "ENDING A": 2
  });

  const DEFAULT_PROGRAMS = Object.freeze({
    10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65
  });

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function sanitizePadLabel(raw, padNum) {
    const clean = String(raw ?? "").trim().slice(0, 24);
    return clean || `PAD ${padNum}`;
  }

  function normalizeStepEvent(raw) {
    const isObj = raw && typeof raw === "object";
    const note = Number(isObj ? raw.note : raw);
    if (!Number.isFinite(note)) return null;
    return {
      note: clampNum(Math.round(note), 0, 127, 60),
      vel: clampNum(Math.round(Number(isObj ? (raw.vel ?? raw.velocity ?? 100) : 100)), 1, 127, 100),
      gateSteps: clampNum(Number(isObj ? (raw.gateSteps ?? raw.gate ?? 1) : 1), 0.25, 32, 1)
    };
  }

  function normalizePatterns(rawPatterns, sectionBars) {
    const src = rawPatterns && typeof rawPatterns === "object" ? rawPatterns : {};
    const out = {};

    MX1_SECTIONS.forEach((sec) => {
      const bars = clampNum(sectionBars[sec], 1, 8, DEFAULT_SECTION_BARS[sec]);
      const totalSteps = bars * 16;
      const srcSec = src[sec] && typeof src[sec] === "object" ? src[sec] : {};
      const secObj = {};

      MX1_CHANNELS.forEach((ch) => {
        const rawArr = srcSec[ch] ?? srcSec[String(ch)];
        const arr = Array.isArray(rawArr) ? rawArr : [];
        secObj[ch] = Array.from({ length: totalSteps }, (_, idx) =>
          Array.isArray(arr[idx]) ? arr[idx].map(normalizeStepEvent).filter(Boolean) : []
        );
      });

      out[sec] = secObj;
    });

    return out;
  }

  function normalizeChannelMap(rawMap, fallbackFn) {
    const src = rawMap && typeof rawMap === "object" ? rawMap : {};
    const out = {};
    MX1_CHANNELS.forEach((ch) => {
      const val = src[ch] !== undefined ? src[ch] : src[String(ch)];
      out[ch] = fallbackFn(ch, val);
    });
    return out;
  }

  function normalizeSf2Map(rawMap) {
    const src = rawMap && typeof rawMap === "object" ? rawMap : {};
    const out = {};
    MX1_SF2_CHANNELS.forEach((ch) => {
      const raw = src[ch] !== undefined ? src[ch] : src[String(ch)];
      if (!raw || typeof raw !== "object") {
        out[ch] = null;
        return;
      }
      const name = String(raw.name || "").trim();
      const hash = raw.hash ? String(raw.hash) : null;
      if (!name && !hash) {
        out[ch] = null;
        return;
      }
      out[ch] = {
        name: name || `ch${ch}.sf2`,
        mime: raw.mime ? String(raw.mime) : "application/x-soundfont",
        hash,
        size: clampNum(raw.size, 0, Number.MAX_SAFE_INTEGER, 0),
        scope: raw.scope ? String(raw.scope) : null,
        loadedAt: typeof raw.loadedAt === "string" ? raw.loadedAt : null
      };
    });
    return out;
  }

  function normalizeSamplingPadSx(rawSx) {
    const src = rawSx && typeof rawSx === "object" ? rawSx : {};
    const incoming = Array.isArray(src.pads) ? src.pads : [];
    const baseState = window.MX1SxBridge?.normalizeState
      ? window.MX1SxBridge.normalizeState(src)
      : null;

    const pads = SX_DEFAULT_NOTES.map((defNote, idx) => {
      const item = incoming[idx] && typeof incoming[idx] === "object" ? incoming[idx] : {};
      const basePad = baseState?.pads?.[idx] || {};
      const ch = SX_DRUM_CHANNELS.has(Number(item.channel)) ? Number(item.channel) : 10;
      const label = sanitizePadLabel(item.label ?? item.name ?? item.customLabel, idx + 1);
      const hash = item.hash || item.params?.hash || basePad.hash || null;
      const pitchSemitones = item.pitchSemitones !== undefined
        ? clampNum(Math.round(Number(item.pitchSemitones)), -12, 12, 0)
        : clampNum(Math.round(Math.log2(clampNum(item.pitch, 0.5, 2.0, 1.0)) * 12), -12, 12, 0);

      return {
        ...basePad,
        pad: idx + 1,
        padIndex: idx + 1,
        channel: ch,
        note: clampNum(Math.round(Number(item.note ?? defNote)), 0, 127, defNote),
        mini: idx >= 9,
        label,
        customLabel: sanitizePadLabel(item.customLabel ?? label, idx + 1),
        volume: clampNum(item.volume, 0, 1.5, 1.0),
        loop: Boolean(item.loop),
        loaded: Boolean(item.loaded || hash || basePad.loaded),
        hasSample: Boolean(item.hasSample || hash || basePad.hasSample),
        hash,
        mime: item.mime || basePad.mime || "audio/wav",
        params: item.params && typeof item.params === "object" ? item.params : (basePad.params || null),
        fileName: String(item.fileName || item.name || basePad.fileName || ""),
        sampleId: item.sampleId ? String(item.sampleId) : (basePad.sampleId || SX_DEFAULT_MAP[idx]),
        sourceType: item.sourceType === "custom" ? "custom" : (item.sourceType === "empty" ? "empty" : "gallery"),
        pitchSemitones,
        pitch: Math.pow(2, pitchSemitones / 12)
      };
    });

    return {
      ...(baseState || {}),
      enabled: src.enabled !== undefined ? Boolean(src.enabled) : false,
      activeChannel: SX_DRUM_CHANNELS.has(Number(src.activeChannel)) ? Number(src.activeChannel) : 10,
      currentKit: clampNum(Math.round(Number(src.currentKit ?? baseState?.currentKit ?? 1)), 1, 20, 1),
      pads
    };
  }

  function validateAndMigrateStyle(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "El estilo debe ser un objeto JSON válido." };
    }

    const srcRoot = data.style && typeof data.style === "object" && !Array.isArray(data.style)
      ? data.style
      : data;

    const rawFormat = String(srcRoot.format || "");
    const isMx1 = rawFormat === "mx1-style-v1";
    const isLegacyFlat = !rawFormat && Boolean(srcRoot.patterns || srcRoot.styleName || srcRoot.meta);

    if (!isMx1 && !isLegacyFlat) {
      return {
        ok: false,
        error: `Formato no soportado: "${rawFormat || "desconocido"}". Se esperaba "mx1-style-v1".`
      };
    }

    const metaSrc = srcRoot.meta && typeof srcRoot.meta === "object" ? srcRoot.meta : srcRoot;
    const arrSrc = srcRoot.arrangement && typeof srcRoot.arrangement === "object" ? srcRoot.arrangement : srcRoot;
    const mixerSrc = srcRoot.mixer && typeof srcRoot.mixer === "object" ? srcRoot.mixer : srcRoot;

    const sectionBars = {};
    MX1_SECTIONS.forEach((sec) => {
      sectionBars[sec] = clampNum(
        arrSrc.sectionBars?.[sec] ?? srcRoot.sectionBars?.[sec],
        1,
        8,
        DEFAULT_SECTION_BARS[sec]
      );
    });

    const channelPrograms = normalizeChannelMap(
      mixerSrc.channelPrograms ?? srcRoot.channelPrograms,
      (ch, v) => clampNum(Math.round(Number(v)), 0, 127, DEFAULT_PROGRAMS[ch])
    );

    const channelBanks = normalizeChannelMap(
      mixerSrc.channelBanks ?? srcRoot.channelBanks,
      (_ch, v) => clampNum(Math.round(Number(v)), 0, 16383, 0)
    );

    const channelEditConfig = normalizeChannelMap(
      mixerSrc.channelEditConfig ?? srcRoot.channelEditConfig,
      (_ch, cfg) => ({
        volume: clampNum(cfg?.volume, 0, 1.5, 0.95),
        pan: clampNum(cfg?.pan, -1, 1, 0),
        octaveShift: clampNum(Math.round(Number(cfg?.octaveShift ?? 0)), -2, 2, 0)
      })
    );

    const channelRules = normalizeChannelMap(
      mixerSrc.channelRules ?? srcRoot.channelRules,
      (ch, r) => ({
        ntr: ["root", "melody", "fixed"].includes(r?.ntr) ? r.ntr : (ch >= 15 ? "melody" : "root"),
        ntt: ["chord", "melody", "bypass"].includes(r?.ntt) ? r.ntt : (ch >= 15 ? "melody" : "chord"),
        followSlashBass: r?.followSlashBass !== undefined ? Boolean(r.followSlashBass) : ch === 11,
        keepOctaveWindow: r?.keepOctaveWindow !== undefined ? Boolean(r.keepOctaveWindow) : true
      })
    );

    const channelFx = normalizeChannelMap(
      mixerSrc.channelFx ?? srcRoot.channelFx,
      (_ch, fx) => ({
        volume: clampNum(fx?.volume, 0, 1.5, 1.0),
        attack: clampNum(fx?.attack, 0, 0.5, 0.005),
        release: clampNum(fx?.release, 0.01, 1.5, 0.14),
        cutTail: Boolean(fx?.cutTail),
        chorus: clampNum(fx?.chorus, 0, 1, 0.0),
        comp: clampNum(fx?.comp, 0, 1, 0.45),
        eq: clampNum(fx?.eq, -12, 12, 0),
        delay: clampNum(fx?.delay, 0, 1, 0.0),
        delayTime: clampNum(fx?.delayTime, 0.05, 0.9, 0.28),
        delayFeedback: clampNum(fx?.delayFeedback, 0, 0.85, 0.35),
        echo: clampNum(fx?.echo, 0, 1, 0.0),
        reverb: clampNum(fx?.reverb, 0, 1, 0.0)
      })
    );

    const rawDrumVols = mixerSrc.drumNoteVolumes ?? srcRoot.drumNoteVolumes;
    const drumNoteVolumes = {};
    if (rawDrumVols && typeof rawDrumVols === "object") {
      Object.entries(rawDrumVols).forEach(([note, vol]) => {
        const n = Number(note);
        if (Number.isFinite(n)) drumNoteVolumes[n] = clampNum(vol, 0, 1.5, 1.0);
      });
    }

    const toChannelIdSet = (arr) =>
      Array.from(new Set((Array.isArray(arr) ? arr : []).map(Number).filter((n) => MX1_CHANNELS.includes(n))));

    const rawSx = mixerSrc.samplingPadSX
      ?? data.creatorState?.samplingPadSX
      ?? srcRoot.creatorState?.samplingPadSX
      ?? srcRoot.samplingPadSX
      ?? null;
    const samplingPadSX = normalizeSamplingPadSx(rawSx);

    samplingPadSX.pads.forEach((p) => {
      if (SX_DRUM_CHANNELS.has(p.channel) && drumNoteVolumes[p.note] === undefined) {
        drumNoteVolumes[p.note] = p.volume;
      }
    });

    const channelSf2 = normalizeSf2Map(mixerSrc.channelSf2 ?? srcRoot.channelSf2);

    if (Array.isArray(data.sf2Mappings)) {
      data.sf2Mappings.forEach((m) => {
        const ch = Number(m?.channel);
        if (!MX1_SF2_CHANNELS.includes(ch) || channelSf2[ch]) return;
        if (m?.hash || m?.name) {
          channelSf2[ch] = {
            name: m.name || `ch${ch}.sf2`,
            mime: m.mime || "application/x-soundfont",
            hash: m.hash || null,
            size: clampNum(m.size, 0, Number.MAX_SAFE_INTEGER, 0),
            scope: data.pack?.packId || metaSrc.activePackId || null,
            loadedAt: m.meta?.loadedAt || null
          };
        }
      });
    }

    const style = {
      format: "mx1-style-v1",
      exportedAt: typeof srcRoot.exportedAt === "string" ? srcRoot.exportedAt : new Date().toISOString(),
      meta: {
        styleName: String(metaSrc.styleName || "Untitled MX1 Style").trim() || "Untitled MX1 Style",
        tempo: clampNum(metaSrc.tempo, 40, 280, 120),
        timeSignature: String(metaSrc.timeSignature || "4/4"),
        currentSection: MX1_SECTIONS.includes(metaSrc.currentSection) ? metaSrc.currentSection : "MAIN A",
        currentChord: String(metaSrc.currentChord || "C").trim() || "C",
        activePresetId: metaSrc.activePresetId || null,
        activePackId: metaSrc.activePackId || srcRoot.activePackId || data.pack?.packId || null
      },
      arrangement: { sectionBars },
      mixer: {
        channelPrograms,
        channelBanks,
        channelEditConfig,
        channelRules,
        channelFx,
        channelSf2,
        drumNoteVolumes,
        mutedChannels: toChannelIdSet(mixerSrc.mutedChannels ?? srcRoot.mutedChannels),
        soloChannels: toChannelIdSet(mixerSrc.soloChannels ?? srcRoot.soloChannels),
        samplingPadSX
      },
      patterns: normalizePatterns(srcRoot.patterns, sectionBars)
    };

    const mediaManifest = {
      wavCount: Array.isArray(data.wavMappings) ? data.wavMappings.length : 0,
      sf2Count: Array.isArray(data.sf2Mappings) ? data.sf2Mappings.length : 0,
      sampleCount: data.samples && typeof data.samples === "object" ? Object.keys(data.samples).length : 0,
      hasLoop: Boolean(data.loopAsset?.base64)
    };

    return {
      ok: true,
      style,
      mediaManifest,
      migratedFrom: isLegacyFlat ? "legacy-snapshot" : null
    };
  }

  window.validateAndMigrateStyle = validateAndMigrateStyle;
})();
