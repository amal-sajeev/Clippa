// Sony Vegas–style Floating Native Pop-Out Window Manager
// Moves live Studio panels into real separate OS windows (via WebView2 NewWindowRequested)
// with zero state duplication, full theme/tooltip/hotkey sync, and instant 1-click Dock Back.

import { initTooltipSystem } from "./inspector.js";

export const SVG_POPOUT =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14L21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';

export const SVG_DOCK =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 15H3v6"/><path d="M14 10L3 21"/><rect x="11" y="3" width="10" height="10" rx="2"/></svg>';

const PANEL_SPECS = {
  track_motion: {
    title: "Track Motion — ClippaClippa v2",
    width: 1040,
    height: 520,
    hideOnWindowClose: true,
  },
  scopes: {
    title: "Video Scopes — ClippaClippa v2",
    width: 640,
    height: 320,
    hideOnWindowClose: true,
  },
  source: {
    title: "Source Trimmer — ClippaClippa v2",
    width: 680,
    height: 520,
    hideOnWindowClose: true,
  },
  multicam: {
    title: "Multicam Viewer — ClippaClippa v2",
    width: 880,
    height: 560,
    hideOnWindowClose: true,
  },
  inspector: {
    title: "Inspector — ClippaClippa v2",
    width: 420,
    height: 760,
    hideOnWindowClose: false,
  },
  library: {
    title: "Library — ClippaClippa v2",
    width: 420,
    height: 740,
    hideOnWindowClose: false,
  },
  transcribe: {
    title: "Transcribe Studio — ClippaClippa v2",
    width: 590,
    height: 720,
    hideOnWindowClose: true,
  },
};

export class PopoutManager {
  constructor(app) {
    this.app = app;
    this.entries = new Map(); // panelId -> { win, el, anchor, spec, mounted, docked }
    this.pending = new Map(); // panelId -> { el, anchor, spec, onMounted }

    window.__clippaPopoutReady = (panelId, popWin) => {
      this._handleReady(panelId, popWin);
    };

    window.addEventListener("beforeunload", () => this.closeAll());
  }

  getPanelElement(panelId) {
    switch (panelId) {
      case "track_motion": return this.app.tmDrawer;
      case "scopes": return this.app.scopesEl;
      case "source": return this.app.sourcePaneEl;
      case "multicam": return this.app.multicamEl;
      case "inspector": return this.app.dockRightEl;
      case "library": return this.app.dockLeftEl;
      case "transcribe": return this.app.transcribePanelEl;
      default: return null;
    }
  }

  isPoppedOut(panelId) {
    const e = this.entries.get(panelId);
    if (e && e.win && !e.win.closed && !e.docked) return true;
    const p = this.pending.get(panelId);
    if (p && p.win && !p.win.closed) return true;
    return false;
  }

  hasAnyPoppedOut() {
    for (const id of Object.keys(PANEL_SPECS)) {
      if (this.isPoppedOut(id)) return true;
    }
    return false;
  }

  focus(panelId) {
    const e = this.entries.get(panelId) || this.pending.get(panelId);
    if (e?.win && !e.win.closed) {
      try { e.win.focus(); } catch {}
      return true;
    }
    return false;
  }

  togglePopOut(panelId) {
    if (this.isPoppedOut(panelId)) {
      this.dockBack(panelId, { keepOpen: true });
      return false;
    }
    return this.popOut(panelId);
  }

  popOut(panelId, opts = {}) {
    const spec = PANEL_SPECS[panelId];
    const el = this.getPanelElement(panelId);
    if (!spec || !el) return false;

    if (this.isPoppedOut(panelId)) {
      this.focus(panelId);
      return true;
    }

    // Ensure panel data/mount is active before moving
    if (panelId === "track_motion") {
      this.app.tmOpen = true;
      this.app.tmDrawer.hidden = false;
      this.app.splitTm.hidden = true;
      document.body.classList.remove("tm-open");
      document.getElementById("btn-toggle-tm")?.classList.add("active");
    } else if (panelId === "scopes") {
      this.app.showScopes = true;
      this.app.scopesEl.hidden = false;
      document.getElementById("btn-toggle-scopes")?.classList.add("active");
    } else if (panelId === "source") {
      if (!this.app.showSourceMonitor) {
        this.app.showSourceMonitor = true;
        this.app.sourcePaneEl.hidden = false;
        this.app.sourceTrimmer.mount(this.app.sourcePaneEl);
      }
      document.getElementById("btn-toggle-source")?.classList.add("active");
    } else if (panelId === "multicam") {
      if (!this.app.showMulticam) {
        this.app.showMulticam = true;
        this.app.multicamEl.hidden = false;
        this.app.multicamPanel.mount(this.app.multicamEl);
      }
      document.getElementById("btn-toggle-multicam")?.classList.add("active");
    } else if (panelId === "transcribe") {
      if (this.app.dlgWhisperEl?.open) this.app.dlgWhisperEl.close();
      document.getElementById("btn-whisper")?.classList.add("active");
    }

    // Create anchor right where the live DOM element currently lives
    const anchor = document.createComment(`popout-anchor:${panelId}`);
    if (el.parentNode) {
      el.parentNode.insertBefore(anchor, el);
    }

    const features = `width=${spec.width},height=${spec.height},resizable=yes,scrollbars=no`;
    const popWin = window.open(`/popout.html?panel=${encodeURIComponent(panelId)}`, `clippa_popout_${panelId}`, features);

    if (!popWin) {
      // Fallback cleanly if popup blocker blocked window.open() in an external browser
      anchor.remove();
      if (panelId === "track_motion") {
        this.app.toggleTrackMotionDrawer(true, { forceDocked: true });
      } else if (panelId === "transcribe" && this.app.dlgWhisperEl && !this.app.dlgWhisperEl.open) {
        this.app.dlgWhisperEl.showModal();
      }
      this.app.setStatus("Popup blocked — opened docked inline instead", "info");
      return false;
    }

    this.pending.set(panelId, {
      win: popWin,
      el,
      anchor,
      spec,
      onMounted: opts.onMounted || null,
    });

    // If popout already finished loading synchronously in same tick
    try {
      if (popWin.document && popWin.document.getElementById("popout-root")) {
        this._handleReady(panelId, popWin);
      }
    } catch {}

    return true;
  }

  _handleReady(panelId, popWin) {
    const pend = this.pending.get(panelId);
    if (!pend) return;
    this.pending.delete(panelId);

    const { el, anchor, spec, onMounted } = pend;
    const pDoc = popWin.document;
    const root = pDoc.getElementById("popout-root");
    if (!root) return;

    // Sync title, theme, and any dynamically injected <style> tags (e.g. vod_tools.js)
    pDoc.title = spec.title;
    pDoc.documentElement.dataset.theme = this.app.theme || "amoled";
    document.head.querySelectorAll("style").forEach((st) => {
      if (st.id && pDoc.getElementById(st.id)) return;
      pDoc.head.appendChild(st.cloneNode(true));
    });

    // Move live DOM element into the separate OS window (preserves all listeners & state!)
    el.hidden = false;
    el.classList.remove("collapsed");
    el.classList.add("is-popped-out", `popout-panel-${panelId}`);
    root.appendChild(el);

    // Hide corresponding docked splitter in main window so the main preview expands seamlessly
    if (panelId === "library" && this.app.splitLeftEl) this.app.splitLeftEl.hidden = true;
    if (panelId === "inspector" && this.app.splitRightEl) this.app.splitRightEl.hidden = true;
    if (panelId === "track_motion" && this.app.splitTm) this.app.splitTm.hidden = true;

    const entry = { win: popWin, el, anchor, spec, docked: false };
    this.entries.set(panelId, entry);

    // Wire tooltips inside the popped-out window
    initTooltipSystem(pDoc);

    // Forward Studio transport & editing shortcuts (Space, J/K/L, S, Ctrl+Z/Y, etc.) from pop-out to main window
    popWin.addEventListener("keydown", (ev) => {
      const tag = (ev.target?.tagName || "").toLowerCase();
      const isEditable = tag === "input" || tag === "textarea" || tag === "select" || ev.target?.isContentEditable;
      const isModUndoRedo = (ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === "z" || ev.key.toLowerCase() === "y" || ev.key.toLowerCase() === "s");
      if (isEditable && !isModUndoRedo) return;
      if (ev.key === "Escape" && !isEditable) return;
      const fwd = new KeyboardEvent("keydown", {
        key: ev.key,
        code: ev.code,
        ctrlKey: ev.ctrlKey,
        shiftKey: ev.shiftKey,
        altKey: ev.altKey,
        metaKey: ev.metaKey,
        repeat: ev.repeat,
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(fwd);
      if (fwd.defaultPrevented) ev.preventDefault();
    });

    // Safe close hook called by Win32 WM_CLOSE (via ExecuteScript) AND standard browser beforeunload/pagehide
    const onPopClose = () => {
      this.dockBack(panelId, {
        fromWindowClose: true,
        keepOpen: !spec.hideOnWindowClose,
      });
    };
    popWin.__clippaPrepareClose = onPopClose;
    popWin.addEventListener("beforeunload", onPopClose);
    popWin.addEventListener("pagehide", onPopClose);

    this.refreshPopoutButtons();

    // Panel-specific post-mount redraws
    if (panelId === "track_motion") {
      this.app.motionPanel.renderIntoDrawer(this.app.tmDrawer);
    } else if (panelId === "scopes") {
      this.app.preview.resizeScopesCanvas?.();
      this.app.preview.updateScopes(true);
    } else if (panelId === "source") {
      this.app.sourceTrimmer.updatePopoutButton?.();
      setTimeout(() => this.app.sourceTrimmer.renderWaveform?.(), 40);
    } else if (panelId === "multicam") {
      this.app.multicamPanel.render?.();
    } else if (panelId === "inspector") {
      document.getElementById("btn-toggle-right")?.classList.add("active");
    } else if (panelId === "library") {
      document.getElementById("btn-toggle-left")?.classList.add("active");
    }

    if (typeof onMounted === "function") onMounted(popWin);
    setTimeout(() => this.app.preview.resizeCanvas(), 40);
  }

  dockBack(panelId, { fromWindowClose = false, keepOpen = true } = {}) {
    const entry = this.entries.get(panelId);
    if (!entry || entry.docked) return;
    entry.docked = true;
    this.entries.delete(panelId);

    const { win, el, anchor } = entry;

    // Move live DOM node safely back to its original place in the main Studio document
    el.classList.remove("is-popped-out", `popout-panel-${panelId}`);
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(el, anchor);
      anchor.remove();
    } else {
      document.body.appendChild(el);
    }

    if (panelId === "library" && this.app.splitLeftEl) this.app.splitLeftEl.hidden = false;
    if (panelId === "inspector" && this.app.splitRightEl) this.app.splitRightEl.hidden = false;

    // Restore appropriate docked open/closed state
    if (panelId === "track_motion") {
      this.app.tmOpen = keepOpen;
      this.app.tmDrawer.hidden = !keepOpen;
      this.app.splitTm.hidden = !keepOpen;
      document.body.classList.toggle("tm-open", keepOpen);
      document.getElementById("btn-toggle-tm")?.classList.toggle("active", keepOpen);
      if (keepOpen) this.app.motionPanel.renderIntoDrawer(this.app.tmDrawer);
    } else if (panelId === "scopes") {
      this.app.showScopes = keepOpen;
      this.app.scopesEl.hidden = !keepOpen;
      document.getElementById("btn-toggle-scopes")?.classList.toggle("active", keepOpen);
      if (keepOpen) {
        this.app.preview.resizeScopesCanvas?.();
        this.app.preview.updateScopes(true);
      }
    } else if (panelId === "source") {
      this.app.showSourceMonitor = keepOpen;
      this.app.sourcePaneEl.hidden = !keepOpen;
      document.getElementById("btn-toggle-source")?.classList.toggle("active", keepOpen);
      if (!keepOpen) this.app.sourceTrimmer.unmount();
      else this.app.sourceTrimmer.updatePopoutButton?.();
    } else if (panelId === "multicam") {
      this.app.showMulticam = keepOpen;
      this.app.multicamEl.hidden = !keepOpen;
      document.getElementById("btn-toggle-multicam")?.classList.toggle("active", keepOpen);
      if (!keepOpen) this.app.multicamPanel.unmount();
      else this.app.multicamPanel.render?.();
    } else if (panelId === "inspector") {
      el.classList.remove("collapsed");
      document.getElementById("btn-toggle-right")?.classList.add("active");
    } else if (panelId === "library") {
      el.classList.remove("collapsed");
      document.getElementById("btn-toggle-left")?.classList.add("active");
    } else if (panelId === "transcribe") {
      document.getElementById("btn-whisper")?.classList.toggle("active", keepOpen);
      if (keepOpen && this.app.dlgWhisperEl && !this.app.dlgWhisperEl.open) {
        this.app.dlgWhisperEl.showModal();
      } else if (!keepOpen && this.app.dlgWhisperEl?.open) {
        this.app.dlgWhisperEl.close();
      }
    }

    this.refreshPopoutButtons();

    if (!fromWindowClose && win && !win.closed) {
      try { win.close(); } catch {}
    }

    setTimeout(() => this.app.preview.resizeCanvas(), 40);
  }

  dockAll() {
    for (const id of Array.from(this.entries.keys())) {
      this.dockBack(id, { keepOpen: true });
    }
  }

  closeAll() {
    for (const [, entry] of this.entries) {
      try {
        if (entry.win && !entry.win.closed) entry.win.close();
      } catch {}
    }
    for (const [, pend] of this.pending) {
      try {
        if (pend.win && !pend.win.closed) pend.win.close();
      } catch {}
    }
    this.entries.clear();
    this.pending.clear();
  }

  syncTheme(theme) {
    for (const [, entry] of this.entries) {
      try {
        if (entry.win && !entry.win.closed) {
          entry.win.document.documentElement.dataset.theme = theme;
        }
      } catch {}
    }
  }

  refreshPopoutButtons() {
    const syncBtn = (btn, panelId, label) => {
      if (!btn) return;
      const popped = this.isPoppedOut(panelId);
      btn.innerHTML = popped ? SVG_DOCK : SVG_POPOUT;
      btn.classList.toggle("active", popped);
      btn.setAttribute("aria-label", popped ? `Dock ${label} back into main window` : `Pop out ${label} into separate window`);
      btn.setAttribute(
        "data-tip",
        popped
          ? `Dock ${label}::Return ${label} back inside the main Studio window`
          : `Pop Out ${label}::Detach ${label} into a separate floating window (Sony Vegas style)`
      );
    };
    syncBtn(this.app.dockLeftEl?.querySelector("#btn-popout-library"), "library", "Library");
    syncBtn(this.app.dockRightEl?.querySelector("#btn-popout-inspector"), "inspector", "Inspector");
    syncBtn(this.app.scopesEl?.querySelector("[data-popout-scopes]"), "scopes", "Video Scopes");
    syncBtn(this.app.transcribePanelEl?.querySelector("#btn-popout-transcribe"), "transcribe", "Transcribe Options");
  }
}
