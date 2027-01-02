// Left Dock (Captions, Media Bin, Speakers, VEGAS Transitions [Alt+7], Timeline Index),
// Right Inspector (Text w/ Visual Aa Swatches, Motion, Crop/KenBurns/CornerPin/Masks,
// FX/ColorWheels/Curves/LUT/Transitions, Audio/8-Band-EQ/Voice/Dynamics/Buses, Log/Recovery),
// Generalized NLE Parameter Rows, and Floating Studio Tooltip System.

import { api, fmtTime } from "./api.js";
import { resolveSubStyle } from "./preview.js";
import { FADE_CURVES, detectOverlaps } from "./evaluator.js";
import {
  renderParametricEqUi,
  defaultEqBands,
  createAudioFxNode,
} from "./audio_engine.js";
import {
  renderTransitionsBrowser,
  renderTransitionProperties,
} from "./transitions.js";
import {
  renderFxChainUi,
  renderColorWheelsUi,
  renderColorCurvesUi,
  defaultColorWheels,
  defaultColorCurves,
  defaultKenBurnsConfig,
  swapKenBurnsBoxes,
  defaultCornerPinConfig,
  defaultMaskConfig,
} from "./fx_color.js";
import {
  renderTimelineIndex,
  renderProxyControls,
  generateProxyForAsset,
  openReplaceMediaDialog,
  openAuditionsDialog,
  openPasteAttributesDialog,
  openRecoveryAndVersionsDialog,
  saveVersionSnapshot,
  openRegionsAndBatchExportDialog,
} from "./vod_tools.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const ch of children) {
    if (ch == null) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

function makeChev() {
  return el("span", {
    html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  });
}

function makeAccordion(title, open, children, headerRight = null) {
  return el("details", { class: "insp-group", open }, [
    el("summary", {}, [
      el("span", { class: "group-title-wrap" }, [makeChev(), el("span", { text: title })]),
      headerRight,
    ]),
    el("div", { class: "insp-group-body" }, children),
  ]);
}

function hexToRgba(hex, alpha = 1) {
  const clean = (hex || "#000000").replace("#", "");
  if (clean.length < 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

function buildSwatchTextShadow(st) {
  const parts = [];
  const strokes = [...(st.strokes || [])].sort((a, b) => (a.width || 0) - (b.width || 0));
  for (const sk of strokes) {
    const r = Math.max(1, Math.min(4.5, (sk.width || 3) * 0.42));
    const col = hexToRgba(sk.color || "#000000", sk.opacity ?? 1);
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      parts.push(`${(Math.cos(ang) * r).toFixed(1)}px ${(Math.sin(ang) * r).toFixed(1)}px 0 ${col}`);
    }
  }
  const sh = st.shadows && st.shadows[0];
  if (sh) {
    parts.push(`0 2px 5px ${hexToRgba(sh.color || "#000000", Math.min(0.95, sh.opacity ?? 0.8))}`);
  }
  return parts.join(", ") || "none";
}

function stylesMatchRoughly(a, b) {
  if (!a || !b) return false;
  const sa = a.strokes?.[1]?.color || a.strokes?.[0]?.color || "";
  const sb = b.strokes?.[1]?.color || b.strokes?.[0]?.color || "";
  return (
    (a.color || "").toLowerCase() === (b.color || "").toLowerCase() &&
    sa.toLowerCase() === sb.toLowerCase() &&
    Boolean(a.background_box?.enabled) === Boolean(b.background_box?.enabled) &&
    (a.font_family || "") === (b.font_family || "")
  );
}

/** Global floating tooltip listener for every [data-tip] element in a window document. */
export function initTooltipSystem(doc = document) {
  const tipEl = doc.getElementById("studio-tooltip");
  const tipTitle = doc.getElementById("tip-title");
  const tipKbd = doc.getElementById("tip-kbd");
  const tipDesc = doc.getElementById("tip-desc");
  if (!tipEl || !tipTitle || !tipKbd || !tipDesc) return;
  const view = doc.defaultView || window;
  let timer = null;
  let curTarget = null;

  const hide = () => {
    clearTimeout(timer);
    curTarget = null;
    tipEl.hidden = true;
  };

  const show = (target) => {
    const raw = target.getAttribute("data-tip");
    if (!raw) return;
    let title = raw;
    let kbd = "";
    let desc = "";
    if (raw.includes("|")) {
      const parts = raw.split("|");
      title = parts[0] || "";
      kbd = parts[1] || "";
      desc = parts.slice(2).join("|");
    } else if (raw.includes("::")) {
      const idx = raw.indexOf("::");
      title = raw.slice(0, idx);
      desc = raw.slice(idx + 2);
    }
    tipTitle.textContent = title;
    if (kbd) {
      tipKbd.textContent = kbd;
      tipKbd.hidden = false;
    } else {
      tipKbd.hidden = true;
    }
    if (desc) {
      tipDesc.textContent = desc;
      tipDesc.hidden = false;
    } else {
      tipDesc.hidden = true;
    }
    tipEl.hidden = false;

    const tr = target.getBoundingClientRect();
    const br = tipEl.getBoundingClientRect();
    let x = tr.left + tr.width * 0.5 - br.width * 0.5;
    let y = tr.bottom + 8;
    if (y + br.height > view.innerHeight - 8) y = tr.top - br.height - 8;
    x = Math.max(8, Math.min(view.innerWidth - br.width - 8, x));
    y = Math.max(8, Math.min(view.innerHeight - br.height - 8, y));
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
  };

  doc.addEventListener("pointerover", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (!t) { hide(); return; }
    if (t === curTarget) return;
    clearTimeout(timer);
    curTarget = t;
    timer = setTimeout(() => show(t), 260);
  });
  doc.addEventListener("pointerout", (e) => {
    if (!curTarget) return;
    const rel = e.relatedTarget?.closest?.("[data-tip]");
    if (rel !== curTarget) hide();
  });
  doc.addEventListener("pointerdown", hide);
  doc.addEventListener("scroll", hide, true);
}

export class InspectorView {
  constructor(app) {
    this.app = app;
    this.leftBody = document.getElementById("left-body");
    this.leftMeta = document.getElementById("left-meta");
    this.inspBody = document.getElementById("insp-body");
    this.inspMeta = document.getElementById("insp-meta");
    this.inspTarget = document.getElementById("insp-target");
    this.inlineEditorWrap = document.getElementById("inline-caption-editor");
    this.subEditor = document.getElementById("sub-text-editor");
    this.subEditorTc = document.getElementById("sub-editor-tc");
    this.captionSearch = "";
    this.captionSpeakerFilter = "all";

    this._leftDisposer = null;
    this._rightDisposers = [];
  }

  disposeLeft() {
    if (this._leftDisposer?.destroy) {
      try { this._leftDisposer.destroy(); } catch { /* ignore */ }
    }
    this._leftDisposer = null;
  }

  disposeRight() {
    for (const d of this._rightDisposers) {
      try { d?.destroy?.(); } catch { /* ignore */ }
    }
    this._rightDisposers = [];
  }

  /** Generalized NLE Parameter Row: label + tooltip + filled slider + editable numeric input + reset button. */
  makeParamRow({ label, tooltip = "", value, defaultValue = 0, min = 0, max = 100, step = 1, unit = "", decimals = 0, onLive, onCommit }) {
    const safeVal = Number.isFinite(Number(value)) ? Number(value) : defaultValue;
    const updateFill = (inp, v) => {
      const pct = Math.max(0, Math.min(100, ((v - min) / Math.max(0.0001, max - min)) * 100));
      inp.style.setProperty("--fill", `${pct}%`);
    };

    const numInp = el("input", {
      type: "number",
      class: "param-num",
      min,
      max,
      step,
      value: safeVal.toFixed(decimals),
      "aria-label": label,
      "data-tip": `${label}::Type an exact value (${min} to ${max}${unit})`,
    });
    const rangeInp = el("input", {
      type: "range",
      min,
      max,
      step,
      value: safeVal,
      "aria-label": label,
      "data-tip": tooltip ? `${label}::${tooltip} (double-click to reset)` : `${label}::Double-click to reset to ${defaultValue}${unit}`,
    });
    updateFill(rangeInp, safeVal);

    rangeInp.addEventListener("input", (e) => {
      const n = parseFloat(e.target.value);
      numInp.value = n.toFixed(decimals);
      updateFill(rangeInp, n);
      if (onLive) onLive(n);
    });
    rangeInp.addEventListener("change", (e) => {
      const n = parseFloat(e.target.value);
      if (onCommit) onCommit(n);
    });
    rangeInp.addEventListener("dblclick", () => {
      rangeInp.value = String(defaultValue);
      numInp.value = defaultValue.toFixed(decimals);
      updateFill(rangeInp, defaultValue);
      if (onLive) onLive(defaultValue);
      if (onCommit) onCommit(defaultValue);
    });

    numInp.addEventListener("change", (e) => {
      const raw = parseFloat(e.target.value);
      if (!Number.isFinite(raw)) { numInp.value = safeVal.toFixed(decimals); return; }
      const n = Math.max(min, Math.min(max, raw));
      rangeInp.value = String(n);
      numInp.value = n.toFixed(decimals);
      updateFill(rangeInp, n);
      if (onLive) onLive(n);
      if (onCommit) onCommit(n);
    });

    const resetBtn = el("button", {
      class: "param-reset",
      text: "↺",
      "aria-label": `Reset ${label}`,
      "data-tip": `Reset ${label}::Restore default (${defaultValue}${unit})`,
      onClick: () => {
        rangeInp.value = String(defaultValue);
        numInp.value = defaultValue.toFixed(decimals);
        updateFill(rangeInp, defaultValue);
        if (onLive) onLive(defaultValue);
        if (onCommit) onCommit(defaultValue);
      },
    });

    return el("div", { class: "param-row" }, [
      el("div", { class: "param-head" }, [
        el("span", { class: "param-label", text: label, "data-tip": tooltip ? `${label}::${tooltip}` : null }),
        el("div", { class: "param-tools" }, [
          el("div", { class: "param-num-wrap" }, [
            numInp,
            unit ? el("span", { class: "param-unit", text: unit }) : null,
          ]),
          resetBtn,
        ]),
      ]),
      rangeInp,
    ]);
  }

  renderLeft() {
    this.disposeLeft();
    const tab = this.app.leftTab;
    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      const active = b.dataset.leftTab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    this.leftBody.setAttribute("aria-labelledby", `tab-left-${tab}`);
    this.leftBody.innerHTML = "";
    const proj = this.app.project;

    // Show inline caption editor on Captions tab (or whenever a caption is actively selected)
    if (this.inlineEditorWrap) {
      this.inlineEditorWrap.hidden = tab !== "captions" && !this.app.selectedSubId;
    }

    if (tab === "captions") {
      this.leftMeta.textContent = `${proj.subtitles.length} events`;

      const searchInp = el("input", {
        type: "search",
        class: "text-input",
        placeholder: "Search captions…",
        value: this.captionSearch,
        "aria-label": "Search captions",
        "data-tip": "Filter Captions::Filter captions by text content",
        onInput: (e) => {
          this.captionSearch = e.target.value;
          this.renderLeftListOnly();
        },
      });
      const spFilter = el(
        "select",
        {
          class: "select-input",
          style: "width:116px;flex-shrink:0",
          "aria-label": "Filter by speaker",
          "data-tip": "Filter by Speaker::Show captions for a specific speaker profile",
          onChange: (e) => {
            this.captionSpeakerFilter = e.target.value;
            this.renderLeftListOnly();
          },
        },
        [
          el("option", { value: "all", text: "All speakers", selected: this.captionSpeakerFilter === "all" }),
          ...proj.speakers.map((s) =>
            el("option", { value: s.id, text: s.name, selected: this.captionSpeakerFilter === s.id })
          ),
        ]
      );

      this.leftBody.appendChild(
        el("div", { class: "filter-row" }, [
          searchInp,
          spFilter,
          el("button", {
            class: "btn compact primary",
            style: "flex-shrink:0;height:30px",
            text: "+ Add",
            "data-tip": "Add Caption::Insert a new caption at the playhead position",
            onClick: () => this.app.addCaption(),
          }),
        ])
      );

      const listWrap = el("div", { id: "left-cap-list-wrap" });
      this.leftBody.appendChild(listWrap);
      this.renderLeftListOnly();
    } else if (tab === "media") {
      this.leftMeta.textContent = `${proj.assets.length} files`;
      this.leftBody.appendChild(
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact primary", text: "+ Video", "data-tip": "Import Video::Add a video file to the Media Bin", onClick: () => this.app.openMedia("video") }),
          el("button", { class: "btn compact", text: "+ Image", "data-tip": "Import Image::Add an overlay image, PNG, or sticker", onClick: () => this.app.openMedia("image") }),
          el("button", { class: "btn compact", text: "+ Audio", "data-tip": "Import Audio::Add music or sound effects", onClick: () => this.app.openMedia("audio") }),
        ])
      );
      const proxyWrap = el("div");
      renderProxyControls(proxyWrap, this.app);
      this.leftBody.appendChild(proxyWrap);

      if (!proj.assets.length) {
        this.leftBody.appendChild(
          el("div", { class: "empty-hint", text: "No media files yet. Use + Video, + Image, or + Audio above." })
        );
      } else {
        const selIds = this.app.selectedAssetIds;
        if (selIds.size > 0) {
          this.leftBody.appendChild(
            el("div", { class: "media-multi-bar" }, [
              el("span", { style: "flex:1;font-weight:600", text: `${selIds.size} selected · Drag to timeline` }),
              el("button", {
                class: "btn compact primary",
                text: "Insert All",
                "data-tip": "Insert Selected Media::Place all selected Media Bin items sequentially at the playhead",
                onClick: () => this.app.dropAssetsOntoTimeline([...selIds], null, Math.round(this.app.playheadMs)),
              }),
              el("button", {
                class: "btn compact",
                text: "Clear",
                onClick: () => { selIds.clear(); this.renderLeft(); },
              }),
            ])
          );
        }

        proj.assets.forEach((ast, astIdx) => {
          const rangeCount = (ast.source_ranges || []).length;
          const proxyReady = ast.proxy_status === "ready" || Boolean(ast.proxy_path);
          const isSel = selIds.has(ast.id);
          const card = el(
            "div",
            {
              class: "speaker-row media-item" + (isSel ? " selected" : ""),
              draggable: "true",
              "data-asset-id": ast.id,
              "data-tip": `${ast.name}::Drag freely onto any timeline track · Click to select · Ctrl+Click / Shift+Click for multi-select`,
            },
            [
              el("div", { class: "sub-item-top" }, [
                el("div", { class: "ctrl-inline" }, [
                  el("span", { class: "badge", text: ast.kind.toUpperCase() }),
                  proxyReady ? el("span", { class: "badge", text: "Proxy" }) : null,
                  rangeCount > 0 ? el("span", { class: "badge", text: `${rangeCount} range${rangeCount === 1 ? "" : "s"}` }) : null,
                ]),
                el("span", { class: "sub-item-time", text: `${ast.width}×${ast.height} · ${fmtTime(ast.duration_ms)}` }),
              ]),
              el("div", { class: "sub-item-text", text: ast.name, "data-tip": ast.path || ast.name }),
              el("div", { class: "action-strip" }, [
                el("button", {
                  class: "btn compact primary",
                  text: "Trimmer",
                  "data-tip": "Open in Source Trimmer::Review this asset independently with I/O, Favorite/Reject, and Subclips",
                  onClick: (ev) => { ev.stopPropagation(); this.app.openAssetInTrimmer(ast.id); },
                }),
                el("button", {
                  class: "btn compact",
                  text: "Insert",
                  "data-tip": "Insert Clip::Place this asset on a matching track at the playhead",
                  onClick: (ev) => { ev.stopPropagation(); this.app.insertAssetAtPlayhead(ast); },
                }),
                ast.kind === "video"
                  ? el("button", {
                      class: "btn compact",
                      text: proxyReady ? "Re-Proxy" : "Proxy",
                      "data-tip": "Generate 720p Proxy::Create a lightweight edit proxy for fast scrubbing",
                      onClick: (ev) => { ev.stopPropagation(); generateProxyForAsset(this.app, ast.id, 720); },
                    })
                  : null,
                el("button", {
                  class: "btn compact",
                  text: "Replace",
                  "data-tip": "Replace Media::Swap source file while keeping all timeline edits, trims, FX, and motion",
                  onClick: (ev) => { ev.stopPropagation(); openReplaceMediaDialog(this.app, ast.id); },
                }),
                el("button", {
                  class: "btn compact danger",
                  text: "Remove",
                  "data-tip": "Remove Asset::Remove this asset and its clips from the project",
                  onClick: (ev) => { ev.stopPropagation(); this.app.removeAsset(ast.id); },
                }),
              ]),
            ]
          );

          card.addEventListener("click", (ev) => {
            if (ev.target.closest("button")) return;
            if (ev.shiftKey && this.app.lastSelectedAssetId) {
              const prevIdx = proj.assets.findIndex((x) => x.id === this.app.lastSelectedAssetId);
              if (prevIdx >= 0) {
                const lo = Math.min(prevIdx, astIdx);
                const hi = Math.max(prevIdx, astIdx);
                if (!ev.ctrlKey && !ev.metaKey) selIds.clear();
                for (let k = lo; k <= hi; k++) selIds.add(proj.assets[k].id);
              } else {
                selIds.add(ast.id);
              }
            } else if (ev.ctrlKey || ev.metaKey) {
              if (selIds.has(ast.id)) selIds.delete(ast.id);
              else selIds.add(ast.id);
              this.app.lastSelectedAssetId = ast.id;
            } else {
              selIds.clear();
              selIds.add(ast.id);
              this.app.lastSelectedAssetId = ast.id;
            }
            this.renderLeft();
          });

          card.addEventListener("dragstart", (ev) => {
            if (!selIds.has(ast.id)) {
              selIds.clear();
              selIds.add(ast.id);
              this.app.lastSelectedAssetId = ast.id;
            }
            const dragIds = proj.assets.filter((x) => selIds.has(x.id)).map((x) => x.id);
            this.app.draggingMediaAssetIds = dragIds;
            try {
              ev.dataTransfer.effectAllowed = "copy";
              ev.dataTransfer.setData("application/x-clippa-media", JSON.stringify(dragIds));
              ev.dataTransfer.setData("text/plain", dragIds.join(","));
            } catch {
              // ignore
            }
            const cleanup = () => {
              this.app.draggingMediaAssetIds = null;
              document.querySelectorAll(".tl-lane.media-drop-target").forEach((l) => l.classList.remove("media-drop-target"));
              document.querySelectorAll(".tl-media-drop-ghost").forEach((g) => g.remove());
              window.removeEventListener("dragend", cleanup);
            };
            window.addEventListener("dragend", cleanup);
          });

          this.leftBody.appendChild(card);
        });
      }
    } else if (tab === "speakers") {
      this.leftMeta.textContent = `${proj.speakers.length} profiles`;
      this.leftBody.appendChild(
        el("button", {
          class: "btn compact primary",
          text: "+ Add Speaker",
          "data-tip": "Add Speaker::Create a color-coded speaker style profile (keys 1-9)",
          onClick: () => {
            const n = proj.speakers.length + 1;
            const palette = ["#2B5B84", "#B8860B", "#1D6F58", "#C83526", "#7C4D8C", "#2B7A78"];
            const bc = palette[(n - 1) % palette.length];
            const st = structuredClone(proj.default_style);
            st.strokes = [
              { width: 9, color: "#0A0E14", opacity: 1, join: "round" },
              { width: 4.8, color: bc, opacity: 1, join: "round" },
            ];
            proj.speakers.push({ id: `spk_${Date.now()}`, name: `Speaker ${n}`, badge_color: bc, style: st });
            this.app.commitProject("Add speaker");
          },
        })
      );
      proj.speakers.forEach((sp, idx) => {
        const nameInp = el("input", {
          class: "text-input",
          value: sp.name,
          "aria-label": `Speaker ${idx + 1} name`,
          "data-tip": "Rename Speaker::Edit speaker display name",
          onChange: (e) => {
            sp.name = e.target.value.trim() || sp.name;
            this.app.commitProject("Rename speaker");
          },
        });
        const colInp = el("input", {
          type: "color",
          value: sp.badge_color || "#2B5B84",
          "aria-label": `${sp.name} color`,
          "data-tip": "Speaker Color::Change speaker badge and inner outline color",
          onChange: (e) => {
            sp.badge_color = e.target.value;
            if (sp.style?.strokes?.length >= 2) sp.style.strokes[1].color = e.target.value;
            this.app.commitProject("Change speaker color");
          },
        });
        this.leftBody.appendChild(
          el("div", { class: "speaker-row" }, [
            el("div", { class: "ctrl-inline" }, [
              colInp,
              nameInp,
              el("span", { class: "kbd", text: String(idx + 1), "data-tip": `Shortcut ${idx + 1}::Press ${idx + 1} to assign ${sp.name} to the selected caption` }),
            ]),
            el("div", { class: "action-strip" }, [
              el("button", {
                class: "btn compact",
                text: "Assign to Selected",
                disabled: !this.app.selectedSubId,
                "data-tip": "Assign Speaker::Apply this speaker profile to the selected caption",
                onClick: () => this.app.assignSpeaker(sp.id),
              }),
              proj.speakers.length > 1
                ? el("button", {
                    class: "btn compact danger",
                    text: "Delete",
                    "data-tip": "Delete Speaker::Remove this speaker profile",
                    onClick: () => {
                      proj.speakers = proj.speakers.filter((x) => x.id !== sp.id);
                      for (const s of proj.subtitles) if (s.speaker_id === sp.id) s.speaker_id = null;
                      this.app.commitProject("Delete speaker");
                    },
                  })
                : null,
            ]),
          ])
        );
      });
    } else if (tab === "transitions") {
      this.leftMeta.textContent = "17 presets";
      if (!this.app.project.prefs) this.app.project.prefs = {};
      const prefs = this.app.project.prefs;
      const ctoBar = el("div", {
        style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);background:var(--bg-elevated);",
      }, [
        el("span", { style: "font-size:12px;color:var(--text-sec);font-weight:600", text: "Cut-to-Overlap:" }),
        el("input", {
          type: "number",
          class: "text-input",
          style: "width:68px;height:26px;padding:0 6px;font-family:var(--font-mono)",
          min: 100,
          max: 5000,
          step: 50,
          value: prefs.cut_to_overlap_ms ?? 500,
          "aria-label": "Cut-to-Overlap duration in milliseconds",
          "data-tip": "Cut-to-Overlap Duration::Default overlap length (ms) when dropping a transition on a hard cut or pressing NumPad /",
          onChange: (e) => {
            prefs.cut_to_overlap_ms = Math.max(100, Math.min(5000, Number(e.target.value) || 500));
            this.app.commitProject("Set Cut-to-Overlap duration");
          },
        }),
        el("select", {
          class: "select-input",
          style: "height:26px;padding:0 6px;flex:1;min-width:96px",
          "aria-label": "Cut-to-Overlap alignment",
          "data-tip": "Cut-to-Overlap Alignment::Place newly created overlap centered on cut, before cut, or after cut",
          onChange: (e) => {
            prefs.cut_to_overlap_align = e.target.value;
            this.app.commitProject("Set Cut-to-Overlap alignment");
          },
        }, [
          ["center", "Centered"],
          ["before", "Before Cut"],
          ["after", "After Cut"],
        ].map(([v, t]) => el("option", { value: v, text: t, selected: (prefs.cut_to_overlap_align || "center") === v }))),
      ]);
      const browserMount = el("div", { style: "flex:1;min-height:0" });
      this.leftBody.append(ctoBar, browserMount);
      this._leftDisposer = renderTransitionsBrowser(
        browserMount,
        (descriptor) => {
          this.app.draggingTransition = descriptor;
          document.querySelectorAll(".tl-lane").forEach((l) => l.classList.add("trans-dragging"));
          const cleanup = () => {
            this.app.draggingTransition = null;
            document.querySelectorAll(".tl-lane").forEach((l) => l.classList.remove("trans-dragging"));
            window.removeEventListener("dragend", cleanup);
          };
          window.addEventListener("dragend", cleanup);
        },
        (descriptor, ev) => {
          this.app.quickApplyTransition(descriptor, Boolean(ev?.shiftKey));
        }
      );
    } else if (tab === "index") {
      const total =
        (proj.clips?.length || 0) +
        (proj.subtitles?.length || 0) +
        (proj.markers?.length || 0) +
        (proj.regions?.length || 0);
      this.leftMeta.textContent = `${total} items`;
      renderTimelineIndex(this.leftBody, this.app);
    }

    this.syncSubEditor();
  }

  renderLeftListOnly() {
    const wrap = this.leftBody.querySelector("#left-cap-list-wrap");
    if (!wrap) return;
    wrap.innerHTML = "";
    const proj = this.app.project;
    const q = this.captionSearch.trim().toLowerCase();
    const filtered = proj.subtitles.filter((s) => {
      if (this.captionSpeakerFilter !== "all" && s.speaker_id !== this.captionSpeakerFilter) return false;
      if (q && !(s.text || "").toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      wrap.appendChild(
        el("div", {
          class: "empty-hint",
          text: proj.subtitles.length
            ? "No captions match your current filter."
            : "No captions yet. Click + Add, import SRT/ASS/VTT, or run Whisper AI.",
        })
      );
      return;
    }

    const list = el("div", { class: "caption-list" });
    const overlaps = new Set(this.app.overlappingIds || []);
    for (const sub of filtered) {
      const sp = proj.speakers.find((s) => s.id === sub.speaker_id);
      const isOv = overlaps.has(sub.id);
      const isSel = sub.id === this.app.selectedSubId || this.app.selectedSubIds.has(sub.id);
      const item = el(
        "button",
        {
          class: "sub-item" + (isSel ? " selected" : "") + (isOv ? " overlap" : ""),
          onClick: () => this.app.selectSub(sub.id, true),
        },
        [
          el("div", { class: "sub-item-top" }, [
            el("span", { class: "sub-item-time", text: `${fmtTime(sub.start_ms)} → ${fmtTime(sub.end_ms)}` }),
            el("div", { class: "ctrl-inline" }, [
              isOv ? el("span", { class: "badge warn", text: "Overlap", "data-tip": "Overlapping Timecode::This caption overlaps another caption on the same track" }) : null,
              sp ? el("span", { class: "badge" }, [el("span", { class: "badge-dot", style: `background:${sp.badge_color}` }), sp.name]) : null,
            ]),
          ]),
          el("div", { class: "sub-item-text", text: sub.text || "(empty caption)" }),
        ]
      );
      list.appendChild(item);
    }
    wrap.appendChild(list);
  }

  syncSubEditor() {
    const sub = this.app.project.subtitles.find((s) => s.id === this.app.selectedSubId);
    const hasSub = Boolean(sub);
    const hasAnySel = hasSub || Boolean(this.app.selectedClipId) || this.app.selectedClipIds.size > 0 || this.app.selectedSubIds.size > 0;
    const ids = ["btn-sub-scream", "btn-sub-snap", "btn-sub-chain", "btn-sub-dup", "btn-sub-merge", "btn-sub-del"];
    for (const id of ids) {
      const b = this.inlineEditorWrap.querySelector(`#${id}`);
      if (b) b.disabled = id === "btn-sub-del" ? !hasAnySel : !hasSub;
    }
    const screamBtn = this.inlineEditorWrap.querySelector("#btn-sub-scream");
    if (sub) {
      const activeEl = this.subEditor.ownerDocument?.activeElement;
      if (activeEl !== this.subEditor) {
        this.subEditor.value = sub.text || "";
      }
      this.subEditor.disabled = false;
      this.subEditorTc.textContent = `${fmtTime(sub.start_ms)} – ${fmtTime(sub.end_ms)}`;
      if (screamBtn) screamBtn.classList.toggle("active", Boolean(sub.scream_active));
    } else {
      this.subEditor.value = "";
      this.subEditor.disabled = true;
      this.subEditorTc.textContent = "No selection";
      if (screamBtn) screamBtn.classList.remove("active");
    }
  }

  updateTargetBanner() {
    const tab = this.app.inspTab;
    const proj = this.app.getEditingScopeProject();
    this.inspTarget.innerHTML = "";

    const totalSel = this.app.selectedClipIds.size + this.app.selectedSubIds.size;
    if (totalSel > 1) {
      this.inspTarget.appendChild(
        el("span", { class: "target-banner-label" }, [
          el("span", { class: "target-banner-kind", text: "Multi-Select:" }),
          `${totalSel} events`,
        ])
      );
      this.inspTarget.appendChild(
        el("div", { class: "ctrl-inline" }, [
          el("button", {
            class: "btn compact",
            style: "height:22px;padding:0 7px",
            text: "Group (G)",
            onClick: () => this.app.groupSelectedEvents(),
          }),
          el("button", {
            class: "btn compact",
            style: "height:22px;padding:0 7px",
            text: "Paste Attrs",
            onClick: () => openPasteAttributesDialog(this.app),
          }),
        ])
      );
      return;
    }

    let kind = "Target";
    let label = "Project Default";
    let resetFn = null;

    if (tab === "fx" && (this.app.selectedOverlapId || this.app.selectedFadeTransition)) {
      kind = "Transition";
      label = this.app.selectedFadeTransition ? "Event Fade Transition" : "Overlap Transition";
    } else if (tab === "text" || tab === "motion") {
      const sub = proj.subtitles.find((s) => s.id === this.app.selectedSubId);
      if (sub && (tab === "text" || this.app.motionPanel.scope === "caption")) {
        kind = "Caption";
        label = (sub.text || "(empty)").slice(0, 26);
        if (tab === "text" && sub.style_override) {
          label += " (Override)";
          resetFn = () => { sub.style_override = null; this.app.commitProject("Reset caption style override"); };
        }
      } else {
        const tr = proj.tracks.find((t) => t.id === this.app.activeTrackId);
        kind = "Track";
        label = tr?.name || "Default Style";
      }
    } else if (tab === "crop" || tab === "fx") {
      const cl = this.app.getActiveVideoClip();
      kind = cl?.kind === "fx" ? "FX Clip" : "Clip";
      label = cl ? (cl.label || cl.kind) : "None loaded";
    } else if (tab === "audio") {
      const cl = this.app.getActiveAudioOrVideoClip();
      kind = cl ? "Audio Clip" : "Mixer";
      label = cl ? (cl.label || cl.kind) : "Master + Buses";
    } else {
      kind = "History";
      label = `${this.app.undoItems?.length || 0} undo steps`;
    }

    this.inspTarget.appendChild(
      el("span", { class: "target-banner-label" }, [
        el("span", { class: "target-banner-kind", text: `${kind}:` }),
        label,
      ])
    );
    if (resetFn) {
      this.inspTarget.appendChild(
        el("button", { class: "btn compact", style: "height:22px;padding:0 7px", text: "Inherit", "data-tip": "Clear Override::Revert this caption back to its speaker/track style", onClick: resetFn })
      );
    }
  }

  renderRight() {
    this.disposeRight();
    const tab = this.app.inspTab;
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      const active = b.dataset.inspTab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    this.inspBody.setAttribute("aria-labelledby", `tab-insp-${tab}`);
    const labels = { text: "Text Style", motion: "Track Motion", crop: "Pan, Crop & Masks", fx: "FX, Color & Transitions", audio: "Audio Studio", log: "History & Recovery" };
    this.inspMeta.textContent = labels[tab] || "Inspector";
    this.updateTargetBanner();
    this.inspBody.innerHTML = "";

    if (tab === "text") this.renderTextTab();
    else if (tab === "motion") this.app.motionPanel.renderIntoInspector(this.inspBody);
    else if (tab === "crop") this.renderCropTab();
    else if (tab === "fx") this.renderFxTab();
    else if (tab === "audio") this.renderAudioTab();
    else this.renderLogTab();
  }

  getEditableStyle() {
    const proj = this.app.project;
    const sub = proj.subtitles.find((s) => s.id === this.app.selectedSubId);
    if (sub) {
      return {
        sub,
        style: resolveSubStyle(proj, sub),
        commit: (next, label = "Edit style") => { sub.style_override = next; this.app.commitProject(label); },
        live: (next) => { sub.style_override = next; this.app.preview.renderOverlay(); },
      };
    }
    const tr = proj.tracks.find((t) => t.id === this.app.activeTrackId && t.kind === "subtitle");
    const target = tr ? tr.style : proj.default_style;
    return {
      sub: null,
      style: structuredClone(target),
      commit: (next, label = "Edit track style") => {
        if (tr) tr.style = next;
        else proj.default_style = next;
        this.app.commitProject(label);
      },
      live: (next) => {
        if (tr) tr.style = next;
        else proj.default_style = next;
        this.app.preview.renderOverlay();
      },
    };
  }

  renderTextTab() {
    const ed = this.getEditableStyle();
    const st = ed.style;

    // 1. Visual Color & Style Swatches (preserved Aa preview squares!)
    const allPresets = [...(this.app.presets || []), ...(this.app.project.user_presets || [])];
    const swatchGrid = el("div", { class: "swatch-grid" });
    allPresets.forEach((pr, idx) => {
      const ps = pr.style || {};
      const box = ps.background_box;
      const sampleStyle = [
        `font-family: "${ps.font_family || "Segoe UI"}", sans-serif`,
        `font-weight: ${ps.bold === false ? 500 : 800}`,
        `font-style: ${ps.italic ? "italic" : "normal"}`,
        `color: ${ps.color || "#FFFFFF"}`,
        `text-shadow: ${buildSwatchTextShadow(ps)}`,
        box?.enabled ? `background: ${hexToRgba(box.color || "#111", box.opacity ?? 0.72)}` : "",
      ].join(";");
      const accentPip = ps.strokes?.[1]?.color || ps.secondary_color || ps.color || "#FFFFFF";
      const isMatch = stylesMatchRoughly(st, ps);
      const isBuiltIn = idx < (this.app.presets?.length || 0);

      swatchGrid.appendChild(
        el("button", {
          class: "style-swatch" + (isMatch ? " active" : ""),
          "aria-label": pr.name || `Preset ${idx + 1}`,
          "data-tip": `${pr.name || "Custom Swatch"}::Click to apply this color & outline style`,
          onClick: () => {
            if (isBuiltIn) this.app.applyPreset(idx, "selected");
            else ed.commit(structuredClone(ps), `Apply swatch: ${pr.name}`);
          },
        }, [
          el("span", { class: "style-swatch-sample", text: "Aa", style: sampleStyle }),
          el("span", { class: "style-swatch-pip", style: `background:${accentPip}` }),
        ])
      );
    });

    this.inspBody.appendChild(
      makeAccordion("Color Swatches", true, [
        swatchGrid,
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact",
            text: "+ Save Swatch",
            "data-tip": "Save Custom Swatch::Add the current text style as a reusable swatch",
            onClick: () => {
              if (!this.app.project.user_presets) this.app.project.user_presets = [];
              this.app.project.user_presets.push({
                name: `Custom ${this.app.project.user_presets.length + 1}`,
                category: "User",
                style: structuredClone(st),
              });
              this.app.commitProject("Save custom swatch");
            },
          }),
          el("button", {
            class: "btn compact",
            text: "Apply Track",
            "data-tip": "Apply to Track::Apply this style to the active subtitle track",
            onClick: () => {
              const tr = this.app.project.tracks.find((t) => t.id === this.app.activeTrackId && t.kind === "subtitle");
              if (!tr) return;
              tr.style = structuredClone(st);
              this.app.commitProject("Apply style to track");
            },
          }),
          el("button", {
            class: "btn compact",
            text: "Apply All",
            "data-tip": "Apply to All::Apply this style to every speaker and subtitle",
            onClick: () => this.app.applyStyleAll(st),
          }),
        ]),
      ])
    );

    // 2. Typography
    const fonts = ["Segoe UI", "Inter Tight", "Arial Rounded MT Bold", "Arial", "Georgia", "Impact", "JetBrains Mono"];
    for (const f of this.app.systemFonts || []) {
      if (fonts.length < 48 && !fonts.includes(f)) fonts.push(f);
    }
    const fontSel = el(
      "select",
      {
        class: "select-input",
        "aria-label": "Font family",
        "data-tip": "Font Family::Choose a system font for the caption",
        onChange: (e) => { st.font_family = e.target.value; ed.commit(st, "Change font"); },
      },
      fonts.map((f) => el("option", { value: f, text: f, selected: f === st.font_family }))
    );
    const fillColor = el("input", {
      type: "color",
      value: st.color || "#FFFFFF",
      "aria-label": "Text fill color",
      "data-tip": "Fill Color::Primary glyph fill color",
      onInput: (e) => { st.color = e.target.value; ed.live(st); },
      onChange: (e) => { st.color = e.target.value; ed.commit(st, "Change text color"); },
    });

    this.inspBody.appendChild(
      makeAccordion("Typography", true, [
        el("div", { class: "ctrl-inline" }, [fontSel, fillColor]),
        this.makeParamRow({
          label: "Font Size", tooltip: "Base caption text height in 1080p pixels", value: st.font_size || 52, defaultValue: 52, min: 16, max: 140, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { st.font_size = v; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust font size"),
        }),
        this.makeParamRow({
          label: "Letter Spacing", tooltip: "Horizontal tracking between characters", value: st.letter_spacing || 0, defaultValue: 0, min: -4, max: 18, step: 0.5, unit: "px", decimals: 1,
          onLive: (v) => { st.letter_spacing = v; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust tracking"),
        }),
        this.makeParamRow({
          label: "Width Scale", tooltip: "Condense or widen characters horizontally", value: st.scale_x || 100, defaultValue: 100, min: 50, max: 160, step: 1, unit: "%", decimals: 0,
          onLive: (v) => { st.scale_x = v; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust scale X"),
        }),
        this.makeParamRow({
          label: "Rotation", tooltip: "Static tilt angle of the caption", value: st.rotation_deg || 0, defaultValue: 0, min: -45, max: 45, step: 0.5, unit: "°", decimals: 1,
          onLive: (v) => { st.rotation_deg = v; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust rotation"),
        }),
        this.makeParamRow({
          label: "Opacity", tooltip: "Overall caption transparency", value: st.opacity ?? 1, defaultValue: 1, min: 0.05, max: 1, step: 0.02, unit: "", decimals: 2,
          onLive: (v) => { st.opacity = v; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust opacity"),
        }),
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact" + (st.bold ? " active" : ""), text: "Bold", "data-tip": "Bold Weight::Toggle heavy bold typography", onClick: () => { st.bold = !st.bold; ed.commit(st, "Toggle bold"); } }),
          el("button", { class: "btn compact" + (st.italic ? " active" : ""), text: "Italic", "data-tip": "Italic Style::Slant caption text", onClick: () => { st.italic = !st.italic; ed.commit(st, "Toggle italic"); } }),
          el("button", { class: "btn compact" + (st.uppercase ? " active" : ""), text: "ALL CAPS", "data-tip": "Uppercase::Force capital letters for punchy callouts", onClick: () => { st.uppercase = !st.uppercase; ed.commit(st, "Toggle caps"); } }),
        ]),
      ])
    );

    // 3. Multi-Stroke Outlines
    const strokeRows = [];
    (st.strokes || []).forEach((sk, idx) => {
      const wLbl = el("span", { class: "ctrl-val", text: `${(sk.width || 0).toFixed(1)}px` });
      strokeRows.push(
        el("div", { class: "stroke-row" }, [
          el("input", {
            type: "color",
            value: sk.color || "#000000",
            "aria-label": `Outline ${idx + 1} color`,
            "data-tip": `Outline ${idx + 1} Color::Choose stroke color`,
            onInput: (e) => { sk.color = e.target.value; ed.live(st); },
            onChange: () => ed.commit(st, "Change stroke color"),
          }),
          el("span", { class: "stroke-tag", text: idx === 0 ? "Outer" : idx === 1 ? "Inner" : `L${idx + 1}` }),
          el("input", {
            type: "range",
            min: 0.5,
            max: 20,
            step: 0.5,
            value: sk.width,
            "aria-label": `Outline ${idx + 1} width`,
            "data-tip": "Outline Width::Thicker values sit further behind inner strokes",
            onInput: (e) => { sk.width = parseFloat(e.target.value); wLbl.textContent = `${sk.width.toFixed(1)}px`; ed.live(st); },
            onChange: () => ed.commit(st, "Adjust stroke width"),
          }),
          wLbl,
          el("button", {
            class: "btn compact danger icon-only",
            text: "×",
            "aria-label": `Remove outline ${idx + 1}`,
            "data-tip": "Remove Outline::Delete this outline layer",
            onClick: () => { st.strokes.splice(idx, 1); ed.commit(st, "Remove outline"); },
          }),
        ])
      );
    });
    this.inspBody.appendChild(
      makeAccordion(
        "Outlines",
        true,
        strokeRows.length ? strokeRows : [el("div", { class: "panel-meta", text: "No outlines yet. Click + Stroke to add one." })],
        el("button", {
          class: "btn compact",
          style: "height:22px;padding:0 7px",
          text: "+ Stroke",
          "data-tip": "Add Outline Layer::Stack multiple borders (widest renders behind)",
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            st.strokes = [...(st.strokes || []), { width: 4.5, color: "#000000", opacity: 1, join: "round" }];
            ed.commit(st, "Add outline");
          },
        })
      )
    );

    // 4. Backdrop Box
    const box = st.background_box || { enabled: false, color: "#000000", opacity: 0.65, padding_h: 14, padding_v: 7, border_radius: 6 };
    const boxBody = [
      el("label", { class: "toggle-row", "data-tip": "Background Box::Draw a pill or plate behind the caption lines" }, [
        el("span", { text: "Enable Backdrop Box" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(box.enabled),
          onChange: (e) => { st.background_box = { ...box, enabled: e.target.checked }; ed.commit(st, "Toggle backdrop box"); },
        }),
      ]),
    ];
    if (box.enabled) {
      boxBody.push(
        el("div", { class: "ctrl-inline" }, [
          el("span", { class: "param-label", text: "Box Color", style: "flex:1" }),
          el("input", {
            type: "color",
            value: box.color || "#000000",
            "aria-label": "Backdrop box color",
            onInput: (e) => { st.background_box = { ...box, color: e.target.value }; ed.live(st); },
            onChange: () => ed.commit(st, "Change box color"),
          }),
        ]),
        this.makeParamRow({
          label: "Box Opacity", tooltip: "Transparency of the backdrop box", value: box.opacity ?? 0.65, defaultValue: 0.65, min: 0.05, max: 1, step: 0.05, unit: "", decimals: 2,
          onLive: (v) => { st.background_box = { ...box, opacity: v }; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust box opacity"),
        }),
        this.makeParamRow({
          label: "Corner Radius", tooltip: "Roundness of box corners", value: box.border_radius ?? 6, defaultValue: 6, min: 0, max: 28, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { st.background_box = { ...box, border_radius: v }; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust box radius"),
        })
      );
    }
    this.inspBody.appendChild(makeAccordion("Backdrop Box", Boolean(box.enabled), boxBody));

    // 5. Placement Anchor Grid, Transitions & Fade Curves
    const pos = st.position || { alignment: "center", vertical: "bottom" };
    const anchorGrid = el("div", { class: "anchor-grid" });
    const cells = [
      ["left", "top", "↖"], ["center", "top", "↑"], ["right", "top", "↗"],
      ["left", "middle", "←"], ["center", "middle", "·"], ["right", "middle", "→"],
      ["left", "bottom", "↙"], ["center", "bottom", "↓"], ["right", "bottom", "↘"],
    ];
    for (const [h, v, sym] of cells) {
      const active = pos.vertical === v && pos.alignment === h;
      anchorGrid.appendChild(
        el("button", {
          class: "anchor-btn" + (active ? " active" : ""),
          text: sym,
          "aria-label": `Anchor ${v} ${h}`,
          "data-tip": `Align ${v} ${h}::Place caption at this region of the 16:9 frame`,
          onClick: () => {
            st.position = { ...pos, alignment: h, vertical: v, custom_x: null, custom_y: null };
            ed.commit(st, `Align ${v} ${h}`);
          },
        })
      );
    }
    const tr = st.transition || { entry: "none", entry_duration: 200, exit: "none", exit_duration: 160 };
    const transOpts = [
      ["none", "None"], ["fade_in", "Fade In"], ["scale_up", "Pop Scale Up"], ["scale_down", "Scale Down"],
      ["slide_bottom", "Slide Up"], ["slide_top", "Slide Down"], ["slide_left", "Slide Left"],
      ["slide_right", "Slide Right"], ["bounce", "Elastic Bounce"], ["drop", "Bounce Drop"],
      ["rotate_in", "Rotate In"], ["typewriter", "Typewriter"], ["karaoke", "Karaoke Sweep"],
    ];
    const exitOpts = [
      ["none", "None"], ["fade_out", "Fade Out"], ["scale_up", "Scale Up"], ["scale_down", "Scale Down"],
      ["slide_bottom", "Slide Down"], ["slide_top", "Slide Up"], ["slide_left", "Slide Left"],
      ["slide_right", "Slide Right"], ["rotate_out", "Rotate Out"],
    ];

    const placeChildren = [
      el("div", { class: "ctrl-inline", style: "justify-content:space-between" }, [
        el("span", { class: "param-label", text: "Screen Anchor" }),
        anchorGrid,
      ]),
      el("div", { class: "grid-2" }, [
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Entry Animation" }),
          el("select", {
            class: "select-input",
            "aria-label": "Entry animation",
            onChange: (e) => { st.transition = { ...tr, entry: e.target.value }; ed.commit(st, "Change entry transition"); },
          }, transOpts.map(([v, t]) => el("option", { value: v, text: t, selected: tr.entry === v }))),
        ]),
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Exit Animation" }),
          el("select", {
            class: "select-input",
            "aria-label": "Exit animation",
            onChange: (e) => { st.transition = { ...tr, exit: e.target.value }; ed.commit(st, "Change exit transition"); },
          }, exitOpts.map(([v, t]) => el("option", { value: v, text: t, selected: tr.exit === v }))),
        ]),
      ]),
      this.makeParamRow({
        label: "Entry Duration", tooltip: "Length of the entrance transition in milliseconds", value: tr.entry_duration ?? 200, defaultValue: 200, min: 40, max: 1200, step: 20, unit: "ms", decimals: 0,
        onLive: (v) => { st.transition = { ...tr, entry_duration: v }; ed.live(st); },
        onCommit: () => ed.commit(st, "Adjust entry duration"),
      }),
    ];
    if (ed.sub) {
      const curves = ["linear", "fast", "slow", "smooth", "sharp"];
      placeChildren.push(
        el("div", { class: "grid-2" }, [
          el("div", { class: "ctrl-row" }, [
            el("label", { class: "ctrl-label", text: "Fade-In Curve" }),
            el("select", {
              class: "select-input",
              onChange: (e) => { ed.sub.fade_in_curve = e.target.value; this.app.commitProject("Set fade-in curve"); },
            }, curves.map((c) => el("option", { value: c, text: c[0].toUpperCase() + c.slice(1), selected: (ed.sub.fade_in_curve || "fast") === c }))),
          ]),
          el("div", { class: "ctrl-row" }, [
            el("label", { class: "ctrl-label", text: "Fade-Out Curve" }),
            el("select", {
              class: "select-input",
              onChange: (e) => { ed.sub.fade_out_curve = e.target.value; this.app.commitProject("Set fade-out curve"); },
            }, curves.map((c) => el("option", { value: c, text: c[0].toUpperCase() + c.slice(1), selected: (ed.sub.fade_out_curve || "fast") === c }))),
          ]),
        ])
      );
    }
    this.inspBody.appendChild(makeAccordion("Placement & Transitions", false, placeChildren));
  }

  renderCropTab() {
    const clip = this.app.getActiveVideoClip();
    if (!clip) {
      this.inspBody.appendChild(el("div", { class: "empty-hint", text: "Open or select a video/overlay clip to adjust Pan/Crop, Ken Burns, 4-Corner Pin, and Masks." }));
      return;
    }

    this.inspBody.appendChild(
      makeAccordion("Quick Framing & Takes", true, [
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Full 100%", "data-tip": "Reset Framing::Restore full 16:9 frame", onClick: () => { clip.scale = 1; clip.pos_x = 0; clip.pos_y = 0; clip.rotation_deg = 0; clip.zoom_mode = "none"; this.app.commitProject("Reset framing"); } }),
          el("button", { class: "btn compact", text: "Punch 1.5×", "data-tip": "1.5× Zoom::Quick mild zoom-in for emphasis", onClick: () => { clip.scale = 1.5; clip.zoom_mode = "none"; this.app.commitProject("Zoom 1.5x"); } }),
          el("button", { class: "btn compact", text: "Snap 2.25× (Z)", "data-tip": "Snap Zoom|Z|Punch into avatar/corner reaction", onClick: () => this.app.toggleSnapZoom() }),
          el("button", { class: "btn compact", text: "PiP Corner", "data-tip": "Picture in Picture::Shrink clip to top-right overlay corner", onClick: () => { clip.zoom_mode = "pip_tr"; this.app.commitProject("Set PiP Top-Right"); } }),
          el("button", { class: "btn compact", text: "Auditions", "data-tip": "Auditions / Alternate Takes|T|Manage alternate takes in this clip slot", onClick: () => openAuditionsDialog(this.app, clip.id) }),
          el("button", { class: "btn compact", text: "Replace Media", "data-tip": "Replace Media::Relink clip asset while preserving edits", onClick: () => openReplaceMediaDialog(this.app, clip.id) }),
        ]),
      ])
    );

    this.inspBody.appendChild(
      makeAccordion("Transform & Crop", true, [
        this.makeParamRow({ label: "Scale", tooltip: "Uniform clip zoom factor", value: (clip.scale ?? 1) * 100, defaultValue: 100, min: 15, max: 350, step: 2, unit: "%", decimals: 0, onLive: (v) => { clip.scale = v / 100; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Scale clip") }),
        this.makeParamRow({ label: "Position X", tooltip: "Horizontal pan offset", value: clip.pos_x ?? 0, defaultValue: 0, min: -960, max: 960, step: 2, unit: "px", decimals: 0, onLive: (v) => { clip.pos_x = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Pan clip X") }),
        this.makeParamRow({ label: "Position Y", tooltip: "Vertical pan offset", value: clip.pos_y ?? 0, defaultValue: 0, min: -540, max: 540, step: 2, unit: "px", decimals: 0, onLive: (v) => { clip.pos_y = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Pan clip Y") }),
        this.makeParamRow({ label: "Rotation", tooltip: "Rotate clip around center", value: clip.rotation_deg ?? 0, defaultValue: 0, min: -180, max: 180, step: 0.5, unit: "°", decimals: 1, onLive: (v) => { clip.rotation_deg = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Rotate clip") }),
        this.makeParamRow({ label: "Opacity", tooltip: "Layer opacity", value: clip.opacity ?? 1, defaultValue: 1, min: 0, max: 1, step: 0.02, unit: "", decimals: 2, onLive: (v) => { clip.opacity = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust clip opacity") }),
        this.makeParamRow({ label: "Corner Radius", tooltip: "Rounded PiP / overlay corners", value: clip.corner_radius ?? 0, defaultValue: 0, min: 0, max: 120, step: 2, unit: "px", decimals: 0, onLive: (v) => { clip.corner_radius = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust corner radius") }),
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Slow-Mo Resample" }),
          el("select", {
            class: "select-input",
            "data-tip": "Slow-Motion Frame Synthesis::Choose Nearest Frame (Off), Frame Blend, or Optical Flow motion-compensated interpolation on export",
            onChange: (e) => {
              clip.resample_mode = e.target.value;
              this.app.commitProject(`Set resample mode: ${e.target.value}`);
            },
          }, [
            ["off", "Off (Nearest Frame)"],
            ["frame_blend", "Frame Blend"],
            ["optical_flow", "Optical Flow (Motion Synthesis)"],
          ].map(([v, t]) => el("option", { value: v, text: t, selected: (clip.resample_mode || "off") === v }))),
        ]),
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact",
            text: "Trim Event to Include All Frames",
            "data-tip": "Trim to All Frames::Auto-resize clip length to expose all remaining source frames after speed/velocity changes",
            onClick: () => this.app.trimClipToAllFrames(clip),
          }),
        ]),
      ])
    );

    // Ken Burns Start/End Interactive Boxes
    const kb = clip.ken_burns || defaultKenBurnsConfig();
    if (!kb.start_rect) kb.start_rect = { ...(kb.start || { x: 0, y: 0, w: 1, h: 1 }) };
    if (!kb.end_rect) kb.end_rect = { ...(kb.end || { x: 0.15, y: 0.12, w: 0.7, h: 0.7 }) };
    const syncKb = (nextKb) => {
      nextKb.start = nextKb.start_rect;
      nextKb.end = nextKb.end_rect;
      nextKb.curve = nextKb.easing || "smooth";
      clip.ken_burns = nextKb;
    };
    const kbBody = [
      el("label", { class: "toggle-row", "data-tip": "Ken Burns Framing Boxes::Enable draggable green START and red END boxes directly on the Preview Stage" }, [
        el("span", { text: "Enable Ken Burns Boxes" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(kb.enabled),
          onChange: (e) => {
            kb.enabled = e.target.checked;
            syncKb(kb);
            this.app.commitProject(kb.enabled ? "Enable Ken Burns" : "Disable Ken Burns");
          },
        }),
      ]),
    ];
    if (kb.enabled) {
      kbBody.push(
        el("div", { class: "panel-meta", text: "Drag green START and red END boxes directly on the Preview Stage." }),
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact",
            text: "Swap Start ↔ End",
            "data-tip": "Swap Ken Burns::Reverse zoom-in to zoom-out instantly",
            onClick: () => {
              const swapped = swapKenBurnsBoxes(kb);
              syncKb(swapped);
              this.app.commitProject("Swap Ken Burns boxes");
            },
          }),
          el("button", {
            class: "btn compact",
            text: "Reset Boxes",
            onClick: () => {
              const fresh = { ...defaultKenBurnsConfig(), enabled: true };
              syncKb(fresh);
              this.app.commitProject("Reset Ken Burns");
            },
          }),
        ]),
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Easing Curve" }),
          el("select", {
            class: "select-input",
            onChange: (e) => {
              kb.easing = e.target.value;
              syncKb(kb);
              this.app.commitProject("Change Ken Burns easing");
            },
          }, ["linear", "smooth", "fast", "slow", "sharp"].map((c) => el("option", { value: c, text: c[0].toUpperCase() + c.slice(1), selected: (kb.easing || "smooth") === c }))),
        ])
      );
    }
    this.inspBody.appendChild(makeAccordion("Ken Burns Start / End Boxes", Boolean(kb.enabled), kbBody));

    // 4-Corner Perspective Pin
    const pin = clip.corner_pin || defaultCornerPinConfig();
    const pinBody = [
      el("label", { class: "toggle-row", "data-tip": "4-Corner Perspective Pin::Warp clip corners to match angled monitors, signs, or tilted surfaces" }, [
        el("span", { text: "Enable 4-Corner Pin" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(pin.enabled),
          onChange: (e) => {
            pin.enabled = e.target.checked;
            clip.corner_pin = pin;
            this.app.commitProject(pin.enabled ? "Enable 4-Corner Pin" : "Disable 4-Corner Pin");
          },
        }),
      ]),
    ];
    if (pin.enabled) {
      pinBody.push(
        el("div", { class: "panel-meta", text: "Drag the 4 corner circles directly on the Preview Stage." }),
        el("button", {
          class: "btn compact",
          text: "Reset 4 Corners",
          onClick: () => {
            clip.corner_pin = { ...defaultCornerPinConfig(), enabled: true };
            this.app.commitProject("Reset 4-Corner Pin");
          },
        })
      );
    }
    this.inspBody.appendChild(makeAccordion("4-Corner Perspective Pin", Boolean(pin.enabled), pinBody));

    // Shape & Bézier Masks
    const mask = clip.mask || defaultMaskConfig("rect");
    const maskBody = [
      el("label", { class: "toggle-row", "data-tip": "Shape / Bézier Mask::Crop or isolate effects inside a feathered rectangle, ellipse, or Bézier polygon" }, [
        el("span", { text: "Enable Clip Mask" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(mask.enabled),
          onChange: (e) => {
            mask.enabled = e.target.checked;
            clip.mask = mask;
            this.app.commitProject(mask.enabled ? "Enable clip mask" : "Disable clip mask");
          },
        }),
      ]),
    ];
    if (mask.enabled) {
      maskBody.push(
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Mask Shape" }),
          el("select", {
            class: "select-input",
            onChange: (e) => {
              mask.shape = e.target.value;
              clip.mask = mask;
              this.app.commitProject("Change mask shape");
            },
          }, [["rect", "Rectangle"], ["ellipse", "Ellipse"], ["bezier", "Bézier Polygon"]].map(([v, t]) => el("option", { value: v, text: t, selected: (mask.shape || "rect") === v }))),
        ]),
        el("label", { class: "toggle-row", "data-tip": "Invert Mask::Cut out the interior instead of keeping it" }, [
          el("span", { text: "Invert Mask" }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(mask.invert),
            onChange: (e) => { mask.invert = e.target.checked; clip.mask = mask; this.app.commitProject("Toggle invert mask"); },
          }),
        ]),
        el("label", { class: "toggle-row", "data-tip": "Apply to FX Only::Keep original video outside mask and apply color/FX only inside" }, [
          el("span", { text: "Apply Mask to FX Only" }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(mask.apply_to_fx_only),
            onChange: (e) => { mask.apply_to_fx_only = e.target.checked; clip.mask = mask; this.app.commitProject("Toggle FX-only mask"); },
          }),
        ]),
        this.makeParamRow({ label: "Feather", tooltip: "Softness of the mask edge in pixels", value: mask.feather ?? 0, defaultValue: 0, min: 0, max: 80, step: 1, unit: "px", decimals: 0, onLive: (v) => { mask.feather = v; clip.mask = mask; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust mask feather") }),
        this.makeParamRow({ label: "Mask Width", tooltip: "Mask width fraction", value: (mask.w ?? 0.55) * 100, defaultValue: 55, min: 5, max: 100, step: 1, unit: "%", decimals: 0, onLive: (v) => { mask.w = v / 100; clip.mask = mask; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust mask width") }),
        this.makeParamRow({ label: "Mask Height", tooltip: "Mask height fraction", value: (mask.h ?? 0.55) * 100, defaultValue: 55, min: 5, max: 100, step: 1, unit: "%", decimals: 0, onLive: (v) => { mask.h = v / 100; clip.mask = mask; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust mask height") }),
        this.makeParamRow({ label: "Mask Rotation", tooltip: "Rotate shape mask", value: mask.rotation_deg ?? 0, defaultValue: 0, min: -180, max: 180, step: 1, unit: "°", decimals: 0, onLive: (v) => { mask.rotation_deg = v; clip.mask = mask; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Rotate mask") }),
        mask.shape === "bezier"
          ? el("button", {
              class: "btn compact",
              text: "+ Add Vertex Point",
              onClick: () => {
                if (!Array.isArray(mask.points)) mask.points = defaultMaskConfig("bezier").points;
                const last = mask.points[mask.points.length - 1] || { x: 0.5, y: 0.5 };
                const first = mask.points[0] || { x: 0.5, y: 0.5 };
                const mx = (last.x + first.x) * 0.5;
                const my = (last.y + first.y) * 0.5;
                mask.points.push({ x: mx, y: my, in_x: mx, in_y: my, out_x: mx, out_y: my });
                clip.mask = mask;
                this.app.commitProject("Add Bézier mask point");
              },
            })
          : null
      );
    }
    this.inspBody.appendChild(makeAccordion("Shape & Bézier Masks", Boolean(mask.enabled), maskBody));

    this.inspBody.appendChild(
      makeAccordion("Compositing & Chroma Key", false, [
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Blend Mode" }),
          el("select", {
            class: "select-input",
            "aria-label": "Blend mode",
            onChange: (e) => { clip.blend_mode = e.target.value; this.app.commitProject("Change blend mode"); },
          }, ["normal", "multiply", "screen", "overlay", "add"].map((m) => el("option", { value: m, text: m, selected: (clip.blend_mode || "normal") === m }))),
        ]),
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Chroma Key" }),
          el("select", {
            class: "select-input",
            "aria-label": "Chroma key mode",
            onChange: (e) => { clip.chroma_key_mode = e.target.value; this.app.commitProject("Change chroma key"); },
          }, [["none", "Off"], ["green", "Green Screen"], ["white", "White BG"], ["black", "Black BG"]].map(([v, t]) => el("option", { value: v, text: t, selected: (clip.chroma_key_mode || "none") === v }))),
        ]),
      ])
    );
  }

  renderFxTab() {
    // 1. VEGAS Transition Properties when an overlap or fade transition is selected!
    const activeTr = this.app.getSelectedTransitionObject();
    if (activeTr) {
      const trMount = el("div");
      const disposer = renderTransitionProperties(trMount, activeTr.descriptor, {
        onLive: (updated) => {
          activeTr.apply(updated);
          this.app.preview.renderStageAt(this.app.playheadMs);
        },
        onCommit: (updated) => {
          activeTr.apply(updated);
          this.app.commitProject("Edit transition properties");
        },
        onConvertToCrossfade: activeTr.convertToCrossfade,
        onConvertToCut: activeTr.convertToCut,
        onSavePreset: (trDesc) => {
          if (!this.app.project.fx_presets) this.app.project.fx_presets = [];
          const name = window.prompt("Save transition preset name:", `${trDesc.kind} Custom`);
          if (!name || !name.trim()) return;
          this.app.project.fx_presets.push({
            id: `fxp_${Date.now()}`,
            name: name.trim(),
            kind: "transition",
            transition_kind: trDesc.kind,
            transition_params: structuredClone(trDesc.params || {}),
          });
          this.app.commitProject(`Save transition preset: ${name.trim()}`);
        },
      });
      if (disposer) this._rightDisposers.push(disposer);
      this.inspBody.appendChild(makeAccordion("VEGAS Transition Properties", true, [trMount]));
    }

    // Split-Screen Before/After Toggle Strip
    this.inspBody.appendChild(
      el("div", { class: "action-strip" }, [
        el("button", {
          class: "btn compact" + (this.app.compareSplitEnabled ? " active" : ""),
          text: this.app.compareSplitEnabled ? "Split Compare: On" : "Before / After Split",
          "data-tip": "Split-Screen Before/After::Drag the vertical stage divider to compare original footage against active FX & color",
          onClick: () => this.app.toggleCompareSplit(),
        }),
        el("button", {
          class: "btn compact" + (this.app.showScopes ? " active" : ""),
          text: "Video Scopes",
          "data-tip": "Toggle Video Scopes::Open live Luma Waveform & RGB Parade",
          onClick: () => this.app.toggleScopes(),
        }),
      ])
    );

    const clip = this.app.getActiveVideoClip();
    if (clip) {
      // 2. Stackable Event FX Chain (fx_color.js)
      const fxMount = el("div");
      const fxDisp = renderFxChainUi(fxMount, clip.fx_chain || [], this.app.project.fx_presets || [], {
        getLocalTimeMs: () => Math.max(0, Math.round(this.app.playheadMs - clip.start_ms)),
        onLive: (nextChain) => {
          clip.fx_chain = nextChain;
          this.app.preview.renderStageAt(this.app.playheadMs);
        },
        onCommit: (nextChain) => {
          clip.fx_chain = nextChain;
          this.app.commitProject("Edit event FX chain");
        },
        onSavePreset: (chain) => {
          if (!chain?.length) return;
          const name = window.prompt("Save FX chain preset name:", `FX Preset ${(this.app.project.fx_presets?.length || 0) + 1}`);
          if (!name || !name.trim()) return;
          if (!this.app.project.fx_presets) this.app.project.fx_presets = [];
          this.app.project.fx_presets.push({
            id: `fxp_${Date.now()}`,
            name: name.trim(),
            kind: "video_fx",
            video_fx: structuredClone(chain),
          });
          this.app.commitProject(`Save FX preset: ${name.trim()}`);
        },
      });
      if (fxDisp) this._rightDisposers.push(fxDisp);
      this.inspBody.appendChild(makeAccordion(`Event FX Chain (${clip.fx_chain?.length || 0})`, true, [fxMount]));

      // 3. 4-Way Color Wheels (Global, Shadows, Midtones, Highlights)
      const wheelsMount = el("div");
      const wDisp = renderColorWheelsUi(wheelsMount, clip.color_wheels || defaultColorWheels(), {
        onLive: (nextW) => {
          clip.color_wheels = nextW;
          this.app.preview.renderStageAt(this.app.playheadMs);
        },
        onCommit: (nextW) => {
          clip.color_wheels = nextW;
          this.app.commitProject("Adjust 4-Way Color Wheels");
        },
      });
      if (wDisp) this._rightDisposers.push(wDisp);
      this.inspBody.appendChild(makeAccordion("4-Way Color Wheels", Boolean(clip.color_wheels?.enabled), [wheelsMount]));

      // 4. Luma & RGB Color Curves
      const curvesMount = el("div");
      const cDisp = renderColorCurvesUi(curvesMount, clip.color_curves || defaultColorCurves(), {
        onLive: (nextC) => {
          clip.color_curves = nextC;
          this.app.preview.renderStageAt(this.app.playheadMs);
        },
        onCommit: (nextC) => {
          clip.color_curves = nextC;
          this.app.commitProject("Adjust Color Curves");
        },
      });
      if (cDisp) this._rightDisposers.push(cDisp);
      this.inspBody.appendChild(makeAccordion("Color Curves (Luma / RGB / Hue)", Boolean(clip.color_curves?.enabled), [curvesMount]));

      // 5. .cube 3D LUT Support
      const fileInp = el("input", {
        type: "file",
        accept: ".cube",
        style: "display:none",
        onChange: async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const text = await file.text();
          const parsed = this.app.preview.registerCubeLut(file.name, text);
          if (parsed) {
            clip.lut_path = file.name;
            clip.lut_strength = clip.lut_strength ?? 1;
            this.app.commitProject(`Load LUT: ${file.name}`);
          } else {
            this.app.setStatus("Could not parse .cube LUT file", "err");
          }
        },
      });
      this.inspBody.appendChild(
        makeAccordion("3D .cube LUT", Boolean(clip.lut_path), [
          fileInp,
          el("div", { class: "action-strip" }, [
            el("button", {
              class: "btn compact primary",
              text: "Pick .cube LUT…",
              "data-tip": "Load 3D LUT::Open a .cube look-up table for live preview and export",
              onClick: async () => {
                try {
                  const res = await api.pickLut();
                  if (res?.ok && res.path) {
                    clip.lut_path = res.path;
                    if (res.cube_text) this.app.preview.registerCubeLut(res.path, res.cube_text);
                    this.app.commitProject(`Load LUT: ${res.path}`);
                    return;
                  }
                } catch {
                  // Fallback to browser file input
                }
                fileInp.click();
              },
            }),
            clip.lut_path
              ? el("button", {
                  class: "btn compact danger",
                  text: "Clear LUT",
                  onClick: () => {
                    clip.lut_path = "";
                    this.app.commitProject("Remove LUT");
                  },
                })
              : null,
          ]),
          el("div", { class: "panel-meta mono", text: clip.lut_path ? `Active: ${clip.lut_path}` : "No .cube LUT loaded" }),
          this.makeParamRow({
            label: "LUT Intensity", tooltip: "Blend amount of the 3D LUT look", value: (clip.lut_strength ?? 1) * 100, defaultValue: 100, min: 0, max: 100, step: 2, unit: "%", decimals: 0,
            onLive: (v) => { clip.lut_strength = v / 100; this.app.preview.renderStageAt(this.app.playheadMs); },
            onCommit: () => this.app.commitProject("Adjust LUT intensity"),
          }),
        ])
      );

      // 6. Basic Color & Exposure
      const colorBody = [
        this.makeParamRow({ label: "Saturation", tooltip: "0% = grayscale, 100% = original, 200% = vivid", value: (clip.saturation ?? 1) * 100, defaultValue: 100, min: 0, max: 200, step: 5, unit: "%", decimals: 0, onLive: (v) => { clip.saturation = v / 100; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust saturation") }),
        this.makeParamRow({ label: "Contrast", tooltip: "Adjust dynamic range between shadows and highlights", value: (clip.contrast ?? 1) * 100, defaultValue: 100, min: 50, max: 200, step: 5, unit: "%", decimals: 0, onLive: (v) => { clip.contrast = v / 100; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust contrast") }),
        this.makeParamRow({ label: "Brightness", tooltip: "Lift or darken overall clip exposure", value: (clip.brightness ?? 0) * 100, defaultValue: 0, min: -50, max: 50, step: 2, unit: "%", decimals: 0, onLive: (v) => { clip.brightness = v / 100; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust brightness") }),
        el("label", { class: "toggle-row", "data-tip": "Invert Colors::Create a negative/cursed color flash effect" }, [
          el("span", { text: "Invert Colors" }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(clip.invert_cursed),
            onChange: (e) => { clip.invert_cursed = e.target.checked; this.app.commitProject("Toggle invert FX"); },
          }),
        ]),
      ];
      if (clip.kind === "fx") {
        colorBody.push(
          this.makeParamRow({ label: "Vignette Strength", tooltip: "Darken frame edges for dramatic focus", value: (clip.vignette_strength ?? 0) * 100, defaultValue: 70, min: 0, max: 95, step: 5, unit: "%", decimals: 0, onLive: (v) => { clip.vignette_mode = v > 0 ? "soft" : "none"; clip.vignette_strength = v / 100; this.app.preview.renderStageAt(this.app.playheadMs); }, onCommit: () => this.app.commitProject("Adjust vignette") })
        );
      }
      this.inspBody.appendChild(
        makeAccordion(clip.kind === "fx" ? `FX Clip: ${clip.label}` : "Basic Exposure", false, colorBody,
          el("button", {
            class: "btn compact", style: "height:22px;padding:0 7px", text: "Reset",
            onClick: (e) => { e.preventDefault(); e.stopPropagation(); clip.saturation = 1; clip.contrast = 1; clip.brightness = 0; clip.invert_cursed = false; this.app.commitProject("Reset basic exposure"); },
          })
        )
      );
    }

    this.inspBody.appendChild(
      makeAccordion("Add Adjustment FX Clip", false, [
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Vignette", onClick: () => this.app.addFxClip("Vignette", { vignette_mode: "soft", vignette_strength: 0.72 }) }),
          el("button", { class: "btn compact", text: "Grayscale", onClick: () => this.app.addFxClip("Grayscale", { saturation: 0 }) }),
          el("button", { class: "btn compact", text: "High Contrast", onClick: () => this.app.addFxClip("High Contrast", { contrast: 1.45, saturation: 1.25 }) }),
          el("button", { class: "btn compact", text: "Invert", onClick: () => this.app.addFxClip("Invert", { invert_cursed: true }) }),
        ]),
      ])
    );
  }

  ensureAudioFxNode(target, kind) {
    if (!Array.isArray(target.audio_fx)) target.audio_fx = [];
    let node = target.audio_fx.find((n) => n && n.kind === kind);
    if (!node) {
      node = createAudioFxNode(kind, { enabled: false });
      target.audio_fx.push(node);
    }
    return node;
  }

  renderAudioTab() {
    const proj = this.app.project;
    const am = proj.audio_master;
    const targetClip = this.app.getActiveAudioOrVideoClip();
    const targetTrack = proj.tracks.find((t) => t.id === this.app.activeTrackId && t.kind === "audio") || proj.tracks.find((t) => t.kind === "audio");
    const fxOwner = targetClip || targetTrack || am;

    // 1. 8-Band Parametric EQ Graph (VEGAS Modern Equalizer style)
    const eqMount = el("div");
    const eqBands = Array.isArray(fxOwner.eq_bands) && fxOwner.eq_bands.length ? fxOwner.eq_bands : defaultEqBands();
    const analyser = this.app.preview.audioEngine.getEqAnalyser(targetClip?.id || null);
    const eqDisp = renderParametricEqUi(eqMount, eqBands, analyser, {
      enabled: fxOwner.eq_enabled !== false,
      onLive: (nextBands, enabled) => {
        fxOwner.eq_bands = nextBands;
        fxOwner.eq_enabled = enabled;
      },
      onCommit: (nextBands, enabled) => {
        fxOwner.eq_bands = nextBands;
        fxOwner.eq_enabled = enabled;
        this.app.commitProject("Edit 8-Band Parametric EQ");
      },
    });
    if (eqDisp) this._rightDisposers.push(eqDisp);
    this.inspBody.appendChild(
      makeAccordion(`8-Band Parametric EQ (${targetClip ? targetClip.label || "Clip" : targetTrack ? targetTrack.name : "Master"})`, true, [eqMount])
    );

    // 2. Voice Cleanup (Voice Isolation, Background Noise Removal, 50/60 Hz Hum Removal)
    const vIso = this.ensureAudioFxNode(fxOwner, "voice_isolation");
    const nRem = this.ensureAudioFxNode(fxOwner, "noise_removal");
    const hRem = this.ensureAudioFxNode(fxOwner, "hum_removal");
    this.inspBody.appendChild(
      makeAccordion("Voice Cleanup & Restoration", false, [
        el("label", { class: "toggle-row", "data-tip": "Voice Isolation::Attenuate non-speech game/room ambience (opt-in; high settings may introduce speech artefacts)" }, [
          el("span", { text: "Voice Isolation" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(vIso.enabled), onChange: (e) => { vIso.enabled = e.target.checked; this.app.commitProject("Toggle Voice Isolation"); } }),
        ]),
        vIso.enabled
          ? this.makeParamRow({ label: "Isolation Amount", tooltip: "Attenuation intensity for background sound", value: (vIso.amount ?? 0.5) * 100, defaultValue: 50, min: 0, max: 100, step: 2, unit: "%", decimals: 0, onLive: (v) => { vIso.amount = v / 100; }, onCommit: () => this.app.commitProject("Adjust Voice Isolation") })
          : null,
        el("label", { class: "toggle-row", "data-tip": "Noise Removal::Reduce steady fan, AC, or mic hiss" }, [
          el("span", { text: "Background Noise Removal" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(nRem.enabled), onChange: (e) => { nRem.enabled = e.target.checked; this.app.commitProject("Toggle Noise Removal"); } }),
        ]),
        nRem.enabled
          ? this.makeParamRow({ label: "Noise Reduction", tooltip: "Steady noise floor attenuation", value: (nRem.amount ?? 0.45) * 100, defaultValue: 45, min: 0, max: 100, step: 2, unit: "%", decimals: 0, onLive: (v) => { nRem.amount = v / 100; }, onCommit: () => this.app.commitProject("Adjust Noise Removal") })
          : null,
        el("label", { class: "toggle-row", "data-tip": "Hum Removal::Notch out 50Hz or 60Hz mains electrical hum" }, [
          el("span", { text: "50 / 60 Hz Hum Removal" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(hRem.enabled), onChange: (e) => { hRem.enabled = e.target.checked; this.app.commitProject("Toggle Hum Removal"); } }),
        ]),
        hRem.enabled
          ? el("div", { class: "seg-group" }, [
              el("button", { class: "seg-btn" + ((hRem.freq_hz || 60) === 50 ? " active" : ""), text: "50 Hz (EU/JP)", onClick: () => { hRem.freq_hz = 50; this.app.commitProject("Set 50 Hz hum filter"); } }),
              el("button", { class: "seg-btn" + ((hRem.freq_hz || 60) === 60 ? " active" : ""), text: "60 Hz (US/JP)", onClick: () => { hRem.freq_hz = 60; this.app.commitProject("Set 60 Hz hum filter"); } }),
            ])
          : null,
      ])
    );

    // 3. Dynamics: Compressor, Noise Gate & True-Peak Limiter
    const comp = this.ensureAudioFxNode(fxOwner, "compressor");
    const gate = this.ensureAudioFxNode(fxOwner, "gate");
    const lim = this.ensureAudioFxNode(fxOwner, "limiter");
    this.inspBody.appendChild(
      makeAccordion("Compressor, Noise Gate & Limiter", false, [
        el("label", { class: "toggle-row", "data-tip": "Dynamics Compressor::Smooth out quiet speech and loud shouts" }, [
          el("span", { text: "Compressor" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(comp.enabled), onChange: (e) => { comp.enabled = e.target.checked; this.app.commitProject("Toggle Compressor"); } }),
        ]),
        ...(comp.enabled
          ? [
              this.makeParamRow({ label: "Threshold", value: comp.threshold_db ?? -18, defaultValue: -18, min: -48, max: 0, step: 0.5, unit: "dB", decimals: 1, onLive: (v) => { comp.threshold_db = v; }, onCommit: () => this.app.commitProject("Adjust compressor threshold") }),
              this.makeParamRow({ label: "Ratio", value: comp.ratio ?? 4, defaultValue: 4, min: 1, max: 20, step: 0.5, unit: ":1", decimals: 1, onLive: (v) => { comp.ratio = v; }, onCommit: () => this.app.commitProject("Adjust compressor ratio") }),
              this.makeParamRow({ label: "Attack", value: comp.attack_ms ?? 8, defaultValue: 8, min: 1, max: 120, step: 1, unit: "ms", decimals: 0, onLive: (v) => { comp.attack_ms = v; }, onCommit: () => this.app.commitProject("Adjust compressor attack") }),
              this.makeParamRow({ label: "Release", value: comp.release_ms ?? 140, defaultValue: 140, min: 20, max: 800, step: 10, unit: "ms", decimals: 0, onLive: (v) => { comp.release_ms = v; }, onCommit: () => this.app.commitProject("Adjust compressor release") }),
              this.makeParamRow({ label: "Makeup Gain", value: comp.makeup_db ?? 2, defaultValue: 2, min: -6, max: 18, step: 0.5, unit: "dB", decimals: 1, onLive: (v) => { comp.makeup_db = v; }, onCommit: () => this.app.commitProject("Adjust makeup gain") }),
            ]
          : []),
        el("label", { class: "toggle-row", "data-tip": "Noise Gate / Expander::Attenuate quiet sections below threshold" }, [
          el("span", { text: "Noise Gate" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(gate.enabled), onChange: (e) => { gate.enabled = e.target.checked; this.app.commitProject("Toggle Noise Gate"); } }),
        ]),
        ...(gate.enabled
          ? [
              this.makeParamRow({ label: "Gate Threshold", value: gate.threshold_db ?? -42, defaultValue: -42, min: -72, max: -10, step: 1, unit: "dB", decimals: 0, onLive: (v) => { gate.threshold_db = v; }, onCommit: () => this.app.commitProject("Adjust gate threshold") }),
              this.makeParamRow({ label: "Gate Range", value: gate.range_db ?? -40, defaultValue: -40, min: -80, max: 0, step: 2, unit: "dB", decimals: 0, onLive: (v) => { gate.range_db = v; }, onCommit: () => this.app.commitProject("Adjust gate range") }),
            ]
          : []),
        el("label", { class: "toggle-row", "data-tip": "True-Peak Limiter::Hard safety ceiling preventing digital clipping" }, [
          el("span", { text: "True-Peak Limiter" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(lim.enabled), onChange: (e) => { lim.enabled = e.target.checked; this.app.commitProject("Toggle Limiter"); } }),
        ]),
        lim.enabled
          ? this.makeParamRow({ label: "Limiter Ceiling", value: lim.ceiling_db ?? -1, defaultValue: -1, min: -12, max: 0, step: 0.2, unit: "dB", decimals: 1, onLive: (v) => { lim.ceiling_db = v; }, onCommit: () => this.app.commitProject("Adjust limiter ceiling") })
          : null,
      ])
    );

    // 4. Channel Configuration, Pitch & Loudness Analysis (selected clip)
    if (targetClip) {
      const chBody = [
        el("div", { class: "ctrl-row" }, [
          el("label", { class: "ctrl-label", text: "Channel Configuration" }),
          el("select", {
            class: "select-input",
            "data-tip": "Channel Config::Fix single-sided mics with Left-Only/Right-Only, convert to Mono, or Swap L/R",
            onChange: (e) => { targetClip.audio_channel_mode = e.target.value; this.app.commitProject("Change audio channels"); },
          }, [
            ["stereo", "Stereo (L/R)"],
            ["mono", "Mono (Sum L+R)"],
            ["dual_mono", "Dual Mono"],
            ["left_only", "Left Only → Both"],
            ["right_only", "Right Only → Both"],
            ["swap", "Swap Left / Right"],
          ].map(([v, t]) => el("option", { value: v, text: t, selected: (targetClip.audio_channel_mode || "stereo") === v }))),
        ]),
        this.makeParamRow({ label: "Clip Gain", value: targetClip.gain_db ?? 0, defaultValue: 0, min: -24, max: 12, step: 0.5, unit: "dB", decimals: 1, onLive: (v) => { targetClip.gain_db = v; }, onCommit: () => this.app.commitProject("Adjust clip gain") }),
        this.makeParamRow({ label: "Stereo Pan", value: (targetClip.pan ?? 0) * 100, defaultValue: 0, min: -100, max: 100, step: 2, unit: "%", decimals: 0, onLive: (v) => { targetClip.pan = v / 100; }, onCommit: () => this.app.commitProject("Adjust clip pan") }),
        this.makeParamRow({ label: "Pitch Shift", value: targetClip.pitch_semitones ?? 0, defaultValue: 0, min: -12, max: 12, step: 0.5, unit: "st", decimals: 1, onLive: (v) => { targetClip.pitch_semitones = v; }, onCommit: () => this.app.commitProject("Adjust clip pitch") }),
        el("label", { class: "toggle-row", "data-tip": "Preserve Pitch::Keep natural voice pitch when time-stretching clip speed" }, [
          el("span", { text: "Preserve Pitch on Retime" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: targetClip.preserve_pitch !== false, onChange: (e) => { targetClip.preserve_pitch = e.target.checked; this.app.commitProject("Toggle preserve pitch"); } }),
        ]),
        el("label", { class: "toggle-row", "data-tip": "Invert Phase::Flip polarity 180° to resolve multi-mic phase cancellation" }, [
          el("span", { text: "Invert Phase (180°)" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(targetClip.invert_phase), onChange: (e) => { targetClip.invert_phase = e.target.checked; this.app.commitProject("Toggle invert phase"); } }),
        ]),
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact",
            text: "Analyze Peak / LUFS",
            "data-tip": "Analyze Audio::Measure clip peak dB and integrated LUFS via FFmpeg ebur128",
            onClick: () => this.app.analyzeClipAudio(targetClip, false),
          }),
          el("button", {
            class: "btn compact primary",
            text: `Normalize (${Number(am.target_lufs ?? -14).toFixed(0)} LUFS)`,
            "data-tip": "One-Click Normalize::Measure integrated LUFS and set clip gain to reach your selected loudness target",
            onClick: () => this.app.analyzeClipAudio(targetClip, true),
          }),
          el("button", {
            class: "btn compact",
            text: "Expand Audio (J/L)",
            "data-tip": "Detach / Expand Audio::Split embedded video audio onto its own linked audio track for J/L cuts",
            onClick: () => this.app.expandClipAudio(targetClip),
          }),
        ]),
      ];

      // Per-Component (Left / Right) Independent Channel Processing (Section 9J)
      const ensureComp = (chName) => {
        if (!Array.isArray(targetClip.audio_components)) targetClip.audio_components = [];
        let c = targetClip.audio_components.find((x) => x.channel === chName);
        if (!c) {
          c = { channel: chName, enabled: true, gain_db: 0, eq_enabled: false, eq_bands: [], voice_isolation: 0, noise_removal: 0, hum_removal: 0 };
          targetClip.audio_components.push(c);
        }
        return c;
      };
      const compL = ensureComp("left");
      const compR = ensureComp("right");
      const compRows = [];
      for (const [lbl, comp] of [["Left Channel (L)", compL], ["Right Channel (R)", compR]]) {
        compRows.push(
          el("label", { class: "toggle-row", "data-tip": `${lbl} Component::Enable or mute this individual audio channel independently` }, [
            el("span", { text: lbl }),
            el("input", {
              type: "checkbox",
              class: "switch-input",
              role: "switch",
              checked: comp.enabled !== false,
              onChange: (e) => { comp.enabled = e.target.checked; this.app.commitProject(`Toggle ${lbl}`); },
            }),
          ]),
          this.makeParamRow({
            label: `${lbl.split(" ")[0]} Gain`,
            value: comp.gain_db ?? 0,
            defaultValue: 0,
            min: -24,
            max: 12,
            step: 0.5,
            unit: "dB",
            decimals: 1,
            onLive: (v) => { comp.gain_db = v; },
            onCommit: () => this.app.commitProject(`Adjust ${lbl} gain`),
          }),
          this.makeParamRow({
            label: `${lbl.split(" ")[0]} Noise / Hum`,
            value: (comp.noise_removal ?? 0) * 100,
            defaultValue: 0,
            min: 0,
            max: 100,
            step: 5,
            unit: "%",
            decimals: 0,
            onLive: (v) => { comp.noise_removal = v / 100; comp.hum_removal = v / 100; },
            onCommit: () => this.app.commitProject(`Adjust ${lbl} cleanup`),
          })
        );
      }

      this.inspBody.appendChild(makeAccordion("Channel Config, Pitch & Analysis", false, chBody));
      this.inspBody.appendChild(makeAccordion("Audio Components (Per-Channel L / R)", false, compRows));
    }

    // 4B. Reorderable Audio FX Chain & Saveable Presets (Section 4E1)
    if (!Array.isArray(fxOwner.audio_fx)) fxOwner.audio_fx = [];
    const afxPresets = (proj.fx_presets || []).filter((p) => p.kind === "audio_fx");
    const afxRows = [
      el("div", { class: "action-strip" }, [
        el("select", {
          class: "select-input",
          style: "flex:1;height:28px",
          "aria-label": "Apply audio FX preset",
          onChange: (e) => {
            const p = afxPresets.find((x) => x.id === e.target.value);
            if (!p) return;
            fxOwner.audio_fx = structuredClone(p.audio_fx || []);
            e.target.value = "";
            this.app.commitProject(`Apply Audio FX Preset: ${p.name}`);
          },
        }, [
          el("option", { value: "", text: afxPresets.length ? "Apply Audio FX Preset…" : "No Audio FX Presets" }),
          ...afxPresets.map((p) => el("option", { value: p.id, text: p.name })),
        ]),
        el("button", {
          class: "btn compact",
          text: "Save Chain",
          "data-tip": "Save Audio FX Preset::Save current audio FX chain order and settings as a reusable preset",
          onClick: () => {
            const name = window.prompt("Audio FX Preset name:", `Voice Chain ${(afxPresets.length || 0) + 1}`);
            if (!name || !name.trim()) return;
            if (!proj.fx_presets) proj.fx_presets = [];
            proj.fx_presets.push({
              id: `afxp_${Date.now()}`,
              name: name.trim(),
              kind: "audio_fx",
              audio_fx: structuredClone(fxOwner.audio_fx || []),
            });
            this.app.commitProject(`Save Audio FX Preset: ${name.trim()}`);
          },
        }),
      ]),
      ...(fxOwner.audio_fx.length
        ? fxOwner.audio_fx.map((fx, idx) =>
            el("div", { style: "display:flex;align-items:center;gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:5px;background:var(--bg-elevated)" }, [
              el("input", {
                type: "checkbox",
                checked: Boolean(fx.enabled),
                "aria-label": `Toggle ${fx.kind}`,
                onChange: (e) => { fx.enabled = e.target.checked; this.app.commitProject(`Toggle ${fx.kind}`); },
              }),
              el("span", { style: "flex:1;font-size:12px;color:var(--text);font-weight:600", text: String(fx.kind || "fx").replace(/_/g, " ") }),
              el("button", {
                class: "btn compact",
                text: "↑",
                disabled: idx === 0,
                onClick: () => {
                  const arr = fxOwner.audio_fx;
                  [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                  this.app.commitProject("Reorder audio FX up");
                },
              }),
              el("button", {
                class: "btn compact",
                text: "↓",
                disabled: idx === fxOwner.audio_fx.length - 1,
                onClick: () => {
                  const arr = fxOwner.audio_fx;
                  [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                  this.app.commitProject("Reorder audio FX down");
                },
              }),
            ])
          )
        : [el("div", { class: "panel-meta", text: "Enable any Voice Cleanup, Dynamics, or Creative FX below to manage chain order." })]),
    ];
    this.inspBody.appendChild(makeAccordion(`Audio FX Chain Order (${fxOwner.audio_fx.filter((x) => x.enabled).length} active)`, false, afxRows));

    // 5. Creative Audio FX (Reverb, Delay/Echo, Distortion, Bitcrusher)
    const rev = this.ensureAudioFxNode(fxOwner, "reverb");
    const dly = this.ensureAudioFxNode(fxOwner, "delay");
    const dst = this.ensureAudioFxNode(fxOwner, "distortion");
    const bit = this.ensureAudioFxNode(fxOwner, "bitcrusher");
    this.inspBody.appendChild(
      makeAccordion("Creative Audio FX", false, [
        el("label", { class: "toggle-row" }, [
          el("span", { text: "Reverb (Room / Hall)" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(rev.enabled), onChange: (e) => { rev.enabled = e.target.checked; this.app.commitProject("Toggle Reverb"); } }),
        ]),
        ...(rev.enabled
          ? [
              this.makeParamRow({ label: "Reverb Mix", value: (rev.wet ?? 0.25) * 100, defaultValue: 25, min: 0, max: 100, step: 2, unit: "%", decimals: 0, onLive: (v) => { rev.wet = v / 100; }, onCommit: () => this.app.commitProject("Adjust reverb mix") }),
              this.makeParamRow({ label: "Decay", value: rev.decay_s ?? 1.6, defaultValue: 1.6, min: 0.2, max: 5.5, step: 0.1, unit: "s", decimals: 1, onLive: (v) => { rev.decay_s = v; }, onCommit: () => this.app.commitProject("Adjust reverb decay") }),
            ]
          : []),
        el("label", { class: "toggle-row" }, [
          el("span", { text: "Delay / Echo" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(dly.enabled), onChange: (e) => { dly.enabled = e.target.checked; this.app.commitProject("Toggle Delay"); } }),
        ]),
        ...(dly.enabled
          ? [
              this.makeParamRow({ label: "Delay Time", value: dly.delay_ms ?? 280, defaultValue: 280, min: 20, max: 1500, step: 10, unit: "ms", decimals: 0, onLive: (v) => { dly.delay_ms = v; }, onCommit: () => this.app.commitProject("Adjust delay time") }),
              this.makeParamRow({ label: "Feedback", value: (dly.feedback ?? 0.35) * 100, defaultValue: 35, min: 0, max: 85, step: 2, unit: "%", decimals: 0, onLive: (v) => { dly.feedback = v / 100; }, onCommit: () => this.app.commitProject("Adjust delay feedback") }),
              this.makeParamRow({ label: "Delay Mix", value: (dly.wet ?? 0.28) * 100, defaultValue: 28, min: 0, max: 100, step: 2, unit: "%", decimals: 0, onLive: (v) => { dly.wet = v / 100; }, onCommit: () => this.app.commitProject("Adjust delay mix") }),
            ]
          : []),
        el("label", { class: "toggle-row" }, [
          el("span", { text: "Distortion (Limiter-Safe)" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(dst.enabled), onChange: (e) => { dst.enabled = e.target.checked; this.app.commitProject("Toggle Distortion"); } }),
        ]),
        dst.enabled
          ? this.makeParamRow({ label: "Drive", value: dst.drive ?? 18, defaultValue: 18, min: 1, max: 60, step: 1, unit: "", decimals: 0, onLive: (v) => { dst.drive = v; }, onCommit: () => this.app.commitProject("Adjust distortion drive") })
          : null,
        el("label", { class: "toggle-row" }, [
          el("span", { text: "Bitcrusher (Lo-Fi)" }),
          el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(bit.enabled), onChange: (e) => { bit.enabled = e.target.checked; this.app.commitProject("Toggle Bitcrusher"); } }),
        ]),
        bit.enabled
          ? this.makeParamRow({ label: "Bit Depth", value: bit.bits ?? 8, defaultValue: 8, min: 3, max: 16, step: 1, unit: "bit", decimals: 0, onLive: (v) => { bit.bits = v; }, onCommit: () => this.app.commitProject("Adjust bit depth") })
          : null,
      ])
    );

    // 6. Audio Buses, Sidechain Auto-Ducking & Role Stems
    if (!Array.isArray(proj.audio_buses) || proj.audio_buses.length === 0) {
      proj.audio_buses = [
        { id: "dialogue", name: "Dialogue", role: "dialogue", gain_db: 0, pan: 0, muted: false, solo: false },
        { id: "music", name: "Music", role: "music", gain_db: 0, pan: 0, muted: false, solo: false, sidechain_source_bus_id: "dialogue", duck_threshold_db: -28, duck_amount_db: -12, duck_attack_ms: 25, duck_release_ms: 260 },
        { id: "game", name: "Game", role: "game", gain_db: 0, pan: 0, muted: false, solo: false },
        { id: "sfx", name: "SFX", role: "sfx", gain_db: 0, pan: 0, muted: false, solo: false },
      ];
    }
    const busRows = [];
    for (const bus of proj.audio_buses) {
      busRows.push(
        this.makeParamRow({
          label: `${bus.name} Bus`,
          tooltip: `Submix bus gain for all tracks routed to ${bus.name}`,
          value: bus.gain_db ?? 0, defaultValue: 0, min: -24, max: 12, step: 0.5, unit: "dB", decimals: 1,
          onLive: (v) => { bus.gain_db = v; },
          onCommit: () => this.app.commitProject(`Adjust ${bus.name} bus gain`),
        })
      );
      if (bus.id === "music" || bus.id === "game") {
        const duckOn = Boolean(bus.sidechain_source_bus_id);
        busRows.push(
          el("label", { class: "toggle-row", "data-tip": `Sidechain Duck ${bus.name}::Automatically duck ${bus.name} beneath Dialogue bus` }, [
            el("span", { text: `Sidechain Duck ${bus.name} (Dialogue)` }),
            el("input", {
              type: "checkbox", class: "switch-input", role: "switch", checked: duckOn,
              onChange: (e) => {
                bus.sidechain_source_bus_id = e.target.checked ? "dialogue" : "";
                this.app.commitProject(`Toggle ${bus.name} sidechain ducking`);
              },
            }),
          ])
        );
      }
    }
    busRows.push(
      el("button", {
        class: "btn compact",
        text: "Export Role WAV Stems…",
        "data-tip": "Export Stems::Open Batch Export / Render with Role WAV Stems enabled",
        onClick: () => openRegionsAndBatchExportDialog(this.app, { initialTab: "queue" }),
      })
    );
    this.inspBody.appendChild(makeAccordion("Audio Buses & Role Stems", false, busRows));

    // 7. Master Output Bus & Track Routing
    this.inspBody.appendChild(
      makeAccordion("Master Output Bus", false, [
        this.makeParamRow({
          label: "Master Volume", tooltip: "Global preview & master gain (0% to 150%)", value: (am.master_volume ?? 1) * 100, defaultValue: 100, min: 0, max: 150, step: 5, unit: "%", decimals: 0,
          onLive: (v) => { am.master_volume = v / 100; this.app.setVolume(v / 100); },
          onCommit: () => this.app.commitProject("Set master volume"),
        }),
        this.makeParamRow({
          label: "High-Pass Filter", tooltip: "Cuts low mic rumble below this frequency (80-100 Hz typical for voice)", value: am.hpf_hz ?? 90, defaultValue: 90, min: 20, max: 250, step: 5, unit: "Hz", decimals: 0,
          onLive: (v) => { am.hpf_hz = v; },
          onCommit: () => this.app.commitProject("Set HPF frequency"),
        }),
        el("label", { class: "toggle-row", "data-tip": "Peak Limiter::Prevents sudden loud screams or laugh peaks from clipping on export" }, [
          el("span", { text: "Peak Limiter / Scream Guard" }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(am.scream_compressor),
            onChange: (e) => { am.scream_compressor = e.target.checked; this.app.commitProject("Toggle peak limiter"); },
          }),
        ]),
        el("label", { class: "toggle-row", "data-tip": "Loudness Normalization::Normalize final rendered mix to your target LUFS loudness" }, [
          el("span", { text: `Normalize Loudness (${Number(am.target_lufs ?? -14).toFixed(1)} LUFS)` }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(am.normalize_lufs),
            onChange: (e) => { am.normalize_lufs = e.target.checked; this.app.commitProject("Toggle LUFS normalization"); },
          }),
        ]),
        this.makeParamRow({
          label: "Target Loudness",
          tooltip: "Delivery LUFS target (-14 YouTube/Twitch, -16 Podcasts, -23 Broadcast)",
          value: am.target_lufs ?? -14,
          defaultValue: -14,
          min: -24,
          max: -6,
          step: 0.5,
          unit: " LUFS",
          decimals: 1,
          onLive: (v) => { am.target_lufs = v; },
          onCommit: () => this.app.commitProject("Set target LUFS"),
        }),
        this.makeParamRow({
          label: "True-Peak Ceiling",
          tooltip: "Hard true-peak output ceiling in dBTP",
          value: am.limiter_ceiling_dbtp ?? -1.0,
          defaultValue: -1.0,
          min: -6,
          max: -0.1,
          step: 0.1,
          unit: " dBTP",
          decimals: 1,
          onLive: (v) => { am.limiter_ceiling_dbtp = v; },
          onCommit: () => this.app.commitProject("Set true-peak ceiling"),
        }),
      ])
    );
  }

  renderLogTab() {
    // 1. Version Snapshots & Crash Recovery
    this.inspBody.appendChild(
      makeAccordion("Versions & Crash Recovery", true, [
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact primary",
            text: "Save Version",
            "data-tip": "Save Version Snapshot|Ctrl+Alt+S|Create a named editorial recovery checkpoint",
            onClick: () => saveVersionSnapshot(this.app),
          }),
          el("button", {
            class: "btn compact",
            text: "Recovery Snapshots…",
            "data-tip": "Recovery & Versions::Inspect and restore rolling autosave or manual version snapshots",
            onClick: () => openRecoveryAndVersionsDialog(this.app),
          }),
        ]),
      ])
    );

    // 2. Undo History
    const undoList = this.app.undoItems || [];
    this.inspBody.appendChild(
      makeAccordion(
        `Undo History (${undoList.length})`,
        true,
        undoList.length
          ? undoList.map((u, idx) =>
              el("button", {
                class: "undo-btn",
                text: `${idx === 0 ? "● " : "· "}${u.label}`,
                "data-tip": `Undo ${idx + 1} step(s)::Click to step back to before "${u.label}"`,
                onClick: async () => {
                  for (let k = 0; k <= idx; k++) await this.app.undo();
                },
              })
            )
          : [el("div", { class: "panel-meta", text: "No undo steps recorded yet." })],
        el("div", { class: "ctrl-inline" }, [
          el("button", { class: "btn compact", style: "height:22px;padding:0 7px", text: "Undo", disabled: !this.app.canUndo, onClick: (e) => { e.preventDefault(); e.stopPropagation(); this.app.undo(); } }),
          el("button", { class: "btn compact", style: "height:22px;padding:0 7px", text: "Redo", disabled: !this.app.canRedo, onClick: (e) => { e.preventDefault(); e.stopPropagation(); this.app.redo(); } }),
        ])
      )
    );

    // 3. Activity Log
    const logs = [...(this.app.activityLog || [])].reverse();
    this.inspBody.appendChild(
      makeAccordion(
        `Activity Log (${logs.length})`,
        true,
        logs.length
          ? logs.map((item) =>
              el("div", { class: "log-item" }, [
                el("div", { class: "log-item-head" }, [
                  el("span", { class: `log-title ${item.tone}`, text: item.title }),
                  el("span", { class: "sub-item-time", text: item.time_str }),
                ]),
                item.detail ? el("div", { class: "log-detail", text: item.detail }) : null,
              ])
            )
          : [el("div", { class: "empty-hint", text: "No activity recorded yet." })],
        el("button", {
          class: "btn compact",
          style: "height:22px;padding:0 7px",
          text: "Clear",
          "data-tip": "Clear Log::Clear session activity entries",
          onClick: async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const st = await api.clearLog();
            this.app.applyBackendState(st);
          },
        })
      )
    );
  }
}

export { FADE_CURVES, detectOverlaps };
