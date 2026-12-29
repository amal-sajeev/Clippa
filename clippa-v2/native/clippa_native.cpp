// ClippaClippa v2 — Zero-External-DLL Windows C++20 Native Engine
// Subsystems:
//   1. Persistent Direct2D + DirectWrite + WIC 1:1 WYSIWYG Compositor & Multi-Stroke Typography
//   2. Persistent FFmpeg Video Pipe + LRU Frame Cache & WIC Image/Sticker Cache
//   3. ffprobe Metadata + 8kHz PCM Peak Waveform Extractor
//   4. Built-in Windows WASAPI Low-Latency Audio Mixer + SFX Soundboard Player
//   5. Streaming FFmpeg Raw-RGBA Video Exporter (with Scream Compressor/Limiter & -14 LUFS)
//   6. Non-Blocking Whisper Auto-Transcription Subprocess Manager
//   7. Win32 COM Native File Open / Save Dialogs + DirectWrite System Font Enumerator

#include "clippa_native.h"

#include <windows.h>
#include <d2d1.h>
#include <dwrite.h>
#include <wincodec.h>
#include <shobjidl.h>
#include <mmdeviceapi.h>
#include <audioclient.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <mutex>
#include <set>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

// -----------------------------------------------------------------------------
// UTF-8 <-> UTF-16 Helpers
// -----------------------------------------------------------------------------

static std::wstring utf8_to_wide(const uint8_t* s, uint64_t len) {
    if (!s || len == 0) return L"";
    int wlen = MultiByteToWideChar(CP_UTF8, 0, (const char*)s, (int)len, nullptr, 0);
    if (wlen <= 0) return L"";
    std::wstring out((size_t)wlen, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, (const char*)s, (int)len, out.data(), wlen);
    return out;
}

static std::string wide_to_utf8(const std::wstring& w) {
    if (w.empty()) return "";
    int len = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    if (len <= 0) return "";
    std::string out((size_t)len, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), out.data(), len, nullptr, nullptr);
    return out;
}

static uint64_t copy_str_out(const std::string& src, uint8_t* dst, uint64_t cap) {
    if (!dst || cap == 0) return 0;
    uint64_t n = std::min<uint64_t>((uint64_t)src.size(), cap);
    if (n > 0) memcpy(dst, src.data(), (size_t)n);
    return n;
}

static D2D1_COLOR_F unpack_d2d_rgba(uint32_t rgba, float extra_alpha = 1.0f) {
    float r = ((rgba >> 24) & 0xFFu) / 255.0f;
    float g = ((rgba >> 16) & 0xFFu) / 255.0f;
    float b = ((rgba >> 8)  & 0xFFu) / 255.0f;
    float a = ((rgba & 0xFFu) / 255.0f) * extra_alpha;
    return D2D1::ColorF(r, g, b, std::clamp(a, 0.0f, 1.0f));
}

// Run hidden console command and capture stdout bytes
static bool run_process_capture(const std::wstring& cmdline, std::vector<uint8_t>& out_bytes, DWORD timeout_ms = 60000) {
    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 1024 * 1024)) return false;
    SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);

    HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdOutput = hWrite;
    si.hStdError  = hNul ? hNul : hWrite;
    si.hStdInput  = GetStdHandle(STD_INPUT_HANDLE);

    PROCESS_INFORMATION pi = {};
    std::wstring mutable_cmd = cmdline;
    BOOL started = CreateProcessW(
        nullptr, mutable_cmd.data(), nullptr, nullptr, TRUE,
        CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi
    );
    CloseHandle(hWrite);
    if (hNul) CloseHandle(hNul);

    if (!started) {
        CloseHandle(hRead);
        return false;
    }

    out_bytes.clear();
    uint8_t buf[32768];
    DWORD got = 0;
    while (ReadFile(hRead, buf, sizeof(buf), &got, nullptr) && got > 0) {
        out_bytes.insert(out_bytes.end(), buf, buf + got);
    }
    CloseHandle(hRead);

    WaitForSingleObject(pi.hProcess, timeout_ms);
    DWORD exit_code = 1;
    GetExitCodeProcess(pi.hProcess, &exit_code);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return exit_code == 0;
}

// -----------------------------------------------------------------------------
// Persistent COM Singletons (Direct2D + DirectWrite + WIC)
// -----------------------------------------------------------------------------

struct D2dContext {
    bool initialized = false;
    IWICImagingFactory* wic = nullptr;
    ID2D1Factory* d2d = nullptr;
    IDWriteFactory* dw = nullptr;
    ID2D1StrokeStyle* stroke_round = nullptr;
    ID2D1StrokeStyle* stroke_bevel = nullptr;
    ID2D1StrokeStyle* stroke_miter = nullptr;

    uint32_t canvas_w = 0;
    uint32_t canvas_h = 0;
    std::vector<uint8_t> canvas_rgba; // Composited straight-alpha RGBA8 frame

    bool ensure() {
        if (initialized) return true;
        CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
        if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&wic)))) return false;
        if (FAILED(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, &d2d))) return false;
        if (FAILED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<IUnknown**>(&dw)))) return false;

        d2d->CreateStrokeStyle(D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_LINE_JOIN_ROUND, 10.0f), nullptr, 0, &stroke_round);
        d2d->CreateStrokeStyle(D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_FLAT, D2D1_CAP_STYLE_FLAT, D2D1_CAP_STYLE_FLAT, D2D1_LINE_JOIN_BEVEL, 10.0f), nullptr, 0, &stroke_bevel);
        d2d->CreateStrokeStyle(D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_SQUARE, D2D1_CAP_STYLE_SQUARE, D2D1_CAP_STYLE_SQUARE, D2D1_LINE_JOIN_MITER_OR_BEVEL, 10.0f), nullptr, 0, &stroke_miter);
        initialized = true;
        return true;
    }
};

static D2dContext g_ctx;

// -----------------------------------------------------------------------------
// 1. System Fonts & Win32 COM File Open/Save Dialogs
// -----------------------------------------------------------------------------

extern "C" uint64_t clippa_native_list_fonts(uint8_t* out_utf8, uint64_t out_cap) {
    if (!g_ctx.ensure()) return 0;
    IDWriteFontCollection* coll = nullptr;
    if (FAILED(g_ctx.dw->GetSystemFontCollection(&coll, FALSE)) || !coll) return 0;

    UINT32 count = coll->GetFontFamilyCount();
    std::set<std::string> names;
    for (UINT32 i = 0; i < count; ++i) {
        IDWriteFontFamily* fam = nullptr;
        if (FAILED(coll->GetFontFamily(i, &fam)) || !fam) continue;
        IDWriteLocalizedStrings* loc = nullptr;
        if (SUCCEEDED(fam->GetFamilyNames(&loc)) && loc) {
            UINT32 idx = 0;
            BOOL exists = FALSE;
            loc->FindLocaleName(L"en-us", &idx, &exists);
            if (!exists) idx = 0;
            UINT32 slen = 0;
            if (SUCCEEDED(loc->GetStringLength(idx, &slen)) && slen > 0) {
                std::wstring ws(slen + 1, L'\0');
                if (SUCCEEDED(loc->GetString(idx, ws.data(), slen + 1))) {
                    ws.resize(slen);
                    std::string u8 = wide_to_utf8(ws);
                    if (!u8.empty() && u8[0] != '@') names.insert(u8);
                }
            }
            loc->Release();
        }
        fam->Release();
    }
    coll->Release();

    std::string joined;
    for (const auto& n : names) {
        if (!joined.empty()) joined.push_back('\n');
        joined += n;
    }
    return copy_str_out(joined, out_utf8, out_cap);
}

static void fill_dialog_filters(uint32_t kind, std::vector<COMDLG_FILTERSPEC>& specs) {
    switch (kind) {
        case 1: // Video
            specs.push_back({ L"Video Files", L"*.mp4;*.mkv;*.webm;*.mov;*.avi;*.ts;*.flv" });
            break;
        case 2: // Subtitles
            specs.push_back({ L"Subtitle Files", L"*.srt;*.ass;*.ssa;*.vtt" });
            specs.push_back({ L"ASS Subtitles (*.ass)", L"*.ass" });
            specs.push_back({ L"SRT Subtitles (*.srt)", L"*.srt" });
            break;
        case 3: // Project
            specs.push_back({ L"ClippaClippa Project (*.clippa;*.json)", L"*.clippa;*.json" });
            break;
        case 4: // Image / Avatar / Sticker
            specs.push_back({ L"Images & Stickers", L"*.png;*.webp;*.jpg;*.jpeg;*.gif;*.bmp" });
            break;
        case 5: // Audio / BGM / SFX
            specs.push_back({ L"Audio Files", L"*.wav;*.mp3;*.ogg;*.flac;*.m4a;*.opus" });
            break;
        case 6: // PNG Frame
            specs.push_back({ L"PNG Image (*.png)", L"*.png" });
            break;
        default:
            break;
    }
    specs.push_back({ L"All Files (*.*)", L"*.*" });
}

extern "C" uint64_t clippa_native_open_file_dialog(
    const uint8_t* title, uint64_t title_len,
    uint32_t filter_kind,
    uint8_t* out_utf8, uint64_t out_cap
) {
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    IFileOpenDialog* dlg = nullptr;
    if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dlg))) || !dlg) return 0;

    std::wstring wtitle = utf8_to_wide(title, title_len);
    if (!wtitle.empty()) dlg->SetTitle(wtitle.c_str());

    std::vector<COMDLG_FILTERSPEC> specs;
    fill_dialog_filters(filter_kind, specs);
    dlg->SetFileTypes((UINT)specs.size(), specs.data());

    uint64_t written = 0;
    if (SUCCEEDED(dlg->Show(GetActiveWindow()))) {
        IShellItem* item = nullptr;
        if (SUCCEEDED(dlg->GetResult(&item)) && item) {
            PWSTR psz = nullptr;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &psz)) && psz) {
                std::string u8 = wide_to_utf8(psz);
                written = copy_str_out(u8, out_utf8, out_cap);
                CoTaskMemFree(psz);
            }
            item->Release();
        }
    }
    dlg->Release();
    return written;
}

extern "C" uint64_t clippa_native_save_file_dialog(
    const uint8_t* title, uint64_t title_len,
    const uint8_t* default_name, uint64_t default_name_len,
    uint32_t filter_kind,
    uint8_t* out_utf8, uint64_t out_cap
) {
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    IFileSaveDialog* dlg = nullptr;
    if (FAILED(CoCreateInstance(CLSID_FileSaveDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dlg))) || !dlg) return 0;

    std::wstring wtitle = utf8_to_wide(title, title_len);
    if (!wtitle.empty()) dlg->SetTitle(wtitle.c_str());

    std::wstring wdef = utf8_to_wide(default_name, default_name_len);
    if (!wdef.empty()) dlg->SetFileName(wdef.c_str());

    std::vector<COMDLG_FILTERSPEC> specs;
    fill_dialog_filters(filter_kind, specs);
    dlg->SetFileTypes((UINT)specs.size(), specs.data());

    uint64_t written = 0;
    if (SUCCEEDED(dlg->Show(GetActiveWindow()))) {
        IShellItem* item = nullptr;
        if (SUCCEEDED(dlg->GetResult(&item)) && item) {
            PWSTR psz = nullptr;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &psz)) && psz) {
                std::string u8 = wide_to_utf8(psz);
                written = copy_str_out(u8, out_utf8, out_cap);
                CoTaskMemFree(psz);
            }
            item->Release();
        }
    }
    dlg->Release();
    return written;
}

// -----------------------------------------------------------------------------
// 2. Media Probing & Waveform Peak Envelope Extraction
// -----------------------------------------------------------------------------

extern "C" uint32_t clippa_native_probe_media(
    const uint8_t* path_utf8, uint64_t path_len,
    ClippaMediaInfoC* out_info
) {
    if (!path_utf8 || path_len == 0 || !out_info) return 0;
    memset(out_info, 0, sizeof(*out_info));
    std::wstring wpath = utf8_to_wide(path_utf8, path_len);
    if (GetFileAttributesW(wpath.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    // Check if image via WIC first (fast path for PNG/WebP/JPG)
    if (g_ctx.ensure()) {
        IWICBitmapDecoder* dec = nullptr;
        if (SUCCEEDED(g_ctx.wic->CreateDecoderFromFilename(wpath.c_str(), nullptr, GENERIC_READ, WICDecodeMetadataCacheOnDemand, &dec)) && dec) {
            IWICBitmapFrameDecode* frm = nullptr;
            if (SUCCEEDED(dec->GetFrame(0, &frm)) && frm) {
                UINT w = 0, h = 0;
                frm->GetSize(&w, &h);
                if (w > 0 && h > 0) {
                    // Verify extension is image-like so .mp4 thumbnails aren't misclassified
                    std::string u8((const char*)path_utf8, (size_t)path_len);
                    for (auto& c : u8) c = (char)tolower((unsigned char)c);
                    if (u8.ends_with(".png") || u8.ends_with(".jpg") || u8.ends_with(".jpeg") ||
                        u8.ends_with(".webp") || u8.ends_with(".bmp") || u8.ends_with(".gif")) {
                        out_info->duration_ms = 5000;
                        out_info->width = w;
                        out_info->height = h;
                        out_info->fps_milli = 60000;
                        out_info->has_audio = 0;
                        frm->Release();
                        dec->Release();
                        return 1;
                    }
                }
                frm->Release();
            }
            dec->Release();
        }
    }

    std::wstring cmd = L"ffprobe -v error -show_entries format=duration:stream=codec_type,width,height,r_frame_rate -of default=noprint_wrappers=1 \"" + wpath + L"\"";
    std::vector<uint8_t> out;
    if (!run_process_capture(cmd, out, 15000)) return 0;

    std::string text((const char*)out.data(), out.size());
    double dur_s = 0.0;
    uint32_t vw = 0, vh = 0, fps_m = 30000, has_aud = 0;

    size_t pos = 0;
    while (pos < text.size()) {
        size_t nl = text.find('\n', pos);
        if (nl == std::string::npos) nl = text.size();
        std::string line = text.substr(pos, nl - pos);
        if (!line.empty() && line.back() == '\r') line.pop_back();
        pos = nl + 1;

        if (line.starts_with("duration=")) {
            double d = atof(line.c_str() + 9);
            if (d > dur_s) dur_s = d;
        } else if (line.starts_with("width=")) {
            uint32_t v = (uint32_t)atoi(line.c_str() + 6);
            if (v > 0 && vw == 0) vw = v;
        } else if (line.starts_with("height=")) {
            uint32_t v = (uint32_t)atoi(line.c_str() + 7);
            if (v > 0 && vh == 0) vh = v;
        } else if (line == "codec_type=audio") {
            has_aud = 1;
        } else if (line.starts_with("r_frame_rate=")) {
            const char* s = line.c_str() + 13;
            const char* slash = strchr(s, '/');
            if (slash) {
                double num = atof(s);
                double den = atof(slash + 1);
                if (num > 0.0 && den > 0.0) {
                    double f = num / den;
                    if (f >= 1.0 && f <= 240.0) fps_m = (uint32_t)(f * 1000.0 + 0.5);
                }
            }
        }
    }

    out_info->duration_ms = (int64_t)(dur_s * 1000.0 + 0.5);
    out_info->width = vw > 0 ? vw : 1920;
    out_info->height = vh > 0 ? vh : 1080;
    out_info->fps_milli = fps_m;
    out_info->has_audio = has_aud;
    return out_info->duration_ms > 0 ? 1u : 0u;
}

static uint32_t g_decode_fps = 30;

extern "C" void clippa_native_set_decode_fps(uint32_t fps) {
    g_decode_fps = std::clamp<uint32_t>(fps, 15u, 120u);
}

static bool extract_waveform_streamed(
    const std::wstring& cmd,
    int64_t expected_samples,
    uint8_t* out_peaks,
    uint64_t num_bins
) {
    if (!out_peaks || num_bins == 0) return false;
    memset(out_peaks, 0, (size_t)num_bins);

    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 512 * 1024)) return false;
    SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);
    HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdOutput = hWrite;
    si.hStdError  = hNul ? hNul : hWrite;
    si.hStdInput  = GetStdHandle(STD_INPUT_HANDLE);

    PROCESS_INFORMATION pi = {};
    std::wstring mcmd = cmd;
    BOOL started = CreateProcessW(nullptr, mcmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    CloseHandle(hWrite);
    if (hNul) CloseHandle(hNul);
    if (!started) {
        CloseHandle(hRead);
        return false;
    }

    std::vector<uint16_t> bins((size_t)num_bins, 0);
    uint16_t global_max = 1;
    uint8_t buf[65536];
    uint8_t carry = 0;
    bool has_carry = false;
    int64_t sample_idx = 0;
    const int64_t total_est = std::max<int64_t>(expected_samples, (int64_t)num_bins);
    const bool exact_known = expected_samples > 0;
    std::vector<uint16_t> coarse;
    if (!exact_known) coarse.reserve(16384);

    DWORD got = 0;
    uint16_t coarse_peak = 0;
    int coarse_count = 0;

    while (ReadFile(hRead, buf, sizeof(buf), &got, nullptr) && got > 0) {
        size_t i = 0;
        if (has_carry) {
            int16_t s = (int16_t)((uint16_t)carry | ((uint16_t)buf[0] << 8));
            int32_t v = s;
            uint16_t av = (uint16_t)(v < 0 ? -v : v);
            if (exact_known) {
                uint64_t b = (uint64_t)std::min<int64_t>((sample_idx * (int64_t)num_bins) / total_est, (int64_t)num_bins - 1);
                if (av > bins[(size_t)b]) bins[(size_t)b] = av;
                if (av > global_max) global_max = av;
            } else {
                if (av > coarse_peak) coarse_peak = av;
                if (++coarse_count >= 128) { coarse.push_back(coarse_peak); coarse_peak = 0; coarse_count = 0; }
            }
            sample_idx++;
            has_carry = false;
            i = 1;
        }
        for (; i + 1 < got; i += 2) {
            int16_t s = (int16_t)((uint16_t)buf[i] | ((uint16_t)buf[i + 1] << 8));
            int32_t v = s;
            uint16_t av = (uint16_t)(v < 0 ? -v : v);
            if (exact_known) {
                uint64_t b = (uint64_t)std::min<int64_t>((sample_idx * (int64_t)num_bins) / total_est, (int64_t)num_bins - 1);
                if (av > bins[(size_t)b]) bins[(size_t)b] = av;
                if (av > global_max) global_max = av;
            } else {
                if (av > coarse_peak) coarse_peak = av;
                if (++coarse_count >= 128) { coarse.push_back(coarse_peak); coarse_peak = 0; coarse_count = 0; }
            }
            sample_idx++;
        }
        if (i < got) {
            carry = buf[i];
            has_carry = true;
        }
    }
    CloseHandle(hRead);
    WaitForSingleObject(pi.hProcess, 15000);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);

    if (sample_idx < 4) return false;

    if (!exact_known) {
        if (coarse_count > 0) coarse.push_back(coarse_peak);
        if (coarse.empty()) return false;
        size_t n = coarse.size();
        for (uint64_t b = 0; b < num_bins; ++b) {
            size_t s0 = (size_t)((b * n) / num_bins);
            size_t s1 = (size_t)(((b + 1) * n) / num_bins);
            if (s1 <= s0) s1 = std::min(n, s0 + 1);
            uint16_t pk = 0;
            for (size_t k = s0; k < s1; ++k) if (coarse[k] > pk) pk = coarse[k];
            bins[(size_t)b] = pk;
            if (pk > global_max) global_max = pk;
        }
    }

    // Use soft floor so quiet speech stays legible while peaks stay proportional
    const float denom = std::max<float>((float)global_max, 1200.0f);
    for (uint64_t b = 0; b < num_bins; ++b) {
        float norm = (float)bins[(size_t)b] / denom;
        float curved = sqrtf(std::clamp(norm, 0.0f, 1.0f));
        out_peaks[(size_t)b] = (uint8_t)(curved * 255.0f + 0.5f);
    }
    return true;
}

extern "C" uint32_t clippa_native_extract_waveform_window(
    const uint8_t* path_utf8, uint64_t path_len,
    int64_t start_ms, int64_t dur_ms,
    uint8_t* out_peaks, uint64_t num_bins
) {
    if (!path_utf8 || path_len == 0 || !out_peaks || num_bins == 0 || dur_ms <= 0) return 0;
    if (start_ms < 0) start_ms = 0;
    // Clamp absurdly huge single window requests to 120s so UI stays snappy
    int64_t safe_dur = std::min<int64_t>(dur_ms, 120000);
    std::wstring wpath = utf8_to_wide(path_utf8, path_len);

    // Choose sample rate proportional to window length (high res for zoom-in, ultra-fast for wide views)
    uint32_t sr = safe_dur <= 10000 ? 4000 : (safe_dur <= 45000 ? 2000 : 1000);
    wchar_t ss_buf[64], t_buf[64], sr_buf[32];
    swprintf_s(ss_buf, L"%.3f", start_ms / 1000.0);
    swprintf_s(t_buf, L"%.3f", safe_dur / 1000.0);
    swprintf_s(sr_buf, L"%u", sr);

    std::wstring cmd = std::wstring(L"ffmpeg -v error -ss ") + ss_buf + L" -t " + t_buf +
        L" -i \"" + wpath + L"\" -vn -ac 1 -ar " + sr_buf + L" -f s16le -";
    int64_t expected_samples = (safe_dur * (int64_t)sr) / 1000;
    return extract_waveform_streamed(cmd, expected_samples, out_peaks, num_bins) ? 1u : 0u;
}

extern "C" uint32_t clippa_native_extract_waveform(
    const uint8_t* path_utf8, uint64_t path_len,
    uint8_t* out_peaks, uint64_t num_bins
) {
    if (!path_utf8 || path_len == 0 || !out_peaks || num_bins == 0) return 0;
    // Stream-capped 10-minute overview so opening a 4-hour 64 GB VOD never hangs or OOMs
    std::wstring wpath = utf8_to_wide(path_utf8, path_len);
    std::wstring cmd = L"ffmpeg -v error -t 600 -i \"" + wpath + L"\" -vn -ac 1 -ar 1000 -f s16le -";
    return extract_waveform_streamed(cmd, 0, out_peaks, num_bins) ? 1u : 0u;
}

// -----------------------------------------------------------------------------
// 3. Cached Image & Video Frame Decoder (Persistent Sequential FFmpeg Pipe + LRU)
// -----------------------------------------------------------------------------

struct CachedImage {
    uint32_t w = 0;
    uint32_t h = 0;
    std::vector<uint8_t> rgba;
};

static std::unordered_map<std::string, CachedImage> g_image_cache;

static const CachedImage* load_cached_image(const std::string& path_u8) {
    auto it = g_image_cache.find(path_u8);
    if (it != g_image_cache.end()) return &it->second;
    if (!g_ctx.ensure()) return nullptr;

    std::wstring wp = utf8_to_wide((const uint8_t*)path_u8.data(), path_u8.size());
    IWICBitmapDecoder* dec = nullptr;
    if (FAILED(g_ctx.wic->CreateDecoderFromFilename(wp.c_str(), nullptr, GENERIC_READ, WICDecodeMetadataCacheOnDemand, &dec)) || !dec)
        return nullptr;

    IWICBitmapFrameDecode* frm = nullptr;
    IWICFormatConverter* conv = nullptr;
    CachedImage img;
    bool ok = false;

    if (SUCCEEDED(dec->GetFrame(0, &frm)) && frm) {
        UINT w = 0, h = 0;
        frm->GetSize(&w, &h);
        if (w > 0 && h > 0 && w <= 8192 && h <= 8192 && SUCCEEDED(g_ctx.wic->CreateFormatConverter(&conv)) && conv) {
            if (SUCCEEDED(conv->Initialize(frm, GUID_WICPixelFormat32bppRGBA, WICBitmapDitherTypeNone, nullptr, 0.0f, WICBitmapPaletteTypeCustom))) {
                img.w = w;
                img.h = h;
                img.rgba.resize((size_t)w * (size_t)h * 4u);
                if (SUCCEEDED(conv->CopyPixels(nullptr, w * 4u, (UINT)img.rgba.size(), img.rgba.data()))) {
                    ok = true;
                }
            }
            conv->Release();
        }
        frm->Release();
    }
    dec->Release();
    if (!ok) return nullptr;

    if (g_image_cache.size() > 64) g_image_cache.clear();
    auto [ins_it, _] = g_image_cache.emplace(path_u8, std::move(img));
    return &ins_it->second;
}

struct VideoFrameSlot {
    int64_t bucket_ms = -1;
    uint32_t w = 0;
    uint32_t h = 0;
    std::vector<uint8_t> rgba;
};

struct VideoPipeStream {
    std::string path;
    uint32_t dec_w = 0;
    uint32_t dec_h = 0;
    uint32_t fps = 30;
    int64_t next_frame_ms = -100000;
    HANDLE hProc = nullptr;
    HANDLE hPipe = nullptr;
    std::deque<VideoFrameSlot> lru;

    void close_pipe() {
        if (hPipe) { CloseHandle(hPipe); hPipe = nullptr; }
        if (hProc) {
            TerminateProcess(hProc, 0);
            WaitForSingleObject(hProc, 200);
            CloseHandle(hProc);
            hProc = nullptr;
        }
    }

    ~VideoPipeStream() { close_pipe(); }

    bool open_at(int64_t start_ms, uint32_t target_w, uint32_t target_h, uint32_t target_fps) {
        close_pipe();
        dec_w = target_w;
        dec_h = target_h;
        fps = std::clamp<uint32_t>(target_fps, 15u, 120u);
        if (start_ms < 0) start_ms = 0;

        wchar_t ss_buf[64];
        swprintf_s(ss_buf, L"%.3f", start_ms / 1000.0);
        std::wstring wp = utf8_to_wide((const uint8_t*)path.data(), path.size());
        wchar_t sz_buf[64], fps_buf[32];
        swprintf_s(sz_buf, L"%ux%u", dec_w, dec_h);
        swprintf_s(fps_buf, L"%u", fps);

        std::wstring cmd = std::wstring(L"ffmpeg -v error -threads 0 -ss ") + ss_buf +
            L" -i \"" + wp + L"\" -an -vf fps=" + fps_buf + L",scale=" + sz_buf +
            L":flags=fast_bilinear -f rawvideo -pix_fmt rgba -";

        SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
        HANDLE hRead = nullptr, hWrite = nullptr;
        if (!CreatePipe(&hRead, &hWrite, &sa, 8 * 1024 * 1024)) return false;
        SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);
        HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);

        STARTUPINFOW si = {};
        si.cb = sizeof(si);
        si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
        si.wShowWindow = SW_HIDE;
        si.hStdOutput = hWrite;
        si.hStdError  = hNul ? hNul : hWrite;
        si.hStdInput  = GetStdHandle(STD_INPUT_HANDLE);

        PROCESS_INFORMATION pi = {};
        BOOL ok = CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
        CloseHandle(hWrite);
        if (hNul) CloseHandle(hNul);
        if (!ok) {
            CloseHandle(hRead);
            return false;
        }
        CloseHandle(pi.hThread);
        hProc = pi.hProcess;
        hPipe = hRead;
        int64_t step_ms = std::max<int64_t>(1, 1000 / (int64_t)fps);
        next_frame_ms = (start_ms / step_ms) * step_ms;
        return true;
    }

    bool read_one_frame(VideoFrameSlot& out) {
        if (!hPipe) return false;
        size_t need = (size_t)dec_w * (size_t)dec_h * 4u;
        out.w = dec_w;
        out.h = dec_h;
        out.bucket_ms = next_frame_ms;
        out.rgba.resize(need);
        size_t total = 0;
        while (total < need) {
            DWORD got = 0;
            if (!ReadFile(hPipe, out.rgba.data() + total, (DWORD)(need - total), &got, nullptr) || got == 0) {
                close_pipe();
                return false;
            }
            total += got;
        }
        next_frame_ms += std::max<int64_t>(1, 1000 / (int64_t)fps);
        return true;
    }

    const VideoFrameSlot* get_frame(int64_t time_ms, uint32_t target_w, uint32_t target_h) {
        if (time_ms < 0) time_ms = 0;
        uint32_t want_fps = g_decode_fps;
        int64_t step_ms = std::max<int64_t>(1, 1000 / (int64_t)want_fps);
        int64_t bucket = (time_ms / step_ms) * step_ms;

        for (const auto& s : lru) {
            if (std::abs(s.bucket_ms - bucket) <= step_ms && s.w == target_w && s.h == target_h) {
                return &s;
            }
        }

        // Generous 2500ms forward window so sequential export never respawns FFmpeg!
        if (!hPipe || fps != want_fps || dec_w != target_w || dec_h != target_h ||
            bucket < next_frame_ms - step_ms || bucket > next_frame_ms + 2500) {
            if (!open_at(bucket, target_w, target_h, want_fps)) return lru.empty() ? nullptr : &lru.back();
        }

        const VideoFrameSlot* best = nullptr;
        while (hPipe) {
            VideoFrameSlot slot;
            if (!read_one_frame(slot)) break;
            int64_t sb = slot.bucket_ms;
            if (lru.size() >= 24) lru.pop_front();
            lru.push_back(std::move(slot));
            best = &lru.back();
            if (sb >= bucket - (step_ms / 2)) break;
        }
        return best ? best : (lru.empty() ? nullptr : &lru.back());
    }
};

static std::unordered_map<std::string, std::unique_ptr<VideoPipeStream>> g_video_streams;

static const VideoFrameSlot* decode_video_frame_cached(const std::string& path_u8, int64_t time_ms, uint32_t target_w, uint32_t target_h) {
    auto& ptr = g_video_streams[path_u8];
    if (!ptr) {
        if (g_video_streams.size() > 8) g_video_streams.clear();
        ptr = std::make_unique<VideoPipeStream>();
        ptr->path = path_u8;
    }
    return ptr->get_frame(time_ms, target_w, target_h);
}

// -----------------------------------------------------------------------------
// 4. Compositor Frame Operations (Layers, Blend Modes, Chroma Key, Grading, Post-FX)
// -----------------------------------------------------------------------------

extern "C" uint32_t clippa_native_begin_frame(uint32_t width, uint32_t height, uint32_t bg_rgba) {
    if (width == 0 || height == 0 || width > 7680 || height > 4320) return 0;
    if (!g_ctx.ensure()) return 0;

    g_ctx.canvas_w = width;
    g_ctx.canvas_h = height;
    size_t n = (size_t)width * (size_t)height * 4u;
    g_ctx.canvas_rgba.resize(n);

    uint8_t r = (uint8_t)((bg_rgba >> 24) & 0xFFu);
    uint8_t g = (uint8_t)((bg_rgba >> 16) & 0xFFu);
    uint8_t b = (uint8_t)((bg_rgba >> 8)  & 0xFFu);
    uint8_t a = (uint8_t)(bg_rgba & 0xFFu);

    uint32_t packed = (uint32_t)r | ((uint32_t)g << 8) | ((uint32_t)b << 16) | ((uint32_t)a << 24);
    uint32_t* p32 = reinterpret_cast<uint32_t*>(g_ctx.canvas_rgba.data());
    size_t px_count = (size_t)width * (size_t)height;
    std::fill(p32, p32 + px_count, packed);
    return 1;
}

static inline uint8_t blend_ch(uint8_t dst, uint8_t src, uint32_t mode) {
    switch (mode) {
        case 1: // Multiply (great for white-background stock memes!)
            return (uint8_t)(((uint32_t)dst * (uint32_t)src) / 255u);
        case 2: // Screen
            return (uint8_t)(255u - (((255u - dst) * (255u - src)) / 255u));
        case 3: // Overlay
            return dst < 128u
                ? (uint8_t)((2u * dst * src) / 255u)
                : (uint8_t)(255u - ((2u * (255u - dst) * (255u - src)) / 255u));
        case 4: // Add
            return (uint8_t)std::min<uint32_t>(255u, (uint32_t)dst + (uint32_t)src);
        default:
            return src;
    }
}

extern "C" uint32_t clippa_native_draw_media_layer(
    const uint8_t* path_utf8, uint64_t path_len,
    uint32_t is_image,
    const ClippaLayerDrawC* spec
) {
    if (!path_utf8 || path_len == 0 || !spec || g_ctx.canvas_w == 0 || g_ctx.canvas_h == 0) return 0;
    if (spec->opacity <= 0.001f || spec->dst_w <= 1.0f || spec->dst_h <= 1.0f) return 1;

    std::string path_u8((const char*)path_utf8, (size_t)path_len);
    const uint8_t* src_px = nullptr;
    uint32_t src_w = 0, src_h = 0;

    if (is_image) {
        const CachedImage* ci = load_cached_image(path_u8);
        if (!ci) return 0;
        src_px = ci->rgba.data();
        src_w = ci->w;
        src_h = ci->h;
    } else {
        uint32_t dec_w = std::min<uint32_t>(g_ctx.canvas_w, 1280u);
        uint32_t dec_h = std::max<uint32_t>(2u, (dec_w * g_ctx.canvas_h) / g_ctx.canvas_w) & ~1u;
        const VideoFrameSlot* vf = decode_video_frame_cached(path_u8, spec->source_time_ms, dec_w, dec_h);
        if (!vf || vf->rgba.empty()) return 0;
        src_px = vf->rgba.data();
        src_w = vf->w;
        src_h = vf->h;
    }

    const int cw = (int)g_ctx.canvas_w;
    const int ch = (int)g_ctx.canvas_h;

    float u0 = std::clamp(spec->crop_l, 0.0f, 0.95f);
    float u1 = std::clamp(1.0f - spec->crop_r, u0 + 0.01f, 1.0f);
    float v0 = std::clamp(spec->crop_t, 0.0f, 0.95f);
    float v1 = std::clamp(1.0f - spec->crop_b, v0 + 0.01f, 1.0f);

    float cx = spec->dst_x + spec->dst_w * 0.5f;
    float cy = spec->dst_y + spec->dst_h * 0.5f;
    float half_w = spec->dst_w * 0.5f;
    float half_h = spec->dst_h * 0.5f;

    float rad = -spec->rotation_deg * 3.1415926535f / 180.0f;
    float cos_r = cosf(rad), sin_r = sinf(rad);
    float bound_r = fabsf(half_w * cos_r) + fabsf(half_h * sin_r) + 2.0f;
    float bound_b = fabsf(half_w * sin_r) + fabsf(half_h * cos_r) + 2.0f;

    int x_min = std::max(0, (int)floorf(cx - bound_r));
    int x_max = std::min(cw - 1, (int)ceilf(cx + bound_r));
    int y_min = std::max(0, (int)floorf(cy - bound_b));
    int y_max = std::min(ch - 1, (int)ceilf(cy + bound_b));

    const float tr = ((spec->tint_rgb >> 16) & 0xFFu) / 255.0f;
    const float tg = ((spec->tint_rgb >> 8)  & 0xFFu) / 255.0f;
    const float tb = (spec->tint_rgb & 0xFFu) / 255.0f;
    const float t_str = std::clamp(spec->tint_strength, 0.0f, 1.0f);
    const int pix_step = spec->pixelate >= 2.0f ? (int)spec->pixelate : 1;
    const float rad_corner = std::max(0.0f, spec->corner_radius);
    const float bw = std::max(0.0f, spec->border_w);
    const uint8_t br_r = (uint8_t)((spec->border_rgba >> 24) & 0xFFu);
    const uint8_t br_g = (uint8_t)((spec->border_rgba >> 16) & 0xFFu);
    const uint8_t br_b = (uint8_t)((spec->border_rgba >> 8)  & 0xFFu);

    const bool fast_grading =
        fabsf(spec->saturation - 1.0f) < 0.01f &&
        fabsf(spec->contrast - 1.0f) < 0.01f &&
        fabsf(spec->brightness) < 0.01f &&
        t_str < 0.01f &&
        !spec->invert_cursed &&
        spec->chroma_mode == 0;

    // Ultra-fast row-blit path for unrotated normal full-frame/scaled layers
    if (fast_grading && fabsf(spec->rotation_deg) < 0.05f && spec->blend_mode == 0 &&
        rad_corner <= 0.5f && bw <= 0.5f && pix_step == 1 && spec->opacity >= 0.995f) {
        int dx0 = std::max(0, (int)roundf(spec->dst_x));
        int dy0 = std::max(0, (int)roundf(spec->dst_y));
        int dx1 = std::min(cw, (int)roundf(spec->dst_x + spec->dst_w));
        int dy1 = std::min(ch, (int)roundf(spec->dst_y + spec->dst_h));
        if (dx0 == 0 && dy0 == 0 && dx1 == cw && dy1 == ch &&
            (uint32_t)cw == src_w && (uint32_t)ch == src_h &&
            u0 < 0.001f && u1 > 0.999f && v0 < 0.001f && v1 > 0.999f) {
            memcpy(g_ctx.canvas_rgba.data(), src_px, (size_t)cw * (size_t)ch * 4u);
            return 1;
        }
        for (int py = dy0; py < dy1; ++py) {
            float nv = ((float)py + 0.5f - spec->dst_y) / spec->dst_h;
            int sy = std::clamp((int)((v0 + nv * (v1 - v0)) * (float)src_h), 0, (int)src_h - 1);
            const uint8_t* src_row = src_px + (size_t)sy * (size_t)src_w * 4u;
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)py * (size_t)cw * 4u;
            for (int px = dx0; px < dx1; ++px) {
                float nu = ((float)px + 0.5f - spec->dst_x) / spec->dst_w;
                int sx = std::clamp((int)((u0 + nu * (u1 - u0)) * (float)src_w), 0, (int)src_w - 1);
                const uint8_t* sp = src_row + (size_t)sx * 4u;
                if (sp[3] == 255u) {
                    memcpy(dst_row + (size_t)px * 4u, sp, 4u);
                } else if (sp[3] > 0u) {
                    uint8_t* dp = dst_row + (size_t)px * 4u;
                    uint32_t a = sp[3], inv = 255u - a;
                    dp[0] = (uint8_t)((sp[0] * a + dp[0] * inv) / 255u);
                    dp[1] = (uint8_t)((sp[1] * a + dp[1] * inv) / 255u);
                    dp[2] = (uint8_t)((sp[2] * a + dp[2] * inv) / 255u);
                    dp[3] = 255u;
                }
            }
        }
        return 1;
    }

    for (int py = y_min; py <= y_max; ++py) {
        float dy = (float)py + 0.5f - cy;
        uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)py * (size_t)cw * 4u;

        for (int px = x_min; px <= x_max; ++px) {
            float dx = (float)px + 0.5f - cx;
            float lx = dx * cos_r - dy * sin_r;
            float ly = dx * sin_r + dy * cos_r;

            if (fabsf(lx) > half_w || fabsf(ly) > half_h) continue;

            // Optional rounded corner SDF check
            float edge_dist = std::min(half_w - fabsf(lx), half_h - fabsf(ly));
            if (rad_corner > 0.5f) {
                float qx = fabsf(lx) - (half_w - rad_corner);
                float qy = fabsf(ly) - (half_h - rad_corner);
                if (qx > 0.0f && qy > 0.0f) {
                    float d = sqrtf(qx * qx + qy * qy);
                    if (d > rad_corner + 0.5f) continue;
                    edge_dist = rad_corner - d;
                }
            }

            if (bw > 0.5f && edge_dist >= 0.0f && edge_dist < bw) {
                uint8_t* d = dst_row + (size_t)px * 4u;
                d[0] = br_r; d[1] = br_g; d[2] = br_b; d[3] = 255u;
                continue;
            }

            float nu = (lx + half_w) / spec->dst_w;
            float nv = (ly + half_h) / spec->dst_h;
            float su = u0 + nu * (u1 - u0);
            float sv = v0 + nv * (v1 - v0);

            int sx = std::clamp((int)(su * (float)src_w), 0, (int)src_w - 1);
            int sy = std::clamp((int)(sv * (float)src_h), 0, (int)src_h - 1);
            if (pix_step > 1) {
                sx = (sx / pix_step) * pix_step;
                sy = (sy / pix_step) * pix_step;
            }

            const uint8_t* sp = src_px + ((size_t)sy * (size_t)src_w + (size_t)sx) * 4u;
            uint8_t r = sp[0], g = sp[1], b = sp[2], a = sp[3];
            if (a == 0) continue;

            if (!fast_grading) {
                float fr = r / 255.0f, fg = g / 255.0f, fb = b / 255.0f;

                // Chroma / Luma Keying
                if (spec->chroma_mode == 1) { // Green key
                    float green_dom = fg - std::max(fr, fb);
                    if (green_dom > spec->chroma_tol) continue;
                } else if (spec->chroma_mode == 2) { // White luma key
                    if (fr > 1.0f - spec->chroma_tol && fg > 1.0f - spec->chroma_tol && fb > 1.0f - spec->chroma_tol) continue;
                } else if (spec->chroma_mode == 3) { // Black luma key
                    if (fr < spec->chroma_tol && fg < spec->chroma_tol && fb < spec->chroma_tol) continue;
                }

                // Saturation (0.0 = grayscale flashback!)
                if (fabsf(spec->saturation - 1.0f) >= 0.01f) {
                    float luma = 0.2126f * fr + 0.7152f * fg + 0.0722f * fb;
                    fr = luma + (fr - luma) * spec->saturation;
                    fg = luma + (fg - luma) * spec->saturation;
                    fb = luma + (fb - luma) * spec->saturation;
                }

                // Contrast & Brightness
                fr = (fr - 0.5f) * spec->contrast + 0.5f + spec->brightness;
                fg = (fg - 0.5f) * spec->contrast + 0.5f + spec->brightness;
                fb = (fb - 0.5f) * spec->contrast + 0.5f + spec->brightness;

                // Cursed horror high-contrast invert
                if (spec->invert_cursed) {
                    float luma = 0.299f * fr + 0.587f * fg + 0.114f * fb;
                    float inv = 1.0f - luma;
                    inv = std::clamp((inv - 0.45f) * 3.2f + 0.5f, 0.0f, 1.0f);
                    fr = fg = fb = inv;
                }

                // Colorize / Horror Red Tint
                if (t_str > 0.005f) {
                    fr = fr * (1.0f - t_str) + (fr * tr * 1.35f) * t_str;
                    fg = fg * (1.0f - t_str) + (fg * tg) * t_str;
                    fb = fb * (1.0f - t_str) + (fb * tb) * t_str;
                }

                r = (uint8_t)(std::clamp(fr, 0.0f, 1.0f) * 255.0f + 0.5f);
                g = (uint8_t)(std::clamp(fg, 0.0f, 1.0f) * 255.0f + 0.5f);
                b = (uint8_t)(std::clamp(fb, 0.0f, 1.0f) * 255.0f + 0.5f);
            }

            uint32_t eff_a = (uint32_t)((a * std::clamp(spec->opacity, 0.0f, 1.0f)) + 0.5f);
            if (eff_a == 0) continue;

            uint8_t* dp = dst_row + (size_t)px * 4u;
            uint8_t br = blend_ch(dp[0], r, spec->blend_mode);
            uint8_t bg = blend_ch(dp[1], g, spec->blend_mode);
            uint8_t bb = blend_ch(dp[2], b, spec->blend_mode);

            if (eff_a >= 255u && spec->blend_mode == 0) {
                dp[0] = br; dp[1] = bg; dp[2] = bb; dp[3] = 255u;
            } else {
                uint32_t inv_a = 255u - eff_a;
                dp[0] = (uint8_t)((br * eff_a + dp[0] * inv_a) / 255u);
                dp[1] = (uint8_t)((bg * eff_a + dp[1] * inv_a) / 255u);
                dp[2] = (uint8_t)((bb * eff_a + dp[2] * inv_a) / 255u);
                dp[3] = (uint8_t)std::min<uint32_t>(255u, dp[3] + eff_a);
            }
        }
    }
    return 1;
}

extern "C" uint32_t clippa_native_apply_post_fx(
    uint32_t vignette_mode, float vignette_strength,
    float fade_black, float fade_white,
    float tv_static_strength, uint32_t seed
) {
    if (g_ctx.canvas_w == 0 || g_ctx.canvas_h == 0) return 0;
    const int cw = (int)g_ctx.canvas_w;
    const int ch = (int)g_ctx.canvas_h;
    const float fb = std::clamp(fade_black, 0.0f, 1.0f);
    const float fw = std::clamp(fade_white, 0.0f, 1.0f);
    const float vs = std::clamp(vignette_strength, 0.0f, 1.0f);
    const float ts = std::clamp(tv_static_strength, 0.0f, 1.0f);

    if (vignette_mode == 0 && fb < 0.005f && fw < 0.005f && ts < 0.005f) return 1;

    uint32_t rng = seed ? seed : 0x9E3779B9u;
    for (int y = 0; y < ch; ++y) {
        float ny = ((float)y / (float)ch) * 2.0f - 1.0f;
        uint8_t* row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
        rng ^= (uint32_t)(y * 2654435761u);

        for (int x = 0; x < cw; ++x) {
            uint8_t* p = row + (size_t)x * 4u;
            float r = p[0], g = p[1], b = p[2];

            if (vignette_mode > 0 && vs > 0.005f) {
                float nx = ((float)x / (float)cw) * 2.0f - 1.0f;
                if (vignette_mode == 2) {
                    // Rough torn-brush recorded-video border (like Nekomikuri 03:11!)
                    uint32_t h = (uint32_t)(x * 374761393u + y * 668265263u);
                    h = (h ^ (h >> 13)) * 1274126177u;
                    float jitter = ((h & 0xFFu) / 255.0f - 0.5f) * 0.14f;
                    float edge = std::max(fabsf(nx), fabsf(ny)) + jitter;
                    float dark = std::clamp((edge - 0.78f) * 5.5f * vs, 0.0f, 1.0f);
                    r *= (1.0f - dark); g *= (1.0f - dark); b *= (1.0f - dark);
                } else {
                    float d2 = nx * nx + ny * ny;
                    float dark = std::clamp((d2 - 0.45f) * 0.65f * vs, 0.0f, 0.92f);
                    r *= (1.0f - dark); g *= (1.0f - dark); b *= (1.0f - dark);
                }
            }

            if (ts > 0.005f) {
                rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
                float noise = (float)(rng & 0xFFu);
                if ((y & 3) == 0) noise *= 0.65f; // CRT scanline
                r = r * (1.0f - ts) + noise * ts;
                g = g * (1.0f - ts) + noise * ts;
                b = b * (1.0f - ts) + noise * ts;
            }

            if (fb > 0.005f) {
                float k = 1.0f - fb;
                r *= k; g *= k; b *= k;
            }
            if (fw > 0.005f) {
                r = r + (255.0f - r) * fw;
                g = g + (255.0f - g) * fw;
                b = b + (255.0f - b) * fw;
            }

            p[0] = (uint8_t)std::clamp(r, 0.0f, 255.0f);
            p[1] = (uint8_t)std::clamp(g, 0.0f, 255.0f);
            p[2] = (uint8_t)std::clamp(b, 0.0f, 255.0f);
        }
    }
    return 1;
}

// -----------------------------------------------------------------------------
// 5. Direct2D + DirectWrite Vector Multi-Stroke & Multi-Shadow Subtitle Renderer
// -----------------------------------------------------------------------------

class MultiStrokeTextRenderer final : public IDWriteTextRenderer {
    LONG ref_count_ = 1;
public:
    D2dContext* ctx = nullptr;
    ID2D1RenderTarget* rt = nullptr;
    const ClippaSubDrawC* spec = nullptr;
    const ClippaStrokeC* strokes = nullptr;
    uint64_t stroke_count = 0;
    const ClippaShadowC* shadows = nullptr;
    uint64_t shadow_count = 0;
    float center_x = 0.0f;
    float center_y = 0.0f;
    float max_stroke_w = 0.0f;

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) noexcept override {
        if (riid == __uuidof(IUnknown) || riid == __uuidof(IDWritePixelSnapping) || riid == __uuidof(IDWriteTextRenderer)) {
            *ppv = this;
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() noexcept override { return (ULONG)InterlockedIncrement(&ref_count_); }
    ULONG STDMETHODCALLTYPE Release() noexcept override { return (ULONG)InterlockedDecrement(&ref_count_); }
    HRESULT STDMETHODCALLTYPE IsPixelSnappingDisabled(void*, BOOL* disabled) noexcept override { *disabled = TRUE; return S_OK; }
    HRESULT STDMETHODCALLTYPE GetCurrentTransform(void*, DWRITE_MATRIX* m) noexcept override {
        *m = { 1, 0, 0, 1, 0, 0 }; return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetPixelsPerDip(void*, FLOAT* ppd) noexcept override { *ppd = 1.0f; return S_OK; }

    D2D1_MATRIX_3X2_F build_matrix(float bx, float by, float dx, float dy) const {
        float sx = std::max(0.05f, spec->scale_x / 100.0f);
        float sy = std::max(0.05f, spec->scale_y / 100.0f);
        float px = center_x + spec->anchor_x;
        float py = center_y + spec->anchor_y;
        D2D1::Matrix3x2F m =
            D2D1::Matrix3x2F::Translation(bx - px, by - py) *
            D2D1::Matrix3x2F::Skew(spec->skew_x_deg, spec->skew_y_deg, D2D1::Point2F(0.0f, 0.0f)) *
            D2D1::Matrix3x2F::Scale(sx, sy, D2D1::Point2F(0.0f, 0.0f)) *
            D2D1::Matrix3x2F::Rotation(spec->rotation_deg, D2D1::Point2F(0.0f, 0.0f)) *
            D2D1::Matrix3x2F::Translation(px + dx, py + dy);
        return m;
    }

    ID2D1StrokeStyle* pick_join(uint32_t kind) const {
        if (kind == 1) return ctx->stroke_bevel;
        if (kind == 2) return ctx->stroke_miter;
        return ctx->stroke_round;
    }

    HRESULT STDMETHODCALLTYPE DrawGlyphRun(
        void*, FLOAT bx, FLOAT by, DWRITE_MEASURING_MODE,
        DWRITE_GLYPH_RUN const* run, DWRITE_GLYPH_RUN_DESCRIPTION const*, IUnknown*
    ) noexcept override {
        if (!run || run->glyphCount == 0) return S_OK;

        ID2D1PathGeometry* path = nullptr;
        ID2D1GeometrySink* sink = nullptr;
        if (FAILED(ctx->d2d->CreatePathGeometry(&path)) || !path) return E_FAIL;
        if (FAILED(path->Open(&sink)) || !sink) { path->Release(); return E_FAIL; }

        HRESULT hr = run->fontFace->GetGlyphRunOutline(
            run->fontEmSize,
            run->glyphIndices,
            run->glyphAdvances,
            run->glyphOffsets,
            run->glyphCount,
            run->isSideways,
            (run->bidiLevel & 1) != 0,
            sink
        );
        sink->Close();
        sink->Release();
        if (FAILED(hr)) { path->Release(); return hr; }

        const float master_alpha = std::clamp(spec->opacity, 0.0f, 1.0f);

        // Motion blur taps (1 tap normally; 3 taps when directional_blur > 0.5)
        int blur_taps = spec->directional_blur >= 1.0f ? 3 : 1;
        float b_rad = spec->directional_blur_angle * 3.1415926535f / 180.0f;
        float b_dx = cosf(b_rad) * spec->directional_blur;
        float b_dy = sinf(b_rad) * spec->directional_blur;

        // 1. Outer Glow / Neon Glow soft concentric rings
        if (spec->outer_glow > 0.5f) {
            ID2D1SolidColorBrush* br = nullptr;
            rt->CreateSolidColorBrush(unpack_d2d_rgba(spec->outer_glow_rgba, master_alpha * 0.22f), &br);
            if (br) {
                D2D1_MATRIX_3X2_F m = build_matrix(bx, by, 0.0f, 0.0f);
                rt->SetTransform(&m);
                for (int r = 3; r >= 1; --r) {
                    float w = max_stroke_w + spec->outer_glow * (float)r * 0.75f;
                    rt->DrawGeometry(path, br, w, ctx->stroke_round);
                }
                br->Release();
            }
        }
        if (spec->neon_glow > 0.5f) {
            ID2D1SolidColorBrush* br = nullptr;
            rt->CreateSolidColorBrush(unpack_d2d_rgba(spec->neon_glow_rgba, master_alpha * 0.28f), &br);
            if (br) {
                D2D1_MATRIX_3X2_F m = build_matrix(bx, by, 0.0f, 0.0f);
                rt->SetTransform(&m);
                for (int r = 3; r >= 1; --r) {
                    float w = max_stroke_w + spec->neon_glow * (float)r * 0.85f;
                    rt->DrawGeometry(path, br, w, ctx->stroke_round);
                }
                br->Release();
            }
        }

        // 2. All Drop Shadows (supports multiple shadows + multi-ring soft blur!)
        for (uint64_t si = 0; si < shadow_count; ++si) {
            const ClippaShadowC& sh = shadows[si];
            int rings = sh.blur >= 2.0f ? 3 : 1;
            float ring_alpha = master_alpha / (float)rings;
            ID2D1SolidColorBrush* br = nullptr;
            rt->CreateSolidColorBrush(unpack_d2d_rgba(sh.rgba, ring_alpha), &br);
            if (!br) continue;

            D2D1_MATRIX_3X2_F m = build_matrix(bx, by, sh.offset_x, sh.offset_y);
            rt->SetTransform(&m);
            for (int r = rings; r >= 1; --r) {
                float spread = max_stroke_w + (sh.blur * (float)r * 0.7f);
                if (spread > 0.5f) rt->DrawGeometry(path, br, spread, ctx->stroke_round);
                rt->FillGeometry(path, br);
            }
            br->Release();
        }

        // 3. Multi-Stroke Outlines + Fill (with optional directional motion-blur taps)
        for (int tap = 0; tap < blur_taps; ++tap) {
            float t_off = blur_taps == 1 ? 0.0f : ((float)tap - 1.0f);
            float tap_w = blur_taps == 1 ? 1.0f : (tap == 1 ? 0.65f : 0.28f);
            D2D1_MATRIX_3X2_F m = build_matrix(bx, by, t_off * b_dx, t_off * b_dy);
            rt->SetTransform(&m);

            // Strokes rendered in caller order (widest/outermost -> narrowest/innermost)
            for (uint64_t i = 0; i < stroke_count; ++i) {
                if (strokes[i].width <= 0.1f) continue;
                ID2D1SolidColorBrush* br = nullptr;
                rt->CreateSolidColorBrush(unpack_d2d_rgba(strokes[i].rgba, master_alpha * tap_w), &br);
                if (br) {
                    // Multiply by 2 because D2D centers strokes half-inside / half-outside the glyph fill
                    rt->DrawGeometry(path, br, strokes[i].width * 2.0f, pick_join(strokes[i].join_kind));
                    br->Release();
                }
            }

            // Chromatic Aberration ghosts
            if (spec->chromatic_aberration >= 0.8f && tap == (blur_taps / 2)) {
                ID2D1SolidColorBrush *br_r = nullptr, *br_b = nullptr;
                rt->CreateSolidColorBrush(D2D1::ColorF(1.0f, 0.1f, 0.2f, 0.45f * master_alpha), &br_r);
                rt->CreateSolidColorBrush(D2D1::ColorF(0.1f, 0.85f, 1.0f, 0.45f * master_alpha), &br_b);
                if (br_r && br_b) {
                    D2D1_MATRIX_3X2_F mr = build_matrix(bx, by, -spec->chromatic_aberration, 0.0f);
                    rt->SetTransform(&mr);
                    rt->FillGeometry(path, br_r);
                    D2D1_MATRIX_3X2_F mb = build_matrix(bx, by, spec->chromatic_aberration, 0.0f);
                    rt->SetTransform(&mb);
                    rt->FillGeometry(path, br_b);
                    rt->SetTransform(&m);
                }
                if (br_r) br_r->Release();
                if (br_b) br_b->Release();
            }

            // Primary Fill (or vertical gradient / karaoke highlight)
            if (spec->use_gradient) {
                D2D1_GRADIENT_STOP stops[2] = {
                    { 0.0f, unpack_d2d_rgba(spec->fill_rgba, master_alpha * tap_w) },
                    { 1.0f, unpack_d2d_rgba(spec->secondary_rgba, master_alpha * tap_w) }
                };
                ID2D1GradientStopCollection* gsc = nullptr;
                if (SUCCEEDED(rt->CreateGradientStopCollection(stops, 2, &gsc)) && gsc) {
                    ID2D1LinearGradientBrush* gbr = nullptr;
                    D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES gp = D2D1::LinearGradientBrushProperties(
                        D2D1::Point2F(0.0f, -run->fontEmSize), D2D1::Point2F(0.0f, 4.0f)
                    );
                    if (SUCCEEDED(rt->CreateLinearGradientBrush(gp, gsc, &gbr)) && gbr) {
                        rt->FillGeometry(path, gbr);
                        gbr->Release();
                    }
                    gsc->Release();
                }
            } else {
                ID2D1SolidColorBrush* br = nullptr;
                rt->CreateSolidColorBrush(unpack_d2d_rgba(spec->fill_rgba, master_alpha * tap_w), &br);
                if (br) {
                    rt->FillGeometry(path, br);
                    br->Release();
                }
            }
        }

        path->Release();
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE DrawUnderline(void*, FLOAT, FLOAT, DWRITE_UNDERLINE const*, IUnknown*) noexcept override { return S_OK; }
    HRESULT STDMETHODCALLTYPE DrawStrikethrough(void*, FLOAT, FLOAT, DWRITE_STRIKETHROUGH const*, IUnknown*) noexcept override { return S_OK; }
    HRESULT STDMETHODCALLTYPE DrawInlineObject(void*, FLOAT, FLOAT, IDWriteInlineObject*, BOOL, BOOL, IUnknown*) noexcept override { return S_OK; }
};

extern "C" uint32_t clippa_native_draw_subtitle(
    const uint8_t* font_utf8, uint64_t font_len,
    const uint8_t* text_utf8, uint64_t text_len,
    const ClippaSubDrawC* spec,
    const ClippaStrokeC* strokes, uint64_t stroke_count,
    const ClippaShadowC* shadows, uint64_t shadow_count
) {
    if (!spec || !text_utf8 || text_len == 0 || g_ctx.canvas_w == 0 || g_ctx.canvas_h == 0) return 1;
    if (spec->opacity <= 0.005f || spec->font_size <= 2.0f) return 1;
    if (!g_ctx.ensure()) return 0;

    std::wstring wtext = utf8_to_wide(text_utf8, text_len);
    if (wtext.empty()) return 1;
    if (spec->reveal_chars >= 0 && (size_t)spec->reveal_chars < wtext.size()) {
        wtext.resize((size_t)spec->reveal_chars);
        if (wtext.empty()) return 1;
    }

    std::wstring wfont = utf8_to_wide(font_utf8, font_len);
    if (wfont.empty()) wfont = L"Arial Rounded MT Bold";

    const uint32_t cw = g_ctx.canvas_w;
    const uint32_t ch = g_ctx.canvas_h;
    const size_t nbytes = (size_t)cw * (size_t)ch * 4u;

    // Convert current canvas straight-RGBA -> premultiplied BGRA for D2D WIC target
    std::vector<uint8_t> pbgra(nbytes);
    for (size_t i = 0; i < nbytes; i += 4) {
        uint32_t r = g_ctx.canvas_rgba[i + 0];
        uint32_t g = g_ctx.canvas_rgba[i + 1];
        uint32_t b = g_ctx.canvas_rgba[i + 2];
        uint32_t a = g_ctx.canvas_rgba[i + 3];
        pbgra[i + 0] = (uint8_t)((b * a) / 255u);
        pbgra[i + 1] = (uint8_t)((g * a) / 255u);
        pbgra[i + 2] = (uint8_t)((r * a) / 255u);
        pbgra[i + 3] = (uint8_t)a;
    }

    IWICBitmap* bmp = nullptr;
    if (FAILED(g_ctx.wic->CreateBitmapFromMemory(cw, ch, GUID_WICPixelFormat32bppPBGRA, cw * 4u, (UINT)nbytes, pbgra.data(), &bmp)) || !bmp)
        return 0;

    D2D1_RENDER_TARGET_PROPERTIES rtp = D2D1::RenderTargetProperties(
        D2D1_RENDER_TARGET_TYPE_DEFAULT,
        D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED)
    );
    ID2D1RenderTarget* rt = nullptr;
    if (FAILED(g_ctx.d2d->CreateWicBitmapRenderTarget(bmp, &rtp, &rt)) || !rt) {
        bmp->Release();
        return 0;
    }
    rt->SetAntialiasMode(D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);

    IDWriteTextFormat* fmt = nullptr;
    DWRITE_FONT_WEIGHT weight = spec->bold ? DWRITE_FONT_WEIGHT_BOLD : DWRITE_FONT_WEIGHT_NORMAL;
    DWRITE_FONT_STYLE fstyle = spec->italic ? DWRITE_FONT_STYLE_ITALIC : DWRITE_FONT_STYLE_NORMAL;
    HRESULT hr = g_ctx.dw->CreateTextFormat(wfont.c_str(), nullptr, weight, fstyle, DWRITE_FONT_STRETCH_NORMAL, spec->font_size, L"en-us", &fmt);
    if (FAILED(hr) || !fmt) {
        hr = g_ctx.dw->CreateTextFormat(L"Segoe UI", nullptr, weight, fstyle, DWRITE_FONT_STRETCH_NORMAL, spec->font_size, L"en-us", &fmt);
    }

    uint32_t ok = 0;
    if (SUCCEEDED(hr) && fmt) {
        DWRITE_TEXT_ALIGNMENT dalign = DWRITE_TEXT_ALIGNMENT_CENTER;
        if (spec->align_h == 0) dalign = DWRITE_TEXT_ALIGNMENT_LEADING;
        else if (spec->align_h == 2) dalign = DWRITE_TEXT_ALIGNMENT_TRAILING;
        fmt->SetTextAlignment(dalign);

        if (spec->line_height_mult > 0.5f) {
            float lh = spec->font_size * spec->line_height_mult;
            fmt->SetLineSpacing(DWRITE_LINE_SPACING_METHOD_UNIFORM, lh, lh * 0.82f);
        }

        float layout_w = std::max(64.0f, spec->max_width);
        IDWriteTextLayout* layout = nullptr;
        if (SUCCEEDED(g_ctx.dw->CreateTextLayout(wtext.c_str(), (UINT32)wtext.size(), fmt, layout_w, (FLOAT)ch, &layout)) && layout) {
            if (spec->underline) {
                DWRITE_TEXT_RANGE rng = { 0, (UINT32)wtext.size() };
                layout->SetUnderline(TRUE, rng);
            }

            DWRITE_TEXT_METRICS tm = {};
            layout->GetMetrics(&tm);

            float draw_x = spec->pos_x;
            if (spec->align_h == 1) draw_x = spec->pos_x - layout_w * 0.5f;
            else if (spec->align_h == 2) draw_x = spec->pos_x - layout_w;
            float draw_y = spec->pos_y - tm.height;

            float box_x = draw_x + tm.left;
            float box_y = draw_y + tm.top;
            float box_w = tm.widthIncludingTrailingWhitespace;
            float box_h = tm.height;

            // Sort strokes widest-first so outer outlines sit behind inner speaker outlines
            std::vector<ClippaStrokeC> sorted_strokes;
            float max_sw = 0.0f;
            if (strokes && stroke_count > 0) {
                sorted_strokes.assign(strokes, strokes + stroke_count);
                std::stable_sort(sorted_strokes.begin(), sorted_strokes.end(), [](const ClippaStrokeC& a, const ClippaStrokeC& b) {
                    return a.width > b.width;
                });
                max_sw = sorted_strokes.front().width * 2.0f;
            }

            rt->BeginDraw();

            // Optional Background Box (fixes v1's missing ASS background box!)
            if (spec->bg_enabled && box_w > 1.0f && box_h > 1.0f) {
                float cx = box_x + box_w * 0.5f;
                float cy = box_y + box_h * 0.5f;
                D2D1_MATRIX_3X2_F m_box = D2D1::Matrix3x2F::Rotation(spec->rotation_deg, D2D1::Point2F(cx, cy));
                rt->SetTransform(&m_box);

                D2D1_RECT_F rc = D2D1::RectF(
                    box_x - spec->bg_pad_h,
                    box_y - spec->bg_pad_v,
                    box_x + box_w + spec->bg_pad_h,
                    box_y + box_h + spec->bg_pad_v
                );
                D2D1_ROUNDED_RECT rrc = D2D1::RoundedRect(rc, spec->bg_radius, spec->bg_radius);

                ID2D1SolidColorBrush* bg_br = nullptr;
                rt->CreateSolidColorBrush(unpack_d2d_rgba(spec->bg_rgba, spec->opacity), &bg_br);
                if (bg_br) {
                    rt->FillRoundedRectangle(&rrc, bg_br);
                    bg_br->Release();
                }
                if (spec->bg_border_w > 0.2f) {
                    ID2D1SolidColorBrush* bd_br = nullptr;
                    rt->CreateSolidColorBrush(unpack_d2d_rgba(spec->bg_border_rgba, spec->opacity), &bd_br);
                    if (bd_br) {
                        rt->DrawRoundedRectangle(&rrc, bd_br, spec->bg_border_w, g_ctx.stroke_round);
                        bd_br->Release();
                    }
                }
            }

            MultiStrokeTextRenderer renderer;
            renderer.ctx = &g_ctx;
            renderer.rt = rt;
            renderer.spec = spec;
            renderer.strokes = sorted_strokes.data();
            renderer.stroke_count = sorted_strokes.size();
            renderer.shadows = shadows;
            renderer.shadow_count = shadow_count;
            renderer.center_x = box_x + box_w * 0.5f;
            renderer.center_y = box_y + box_h * 0.5f;
            renderer.max_stroke_w = max_sw;

            layout->Draw(nullptr, &renderer, draw_x, draw_y);

            // Karaoke progressive secondary-color wipe overlay
            if (spec->karaoke_progress >= 0.0f && spec->karaoke_progress <= 1.0f && box_w > 1.0f) {
                D2D1_RECT_F clip_rc = D2D1::RectF(
                    0.0f, 0.0f,
                    box_x + box_w * spec->karaoke_progress,
                    (FLOAT)ch
                );
                rt->SetTransform(D2D1::Matrix3x2F::Identity());
                rt->PushAxisAlignedClip(&clip_rc, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
                ClippaSubDrawC kspec = *spec;
                kspec.fill_rgba = spec->secondary_rgba;
                kspec.use_gradient = 0;
                kspec.outer_glow = 0.0f;
                kspec.neon_glow = 0.0f;
                renderer.spec = &kspec;
                renderer.stroke_count = 0;
                renderer.shadow_count = 0;
                layout->Draw(nullptr, &renderer, draw_x, draw_y);
                rt->PopAxisAlignedClip();
            }

            if (SUCCEEDED(rt->EndDraw())) {
                WICRect lrc = { 0, 0, (INT)cw, (INT)ch };
                IWICBitmapLock* lock = nullptr;
                if (SUCCEEDED(bmp->Lock(&lrc, WICBitmapLockRead, &lock)) && lock) {
                    UINT cb = 0;
                    BYTE* ptr = nullptr;
                    if (SUCCEEDED(lock->GetDataPointer(&cb, &ptr)) && ptr && cb >= nbytes) {
                        for (size_t i = 0; i < nbytes; i += 4) {
                            uint8_t b = ptr[i + 0];
                            uint8_t g = ptr[i + 1];
                            uint8_t r = ptr[i + 2];
                            uint8_t a = ptr[i + 3];
                            if (a == 255u) {
                                g_ctx.canvas_rgba[i + 0] = r;
                                g_ctx.canvas_rgba[i + 1] = g;
                                g_ctx.canvas_rgba[i + 2] = b;
                                g_ctx.canvas_rgba[i + 3] = 255u;
                            } else if (a > 0u) {
                                g_ctx.canvas_rgba[i + 0] = (uint8_t)std::min<uint32_t>(255u, ((uint32_t)r * 255u) / a);
                                g_ctx.canvas_rgba[i + 1] = (uint8_t)std::min<uint32_t>(255u, ((uint32_t)g * 255u) / a);
                                g_ctx.canvas_rgba[i + 2] = (uint8_t)std::min<uint32_t>(255u, ((uint32_t)b * 255u) / a);
                                g_ctx.canvas_rgba[i + 3] = a;
                            }
                        }
                        ok = 1;
                    }
                    lock->Release();
                }
            }
            layout->Release();
        }
        fmt->Release();
    }

    rt->Release();
    bmp->Release();
    return ok;
}

extern "C" uint32_t clippa_native_end_frame(uint8_t* out_rgba, uint64_t out_len) {
    if (!out_rgba || g_ctx.canvas_rgba.empty()) return 0;
    size_t n = std::min<size_t>((size_t)out_len, g_ctx.canvas_rgba.size());
    memcpy(out_rgba, g_ctx.canvas_rgba.data(), n);
    return 1;
}

extern "C" uint32_t clippa_native_save_png(
    const uint8_t* path_utf8, uint64_t path_len,
    const uint8_t* rgba, uint64_t rgba_len,
    uint32_t width, uint32_t height
) {
    if (!path_utf8 || path_len == 0 || !rgba || width == 0 || height == 0) return 0;
    if (rgba_len < (uint64_t)width * (uint64_t)height * 4uLL) return 0;
    if (!g_ctx.ensure()) return 0;

    std::wstring wpath = utf8_to_wide(path_utf8, path_len);
    IWICStream* stream = nullptr;
    IWICBitmapEncoder* enc = nullptr;
    IWICBitmapFrameEncode* frame = nullptr;
    uint32_t ok = 0;

    std::vector<uint8_t> bgra((size_t)width * (size_t)height * 4u);
    for (size_t i = 0; i < bgra.size(); i += 4) {
        bgra[i + 0] = rgba[i + 2];
        bgra[i + 1] = rgba[i + 1];
        bgra[i + 2] = rgba[i + 0];
        bgra[i + 3] = rgba[i + 3];
    }

    if (SUCCEEDED(g_ctx.wic->CreateStream(&stream)) && stream) {
        if (SUCCEEDED(stream->InitializeFromFilename(wpath.c_str(), GENERIC_WRITE))) {
            if (SUCCEEDED(g_ctx.wic->CreateEncoder(GUID_ContainerFormatPng, nullptr, &enc)) && enc) {
                if (SUCCEEDED(enc->Initialize(stream, WICBitmapEncoderNoCache))) {
                    if (SUCCEEDED(enc->CreateNewFrame(&frame, nullptr)) && frame) {
                        if (SUCCEEDED(frame->Initialize(nullptr))) {
                            frame->SetSize(width, height);
                            WICPixelFormatGUID pf = GUID_WICPixelFormat32bppBGRA;
                            frame->SetPixelFormat(&pf);
                            if (SUCCEEDED(frame->WritePixels(height, width * 4u, (UINT)bgra.size(), bgra.data()))) {
                                if (SUCCEEDED(frame->Commit()) && SUCCEEDED(enc->Commit())) {
                                    ok = 1;
                                }
                            }
                        }
                        frame->Release();
                    }
                }
                enc->Release();
            }
        }
        stream->Release();
    }
    return ok;
}

// -----------------------------------------------------------------------------
// 6. WASAPI Low-Latency Shared-Mode Audio Engine + SFX Soundboard Mixer
// -----------------------------------------------------------------------------

struct AudioEngine {
    std::mutex mtx;
    std::vector<int16_t> main_pcm; // 48kHz stereo interleaved
    std::vector<int16_t> sfx_pcm;
    size_t sfx_cursor = 0;
    float sfx_vol = 1.0f;

    std::atomic<bool> playing{ false };
    std::atomic<bool> quit{ false };
    std::atomic<double> cursor_frames{ 0.0 };
    std::atomic<float> volume{ 1.0f };
    std::atomic<float> speed{ 1.0f };

    std::thread worker;
    bool started = false;

    void ensure_thread() {
        if (started) return;
        started = true;
        worker = std::thread([this]() { this->loop(); });
        worker.detach();
    }

    void loop() {
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        IMMDeviceEnumerator* enumerator = nullptr;
        IMMDevice* device = nullptr;
        IAudioClient* client = nullptr;
        IAudioRenderClient* render = nullptr;
        WAVEFORMATEX* mix_fmt = nullptr;

        if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerator))) || !enumerator) return;
        if (FAILED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &device)) || !device) { enumerator->Release(); return; }
        if (FAILED(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, (void**)&client)) || !client) {
            device->Release(); enumerator->Release(); return;
        }
        if (FAILED(client->GetMixFormat(&mix_fmt)) || !mix_fmt) {
            client->Release(); device->Release(); enumerator->Release(); return;
        }

        // Initialize shared-mode 40ms buffer
        if (FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 400000, 0, mix_fmt, nullptr))) {
            CoTaskMemFree(mix_fmt); client->Release(); device->Release(); enumerator->Release(); return;
        }
        UINT32 buf_frames = 0;
        client->GetBufferSize(&buf_frames);
        if (FAILED(client->GetService(__uuidof(IAudioRenderClient), (void**)&render)) || !render) {
            CoTaskMemFree(mix_fmt); client->Release(); device->Release(); enumerator->Release(); return;
        }

        const uint32_t out_sr = mix_fmt->nSamplesPerSec > 0 ? mix_fmt->nSamplesPerSec : 48000;
        const uint32_t out_ch = mix_fmt->nChannels > 0 ? mix_fmt->nChannels : 2;
        const bool is_float = (mix_fmt->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) ||
            (mix_fmt->wFormatTag == WAVE_FORMAT_EXTENSIBLE && mix_fmt->wBitsPerSample == 32);

        client->Start();

        while (!quit.load()) {
            UINT32 padding = 0;
            if (FAILED(client->GetCurrentPadding(&padding))) break;
            UINT32 avail = buf_frames > padding ? (buf_frames - padding) : 0;
            if (avail < 64) {
                Sleep(4);
                continue;
            }

            BYTE* data = nullptr;
            if (FAILED(render->GetBuffer(avail, &data)) || !data) {
                Sleep(4);
                continue;
            }

            const bool is_play = playing.load();
            const float vol = volume.load();
            const double rate = ((double)speed.load()) * (48000.0 / (double)out_sr);

            std::lock_guard<std::mutex> lk(mtx);
            const size_t main_frames = main_pcm.size() / 2;
            const size_t sfx_frames = sfx_pcm.size() / 2;
            double cur = cursor_frames.load();

            for (UINT32 f = 0; f < avail; ++f) {
                float l = 0.0f, r = 0.0f;
                if (is_play && main_frames > 0) {
                    size_t idx = (size_t)cur;
                    if (idx < main_frames) {
                        l += (main_pcm[idx * 2 + 0] / 32768.0f) * vol;
                        r += (main_pcm[idx * 2 + 1] / 32768.0f) * vol;
                        cur += rate;
                    }
                }
                if (sfx_cursor < sfx_frames) {
                    l += (sfx_pcm[sfx_cursor * 2 + 0] / 32768.0f) * sfx_vol;
                    r += (sfx_pcm[sfx_cursor * 2 + 1] / 32768.0f) * sfx_vol;
                    sfx_cursor++;
                }

                // Soft limiter so screaming peaks never clip speakers
                l = std::clamp(l, -0.95f, 0.95f);
                r = std::clamp(r, -0.95f, 0.95f);

                if (is_float) {
                    float* dst = reinterpret_cast<float*>(data) + (size_t)f * out_ch;
                    dst[0] = l;
                    if (out_ch > 1) dst[1] = r;
                    for (uint32_t c = 2; c < out_ch; ++c) dst[c] = 0.0f;
                } else {
                    int16_t* dst = reinterpret_cast<int16_t*>(data) + (size_t)f * out_ch;
                    dst[0] = (int16_t)(l * 32767.0f);
                    if (out_ch > 1) dst[1] = (int16_t)(r * 32767.0f);
                    for (uint32_t c = 2; c < out_ch; ++c) dst[c] = 0;
                }
            }
            if (is_play) cursor_frames.store(cur);
            render->ReleaseBuffer(avail, 0);
            Sleep(4);
        }

        client->Stop();
        CoTaskMemFree(mix_fmt);
        render->Release();
        client->Release();
        device->Release();
        enumerator->Release();
    }
};

static AudioEngine g_audio;

extern "C" uint32_t clippa_native_audio_load_source(const uint8_t* path_utf8, uint64_t path_len) {
    // WebView2 <video> + Web Audio handles real-time audio/video playback without dumping multi-GB PCM into RAM.
    (void)path_utf8;
    (void)path_len;
    return 1;
}

extern "C" void clippa_native_audio_set_state(uint32_t playing, int64_t time_ms, float volume, float speed_rate, uint32_t preserve_pitch) {
    (void)preserve_pitch;
    g_audio.ensure_thread();
    g_audio.volume.store(std::clamp(volume, 0.0f, 2.0f));
    g_audio.speed.store(std::clamp(speed_rate, 0.1f, 8.0f));
    if (time_ms >= 0) {
        double target_frames = ((double)time_ms / 1000.0) * 48000.0;
        if (std::abs(target_frames - g_audio.cursor_frames.load()) > 960.0) {
            g_audio.cursor_frames.store(target_frames);
        }
    }
    g_audio.playing.store(playing != 0);
}

extern "C" int64_t clippa_native_audio_get_time_ms(void) {
    return (int64_t)((g_audio.cursor_frames.load() / 48000.0) * 1000.0);
}

extern "C" uint32_t clippa_native_audio_play_sfx(const uint8_t* path_utf8, uint64_t path_len, float volume) {
    if (!path_utf8 || path_len == 0) return 0;
    std::wstring wp = utf8_to_wide(path_utf8, path_len);
    std::wstring cmd = L"ffmpeg -v error -i \"" + wp + L"\" -vn -ac 2 -ar 48000 -f s16le -";
    std::vector<uint8_t> raw;
    if (!run_process_capture(cmd, raw, 15000) || raw.size() < 4) return 0;

    g_audio.ensure_thread();
    std::lock_guard<std::mutex> lk(g_audio.mtx);
    g_audio.sfx_pcm.resize(raw.size() / 2);
    memcpy(g_audio.sfx_pcm.data(), raw.data(), g_audio.sfx_pcm.size() * 2);
    g_audio.sfx_cursor = 0;
    g_audio.sfx_vol = std::clamp(volume, 0.0f, 2.0f);
    return 1;
}

// -----------------------------------------------------------------------------
// 7. Streaming FFmpeg Raw-RGBA Exporter (1:1 WYSIWYG)
// -----------------------------------------------------------------------------

struct ExportSession {
    HANDLE hProc = nullptr;
    HANDLE hStdin = nullptr;
    uint32_t w = 0;
    uint32_t h = 0;

    void close(bool kill) {
        if (hStdin) { CloseHandle(hStdin); hStdin = nullptr; }
        if (hProc) {
            if (kill) TerminateProcess(hProc, 1);
            else WaitForSingleObject(hProc, 120000);
            CloseHandle(hProc);
            hProc = nullptr;
        }
    }
};

static ExportSession g_export;

extern "C" uint32_t clippa_native_export_begin(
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
) {
    g_export.close(true);
    if (!out_path || out_path_len == 0 || width == 0 || height == 0) return 0;

    std::wstring w_out = utf8_to_wide(out_path, out_path_len);
    std::wstring w_aud = utf8_to_wide(audio_src_path, audio_src_len);
    std::wstring w_vc  = utf8_to_wide(vcodec, vcodec_len);
    std::wstring w_pr  = utf8_to_wide(preset, preset_len);
    std::wstring w_ac  = utf8_to_wide(acodec, acodec_len);
    std::wstring w_ab  = utf8_to_wide(abitrate, abitrate_len);

    if (w_vc.empty()) w_vc = L"libx264";
    if (w_pr.empty()) w_pr = L"medium";
    if (fps == 0) fps = 30;

    wchar_t dim_buf[128];
    swprintf_s(dim_buf, L"%ux%u -r %u", width, height, fps);

    std::wstring cmd = std::wstring(L"ffmpeg -y -v error -f rawvideo -pix_fmt rgba -s ") + dim_buf + L" -i - ";

    bool has_audio = !w_aud.empty() && w_ac != L"none" && !transparent_alpha && GetFileAttributesW(w_aud.c_str()) != INVALID_FILE_ATTRIBUTES;
    if (has_audio) {
        wchar_t aud_seek[128] = L"";
        if (audio_start_ms > 0) swprintf_s(aud_seek, L"-ss %.3f ", audio_start_ms / 1000.0);
        wchar_t aud_t[128] = L"";
        if (audio_dur_ms > 0) swprintf_s(aud_t, L"-t %.3f ", audio_dur_ms / 1000.0);
        cmd += std::wstring(aud_seek) + aud_t + L"-i \"" + w_aud + L"\" -map 0:v:0 -map 1:a:0? ";
    }

    if (transparent_alpha || w_vc == L"prores_ks") {
        cmd += L"-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le ";
    } else if (w_vc.find(L"nvenc") != std::wstring::npos) {
        wchar_t qbuf[64];
        swprintf_s(qbuf, L"%u", crf);
        cmd += L"-c:v " + w_vc + L" -cq " + qbuf + L" -pix_fmt yuv420p ";
    } else if (w_vc == L"libvpx-vp9") {
        wchar_t qbuf[64];
        swprintf_s(qbuf, L"%u", crf);
        cmd += std::wstring(L"-c:v libvpx-vp9 -crf ") + qbuf + L" -b:v 0 -pix_fmt yuv420p ";
    } else if (w_vc == L"libsvtav1") {
        wchar_t qbuf[64];
        swprintf_s(qbuf, L"%u", crf);
        cmd += std::wstring(L"-c:v libsvtav1 -crf ") + qbuf + L" -pix_fmt yuv420p ";
    } else {
        wchar_t qbuf[64];
        swprintf_s(qbuf, L"%u", crf);
        cmd += L"-c:v " + w_vc + L" -crf " + qbuf + L" -preset " + w_pr + L" -pix_fmt yuv420p ";
    }

    if (has_audio) {
        bool need_af = (scream_limiter != 0) || (normalize_lufs != 0);
        if (w_ac == L"copy" && !need_af) {
            cmd += L"-c:a copy ";
        } else {
            std::wstring enc_a = (w_ac == L"copy" || w_ac.empty()) ? L"aac" : w_ac;
            if (need_af) {
                std::wstring af;
                if (scream_limiter) {
                    af = L"highpass=f=90,acompressor=threshold=-16dB:ratio=4:attack=5:release=90,alimiter=limit=0.89";
                }
                if (normalize_lufs) {
                    if (!af.empty()) af += L",";
                    af += L"loudnorm=I=-14:TP=-1.0:LRA=11";
                }
                cmd += L"-af \"" + af + L"\" ";
            }
            cmd += L"-c:a " + enc_a + L" -b:a " + (w_ab.empty() ? L"192k" : w_ab) + L" ";
        }
        cmd += L"-shortest ";
    } else {
        cmd += L"-an ";
    }

    cmd += L"\"" + w_out + L"\"";

    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 8 * 1024 * 1024)) return 0;
    SetHandleInformation(hWrite, HANDLE_FLAG_INHERIT, 0);
    HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdInput  = hRead;
    si.hStdOutput = hNul;
    si.hStdError  = hNul;

    PROCESS_INFORMATION pi = {};
    BOOL ok = CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    CloseHandle(hRead);
    if (hNul) CloseHandle(hNul);
    if (!ok) {
        CloseHandle(hWrite);
        return 0;
    }
    CloseHandle(pi.hThread);

    g_export.hProc = pi.hProcess;
    g_export.hStdin = hWrite;
    g_export.w = width;
    g_export.h = height;
    return 1;
}

extern "C" uint32_t clippa_native_export_write_frame(const uint8_t* rgba, uint64_t rgba_len) {
    if (!g_export.hStdin || !rgba) return 0;
    uint64_t need = (uint64_t)g_export.w * (uint64_t)g_export.h * 4uLL;
    if (rgba_len < need) return 0;

    uint64_t sent = 0;
    while (sent < need) {
        DWORD chunk = (DWORD)std::min<uint64_t>(need - sent, 4 * 1024 * 1024);
        DWORD wrote = 0;
        if (!WriteFile(g_export.hStdin, rgba + sent, chunk, &wrote, nullptr) || wrote == 0) {
            g_export.close(true);
            return 0;
        }
        sent += wrote;
    }
    return 1;
}

extern "C" uint32_t clippa_native_export_finish(void) {
    if (!g_export.hProc) return 0;
    if (g_export.hStdin) { CloseHandle(g_export.hStdin); g_export.hStdin = nullptr; }
    WaitForSingleObject(g_export.hProc, 180000);
    DWORD exit_code = 1;
    GetExitCodeProcess(g_export.hProc, &exit_code);
    CloseHandle(g_export.hProc);
    g_export.hProc = nullptr;
    return exit_code == 0 ? 1u : 0u;
}

extern "C" void clippa_native_export_cancel(void) {
    g_export.close(true);
}

// -----------------------------------------------------------------------------
// 8. Async Whisper Auto-Transcription Subprocess Manager
// -----------------------------------------------------------------------------

struct TranscribeJob {
    std::mutex mtx;
    uint32_t state = 0; // 0=idle, 1=running, 2=done, 3=error
    std::string payload;
    std::atomic<bool> cancelled{ false };
};

static TranscribeJob g_transcribe;

extern "C" uint32_t clippa_native_transcribe_start(
    const uint8_t* video_path, uint64_t video_len,
    const uint8_t* lang, uint64_t lang_len,
    const uint8_t* task, uint64_t task_len,
    const uint8_t* device, uint64_t device_len,
    uint32_t batch_size
) {
    {
        std::lock_guard<std::mutex> lk(g_transcribe.mtx);
        if (g_transcribe.state == 1) return 0;
        g_transcribe.state = 1;
        g_transcribe.payload.clear();
        g_transcribe.cancelled.store(false);
    }

    std::wstring w_vid  = utf8_to_wide(video_path, video_len);
    std::wstring w_lang = utf8_to_wide(lang, lang_len);
    std::wstring w_task = utf8_to_wide(task, task_len);
    std::wstring w_dev  = utf8_to_wide(device, device_len);
    if (w_task.empty()) w_task = L"transcribe";
    if (w_dev.empty()) w_dev = L"0";
    if (batch_size == 0) batch_size = 24;

    std::thread([w_vid, w_lang, w_task, w_dev, batch_size]() {
        wchar_t tmp_dir[MAX_PATH];
        GetTempPathW(MAX_PATH, tmp_dir);
        std::wstring wav_path  = std::wstring(tmp_dir) + L"clippa_v2_whisper.wav";
        std::wstring json_path = std::wstring(tmp_dir) + L"clippa_v2_whisper.json";
        DeleteFileW(wav_path.c_str());
        DeleteFileW(json_path.c_str());

        std::vector<uint8_t> dummy;
        std::wstring ext_cmd = L"ffmpeg -y -v error -i \"" + w_vid + L"\" -vn -acodec pcm_s16le -ar 16000 -ac 1 \"" + wav_path + L"\"";
        if (!run_process_capture(ext_cmd, dummy, 120000) || g_transcribe.cancelled.load()) {
            std::lock_guard<std::mutex> lk(g_transcribe.mtx);
            g_transcribe.state = 3;
            g_transcribe.payload = "Failed to extract 16kHz audio via FFmpeg.";
            return;
        }

        wchar_t b_str[32];
        swprintf_s(b_str, L"%u", batch_size);
        std::wstring lang_arg = (w_lang.empty() || w_lang == L"auto") ? L"" : (L" --language " + w_lang);

        // Use Python inline wrapper applying the rich legacy_windows=False fix (same as v1)
        std::wstring py_cmd =
            L"python -c \"import sys, rich.console; orig=rich.console.Console.__init__; "
            L"rich.console.Console.__init__=lambda s,*a,**k: orig(s,*a,**{**k,'legacy_windows':False,'force_terminal':False}); "
            L"from insanely_fast_whisper.cli import main; sys.exit(main())\" "
            L"--file-name \"" + wav_path + L"\" --model-name openai/whisper-large-v3 "
            L"--transcript-path \"" + json_path + L"\" --timestamp chunk "
            L"--batch-size " + b_str + L" --device-id " + w_dev + L" --task " + w_task + lang_arg;

        bool ran = run_process_capture(py_cmd, dummy, 600000);
        if (!ran) {
            // Try direct insanely-fast-whisper executable on PATH (pipx install)
            std::wstring cli_cmd =
                L"insanely-fast-whisper --file-name \"" + wav_path + L"\" --model-name openai/whisper-large-v3 "
                L"--transcript-path \"" + json_path + L"\" --timestamp chunk "
                L"--batch-size " + b_str + L" --device-id " + w_dev + L" --task " + w_task + lang_arg;
            ran = run_process_capture(cli_cmd, dummy, 600000);
        }

        DeleteFileW(wav_path.c_str());

        if (g_transcribe.cancelled.load()) {
            DeleteFileW(json_path.c_str());
            std::lock_guard<std::mutex> lk(g_transcribe.mtx);
            g_transcribe.state = 0;
            return;
        }

        HANDLE hf = CreateFileW(json_path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hf != INVALID_HANDLE_VALUE) {
            LARGE_INTEGER sz = {};
            GetFileSizeEx(hf, &sz);
            if (sz.QuadPart > 0 && sz.QuadPart < 32 * 1024 * 1024) {
                std::string content((size_t)sz.QuadPart, '\0');
                DWORD rd = 0;
                ReadFile(hf, content.data(), (DWORD)sz.QuadPart, &rd, nullptr);
                content.resize(rd);
                CloseHandle(hf);
                DeleteFileW(json_path.c_str());
                std::lock_guard<std::mutex> lk(g_transcribe.mtx);
                g_transcribe.payload = std::move(content);
                g_transcribe.state = 2;
                return;
            }
            CloseHandle(hf);
        }
        DeleteFileW(json_path.c_str());

        std::lock_guard<std::mutex> lk(g_transcribe.mtx);
        g_transcribe.state = 3;
        g_transcribe.payload = "insanely-fast-whisper not found or failed. Install with: pipx install insanely-fast-whisper";
    }).detach();

    return 1;
}

extern "C" uint32_t clippa_native_transcribe_poll(uint8_t* out_json_or_err, uint64_t out_cap, uint64_t* out_written) {
    std::lock_guard<std::mutex> lk(g_transcribe.mtx);
    if (out_written) *out_written = 0;
    uint32_t st = g_transcribe.state;
    if ((st == 2 || st == 3) && out_json_or_err && out_cap > 0) {
        uint64_t n = copy_str_out(g_transcribe.payload, out_json_or_err, out_cap);
        if (out_written) *out_written = n;
        g_transcribe.state = 0;
        g_transcribe.payload.clear();
    }
    return st;
}

extern "C" void clippa_native_transcribe_cancel(void) {
    g_transcribe.cancelled.store(true);
    std::lock_guard<std::mutex> lk(g_transcribe.mtx);
    if (g_transcribe.state != 1) g_transcribe.state = 0;
}
