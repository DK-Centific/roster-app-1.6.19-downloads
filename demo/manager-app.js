/**
 * Full-page Manager tab bootstrap.
 * External file on purpose: Chrome MV3 extension pages block inline scripts,
 * so the old inline boot in manager-app.html never called activate() and Screen B
 * opened with no team hours. manager-popup.js also boots this surface itself.
 */
(function (global) {
  global.RosterPopupSetView = function RosterPopupSetView(name) {
    if (name === "manager-b" || name === "b") {
      global.RosterManagerPopup?.showScreen?.("b");
      return;
    }
    if (name === "manager-c" || name === "c") {
      global.RosterManagerPopup?.showScreen?.("c");
      return;
    }
    if (name === "manager-meta" || name === "meta") {
      global.RosterManagerPopup?.showScreen?.("meta");
      return;
    }
    try {
      global.window?.close?.();
    } catch (_) {
      /* ignore */
    }
  };

  function screenFromLocation() {
    const params = new URLSearchParams(global.location?.search || "");
    const view = String(params.get("view") || "b").toLowerCase();
    if (view === "c" || view === "manager-c") return "c";
    if (view === "meta" || view === "manager-meta") return "meta";
    return "b";
  }

  function boot() {
    const doc = global.document;
    if (doc?.documentElement) doc.documentElement.dataset.surface = "manager-app";
    if (doc?.body) doc.body.dataset.surface = "manager-app";
    const screen = screenFromLocation();
    global.RosterManagerPopup?.activate?.(screen);
    if (doc?.body) {
      doc.body.dataset.view =
        screen === "c" ? "manager-c" : screen === "meta" ? "manager-meta" : "manager-b";
      if (doc.documentElement) doc.documentElement.dataset.view = doc.body.dataset.view;
    }
  }

  const doc = global.document;
  if (doc?.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", boot);
  } else if (doc) {
    boot();
  }

  if (global.chrome?.runtime?.onMessage) {
    global.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type !== "ROSTER_MANAGER_ACTIVATE") return undefined;
      const screen =
        message.screen === "c" || message.screen === "manager-c"
          ? "c"
          : message.screen === "meta" || message.screen === "manager-meta"
            ? "meta"
            : "b";
      global.RosterManagerPopup?.activate?.(screen);
      if (global.document?.body) {
        global.document.body.dataset.view =
          screen === "c" ? "manager-c" : screen === "meta" ? "manager-meta" : "manager-b";
      }
      sendResponse?.({ ok: true, screen });
      return true;
    });
  }
})(globalThis);
