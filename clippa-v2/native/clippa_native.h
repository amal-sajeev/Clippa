#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Packed stroke record passed across FFI (16 bytes)
typedef struct ClippaStrokeC {
    float    width;
    uint32_t rgba;      // 0xRRGGBBAA
    uint32_t join_kind; // 0 = round, 1 = bevel, 2 = miter
    uint32_t _pad;
} ClippaStrokeC;

// Packed shadow record passed across FFI (20 -> 24 bytes)
typedef struct ClippaShadowC {
    float    offset_x;
    float    offset_y;
    float    blur;
    uint32_t rgba;      // 0xRRGGBBAA
} ClippaShadowC;

// Packed media probe result (32 bytes)
typedef struct ClippaMediaInfoC {
    int64_t  duration_ms;
    uint32_t width;
    uint32_t height;
    uint32_t fps_milli;
    uint32_t has_audio;
} ClippaMediaInfoC;

// Packed subtitle render descriptor
typedef struct ClippaSubDrawC {
    float    font_size;
    float    pos_x;
    float    pos_y;
    float    max_width;
    float    scale_x;
    float    scale_y;
    float    rotation_deg;
    float    letter_spacing;
    float    line_height_mult;
    float    opacity;
    uint32_t bold;
    uint32_t italic;
    uint32_t underline;
    uint32_t align_h;          // 0 = left, 1 = center, 2 = right
    uint32_t fill_rgba;        // 0xRRGGBBAA
    uint32_t secondary_rgba;   // 0xRRGGBBAA
    uint32_t use_gradient;
    int32_t  reveal_chars;     // -1 = all, >=0 = typewriter char limit
    float    karaoke_progress; // <0 = off, 0..1 = progress highlight
    // Background box
    uint32_t bg_enabled;
    uint32_t bg_rgba;
    uint32_t bg_border_rgba;
    float    bg_pad_h;
    float    bg_pad_v;
    float    bg_radius;
    float    bg_border_w;
    // Effects
    float    gaussian_blur;
    float    outer_glow;
    uint32_t outer_glow_rgba;
    float    neon_glow;
    uint32_t neon_glow_rgba;
    float    chromatic_aberration;
    float    directional_blur;
    float    directional_blur_angle;
    float    skew_x_deg;
    float    skew_y_deg;
    float    anchor_x;
    float    anchor_y;
} ClippaSubDrawC;

// Packed media/overlay layer descriptor
typedef struct ClippaLayerDrawC {
    int64_t  source_time_ms;
    float    dst_x;
    float    dst_y;
    float    dst_w;
    float    dst_h;
    float    crop_l;
    float    crop_r;
    float    crop_t;
    float    crop_b;
    float    rotation_deg;
    float    opacity;
    float    corner_radius;
    float    border_w;
    uint32_t border_rgba;
    uint32_t blend_mode;       // 0=normal, 1=multiply, 2=screen, 3=overlay, 4=add
    uint32_t chroma_mode;      // 0=none, 1=green, 2=white, 3=black
    float    chroma_tol;
    float    saturation;
    float    contrast;
    float    brightness;
    uint32_t tint_rgb;
    float    tint_strength;
    uint32_t invert_cursed;
    float    pixelate;
} ClippaLayerDrawC;

// 1. System Fonts & File Dialogs
uint64_t clippa_native_list_fonts(uint8_t* out_utf8, uint64_t out_cap);
uint64_t clippa_native_open_file_dialog(
    const uint8_t* title, uint64_t title_len,
    uint32_t filter_kind,
    uint8_t* out_utf8, uint64_t out_cap
);
uint64_t clippa_native_save_file_dialog(
    const uint8_t* title, uint64_t title_len,
    const uint8_t* default_name, uint64_t default_name_len,
    uint32_t filter_kind,
    uint8_t* out_utf8, uint64_t out_cap
);

// 2. Media Probing & Waveform Peak Extraction
uint32_t clippa_native_probe_media(
    const uint8_t* path_utf8, uint64_t path_len,
    ClippaMediaInfoC* out_info
);
uint32_t clippa_native_extract_waveform(
    const uint8_t* path_utf8, uint64_t path_len,
    uint8_t* out_peaks, uint64_t num_bins
);
uint32_t clippa_native_extract_waveform_window(
    const uint8_t* path_utf8, uint64_t path_len,
    int64_t start_ms, int64_t dur_ms,
    uint8_t* out_peaks, uint64_t num_bins
);
void clippa_native_set_decode_fps(uint32_t fps);

// 3. Persistent 1:1 Direct2D + DirectWrite Compositor
uint32_t clippa_native_begin_frame(uint32_t width, uint32_t height, uint32_t bg_rgba);
uint32_t clippa_native_draw_media_layer(
    const uint8_t* path_utf8, uint64_t path_len,
    uint32_t is_image,
    const ClippaLayerDrawC* spec
);
uint32_t clippa_native_draw_media_layer_ex(
    const uint8_t* path_utf8, uint64_t path_len,
    uint32_t is_image,
    const ClippaLayerDrawC* spec,
    const uint8_t* fx_json, uint64_t fx_len
);
uint32_t clippa_native_draw_transition_layer(
    const uint8_t* out_path, uint64_t out_path_len,
    uint32_t out_is_image,
    const ClippaLayerDrawC* out_spec,
    const uint8_t* out_fx_json, uint64_t out_fx_len,
    const uint8_t* in_path, uint64_t in_path_len,
    uint32_t in_is_image,
    const ClippaLayerDrawC* in_spec,
    const uint8_t* in_fx_json, uint64_t in_fx_len,
    const uint8_t* transition_json, uint64_t transition_len,
    float progress
);
uint32_t clippa_native_apply_post_fx(
    uint32_t vignette_mode, float vignette_strength,
    float fade_black, float fade_white,
    float tv_static_strength, uint32_t seed
);
uint32_t clippa_native_draw_subtitle(
    const uint8_t* font_utf8, uint64_t font_len,
    const uint8_t* text_utf8, uint64_t text_len,
    const ClippaSubDrawC* spec,
    const ClippaStrokeC* strokes, uint64_t stroke_count,
    const ClippaShadowC* shadows, uint64_t shadow_count
);
uint32_t clippa_native_end_frame(uint8_t* out_rgba, uint64_t out_len);
uint32_t clippa_native_save_png(
    const uint8_t* path_utf8, uint64_t path_len,
    const uint8_t* rgba, uint64_t rgba_len,
    uint32_t width, uint32_t height
);

// 4. Low-Latency WASAPI Audio Engine & SFX Preview
uint32_t clippa_native_audio_load_source(const uint8_t* path_utf8, uint64_t path_len);
void     clippa_native_audio_set_state(uint32_t playing, int64_t time_ms, float volume, float speed_rate, uint32_t preserve_pitch);
int64_t  clippa_native_audio_get_time_ms(void);
uint32_t clippa_native_audio_play_sfx(const uint8_t* path_utf8, uint64_t path_len, float volume);

// 5. Streaming FFmpeg Video Exporter (1:1 WYSIWYG pipe + Real Multi-Track Audio Mixer)
uint32_t clippa_native_export_begin(
    const uint8_t* out_path, uint64_t out_path_len,
    const uint8_t* audio_src_path, uint64_t audio_src_len,
    uint32_t width, uint32_t height, uint32_t fps,
    const uint8_t* vcodec, uint64_t vcodec_len,
    uint32_t crf,
    const uint8_t* preset, uint64_t preset_len,
    const uint8_t* acodec, uint64_t acodec_len,
    const uint8_t* abitrate, uint64_t abitrate_len,
    uint32_t transparent_alpha,
    uint32_t normalize_lufs,
    uint32_t scream_limiter,
    int64_t  audio_start_ms,
    int64_t  audio_dur_ms
);
uint32_t clippa_native_export_begin_mix(
    const uint8_t* out_path, uint64_t out_path_len,
    const uint8_t* mix_json, uint64_t mix_json_len,
    uint32_t width, uint32_t height, uint32_t fps,
    const uint8_t* vcodec, uint64_t vcodec_len,
    uint32_t crf,
    const uint8_t* preset, uint64_t preset_len,
    const uint8_t* acodec, uint64_t acodec_len,
    const uint8_t* abitrate, uint64_t abitrate_len,
    uint32_t transparent_alpha,
    uint32_t audio_only
);
uint32_t clippa_native_export_write_frame(const uint8_t* rgba, uint64_t rgba_len);
uint32_t clippa_native_export_finish(void);
void     clippa_native_export_cancel(void);

// 6. Native Media Analysis & Proxy Generator
uint64_t clippa_native_detect_silence(
    const uint8_t* path_utf8, uint64_t path_len,
    float threshold_db,
    int64_t min_duration_ms,
    uint8_t* out_json, uint64_t out_cap
);
uint64_t clippa_native_detect_scenes(
    const uint8_t* path_utf8, uint64_t path_len,
    float threshold,
    uint8_t* out_json, uint64_t out_cap
);
uint64_t clippa_native_detect_beats(
    const uint8_t* path_utf8, uint64_t path_len,
    uint8_t* out_json, uint64_t out_cap
);
uint64_t clippa_native_analyze_audio(
    const uint8_t* path_utf8, uint64_t path_len,
    int64_t start_ms, int64_t dur_ms,
    uint8_t* out_json, uint64_t out_cap
);
uint32_t clippa_native_generate_proxy(
    const uint8_t* src_path, uint64_t src_len,
    const uint8_t* out_path, uint64_t out_len,
    uint32_t max_height
);

// 7. Async Multi-Engine Whisper + Speaker Diarization Runner
uint32_t clippa_native_transcribe_start(
    const uint8_t* video_path, uint64_t video_len,
    const uint8_t* lang, uint64_t lang_len,
    const uint8_t* task, uint64_t task_len,
    const uint8_t* device, uint64_t device_len,
    uint32_t batch_size
);
uint32_t clippa_native_transcribe_start_ex(
    const uint8_t* video_path, uint64_t video_len,
    const uint8_t* opts_json, uint64_t opts_len
);
// Returns: 0 = idle, 1 = running, 2 = finished_ok, 3 = error
uint32_t clippa_native_transcribe_poll(uint8_t* out_json_or_err, uint64_t out_cap, uint64_t* out_written);
void     clippa_native_transcribe_cancel(void);

// 7. Multi-Threaded HTTP/1.1 Server & 64-bit Byte-Range Media Streamer
uint32_t clippa_native_http_start(const uint8_t* web_root, uint64_t web_root_len, uint32_t preferred_port);
void     clippa_native_http_stop(void);
void     clippa_native_http_register_media(const uint8_t* id, uint64_t id_len, const uint8_t* path, uint64_t path_len);
uint32_t clippa_native_http_pop_req(
    uint32_t wait_ms,
    uint64_t* out_req_id,
    uint8_t* out_method, uint64_t method_cap, uint64_t* out_method_len,
    uint8_t* out_path, uint64_t path_cap, uint64_t* out_path_len,
    uint8_t* out_body, uint64_t body_cap, uint64_t* out_body_len
);
void     clippa_native_http_reply(
    uint64_t req_id,
    uint32_t status_code,
    const uint8_t* content_type, uint64_t ct_len,
    const uint8_t* body, uint64_t body_len
);

// 8. Native Win32 Edge WebView2 Host Window & Desktop App Utilities
uint32_t clippa_native_webview_open(
    const uint8_t* url, uint64_t url_len,
    const uint8_t* title, uint64_t title_len,
    uint32_t width, uint32_t height
);
uint32_t clippa_native_webview_is_open(void);
void     clippa_native_webview_set_dark(uint32_t dark);
void     clippa_native_webview_close(void);
uint64_t clippa_native_get_recovery_dir(uint8_t* out_utf8, uint64_t out_cap);
void     clippa_native_attach_console_if_needed(void);

#ifdef __cplusplus
}
#endif
