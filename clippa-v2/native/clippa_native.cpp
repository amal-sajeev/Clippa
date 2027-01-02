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
#include <shlobj.h>
#include <mmdeviceapi.h>
#include <audioclient.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <fstream>
#include <iomanip>
#include <memory>
#include <mutex>
#include <numeric>
#include <set>
#include <sstream>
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

// Run hidden console command and capture stderr text (for FFmpeg silencedetect/ebur128/volumedetect/showinfo)
static bool run_process_capture_stderr(const std::wstring& cmdline, std::string& out_stderr, DWORD timeout_ms = 180000) {
    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 1024 * 1024)) return false;
    SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);

    HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdOutput = hNul ? hNul : hWrite;
    si.hStdError  = hWrite;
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

    out_stderr.clear();
    char buf[32768];
    DWORD got = 0;
    while (ReadFile(hRead, buf, sizeof(buf), &got, nullptr) && got > 0) {
        out_stderr.append(buf, got);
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
// Minimal Zero-Dependency C++20 JSON Parser & Hex Color Utilities
// -----------------------------------------------------------------------------

struct JsonVal {
    enum Kind { Null, Bool, Number, String, Array, Object } kind = Null;
    bool b = false;
    double num = 0.0;
    std::string str;
    std::vector<JsonVal> arr;
    std::unordered_map<std::string, JsonVal> obj;

    static const JsonVal& null_singleton() {
        static const JsonVal kNull{};
        return kNull;
    }

    bool is_null() const { return kind == Null; }
    bool is_array() const { return kind == Array; }
    bool is_object() const { return kind == Object; }
    bool has(const char* k) const { return kind == Object && obj.find(k) != obj.end(); }

    const JsonVal& get(const char* k) const {
        if (kind != Object) return null_singleton();
        auto it = obj.find(k);
        return it == obj.end() ? null_singleton() : it->second;
    }

    std::string as_str(const std::string& def = "") const {
        return kind == String ? str : def;
    }
    double as_num(double def = 0.0) const {
        if (kind == Number) return num;
        if (kind == Bool) return b ? 1.0 : 0.0;
        if (kind == String && !str.empty()) return atof(str.c_str());
        return def;
    }
    float as_f32(float def = 0.0f) const { return (float)as_num((double)def); }
    int64_t as_i64(int64_t def = 0) const {
        if (kind == Number) return (int64_t)llround(num);
        if (kind == String && !str.empty()) return _strtoi64(str.c_str(), nullptr, 10);
        return def;
    }
    bool as_bool(bool def = false) const {
        if (kind == Bool) return b;
        if (kind == Number) return num != 0.0;
        return def;
    }
};

struct JsonParser {
    const char* s = nullptr;
    size_t len = 0;
    size_t pos = 0;

    void skip_ws() {
        while (pos < len) {
            char c = s[pos];
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') ++pos;
            else break;
        }
    }

    static void append_utf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7Fu) {
            out.push_back((char)cp);
        } else if (cp <= 0x7FFu) {
            out.push_back((char)(0xC0u | (cp >> 6)));
            out.push_back((char)(0x80u | (cp & 0x3Fu)));
        } else if (cp <= 0xFFFFu) {
            out.push_back((char)(0xE0u | (cp >> 12)));
            out.push_back((char)(0x80u | ((cp >> 6) & 0x3Fu)));
            out.push_back((char)(0x80u | (cp & 0x3Fu)));
        } else if (cp <= 0x10FFFFu) {
            out.push_back((char)(0xF0u | (cp >> 18)));
            out.push_back((char)(0x80u | ((cp >> 12) & 0x3Fu)));
            out.push_back((char)(0x80u | ((cp >> 6) & 0x3Fu)));
            out.push_back((char)(0x80u | (cp & 0x3Fu)));
        }
    }

    bool parse_string(std::string& out) {
        if (pos >= len || s[pos] != '"') return false;
        ++pos;
        out.clear();
        while (pos < len) {
            char c = s[pos++];
            if (c == '"') return true;
            if (c == '\\' && pos < len) {
                char e = s[pos++];
                switch (e) {
                    case '"':  out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/':  out.push_back('/'); break;
                    case 'b':  out.push_back('\b'); break;
                    case 'f':  out.push_back('\f'); break;
                    case 'n':  out.push_back('\n'); break;
                    case 'r':  out.push_back('\r'); break;
                    case 't':  out.push_back('\t'); break;
                    case 'u':
                        if (pos + 4 <= len) {
                            char hex[5] = { s[pos], s[pos+1], s[pos+2], s[pos+3], 0 };
                            pos += 4;
                            uint32_t cp = (uint32_t)strtoul(hex, nullptr, 16);
                            if (cp >= 0xD800u && cp <= 0xDBFFu && pos + 6 <= len && s[pos] == '\\' && s[pos+1] == 'u') {
                                char hex2[5] = { s[pos+2], s[pos+3], s[pos+4], s[pos+5], 0 };
                                uint32_t lo = (uint32_t)strtoul(hex2, nullptr, 16);
                                if (lo >= 0xDC00u && lo <= 0xDFFFu) {
                                    pos += 6;
                                    cp = 0x10000u + (((cp - 0xD800u) << 10) | (lo - 0xDC00u));
                                }
                            }
                            append_utf8(out, cp);
                        }
                        break;
                    default: out.push_back(e); break;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

    bool parse_value(JsonVal& out, int depth = 0) {
        if (depth > 64) return false;
        skip_ws();
        if (pos >= len) return false;
        char c = s[pos];
        if (c == 'n' && pos + 4 <= len && memcmp(s + pos, "null", 4) == 0) {
            pos += 4; out.kind = JsonVal::Null; return true;
        }
        if (c == 't' && pos + 4 <= len && memcmp(s + pos, "true", 4) == 0) {
            pos += 4; out.kind = JsonVal::Bool; out.b = true; return true;
        }
        if (c == 'f' && pos + 5 <= len && memcmp(s + pos, "false", 5) == 0) {
            pos += 5; out.kind = JsonVal::Bool; out.b = false; return true;
        }
        if (c == '"') {
            out.kind = JsonVal::String;
            return parse_string(out.str);
        }
        if (c == '[') {
            ++pos;
            out.kind = JsonVal::Array;
            skip_ws();
            if (pos < len && s[pos] == ']') { ++pos; return true; }
            while (pos < len) {
                JsonVal elem;
                if (!parse_value(elem, depth + 1)) return false;
                out.arr.push_back(std::move(elem));
                skip_ws();
                if (pos < len && s[pos] == ',') { ++pos; continue; }
                if (pos < len && s[pos] == ']') { ++pos; return true; }
                return false;
            }
            return false;
        }
        if (c == '{') {
            ++pos;
            out.kind = JsonVal::Object;
            skip_ws();
            if (pos < len && s[pos] == '}') { ++pos; return true; }
            while (pos < len) {
                skip_ws();
                std::string key;
                if (!parse_string(key)) return false;
                skip_ws();
                if (pos >= len || s[pos] != ':') return false;
                ++pos;
                JsonVal val;
                if (!parse_value(val, depth + 1)) return false;
                out.obj.emplace(std::move(key), std::move(val));
                skip_ws();
                if (pos < len && s[pos] == ',') { ++pos; continue; }
                if (pos < len && s[pos] == '}') { ++pos; return true; }
                return false;
            }
            return false;
        }
        if (c == '-' || (c >= '0' && c <= '9')) {
            size_t start = pos;
            if (s[pos] == '-') ++pos;
            while (pos < len && isdigit((unsigned char)s[pos])) ++pos;
            if (pos < len && s[pos] == '.') {
                ++pos;
                while (pos < len && isdigit((unsigned char)s[pos])) ++pos;
            }
            if (pos < len && (s[pos] == 'e' || s[pos] == 'E')) {
                ++pos;
                if (pos < len && (s[pos] == '+' || s[pos] == '-')) ++pos;
                while (pos < len && isdigit((unsigned char)s[pos])) ++pos;
            }
            std::string num_s(s + start, pos - start);
            out.kind = JsonVal::Number;
            out.num = strtod(num_s.c_str(), nullptr);
            return true;
        }
        return false;
    }
};

static bool parse_json_bytes(const uint8_t* data, uint64_t len, JsonVal& out) {
    if (!data || len == 0) return false;
    JsonParser p{ (const char*)data, (size_t)len, 0 };
    return p.parse_value(out, 0);
}

static uint32_t parse_hex_rgba_str(const std::string& hex, uint32_t def_rgba = 0xFFFFFFFFu) {
    size_t i = 0;
    while (i < hex.size() && (hex[i] == ' ' || hex[i] == '#')) ++i;
    std::string h = hex.substr(i);
    if (h.size() == 3) {
        char e[7] = { h[0], h[0], h[1], h[1], h[2], h[2], 0 };
        uint32_t rgb = (uint32_t)strtoul(e, nullptr, 16);
        return (rgb << 8) | 0xFFu;
    }
    if (h.size() == 6) {
        uint32_t rgb = (uint32_t)strtoul(h.c_str(), nullptr, 16);
        return (rgb << 8) | 0xFFu;
    }
    if (h.size() == 8) {
        return (uint32_t)strtoul(h.c_str(), nullptr, 16);
    }
    return def_rgba;
}

static std::string ascii_lower(std::string s) {
    for (char& c : s) {
        if (c >= 'A' && c <= 'Z') c = (char)(c + 32);
    }
    return s;
}

struct CachedAudioProbe {
    bool has_audio = false;
    uint32_t channels = 2;
    int64_t duration_ms = 0;
};

static std::mutex g_audio_probe_mtx;
static std::unordered_map<std::string, CachedAudioProbe> g_audio_probe_cache;

static CachedAudioProbe probe_audio_details_cached(const std::string& path_u8) {
    {
        std::lock_guard<std::mutex> lk(g_audio_probe_mtx);
        auto it = g_audio_probe_cache.find(path_u8);
        if (it != g_audio_probe_cache.end()) return it->second;
    }
    CachedAudioProbe res;
    std::wstring wp = utf8_to_wide((const uint8_t*)path_u8.data(), path_u8.size());
    if (GetFileAttributesW(wp.c_str()) != INVALID_FILE_ATTRIBUTES) {
        std::wstring cmd = L"ffprobe -v error -show_entries format=duration:stream=codec_type,channels -of default=noprint_wrappers=1 \"" + wp + L"\"";
        std::vector<uint8_t> out;
        if (run_process_capture(cmd, out, 15000)) {
            std::string text((const char*)out.data(), out.size());
            double dur_s = 0.0;
            bool in_audio = false;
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
                } else if (line == "codec_type=audio") {
                    res.has_audio = true;
                    in_audio = true;
                } else if (line.starts_with("codec_type=")) {
                    in_audio = false;
                } else if (in_audio && line.starts_with("channels=")) {
                    uint32_t ch = (uint32_t)atoi(line.c_str() + 9);
                    if (ch > 0 && ch <= 16) res.channels = ch;
                }
            }
            res.duration_ms = (int64_t)(dur_s * 1000.0 + 0.5);
        }
    }
    std::lock_guard<std::mutex> lk(g_audio_probe_mtx);
    if (g_audio_probe_cache.size() > 256) g_audio_probe_cache.clear();
    g_audio_probe_cache[path_u8] = res;
    return res;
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
        case 7: // Rendered Video Export
            specs.push_back({ L"MP4 Video (*.mp4)", L"*.mp4" });
            specs.push_back({ L"QuickTime MOV (*.mov)", L"*.mov" });
            specs.push_back({ L"WebM / MKV (*.webm;*.mkv)", L"*.webm;*.mkv" });
            specs.push_back({ L"WAV Audio (*.wav)", L"*.wav" });
            break;
        case 8: // .cube 3D LUT
            specs.push_back({ L"3D Color LUT (*.cube)", L"*.cube" });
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

// -----------------------------------------------------------------------------
// 4B. Native Parity: .cube 3D LUTs, 4-Way Color Wheels, Color Curves,
//     Shape/Bezier Masks, 4-Corner Perspective Pin, Creative Video FX & 17 VEGAS Transitions
// -----------------------------------------------------------------------------

struct CachedCubeLut {
    int size_3d = 0;
    int size_1d = 0;
    float dom_min[3] = { 0.0f, 0.0f, 0.0f };
    float dom_max[3] = { 1.0f, 1.0f, 1.0f };
    std::vector<float> table; // RGB triplets
};

static std::mutex g_lut_mtx;
static std::unordered_map<std::string, CachedCubeLut> g_lut_cache;

static const CachedCubeLut* load_cached_cube_lut(const std::string& path_u8) {
    if (path_u8.empty()) return nullptr;
    {
        std::lock_guard<std::mutex> lk(g_lut_mtx);
        auto it = g_lut_cache.find(path_u8);
        if (it != g_lut_cache.end()) {
            return (it->second.size_3d >= 2 || it->second.size_1d >= 2) ? &it->second : nullptr;
        }
    }

    CachedCubeLut lut;
    std::wstring wp = utf8_to_wide((const uint8_t*)path_u8.data(), path_u8.size());
    HANDLE hf = CreateFileW(wp.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) {
        LARGE_INTEGER sz = {};
        if (GetFileSizeEx(hf, &sz) && sz.QuadPart > 0 && sz.QuadPart < 32LL * 1024LL * 1024LL) {
            std::string txt((size_t)sz.QuadPart, '\0');
            DWORD rd = 0;
            if (ReadFile(hf, txt.data(), (DWORD)sz.QuadPart, &rd, nullptr)) {
                txt.resize(rd);
                std::istringstream iss(txt);
                std::string line;
                while (std::getline(iss, line)) {
                    size_t cpos = line.find('#');
                    if (cpos != std::string::npos) line.resize(cpos);
                    size_t s = 0;
                    while (s < line.size() && isspace((unsigned char)line[s])) ++s;
                    if (s >= line.size()) continue;
                    std::string trimmed = line.substr(s);
                    if (trimmed.starts_with("TITLE")) continue;
                    if (trimmed.starts_with("LUT_3D_SIZE")) {
                        int n = atoi(trimmed.c_str() + 11);
                        if (n >= 2 && n <= 65) {
                            lut.size_3d = n;
                            lut.table.reserve((size_t)n * (size_t)n * (size_t)n * 3u);
                        }
                        continue;
                    }
                    if (trimmed.starts_with("LUT_1D_SIZE")) {
                        int n = atoi(trimmed.c_str() + 11);
                        if (n >= 2 && n <= 4096) {
                            lut.size_1d = n;
                            lut.table.reserve((size_t)n * 3u);
                        }
                        continue;
                    }
                    if (trimmed.starts_with("DOMAIN_MIN")) {
                        sscanf_s(trimmed.c_str() + 10, "%f %f %f", &lut.dom_min[0], &lut.dom_min[1], &lut.dom_min[2]);
                        continue;
                    }
                    if (trimmed.starts_with("DOMAIN_MAX")) {
                        sscanf_s(trimmed.c_str() + 10, "%f %f %f", &lut.dom_max[0], &lut.dom_max[1], &lut.dom_max[2]);
                        continue;
                    }
                    float r = 0.0f, g = 0.0f, b = 0.0f;
                    if (sscanf_s(trimmed.c_str(), "%f %f %f", &r, &g, &b) == 3) {
                        lut.table.push_back(r);
                        lut.table.push_back(g);
                        lut.table.push_back(b);
                    }
                }
            }
        }
        CloseHandle(hf);
    }

    if (lut.size_3d >= 2 && lut.table.size() < (size_t)lut.size_3d * (size_t)lut.size_3d * (size_t)lut.size_3d * 3u) {
        lut.size_3d = 0;
    }
    if (lut.size_1d >= 2 && lut.table.size() < (size_t)lut.size_1d * 3u) {
        lut.size_1d = 0;
    }

    std::lock_guard<std::mutex> lk(g_lut_mtx);
    if (g_lut_cache.size() > 16) g_lut_cache.clear();
    auto [it, _] = g_lut_cache.emplace(path_u8, std::move(lut));
    return (it->second.size_3d >= 2 || it->second.size_1d >= 2) ? &it->second : nullptr;
}

static inline void apply_cube_lut(const CachedCubeLut& lut, float& r, float& g, float& b, float strength) {
    float nr = (r - lut.dom_min[0]) / std::max(1e-5f, lut.dom_max[0] - lut.dom_min[0]);
    float ng = (g - lut.dom_min[1]) / std::max(1e-5f, lut.dom_max[1] - lut.dom_min[1]);
    float nb = (b - lut.dom_min[2]) / std::max(1e-5f, lut.dom_max[2] - lut.dom_min[2]);
    nr = std::clamp(nr, 0.0f, 1.0f);
    ng = std::clamp(ng, 0.0f, 1.0f);
    nb = std::clamp(nb, 0.0f, 1.0f);

    float out_r = r, out_g = g, out_b = b;
    if (lut.size_3d >= 2) {
        const int N = lut.size_3d;
        float fr = nr * (float)(N - 1);
        float fg = ng * (float)(N - 1);
        float fb = nb * (float)(N - 1);
        int r0 = std::min((int)fr, N - 1), r1 = std::min(r0 + 1, N - 1);
        int g0 = std::min((int)fg, N - 1), g1 = std::min(g0 + 1, N - 1);
        int b0 = std::min((int)fb, N - 1), b1 = std::min(b0 + 1, N - 1);
        float dr = fr - (float)r0;
        float dg = fg - (float)g0;
        float db = fb - (float)b0;

        auto sample = [&](int ri, int gi, int bi, int ch) -> float {
            size_t idx = (((size_t)bi * (size_t)N + (size_t)gi) * (size_t)N + (size_t)ri) * 3u + (size_t)ch;
            return lut.table[idx];
        };
        float res[3];
        for (int ch = 0; ch < 3; ++ch) {
            float c000 = sample(r0, g0, b0, ch);
            float c100 = sample(r1, g0, b0, ch);
            float c010 = sample(r0, g1, b0, ch);
            float c110 = sample(r1, g1, b0, ch);
            float c001 = sample(r0, g0, b1, ch);
            float c101 = sample(r1, g0, b1, ch);
            float c011 = sample(r0, g1, b1, ch);
            float c111 = sample(r1, g1, b1, ch);
            float c00 = c000 + (c100 - c000) * dr;
            float c10 = c010 + (c110 - c010) * dr;
            float c01 = c001 + (c101 - c001) * dr;
            float c11 = c011 + (c111 - c011) * dr;
            float c0 = c00 + (c10 - c00) * dg;
            float c1 = c01 + (c11 - c01) * dg;
            res[ch] = c0 + (c1 - c0) * db;
        }
        out_r = res[0]; out_g = res[1]; out_b = res[2];
    } else if (lut.size_1d >= 2) {
        const int N = lut.size_1d;
        auto sample1d = [&](float v, int ch) -> float {
            float fv = v * (float)(N - 1);
            int i0 = std::min((int)fv, N - 1), i1 = std::min(i0 + 1, N - 1);
            float t = fv - (float)i0;
            return lut.table[(size_t)i0 * 3u + ch] * (1.0f - t) + lut.table[(size_t)i1 * 3u + ch] * t;
        };
        out_r = sample1d(nr, 0);
        out_g = sample1d(ng, 1);
        out_b = sample1d(nb, 2);
    }

    r = r + (out_r - r) * strength;
    g = g + (out_g - g) * strength;
    b = b + (out_b - b) * strength;
}

struct ParsedWheel {
    float r = 0.0f, g = 0.0f, b = 0.0f, luma = 0.0f, sat = 1.0f;
};

struct ParsedColorWheels {
    bool enabled = false;
    ParsedWheel global, shadows, midtones, highlights;
    float temperature = 0.0f;
    float tint = 0.0f;
};

struct ParsedColorCurves {
    bool enabled = false;
    bool has_luma = false, has_r = false, has_g = false, has_b = false;
    bool has_hue_hue = false, has_hue_sat = false, has_hue_luma = false;
    float lut_luma[256];
    float lut_r[256];
    float lut_g[256];
    float lut_b[256];
    float lut_hue_hue[256];
    float lut_hue_sat[256];
    float lut_hue_luma[256];
};

struct ParsedPolyPt {
    float x = 0.0f, y = 0.0f;
};

struct ParsedMask {
    bool enabled = false;
    std::string shape = "rect";
    float x = 0.5f, y = 0.5f, w = 0.5f, h = 0.5f;
    float rotation_deg = 0.0f;
    float feather = 0.02f;
    bool invert = false;
    bool apply_to_fx_only = false;
    std::vector<ParsedPolyPt> flat_poly;
};

struct ParsedCornerPin {
    bool enabled = false;
    float tl_x = 0.0f, tl_y = 0.0f;
    float tr_x = 1.0f, tr_y = 0.0f;
    float bl_x = 0.0f, bl_y = 1.0f;
    float br_x = 1.0f, br_y = 1.0f;
};

struct ParsedVideoFx {
    std::string kind;
    bool pre_crop = false;
    float amount = 0.5f;
    float radius = 8.0f;
    float angle_deg = 0.0f;
    float center_x = 0.5f;
    float center_y = 0.5f;
    uint32_t color_rgba = 0xFFFFFFFFu;
    float secondary = 0.0f;
    std::string mode;
};

struct ParsedLayerFx {
    ParsedColorWheels wheels;
    ParsedColorCurves curves;
    std::string lut_path;
    float lut_strength = 0.0f;
    const CachedCubeLut* lut = nullptr;
    ParsedMask mask;
    ParsedCornerPin pin;
    std::vector<ParsedVideoFx> chain;
    std::string resample_mode = "off";
    int64_t next_source_time_ms = -1;
    float blend_alpha = 0.0f;

    bool has_spatial_fx() const {
        for (const auto& f : chain) {
            if (f.kind == "fisheye" || f.kind == "pinch_punch" || f.kind == "mirror" ||
                f.kind == "pixelate" || f.kind == "chroma_key" || f.kind == "shake") return true;
        }
        return false;
    }
    bool has_post_buffer_fx() const {
        for (const auto& f : chain) {
            if (f.kind == "gaussian_blur" || f.kind == "radial_blur" || f.kind == "motion_blur" ||
                f.kind == "directional_blur" || f.kind == "chromatic_aberration" || f.kind == "glow" ||
                f.kind == "vhs_crt" || f.kind == "glitch" || f.kind == "vignette") return true;
        }
        return false;
    }
    bool has_resample() const {
        return (resample_mode == "frame_blend" || resample_mode == "optical_flow") &&
               next_source_time_ms >= 0 && blend_alpha > 0.02f && blend_alpha < 0.98f;
    }
    bool any_active() const {
        return wheels.enabled || curves.enabled || (lut != nullptr && lut_strength > 0.005f) ||
               mask.enabled || pin.enabled || !chain.empty() || has_resample();
    }
};

static bool build_curve_lut_from_json(const JsonVal& arr, float out_lut[256], bool flat_neutral = false) {
    if (!arr.is_array() || arr.arr.size() < 2) return false;
    std::vector<std::pair<float, float>> pts;
    pts.reserve(arr.arr.size());
    float max_v = 0.0f;
    for (const auto& el : arr.arr) {
        if (!el.is_object()) continue;
        float x = el.get("x").as_f32(0.0f);
        float y = el.get("y").as_f32(flat_neutral ? 0.5f : 0.0f);
        max_v = std::max(max_v, std::max(x, y));
        pts.push_back({ x, y });
    }
    if (pts.size() < 2) return false;
    if (max_v > 1.5f) {
        for (auto& p : pts) { p.first /= 255.0f; p.second /= 255.0f; }
    }
    std::sort(pts.begin(), pts.end(), [](const auto& a, const auto& b) { return a.first < b.first; });

    // Remove duplicate x entries
    std::vector<std::pair<float, float>> uniq;
    for (const auto& p : pts) {
        if (!uniq.empty() && fabsf(p.first - uniq.back().first) < 1e-4f) {
            uniq.back().second = p.second;
        } else {
            uniq.push_back({ std::clamp(p.first, 0.0f, 1.0f), std::clamp(p.second, 0.0f, 1.0f) });
        }
    }
    if (uniq.size() < 2) return false;

    // Fritsch-Carlson monotone cubic Hermite slopes
    const size_t n = uniq.size();
    std::vector<float> h(n - 1), d(n - 1), m(n, 0.0f);
    for (size_t i = 0; i + 1 < n; ++i) {
        h[i] = std::max(1e-5f, uniq[i + 1].first - uniq[i].first);
        d[i] = (uniq[i + 1].second - uniq[i].second) / h[i];
    }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (size_t i = 1; i + 1 < n; ++i) {
        if (d[i - 1] * d[i] <= 0.0f) m[i] = 0.0f;
        else m[i] = 0.5f * (d[i - 1] + d[i]);
    }
    for (size_t i = 0; i + 1 < n; ++i) {
        if (fabsf(d[i]) < 1e-6f) {
            m[i] = m[i + 1] = 0.0f;
        } else {
            float a = m[i] / d[i], b = m[i + 1] / d[i];
            float s2 = a * a + b * b;
            if (s2 > 9.0f) {
                float tau = 3.0f / sqrtf(s2);
                m[i] = tau * a * d[i];
                m[i + 1] = tau * b * d[i];
            }
        }
    }

    bool non_identity = false;
    for (int i = 0; i < 256; ++i) {
        float x = (float)i / 255.0f;
        float y = flat_neutral ? 0.5f : x;
        if (x <= uniq.front().first) y = uniq.front().second;
        else if (x >= uniq.back().first) y = uniq.back().second;
        else {
            size_t seg = 0;
            while (seg + 1 < n && uniq[seg + 1].first < x) ++seg;
            float t = (x - uniq[seg].first) / h[seg];
            float t2 = t * t, t3 = t2 * t;
            y = (2.0f * t3 - 3.0f * t2 + 1.0f) * uniq[seg].second +
                (t3 - 2.0f * t2 + t) * h[seg] * m[seg] +
                (-2.0f * t3 + 3.0f * t2) * uniq[seg + 1].second +
                (t3 - t2) * h[seg] * m[seg + 1];
        }
        out_lut[i] = std::clamp(y, 0.0f, 1.0f);
        float ref = flat_neutral ? 0.5f : x;
        if (fabsf(out_lut[i] - ref) > 0.004f) non_identity = true;
    }
    return non_identity;
}

static void parse_layer_fx_json(const uint8_t* fx_json, uint64_t fx_len, ParsedLayerFx& out) {
    if (!fx_json || fx_len == 0) return;
    JsonVal root;
    if (!parse_json_bytes(fx_json, fx_len, root) || !root.is_object()) return;

    // 1. Color Wheels
    const JsonVal& cw = root.get("color_wheels");
    if (cw.is_object() && cw.get("enabled").as_bool(false)) {
        out.wheels.enabled = true;
        auto read_w = [](const JsonVal& j) -> ParsedWheel {
            ParsedWheel w;
            if (j.is_object()) {
                w.r = j.get("r").as_f32(0.0f);
                w.g = j.get("g").as_f32(0.0f);
                w.b = j.get("b").as_f32(0.0f);
                w.luma = j.get("luma").as_f32(0.0f);
                w.sat = j.get("sat").as_f32(1.0f);
            }
            return w;
        };
        out.wheels.global = read_w(cw.get("global"));
        out.wheels.shadows = read_w(cw.get("shadows"));
        out.wheels.midtones = read_w(cw.get("midtones"));
        out.wheels.highlights = read_w(cw.get("highlights"));
        out.wheels.temperature = cw.get("temperature").as_f32(0.0f);
        out.wheels.tint = cw.get("tint").as_f32(0.0f);
    }

    // 2. Color Curves (Luma / RGB + Hue vs Hue / Sat / Luma)
    const JsonVal& cc = root.get("color_curves");
    if (cc.is_object() && cc.get("enabled").as_bool(false)) {
        out.curves.has_luma     = build_curve_lut_from_json(cc.get("luma"), out.curves.lut_luma, false);
        out.curves.has_r        = build_curve_lut_from_json(cc.get("red"), out.curves.lut_r, false);
        out.curves.has_g        = build_curve_lut_from_json(cc.get("green"), out.curves.lut_g, false);
        out.curves.has_b        = build_curve_lut_from_json(cc.get("blue"), out.curves.lut_b, false);
        out.curves.has_hue_hue  = build_curve_lut_from_json(cc.get("hue_vs_hue"), out.curves.lut_hue_hue, true);
        out.curves.has_hue_sat  = build_curve_lut_from_json(cc.get("hue_vs_sat"), out.curves.lut_hue_sat, true);
        out.curves.has_hue_luma = build_curve_lut_from_json(cc.get("hue_vs_luma"), out.curves.lut_hue_luma, true);
        out.curves.enabled      = out.curves.has_luma || out.curves.has_r || out.curves.has_g || out.curves.has_b ||
                                  out.curves.has_hue_hue || out.curves.has_hue_sat || out.curves.has_hue_luma;
    }

    // 3. .cube 3D LUT
    const JsonVal& lp = root.get("lut_path");
    if (lp.kind == JsonVal::String && !lp.str.empty()) {
        out.lut_path = lp.str;
        out.lut_strength = std::clamp(root.get("lut_strength").as_f32(1.0f), 0.0f, 1.0f);
        if (out.lut_strength > 0.005f) {
            out.lut = load_cached_cube_lut(out.lut_path);
        }
    }

    // 4. Mask (rect / ellipse / polygon / bezier)
    const JsonVal& mk = root.get("mask");
    if (mk.is_object() && mk.get("enabled").as_bool(false)) {
        out.mask.enabled = true;
        out.mask.shape = ascii_lower(mk.get("shape").as_str("rect"));
        out.mask.x = mk.get("x").as_f32(0.5f);
        out.mask.y = mk.get("y").as_f32(0.5f);
        out.mask.w = std::max(0.005f, mk.get("w").as_f32(0.5f));
        out.mask.h = std::max(0.005f, mk.get("h").as_f32(0.5f));
        out.mask.rotation_deg = mk.get("rotation_deg").as_f32(0.0f);
        out.mask.feather = std::clamp(mk.get("feather").as_f32(0.02f), 0.0f, 0.5f);
        out.mask.invert = mk.get("invert").as_bool(false);
        out.mask.apply_to_fx_only = mk.get("apply_to_fx_only").as_bool(false);

        const JsonVal& pts = mk.get("points");
        if (pts.is_array() && pts.arr.size() >= 3) {
            struct BezPt { float x, y, ix, iy, ox, oy; };
            std::vector<BezPt> bpts;
            bpts.reserve(pts.arr.size());
            for (const auto& p : pts.arr) {
                if (!p.is_object()) continue;
                bpts.push_back({
                    p.get("x").as_f32(0.5f), p.get("y").as_f32(0.5f),
                    p.get("in_x").as_f32(0.0f), p.get("in_y").as_f32(0.0f),
                    p.get("out_x").as_f32(0.0f), p.get("out_y").as_f32(0.0f)
                });
            }
            const size_t n = bpts.size();
            for (size_t i = 0; i < n; ++i) {
                const auto& a = bpts[i];
                const auto& b = bpts[(i + 1) % n];
                bool curved = (fabsf(a.ox) > 1e-4f || fabsf(a.oy) > 1e-4f || fabsf(b.ix) > 1e-4f || fabsf(b.iy) > 1e-4f);
                int steps = curved ? 10 : 1;
                float c1x = a.x + a.ox, c1y = a.y + a.oy;
                float c2x = b.x + b.ix, c2y = b.y + b.iy;
                for (int s = 0; s < steps; ++s) {
                    float t = (float)s / (float)steps;
                    float u = 1.0f - t;
                    float px = u*u*u*a.x + 3.0f*u*u*t*c1x + 3.0f*u*t*t*c2x + t*t*t*b.x;
                    float py = u*u*u*a.y + 3.0f*u*u*t*c1y + 3.0f*u*t*t*c2y + t*t*t*b.y;
                    out.mask.flat_poly.push_back({ px, py });
                }
            }
        }
    }

    // 5. 4-Corner Perspective Homography Pin
    const JsonVal& cp = root.get("corner_pin");
    if (cp.is_object() && cp.get("enabled").as_bool(false)) {
        out.pin.enabled = true;
        out.pin.tl_x = cp.get("tl_x").as_f32(0.0f);
        out.pin.tl_y = cp.get("tl_y").as_f32(0.0f);
        out.pin.tr_x = cp.get("tr_x").as_f32(1.0f);
        out.pin.tr_y = cp.get("tr_y").as_f32(0.0f);
        out.pin.bl_x = cp.get("bl_x").as_f32(0.0f);
        out.pin.bl_y = cp.get("bl_y").as_f32(1.0f);
        out.pin.br_x = cp.get("br_x").as_f32(1.0f);
        out.pin.br_y = cp.get("br_y").as_f32(1.0f);
    }

    // 6. Stackable FX Chain
    const JsonVal& fc = root.get("fx_chain");
    if (fc.is_array()) {
        for (const auto& node : fc.arr) {
            if (!node.is_object() || !node.get("enabled").as_bool(true)) continue;
            ParsedVideoFx f;
            f.kind = ascii_lower(node.get("kind").as_str(""));
            if (f.kind.empty()) continue;
            f.pre_crop = node.get("pre_crop").as_bool(false);
            f.amount = node.get("amount").as_f32(0.5f);
            f.radius = node.get("radius").as_f32(8.0f);
            f.angle_deg = node.get("angle_deg").as_f32(0.0f);
            f.center_x = node.get("center_x").as_f32(0.5f);
            f.center_y = node.get("center_y").as_f32(0.5f);
            f.color_rgba = parse_hex_rgba_str(node.get("color").as_str("#FFFFFF"), 0xFFFFFFFFu);
            f.secondary = node.get("secondary").as_f32(0.0f);
            f.mode = ascii_lower(node.get("mode").as_str(""));
            out.chain.push_back(std::move(f));
        }
    }

    // 7. Slow-Motion Frame Synthesis (Frame Blend / Optical Flow)
    out.resample_mode = ascii_lower(root.get("resample_mode").as_str("off"));
    out.next_source_time_ms = root.get("next_source_time_ms").as_i64(-1);
    out.blend_alpha = std::clamp(root.get("blend_alpha").as_f32(0.0f), 0.0f, 1.0f);
}

static inline float smoothstep_f(float e0, float e1, float x) {
    if (e1 <= e0) return x >= e1 ? 1.0f : 0.0f;
    float t = std::clamp((x - e0) / (e1 - e0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

static float eval_mask_alpha(const ParsedMask& mk, float nu, float nv) {
    if (!mk.enabled) return 1.0f;
    float sdf = 1.0f; // negative inside, positive outside
    if ((mk.shape == "polygon" || mk.shape == "bezier") && mk.flat_poly.size() >= 3) {
        const auto& poly = mk.flat_poly;
        const size_t n = poly.size();
        bool inside = false;
        float min_d2 = 1e9f;
        for (size_t i = 0, j = n - 1; i < n; j = i++) {
            float ax = poly[j].x, ay = poly[j].y;
            float bx = poly[i].x, by = poly[i].y;
            if (((ay > nv) != (by > nv)) &&
                (nu < (bx - ax) * (nv - ay) / ((by - ay) + 1e-12f) + ax)) {
                inside = !inside;
            }
            float ex = bx - ax, ey = by - ay;
            float len2 = ex * ex + ey * ey;
            float t = len2 > 1e-10f ? std::clamp(((nu - ax) * ex + (nv - ay) * ey) / len2, 0.0f, 1.0f) : 0.0f;
            float px = ax + t * ex, py = ay + t * ey;
            float dx = nu - px, dy = nv - py;
            min_d2 = std::min(min_d2, dx * dx + dy * dy);
        }
        float dist = sqrtf(min_d2);
        sdf = inside ? -dist : dist;
    } else {
        float dx = nu - mk.x;
        float dy = nv - mk.y;
        if (fabsf(mk.rotation_deg) > 0.05f) {
            float rad = -mk.rotation_deg * 3.1415926535f / 180.0f;
            float c = cosf(rad), s = sinf(rad);
            float rx = dx * c - dy * s;
            float ry = dx * s + dy * c;
            dx = rx; dy = ry;
        }
        float hx = std::max(0.002f, mk.w * 0.5f);
        float hy = std::max(0.002f, mk.h * 0.5f);
        if (mk.shape == "ellipse" || mk.shape == "circle") {
            float ex = dx / hx;
            float ey = dy / hy;
            float r = sqrtf(ex * ex + ey * ey);
            sdf = (r - 1.0f) * std::min(hx, hy);
        } else {
            float qx = fabsf(dx) - hx;
            float qy = fabsf(dy) - hy;
            float out_d = sqrtf(std::max(qx, 0.0f) * std::max(qx, 0.0f) + std::max(qy, 0.0f) * std::max(qy, 0.0f));
            float in_d = std::min(std::max(qx, qy), 0.0f);
            sdf = out_d + in_d;
        }
    }

    float f = std::max(0.001f, mk.feather);
    float alpha = 1.0f - smoothstep_f(-f, f, sdf);
    return mk.invert ? (1.0f - alpha) : alpha;
}

// Solves exact 3x3 inverse homography mapping canvas pixel (x,y) -> unit UV (u,v)
static bool solve_homography_inv(
    float x0, float y0, float x1, float y1,
    float x2, float y2, float x3, float y3,
    double H[9]
) {
    // Correspondences: (x0,y0)->(0,0), (x1,y1)->(1,0), (x2,y2)->(1,1), (x3,y3)->(0,1)
    double sx[4] = { x0, x1, x2, x3 };
    double sy[4] = { y0, y1, y2, y3 };
    double du[4] = { 0.0, 1.0, 1.0, 0.0 };
    double dv[4] = { 0.0, 0.0, 1.0, 1.0 };

    double M[8][9] = {};
    for (int i = 0; i < 4; ++i) {
        double x = sx[i], y = sy[i], u = du[i], v = dv[i];
        int r0 = i * 2;
        M[r0][0] = x; M[r0][1] = y; M[r0][2] = 1.0;
        M[r0][3] = 0.0; M[r0][4] = 0.0; M[r0][5] = 0.0;
        M[r0][6] = -u * x; M[r0][7] = -u * y; M[r0][8] = u;

        int r1 = i * 2 + 1;
        M[r1][0] = 0.0; M[r1][1] = 0.0; M[r1][2] = 0.0;
        M[r1][3] = x; M[r1][4] = y; M[r1][5] = 1.0;
        M[r1][6] = -v * x; M[r1][7] = -v * y; M[r1][8] = v;
    }

    for (int col = 0; col < 8; ++col) {
        int piv = col;
        double best = fabs(M[col][col]);
        for (int r = col + 1; r < 8; ++r) {
            if (fabs(M[r][col]) > best) { best = fabs(M[r][col]); piv = r; }
        }
        if (best < 1e-9) return false;
        if (piv != col) {
            for (int c = col; c < 9; ++c) std::swap(M[col][c], M[piv][c]);
        }
        double inv_p = 1.0 / M[col][col];
        for (int c = col; c < 9; ++c) M[col][c] *= inv_p;
        for (int r = 0; r < 8; ++r) {
            if (r == col) continue;
            double f = M[r][col];
            if (fabs(f) < 1e-12) continue;
            for (int c = col; c < 9; ++c) M[r][c] -= f * M[col][c];
        }
    }
    for (int i = 0; i < 8; ++i) H[i] = M[i][8];
    H[8] = 1.0;
    return true;
}

static inline void sample_rgba_bilinear(
    const uint8_t* px, int w, int h, float fx, float fy,
    float& out_r, float& out_g, float& out_b, float& out_a
) {
    fx = std::clamp(fx, 0.0f, (float)(w - 1));
    fy = std::clamp(fy, 0.0f, (float)(h - 1));
    int x0 = (int)fx, y0 = (int)fy;
    int x1 = std::min(x0 + 1, w - 1), y1 = std::min(y0 + 1, h - 1);
    float tx = fx - (float)x0, ty = fy - (float)y0;

    const uint8_t* p00 = px + ((size_t)y0 * (size_t)w + (size_t)x0) * 4u;
    const uint8_t* p10 = px + ((size_t)y0 * (size_t)w + (size_t)x1) * 4u;
    const uint8_t* p01 = px + ((size_t)y1 * (size_t)w + (size_t)x0) * 4u;
    const uint8_t* p11 = px + ((size_t)y1 * (size_t)w + (size_t)x1) * 4u;

    float w00 = (1.0f - tx) * (1.0f - ty);
    float w10 = tx * (1.0f - ty);
    float w01 = (1.0f - tx) * ty;
    float w11 = tx * ty;

    out_r = (p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11) / 255.0f;
    out_g = (p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11) / 255.0f;
    out_b = (p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11) / 255.0f;
    out_a = (p00[3] * w00 + p10[3] * w10 + p01[3] * w01 + p11[3] * w11) / 255.0f;
}

static inline void apply_color_wheels(float& r, float& g, float& b, const ParsedColorWheels& cw) {
    if (!cw.enabled) return;
    // White balance temperature & tint
    if (fabsf(cw.temperature) > 0.002f || fabsf(cw.tint) > 0.002f) {
        r += cw.temperature * 0.18f + cw.tint * 0.06f;
        g -= cw.tint * 0.12f;
        b -= cw.temperature * 0.18f + cw.tint * 0.06f;
    }

    float luma = std::clamp(0.2126f * r + 0.7152f * g + 0.0722f * b, 0.0f, 1.0f);
    float w_sh = std::clamp(1.0f - luma * 1.65f, 0.0f, 1.0f);
    w_sh *= w_sh;
    float w_hi = std::clamp((luma - 0.35f) * 1.55f, 0.0f, 1.0f);
    w_hi *= w_hi;
    float w_mid = std::clamp(1.0f - w_sh - w_hi, 0.0f, 1.0f);

    // Shadows (Lift)
    r += (cw.shadows.r * 0.5f + cw.shadows.luma * 0.35f) * w_sh;
    g += (cw.shadows.g * 0.5f + cw.shadows.luma * 0.35f) * w_sh;
    b += (cw.shadows.b * 0.5f + cw.shadows.luma * 0.35f) * w_sh;

    // Midtones (Gamma)
    r += (cw.midtones.r * 0.5f + cw.midtones.luma * 0.35f) * w_mid;
    g += (cw.midtones.g * 0.5f + cw.midtones.luma * 0.35f) * w_mid;
    b += (cw.midtones.b * 0.5f + cw.midtones.luma * 0.35f) * w_mid;

    // Highlights (Gain)
    r *= 1.0f + (cw.highlights.r * 0.65f + cw.highlights.luma * 0.5f) * w_hi;
    g *= 1.0f + (cw.highlights.g * 0.65f + cw.highlights.luma * 0.5f) * w_hi;
    b *= 1.0f + (cw.highlights.b * 0.65f + cw.highlights.luma * 0.5f) * w_hi;

    // Global offset + luma
    r += cw.global.r * 0.45f + cw.global.luma * 0.35f;
    g += cw.global.g * 0.45f + cw.global.luma * 0.35f;
    b += cw.global.b * 0.45f + cw.global.luma * 0.35f;

    // Per-zone + global saturation
    float eff_sat = cw.global.sat * (w_sh * cw.shadows.sat + w_mid * cw.midtones.sat + w_hi * cw.highlights.sat);
    if (fabsf(eff_sat - 1.0f) > 0.005f) {
        float l2 = 0.2126f * r + 0.7152f * g + 0.0722f * b;
        r = l2 + (r - l2) * eff_sat;
        g = l2 + (g - l2) * eff_sat;
        b = l2 + (b - l2) * eff_sat;
    }
}

static inline void rgb_to_hsv_f(float r, float g, float b, float& h, float& s, float& v) {
    float mx = std::max(r, std::max(g, b));
    float mn = std::min(r, std::min(g, b));
    float d = mx - mn;
    v = mx;
    s = mx > 1e-5f ? (d / mx) : 0.0f;
    if (d < 1e-5f) {
        h = 0.0f;
    } else if (mx == r) {
        h = fmodf(((g - b) / d) + 6.0f, 6.0f) / 6.0f;
    } else if (mx == g) {
        h = (((b - r) / d) + 2.0f) / 6.0f;
    } else {
        h = (((r - g) / d) + 4.0f) / 6.0f;
    }
}

static inline void hsv_to_rgb_f(float h, float s, float v, float& r, float& g, float& b) {
    h = h - floorf(h);
    float c = v * s;
    float hp = h * 6.0f;
    float x = c * (1.0f - fabsf(fmodf(hp, 2.0f) - 1.0f));
    float m = v - c;
    if (hp < 1.0f) { r = c; g = x; b = 0; }
    else if (hp < 2.0f) { r = x; g = c; b = 0; }
    else if (hp < 3.0f) { r = 0; g = c; b = x; }
    else if (hp < 4.0f) { r = 0; g = x; b = c; }
    else if (hp < 5.0f) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    r = std::clamp(r + m, 0.0f, 1.0f);
    g = std::clamp(g + m, 0.0f, 1.0f);
    b = std::clamp(b + m, 0.0f, 1.0f);
}

static inline void apply_color_curves(float& r, float& g, float& b, const ParsedColorCurves& cc) {
    if (!cc.enabled) return;
    auto lookup = [](const float lut[256], float v) -> float {
        float fv = std::clamp(v, 0.0f, 1.0f) * 255.0f;
        int i0 = std::min((int)fv, 255), i1 = std::min(i0 + 1, 255);
        float t = fv - (float)i0;
        return lut[i0] * (1.0f - t) + lut[i1] * t;
    };
    if (cc.has_luma) {
        r = lookup(cc.lut_luma, r);
        g = lookup(cc.lut_luma, g);
        b = lookup(cc.lut_luma, b);
    }
    if (cc.has_r) r = lookup(cc.lut_r, r);
    if (cc.has_g) g = lookup(cc.lut_g, g);
    if (cc.has_b) b = lookup(cc.lut_b, b);
    if (cc.has_hue_hue || cc.has_hue_sat || cc.has_hue_luma) {
        float h, s, v;
        rgb_to_hsv_f(r, g, b, h, s, v);
        if (s > 0.01f) {
            float nh = h, ns = s, nv = v;
            if (cc.has_hue_hue)  nh = h + (lookup(cc.lut_hue_hue, h) - 0.5f) * 0.5f;
            if (cc.has_hue_sat)  ns = std::clamp(s * (lookup(cc.lut_hue_sat, h) * 2.0f), 0.0f, 1.0f);
            if (cc.has_hue_luma) nv = std::clamp(v + (lookup(cc.lut_hue_luma, h) - 0.5f) * 0.6f, 0.0f, 1.0f);
            hsv_to_rgb_f(nh, ns, nv, r, g, b);
        }
    }
}

// Fast O(W*H) 3-pass separable box blur approximating Gaussian blur on premultiplied RGBA
static void apply_fast_gaussian_blur(std::vector<uint8_t>& rgba, int w, int h, float radius_px) {
    int r = std::clamp((int)roundf(radius_px * 0.75f), 1, 48);
    if (w <= 1 || h <= 1) return;
    std::vector<float> cur((size_t)w * (size_t)h * 4u);
    std::vector<float> tmp((size_t)w * (size_t)h * 4u);

    for (size_t i = 0; i < (size_t)w * (size_t)h; ++i) {
        float a = rgba[i * 4 + 3] / 255.0f;
        cur[i * 4 + 0] = rgba[i * 4 + 0] * a;
        cur[i * 4 + 1] = rgba[i * 4 + 1] * a;
        cur[i * 4 + 2] = rgba[i * 4 + 2] * a;
        cur[i * 4 + 3] = rgba[i * 4 + 3];
    }

    const float inv_d = 1.0f / (float)(2 * r + 1);
    for (int pass = 0; pass < 2; ++pass) {
        // Horizontal
        for (int y = 0; y < h; ++y) {
            const float* src_row = cur.data() + (size_t)y * (size_t)w * 4u;
            float* dst_row = tmp.data() + (size_t)y * (size_t)w * 4u;
            float s0 = 0, s1 = 0, s2 = 0, s3 = 0;
            for (int k = -r; k <= r; ++k) {
                int x = std::clamp(k, 0, w - 1);
                s0 += src_row[x * 4 + 0]; s1 += src_row[x * 4 + 1];
                s2 += src_row[x * 4 + 2]; s3 += src_row[x * 4 + 3];
            }
            for (int x = 0; x < w; ++x) {
                dst_row[x * 4 + 0] = s0 * inv_d;
                dst_row[x * 4 + 1] = s1 * inv_d;
                dst_row[x * 4 + 2] = s2 * inv_d;
                dst_row[x * 4 + 3] = s3 * inv_d;
                int x_out = std::clamp(x - r, 0, w - 1);
                int x_in  = std::clamp(x + r + 1, 0, w - 1);
                s0 += src_row[x_in * 4 + 0] - src_row[x_out * 4 + 0];
                s1 += src_row[x_in * 4 + 1] - src_row[x_out * 4 + 1];
                s2 += src_row[x_in * 4 + 2] - src_row[x_out * 4 + 2];
                s3 += src_row[x_in * 4 + 3] - src_row[x_out * 4 + 3];
            }
        }
        // Vertical
        for (int x = 0; x < w; ++x) {
            float s0 = 0, s1 = 0, s2 = 0, s3 = 0;
            for (int k = -r; k <= r; ++k) {
                int y = std::clamp(k, 0, h - 1);
                const float* p = tmp.data() + ((size_t)y * (size_t)w + (size_t)x) * 4u;
                s0 += p[0]; s1 += p[1]; s2 += p[2]; s3 += p[3];
            }
            for (int y = 0; y < h; ++y) {
                float* d = cur.data() + ((size_t)y * (size_t)w + (size_t)x) * 4u;
                d[0] = s0 * inv_d; d[1] = s1 * inv_d; d[2] = s2 * inv_d; d[3] = s3 * inv_d;
                int y_out = std::clamp(y - r, 0, h - 1);
                int y_in  = std::clamp(y + r + 1, 0, h - 1);
                const float* po = tmp.data() + ((size_t)y_out * (size_t)w + (size_t)x) * 4u;
                const float* pi = tmp.data() + ((size_t)y_in * (size_t)w + (size_t)x) * 4u;
                s0 += pi[0] - po[0]; s1 += pi[1] - po[1];
                s2 += pi[2] - po[2]; s3 += pi[3] - po[3];
            }
        }
    }

    for (size_t i = 0; i < (size_t)w * (size_t)h; ++i) {
        float a = std::clamp(cur[i * 4 + 3], 0.0f, 255.0f);
        if (a > 0.5f) {
            float inv_a = 255.0f / a;
            rgba[i * 4 + 0] = (uint8_t)std::clamp(cur[i * 4 + 0] * inv_a, 0.0f, 255.0f);
            rgba[i * 4 + 1] = (uint8_t)std::clamp(cur[i * 4 + 1] * inv_a, 0.0f, 255.0f);
            rgba[i * 4 + 2] = (uint8_t)std::clamp(cur[i * 4 + 2] * inv_a, 0.0f, 255.0f);
            rgba[i * 4 + 3] = (uint8_t)a;
        } else {
            rgba[i * 4 + 0] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = rgba[i * 4 + 3] = 0;
        }
    }
}

static void apply_post_buffer_video_fx(std::vector<uint8_t>& buf, int bw, int bh, const std::vector<ParsedVideoFx>& chain, uint32_t seed) {
    if (bw <= 1 || bh <= 1) return;
    for (const auto& fx : chain) {
        if (fx.kind == "gaussian_blur") {
            float rad = fx.radius > 0.5f ? fx.radius : (fx.amount * 16.0f);
            if (rad >= 0.8f) apply_fast_gaussian_blur(buf, bw, bh, rad);
        } else if (fx.kind == "motion_blur" || fx.kind == "directional_blur") {
            float len = fx.radius > 0.5f ? fx.radius : (fx.amount * 24.0f);
            if (len < 1.0f) continue;
            float rad = fx.angle_deg * 3.1415926535f / 180.0f;
            float dx = cosf(rad) * len;
            float dy = sinf(rad) * len;
            std::vector<uint8_t> src = buf;
            constexpr int kTaps = 9;
            for (int y = 0; y < bh; ++y) {
                for (int x = 0; x < bw; ++x) {
                    float sr = 0, sg = 0, sb = 0, sa = 0;
                    for (int t = 0; t < kTaps; ++t) {
                        float k = ((float)t / (float)(kTaps - 1)) - 0.5f;
                        int sx = std::clamp((int)roundf((float)x + dx * k), 0, bw - 1);
                        int sy = std::clamp((int)roundf((float)y + dy * k), 0, bh - 1);
                        const uint8_t* p = src.data() + ((size_t)sy * (size_t)bw + (size_t)sx) * 4u;
                        sr += p[0]; sg += p[1]; sb += p[2]; sa += p[3];
                    }
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    d[0] = (uint8_t)(sr / kTaps);
                    d[1] = (uint8_t)(sg / kTaps);
                    d[2] = (uint8_t)(sb / kTaps);
                    d[3] = (uint8_t)(sa / kTaps);
                }
            }
        } else if (fx.kind == "radial_blur") {
            float str = std::clamp(fx.amount, 0.0f, 1.5f);
            if (str < 0.01f) continue;
            std::vector<uint8_t> src = buf;
            float cx = fx.center_x * (float)bw;
            float cy = fx.center_y * (float)bh;
            bool spin = (fx.mode == "spin");
            constexpr int kTaps = 9;
            for (int y = 0; y < bh; ++y) {
                for (int x = 0; x < bw; ++x) {
                    float vx = (float)x - cx;
                    float vy = (float)y - cy;
                    float sr = 0, sg = 0, sb = 0, sa = 0;
                    for (int t = 0; t < kTaps; ++t) {
                        float k = ((float)t / (float)(kTaps - 1) - 0.5f) * str * 0.28f;
                        int sx, sy;
                        if (spin) {
                            float ca = cosf(k), sa_ = sinf(k);
                            sx = std::clamp((int)roundf(cx + vx * ca - vy * sa_), 0, bw - 1);
                            sy = std::clamp((int)roundf(cy + vx * sa_ + vy * ca), 0, bh - 1);
                        } else {
                            float sc = 1.0f - k;
                            sx = std::clamp((int)roundf(cx + vx * sc), 0, bw - 1);
                            sy = std::clamp((int)roundf(cy + vy * sc), 0, bh - 1);
                        }
                        const uint8_t* p = src.data() + ((size_t)sy * (size_t)bw + (size_t)sx) * 4u;
                        sr += p[0]; sg += p[1]; sb += p[2]; sa += p[3];
                    }
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    d[0] = (uint8_t)(sr / kTaps);
                    d[1] = (uint8_t)(sg / kTaps);
                    d[2] = (uint8_t)(sb / kTaps);
                    d[3] = (uint8_t)(sa / kTaps);
                }
            }
        } else if (fx.kind == "chromatic_aberration") {
            float shift = fx.radius > 0.2f ? fx.radius : (fx.amount * 12.0f);
            if (shift < 0.5f) continue;
            float rad = fx.angle_deg * 3.1415926535f / 180.0f;
            int dx = (int)roundf(cosf(rad) * shift);
            int dy = (int)roundf(sinf(rad) * shift);
            std::vector<uint8_t> src = buf;
            for (int y = 0; y < bh; ++y) {
                int yr = std::clamp(y + dy, 0, bh - 1);
                int yb = std::clamp(y - dy, 0, bh - 1);
                for (int x = 0; x < bw; ++x) {
                    int xr = std::clamp(x + dx, 0, bw - 1);
                    int xb = std::clamp(x - dx, 0, bw - 1);
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    d[0] = src[((size_t)yr * (size_t)bw + (size_t)xr) * 4u + 0];
                    d[2] = src[((size_t)yb * (size_t)bw + (size_t)xb) * 4u + 2];
                }
            }
        } else if (fx.kind == "glow") {
            float amt = std::clamp(fx.amount, 0.0f, 2.5f);
            if (amt < 0.01f) continue;
            float thresh = fx.secondary > 0.01f ? std::clamp(fx.secondary, 0.0f, 0.98f) : 0.62f;
            float rad = fx.radius > 1.0f ? fx.radius : 12.0f;
            float tr = ((fx.color_rgba >> 24) & 0xFFu) / 255.0f;
            float tg = ((fx.color_rgba >> 16) & 0xFFu) / 255.0f;
            float tb = ((fx.color_rgba >> 8)  & 0xFFu) / 255.0f;
            std::vector<uint8_t> bloom(buf.size(), 0);
            for (size_t i = 0; i < (size_t)bw * (size_t)bh; ++i) {
                float r = buf[i * 4 + 0] / 255.0f;
                float g = buf[i * 4 + 1] / 255.0f;
                float b = buf[i * 4 + 2] / 255.0f;
                float luma = 0.2126f * r + 0.7152f * g + 0.0722f * b;
                if (luma > thresh) {
                    float boost = (luma - thresh) / std::max(0.05f, 1.0f - thresh);
                    bloom[i * 4 + 0] = (uint8_t)std::clamp(r * tr * boost * 255.0f, 0.0f, 255.0f);
                    bloom[i * 4 + 1] = (uint8_t)std::clamp(g * tg * boost * 255.0f, 0.0f, 255.0f);
                    bloom[i * 4 + 2] = (uint8_t)std::clamp(b * tb * boost * 255.0f, 0.0f, 255.0f);
                    bloom[i * 4 + 3] = buf[i * 4 + 3];
                }
            }
            apply_fast_gaussian_blur(bloom, bw, bh, rad);
            for (size_t i = 0; i < (size_t)bw * (size_t)bh; ++i) {
                buf[i * 4 + 0] = (uint8_t)std::min<int>(255, buf[i * 4 + 0] + (int)(bloom[i * 4 + 0] * amt));
                buf[i * 4 + 1] = (uint8_t)std::min<int>(255, buf[i * 4 + 1] + (int)(bloom[i * 4 + 1] * amt));
                buf[i * 4 + 2] = (uint8_t)std::min<int>(255, buf[i * 4 + 2] + (int)(bloom[i * 4 + 2] * amt));
            }
        } else if (fx.kind == "vhs_crt") {
            float amt = std::clamp(fx.amount, 0.0f, 1.0f);
            if (amt < 0.01f) continue;
            std::vector<uint8_t> src = buf;
            int chroma_off = std::max(1, (int)(amt * 6.0f));
            uint32_t rng = seed ^ 0xA511E9B3u;
            for (int y = 0; y < bh; ++y) {
                rng ^= (uint32_t)(y * 2654435761u);
                rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
                int jitter = ((rng & 31u) == 0) ? (int)((rng % 9u) - 4) : 0;
                float scan = ((y & 3) == 0) ? (1.0f - 0.28f * amt) : 1.0f;
                float ny = ((float)y / (float)bh) * 2.0f - 1.0f;
                for (int x = 0; x < bw; ++x) {
                    int xr = std::clamp(x + chroma_off + jitter, 0, bw - 1);
                    int xg = std::clamp(x + jitter, 0, bw - 1);
                    int xb = std::clamp(x - chroma_off + jitter, 0, bw - 1);
                    float nx = ((float)x / (float)bw) * 2.0f - 1.0f;
                    float vig = 1.0f - std::clamp((nx * nx + ny * ny - 0.55f) * 0.35f * amt, 0.0f, 0.55f);
                    float k = scan * vig;
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    float r = src[((size_t)y * (size_t)bw + (size_t)xr) * 4u + 0] * k;
                    float g = src[((size_t)y * (size_t)bw + (size_t)xg) * 4u + 1] * k;
                    float b = src[((size_t)y * (size_t)bw + (size_t)xb) * 4u + 2] * k;
                    rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
                    float grain = (((float)(rng & 0xFFu) / 255.0f) - 0.5f) * 28.0f * amt;
                    d[0] = (uint8_t)std::clamp(r + grain, 0.0f, 255.0f);
                    d[1] = (uint8_t)std::clamp(g + grain, 0.0f, 255.0f);
                    d[2] = (uint8_t)std::clamp(b + grain, 0.0f, 255.0f);
                }
            }
        } else if (fx.kind == "glitch") {
            float amt = std::clamp(fx.amount, 0.0f, 1.0f);
            if (amt < 0.01f) continue;
            std::vector<uint8_t> src = buf;
            int max_shift = std::max(2, (int)(amt * (float)bw * 0.12f));
            int rgb_split = std::max(1, (int)(amt * 14.0f));
            int band_h = std::max(4, bh / 24);
            for (int y = 0; y < bh; ++y) {
                uint32_t band = (uint32_t)(y / band_h);
                uint32_t h = (band * 374761393u) ^ (seed * 668265263u);
                h = (h ^ (h >> 13)) * 1274126177u;
                int shift = ((h & 7u) < 3u) ? (int)((h % (uint32_t)(2 * max_shift + 1)) - max_shift) : 0;
                for (int x = 0; x < bw; ++x) {
                    int xr = std::clamp(x + shift + rgb_split, 0, bw - 1);
                    int xg = std::clamp(x + shift, 0, bw - 1);
                    int xb = std::clamp(x + shift - rgb_split, 0, bw - 1);
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    d[0] = src[((size_t)y * (size_t)bw + (size_t)xr) * 4u + 0];
                    d[1] = src[((size_t)y * (size_t)bw + (size_t)xg) * 4u + 1];
                    d[2] = src[((size_t)y * (size_t)bw + (size_t)xb) * 4u + 2];
                }
            }
        } else if (fx.kind == "vignette") {
            float amt = std::clamp(fx.amount, 0.0f, 1.0f);
            if (amt < 0.01f) continue;
            for (int y = 0; y < bh; ++y) {
                float ny = ((float)y / (float)bh) * 2.0f - 1.0f;
                for (int x = 0; x < bw; ++x) {
                    float nx = ((float)x / (float)bw) * 2.0f - 1.0f;
                    float dark = std::clamp((nx * nx + ny * ny - 0.42f) * 0.68f * amt, 0.0f, 0.92f);
                    uint8_t* d = buf.data() + ((size_t)y * (size_t)bw + (size_t)x) * 4u;
                    d[0] = (uint8_t)(d[0] * (1.0f - dark));
                    d[1] = (uint8_t)(d[1] * (1.0f - dark));
                    d[2] = (uint8_t)(d[2] * (1.0f - dark));
                }
            }
        }
    }
}

static bool render_layer_into_rgba(
    uint8_t* target_rgba, int cw, int ch,
    const uint8_t* path_utf8, uint64_t path_len,
    uint32_t is_image,
    const ClippaLayerDrawC* spec_in,
    const ParsedLayerFx& fx
) {
    if (!target_rgba || !path_utf8 || path_len == 0 || !spec_in || cw <= 0 || ch <= 0) return false;
    if (spec_in->opacity <= 0.001f || spec_in->dst_w <= 1.0f || spec_in->dst_h <= 1.0f) return true;

    ClippaLayerDrawC spec = *spec_in;
    // Apply FX chain shake offsets if present
    uint32_t fx_seed = (uint32_t)((spec.source_time_ms / 16) ^ 0x5F3759DFu);
    for (const auto& node : fx.chain) {
        if (node.kind == "shake" && node.amount > 0.005f) {
            float t = (float)spec.source_time_ms * 0.001f;
            float amp = node.amount * 26.0f;
            spec.dst_x += sinf(t * 37.0f) * amp;
            spec.dst_y += cosf(t * 43.0f + 1.1f) * amp;
            spec.rotation_deg += sinf(t * 29.0f + 2.3f) * node.amount * 3.5f;
        }
    }

    std::string path_u8((const char*)path_utf8, (size_t)path_len);
    std::vector<uint8_t> synthesized_rgba;
    const uint8_t* src_px = nullptr;
    uint32_t src_w = 0, src_h = 0;
    if (is_image) {
        const CachedImage* ci = load_cached_image(path_u8);
        if (!ci) return false;
        src_px = ci->rgba.data(); src_w = ci->w; src_h = ci->h;
    } else {
        uint32_t dec_w = std::min<uint32_t>((uint32_t)cw, 1280u);
        uint32_t dec_h = std::max<uint32_t>(2u, (dec_w * (uint32_t)ch) / (uint32_t)cw) & ~1u;
        const VideoFrameSlot* vf = decode_video_frame_cached(path_u8, spec.source_time_ms, dec_w, dec_h);
        if (!vf || vf->rgba.empty()) return false;
        src_px = vf->rgba.data(); src_w = vf->w; src_h = vf->h;

        // Slow-motion frame synthesis: Frame Blend or Optical-Flow block-compensated interpolation
        if (fx.has_resample()) {
            std::vector<uint8_t> f0 = vf->rgba;
            uint32_t w0 = vf->w, h0 = vf->h;
            const VideoFrameSlot* vf2 = decode_video_frame_cached(path_u8, fx.next_source_time_ms, dec_w, dec_h);
            if (vf2 && vf2->w == w0 && vf2->h == h0 && vf2->rgba.size() == f0.size()) {
                const uint8_t* f1 = vf2->rgba.data();
                synthesized_rgba.resize(f0.size());
                float a = fx.blend_alpha;
                float ia = 1.0f - a;
                if (fx.resample_mode == "optical_flow" && w0 >= 32 && h0 >= 32) {
                    const int BS = 16;
                    const int SR = 8;
                    int gx = (int)(w0 + BS - 1) / BS;
                    int gy = (int)(h0 + BS - 1) / BS;
                    std::vector<float> mvx((size_t)gx * (size_t)gy, 0.0f);
                    std::vector<float> mvy((size_t)gx * (size_t)gy, 0.0f);
                    auto luma_at = [&](const uint8_t* p, int x, int y) -> int {
                        int cx_i = std::clamp(x, 0, (int)w0 - 1);
                        int cy_i = std::clamp(y, 0, (int)h0 - 1);
                        const uint8_t* q = p + ((size_t)cy_i * (size_t)w0 + (size_t)cx_i) * 4u;
                        return (q[0] * 3 + q[1] * 6 + q[2]) / 10;
                    };
                    for (int by = 0; by < gy; ++by) {
                        for (int bx = 0; bx < gx; ++bx) {
                            int x0 = bx * BS, y0 = by * BS;
                            int best_dx = 0, best_dy = 0, best_sad = INT_MAX;
                            for (int dy = -SR; dy <= SR; dy += 2) {
                                for (int dx = -SR; dx <= SR; dx += 2) {
                                    int sad = 0;
                                    for (int sy = 0; sy < BS && y0 + sy < (int)h0; sy += 4) {
                                        for (int sx = 0; sx < BS && x0 + sx < (int)w0; sx += 4) {
                                            sad += abs(luma_at(f0.data(), x0 + sx, y0 + sy) -
                                                       luma_at(f1, x0 + sx + dx, y0 + sy + dy));
                                        }
                                    }
                                    if (sad < best_sad) { best_sad = sad; best_dx = dx; best_dy = dy; }
                                }
                            }
                            mvx[(size_t)by * (size_t)gx + (size_t)bx] = (float)best_dx;
                            mvy[(size_t)by * (size_t)gx + (size_t)bx] = (float)best_dy;
                        }
                    }
                    for (int y = 0; y < (int)h0; ++y) {
                        int by = std::min(y / BS, gy - 1);
                        for (int x = 0; x < (int)w0; ++x) {
                            int bx = std::min(x / BS, gx - 1);
                            float dx = mvx[(size_t)by * (size_t)gx + (size_t)bx];
                            float dy = mvy[(size_t)by * (size_t)gx + (size_t)bx];
                            int x0s = std::clamp((int)lroundf((float)x - a * dx), 0, (int)w0 - 1);
                            int y0s = std::clamp((int)lroundf((float)y - a * dy), 0, (int)h0 - 1);
                            int x1s = std::clamp((int)lroundf((float)x + ia * dx), 0, (int)w0 - 1);
                            int y1s = std::clamp((int)lroundf((float)y + ia * dy), 0, (int)h0 - 1);
                            const uint8_t* p0 = f0.data() + ((size_t)y0s * (size_t)w0 + (size_t)x0s) * 4u;
                            const uint8_t* p1 = f1 + ((size_t)y1s * (size_t)w0 + (size_t)x1s) * 4u;
                            uint8_t* dp = synthesized_rgba.data() + ((size_t)y * (size_t)w0 + (size_t)x) * 4u;
                            dp[0] = (uint8_t)(p0[0] * ia + p1[0] * a + 0.5f);
                            dp[1] = (uint8_t)(p0[1] * ia + p1[1] * a + 0.5f);
                            dp[2] = (uint8_t)(p0[2] * ia + p1[2] * a + 0.5f);
                            dp[3] = (uint8_t)(p0[3] * ia + p1[3] * a + 0.5f);
                        }
                    }
                } else {
                    for (size_t k = 0; k < f0.size(); ++k) {
                        synthesized_rgba[k] = (uint8_t)(f0[k] * ia + f1[k] * a + 0.5f);
                    }
                }
                src_px = synthesized_rgba.data();
                src_w = w0; src_h = h0;
            }
        }
    }

    float u0 = std::clamp(spec.crop_l, 0.0f, 0.95f);
    float u1 = std::clamp(1.0f - spec.crop_r, u0 + 0.01f, 1.0f);
    float v0 = std::clamp(spec.crop_t, 0.0f, 0.95f);
    float v1 = std::clamp(1.0f - spec.crop_b, v0 + 0.01f, 1.0f);

    // Determine bounding box and optional inverse homography for 4-corner pin
    bool use_homography = false;
    double H[9] = {};
    int x_min = 0, x_max = cw - 1, y_min = 0, y_max = ch - 1;

    float cx = spec.dst_x + spec.dst_w * 0.5f;
    float cy = spec.dst_y + spec.dst_h * 0.5f;
    float half_w = spec.dst_w * 0.5f;
    float half_h = spec.dst_h * 0.5f;
    float rad = -spec.rotation_deg * 3.1415926535f / 180.0f;
    float cos_r = cosf(rad), sin_r = sinf(rad);

    if (fx.pin.enabled) {
        float scale_x = (fabsf(fx.pin.tr_x) <= 2.5f && fabsf(fx.pin.br_x) <= 2.5f) ? (float)cw : 1.0f;
        float scale_y = (fabsf(fx.pin.bl_y) <= 2.5f && fabsf(fx.pin.br_y) <= 2.5f) ? (float)ch : 1.0f;
        float px0 = fx.pin.tl_x * scale_x, py0 = fx.pin.tl_y * scale_y;
        float px1 = fx.pin.tr_x * scale_x, py1 = fx.pin.tr_y * scale_y;
        float px2 = fx.pin.br_x * scale_x, py2 = fx.pin.br_y * scale_y;
        float px3 = fx.pin.bl_x * scale_x, py3 = fx.pin.bl_y * scale_y;
        if (solve_homography_inv(px0, py0, px1, py1, px2, py2, px3, py3, H)) {
            use_homography = true;
            x_min = std::max(0, (int)floorf(std::min({ px0, px1, px2, px3 })) - 1);
            x_max = std::min(cw - 1, (int)ceilf(std::max({ px0, px1, px2, px3 })) + 1);
            y_min = std::max(0, (int)floorf(std::min({ py0, py1, py2, py3 })) - 1);
            y_max = std::min(ch - 1, (int)ceilf(std::max({ py0, py1, py2, py3 })) + 1);
        }
    }
    if (!use_homography) {
        float bound_r = fabsf(half_w * cos_r) + fabsf(half_h * sin_r) + 2.0f;
        float bound_b = fabsf(half_w * sin_r) + fabsf(half_h * cos_r) + 2.0f;
        x_min = std::max(0, (int)floorf(cx - bound_r));
        x_max = std::min(cw - 1, (int)ceilf(cx + bound_r));
        y_min = std::max(0, (int)floorf(cy - bound_b));
        y_max = std::min(ch - 1, (int)ceilf(cy + bound_b));
    }

    if (x_min > x_max || y_min > y_max) return true;
    const int bw = x_max - x_min + 1;
    const int bh = y_max - y_min + 1;

    // Extract spatial FX parameters from fx_chain
    int pix_step = spec.pixelate >= 2.0f ? (int)spec.pixelate : 1;
    float fisheye_amt = 0.0f;
    float pinch_amt = 0.0f, pinch_cx = 0.5f, pinch_cy = 0.5f, pinch_rad = 0.5f;
    int mirror_mode = 0; // 1=h, 2=v, 3=quad
    bool extra_chroma = false;
    float ec_r = 0.0f, ec_g = 1.0f, ec_b = 0.0f, ec_tol = 0.25f;
    std::string ec_mode;

    for (const auto& node : fx.chain) {
        if (node.kind == "pixelate") {
            int p = (int)std::max(node.radius, node.amount * 32.0f);
            if (p > pix_step) pix_step = p;
        } else if (node.kind == "fisheye") {
            fisheye_amt += node.amount;
        } else if (node.kind == "pinch_punch") {
            pinch_amt += node.amount;
            pinch_cx = node.center_x;
            pinch_cy = node.center_y;
            pinch_rad = std::clamp(node.radius > 1.0f ? (node.radius / 100.0f) : (node.radius > 0.05f ? node.radius : 0.45f), 0.08f, 1.0f);
        } else if (node.kind == "mirror") {
            if (node.mode == "vertical" || node.mode == "v") mirror_mode = 2;
            else if (node.mode == "quad") mirror_mode = 3;
            else mirror_mode = 1;
        } else if (node.kind == "chroma_key") {
            extra_chroma = true;
            ec_mode = node.mode;
            ec_tol = std::clamp(node.amount, 0.02f, 0.9f);
            ec_r = ((node.color_rgba >> 24) & 0xFFu) / 255.0f;
            ec_g = ((node.color_rgba >> 16) & 0xFFu) / 255.0f;
            ec_b = ((node.color_rgba >> 8)  & 0xFFu) / 255.0f;
        }
    }

    const float tr = ((spec.tint_rgb >> 16) & 0xFFu) / 255.0f;
    const float tg = ((spec.tint_rgb >> 8)  & 0xFFu) / 255.0f;
    const float tb = (spec.tint_rgb & 0xFFu) / 255.0f;
    const float t_str = std::clamp(spec.tint_strength, 0.0f, 1.0f);
    const float rad_corner = std::max(0.0f, spec.corner_radius);
    const float border_w = std::max(0.0f, spec.border_w);
    const uint8_t br_r = (uint8_t)((spec.border_rgba >> 24) & 0xFFu);
    const uint8_t br_g = (uint8_t)((spec.border_rgba >> 16) & 0xFFu);
    const uint8_t br_b = (uint8_t)((spec.border_rgba >> 8)  & 0xFFu);

    const bool need_post_buf = fx.has_post_buffer_fx() || (fx.mask.enabled && fx.mask.apply_to_fx_only);
    std::vector<uint8_t> fx_buf;
    std::vector<uint8_t> raw_buf;
    std::vector<float> mask_buf;
    if (need_post_buf) {
        fx_buf.assign((size_t)bw * (size_t)bh * 4u, 0);
        if (fx.mask.enabled && fx.mask.apply_to_fx_only) {
            raw_buf.assign((size_t)bw * (size_t)bh * 4u, 0);
            mask_buf.assign((size_t)bw * (size_t)bh, 0.0f);
        }
    }

    for (int py = y_min; py <= y_max; ++py) {
        float dy = (float)py + 0.5f - cy;
        for (int px = x_min; px <= x_max; ++px) {
            float nu = 0.0f, nv = 0.0f;
            float edge_dist = 1e6f;

            if (use_homography) {
                double px_d = (double)px + 0.5;
                double py_d = (double)py + 0.5;
                double w_d = H[6] * px_d + H[7] * py_d + H[8];
                if (w_d <= 1e-6) continue;
                nu = (float)((H[0] * px_d + H[1] * py_d + H[2]) / w_d);
                nv = (float)((H[3] * px_d + H[4] * py_d + H[5]) / w_d);
                if (nu < 0.0f || nu > 1.0f || nv < 0.0f || nv > 1.0f) continue;
            } else {
                float dx = (float)px + 0.5f - cx;
                float lx = dx * cos_r - dy * sin_r;
                float ly = dx * sin_r + dy * cos_r;
                if (fabsf(lx) > half_w || fabsf(ly) > half_h) continue;
                edge_dist = std::min(half_w - fabsf(lx), half_h - fabsf(ly));
                if (rad_corner > 0.5f) {
                    float qx = fabsf(lx) - (half_w - rad_corner);
                    float qy = fabsf(ly) - (half_h - rad_corner);
                    if (qx > 0.0f && qy > 0.0f) {
                        float d = sqrtf(qx * qx + qy * qy);
                        if (d > rad_corner + 0.5f) continue;
                        edge_dist = rad_corner - d;
                    }
                }
                nu = (lx + half_w) / spec.dst_w;
                nv = (ly + half_h) / spec.dst_h;
            }

            // Border stroke (if not homography)
            if (!use_homography && border_w > 0.5f && edge_dist >= 0.0f && edge_dist < border_w) {
                if (need_post_buf) {
                    size_t bi = ((size_t)(py - y_min) * (size_t)bw + (size_t)(px - x_min)) * 4u;
                    fx_buf[bi + 0] = br_r; fx_buf[bi + 1] = br_g; fx_buf[bi + 2] = br_b; fx_buf[bi + 3] = 255u;
                    if (!raw_buf.empty()) {
                        raw_buf[bi + 0] = br_r; raw_buf[bi + 1] = br_g; raw_buf[bi + 2] = br_b; raw_buf[bi + 3] = 255u;
                    }
                } else {
                    uint8_t* dp = target_rgba + ((size_t)py * (size_t)cw + (size_t)px) * 4u;
                    dp[0] = br_r; dp[1] = br_g; dp[2] = br_b; dp[3] = 255u;
                }
                continue;
            }

            float m_alpha = fx.mask.enabled ? eval_mask_alpha(fx.mask, nu, nv) : 1.0f;
            if (fx.mask.enabled && !fx.mask.apply_to_fx_only && m_alpha <= 0.002f) continue;

            // Spatial UV warps (mirror, fisheye, pinch/punch)
            float wu = nu, wv = nv;
            if (mirror_mode == 1 && wu > 0.5f) wu = 1.0f - wu;
            else if (mirror_mode == 2 && wv > 0.5f) wv = 1.0f - wv;
            else if (mirror_mode == 3) {
                if (wu > 0.5f) wu = 1.0f - wu;
                if (wv > 0.5f) wv = 1.0f - wv;
            }
            if (fabsf(fisheye_amt) > 0.01f) {
                float dx = wu * 2.0f - 1.0f;
                float dy_ = wv * 2.0f - 1.0f;
                float r2 = dx * dx + dy_ * dy_;
                float k = fisheye_amt * 0.55f;
                float factor = 1.0f + k * r2;
                wu = (dx * factor) * 0.5f + 0.5f;
                wv = (dy_ * factor) * 0.5f + 0.5f;
                if (wu < 0.0f || wu > 1.0f || wv < 0.0f || wv > 1.0f) continue;
            }
            if (fabsf(pinch_amt) > 0.01f) {
                float dx = wu - pinch_cx;
                float dy_ = wv - pinch_cy;
                float dist = sqrtf(dx * dx + dy_ * dy_);
                if (dist < pinch_rad && dist > 1e-5f) {
                    float pct = dist / pinch_rad;
                    float exp_p = pinch_amt > 0.0f ? (1.0f + pinch_amt * 1.4f) : (1.0f / (1.0f - pinch_amt * 1.4f));
                    float new_r = powf(pct, exp_p) * pinch_rad;
                    float sc = new_r / dist;
                    wu = std::clamp(pinch_cx + dx * sc, 0.0f, 1.0f);
                    wv = std::clamp(pinch_cy + dy_ * sc, 0.0f, 1.0f);
                }
            }

            float su = u0 + wu * (u1 - u0);
            float sv = v0 + wv * (v1 - v0);
            float fx_p = su * (float)(src_w - 1);
            float fy_p = sv * (float)(src_h - 1);
            if (pix_step > 1) {
                fx_p = (float)(((int)fx_p / pix_step) * pix_step);
                fy_p = (float)(((int)fy_p / pix_step) * pix_step);
            }

            float raw_r, raw_g, raw_b, raw_a;
            sample_rgba_bilinear(src_px, (int)src_w, (int)src_h, fx_p, fy_p, raw_r, raw_g, raw_b, raw_a);
            if (raw_a <= 0.002f) continue;

            float fr = raw_r, fg = raw_g, fb = raw_b, fa = raw_a;

            // Built-in Chroma / Luma Key
            if (spec.chroma_mode == 1) {
                float green_dom = fg - std::max(fr, fb);
                if (green_dom > spec.chroma_tol) continue;
            } else if (spec.chroma_mode == 2) {
                if (fr > 1.0f - spec.chroma_tol && fg > 1.0f - spec.chroma_tol && fb > 1.0f - spec.chroma_tol) continue;
            } else if (spec.chroma_mode == 3) {
                if (fr < spec.chroma_tol && fg < spec.chroma_tol && fb < spec.chroma_tol) continue;
            }

            // Extra FX-chain Chroma Key (supports custom hex color + smooth edge)
            if (extra_chroma) {
                if (ec_mode == "green") {
                    float gd = fg - std::max(fr, fb);
                    fa *= (1.0f - smoothstep_f(ec_tol * 0.7f, ec_tol * 1.15f, gd));
                } else if (ec_mode == "blue") {
                    float bd = fb - std::max(fr, fg);
                    fa *= (1.0f - smoothstep_f(ec_tol * 0.7f, ec_tol * 1.15f, bd));
                } else {
                    float dist = sqrtf((fr - ec_r)*(fr - ec_r) + (fg - ec_g)*(fg - ec_g) + (fb - ec_b)*(fb - ec_b));
                    fa *= smoothstep_f(ec_tol * 0.65f, ec_tol * 1.25f, dist);
                }
                if (fa <= 0.002f) continue;
            }

            // Base clip grading
            if (fabsf(spec.saturation - 1.0f) >= 0.01f) {
                float luma = 0.2126f * fr + 0.7152f * fg + 0.0722f * fb;
                fr = luma + (fr - luma) * spec.saturation;
                fg = luma + (fg - luma) * spec.saturation;
                fb = luma + (fb - luma) * spec.saturation;
            }
            fr = (fr - 0.5f) * spec.contrast + 0.5f + spec.brightness;
            fg = (fg - 0.5f) * spec.contrast + 0.5f + spec.brightness;
            fb = (fb - 0.5f) * spec.contrast + 0.5f + spec.brightness;

            if (spec.invert_cursed) {
                float luma = 0.299f * fr + 0.587f * fg + 0.114f * fb;
                float inv = std::clamp((1.0f - luma - 0.45f) * 3.2f + 0.5f, 0.0f, 1.0f);
                fr = fg = fb = inv;
            }
            if (t_str > 0.005f) {
                fr = fr * (1.0f - t_str) + (fr * tr * 1.35f) * t_str;
                fg = fg * (1.0f - t_str) + (fg * tg) * t_str;
                fb = fb * (1.0f - t_str) + (fb * tb) * t_str;
            }

            // 4-Way Color Wheels + Curves + .cube 3D LUT
            apply_color_wheels(fr, fg, fb, fx.wheels);
            apply_color_curves(fr, fg, fb, fx.curves);
            if (fx.lut && fx.lut_strength > 0.005f) {
                apply_cube_lut(*fx.lut, fr, fg, fb, fx.lut_strength);
            }

            if (fx.mask.enabled && !fx.mask.apply_to_fx_only) {
                fa *= m_alpha;
            }

            uint8_t r8 = (uint8_t)(std::clamp(fr, 0.0f, 1.0f) * 255.0f + 0.5f);
            uint8_t g8 = (uint8_t)(std::clamp(fg, 0.0f, 1.0f) * 255.0f + 0.5f);
            uint8_t b8 = (uint8_t)(std::clamp(fb, 0.0f, 1.0f) * 255.0f + 0.5f);
            uint8_t a8 = (uint8_t)(std::clamp(fa, 0.0f, 1.0f) * 255.0f + 0.5f);

            if (need_post_buf) {
                size_t bi = ((size_t)(py - y_min) * (size_t)bw + (size_t)(px - x_min));
                fx_buf[bi * 4 + 0] = r8; fx_buf[bi * 4 + 1] = g8; fx_buf[bi * 4 + 2] = b8; fx_buf[bi * 4 + 3] = a8;
                if (!raw_buf.empty()) {
                    raw_buf[bi * 4 + 0] = (uint8_t)(std::clamp(raw_r, 0.0f, 1.0f) * 255.0f + 0.5f);
                    raw_buf[bi * 4 + 1] = (uint8_t)(std::clamp(raw_g, 0.0f, 1.0f) * 255.0f + 0.5f);
                    raw_buf[bi * 4 + 2] = (uint8_t)(std::clamp(raw_b, 0.0f, 1.0f) * 255.0f + 0.5f);
                    raw_buf[bi * 4 + 3] = (uint8_t)(std::clamp(raw_a, 0.0f, 1.0f) * 255.0f + 0.5f);
                    mask_buf[bi] = m_alpha;
                }
            } else {
                uint32_t eff_a = (uint32_t)((a8 * std::clamp(spec.opacity, 0.0f, 1.0f)) + 0.5f);
                if (eff_a == 0) continue;
                uint8_t* dp = target_rgba + ((size_t)py * (size_t)cw + (size_t)px) * 4u;
                uint8_t br = blend_ch(dp[0], r8, spec.blend_mode);
                uint8_t bg = blend_ch(dp[1], g8, spec.blend_mode);
                uint8_t bb = blend_ch(dp[2], b8, spec.blend_mode);
                if (eff_a >= 255u && spec.blend_mode == 0) {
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
    }

    if (need_post_buf) {
        if (fx.has_post_buffer_fx()) {
            apply_post_buffer_video_fx(fx_buf, bw, bh, fx.chain, fx_seed);
        }
        const float op = std::clamp(spec.opacity, 0.0f, 1.0f);
        for (int ly = 0; ly < bh; ++ly) {
            uint8_t* dst_row = target_rgba + (size_t)(y_min + ly) * (size_t)cw * 4u;
            for (int lx = 0; lx < bw; ++lx) {
                size_t bi = (size_t)ly * (size_t)bw + (size_t)lx;
                uint8_t r8 = fx_buf[bi * 4 + 0];
                uint8_t g8 = fx_buf[bi * 4 + 1];
                uint8_t b8 = fx_buf[bi * 4 + 2];
                uint8_t a8 = fx_buf[bi * 4 + 3];
                if (!raw_buf.empty()) {
                    float m = mask_buf[bi];
                    float inv_m = 1.0f - m;
                    r8 = (uint8_t)(raw_buf[bi * 4 + 0] * inv_m + r8 * m + 0.5f);
                    g8 = (uint8_t)(raw_buf[bi * 4 + 1] * inv_m + g8 * m + 0.5f);
                    b8 = (uint8_t)(raw_buf[bi * 4 + 2] * inv_m + b8 * m + 0.5f);
                    a8 = (uint8_t)(raw_buf[bi * 4 + 3] * inv_m + a8 * m + 0.5f);
                }
                uint32_t eff_a = (uint32_t)((a8 * op) + 0.5f);
                if (eff_a == 0) continue;
                uint8_t* dp = dst_row + (size_t)(x_min + lx) * 4u;
                uint8_t br = blend_ch(dp[0], r8, spec.blend_mode);
                uint8_t bg = blend_ch(dp[1], g8, spec.blend_mode);
                uint8_t bb = blend_ch(dp[2], b8, spec.blend_mode);
                if (eff_a >= 255u && spec.blend_mode == 0) {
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
    }
    return true;
}

extern "C" uint32_t clippa_native_draw_media_layer_ex(
    const uint8_t* path_utf8, uint64_t path_len,
    uint32_t is_image,
    const ClippaLayerDrawC* spec,
    const uint8_t* fx_json, uint64_t fx_len
) {
    if (!fx_json || fx_len == 0) {
        return clippa_native_draw_media_layer(path_utf8, path_len, is_image, spec);
    }
    ParsedLayerFx fx;
    parse_layer_fx_json(fx_json, fx_len, fx);
    if (!fx.any_active()) {
        return clippa_native_draw_media_layer(path_utf8, path_len, is_image, spec);
    }
    if (g_ctx.canvas_w == 0 || g_ctx.canvas_h == 0) return 0;
    return render_layer_into_rgba(
        g_ctx.canvas_rgba.data(), (int)g_ctx.canvas_w, (int)g_ctx.canvas_h,
        path_utf8, path_len, is_image, spec, fx
    ) ? 1u : 0u;
}

static inline void composite_over_pixel(uint8_t* dp, float sr, float sg, float sb, float sa) {
    uint32_t ea = (uint32_t)(std::clamp(sa, 0.0f, 1.0f) * 255.0f + 0.5f);
    if (ea == 0) return;
    uint8_t r8 = (uint8_t)(std::clamp(sr, 0.0f, 1.0f) * 255.0f + 0.5f);
    uint8_t g8 = (uint8_t)(std::clamp(sg, 0.0f, 1.0f) * 255.0f + 0.5f);
    uint8_t b8 = (uint8_t)(std::clamp(sb, 0.0f, 1.0f) * 255.0f + 0.5f);
    if (ea >= 255u) {
        dp[0] = r8; dp[1] = g8; dp[2] = b8; dp[3] = 255u;
    } else {
        uint32_t inv = 255u - ea;
        dp[0] = (uint8_t)((r8 * ea + dp[0] * inv) / 255u);
        dp[1] = (uint8_t)((g8 * ea + dp[1] * inv) / 255u);
        dp[2] = (uint8_t)((b8 * ea + dp[2] * inv) / 255u);
        dp[3] = (uint8_t)std::min<uint32_t>(255u, dp[3] + ea);
    }
}

extern "C" uint32_t clippa_native_draw_transition_layer(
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
) {
    if (g_ctx.canvas_w == 0 || g_ctx.canvas_h == 0) return 0;
    const int cw = (int)g_ctx.canvas_w;
    const int ch = (int)g_ctx.canvas_h;
    const float p = std::clamp(progress, 0.0f, 1.0f);

    // Parse transition descriptor `{ kind, params: { direction, angle_deg, feather, border_width, border_color, flash_color, intensity, shape, reverse } }`
    std::string kind = "cross_dissolve";
    std::string direction = "left";
    float angle_deg = 0.0f;
    bool has_explicit_angle = false;
    float feather = 0.05f;
    float border_w = 0.0f;
    uint32_t border_rgba = 0xFFFFFFFFu;
    uint32_t flash_rgba = 0xFFFFFFFFu;
    float intensity = 0.65f;
    std::string shape = "circle";
    bool reverse = false;

    if (transition_json && transition_len > 0) {
        JsonVal tj;
        if (parse_json_bytes(transition_json, transition_len, tj) && tj.is_object()) {
            kind = ascii_lower(tj.get("kind").as_str("cross_dissolve"));
            const JsonVal& pr = tj.has("params") && tj.get("params").is_object() ? tj.get("params") : tj;
            direction = ascii_lower(pr.get("direction").as_str("left"));
            if (pr.has("angle_deg")) {
                angle_deg = pr.get("angle_deg").as_f32(0.0f);
                if (fabsf(angle_deg) > 0.01f) has_explicit_angle = true;
            }
            feather = std::clamp(pr.get("feather").as_f32(0.05f), 0.0f, 0.5f);
            border_w = std::max(0.0f, pr.get("border_width").as_f32(0.0f));
            border_rgba = parse_hex_rgba_str(pr.get("border_color").as_str("#FFFFFF"), 0xFFFFFFFFu);
            flash_rgba = parse_hex_rgba_str(pr.get("flash_color").as_str("#FFFFFF"), 0xFFFFFFFFu);
            intensity = std::clamp(pr.get("intensity").as_f32(0.65f), 0.05f, 3.0f);
            shape = ascii_lower(pr.get("shape").as_str("circle"));
            reverse = pr.get("reverse").as_bool(false);
        }
    }

    const size_t nbytes = (size_t)cw * (size_t)ch * 4u;
    std::vector<uint8_t> buf_out(nbytes, 0);
    std::vector<uint8_t> buf_in(nbytes, 0);

    if (out_path && out_path_len > 0 && out_spec) {
        ParsedLayerFx ofx;
        parse_layer_fx_json(out_fx_json, out_fx_len, ofx);
        render_layer_into_rgba(buf_out.data(), cw, ch, out_path, out_path_len, out_is_image, out_spec, ofx);
    }
    if (in_path && in_path_len > 0 && in_spec) {
        ParsedLayerFx ifx;
        parse_layer_fx_json(in_fx_json, in_fx_len, ifx);
        render_layer_into_rgba(buf_in.data(), cw, ch, in_path, in_path_len, in_is_image, in_spec, ifx);
    }

    // Resolve unit direction vector (dx, dy)
    float dir_x = -1.0f, dir_y = 0.0f;
    if (has_explicit_angle) {
        float rad = angle_deg * 3.1415926535f / 180.0f;
        dir_x = cosf(rad); dir_y = sinf(rad);
    } else if (direction == "right") {
        dir_x = 1.0f; dir_y = 0.0f;
    } else if (direction == "up" || direction == "top") {
        dir_x = 0.0f; dir_y = -1.0f;
    } else if (direction == "down" || direction == "bottom") {
        dir_x = 0.0f; dir_y = 1.0f;
    } else {
        dir_x = -1.0f; dir_y = 0.0f;
    }
    if (reverse) { dir_x = -dir_x; dir_y = -dir_y; }

    const float bd_r = ((border_rgba >> 24) & 0xFFu) / 255.0f;
    const float bd_g = ((border_rgba >> 16) & 0xFFu) / 255.0f;
    const float bd_b = ((border_rgba >> 8)  & 0xFFu) / 255.0f;
    const float bd_a = (border_rgba & 0xFFu) / 255.0f;
    const float fl_r = ((flash_rgba >> 24) & 0xFFu) / 255.0f;
    const float fl_g = ((flash_rgba >> 16) & 0xFFu) / 255.0f;
    const float fl_b = ((flash_rgba >> 8)  & 0xFFu) / 255.0f;
    const float border_norm = border_w / (float)std::max(cw, ch);
    const float inv_w = 1.0f / (float)cw;
    const float inv_h = 1.0f / (float)ch;
    const float aspect = (float)cw / (float)ch;

    // Helpers for sampling buf_out / buf_in cleanly with zero outside bounds
    auto fetch_px = [&](const std::vector<uint8_t>& b, int x, int y, float& r, float& g, float& bl, float& a) {
        if (x < 0 || x >= cw || y < 0 || y >= ch) { r = g = bl = a = 0.0f; return; }
        const uint8_t* ptr = b.data() + ((size_t)y * (size_t)cw + (size_t)x) * 4u;
        r = ptr[0] / 255.0f; g = ptr[1] / 255.0f; bl = ptr[2] / 255.0f; a = ptr[3] / 255.0f;
    };

    // Motion/Blur transitions (whip_pan, zoom_blur) operate cleanly on spatial samples
    if (kind == "push" || kind == "slide" || kind == "whip_pan") {
        float ep = (kind == "whip_pan") ? (p < 0.5f ? 4.0f*p*p*p : 1.0f - powf(-2.0f*p + 2.0f, 3.0f) * 0.5f) : p;
        float shift_x = dir_x * ep * (float)cw;
        float shift_y = dir_y * ep * (float)ch;
        float blur_len = (kind == "whip_pan") ? sinf(p * 3.1415926535f) * 46.0f * intensity : 0.0f;
        int taps = blur_len >= 1.5f ? 9 : 1;

        for (int y = 0; y < ch; ++y) {
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
            for (int x = 0; x < cw; ++x) {
                float acc_r = 0, acc_g = 0, acc_b = 0, acc_a = 0;
                for (int t = 0; t < taps; ++t) {
                    float tk = taps == 1 ? 0.0f : (((float)t / (float)(taps - 1)) - 0.5f);
                    float bx = (float)x + dir_x * blur_len * tk;
                    float by = (float)y + dir_y * blur_len * tk;

                    float r = 0, g = 0, bl = 0, a = 0;
                    if (kind == "slide") {
                        // Incoming slides over stationary outgoing
                        int ix = (int)roundf(bx - dir_x * (ep - 1.0f) * (float)cw);
                        int iy = (int)roundf(by - dir_y * (ep - 1.0f) * (float)ch);
                        if (ix >= 0 && ix < cw && iy >= 0 && iy < ch) {
                            fetch_px(buf_in, ix, iy, r, g, bl, a);
                            if (a < 0.999f) {
                                float or_, og, ob, oa;
                                fetch_px(buf_out, (int)roundf(bx), (int)roundf(by), or_, og, ob, oa);
                                r = r * a + or_ * (1.0f - a);
                                g = g * a + og * (1.0f - a);
                                bl = bl * a + ob * (1.0f - a);
                                a = std::min(1.0f, a + oa * (1.0f - a));
                            }
                        } else {
                            fetch_px(buf_out, (int)roundf(bx), (int)roundf(by), r, g, bl, a);
                        }
                    } else {
                        // Push / Whip Pan: both frames move seamlessly edge-to-edge
                        int ox = (int)roundf(bx - shift_x);
                        int oy = (int)roundf(by - shift_y);
                        if (ox >= 0 && ox < cw && oy >= 0 && oy < ch) {
                            fetch_px(buf_out, ox, oy, r, g, bl, a);
                        } else {
                            int ix = (int)roundf(bx - shift_x + dir_x * (float)cw);
                            int iy = (int)roundf(by - shift_y + dir_y * (float)ch);
                            fetch_px(buf_in, ix, iy, r, g, bl, a);
                        }
                    }
                    acc_r += r; acc_g += g; acc_b += bl; acc_a += a;
                }
                float inv_t = 1.0f / (float)taps;
                composite_over_pixel(dst_row + (size_t)x * 4u, acc_r * inv_t, acc_g * inv_t, acc_b * inv_t, acc_a * inv_t);
            }
        }
        return 1;
    }

    if (kind == "zoom_blur") {
        float peak = sinf(p * 3.1415926535f);
        float z_str = 0.35f * intensity;
        float sc_out = reverse ? (1.0f / (1.0f + p * z_str * 1.4f)) : (1.0f + p * z_str * 1.4f);
        float sc_in  = reverse ? (1.0f + (1.0f - p) * z_str * 1.4f) : (1.0f / (1.0f + (1.0f - p) * z_str * 1.4f));
        float blur_amt = peak * 0.22f * intensity;
        float mix_in = smoothstep_f(0.32f, 0.68f, p);
        constexpr int kTaps = 7;
        float cx = cw * 0.5f, cy = ch * 0.5f;

        for (int y = 0; y < ch; ++y) {
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
            float vy = (float)y - cy;
            for (int x = 0; x < cw; ++x) {
                float vx = (float)x - cx;
                float or_ = 0, og = 0, ob = 0, oa = 0;
                float ir = 0, ig = 0, ib = 0, ia = 0;
                for (int t = 0; t < kTaps; ++t) {
                    float k = ((float)t / (float)(kTaps - 1) - 0.5f) * blur_amt;
                    float s1 = (1.0f / sc_out) * (1.0f - k);
                    float s2 = (1.0f / sc_in) * (1.0f - k);
                    float r1, g1, b1, a1, r2, g2, b2, a2;
                    sample_rgba_bilinear(buf_out.data(), cw, ch, cx + vx * s1, cy + vy * s1, r1, g1, b1, a1);
                    sample_rgba_bilinear(buf_in.data(),  cw, ch, cx + vx * s2, cy + vy * s2, r2, g2, b2, a2);
                    or_ += r1; og += g1; ob += b1; oa += a1;
                    ir += r2; ig += g2; ib += b2; ia += a2;
                }
                float inv_t = 1.0f / (float)kTaps;
                float r = (or_ * (1.0f - mix_in) + ir * mix_in) * inv_t;
                float g = (og  * (1.0f - mix_in) + ig * mix_in) * inv_t;
                float b = (ob  * (1.0f - mix_in) + ib * mix_in) * inv_t;
                float a = (oa  * (1.0f - mix_in) + ia * mix_in) * inv_t;
                composite_over_pixel(dst_row + (size_t)x * 4u, r, g, b, a);
            }
        }
        return 1;
    }

    if (kind == "split") {
        bool vert = (direction == "up" || direction == "down" || direction == "vertical" || fabsf(dir_y) > 0.707f);
        for (int y = 0; y < ch; ++y) {
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
            for (int x = 0; x < cw; ++x) {
                float r = 0, g = 0, bl = 0, a = 0;
                if (!vert) {
                    int shift = (int)roundf(p * (float)cw * 0.5f);
                    int mid = cw / 2;
                    if (x < mid - shift) fetch_px(buf_out, x + shift, y, r, g, bl, a);
                    else if (x >= mid + shift) fetch_px(buf_out, x - shift, y, r, g, bl, a);
                    else fetch_px(buf_in, x, y, r, g, bl, a);
                } else {
                    int shift = (int)roundf(p * (float)ch * 0.5f);
                    int mid = ch / 2;
                    if (y < mid - shift) fetch_px(buf_out, x, y + shift, r, g, bl, a);
                    else if (y >= mid + shift) fetch_px(buf_out, x, y - shift, r, g, bl, a);
                    else fetch_px(buf_in, x, y, r, g, bl, a);
                }
                composite_over_pixel(dst_row + (size_t)x * 4u, r, g, bl, a);
            }
        }
        return 1;
    }

    if (kind == "glitch") {
        float peak = sinf(p * 3.1415926535f);
        int max_shift = std::max(2, (int)(peak * intensity * (float)cw * 0.16f));
        int rgb_split = std::max(1, (int)(peak * intensity * 18.0f));
        int band_h = std::max(4, ch / 28);
        uint32_t seed = (uint32_t)(p * 1000.0f) ^ 0x9E3779B9u;
        for (int y = 0; y < ch; ++y) {
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
            uint32_t band = (uint32_t)(y / band_h);
            uint32_t h = (band * 374761393u) ^ (seed * 668265263u);
            h = (h ^ (h >> 13)) * 1274126177u;
            float pick = (float)(h & 0xFFFFu) / 65535.0f;
            bool use_in = (pick < p);
            const auto& src = use_in ? buf_in : buf_out;
            int shift = ((h & 15u) < 7u) ? (int)((h % (uint32_t)(2 * max_shift + 1)) - max_shift) : 0;
            for (int x = 0; x < cw; ++x) {
                int xr = std::clamp(x + shift + rgb_split, 0, cw - 1);
                int xg = std::clamp(x + shift, 0, cw - 1);
                int xb = std::clamp(x + shift - rgb_split, 0, cw - 1);
                float r = src[((size_t)y * (size_t)cw + (size_t)xr) * 4u + 0] / 255.0f;
                float g = src[((size_t)y * (size_t)cw + (size_t)xg) * 4u + 1] / 255.0f;
                float b = src[((size_t)y * (size_t)cw + (size_t)xb) * 4u + 2] / 255.0f;
                float a = src[((size_t)y * (size_t)cw + (size_t)xg) * 4u + 3] / 255.0f;
                composite_over_pixel(dst_row + (size_t)x * 4u, r, g, b, a);
            }
        }
        return 1;
    }

    if (kind == "page_peel") {
        // 2.5D corner page curl sweeping diagonally across frame
        float ang = has_explicit_angle ? (angle_deg * 3.1415926535f / 180.0f) : (-2.3561945f); // bottom-right -> top-left
        if (reverse) ang += 3.1415926535f;
        float nx_d = cosf(ang), ny_d = sinf(ang);
        // Project corners to find sweep range
        float proj_min = std::min({ 0.0f, nx_d, ny_d, nx_d + ny_d });
        float proj_max = std::max({ 0.0f, nx_d, ny_d, nx_d + ny_d });
        float curl_r = std::clamp(0.11f * intensity, 0.04f, 0.24f);
        float fold_pos = proj_min + p * (proj_max - proj_min + curl_r * 1.4f) - curl_r * 0.2f;

        for (int y = 0; y < ch; ++y) {
            uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
            float v = ((float)y + 0.5f) * inv_h;
            for (int x = 0; x < cw; ++x) {
                float u = ((float)x + 0.5f) * inv_w;
                float proj = u * nx_d + v * ny_d;
                float d = proj - fold_pos; // <0 behind fold (incoming), >=0 ahead of fold

                float r = 0, g = 0, b = 0, a = 0;
                if (d < 0.0f) {
                    // Incoming revealed with subtle drop shadow near fold
                    fetch_px(buf_in, x, y, r, g, b, a);
                    float sh = smoothstep_f(-curl_r * 0.9f, 0.0f, d) * 0.42f;
                    r *= (1.0f - sh); g *= (1.0f - sh); b *= (1.0f - sh);
                } else if (d < curl_r) {
                    // Curled backside of outgoing page
                    float ref_u = u - 2.0f * d * nx_d;
                    float ref_v = v - 2.0f * d * ny_d;
                    if (ref_u >= 0.0f && ref_u <= 1.0f && ref_v >= 0.0f && ref_v <= 1.0f) {
                        sample_rgba_bilinear(buf_out.data(), cw, ch, ref_u * (cw - 1), ref_v * (ch - 1), r, g, b, a);
                        float cyl = sinf((d / curl_r) * 3.1415926535f);
                        float shade = 0.68f + 0.30f * cyl;
                        float spec_hi = powf(std::max(0.0f, cyl), 4.0f) * 0.28f;
                        r = std::min(1.0f, r * shade + spec_hi);
                        g = std::min(1.0f, g * shade + spec_hi);
                        b = std::min(1.0f, b * shade + spec_hi);
                    } else {
                        fetch_px(buf_out, x, y, r, g, b, a);
                    }
                } else {
                    fetch_px(buf_out, x, y, r, g, b, a);
                }
                composite_over_pixel(dst_row + (size_t)x * 4u, r, g, b, a);
            }
        }
        return 1;
    }

    // Dissolves, Dips, Flash, and Geometric Wipes (per-pixel unified loop)
    const bool is_additive = (kind == "additive_dissolve");
    const bool is_film     = (kind == "film_dissolve");
    const bool is_dip_blk  = (kind == "dip_black");
    const bool is_dip_wht  = (kind == "dip_white");
    const bool is_flash    = (kind == "flash");
    const bool is_lin_wipe = (kind == "linear_wipe");
    const bool is_clk_wipe = (kind == "clock_wipe");
    const bool is_barn     = (kind == "barn_door");
    const bool is_iris     = (kind == "iris");

    float wipe_rad = has_explicit_angle ? (angle_deg * 3.1415926535f / 180.0f)
        : (direction == "right" ? 0.0f : (direction == "down" ? 1.5707963f : (direction == "up" ? -1.5707963f : 3.1415926535f)));
    if (reverse && is_lin_wipe) wipe_rad += 3.1415926535f;
    float w_cos = cosf(wipe_rad), w_sin = sinf(wipe_rad);
    float w_span = fabsf(w_cos) + fabsf(w_sin);
    bool barn_vert = (direction == "up" || direction == "down" || direction == "vertical" || fabsf(dir_y) > 0.707f);
    float max_iris_r = sqrtf(0.25f * aspect * aspect + 0.25f);
    float flash_amt = is_flash ? (powf(sinf(p * 3.1415926535f), 1.4f) * std::clamp(intensity * 1.45f, 0.2f, 2.0f)) : 0.0f;

    for (int y = 0; y < ch; ++y) {
        uint8_t* dst_row = g_ctx.canvas_rgba.data() + (size_t)y * (size_t)cw * 4u;
        float ny = ((float)y + 0.5f) * inv_h;
        for (int x = 0; x < cw; ++x) {
            float nx = ((float)x + 0.5f) * inv_w;
            const uint8_t* po = buf_out.data() + ((size_t)y * (size_t)cw + (size_t)x) * 4u;
            const uint8_t* pi = buf_in.data()  + ((size_t)y * (size_t)cw + (size_t)x) * 4u;
            float or_ = po[0] / 255.0f, og = po[1] / 255.0f, ob = po[2] / 255.0f, oa = po[3] / 255.0f;
            float ir  = pi[0] / 255.0f, ig = pi[1] / 255.0f, ib = pi[2] / 255.0f, ia = pi[3] / 255.0f;

            float r = 0, g = 0, b = 0, a = 0;
            if (is_additive) {
                float wo = std::min(1.0f, 2.0f * (1.0f - p));
                float wi = std::min(1.0f, 2.0f * p);
                r = std::min(1.0f, or_ * wo + ir * wi);
                g = std::min(1.0f, og  * wo + ig * wi);
                b = std::min(1.0f, ob  * wo + ib * wi);
                a = std::min(1.0f, oa * (1.0f - p) + ia * p);
            } else if (is_film) {
                float fp = p * p * (3.0f - 2.0f * p);
                auto lin = [](float v) { return powf(std::max(0.0f, v), 2.2f); };
                auto enc = [](float v) { return powf(std::clamp(v, 0.0f, 1.0f), 1.0f / 2.2f); };
                r = enc(lin(or_) * (1.0f - fp) + lin(ir) * fp);
                g = enc(lin(og)  * (1.0f - fp) + lin(ig) * fp);
                b = enc(lin(ob)  * (1.0f - fp) + lin(ib) * fp);
                a = oa * (1.0f - fp) + ia * fp;
            } else if (is_dip_blk) {
                if (p < 0.5f) {
                    float k = 1.0f - p * 2.0f;
                    r = or_ * k; g = og * k; b = ob * k; a = oa;
                } else {
                    float k = (p - 0.5f) * 2.0f;
                    r = ir * k; g = ig * k; b = ib * k; a = ia;
                }
            } else if (is_dip_wht) {
                if (p < 0.5f) {
                    float k = p * 2.0f;
                    r = or_ + (1.0f - or_) * k; g = og + (1.0f - og) * k; b = ob + (1.0f - ob) * k; a = oa;
                } else {
                    float k = (1.0f - p) * 2.0f;
                    r = ir + (1.0f - ir) * k; g = ig + (1.0f - ig) * k; b = ib + (1.0f - ib) * k; a = ia;
                }
            } else if (is_flash) {
                r = or_ * (1.0f - p) + ir * p;
                g = og  * (1.0f - p) + ig * p;
                b = ob  * (1.0f - p) + ib * p;
                a = oa  * (1.0f - p) + ia * p;
                float fl = std::clamp(flash_amt, 0.0f, 1.0f);
                r = std::min(1.0f, r + fl_r * flash_amt * 0.75f + (fl_r - r) * fl * 0.55f);
                g = std::min(1.0f, g + fl_g * flash_amt * 0.75f + (fl_g - g) * fl * 0.55f);
                b = std::min(1.0f, b + fl_b * flash_amt * 0.75f + (fl_b - b) * fl * 0.55f);
            } else if (is_lin_wipe || is_clk_wipe || is_barn || is_iris) {
                float coord = 0.0f;
                if (is_lin_wipe) {
                    float proj = ((nx - 0.5f) * w_cos + (ny - 0.5f) * w_sin) / std::max(0.01f, w_span) + 0.5f;
                    coord = proj;
                } else if (is_clk_wipe) {
                    float a_rad = atan2f(nx - 0.5f, -(ny - 0.5f)); // 0 at 12 o'clock, clockwise
                    float norm = a_rad / 6.283185307f;
                    if (norm < 0.0f) norm += 1.0f;
                    coord = reverse ? (1.0f - norm) : norm;
                } else if (is_barn) {
                    float d = barn_vert ? fabsf(ny - 0.5f) * 2.0f : fabsf(nx - 0.5f) * 2.0f;
                    coord = reverse ? (1.0f - d) : d;
                } else { // iris
                    float d = 0.0f;
                    if (shape == "rect" || shape == "rectangle" || shape == "square") {
                        d = std::max(fabsf(nx - 0.5f) * 2.0f, fabsf(ny - 0.5f) * 2.0f);
                    } else if (shape == "diamond") {
                        d = fabsf(nx - 0.5f) + fabsf(ny - 0.5f);
                    } else {
                        float dx = (nx - 0.5f) * aspect;
                        float dy = (ny - 0.5f);
                        d = sqrtf(dx * dx + dy * dy) / std::max(0.01f, max_iris_r);
                    }
                    coord = reverse ? (1.0f - d) : d;
                }

                float f = std::max(0.0005f, feather);
                float edge = p * (1.0f + 2.0f * f) - f;
                float m = 1.0f - smoothstep_f(edge - f, edge + f, coord); // 1 = in, 0 = out
                r = or_ * (1.0f - m) + ir * m;
                g = og  * (1.0f - m) + ig * m;
                b = ob  * (1.0f - m) + ib * m;
                a = oa  * (1.0f - m) + ia * m;

                if (border_norm > 0.0005f && p > 0.005f && p < 0.995f) {
                    float bdist = fabsf(coord - edge);
                    if (bdist < border_norm) {
                        float ba = bd_a * (1.0f - bdist / border_norm);
                        r = r * (1.0f - ba) + bd_r * ba;
                        g = g * (1.0f - ba) + bd_g * ba;
                        b = b * (1.0f - ba) + bd_b * ba;
                        a = std::max(a, ba);
                    }
                }
            } else {
                // Default: cross_dissolve
                r = or_ * (1.0f - p) + ir * p;
                g = og  * (1.0f - p) + ig * p;
                b = ob  * (1.0f - p) + ib * p;
                a = oa  * (1.0f - p) + ia * p;
            }
            composite_over_pixel(dst_row + (size_t)x * 4u, r, g, b, a);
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
    bool audio_only = false;
    std::wstring filter_script_path;

    void close(bool kill) {
        if (hStdin) { CloseHandle(hStdin); hStdin = nullptr; }
        if (hProc) {
            if (kill) TerminateProcess(hProc, 1);
            else WaitForSingleObject(hProc, 180000);
            CloseHandle(hProc);
            hProc = nullptr;
        }
        if (!filter_script_path.empty()) {
            DeleteFileW(filter_script_path.c_str());
            filter_script_path.clear();
        }
        audio_only = false;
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
    g_export.audio_only = false;
    return 1;
}

// -----------------------------------------------------------------------------
// 7B. Phase 0 Real Multi-Track FFmpeg Audio Mixer + Sidechain Ducking + Stem Export
// -----------------------------------------------------------------------------

static std::string fmt_f(double v, int prec = 4) {
    char buf[64];
    snprintf(buf, sizeof(buf), "%.*f", prec, v);
    return std::string(buf);
}

static double db_to_lin(double db) {
    return pow(10.0, db / 20.0);
}

static std::string json_opt_str(const JsonVal& v) {
    if (v.kind == JsonVal::String) return v.str;
    if (v.kind == JsonVal::Object && v.has("Some")) return v.get("Some").as_str("");
    return "";
}

static void append_atempo_stages(std::vector<std::string>& filters, double factor) {
    double rem = std::clamp(factor, 0.0625, 16.0);
    while (rem < 0.5) {
        filters.push_back("atempo=0.5");
        rem /= 0.5;
    }
    while (rem > 2.0) {
        filters.push_back("atempo=2.0");
        rem /= 2.0;
    }
    if (fabs(rem - 1.0) > 0.002) {
        filters.push_back("atempo=" + fmt_f(rem, 5));
    }
}

static const char* map_afade_curve(const std::string& curve) {
    std::string c = ascii_lower(curve);
    if (c == "equal_power" || c == "equal_power_in" || c == "equal_power_out") return "qsin";
    if (c == "smooth") return "hsin";
    if (c == "fast")   return "log";
    if (c == "slow")   return "exp";
    if (c == "sharp")  return "cub";
    return "tri";
}

static void append_eq_and_audio_fx_filters(
    std::vector<std::string>& filters,
    bool eq_enabled,
    const JsonVal& eq_bands,
    const JsonVal& audio_fx
) {
    // 1. 8-Band Parametric EQ
    if (eq_enabled && eq_bands.is_array()) {
        for (const auto& b : eq_bands.arr) {
            if (!b.is_object() || !b.get("enabled").as_bool(true)) continue;
            std::string ft = ascii_lower(b.has("filter_type") ? b.get("filter_type").as_str("bell") : b.get("kind").as_str("bell"));
            double freq = std::clamp(b.get("freq_hz").as_num(1000.0), 20.0, 20000.0);
            double gain = std::clamp(b.get("gain_db").as_num(0.0), -24.0, 24.0);
            double q    = std::clamp(b.get("q").as_num(1.0), 0.1, 18.0);

            if (ft == "high_pass" || ft == "highpass" || ft == "hp") {
                filters.push_back("highpass=f=" + fmt_f(freq, 1) + ":p=2");
            } else if (ft == "low_pass" || ft == "lowpass" || ft == "lp") {
                filters.push_back("lowpass=f=" + fmt_f(freq, 1) + ":p=2");
            } else if (ft == "low_shelf" || ft == "lowshelf" || ft == "ls") {
                if (fabs(gain) > 0.05) {
                    filters.push_back("lowshelf=f=" + fmt_f(freq, 1) + ":g=" + fmt_f(gain, 2) + ":t=q:w=" + fmt_f(q, 2));
                }
            } else if (ft == "high_shelf" || ft == "highshelf" || ft == "hs") {
                if (fabs(gain) > 0.05) {
                    filters.push_back("highshelf=f=" + fmt_f(freq, 1) + ":g=" + fmt_f(gain, 2) + ":t=q:w=" + fmt_f(q, 2));
                }
            } else if (ft == "notch" || ft == "bandreject") {
                filters.push_back("bandreject=f=" + fmt_f(freq, 1) + ":t=q:w=" + fmt_f(q, 2));
            } else {
                if (fabs(gain) > 0.05) {
                    filters.push_back("equalizer=f=" + fmt_f(freq, 1) + ":t=q:w=" + fmt_f(q, 2) + ":g=" + fmt_f(gain, 2));
                }
            }
        }
    }

    // 2. Non-destructive Audio FX Chain (`AudioFxNode[]`)
    if (audio_fx.is_array()) {
        for (const auto& fx : audio_fx.arr) {
            if (!fx.is_object() || !fx.get("enabled").as_bool(true)) continue;
            double wet = std::clamp(fx.get("wet").as_num(1.0), 0.0, 1.0);
            if (wet <= 0.005) continue;
            std::string k = ascii_lower(fx.get("kind").as_str(""));

            if (k == "compressor") {
                double th = std::clamp(db_to_lin(fx.get("threshold_db").as_num(-18.0)), 0.001, 1.0);
                double rt = std::clamp(fx.get("ratio").as_num(4.0), 1.0, 20.0);
                double at = std::clamp(fx.get("attack_ms").as_num(10.0), 0.05, 2000.0);
                double rl = std::clamp(fx.get("release_ms").as_num(120.0), 1.0, 9000.0);
                double mk = std::clamp(db_to_lin(fx.get("makeup_db").as_num(0.0)), 1.0, 64.0);
                filters.push_back(
                    "acompressor=threshold=" + fmt_f(th, 5) + ":ratio=" + fmt_f(rt, 2) +
                    ":attack=" + fmt_f(at, 2) + ":release=" + fmt_f(rl, 2) + ":makeup=" + fmt_f(mk, 4)
                );
            } else if (k == "gate") {
                double th = std::clamp(db_to_lin(fx.get("threshold_db").as_num(-42.0)), 0.0001, 1.0);
                double rg = std::clamp(db_to_lin(fx.get("range_db").as_num(-48.0)), 0.0001, 1.0);
                double at = std::clamp(fx.get("attack_ms").as_num(5.0), 0.05, 9000.0);
                double rl = std::clamp(fx.get("release_ms").as_num(120.0), 1.0, 9000.0);
                filters.push_back(
                    "agate=threshold=" + fmt_f(th, 5) + ":range=" + fmt_f(rg, 5) +
                    ":attack=" + fmt_f(at, 2) + ":release=" + fmt_f(rl, 2)
                );
            } else if (k == "limiter") {
                double lim = std::clamp(db_to_lin(fx.get("ceiling_db").as_num(-1.0)), 0.0625, 1.0);
                filters.push_back("alimiter=limit=" + fmt_f(lim, 4) + ":attack=5:release=50:level=false");
            } else if (k == "high_pass") {
                double f = std::clamp(fx.get("freq_hz").as_num(90.0), 20.0, 12000.0);
                filters.push_back("highpass=f=" + fmt_f(f, 1) + ":p=2");
            } else if (k == "hum_removal") {
                double f0 = fx.get("freq_hz").as_num(60.0) > 55.0 ? 60.0 : 50.0;
                filters.push_back("bandreject=f=" + fmt_f(f0, 1) + ":t=q:w=12");
                filters.push_back("bandreject=f=" + fmt_f(f0 * 2.0, 1) + ":t=q:w=12");
                filters.push_back("bandreject=f=" + fmt_f(f0 * 3.0, 1) + ":t=q:w=12");
            } else if (k == "noise_removal") {
                double amt = std::clamp(fx.get("amount").as_num(0.5), 0.05, 1.0);
                double nr = std::clamp(6.0 + amt * 30.0, 6.0, 40.0);
                filters.push_back("afftdn=nr=" + fmt_f(nr, 1) + ":nf=-25");
            } else if (k == "voice_isolation") {
                double amt = std::clamp(fx.get("amount").as_num(0.6), 0.05, 1.0);
                double nr = std::clamp(8.0 + amt * 28.0, 8.0, 38.0);
                filters.push_back("highpass=f=85:p=2");
                filters.push_back("lowpass=f=11500:p=2");
                filters.push_back("afftdn=nr=" + fmt_f(nr, 1) + ":nf=-22");
            } else if (k == "reverb") {
                double rs = std::clamp(fx.get("room_size").as_num(0.45), 0.1, 1.0);
                double dec = std::clamp(fx.get("decay_s").as_num(1.2), 0.15, 6.0);
                double pre = std::clamp(fx.get("pre_delay_ms").as_num(18.0), 5.0, 250.0);
                double d1 = std::clamp(pre + 31.0 * rs, 10.0, 900.0);
                double d2 = std::clamp(pre + 79.0 * rs, 20.0, 1200.0);
                double d3 = std::clamp(pre + 149.0 * rs, 35.0, 1600.0);
                double k1 = std::clamp(0.42 * wet * std::min(1.0, dec * 0.65), 0.05, 0.72);
                double k2 = std::clamp(0.30 * wet * std::min(1.0, dec * 0.65), 0.04, 0.58);
                double k3 = std::clamp(0.20 * wet * std::min(1.0, dec * 0.65), 0.03, 0.45);
                filters.push_back(
                    "aecho=0.85:0.88:" + fmt_f(d1, 0) + "|" + fmt_f(d2, 0) + "|" + fmt_f(d3, 0) + ":" +
                    fmt_f(k1, 2) + "|" + fmt_f(k2, 2) + "|" + fmt_f(k3, 2)
                );
            } else if (k == "delay") {
                double d = std::clamp(fx.get("delay_ms").as_num(250.0), 10.0, 2000.0);
                double fb = std::clamp(fx.get("feedback").as_num(0.35) * wet, 0.05, 0.85);
                filters.push_back("aecho=0.85:0.90:" + fmt_f(d, 0) + ":" + fmt_f(fb, 2));
            } else if (k == "distortion") {
                double drv = std::clamp(fx.get("drive").as_num(0.5), 0.0, 2.0);
                double lin_in = std::clamp(1.0 + drv * 6.0, 1.0, 14.0);
                filters.push_back("acrusher=level_in=" + fmt_f(lin_in, 2) + ":level_out=0.72:bits=12:mode=log:mix=" + fmt_f(wet, 2));
            } else if (k == "bitcrusher") {
                double bits = std::clamp(fx.get("bits").as_num(8.0), 1.0, 16.0);
                double ds = std::clamp(fx.get("downsample").as_num(4.0), 1.0, 64.0);
                filters.push_back("acrusher=level_in=1:level_out=0.9:bits=" + fmt_f(bits, 1) + ":samples=" + fmt_f(ds, 0) + ":mode=lin:mix=" + fmt_f(wet, 2));
            }
        }
    }
}

static std::string build_volume_envelope_expr(const JsonVal& pts_json, double base_gain_db) {
    if (!pts_json.is_array() || pts_json.arr.empty()) return "";
    std::vector<std::pair<double, double>> pts;
    for (const auto& p : pts_json.arr) {
        if (!p.is_object()) continue;
        double t_s = std::max(0.0, p.get("time_ms").as_num(0.0) / 1000.0);
        double v_db = p.has("value") ? p.get("value").as_num(0.0) : p.get("gain_db").as_num(0.0);
        double amp = std::clamp(db_to_lin(base_gain_db + v_db), 0.0, 8.0);
        pts.push_back({ t_s, amp });
    }
    if (pts.size() < 2) return "";
    std::sort(pts.begin(), pts.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
    if (pts.size() > 28) pts.resize(28);

    std::string expr = fmt_f(pts.back().second, 4);
    for (size_t i = pts.size() - 1; i > 0; --i) {
        double t0 = pts[i - 1].first, a0 = pts[i - 1].second;
        double t1 = pts[i].first,     a1 = pts[i].second;
        double dt = std::max(0.001, t1 - t0);
        std::string seg = fmt_f(a0, 4) + "+(" + fmt_f(a1 - a0, 4) + ")*(t-" + fmt_f(t0, 3) + ")/" + fmt_f(dt, 3);
        expr = "if(lt(t," + fmt_f(t1, 3) + ")," + seg + "," + expr + ")";
    }
    expr = "if(lt(t," + fmt_f(pts.front().first, 3) + ")," + fmt_f(pts.front().second, 4) + "," + expr + ")";
    return expr;
}

static bool build_pan_envelope_exprs(
    const JsonVal& pts_json, double base_pan,
    std::string& out_left_expr, std::string& out_right_expr
) {
    if (!pts_json.is_array() || pts_json.arr.size() < 2) return false;
    struct PanPt { double t; double l; double r; };
    std::vector<PanPt> pts;
    for (const auto& p : pts_json.arr) {
        if (!p.is_object()) continue;
        double t_s = std::max(0.0, p.get("time_ms").as_num(0.0) / 1000.0);
        double pv = p.has("value") ? p.get("value").as_num(0.0) : p.get("pan").as_num(0.0);
        double pan = std::clamp(base_pan + pv, -1.0, 1.0);
        pts.push_back({ t_s, std::clamp(1.0 - pan, 0.0, 1.0), std::clamp(1.0 + pan, 0.0, 1.0) });
    }
    if (pts.size() < 2) return false;
    std::sort(pts.begin(), pts.end(), [](const auto& a, const auto& b) { return a.t < b.t; });
    if (pts.size() > 24) pts.resize(24);

    auto make_ch = [&](bool is_left) -> std::string {
        std::string expr = fmt_f(is_left ? pts.back().l : pts.back().r, 4);
        for (size_t i = pts.size() - 1; i > 0; --i) {
            double t0 = pts[i - 1].t, a0 = is_left ? pts[i - 1].l : pts[i - 1].r;
            double t1 = pts[i].t,     a1 = is_left ? pts[i].l     : pts[i].r;
            double dt = std::max(0.001, t1 - t0);
            std::string seg = fmt_f(a0, 4) + "+(" + fmt_f(a1 - a0, 4) + ")*(t-" + fmt_f(t0, 3) + ")/" + fmt_f(dt, 3);
            expr = "if(lt(t," + fmt_f(t1, 3) + ")," + seg + "," + expr + ")";
        }
        return "if(lt(t," + fmt_f(pts.front().t, 3) + ")," + fmt_f(is_left ? pts.front().l : pts.front().r, 4) + "," + expr + ")";
    };

    out_left_expr  = make_ch(true);
    out_right_expr = make_ch(false);
    return true;
}

static std::string sanitize_stem_name(const std::string& role) {
    std::string out;
    for (char c : role) {
        if (isalnum((unsigned char)c) || c == '_' || c == '-') out.push_back((char)tolower((unsigned char)c));
    }
    return out.empty() ? "stem" : out;
}

extern "C" uint32_t clippa_native_export_begin_mix(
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
) {
    g_export.close(true);
    if (!out_path || out_path_len == 0) return 0;
    if (!audio_only && (width == 0 || height == 0)) return 0;

    std::wstring w_out = utf8_to_wide(out_path, out_path_len);
    std::wstring w_vc  = utf8_to_wide(vcodec, vcodec_len);
    std::wstring w_pr  = utf8_to_wide(preset, preset_len);
    std::wstring w_ac  = utf8_to_wide(acodec, acodec_len);
    std::wstring w_ab  = utf8_to_wide(abitrate, abitrate_len);

    if (w_vc.empty()) w_vc = L"libx264";
    if (w_pr.empty()) w_pr = L"medium";
    if (fps == 0) fps = 30;

    // Parse mix_json descriptor
    JsonVal mix;
    bool has_mix_json = parse_json_bytes(mix_json, mix_json_len, mix) && mix.is_object();

    int64_t dur_ms = has_mix_json ? std::max<int64_t>(100, mix.get("dur_ms").as_i64(mix.get("range_dur_ms").as_i64(5000))) : 5000;
    uint32_t sr = has_mix_json ? (uint32_t)std::clamp<int64_t>(mix.get("sample_rate").as_i64(48000), 22050, 96000) : 48000u;
    bool export_stems = has_mix_json && mix.get("export_stems").as_bool(false);
    std::string stem_dir = has_mix_json ? mix.get("stem_dir").as_str(mix.get("stems_dir").as_str("")) : "";
    std::set<std::string> stem_roles_filter;
    if (has_mix_json && mix.get("stem_roles").is_array()) {
        for (const auto& sr_item : mix.get("stem_roles").arr) {
            std::string r = ascii_lower(sr_item.as_str(""));
            if (!r.empty()) stem_roles_filter.insert(r);
        }
    }

    // Master settings
    double master_vol = 1.0;
    double master_hpf = 90.0;
    bool master_comp = true;
    double master_ceiling = -1.0;
    bool master_norm = true;
    double master_lufs = -14.0;
    if (has_mix_json && mix.get("master").is_object()) {
        const JsonVal& m = mix.get("master");
        master_vol     = std::clamp(m.has("master_volume") ? m.get("master_volume").as_num(1.0) : m.get("volume").as_num(1.0), 0.0, 4.0);
        master_hpf     = std::clamp(m.get("hpf_hz").as_num(90.0), 0.0, 2000.0);
        master_comp    = m.get("scream_compressor").as_bool(true);
        master_ceiling = std::clamp(m.get("limiter_ceiling_dbtp").as_num(-1.0), -12.0, -0.1);
        master_norm    = m.get("normalize_lufs").as_bool(true);
        master_lufs    = std::clamp(m.get("target_lufs").as_num(-14.0), -36.0, -5.0);
    }

    struct MixBus {
        std::string id;
        std::string role;
        double gain_db = 0.0;
        double pan = 0.0;
        bool muted = false;
        bool solo = false;
        std::string sidechain_src_id;
        double duck_thresh_db = -26.0;
        double duck_amount_db = -10.0;
        double duck_attack_ms = 25.0;
        double duck_release_ms = 280.0;
        double duck_ratio = 4.0;
        bool eq_enabled = false;
        const JsonVal* eq_bands = nullptr;
        const JsonVal* audio_fx = nullptr;
        std::vector<size_t> clip_indices;
        std::string pad_pre;
        std::string pad_main;
        std::string pad_mix;
        std::string pad_stem;
    };

    std::vector<MixBus> buses;
    bool any_bus_solo = false;
    if (has_mix_json && mix.get("buses").is_array()) {
        for (const auto& bj : mix.get("buses").arr) {
            if (!bj.is_object()) continue;
            MixBus b;
            b.id = bj.get("id").as_str("");
            b.role = ascii_lower(bj.get("role").as_str("master"));
            b.gain_db = std::clamp(bj.get("gain_db").as_num(0.0), -60.0, 24.0);
            b.pan = std::clamp(bj.get("pan").as_num(0.0), -1.0, 1.0);
            b.muted = bj.get("muted").as_bool(false);
            b.solo = bj.get("solo").as_bool(false);
            b.sidechain_src_id = json_opt_str(bj.get("sidechain_source_bus_id"));
            b.duck_thresh_db = std::clamp(bj.get("duck_threshold_db").as_num(-26.0), -60.0, 0.0);
            b.duck_amount_db = std::clamp(bj.get("duck_amount_db").as_num(-10.0), -36.0, 0.0);
            b.duck_attack_ms = std::clamp(bj.get("duck_attack_ms").as_num(25.0), 0.5, 2000.0);
            b.duck_release_ms = std::clamp(bj.get("duck_release_ms").as_num(280.0), 10.0, 9000.0);
            b.duck_ratio = std::clamp(bj.get("duck_ratio").as_num(4.0), 1.0, 20.0);
            b.eq_enabled = bj.get("eq_enabled").as_bool(false);
            if (bj.has("eq_bands")) b.eq_bands = &bj.get("eq_bands");
            if (bj.has("audio_fx")) b.audio_fx = &bj.get("audio_fx");
            if (b.solo && b.role != "master") any_bus_solo = true;
            buses.push_back(std::move(b));
        }
    }
    if (buses.empty()) {
        MixBus m; m.id = "bus_master"; m.role = "master";
        buses.push_back(std::move(m));
    }

    auto find_or_add_bus = [&](const std::string& bus_id, const std::string& role) -> size_t {
        for (size_t i = 0; i < buses.size(); ++i) {
            if (!bus_id.empty() && buses[i].id == bus_id) return i;
        }
        std::string rl = ascii_lower(role);
        for (size_t i = 0; i < buses.size(); ++i) {
            if (!rl.empty() && buses[i].role == rl) return i;
        }
        for (size_t i = 0; i < buses.size(); ++i) {
            if (buses[i].role == "master" || buses[i].id == "bus_master") return i;
        }
        return 0;
    };

    struct ValidClip {
        const JsonVal* json = nullptr;
        std::string path;
        std::wstring wpath;
        int64_t start_ms = 0;
        int64_t end_ms = 0;
        int64_t source_in_ms = 0;
        double speed_rate = 1.0;
        size_t bus_idx = 0;
        int input_idx = -1;
    };

    std::vector<ValidClip> valid_clips;
    const bool want_audio = audio_only || (!transparent_alpha && w_ac != L"none");

    if (want_audio && has_mix_json && mix.get("clips").is_array()) {
        for (const auto& cj : mix.get("clips").arr) {
            if (!cj.is_object()) continue;
            std::string path = cj.get("path").as_str("");
            if (path.empty()) continue;
            int64_t st = std::max<int64_t>(0, cj.get("start_ms").as_i64(0));
            int64_t en = std::min<int64_t>(dur_ms, cj.get("end_ms").as_i64(dur_ms));
            if (en <= st + 5) continue;

            CachedAudioProbe pr = probe_audio_details_cached(path);
            if (!pr.has_audio) continue; // Gracefully skip video-only or missing files!

            std::string bus_id = cj.get("bus_id").as_str("");
            std::string role = cj.get("role").as_str("dialogue");
            size_t bidx = find_or_add_bus(bus_id, role);
            if (buses[bidx].muted) continue;
            if (any_bus_solo && buses[bidx].role != "master" && !buses[bidx].solo) continue;

            ValidClip vc;
            vc.json = &cj;
            vc.path = path;
            vc.wpath = utf8_to_wide((const uint8_t*)path.data(), path.size());
            vc.start_ms = st;
            vc.end_ms = en;
            vc.source_in_ms = std::max<int64_t>(0, cj.get("source_in_ms").as_i64(0));
            vc.speed_rate = std::clamp(cj.get("speed_rate").as_num(1.0), 0.1, 8.0);
            vc.bus_idx = bidx;
            buses[bidx].clip_indices.push_back(valid_clips.size());
            valid_clips.push_back(std::move(vc));
        }
    }

    const bool has_mixed_audio = want_audio && (!valid_clips.empty() || audio_only);
    std::wstring cmd = L"ffmpeg -y -v error ";
    int next_input_idx = 0;

    if (!audio_only) {
        wchar_t dim_buf[128];
        swprintf_s(dim_buf, L"%ux%u -r %u", width, height, fps);
        cmd += std::wstring(L"-f rawvideo -pix_fmt rgba -s ") + dim_buf + L" -i - ";
        next_input_idx = 1;
    }

    std::string graph;
    std::vector<std::pair<std::string, std::wstring>> stem_outputs;

    if (has_mixed_audio) {
        // Add each valid audio clip as a fast-seeked FFmpeg input
        for (size_t i = 0; i < valid_clips.size(); ++i) {
            auto& vc = valid_clips[i];
            vc.input_idx = next_input_idx++;
            int64_t vis_dur_ms = vc.end_ms - vc.start_ms;
            double src_in_s = (double)vc.source_in_ms / 1000.0;
            // Read small safety margin (150ms) so atempo/afade never runs dry
            double src_dur_s = std::max(0.05, ((double)vis_dur_ms * vc.speed_rate) / 1000.0 + 0.15);
            wchar_t seek_buf[128];
            swprintf_s(seek_buf, L"-ss %.3f -t %.3f ", src_in_s, src_dur_s);
            cmd += std::wstring(seek_buf) + L"-i \"" + vc.wpath + L"\" ";

            const JsonVal& cj = *vc.json;
            std::vector<std::string> flt;
            flt.push_back("aformat=sample_fmts=fltp:sample_rates=" + std::to_string(sr) + ":channel_layouts=stereo");

            if (cj.get("reversed").as_bool(false)) {
                flt.push_back("areverse");
            }

            bool preserve_pitch = cj.get("preserve_pitch").as_bool(true);
            double pitch_st = std::clamp(cj.get("pitch_semitones").as_num(0.0), -24.0, 24.0);
            double pitch_ratio = pow(2.0, pitch_st / 12.0);
            if (preserve_pitch) {
                if (fabs(vc.speed_rate - 1.0) > 0.002) {
                    append_atempo_stages(flt, vc.speed_rate);
                }
                if (fabs(pitch_st) > 0.05) {
                    flt.push_back("asetrate=" + fmt_f((double)sr * pitch_ratio, 2));
                    flt.push_back("aresample=" + std::to_string(sr));
                    append_atempo_stages(flt, 1.0 / pitch_ratio);
                }
            } else {
                double rate = std::clamp(vc.speed_rate * pitch_ratio, 0.1, 8.0);
                if (fabs(rate - 1.0) > 0.002) {
                    flt.push_back("asetrate=" + fmt_f((double)sr * rate, 2));
                    flt.push_back("aresample=" + std::to_string(sr));
                }
            }

            double vis_dur_s = (double)vis_dur_ms / 1000.0;
            flt.push_back("atrim=0:" + fmt_f(vis_dur_s, 4));
            flt.push_back("asetpts=PTS-STARTPTS");

            // Channel mode
            std::string ch_mode = ascii_lower(cj.has("channel_mode") ? cj.get("channel_mode").as_str("stereo") : cj.get("audio_channel_mode").as_str("stereo"));
            if (ch_mode == "mono" || ch_mode == "dual_mono") {
                flt.push_back("pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1");
            } else if (ch_mode == "left_only") {
                flt.push_back("pan=stereo|c0=c0|c1=c0");
            } else if (ch_mode == "right_only") {
                flt.push_back("pan=stereo|c0=c1|c1=c1");
            } else if (ch_mode == "swap") {
                flt.push_back("pan=stereo|c0=c1|c1=c0");
            }

            // Phase invert
            if (cj.get("invert_phase").as_bool(false)) {
                flt.push_back("volume=-1");
            }

            // Optional Per-Component (L / R) Independent Channel Processing (Section 9J)
            std::vector<std::string> comp_l_flt, comp_r_flt;
            bool has_comp_proc = false;
            const JsonVal& comps_j = cj.get("audio_components");
            if (comps_j.is_array() && !comps_j.arr.empty()) {
                for (const auto& comp : comps_j.arr) {
                    if (!comp.is_object()) continue;
                    std::string ch = ascii_lower(comp.get("channel").as_str("left"));
                    auto& cf = (ch == "right" || ch == "r") ? comp_r_flt : comp_l_flt;
                    bool en = comp.get("enabled").as_bool(true);
                    double cg = std::clamp(comp.get("gain_db").as_num(0.0), -60.0, 24.0);
                    double vi = std::clamp(comp.get("voice_isolation").as_num(0.0), 0.0, 1.0);
                    double nr = std::clamp(comp.get("noise_removal").as_num(0.0), 0.0, 1.0);
                    double hm = std::clamp(comp.get("hum_removal").as_num(0.0), 0.0, 1.0);
                    bool ceq = comp.get("eq_enabled").as_bool(false);
                    if (!en) {
                        cf.push_back("volume=0");
                        has_comp_proc = true;
                    } else {
                        if (ceq) {
                            append_eq_and_audio_fx_filters(cf, true, comp.get("eq_bands"), JsonVal::null_singleton());
                            has_comp_proc = true;
                        }
                        if (hm > 0.02) {
                            cf.push_back("equalizer=f=60:t=q:w=10:g=" + fmt_f(-18.0 * hm, 2));
                            cf.push_back("equalizer=f=50:t=q:w=10:g=" + fmt_f(-14.0 * hm, 2));
                            has_comp_proc = true;
                        }
                        if (nr > 0.02) {
                            cf.push_back("afftdn=nr=" + fmt_f(6.0 + 24.0 * nr, 1) + ":nf=-40");
                            has_comp_proc = true;
                        }
                        if (vi > 0.02) {
                            cf.push_back("highpass=f=" + fmt_f(90.0 + 80.0 * vi, 1));
                            cf.push_back("lowpass=f=" + fmt_f(14000.0 - 5500.0 * vi, 1));
                            has_comp_proc = true;
                        }
                        if (fabs(cg) > 0.05) {
                            cf.push_back("volume=" + fmt_f(cg, 2) + "dB");
                            has_comp_proc = true;
                        }
                    }
                }
            }

            // Clip EQ & Audio FX
            std::vector<std::string> post_comp_flt;
            auto& fx_target = has_comp_proc ? post_comp_flt : flt;
            append_eq_and_audio_fx_filters(fx_target, cj.get("eq_enabled").as_bool(false), cj.get("eq_bands"), cj.get("audio_fx"));

            // Gain + Volume automation envelope
            double gain_db = std::clamp(cj.get("gain_db").as_num(0.0), -60.0, 24.0);
            std::string env_expr = build_volume_envelope_expr(cj.get("volume_points"), gain_db);
            if (!env_expr.empty()) {
                fx_target.push_back("volume='" + env_expr + "':eval=frame");
            } else if (fabs(gain_db) > 0.05) {
                fx_target.push_back("volume=" + fmt_f(gain_db, 2) + "dB");
            }

            // Stereo Pan (dynamic pan_points automation OR static pan)
            double pan = std::clamp(cj.get("pan").as_num(0.0), -1.0, 1.0);
            std::string pan_l_expr, pan_r_expr;
            bool dyn_pan = build_pan_envelope_exprs(cj.get("pan_points"), pan, pan_l_expr, pan_r_expr);
            if (!dyn_pan && fabs(pan) > 0.005) {
                double lg = std::clamp(1.0 - pan, 0.0, 1.0);
                double rg = std::clamp(1.0 + pan, 0.0, 1.0);
                fx_target.push_back("pan=stereo|c0=" + fmt_f(lg, 3) + "*c0|c1=" + fmt_f(rg, 3) + "*c1");
            }

            // Fade-in / Fade-out with curves + Timeline offset placement
            std::vector<std::string> post_flt;
            auto& target_tail = dyn_pan ? post_flt : fx_target;

            int64_t fi_ms = std::clamp<int64_t>(cj.get("fade_in_ms").as_i64(0), 0, vis_dur_ms);
            int64_t fo_ms = std::clamp<int64_t>(cj.get("fade_out_ms").as_i64(0), 0, vis_dur_ms);
            if (fi_ms >= 5) {
                target_tail.push_back(
                    "afade=t=in:st=0:d=" + fmt_f((double)fi_ms / 1000.0, 4) +
                    ":curve=" + map_afade_curve(cj.get("fade_in_curve").as_str("linear"))
                );
            }
            if (fo_ms >= 5) {
                double st_s = std::max(0.0, vis_dur_s - (double)fo_ms / 1000.0);
                target_tail.push_back(
                    "afade=t=out:st=" + fmt_f(st_s, 4) + ":d=" + fmt_f((double)fo_ms / 1000.0, 4) +
                    ":curve=" + map_afade_curve(cj.get("fade_out_curve").as_str("linear"))
                );
            }
            if (vc.start_ms > 0) {
                std::string d_str = std::to_string(vc.start_ms);
                target_tail.push_back("adelay=" + d_str + "|" + d_str);
            }

            std::string ci_s = std::to_string(i);
            graph += "[" + std::to_string(vc.input_idx) + ":a:0]";
            for (size_t f = 0; f < flt.size(); ++f) {
                if (f > 0) graph += ",";
                graph += flt[f];
            }
            if (has_comp_proc) {
                graph += ",channelsplit=channel_layout=stereo[acL" + ci_s + "][acR" + ci_s + "];\n";
                graph += "[acL" + ci_s + "]";
                if (comp_l_flt.empty()) graph += "anull";
                else for (size_t f = 0; f < comp_l_flt.size(); ++f) { if (f > 0) graph += ","; graph += comp_l_flt[f]; }
                graph += "[acLo" + ci_s + "];\n";
                graph += "[acR" + ci_s + "]";
                if (comp_r_flt.empty()) graph += "anull";
                else for (size_t f = 0; f < comp_r_flt.size(); ++f) { if (f > 0) graph += ","; graph += comp_r_flt[f]; }
                graph += "[acRo" + ci_s + "];\n";
                graph += "[acLo" + ci_s + "][acRo" + ci_s + "]amerge=inputs=2,aformat=channel_layouts=stereo";
                for (const auto& pf : post_comp_flt) graph += "," + pf;
            }
            if (dyn_pan) {
                graph += ",channelsplit=channel_layout=stereo[cpL" + ci_s + "][cpR" + ci_s + "];\n";
                graph += "[cpL" + ci_s + "]volume='" + pan_l_expr + "':eval=frame[cpLv" + ci_s + "];\n";
                graph += "[cpR" + ci_s + "]volume='" + pan_r_expr + "':eval=frame[cpRv" + ci_s + "];\n";
                graph += "[cpLv" + ci_s + "][cpRv" + ci_s + "]amerge=inputs=2,aformat=channel_layouts=stereo";
                for (const auto& pf : post_flt) graph += "," + pf;
                graph += "[c" + ci_s + "];\n";
            } else {
                graph += "[c" + ci_s + "];\n";
            }
        }

        // Build per-bus submixes
        for (size_t b = 0; b < buses.size(); ++b) {
            auto& bus = buses[b];
            if (bus.clip_indices.empty()) continue;

            std::string pre_in;
            if (bus.clip_indices.size() == 1) {
                pre_in = "[c" + std::to_string(bus.clip_indices[0]) + "]";
            } else {
                for (size_t ci : bus.clip_indices) graph += "[c" + std::to_string(ci) + "]";
                pre_in = "[bmix_" + std::to_string(b) + "]";
                graph += "amix=inputs=" + std::to_string(bus.clip_indices.size()) +
                         ":duration=longest:dropout_transition=0:normalize=0" + pre_in + ";\n";
            }

            std::vector<std::string> bflt;
            if (bus.eq_bands || bus.audio_fx) {
                append_eq_and_audio_fx_filters(
                    bflt,
                    bus.eq_enabled,
                    bus.eq_bands ? *bus.eq_bands : JsonVal::null_singleton(),
                    bus.audio_fx ? *bus.audio_fx : JsonVal::null_singleton()
                );
            }
            if (fabs(bus.gain_db) > 0.05) {
                bflt.push_back("volume=" + fmt_f(bus.gain_db, 2) + "dB");
            }
            if (fabs(bus.pan) > 0.005) {
                double lg = std::clamp(1.0 - bus.pan, 0.0, 1.0);
                double rg = std::clamp(1.0 + bus.pan, 0.0, 1.0);
                bflt.push_back("pan=stereo|c0=" + fmt_f(lg, 3) + "*c0|c1=" + fmt_f(rg, 3) + "*c1");
            }
            if (bflt.empty()) {
                bus.pad_pre = pre_in;
            } else {
                bus.pad_pre = "[bpre_" + std::to_string(b) + "]";
                graph += pre_in;
                for (size_t f = 0; f < bflt.size(); ++f) {
                    if (f > 0) graph += ",";
                    graph += bflt[f];
                }
                graph += bus.pad_pre + ";\n";
            }
        }

        // Resolve sidechain auto-ducking feeds (each active trigger bus is `asplit` once per consumer)
        std::unordered_map<size_t, std::vector<size_t>> sc_consumers;
        for (size_t b = 0; b < buses.size(); ++b) {
            if (buses[b].clip_indices.empty() || buses[b].sidechain_src_id.empty()) continue;
            for (size_t s = 0; s < buses.size(); ++s) {
                if (s != b && !buses[s].clip_indices.empty() &&
                    (buses[s].id == buses[b].sidechain_src_id || buses[s].role == buses[b].sidechain_src_id)) {
                    sc_consumers[s].push_back(b);
                    break;
                }
            }
        }

        std::unordered_map<size_t, std::string> duck_trigger_pad;
        for (auto& [src_idx, targets] : sc_consumers) {
            size_t splits = 1 + targets.size();
            std::string main_pad = "[bmain_" + std::to_string(src_idx) + "]";
            buses[src_idx].pad_main = main_pad;
            graph += buses[src_idx].pad_pre + "asplit=" + std::to_string(splits) + main_pad;
            for (size_t k = 0; k < targets.size(); ++k) {
                std::string sp = "[sc_" + std::to_string(src_idx) + "_" + std::to_string(k) + "]";
                graph += sp;
                duck_trigger_pad[targets[k]] = sp;
            }
            graph += ";\n";
        }

        for (size_t b = 0; b < buses.size(); ++b) {
            if (buses[b].clip_indices.empty()) continue;
            auto it = duck_trigger_pad.find(b);
            if (it != duck_trigger_pad.end()) {
                double th = std::clamp(db_to_lin(buses[b].duck_thresh_db), 0.001, 1.0);
                double rt = std::clamp(buses[b].duck_ratio, 1.5, 20.0);
                double at = std::clamp(buses[b].duck_attack_ms, 0.5, 2000.0);
                double rl = std::clamp(buses[b].duck_release_ms, 10.0, 9000.0);
                buses[b].pad_main = "[bduck_" + std::to_string(b) + "]";
                graph += buses[b].pad_pre + it->second +
                         "sidechaincompress=threshold=" + fmt_f(th, 5) +
                         ":ratio=" + fmt_f(rt, 2) +
                         ":attack=" + fmt_f(at, 2) +
                         ":release=" + fmt_f(rl, 2) +
                         ":makeup=1" + buses[b].pad_main + ";\n";
            } else if (buses[b].pad_main.empty()) {
                buses[b].pad_main = buses[b].pad_pre;
            }
        }

        // Optional Per-Role WAV Stem Export
        std::wstring w_stem_dir;
        if (export_stems && !stem_dir.empty()) {
            w_stem_dir = utf8_to_wide((const uint8_t*)stem_dir.data(), stem_dir.size());
            while (!w_stem_dir.empty() && (w_stem_dir.back() == L'\\' || w_stem_dir.back() == L'/')) w_stem_dir.pop_back();
            SHCreateDirectoryExW(nullptr, w_stem_dir.c_str(), nullptr);
        }

        double dur_s = (double)dur_ms / 1000.0;
        std::vector<std::string> master_inputs;
        graph += "anullsrc=r=" + std::to_string(sr) + ":cl=stereo:d=" + fmt_f(dur_s, 4) + "[bed];\n";
        master_inputs.push_back("[bed]");

        for (size_t b = 0; b < buses.size(); ++b) {
            if (buses[b].clip_indices.empty()) continue;
            bool want_stem = export_stems && !w_stem_dir.empty() &&
                             (stem_roles_filter.empty() || stem_roles_filter.count(buses[b].role) > 0);
            if (want_stem) {
                buses[b].pad_mix  = "[bm_" + std::to_string(b) + "]";
                buses[b].pad_stem = "[stem_" + std::to_string(b) + "]";
                graph += buses[b].pad_main + "asplit=2" + buses[b].pad_mix + buses[b].pad_stem + ";\n";
                std::string fname = sanitize_stem_name(buses[b].role) + ".wav";
                std::wstring wf = w_stem_dir + L"\\" + utf8_to_wide((const uint8_t*)fname.data(), fname.size());
                stem_outputs.push_back({ buses[b].pad_stem, wf });
                master_inputs.push_back(buses[b].pad_mix);
            } else {
                master_inputs.push_back(buses[b].pad_main);
            }
        }

        // Mix silent bed + all active buses -> master processing chain
        std::string pre_master;
        if (master_inputs.size() == 1) {
            pre_master = master_inputs[0];
        } else {
            for (const auto& pad : master_inputs) graph += pad;
            pre_master = "[amix_all]";
            graph += "amix=inputs=" + std::to_string(master_inputs.size()) +
                     ":duration=first:dropout_transition=0:normalize=0" + pre_master + ";\n";
        }

        std::vector<std::string> mflt;
        if (fabs(master_vol - 1.0) > 0.002) {
            mflt.push_back("volume=" + fmt_f(master_vol, 4));
        }
        if (master_hpf >= 20.0 && !valid_clips.empty()) {
            mflt.push_back("highpass=f=" + fmt_f(master_hpf, 1) + ":p=2");
        }
        if (master_comp && !valid_clips.empty()) {
            mflt.push_back("acompressor=threshold=0.1585:ratio=4:attack=5:release=90");
        }
        if (!valid_clips.empty()) {
            double lim = std::clamp(db_to_lin(master_ceiling), 0.0625, 1.0);
            mflt.push_back("alimiter=limit=" + fmt_f(lim, 4) + ":attack=5:release=50:level=false");
        }
        if (master_norm && !valid_clips.empty()) {
            mflt.push_back("loudnorm=I=" + fmt_f(master_lufs, 1) + ":TP=" + fmt_f(master_ceiling, 1) + ":LRA=11");
        }
        mflt.push_back("atrim=0:" + fmt_f(dur_s, 4));
        mflt.push_back("asetpts=PTS-STARTPTS");

        graph += pre_master;
        for (size_t f = 0; f < mflt.size(); ++f) {
            if (f > 0) graph += ",";
            graph += mflt[f];
        }
        graph += "[aout]";

        // Write UTF-8 filter_complex script to temp file (avoids Windows 32KB command line limit & escaping bugs!)
        static std::atomic<uint64_t> s_script_seq{ 1 };
        wchar_t tmp_dir[MAX_PATH] = {};
        GetTempPathW(MAX_PATH, tmp_dir);
        wchar_t script_name[128];
        swprintf_s(script_name, L"clippa_mix_%lu_%llu.txt", GetCurrentProcessId(), (unsigned long long)s_script_seq.fetch_add(1));
        std::wstring script_path = std::wstring(tmp_dir) + script_name;

        HANDLE hsf = CreateFileW(script_path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hsf == INVALID_HANDLE_VALUE) return 0;
        DWORD wr = 0;
        WriteFile(hsf, graph.data(), (DWORD)graph.size(), &wr, nullptr);
        CloseHandle(hsf);
        g_export.filter_script_path = script_path;

        cmd += L"-filter_complex_script \"" + script_path + L"\" ";
    }

    // Output encoding arguments
    if (audio_only) {
        cmd += L"-map \"[aout]\" ";
        std::string out_lo = ascii_lower(std::string((const char*)out_path, (size_t)out_path_len));
        if (out_lo.ends_with(".wav") || w_ac == L"pcm_s16le") {
            cmd += L"-c:a pcm_s16le ";
        } else if (out_lo.ends_with(".flac") || w_ac == L"flac") {
            cmd += L"-c:a flac ";
        } else if (out_lo.ends_with(".mp3") || w_ac == L"libmp3lame") {
            cmd += L"-c:a libmp3lame -b:a " + (w_ab.empty() ? L"256k" : w_ab) + L" ";
        } else if (out_lo.ends_with(".ogg") || out_lo.ends_with(".opus")) {
            cmd += L"-c:a libopus -b:a " + (w_ab.empty() ? L"192k" : w_ab) + L" ";
        } else {
            std::wstring enc_a = (w_ac.empty() || w_ac == L"copy" || w_ac == L"none") ? L"aac" : w_ac;
            cmd += L"-c:a " + enc_a + L" -b:a " + (w_ab.empty() ? L"192k" : w_ab) + L" ";
        }
        cmd += L"\"" + w_out + L"\"";
    } else {
        cmd += L"-map 0:v:0 ";
        if (has_mixed_audio) cmd += L"-map \"[aout]\" ";

        if (transparent_alpha || w_vc == L"prores_ks") {
            cmd += L"-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le ";
        } else if (w_vc.find(L"nvenc") != std::wstring::npos) {
            wchar_t qbuf[64]; swprintf_s(qbuf, L"%u", crf);
            cmd += L"-c:v " + w_vc + L" -cq " + qbuf + L" -pix_fmt yuv420p ";
        } else if (w_vc == L"libvpx-vp9") {
            wchar_t qbuf[64]; swprintf_s(qbuf, L"%u", crf);
            cmd += std::wstring(L"-c:v libvpx-vp9 -crf ") + qbuf + L" -b:v 0 -pix_fmt yuv420p ";
        } else if (w_vc == L"libsvtav1") {
            wchar_t qbuf[64]; swprintf_s(qbuf, L"%u", crf);
            cmd += std::wstring(L"-c:v libsvtav1 -crf ") + qbuf + L" -pix_fmt yuv420p ";
        } else {
            wchar_t qbuf[64]; swprintf_s(qbuf, L"%u", crf);
            cmd += L"-c:v " + w_vc + L" -crf " + qbuf + L" -preset " + w_pr + L" -pix_fmt yuv420p ";
        }

        if (has_mixed_audio) {
            std::wstring enc_a = (w_ac.empty() || w_ac == L"copy" || w_ac == L"none") ? L"aac" : w_ac;
            cmd += L"-c:a " + enc_a + L" -b:a " + (w_ab.empty() ? L"192k" : w_ab) + L" -shortest ";
        } else {
            cmd += L"-an ";
        }
        cmd += L"-movflags +faststart \"" + w_out + L"\"";
    }

    // Optional per-role WAV stem outputs in the exact same FFmpeg pass
    for (const auto& [pad, wstem] : stem_outputs) {
        std::wstring wpad = utf8_to_wide((const uint8_t*)pad.data(), pad.size());
        wchar_t sr_buf[32]; swprintf_s(sr_buf, L"%u", sr);
        cmd += L" -map \"" + wpad + L"\" -c:a pcm_s16le -ar " + sr_buf + L" \"" + wstem + L"\"";
    }

    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hNul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    HANDLE hRead = nullptr, hWrite = nullptr;

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdOutput = hNul;
    si.hStdError  = hNul;

    if (!audio_only) {
        if (!CreatePipe(&hRead, &hWrite, &sa, 8 * 1024 * 1024)) {
            if (hNul) CloseHandle(hNul);
            g_export.close(true);
            return 0;
        }
        SetHandleInformation(hWrite, HANDLE_FLAG_INHERIT, 0);
        si.hStdInput = hRead;
    } else {
        si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    }

    PROCESS_INFORMATION pi = {};
    BOOL ok = CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    if (hRead) CloseHandle(hRead);
    if (hNul) CloseHandle(hNul);
    if (!ok) {
        if (hWrite) CloseHandle(hWrite);
        g_export.close(true);
        return 0;
    }
    CloseHandle(pi.hThread);

    g_export.hProc = pi.hProcess;
    g_export.hStdin = hWrite;
    g_export.w = width;
    g_export.h = height;
    g_export.audio_only = (audio_only != 0);
    return 1;
}

extern "C" uint32_t clippa_native_export_write_frame(const uint8_t* rgba, uint64_t rgba_len) {
    if (g_export.audio_only) return 1;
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
    WaitForSingleObject(g_export.hProc, 300000);
    DWORD exit_code = 1;
    GetExitCodeProcess(g_export.hProc, &exit_code);
    CloseHandle(g_export.hProc);
    g_export.hProc = nullptr;
    if (!g_export.filter_script_path.empty()) {
        DeleteFileW(g_export.filter_script_path.c_str());
        g_export.filter_script_path.clear();
    }
    g_export.audio_only = false;
    return exit_code == 0 ? 1u : 0u;
}

extern "C" void clippa_native_export_cancel(void) {
    g_export.close(true);
}

// -----------------------------------------------------------------------------
// 7C. Native Media Analysis (Silence, Scenes, Beats, Audio Loudness) & Proxy Gen
// -----------------------------------------------------------------------------

extern "C" uint64_t clippa_native_detect_silence(
    const uint8_t* path_utf8, uint64_t path_len,
    float threshold_db,
    int64_t min_duration_ms,
    uint8_t* out_json, uint64_t out_cap
) {
    if (!path_utf8 || path_len == 0 || !out_json || out_cap < 4) return 0;
    std::string path_u8((const char*)path_utf8, (size_t)path_len);
    std::wstring wp = utf8_to_wide(path_utf8, path_len);
    if (GetFileAttributesW(wp.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    double db = std::clamp((double)threshold_db, -80.0, -3.0);
    double min_s = std::clamp((double)min_duration_ms / 1000.0, 0.05, 60.0);
    wchar_t af_buf[128];
    swprintf_s(af_buf, L"silencedetect=noise=%.1fdB:d=%.3f", db, min_s);
    std::wstring cmd = L"ffmpeg -hide_banner -nostats -i \"" + wp + L"\" -vn -af \"" + af_buf + L"\" -f null -";

    std::string err;
    run_process_capture_stderr(cmd, err, 240000);

    std::vector<std::pair<int64_t, int64_t>> ranges;
    bool in_silence = false;
    int64_t cur_start = 0;

    size_t pos = 0;
    while (pos < err.size()) {
        size_t nl = err.find('\n', pos);
        if (nl == std::string::npos) nl = err.size();
        std::string line = err.substr(pos, nl - pos);
        pos = nl + 1;

        size_t ps = line.find("silence_start:");
        if (ps != std::string::npos) {
            double s = atof(line.c_str() + ps + 14);
            cur_start = std::max<int64_t>(0, (int64_t)llround(s * 1000.0));
            in_silence = true;
            continue;
        }
        size_t pe = line.find("silence_end:");
        if (pe != std::string::npos) {
            double e = atof(line.c_str() + pe + 12);
            int64_t end_ms = std::max<int64_t>(cur_start + 1, (int64_t)llround(e * 1000.0));
            if (in_silence) {
                ranges.push_back({ cur_start, end_ms });
                in_silence = false;
            }
        }
    }

    if (in_silence) {
        CachedAudioProbe pr = probe_audio_details_cached(path_u8);
        if (pr.duration_ms > cur_start + min_duration_ms) {
            ranges.push_back({ cur_start, pr.duration_ms });
        }
    }

    std::string json = "[";
    for (size_t i = 0; i < ranges.size(); ++i) {
        if (i > 0) json += ",";
        json += "{\"start_ms\":" + std::to_string(ranges[i].first) +
                ",\"end_ms\":" + std::to_string(ranges[i].second) + "}";
    }
    json += "]";
    return copy_str_out(json, out_json, out_cap);
}

extern "C" uint64_t clippa_native_detect_scenes(
    const uint8_t* path_utf8, uint64_t path_len,
    float threshold,
    uint8_t* out_json, uint64_t out_cap
) {
    if (!path_utf8 || path_len == 0 || !out_json || out_cap < 4) return 0;
    std::wstring wp = utf8_to_wide(path_utf8, path_len);
    if (GetFileAttributesW(wp.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    double th = std::clamp((double)threshold, 0.02, 0.98);
    wchar_t vf_buf[256];
    swprintf_s(vf_buf, L"scale=320:-2,select='gt(scene,%.3f)',metadata=print:file=-", th);
    std::wstring cmd = L"ffmpeg -hide_banner -nostats -v error -i \"" + wp + L"\" -an -vf \"" + vf_buf + L"\" -fps_mode vfr -f null -";

    std::vector<uint8_t> raw;
    run_process_capture(cmd, raw, 300000);
    std::string text((const char*)raw.data(), raw.size());

    std::vector<std::pair<int64_t, double>> cuts;
    int64_t last_pts_ms = -1;
    size_t pos = 0;
    while (pos < text.size()) {
        size_t nl = text.find('\n', pos);
        if (nl == std::string::npos) nl = text.size();
        std::string line = text.substr(pos, nl - pos);
        pos = nl + 1;

        size_t pt = line.find("pts_time:");
        if (pt != std::string::npos) {
            double sec = atof(line.c_str() + pt + 9);
            last_pts_ms = std::max<int64_t>(0, (int64_t)llround(sec * 1000.0));
            continue;
        }
        size_t sc = line.find("lavfi.scene_score=");
        if (sc != std::string::npos && last_pts_ms >= 0) {
            double score = std::clamp(atof(line.c_str() + sc + 18), 0.0, 1.0);
            cuts.push_back({ last_pts_ms, score });
            last_pts_ms = -1;
        }
    }

    std::string json = "[";
    for (size_t i = 0; i < cuts.size(); ++i) {
        if (i > 0) json += ",";
        json += "{\"time_ms\":" + std::to_string(cuts[i].first) +
                ",\"score\":" + fmt_f(cuts[i].second, 4) + "}";
    }
    json += "]";
    return copy_str_out(json, out_json, out_cap);
}

extern "C" uint64_t clippa_native_detect_beats(
    const uint8_t* path_utf8, uint64_t path_len,
    uint8_t* out_json, uint64_t out_cap
) {
    if (!path_utf8 || path_len == 0 || !out_json || out_cap < 16) return 0;
    std::wstring wp = utf8_to_wide(path_utf8, path_len);
    if (GetFileAttributesW(wp.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    // Stream 11025 Hz mono s16le (capped at 10 min for responsive VOD/music analysis)
    constexpr int kSr = 11025;
    constexpr int kHop = 256; // ~23.22 ms per onset frame
    std::wstring cmd = L"ffmpeg -v error -t 600 -i \"" + wp + L"\" -vn -ac 1 -ar 11025 -f s16le -";

    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 512 * 1024)) return 0;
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
    if (!ok) { CloseHandle(hRead); return 0; }

    // Streaming dual-band (low-pass kick + full-band) energy onset strength envelope
    std::vector<float> onset;
    onset.reserve(16384);
    float lp_state = 0.0f;
    float prev_e_low = 0.0f;
    float prev_e_full = 0.0f;
    float acc_low = 0.0f;
    float acc_full = 0.0f;
    int hop_count = 0;

    uint8_t buf[65536];
    uint8_t carry = 0;
    bool has_carry = false;
    DWORD got = 0;
    const float lp_alpha = 0.14f; // ~280 Hz low-pass for bass/kick emphasis

    auto feed_sample = [&](int16_t s) {
        float x = (float)s / 32768.0f;
        lp_state += lp_alpha * (x - lp_state);
        acc_low  += lp_state * lp_state;
        acc_full += x * x;
        if (++hop_count >= kHop) {
            float el = log1pf(acc_low * 80.0f);
            float ef = log1pf(acc_full * 40.0f);
            float dl = std::max(0.0f, el - prev_e_low);
            float df = std::max(0.0f, ef - prev_e_full);
            onset.push_back(dl * 1.4f + df * 0.8f);
            prev_e_low = el;
            prev_e_full = ef;
            acc_low = acc_full = 0.0f;
            hop_count = 0;
        }
    };

    while (ReadFile(hRead, buf, sizeof(buf), &got, nullptr) && got > 0) {
        size_t i = 0;
        if (has_carry) {
            feed_sample((int16_t)((uint16_t)carry | ((uint16_t)buf[0] << 8)));
            has_carry = false;
            i = 1;
        }
        for (; i + 1 < got; i += 2) {
            feed_sample((int16_t)((uint16_t)buf[i] | ((uint16_t)buf[i + 1] << 8)));
        }
        if (i < got) { carry = buf[i]; has_carry = true; }
    }
    CloseHandle(hRead);
    WaitForSingleObject(pi.hProcess, 30000);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);

    const size_t N = onset.size();
    if (N < 16) {
        std::string empty = "{\"bpm\":0.0,\"beats_ms\":[]}";
        return copy_str_out(empty, out_json, out_cap);
    }

    // Subtract local moving mean (adaptive onset normalization)
    std::vector<float> o_norm(N, 0.0f);
    constexpr int kWin = 16;
    float max_o = 1e-6f;
    for (size_t i = 0; i < N; ++i) {
        size_t s0 = i > (size_t)kWin ? i - kWin : 0;
        size_t s1 = std::min(N, i + kWin + 1);
        float sum = 0.0f;
        for (size_t k = s0; k < s1; ++k) sum += onset[k];
        float v = std::max(0.0f, onset[i] - (sum / (float)(s1 - s0)));
        o_norm[i] = v;
        if (v > max_o) max_o = v;
    }
    for (float& v : o_norm) v /= max_o;

    // Autocorrelation tempo estimation across 65..185 BPM with perceptual prior around 120 BPM
    const double frames_per_sec = (double)kSr / (double)kHop;
    int lag_min = std::max(4, (int)floor(frames_per_sec * 60.0 / 185.0));
    int lag_max = std::min((int)(N / 3), (int)ceil(frames_per_sec * 60.0 / 65.0));
    int best_lag = std::clamp((int)round(frames_per_sec * 0.5), lag_min, std::max(lag_min, lag_max));
    double best_score = -1.0;

    for (int lag = lag_min; lag <= lag_max; ++lag) {
        double corr = 0.0;
        size_t cnt = N - (size_t)lag;
        for (size_t i = 0; i < cnt; ++i) {
            corr += (double)o_norm[i] * (double)o_norm[i + (size_t)lag];
        }
        corr /= (double)std::max<size_t>(1, cnt);
        // Add harmonic support at 2*lag
        if ((size_t)(2 * lag) < N) {
            double h2 = 0.0;
            size_t cnt2 = N - (size_t)(2 * lag);
            for (size_t i = 0; i < cnt2; ++i) h2 += (double)o_norm[i] * (double)o_norm[i + (size_t)(2 * lag)];
            corr += 0.35 * (h2 / (double)std::max<size_t>(1, cnt2));
        }
        double bpm_cand = 60.0 * frames_per_sec / (double)lag;
        double log_dist = log2(bpm_cand / 120.0);
        double prior = exp(-0.5 * (log_dist * log_dist) / (0.65 * 0.65));
        double score = corr * prior;
        if (score > best_score) {
            best_score = score;
            best_lag = lag;
        }
    }

    double bpm = 60.0 * frames_per_sec / (double)std::max(1, best_lag);

    // Dynamic programming beat tracker (Ellis algorithm) aligned to best_lag
    std::vector<float> dp(N, 0.0f);
    std::vector<int> prev_bt(N, -1);
    const float tight = 80.0f;
    int search_lo = std::max(2, best_lag / 2);
    int search_hi = std::min((int)N - 1, best_lag * 2);

    for (size_t t = 0; t < N; ++t) {
        float best_val = o_norm[t];
        int best_p = -1;
        int p_start = std::max(0, (int)t - search_hi);
        int p_end   = (int)t - search_lo;
        for (int p = p_start; p <= p_end; ++p) {
            float d = (float)((int)t - p);
            float lr = logf(d / (float)best_lag);
            float penalty = -tight * lr * lr;
            float cand = dp[(size_t)p] + penalty + o_norm[t];
            if (cand > best_val) {
                best_val = cand;
                best_p = p;
            }
        }
        dp[t] = best_val;
        prev_bt[t] = best_p;
    }

    // Backtrack from strongest beat near the tail
    size_t tail_start = N > (size_t)(best_lag * 2) ? (N - (size_t)(best_lag * 2)) : 0;
    int cur = (int)tail_start;
    for (size_t i = tail_start + 1; i < N; ++i) {
        if (dp[i] > dp[(size_t)cur]) cur = (int)i;
    }
    std::vector<int64_t> beats_ms;
    while (cur >= 0) {
        int64_t ms = (int64_t)llround(((double)cur * (double)kHop * 1000.0) / (double)kSr);
        beats_ms.push_back(ms);
        cur = prev_bt[(size_t)cur];
    }
    std::reverse(beats_ms.begin(), beats_ms.end());

    std::string json = "{\"bpm\":" + fmt_f(bpm, 2) + ",\"beats_ms\":[";
    for (size_t i = 0; i < beats_ms.size(); ++i) {
        if (i > 0) json += ",";
        json += std::to_string(beats_ms[i]);
    }
    json += "]}";
    return copy_str_out(json, out_json, out_cap);
}

extern "C" uint64_t clippa_native_analyze_audio(
    const uint8_t* path_utf8, uint64_t path_len,
    int64_t start_ms, int64_t dur_ms,
    uint8_t* out_json, uint64_t out_cap
) {
    if (!path_utf8 || path_len == 0 || !out_json || out_cap < 32) return 0;
    std::string path_u8((const char*)path_utf8, (size_t)path_len);
    std::wstring wp = utf8_to_wide(path_utf8, path_len);
    if (GetFileAttributesW(wp.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    CachedAudioProbe pr = probe_audio_details_cached(path_u8);
    if (!pr.has_audio) {
        std::string silent = "{\"peak_db\":-90.0,\"true_peak_db\":-90.0,\"lufs\":-70.0,\"channels\":0}";
        return copy_str_out(silent, out_json, out_cap);
    }

    std::wstring seek_args;
    if (start_ms > 0) {
        wchar_t buf[64]; swprintf_s(buf, L"-ss %.3f ", (double)start_ms / 1000.0);
        seek_args += buf;
    }
    if (dur_ms > 0) {
        wchar_t buf[64]; swprintf_s(buf, L"-t %.3f ", (double)dur_ms / 1000.0);
        seek_args += buf;
    }

    std::wstring cmd = L"ffmpeg -hide_banner -nostats " + seek_args +
        L"-i \"" + wp + L"\" -vn -af \"ebur128=peak=true,volumedetect\" -f null -";

    std::string err;
    run_process_capture_stderr(cmd, err, 240000);

    double peak_db = -90.0;
    double true_peak_db = -90.0;
    double lufs = -70.0;
    bool in_summary = false;
    bool in_true_peak = false;
    bool got_peak = false;
    bool got_tp = false;

    size_t pos = 0;
    while (pos < err.size()) {
        size_t nl = err.find('\n', pos);
        if (nl == std::string::npos) nl = err.size();
        std::string line = err.substr(pos, nl - pos);
        pos = nl + 1;

        if (line.find("Summary:") != std::string::npos) { in_summary = true; continue; }
        if (in_summary && line.find("True peak:") != std::string::npos) { in_true_peak = true; continue; }

        size_t mv = line.find("max_volume:");
        if (mv != std::string::npos) {
            peak_db = atof(line.c_str() + mv + 11);
            got_peak = true;
            continue;
        }
        if (in_summary) {
            size_t ip = line.find("I:");
            if (ip != std::string::npos && line.find("LUFS", ip) != std::string::npos) {
                lufs = atof(line.c_str() + ip + 2);
            }
        }
        if (in_true_peak) {
            size_t pp = line.find("Peak:");
            if (pp != std::string::npos && line.find("dBFS", pp) != std::string::npos) {
                true_peak_db = atof(line.c_str() + pp + 5);
                got_tp = true;
                in_true_peak = false;
            }
        }
    }
    if (!got_tp && got_peak) true_peak_db = peak_db;
    if (!got_peak && got_tp) peak_db = true_peak_db;

    std::string json = "{\"peak_db\":" + fmt_f(peak_db, 2) +
                       ",\"true_peak_db\":" + fmt_f(true_peak_db, 2) +
                       ",\"lufs\":" + fmt_f(lufs, 2) +
                       ",\"channels\":" + std::to_string(pr.channels) + "}";
    return copy_str_out(json, out_json, out_cap);
}

extern "C" uint32_t clippa_native_generate_proxy(
    const uint8_t* src_path, uint64_t src_len,
    const uint8_t* out_path, uint64_t out_len,
    uint32_t max_height
) {
    if (!src_path || src_len == 0 || !out_path || out_len == 0) return 0;
    std::wstring wsrc = utf8_to_wide(src_path, src_len);
    std::wstring wdst = utf8_to_wide(out_path, out_len);
    if (GetFileAttributesW(wsrc.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;

    // Ensure parent directory exists
    size_t sl = wdst.find_last_of(L"\\/");
    if (sl != std::wstring::npos && sl > 0) {
        std::wstring parent = wdst.substr(0, sl);
        SHCreateDirectoryExW(nullptr, parent.c_str(), nullptr);
    }

    uint32_t mh = max_height == 0 ? 720u : std::clamp<uint32_t>(max_height, 240u, 2160u);
    std::wstring wtmp = wdst + L".tmp.mp4";
    DeleteFileW(wtmp.c_str());

    // Fast 720p All-I H.264 proxy for instant scrubbing & multi-layer playback
    wchar_t vf_buf[128];
    swprintf_s(vf_buf, L"scale=-2:'trunc(min(%u,ih)/2)*2'", mh);
    std::wstring cmd =
        L"ffmpeg -y -v error -i \"" + wsrc + L"\" -vf \"" + vf_buf +
        L"\" -c:v libx264 -preset ultrafast -tune fastdecode -crf 24 -g 1 -keyint_min 1 -pix_fmt yuv420p "
        L"-c:a aac -b:a 128k -movflags +faststart \"" + wtmp + L"\"";

    std::vector<uint8_t> dummy;
    bool ok = run_process_capture(cmd, dummy, 600000);
    if (ok && GetFileAttributesW(wtmp.c_str()) != INVALID_FILE_ATTRIBUTES) {
        if (MoveFileExW(wtmp.c_str(), wdst.c_str(), MOVEFILE_REPLACE_EXISTING)) {
            return 1u;
        }
    }
    DeleteFileW(wtmp.c_str());
    return 0u;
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

static std::wstring find_transcribe_script_path() {
    wchar_t exe_path[MAX_PATH] = {};
    if (GetModuleFileNameW(nullptr, exe_path, MAX_PATH) > 0) {
        std::wstring dir = exe_path;
        size_t sl = dir.find_last_of(L"\\/");
        if (sl != std::wstring::npos) {
            std::wstring base = dir.substr(0, sl);
            std::wstring c1 = base + L"\\native\\clippa_transcribe.py";
            if (GetFileAttributesW(c1.c_str()) != INVALID_FILE_ATTRIBUTES) return c1;
            std::wstring c2 = base + L"\\clippa_transcribe.py";
            if (GetFileAttributesW(c2.c_str()) != INVALID_FILE_ATTRIBUTES) return c2;
            std::wstring c3 = base + L"\\..\\native\\clippa_transcribe.py";
            if (GetFileAttributesW(c3.c_str()) != INVALID_FILE_ATTRIBUTES) return c3;
        }
    }
    if (GetFileAttributesW(L"native\\clippa_transcribe.py") != INVALID_FILE_ATTRIBUTES) return L"native\\clippa_transcribe.py";
    if (GetFileAttributesW(L"clippa-v2\\native\\clippa_transcribe.py") != INVALID_FILE_ATTRIBUTES) return L"clippa-v2\\native\\clippa_transcribe.py";
    return L"";
}

static int64_t json_find_int64_field(const std::string& js, const char* key, int64_t def_val) {
    std::string pat = std::string("\"") + key + "\"";
    size_t pos = js.find(pat);
    if (pos == std::string::npos) return def_val;
    pos = js.find(':', pos + pat.size());
    if (pos == std::string::npos) return def_val;
    ++pos;
    while (pos < js.size() && (js[pos] == ' ' || js[pos] == '\t')) ++pos;
    if (pos >= js.size()) return def_val;
    char* endp = nullptr;
    long long v = strtoll(js.c_str() + pos, &endp, 10);
    return endp && endp > js.c_str() + pos ? (int64_t)v : def_val;
}

extern "C" uint32_t clippa_native_transcribe_start_ex(
    const uint8_t* video_path, uint64_t video_len,
    const uint8_t* opts_json, uint64_t opts_len
) {
    {
        std::lock_guard<std::mutex> lk(g_transcribe.mtx);
        if (g_transcribe.state == 1) return 0;
        g_transcribe.state = 1;
        g_transcribe.payload.clear();
        g_transcribe.cancelled.store(false);
    }

    std::wstring w_vid = utf8_to_wide(video_path, video_len);
    std::string opts_str = (opts_json && opts_len > 0)
        ? std::string((const char*)opts_json, (size_t)opts_len)
        : std::string("{}");

    std::thread([w_vid, opts_str]() {
        wchar_t tmp_dir[MAX_PATH];
        GetTempPathW(MAX_PATH, tmp_dir);
        std::wstring wav_path  = std::wstring(tmp_dir) + L"clippa_v2_whisper.wav";
        std::wstring json_path = std::wstring(tmp_dir) + L"clippa_v2_whisper.json";
        std::wstring opts_path = std::wstring(tmp_dir) + L"clippa_v2_whisper_opts.json";
        DeleteFileW(wav_path.c_str());
        DeleteFileW(json_path.c_str());
        DeleteFileW(opts_path.c_str());

        // Write options JSON to temp file (avoids shell quoting issues for prompts/tokens)
        {
            HANDLE ho = CreateFileW(opts_path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (ho != INVALID_HANDLE_VALUE) {
                DWORD wr = 0;
                WriteFile(ho, opts_str.data(), (DWORD)opts_str.size(), &wr, nullptr);
                CloseHandle(ho);
            }
        }

        // Optional range-only slice (Loop In -> Out)
        int64_t r_start = json_find_int64_field(opts_str, "range_start_ms", 0);
        int64_t r_end   = json_find_int64_field(opts_str, "range_end_ms", 0);
        std::wstring range_args;
        if (r_end > r_start && r_end > 0) {
            wchar_t rb[128];
            swprintf_s(rb, L" -ss %.3f -t %.3f ", (double)r_start / 1000.0, (double)(r_end - r_start) / 1000.0);
            range_args = rb;
        }

        std::vector<uint8_t> dummy;
        std::wstring ext_cmd = L"ffmpeg -y -v error" + range_args + L" -i \"" + w_vid + L"\" -vn -acodec pcm_s16le -ar 16000 -ac 1 \"" + wav_path + L"\"";
        if (!run_process_capture(ext_cmd, dummy, 180000) || g_transcribe.cancelled.load()) {
            DeleteFileW(opts_path.c_str());
            std::lock_guard<std::mutex> lk(g_transcribe.mtx);
            g_transcribe.state = g_transcribe.cancelled.load() ? 0 : 3;
            g_transcribe.payload = "Failed to extract 16kHz audio via FFmpeg.";
            return;
        }

        std::wstring script = find_transcribe_script_path();
        std::string err_out;
        bool ran = false;
        if (!script.empty()) {
            std::wstring py_cmd = L"python \"" + script + L"\" --wav \"" + wav_path + L"\" --output \"" + json_path + L"\" --options \"" + opts_path + L"\"";
            ran = run_process_capture_stderr(py_cmd, err_out, 1800000);
        } else {
            err_out = "clippa_transcribe.py helper script not found beside executable.";
        }

        DeleteFileW(wav_path.c_str());
        DeleteFileW(opts_path.c_str());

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
        if (!err_out.empty()) {
            if (err_out.size() > 600) err_out = err_out.substr(err_out.size() - 600);
            g_transcribe.payload = err_out;
        } else {
            g_transcribe.payload = ran ? "Transcription produced empty output." : "Python transcription worker failed. Ensure faster-whisper/torch is installed.";
        }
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
