import { getState, setState, subscribe, getCurrentStyle, pushUndo, getSelectedSub, getTrackForSub } from "./state.js";
import { updateSubtitle } from "./subtitle-list.js";

export function initStyleEditor() {
  loadFonts();
  bindFontControls();
  bindStrokeControls();
  bindShadowControls();
  bindBackgroundBox();
  bindPosition();
  bindTransitions();
  bindEffects();
  bindBulkActions();
  bindSpeakerControls();
  subscribe("selectedSubId", syncPanelToSelection);
  subscribe("speakers", syncPanelToSelection);
  subscribe("tracks", syncPanelToSelection);
  syncPanelToSelection();
}

async function loadFonts() {
  try {
    const res = await fetch("/api/fonts/families");
    const data = await res.json();
    const list = document.getElementById("fontPickerList");
    list.innerHTML = "";
    for (const fam of data.families) {
      const item = document.createElement("div");
      item.className = "font-picker-item";
      item.dataset.font = fam;
      item.style.fontFamily = `"${fam}", sans-serif`;
      const nameSpan = document.createElement("span");
      nameSpan.textContent = fam;
      const previewSpan = document.createElement("span");
      previewSpan.className = "font-preview";
      previewSpan.textContent = "AaBbCc";
      previewSpan.style.fontFamily = `"${fam}", sans-serif`;
      item.appendChild(nameSpan);
      item.appendChild(previewSpan);
      list.appendChild(item);
    }
    initFontPicker();
  } catch (e) {
    console.error("Failed to load fonts:", e);
  }
}

function initFontPicker() {
  const picker = document.getElementById("fontFamily");
  const selected = document.getElementById("fontPickerSelected");
  const dropdown = document.getElementById("fontPickerDropdown");
  const search = document.getElementById("fontPickerSearch");
  const list = document.getElementById("fontPickerList");
  const styleContent = document.getElementById("styleContent");

  // Move dropdown to body so backdrop-filter on parent panels
  // doesn't create a containing block that breaks position:fixed
  document.body.appendChild(dropdown);

  selected.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = dropdown.classList.contains("open");
    if (isOpen) {
      dropdown.classList.remove("open");
      return;
    }
    const rect = selected.getBoundingClientRect();
    dropdown.style.top = (rect.bottom + 2) + "px";
    dropdown.style.left = rect.left + "px";
    dropdown.style.width = Math.max(rect.width, 240) + "px";
    dropdown.classList.add("open");
    search.value = "";
    filterFontList("");
    search.focus();
  });

  document.addEventListener("click", (e) => {
    if (!picker.contains(e.target) && !dropdown.contains(e.target)) {
      dropdown.classList.remove("open");
    }
  });

  if (styleContent) {
    styleContent.addEventListener("scroll", () => {
      dropdown.classList.remove("open");
    });
  }

  window.addEventListener("resize", () => {
    dropdown.classList.remove("open");
  });

  search.addEventListener("input", () => {
    filterFontList(search.value);
  });
  search.addEventListener("click", (e) => e.stopPropagation());

  list.addEventListener("click", (e) => {
    const item = e.target.closest(".font-picker-item");
    if (!item) return;
    const font = item.dataset.font;
    selected.textContent = font;
    selected.style.fontFamily = `"${font}", sans-serif`;
    dropdown.classList.remove("open");
    list.querySelectorAll(".font-picker-item.active").forEach(i => i.classList.remove("active"));
    item.classList.add("active");
    applyStyleChange({ font_family: font });
  });
}

function filterFontList(query) {
  const items = document.querySelectorAll(".font-picker-item");
  const q = query.toLowerCase();
  items.forEach(item => {
    item.style.display = item.dataset.font.toLowerCase().includes(q) ? "" : "none";
  });
}

function getActiveStyle() {
  return getCurrentStyle();
}

function applyStyleChange(changes) {
  const s = getState();
  const sub = getSelectedSub();

  if (sub && sub.speaker_id) {
    const speakers = s.speakers.map(sp => {
      if (sp.id === sub.speaker_id) {
        return { ...sp, style: { ...sp.style, ...changes } };
      }
      return sp;
    });
    setState({ speakers });
  } else if (sub && sub.track_id) {
    const tracks = s.tracks.map(t => {
      if (t.id === sub.track_id) {
        return { ...t, style: { ...t.style, ...changes } };
      }
      return t;
    });
    setState({ tracks });
  } else {
    setState({ defaultStyle: { ...s.defaultStyle, ...changes } });
  }
}

function applyNestedChange(key, changes) {
  const style = getActiveStyle();
  const nested = { ...(style[key] || {}), ...changes };
  applyStyleChange({ [key]: nested });
}

function syncPanelToSelection() {
  const style = getActiveStyle();

  const el = (id) => document.getElementById(id);

  const fontSelected = document.getElementById("fontPickerSelected");
  fontSelected.textContent = style.font_family;
  fontSelected.style.fontFamily = `"${style.font_family}", sans-serif`;
  document.querySelectorAll(".font-picker-item").forEach(item => {
    item.classList.toggle("active", item.dataset.font === style.font_family);
  });

  el("fontSize").value = style.font_size;
  el("fontColor").value = style.color;
  el("fontOpacity").value = Math.round(style.opacity * 100);
  el("letterSpacing").value = style.letter_spacing;

  document.getElementById("btnBold").classList.toggle("active", style.bold);
  document.getElementById("btnItalic").classList.toggle("active", style.italic);

  renderStrokeList(style.strokes || []);
  renderShadowList(style.shadows || []);

  const bg = style.background_box || {};
  el("bgBoxEnabled").checked = bg.enabled || false;
  el("bgBoxColor").value = bg.color || "#000000";
  el("bgBoxOpacity").value = Math.round((bg.opacity || 0.6) * 100);
  el("bgBoxPadH").value = bg.padding_h || 12;
  el("bgBoxPadV").value = bg.padding_v || 6;
  el("bgBoxRadius").value = bg.border_radius || 4;

  const pos = style.position || {};
  document.querySelectorAll("[data-align]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.align === (pos.alignment || "center"));
  });
  el("verticalPos").value = pos.vertical || "bottom";
  el("marginVertical").value = pos.margin_vertical || 50;

  const tr = style.transition || {};
  el("entryAnimation").value = tr.entry || "none";
  el("entryDuration").value = tr.entry_duration || 300;
  el("exitAnimation").value = tr.exit || "none";
  el("exitDuration").value = tr.exit_duration || 300;

  const fx = style.effects || {};
  el("fxBlur").value = fx.gaussian_blur || 0;
  el("fxOuterGlow").value = fx.outer_glow || 0;
  el("fxOuterGlowColor").value = fx.outer_glow_color || "#FFFFFF";
  el("fxNeonGlow").value = fx.neon_glow || 0;
  el("fxNeonGlowColor").value = fx.neon_glow_color || "#00FFFF";
  el("fxChromatic").value = fx.chromatic_aberration || 0;

  updateValDisplays();
  syncSpeakerSelect();
}

function bindFontControls() {
  const bind = (id, key, parse = String) => {
    document.getElementById(id).addEventListener("input", (e) => {
      applyStyleChange({ [key]: parse(e.target.value) });
    });
  };

  bind("fontSize", "font_size", Number);
  bind("fontColor", "color");
  bind("fontOpacity", "opacity", v => Number(v) / 100);
  bind("letterSpacing", "letter_spacing", Number);

  document.getElementById("btnBold").addEventListener("click", () => {
    const style = getActiveStyle();
    applyStyleChange({ bold: !style.bold });
    document.getElementById("btnBold").classList.toggle("active");
  });

  document.getElementById("btnItalic").addEventListener("click", () => {
    const style = getActiveStyle();
    applyStyleChange({ italic: !style.italic });
    document.getElementById("btnItalic").classList.toggle("active");
  });
}

function bindStrokeControls() {
  document.getElementById("btnAddStroke").addEventListener("click", () => {
    const style = getActiveStyle();
    const strokes = [...(style.strokes || []), { width: 2, color: "#000000", opacity: 1, join: "round" }];
    applyStyleChange({ strokes });
  });
}

function renderStrokeList(strokes) {
  const container = document.getElementById("strokeList");
  container.innerHTML = "";
  strokes.forEach((stroke, idx) => {
    const el = document.createElement("div");
    el.className = "effect-item";
    el.innerHTML = `
      <span>${idx + 1}.</span>
      <label>W</label><input type="number" value="${stroke.width}" min="0" max="50" step="0.5" data-idx="${idx}" data-field="width">
      <input type="color" value="${stroke.color}" data-idx="${idx}" data-field="color">
      <button class="remove-btn" data-idx="${idx}">&times;</button>
    `;
    container.appendChild(el);

    el.querySelector('input[data-field="width"]').addEventListener("input", (e) => {
      updateStroke(idx, { width: Number(e.target.value) });
    });
    el.querySelector('input[data-field="color"]').addEventListener("input", (e) => {
      updateStroke(idx, { color: e.target.value });
    });
    el.querySelector(".remove-btn").addEventListener("click", () => {
      const style = getActiveStyle();
      const strokes = style.strokes.filter((_, i) => i !== idx);
      applyStyleChange({ strokes });
    });
  });
}

function updateStroke(idx, changes) {
  const style = getActiveStyle();
  const strokes = style.strokes.map((s, i) => i === idx ? { ...s, ...changes } : s);
  applyStyleChange({ strokes });
}

function bindShadowControls() {
  document.getElementById("btnAddShadow").addEventListener("click", () => {
    const style = getActiveStyle();
    const shadows = [...(style.shadows || []), { offset_x: 2, offset_y: 2, blur: 4, color: "#000000", opacity: 0.8 }];
    applyStyleChange({ shadows });
  });
}

function renderShadowList(shadows) {
  const container = document.getElementById("shadowList");
  container.innerHTML = "";
  shadows.forEach((shadow, idx) => {
    const el = document.createElement("div");
    el.className = "effect-item";
    el.innerHTML = `
      <span>${idx + 1}.</span>
      <label>X</label><input type="number" value="${shadow.offset_x}" min="-50" max="50" step="1" data-idx="${idx}" data-field="offset_x">
      <label>Y</label><input type="number" value="${shadow.offset_y}" min="-50" max="50" step="1" data-idx="${idx}" data-field="offset_y">
      <label>B</label><input type="number" value="${shadow.blur}" min="0" max="50" step="1" data-idx="${idx}" data-field="blur">
      <input type="color" value="${shadow.color}" data-idx="${idx}" data-field="color">
      <button class="remove-btn" data-idx="${idx}">&times;</button>
    `;
    container.appendChild(el);

    for (const field of ["offset_x", "offset_y", "blur"]) {
      el.querySelector(`input[data-field="${field}"]`).addEventListener("input", (e) => {
        updateShadow(idx, { [field]: Number(e.target.value) });
      });
    }
    el.querySelector('input[data-field="color"]').addEventListener("input", (e) => {
      updateShadow(idx, { color: e.target.value });
    });
    el.querySelector(".remove-btn").addEventListener("click", () => {
      const style = getActiveStyle();
      const shadows = style.shadows.filter((_, i) => i !== idx);
      applyStyleChange({ shadows });
    });
  });
}

function updateShadow(idx, changes) {
  const style = getActiveStyle();
  const shadows = style.shadows.map((s, i) => i === idx ? { ...s, ...changes } : s);
  applyStyleChange({ shadows });
}

function bindBackgroundBox() {
  const fields = ["bgBoxEnabled", "bgBoxColor", "bgBoxOpacity", "bgBoxPadH", "bgBoxPadV", "bgBoxRadius"];
  const map = {
    bgBoxEnabled: ["enabled", v => v],
    bgBoxColor: ["color", v => v],
    bgBoxOpacity: ["opacity", v => Number(v) / 100],
    bgBoxPadH: ["padding_h", Number],
    bgBoxPadV: ["padding_v", Number],
    bgBoxRadius: ["border_radius", Number],
  };

  for (const id of fields) {
    const el = document.getElementById(id);
    const [key, parse] = map[id];
    el.addEventListener("input", () => {
      const val = el.type === "checkbox" ? el.checked : parse(el.value);
      applyNestedChange("background_box", { [key]: val });
    });
  }
}

function bindPosition() {
  document.querySelectorAll("[data-align]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-align]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      applyNestedChange("position", { alignment: btn.dataset.align });
    });
  });

  document.getElementById("verticalPos").addEventListener("input", (e) => {
    applyNestedChange("position", { vertical: e.target.value });
  });

  document.getElementById("marginVertical").addEventListener("input", (e) => {
    applyNestedChange("position", { margin_vertical: Number(e.target.value) });
  });
}

function bindTransitions() {
  const fields = { entryAnimation: "entry", entryDuration: "entry_duration", exitAnimation: "exit", exitDuration: "exit_duration" };
  for (const [id, key] of Object.entries(fields)) {
    document.getElementById(id).addEventListener("input", (e) => {
      const val = e.target.type === "number" ? Number(e.target.value) : e.target.value;
      applyNestedChange("transition", { [key]: val });
    });
  }
}

function bindEffects() {
  const map = {
    fxBlur: ["gaussian_blur", Number],
    fxOuterGlow: ["outer_glow", Number],
    fxOuterGlowColor: ["outer_glow_color", String],
    fxNeonGlow: ["neon_glow", Number],
    fxNeonGlowColor: ["neon_glow_color", String],
    fxChromatic: ["chromatic_aberration", Number],
  };

  for (const [id, [key, parse]] of Object.entries(map)) {
    document.getElementById(id).addEventListener("input", (e) => {
      applyNestedChange("effects", { [key]: parse(e.target.value) });
      updateValDisplays();
    });
  }
}

function updateValDisplays() {
  document.querySelectorAll(".val-display[data-for]").forEach(el => {
    const input = document.getElementById(el.dataset.for);
    if (input) el.textContent = input.value;
  });
}

function bindBulkActions() {
  document.getElementById("btnApplyAll").addEventListener("click", () => {
    const s = getState();
    const style = getActiveStyle();
    const subs = s.subtitles.map(sub => ({ ...sub, speaker_id: null, style_override: null }));
    setState({
      subtitles: subs,
      defaultStyle: { ...style },
      speakers: s.speakers.map(sp => ({ ...sp, style: { ...style } })),
      tracks: s.tracks.map(t => ({ ...t, style: { ...style } })),
    });
  });

  document.getElementById("btnApplySelected").addEventListener("click", () => {
    const s = getState();
    const style = getActiveStyle();
    if (!s.selectedSubId) return;
    const sub = s.subtitles.find(su => su.id === s.selectedSubId);
    if (sub && sub.speaker_id) {
      const speakers = s.speakers.map(sp => {
        if (sp.id === sub.speaker_id) return { ...sp, style: { ...style } };
        return sp;
      });
      setState({ speakers });
    }
  });

  document.getElementById("btnApplyToTrack").addEventListener("click", () => {
    const s = getState();
    const style = getActiveStyle();
    const trackId = s.activeTrackId;
    if (!trackId) return;
    setState({
      tracks: s.tracks.map(t =>
        t.id === trackId ? { ...t, style: { ...style } } : t
      ),
    });
  });

  document.getElementById("btnApplyBlockToTrack").addEventListener("click", () => {
    const s = getState();
    const sub = getSelectedSub();
    if (!sub) { alert("No subtitle selected."); return; }
    const style = getActiveStyle();
    const trackId = sub.track_id || s.activeTrackId;
    if (!trackId) return;
    setState({
      tracks: s.tracks.map(t =>
        t.id === trackId ? { ...t, style: { ...style } } : t
      ),
    });
  });

  document.getElementById("btnSavePreset").addEventListener("click", () => {
    const style = getActiveStyle();
    const name = prompt("Preset name:");
    if (!name) return;
    const presets = JSON.parse(localStorage.getItem("clippa_presets") || "{}");
    presets[name] = style;
    localStorage.setItem("clippa_presets", JSON.stringify(presets));
    alert(`Preset "${name}" saved.`);
  });

  document.getElementById("btnLoadPreset").addEventListener("click", () => {
    const presets = JSON.parse(localStorage.getItem("clippa_presets") || "{}");
    const names = Object.keys(presets);
    if (names.length === 0) { alert("No presets saved."); return; }
    const name = prompt(`Available presets:\n${names.join("\n")}\n\nEnter name:`);
    if (!name || !presets[name]) return;
    applyStyleChange(presets[name]);
  });
}

function bindSpeakerControls() {
  document.getElementById("btnAddSpeaker").addEventListener("click", () => {
    const name = prompt("Speaker name:");
    if (!name) return;
    const s = getState();
    const speaker = {
      id: crypto.randomUUID(),
      name,
      style: { ...s.defaultStyle },
    };
    setState({ speakers: [...s.speakers, speaker] });
  });

  document.getElementById("btnRenameSpeaker").addEventListener("click", () => {
    const sel = document.getElementById("speakerSelect");
    const id = sel.value;
    if (!id) return;
    const s = getState();
    const speaker = s.speakers.find(sp => sp.id === id);
    if (!speaker) return;
    const name = prompt("New name:", speaker.name);
    if (!name) return;
    setState({ speakers: s.speakers.map(sp => sp.id === id ? { ...sp, name } : sp) });
  });

  document.getElementById("btnDeleteSpeaker").addEventListener("click", () => {
    const sel = document.getElementById("speakerSelect");
    const id = sel.value;
    if (!id) return;
    const s = getState();
    setState({
      speakers: s.speakers.filter(sp => sp.id !== id),
      subtitles: s.subtitles.map(su => su.speaker_id === id ? { ...su, speaker_id: null } : su),
    });
  });

  document.getElementById("speakerSelect").addEventListener("change", (e) => {
    const sub = getSelectedSub();
    if (!sub) return;
    const speakerId = e.target.value || null;
    const s = getState();
    const subs = s.subtitles.map(su => su.id === sub.id ? { ...su, speaker_id: speakerId } : su);
    setState({ subtitles: subs });
    syncPanelToSelection();
  });
}

function syncSpeakerSelect() {
  const s = getState();
  const sel = document.getElementById("speakerSelect");
  const currentVal = sel.value;
  sel.innerHTML = '<option value="">Default (no speaker)</option>';
  for (const sp of s.speakers) {
    const opt = document.createElement("option");
    opt.value = sp.id;
    opt.textContent = sp.name;
    sel.appendChild(opt);
  }

  const sub = getSelectedSub();
  if (sub && sub.speaker_id) {
    sel.value = sub.speaker_id;
  } else {
    sel.value = "";
  }
}
