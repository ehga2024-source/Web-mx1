(function () {
  "use strict";

  function getActiveChannel() {
    const creator = window.mx1StyleCreatorRunner?.creator;
    return Number(creator?.activeChannel ?? creator?.selectedChannel ?? 11) || 11;
  }

  function getClipForChannel(ch) {
    const creator = window.mx1StyleCreatorRunner?.creator;
    if (!creator) return null;
    creator.midiClips = creator.midiClips || {};
    return creator.midiClips[ch] || null;
  }

  function ensureEditor() {
    if (window.__mx1CubaseEditor) return window.__mx1CubaseEditor;
    if (typeof window.MX1CubaseEditor !== "function") return null;

    window.__mx1CubaseEditor = new window.MX1CubaseEditor({
      getPlayheadStep: () => window.mx1StyleCreatorRunner?.creator?.activeStep ?? null,
      onChange: (clip) => {
        const creator = window.mx1StyleCreatorRunner?.creator;
        if (!creator) return;
        creator.midiClips = creator.midiClips || {};
        creator.midiClips[clip.channel] = clip;
        creator._persistNow?.();
      }
    });
    return window.__mx1CubaseEditor;
  }

  window.openMX1CubaseEditor = function (channel) {
    const ed = ensureEditor();
    if (!ed) return false;
    const ch = Number(channel || getActiveChannel()) || 11;
    ed.open(getClipForChannel(ch), { channel: ch, lengthSteps: 32 });
    return true;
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
      "cursor:pointer"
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
