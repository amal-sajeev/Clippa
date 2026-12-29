// Left Dock (Captions, Media Bin, Speakers), Right Inspector (Text, Pan/Crop, FX, Audio, Log),
// and Modals / Command Palette renderer.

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

function makeRange(label, value, min, max, step, fmt, onInput, onChange) {
  const valEl = el("span", { class: "ctrl-val", text: fmt(value) });
  const input = el("input", {
    type: "range",
    min,
    max,
    step,
    value,
    onInput: (e) => {
      const n = parseFloat(e.target.value);
      valEl.textContent = fmt(n);
      onInput(n);
    },
    onChange: (e) => {
      if (onChange) onChange(parseFloat(e.target.value));
    },
  });
  return el("div", { class: "ctrl-row" }, [
    el("div", { class: "ctrl-label" }, [el("span", { text: label }), valEl]),
    input,
  ]);
}

function makeSwitch(label, on, onToggle) {
  const sw = el("span", { class: "switch" + (on ? " on" : "") });
  const row = el(
    "div",
    {
      class: "toggle-row",
      role: "switch",
      "aria-checked": on ? "true" : "false",
      tabindex: "0",
      onClick: () => onToggle(!on),
      onKeydown: (e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onToggle(!on);
        }
      },
    },
    [el("span", { text: label }), sw]
  );
  return row;
}

export class InspectorView {
  constructor(app) {
    this.app = app;
    this.leftBody = document.getElementById("left-body");
    this.leftMeta = document.getElementById("left-meta");
    this.inspBody = document.getElementById("insp-body");
    this.inspMeta = document.getElementById("insp-meta");
    this.subEditor = document.getElementById("sub-text-editor");
    this.subEditorTc = document.getElementById("sub-editor-tc");
  }

  renderLeft() {
    const tab = this.app.leftTab;
    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.leftTab === tab);
    });
    this.leftBody.innerHTML = "";
    const proj = this.app.project;

    if (tab === "captions") {
      this.leftMeta.textContent = `${proj.subtitles.length} events`;
      const strip = el("div", { class: "action-strip" }, [
        el("button", { class: "btn compact primary", text: "+ Caption", onClick: () => this.app.addCaption() }),
        el("button", { class: "btn compact", text: "Split (S)", onClick: () => this.app.splitAtCursor() }),
        el("button", { class: "btn compact", text: "Import", onClick: () => this.app.importSubs() }),
      ]);
      this.leftBody.appendChild(strip);

      if (!proj.subtitles.length) {
        this.leftBody.appendChild(
          el("div", {
            class: "empty-hint",
            text: "No captions yet. Click + Caption, import SRT/ASS/VTT, or run Whisper AI.",
          })
        );
      } else {
        const list = el("div", { class: "caption-list" });
        const overlaps = new Set(this.app.overlappingIds || []);
        for (const sub of proj.subtitles) {
          const sp = proj.speakers.find((s) => s.id === sub.speaker_id);
          const item = el(
            "button",
            {
              class:
                "sub-item" +
                (sub.id === this.app.selectedSubId ? " selected" : "") +
                (overlaps.has(sub.id) ? " overlap" : ""),
              onClick: () => this.app.selectSub(sub.id, true),
            },
            [
              el("div", { class: "sub-item-top" }, [
                el("span", { class: "sub-item-time", text: `${fmtTime(sub.start_ms)} → ${fmtTime(sub.end_ms)}` }),
                sp
                  ? el("span", { class: "badge" }, [
                      el("span", { class: "badge-dot", style: `background:${sp.badge_color}` }),
                      sp.name,
                    ])
                  : null,
              ]),
              el("div", { class: "sub-item-text", text: sub.text || "(empty caption)" }),
            ]
          );
          list.appendChild(item);
        }
        this.leftBody.appendChild(list);
      }
    } else if (tab === "media") {
      this.leftMeta.textContent = `${proj.assets.length} files`;
      this.leftBody.appendChild(
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact primary", text: "+ Video", onClick: () => this.app.openMedia("video") }),
          el("button", { class: "btn compact", text: "+ Image", onClick: () => this.app.openMedia("image") }),
          el("button", { class: "btn compact", text: "+ Audio", onClick: () => this.app.openMedia("audio") }),
        ])
      );
      if (!proj.assets.length) {
        this.leftBody.appendChild(
          el("div", { class: "empty-hint", text: "Drop videos, images, or audio files anywhere in the studio." })
        );
      } else {
        for (const ast of proj.assets) {
          this.leftBody.appendChild(
            el("div", { class: "sub-item" }, [
              el("div", { class: "sub-item-top" }, [
                el("span", { class: "badge", text: ast.kind.toUpperCase() }),
                el("span", { class: "sub-item-time", text: `${ast.width}×${ast.height} · ${fmtTime(ast.duration_ms)}` }),
              ]),
              el("div", { class: "sub-item-text", text: ast.name }),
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
          onClick: () => {
            const n = proj.speakers.length + 1;
            const palette = ["#2B5B84", "#B8860B", "#1D6F58", "#DC3E2E", "#7C4D8C", "#2B7A78"];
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
        this.leftBody.appendChild(
          el("div", { class: "sub-item", onClick: () => this.app.assignSpeaker(sp.id) }, [
            el("div", { class: "sub-item-top" }, [
              el("span", { class: "badge" }, [
                el("span", { class: "badge-dot", style: `background:${sp.badge_color}` }),
                sp.name,
              ]),
              el("span", { class: "kbd", text: String(idx + 1) }),
            ]),
            el("div", {
              class: "panel-meta",
              text: "Click to assign to selected caption",
            }),
          ])
        );
      });
    }

    this.syncSubEditor();
  }

  syncSubEditor() {
    const sub = this.app.project.subtitles.find((s) => s.id === this.app.selectedSubId);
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

  renderRight() {
    const tab = this.app.inspTab;
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.inspTab === tab);
    });
    const labels = { text: "Text Style", crop: "Pan & Crop", fx: "Effects", audio: "Audio Master", log: "History & Log" };
    this.inspMeta.textContent = labels[tab] || "Inspector";
    this.inspBody.innerHTML = "";

    if (tab === "text") this.renderTextTab();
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
        commit: (next, label = "Edit style") => {
          sub.style_override = next;
          this.app.commitProject(label);
        },
        live: (next) => {
          sub.style_override = next;
          this.app.preview.renderOverlay();
        },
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

    // Typography section
    const fonts = ["Inter Tight", "Segoe UI", "Arial Rounded MT Bold", "Arial", "Georgia", "Impact", "JetBrains Mono"];
    for (const f of this.app.systemFonts || []) {
      if (fonts.length < 40 && !fonts.includes(f)) fonts.push(f);
    }
    const fontSel = el(
      "select",
      {
        class: "select-input",
        onChange: (e) => {
          st.font_family = e.target.value;
          ed.commit(st, "Change font");
        },
      },
      fonts.map((f) => el("option", { value: f, text: f, selected: f === st.font_family }))
    );

    const fillColor = el("input", {
      type: "color",
      value: st.color || "#FFFFFF",
      onInput: (e) => {
        st.color = e.target.value;
        ed.live(st);
      },
      onChange: (e) => {
        st.color = e.target.value;
        ed.commit(st, "Change text color");
      },
    });

    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Typography" }),
        el("div", { class: "ctrl-inline" }, [fontSel, fillColor]),
        makeRange("Font Size", st.font_size || 52, 18, 130, 1, (v) => `${Math.round(v)} px`, (v) => {
          st.font_size = v;
          ed.live(st);
        }, () => ed.commit(st, "Adjust font size")),
        makeRange("Horizontal Scale", st.scale_x || 100, 50, 160, 1, (v) => `${Math.round(v)}%`, (v) => {
          st.scale_x = v;
          ed.live(st);
        }, () => ed.commit(st, "Adjust scale X")),
        makeRange("Rotation", st.rotation_deg || 0, -45, 45, 0.5, (v) => `${v.toFixed(1)}°`, (v) => {
          st.rotation_deg = v;
          ed.live(st);
        }, () => ed.commit(st, "Adjust rotation")),
        el("div", { class: "action-strip" }, [
          el("button", {
            class: "btn compact" + (st.bold ? " active" : ""),
            text: "Bold",
            onClick: () => { st.bold = !st.bold; ed.commit(st, "Toggle bold"); },
          }),
          el("button", {
            class: "btn compact" + (st.italic ? " active" : ""),
            text: "Italic",
            onClick: () => { st.italic = !st.italic; ed.commit(st, "Toggle italic"); },
          }),
          el("button", {
            class: "btn compact" + (st.uppercase ? " active" : ""),
            text: "ALL CAPS",
            onClick: () => { st.uppercase = !st.uppercase; ed.commit(st, "Toggle caps"); },
          }),
          el("button", {
            class: "btn compact" + (st.background_box?.enabled ? " active" : ""),
            text: "Box",
            onClick: () => {
              st.background_box = { ...(st.background_box || {}), enabled: !st.background_box?.enabled };
              ed.commit(st, "Toggle background box");
            },
          }),
        ]),
      ])
    );

    // Multi-stroke outline stack
    const strokeSec = el("div", { class: "insp-section" }, [
      el("div", { class: "insp-heading" }, [
        el("span", { text: "Outlines" }),
        el("button", {
          class: "btn compact",
          text: "+ Stroke",
          onClick: () => {
            st.strokes = [...(st.strokes || []), { width: 4, color: "#000000", opacity: 1, join: "round" }];
            ed.commit(st, "Add outline");
          },
        }),
      ]),
    ]);
    (st.strokes || []).forEach((sk, idx) => {
      const wLbl = el("span", { class: "ctrl-val", text: `${sk.width.toFixed(1)}` });
      strokeSec.appendChild(
        el("div", { class: "stroke-row" }, [
          el("input", {
            type: "color",
            value: sk.color || "#000000",
            onInput: (e) => { sk.color = e.target.value; ed.live(st); },
            onChange: (e) => { sk.color = e.target.value; ed.commit(st, "Change stroke color"); },
          }),
          el("input", {
            type: "range",
            min: 0.5,
            max: 18,
            step: 0.5,
            value: sk.width,
            onInput: (e) => { sk.width = parseFloat(e.target.value); wLbl.textContent = sk.width.toFixed(1); ed.live(st); },
            onChange: () => ed.commit(st, "Adjust stroke width"),
          }),
          wLbl,
          el("button", {
            class: "btn compact icon-only",
            text: "×",
            onClick: () => { st.strokes.splice(idx, 1); ed.commit(st, "Remove outline"); },
          }),
        ])
      );
    });
    this.inspBody.appendChild(strokeSec);

    // Studio presets
    const grid = el("div", { class: "preset-grid" });
    (this.app.presets || []).forEach((pr, idx) => {
      grid.appendChild(
        el("button", {
          class: "preset-chip",
          onClick: () => this.app.applyPreset(idx, "selected"),
        }, [
          el("span", { class: "preset-name", text: pr.name }),
          el("span", { class: "preset-cat", text: pr.category }),
        ])
      );
    });
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Style Presets" }),
        grid,
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Reset Pos", onClick: () => {
            st.position = { ...(st.position || {}), alignment: "center", vertical: "bottom", custom_x: null, custom_y: null };
            ed.commit(st, "Reset caption position");
          }}),
          el("button", { class: "btn compact", text: "Apply to All", onClick: () => this.app.applyStyleAll(st) }),
        ]),
      ])
    );
  }

  renderCropTab() {
    const clip = this.app.getActiveVideoClip();
    if (!clip) {
      this.inspBody.appendChild(el("div", { class: "empty-hint", text: "Open a video clip to adjust Pan/Crop transform." }));
      return;
    }
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Event Pan / Crop" }),
        makeRange("Scale", clip.scale ?? 1, 0.5, 3.5, 0.02, (v) => `${Math.round(v * 100)}%`,
          (v) => { clip.scale = v; this.app.preview.applyVideoTransform(); },
          () => this.app.commitProject("Scale clip")),
        makeRange("Position X", clip.pos_x ?? 0, -640, 640, 2, (v) => `${Math.round(v)} px`,
          (v) => { clip.pos_x = v; this.app.preview.applyVideoTransform(); },
          () => this.app.commitProject("Pan clip X")),
        makeRange("Position Y", clip.pos_y ?? 0, -360, 360, 2, (v) => `${Math.round(v)} px`,
          (v) => { clip.pos_y = v; this.app.preview.applyVideoTransform(); },
          () => this.app.commitProject("Pan clip Y")),
        makeRange("Rotation", clip.rotation_deg ?? 0, -30, 30, 0.5, (v) => `${v.toFixed(1)}°`,
          (v) => { clip.rotation_deg = v; this.app.preview.applyVideoTransform(); },
          () => this.app.commitProject("Rotate clip")),
        el("button", {
          class: "btn compact",
          text: "Reset Transform (100% / 0°)",
          onClick: () => {
            clip.scale = 1; clip.pos_x = 0; clip.pos_y = 0; clip.rotation_deg = 0; clip.zoom_mode = "none";
            this.app.commitProject("Reset transform");
          },
        }),
      ])
    );
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Quick Framing" }),
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Snap Zoom 2.25× (Z)", onClick: () => this.app.toggleSnapZoom() }),
        ]),
      ])
    );
  }

  renderFxTab() {
    const clip = this.app.getActiveVideoClip();
    if (clip) {
      this.inspBody.appendChild(
        el("div", { class: "insp-section" }, [
          el("div", { class: "insp-heading", text: "Color Grading" }),
          makeRange("Saturation", clip.saturation ?? 1, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`,
            (v) => { clip.saturation = v; this.app.preview.applyVideoTransform(); },
            () => this.app.commitProject("Adjust saturation")),
          makeRange("Contrast", clip.contrast ?? 1, 0.5, 2, 0.05, (v) => `${Math.round(v * 100)}%`,
            (v) => { clip.contrast = v; this.app.preview.applyVideoTransform(); },
            () => this.app.commitProject("Adjust contrast")),
          makeRange("Brightness", clip.brightness ?? 0, -0.5, 0.5, 0.02, (v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`,
            (v) => { clip.brightness = v; this.app.preview.applyVideoTransform(); },
            () => this.app.commitProject("Adjust brightness")),
          makeSwitch("Invert Colors", Boolean(clip.invert_cursed), (on) => {
            clip.invert_cursed = on;
            this.app.commitProject("Toggle invert FX");
          }),
        ])
      );
    }
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Add Adjustment FX Clip" }),
        el("div", { class: "action-strip" }, [
          el("button", { class: "btn compact", text: "Vignette", onClick: () => this.app.addFxClip("Vignette", { vignette_mode: "soft", vignette_strength: 0.72 }) }),
          el("button", { class: "btn compact", text: "Grayscale", onClick: () => this.app.addFxClip("Grayscale", { saturation: 0 }) }),
          el("button", { class: "btn compact", text: "High Contrast", onClick: () => this.app.addFxClip("High Contrast", { contrast: 1.45, saturation: 1.25 }) }),
          el("button", { class: "btn compact", text: "Inverted", onClick: () => this.app.addFxClip("Invert", { invert_cursed: true }) }),
        ]),
      ])
    );
  }

  renderAudioTab() {
    const am = this.app.project.audio_master;
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading", text: "Master Bus" }),
        makeRange("Master Volume", am.master_volume ?? 1, 0, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`,
          (v) => { am.master_volume = v; this.app.setVolume(v); },
          () => this.app.commitProject("Set master volume")),
        makeRange("High-Pass Filter", am.hpf_hz ?? 90, 20, 250, 5, (v) => `${Math.round(v)} Hz`,
          (v) => { am.hpf_hz = v; },
          () => this.app.commitProject("Set HPF frequency")),
        makeSwitch("Peak Limiter / Compressor", Boolean(am.scream_compressor), (on) => {
          am.scream_compressor = on;
          this.app.commitProject("Toggle peak limiter");
        }),
        makeSwitch("Normalize Loudness (-14 LUFS)", Boolean(am.normalize_lufs), (on) => {
          am.normalize_lufs = on;
          this.app.commitProject("Toggle LUFS normalization");
        }),
      ])
    );
  }

  renderLogTab() {
    // Undo History Stack
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading" }, [
          el("span", { text: "Undo History" }),
          el("div", { class: "ctrl-inline" }, [
            el("button", { class: "btn compact", text: "Undo", disabled: !this.app.canUndo, onClick: () => this.app.undo() }),
            el("button", { class: "btn compact", text: "Redo", disabled: !this.app.canRedo, onClick: () => this.app.redo() }),
          ]),
        ]),
        ...(this.app.undoItems?.length
          ? this.app.undoItems.slice(0, 8).map((u) =>
              el("div", { class: "panel-meta", text: `• ${u.label}` })
            )
          : [el("div", { class: "panel-meta", text: "No undo steps recorded yet." })]),
      ])
    );

    // Chronological Activity Log
    const logs = [...(this.app.activityLog || [])].reverse();
    this.inspBody.appendChild(
      el("div", { class: "insp-section" }, [
        el("div", { class: "insp-heading" }, [
          el("span", { text: `Activity Log (${logs.length})` }),
          el("button", { class: "btn compact", text: "Clear", onClick: async () => {
            const st = await api.clearLog();
            this.app.applyBackendState(st);
          }}),
        ]),
        ...(logs.length
          ? logs.map((item) =>
              el("div", { class: "log-item" }, [
                el("div", { class: "log-item-head" }, [
                  el("span", { class: `log-title ${item.tone}`, text: item.title }),
                  el("span", { class: "sub-item-time", text: item.time_str }),
                ]),
                item.detail ? el("div", { class: "log-detail", text: item.detail }) : null,
              ])
            )
          : [el("div", { class: "empty-hint", text: "No activity recorded yet." })]),
      ])
    );
  }
}
