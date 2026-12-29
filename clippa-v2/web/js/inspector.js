// Left Dock (Captions, Media Bin, Speakers), Right Inspector (Text, Motion, Pan/Crop, FX, Audio, Log),
// Visual Color Swatch Presets, Generalized NLE Parameter Rows, and Floating Studio Tooltip System.

import { api, fmtTime } from "./api.js";
import { resolveSubStyle } from "./preview.js";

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

/** Build a CSS text-shadow approximation of stacked outlines + drop shadow for live preset swatch previews. */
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

/** Global floating tooltip listener for every [data-tip] element in the studio. */
export function initTooltipSystem() {
  const tipEl = document.getElementById("studio-tooltip");
  const tipTitle = document.getElementById("tip-title");
  const tipKbd = document.getElementById("tip-kbd");
  const tipDesc = document.getElementById("tip-desc");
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
    if (y + br.height > window.innerHeight - 8) y = tr.top - br.height - 8;
    x = Math.max(8, Math.min(window.innerWidth - br.width - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - br.height - 8, y));
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
  };

  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (!t) { hide(); return; }
    if (t === curTarget) return;
    clearTimeout(timer);
    curTarget = t;
    timer = setTimeout(() => show(t), 260);
  });
  document.addEventListener("pointerout", (e) => {
    if (!curTarget) return;
    const rel = e.relatedTarget?.closest?.("[data-tip]");
    if (rel !== curTarget) hide();
  });
  document.addEventListener("pointerdown", hide);
  document.addEventListener("scroll", hide, true);
}

export class InspectorView {
  constructor(app) {
    this.app = app;
    this.leftBody = document.getElementById("left-body");
    this.leftMeta = document.getElementById("left-meta");
    this.inspBody = document.getElementById("insp-body");
    this.inspMeta = document.getElementById("insp-meta");
    this.inspTarget = document.getElementById("insp-target");
    this.subEditor = document.getElementById("sub-text-editor");
    this.subEditorTc = document.getElementById("sub-editor-tc");
    this.captionSearch = "";
    this.captionSpeakerFilter = "all";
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
    const tab = this.app.leftTab;
    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      const active = b.dataset.leftTab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    this.leftBody.setAttribute("aria-labelledby", `tab-left-${tab}`);
    this.leftBody.innerHTML = "";
    const proj = this.app.project;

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
      if (!proj.assets.length) {
        this.leftBody.appendChild(
          el("div", { class: "empty-hint", text: "No media files yet. Use + Video, + Image, or + Audio above." })
        );
      } else {
        for (const ast of proj.assets) {
          this.leftBody.appendChild(
            el("div", { class: "speaker-row" }, [
              el("div", { class: "sub-item-top" }, [
                el("span", { class: "badge", text: ast.kind.toUpperCase() }),
                el("span", { class: "sub-item-time", text: `${ast.width}×${ast.height} · ${fmtTime(ast.duration_ms)}` }),
              ]),
              el("div", { class: "sub-item-text", text: ast.name, "data-tip": ast.path || ast.name }),
              el("div", { class: "action-strip" }, [
                el("button", {
                  class: "btn compact",
                  text: "Insert at Playhead",
                  "data-tip": "Insert Clip::Place this asset on a matching track at the playhead",
                  onClick: () => this.app.insertAssetAtPlayhead(ast),
                }),
                el("button", {
                  class: "btn compact danger",
                  text: "Remove",
                  "data-tip": "Remove Asset::Remove this asset and its clips from the project",
                  onClick: () => this.app.removeAsset(ast.id),
                }),
              ]),
            ])
          );
        }
      }
    } else {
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
    }

    this.syncSubEditor();
  }

  renderLeftListOnly() {
    const wrap = document.getElementById("left-cap-list-wrap");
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
            : "No captions yet. Click + Caption, import SRT/ASS/VTT, or run Whisper AI.",
        })
      );
      return;
    }

    const list = el("div", { class: "caption-list" });
    const overlaps = new Set(this.app.overlappingIds || []);
    for (const sub of filtered) {
      const sp = proj.speakers.find((s) => s.id === sub.speaker_id);
      const isOv = overlaps.has(sub.id);
      const item = el(
        "button",
        {
          class: "sub-item" + (sub.id === this.app.selectedSubId ? " selected" : "") + (isOv ? " overlap" : ""),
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
    const ids = ["btn-sub-scream", "btn-sub-snap", "btn-sub-chain", "btn-sub-dup", "btn-sub-merge", "btn-sub-del"];
    for (const id of ids) {
      const b = document.getElementById(id);
      if (b) b.disabled = id === "btn-sub-del" ? (!hasSub && !this.app.selectedClipId) : !hasSub;
    }
    if (sub) {
      if (document.activeElement !== this.subEditor) {
        this.subEditor.value = sub.text || "";
      }
      this.subEditor.disabled = false;
      this.subEditorTc.textContent = `${fmtTime(sub.start_ms)} – ${fmtTime(sub.end_ms)}`;
      document.getElementById("btn-sub-scream").classList.toggle("active", Boolean(sub.scream_active));
    } else {
      this.subEditor.value = "";
      this.subEditor.disabled = true;
      this.subEditorTc.textContent = "No selection";
      document.getElementById("btn-sub-scream").classList.remove("active");
    }
  }

  updateTargetBanner() {
    const tab = this.app.inspTab;
    const proj = this.app.project;
    this.inspTarget.innerHTML = "";
    let kind = "Target";
    let label = "Project Default";
    let resetFn = null;

    if (tab === "text" || tab === "motion") {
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
      kind = "Mixer";
      label = "Master + Tracks";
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
    const tab = this.app.inspTab;
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      const active = b.dataset.inspTab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    this.inspBody.setAttribute("aria-labelledby", `tab-insp-${tab}`);
    const labels = { text: "Text Style", motion: "Track Motion", crop: "Pan & Crop", fx: "Effects", audio: "Audio Mixer", log: "History & Log" };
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
        style: resolveSubStyle(proj, sub),
        commit: (next, label = "Edit style") => { sub.style_override = next; this.app.commitProject(label); },
        live: (next) => { sub.style_override = next; this.app.preview.renderOverlay(); },
      };
    }
    const tr = proj.tracks.find((t) => t.id === this.app.activeTrackId && t.kind === "subtitle");
    const target = tr ? tr.style : proj.default_style;
    return {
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

    // 1. Visual Color & Style Swatches (NO weird text titles!)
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

    // 5. Placement Anchor Grid & Entry/Exit Transitions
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

    this.inspBody.appendChild(
      makeAccordion("Placement & Transitions", false, [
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
              "data-tip": "Entry Transition::Automatic entrance animation synced to export",
              onChange: (e) => { st.transition = { ...tr, entry: e.target.value }; ed.commit(st, "Change entry transition"); },
            }, transOpts.map(([v, t]) => el("option", { value: v, text: t, selected: tr.entry === v }))),
          ]),
          el("div", { class: "ctrl-row" }, [
            el("label", { class: "ctrl-label", text: "Exit Animation" }),
            el("select", {
              class: "select-input",
              "aria-label": "Exit animation",
              "data-tip": "Exit Transition::Automatic exit animation synced to export",
              onChange: (e) => { st.transition = { ...tr, exit: e.target.value }; ed.commit(st, "Change exit transition"); },
            }, exitOpts.map(([v, t]) => el("option", { value: v, text: t, selected: tr.exit === v }))),
          ]),
        ]),
        this.makeParamRow({
          label: "Entry Duration", tooltip: "Length of the entrance transition in milliseconds", value: tr.entry_duration ?? 200, defaultValue: 200, min: 40, max: 1200, step: 20, unit: "ms", decimals: 0,
          onLive: (v) => { st.transition = { ...tr, entry_duration: v }; ed.live(st); },
          onCommit: () => ed.commit(st, "Adjust entry duration"),
        }),
      ])
    );
  }

  renderCropTab() {
    const clip = this.app.getActiveVideoClip();
    if (!clip) {
      this.inspBody.appendChild(el("div", { class: "empty-hint", text: "Open a video clip to adjust Event Pan/Crop framing." }));
      return;
    }
    this.inspBody.appendChild(
      makeAccordion("Quick Framing", true, [
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Full 100%", "data-tip": "Reset Framing::Restore full 16:9 frame", onClick: () => { clip.scale = 1; clip.pos_x = 0; clip.pos_y = 0; clip.rotation_deg = 0; clip.zoom_mode = "none"; this.app.commitProject("Reset framing"); } }),
          el("button", { class: "btn compact", text: "Punch 1.5×", "data-tip": "1.5× Zoom::Quick mild zoom-in for emphasis", onClick: () => { clip.scale = 1.5; clip.zoom_mode = "none"; this.app.commitProject("Zoom 1.5x"); } }),
          el("button", { class: "btn compact", text: "Snap 2.25× (Z)", "data-tip": "Snap Zoom|Z|Punch into avatar/corner reaction", onClick: () => this.app.toggleSnapZoom() }),
          el("button", { class: "btn compact", text: "PiP Corner", "data-tip": "Picture in Picture::Shrink clip to top-right overlay corner", onClick: () => { clip.zoom_mode = "pip_tr"; this.app.commitProject("Set PiP Top-Right"); } }),
        ]),
      ])
    );
    this.inspBody.appendChild(
      makeAccordion("Transform", true, [
        this.makeParamRow({ label: "Scale", tooltip: "Uniform clip zoom factor", value: (clip.scale ?? 1) * 100, defaultValue: 100, min: 25, max: 350, step: 2, unit: "%", decimals: 0, onLive: (v) => { clip.scale = v / 100; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Scale clip") }),
        this.makeParamRow({ label: "Position X", tooltip: "Horizontal pan offset", value: clip.pos_x ?? 0, defaultValue: 0, min: -960, max: 960, step: 2, unit: "px", decimals: 0, onLive: (v) => { clip.pos_x = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Pan clip X") }),
        this.makeParamRow({ label: "Position Y", tooltip: "Vertical pan offset", value: clip.pos_y ?? 0, defaultValue: 0, min: -540, max: 540, step: 2, unit: "px", decimals: 0, onLive: (v) => { clip.pos_y = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Pan clip Y") }),
        this.makeParamRow({ label: "Rotation", tooltip: "Rotate clip around center", value: clip.rotation_deg ?? 0, defaultValue: 0, min: -180, max: 180, step: 0.5, unit: "°", decimals: 1, onLive: (v) => { clip.rotation_deg = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Rotate clip") }),
        this.makeParamRow({ label: "Opacity", tooltip: "Layer opacity", value: clip.opacity ?? 1, defaultValue: 1, min: 0, max: 1, step: 0.02, unit: "", decimals: 2, onLive: (v) => { clip.opacity = v; this.app.preview.applyVideoTransform(); }, onCommit: () => this.app.commitProject("Adjust clip opacity") }),
      ])
    );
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
    const clip = this.app.getActiveVideoClip();
    if (clip) {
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
          this.makeParamRow({ label: "Vignette Strength", tooltip: "Darken frame edges for dramatic focus", value: (clip.vignette_strength ?? 0) * 100, defaultValue: 70, min: 0, max: 95, step: 5, unit: "%", decimals: 0, onLive: (v) => { clip.vignette_mode = v > 0 ? "soft" : "none"; clip.vignette_strength = v / 100; this.app.preview.renderOverlay(); }, onCommit: () => this.app.commitProject("Adjust vignette") })
        );
      }
      this.inspBody.appendChild(
        makeAccordion(clip.kind === "fx" ? `FX Clip: ${clip.label}` : "Color Grading", true, colorBody,
          el("button", {
            class: "btn compact", style: "height:22px;padding:0 7px", text: "Reset",
            "data-tip": "Reset Color::Restore neutral saturation, contrast, and brightness",
            onClick: (e) => { e.preventDefault(); e.stopPropagation(); clip.saturation = 1; clip.contrast = 1; clip.brightness = 0; clip.invert_cursed = false; this.app.commitProject("Reset color grading"); },
          })
        )
      );
    }

    this.inspBody.appendChild(
      makeAccordion("Add Adjustment FX Clip", true, [
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Vignette", "data-tip": "Add Vignette::Drop a 3.5s soft dark vignette on the FX bus", onClick: () => this.app.addFxClip("Vignette", { vignette_mode: "soft", vignette_strength: 0.72 }) }),
          el("button", { class: "btn compact", text: "Grayscale", "data-tip": "Add Grayscale::Drop a monochrome flashback FX clip", onClick: () => this.app.addFxClip("Grayscale", { saturation: 0 }) }),
          el("button", { class: "btn compact", text: "High Contrast", "data-tip": "Add High Contrast::Punch up saturation and contrast", onClick: () => this.app.addFxClip("High Contrast", { contrast: 1.45, saturation: 1.25 }) }),
          el("button", { class: "btn compact", text: "Invert", "data-tip": "Add Invert::Drop a dramatic color-invert FX clip", onClick: () => this.app.addFxClip("Invert", { invert_cursed: true }) }),
        ]),
      ])
    );
  }

  renderAudioTab() {
    const am = this.app.project.audio_master;
    this.inspBody.appendChild(
      makeAccordion("Master Output Bus", true, [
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
        el("label", { class: "toggle-row", "data-tip": "YouTube Loudness Normalization::Matches integrated export loudness to -14 LUFS broadcast target" }, [
          el("span", { text: "Normalize Loudness (-14 LUFS)" }),
          el("input", {
            type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(am.normalize_lufs),
            onChange: (e) => { am.normalize_lufs = e.target.checked; this.app.commitProject("Toggle LUFS normalization"); },
          }),
        ]),
      ])
    );

    // Per-track mixer
    const audioTracks = this.app.project.tracks.filter((t) => t.kind === "audio");
    if (audioTracks.length) {
      const rows = [];
      for (const tr of audioTracks) {
        rows.push(
          this.makeParamRow({
            label: tr.name, tooltip: `Track gain offset in decibels for ${tr.name}`, value: tr.gain_db ?? 0, defaultValue: 0, min: -24, max: 12, step: 0.5, unit: "dB", decimals: 1,
            onLive: (v) => { tr.gain_db = v; },
            onCommit: () => this.app.commitProject(`Set ${tr.name} gain`),
          }),
          el("label", { class: "toggle-row", "data-tip": "Auto-Duck::Automatically lowers music/SFX volume when dialogue is playing" }, [
            el("span", { text: `${tr.name} Auto-Duck` }),
            el("input", {
              type: "checkbox", class: "switch-input", role: "switch", checked: Boolean(tr.auto_duck),
              onChange: (e) => { tr.auto_duck = e.target.checked; this.app.commitProject(`Toggle auto-duck: ${tr.name}`); },
            }),
          ])
        );
      }
      this.inspBody.appendChild(makeAccordion("Audio Track Mixer", true, rows));
    }
  }

  renderLogTab() {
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
