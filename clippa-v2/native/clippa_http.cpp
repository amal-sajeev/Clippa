// ClippaClippa v2 — Multi-Threaded WinSock2 HTTP/1.1 Server
// Features:
//   - Full 64-bit byte-range streaming (`GET /media/<id>`, `HEAD /media/<id>`) for 60GB+ VODs
//   - Asset allowlist (streams only registered project media files)
//   - Safe static asset serving from `web/` (with path traversal guard)
//   - Blocking `/api/*` dispatch queue bridged cleanly to the Blood main loop

#include "clippa_native.h"

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

static std::wstring utf8_to_w(const char* s, size_t len) {
    if (!s || len == 0) return L"";
    int n = MultiByteToWideChar(CP_UTF8, 0, s, (int)len, nullptr, 0);
    if (n <= 0) return L"";
    std::wstring w((size_t)n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s, (int)len, w.data(), n);
    return w;
}

static std::string to_lower(std::string s) {
    for (char& c : s) {
        if (c >= 'A' && c <= 'Z') c = (char)(c + 32);
    }
    return s;
}

static std::string url_decode(const std::string& in) {
    std::string out;
    out.reserve(in.size());
    for (size_t i = 0; i < in.size(); ++i) {
        if (in[i] == '%' && i + 2 < in.size()) {
            char hex[3] = { in[i + 1], in[i + 2], 0 };
            char* end = nullptr;
            long v = strtol(hex, &end, 16);
            if (end == hex + 2) {
                out.push_back((char)v);
                i += 2;
                continue;
            }
        } else if (in[i] == '+') {
            out.push_back(' ');
            continue;
        }
        out.push_back(in[i]);
    }
    return out;
}

static const char* mime_for_path(const std::string& path) {
    std::string p = to_lower(path);
    if (p.ends_with(".html") || p.ends_with(".htm")) return "text/html; charset=utf-8";
    if (p.ends_with(".css"))  return "text/css; charset=utf-8";
    if (p.ends_with(".js") || p.ends_with(".mjs")) return "application/javascript; charset=utf-8";
    if (p.ends_with(".json")) return "application/json; charset=utf-8";
    if (p.ends_with(".cube")) return "text/plain; charset=utf-8";
    if (p.ends_with(".svg"))  return "image/svg+xml";
    if (p.ends_with(".woff2")) return "font/woff2";
    if (p.ends_with(".woff")) return "font/woff";
    if (p.ends_with(".png"))  return "image/png";
    if (p.ends_with(".jpg") || p.ends_with(".jpeg")) return "image/jpeg";
    if (p.ends_with(".webp")) return "image/webp";
    if (p.ends_with(".gif"))  return "image/gif";
    if (p.ends_with(".bmp"))  return "image/bmp";
    if (p.ends_with(".mp4") || p.ends_with(".m4v")) return "video/mp4";
    if (p.ends_with(".mov"))  return "video/quicktime";
    if (p.ends_with(".webm")) return "video/webm";
    if (p.ends_with(".mkv"))  return "video/x-matroska";
    if (p.ends_with(".avi"))  return "video/x-msvideo";
    if (p.ends_with(".mp3"))  return "audio/mpeg";
    if (p.ends_with(".wav"))  return "audio/wav";
    if (p.ends_with(".ogg") || p.ends_with(".opus")) return "audio/ogg";
    if (p.ends_with(".m4a"))  return "audio/mp4";
    if (p.ends_with(".flac")) return "audio/flac";
    return "application/octet-stream";
}

static bool send_all(SOCKET sock, const char* data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        int chunk = (int)std::min<size_t>(len - sent, 262144);
        int n = send(sock, data + sent, chunk, 0);
        if (n <= 0) return false;
        sent += (size_t)n;
    }
    return true;
}

static const char* status_text(uint32_t code) {
    switch (code) {
        case 200: return "OK";
        case 204: return "No Content";
        case 206: return "Partial Content";
        case 400: return "Bad Request";
        case 403: return "Forbidden";
        case 404: return "Not Found";
        case 413: return "Payload Too Large";
        case 416: return "Range Not Satisfiable";
        case 504: return "Gateway Timeout";
        default:  return "Internal Server Error";
    }
}

static bool send_simple(SOCKET sock, uint32_t code, const char* ct, const char* body, size_t body_len, bool head_only = false, bool keep_alive = false) {
    char hdr[768];
    int hlen = snprintf(
        hdr, sizeof(hdr),
        "HTTP/1.1 %u %s\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %llu\r\n"
        "Access-Control-Allow-Origin: *\r\n"
        "Access-Control-Allow-Headers: Range, Content-Type, Accept, Origin\r\n"
        "Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS, HEAD\r\n"
        "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n"
        "Cross-Origin-Resource-Policy: cross-origin\r\n"
        "Cache-Control: no-store\r\n"
        "Connection: %s\r\n\r\n",
        code, status_text(code), ct, (unsigned long long)body_len,
        keep_alive ? "keep-alive" : "close"
    );
    if (hlen <= 0 || !send_all(sock, hdr, (size_t)hlen)) return false;
    if (!head_only && body && body_len > 0) {
        if (!send_all(sock, body, body_len)) return false;
    }
    return true;
}

struct PendingApi {
    uint64_t id = 0;
    std::string method;
    std::string path_and_query;
    std::string body;

    std::mutex mtx;
    std::condition_variable cv;
    bool done = false;
    uint32_t status = 500;
    std::string content_type = "application/json; charset=utf-8";
    std::string resp_body;
};

struct HttpState {
    std::atomic<bool> running{ false };
    SOCKET listen_sock = INVALID_SOCKET;
    std::wstring web_root;
    std::thread accept_thread;

    // Bounded worker pool prevents thread storms & socket starvation across
    // simultaneous Source Monitor + Multi-Layer Preview + Multicam <video> streams
    std::mutex sock_mtx;
    std::condition_variable sock_cv;
    std::deque<SOCKET> sock_queue;
    std::vector<std::thread> workers;

    std::mutex media_mtx;
    std::unordered_map<std::string, std::string> media_map; // asset_id -> utf8 local path

    std::mutex api_mtx;
    std::condition_variable api_cv;
    uint64_t next_req_id = 1;
    std::deque<std::shared_ptr<PendingApi>> queue;
    std::unordered_map<uint64_t, std::shared_ptr<PendingApi>> inflight;
};

static HttpState g_http;

static bool parse_byte_range(const std::string& hdr, int64_t total_size, int64_t& out_start, int64_t& out_end, bool& out_open_ended) {
    out_open_ended = false;
    std::string h = to_lower(hdr);
    size_t pos = h.find("bytes=");
    if (pos == std::string::npos) return false;
    std::string spec = h.substr(pos + 6);
    size_t comma = spec.find(',');
    if (comma != std::string::npos) spec = spec.substr(0, comma);
    size_t dash = spec.find('-');
    if (dash == std::string::npos) return false;

    std::string s_part = spec.substr(0, dash);
    std::string e_part = spec.substr(dash + 1);
    while (!s_part.empty() && (s_part.front() == ' ' || s_part.front() == '\t')) s_part.erase(s_part.begin());
    while (!s_part.empty() && (s_part.back() == ' ' || s_part.back() == '\t')) s_part.pop_back();
    while (!e_part.empty() && (e_part.front() == ' ' || e_part.front() == '\t')) e_part.erase(e_part.begin());
    while (!e_part.empty() && (e_part.back() == ' ' || e_part.back() == '\t' || e_part.back() == '\r')) e_part.pop_back();

    if (total_size <= 0) return false;

    if (s_part.empty() && !e_part.empty()) {
        int64_t suffix = _strtoi64(e_part.c_str(), nullptr, 10);
        if (suffix <= 0) return false;
        out_start = std::max<int64_t>(0, total_size - suffix);
        out_end = total_size - 1;
        return true;
    }

    int64_t start = _strtoi64(s_part.c_str(), nullptr, 10);
    out_open_ended = e_part.empty();
    int64_t end = out_open_ended ? (total_size - 1) : _strtoi64(e_part.c_str(), nullptr, 10);
    if (start < 0 || start >= total_size || end < start) return false;
    if (end >= total_size) end = total_size - 1;
    out_start = start;
    out_end = end;
    return true;
}

static bool stream_file_with_range(SOCKET sock, const std::wstring& wpath, const std::string& path_hint, const std::string& range_hdr, bool head_only, bool is_static, bool keep_alive) {
    HANDLE hf = CreateFileW(
        wpath.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_SEQUENTIAL_SCAN, nullptr
    );
    if (hf == INVALID_HANDLE_VALUE) {
        const char* msg = "{\"error\":\"file_not_found\"}";
        return send_simple(sock, 404, "application/json; charset=utf-8", msg, strlen(msg), head_only, keep_alive);
    }

    LARGE_INTEGER li_size = {};
    if (!GetFileSizeEx(hf, &li_size) || li_size.QuadPart < 0) {
        CloseHandle(hf);
        const char* msg = "{\"error\":\"stat_failed\"}";
        return send_simple(sock, 500, "application/json; charset=utf-8", msg, strlen(msg), head_only, keep_alive);
    }

    int64_t total = li_size.QuadPart;
    int64_t start = 0;
    int64_t end = total > 0 ? (total - 1) : 0;
    bool is_partial = false;
    bool open_ended = false;

    if (!range_hdr.empty()) {
        if (!parse_byte_range(range_hdr, total, start, end, open_ended)) {
            CloseHandle(hf);
            char hdr[512];
            snprintf(hdr, sizeof(hdr),
                "HTTP/1.1 416 Range Not Satisfiable\r\n"
                "Content-Range: bytes */%lld\r\n"
                "Content-Length: 0\r\n"
                "Access-Control-Allow-Origin: *\r\n"
                "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n"
                "Connection: %s\r\n\r\n",
                (long long)total, keep_alive ? "keep-alive" : "close");
            return send_all(sock, hdr, strlen(hdr));
        }
        is_partial = true;
        // For open-ended `Range: bytes=N-` on large media files, serve bounded 8MB chunks
        // (RFC 9110 compliant) so multiple concurrent <video> elements (Source + Preview + Multicam)
        // never starve worker threads on paused gigabyte streams.
        constexpr int64_t kMaxOpenRangeChunk = 8LL * 1024LL * 1024LL;
        if (!is_static && open_ended && (end - start + 1) > kMaxOpenRangeChunk) {
            end = start + kMaxOpenRangeChunk - 1;
        }
    }

    int64_t to_send = total > 0 ? (end - start + 1) : 0;
    const char* ct = mime_for_path(path_hint);
    const char* cache = is_static ? "no-cache, must-revalidate" : "no-store";
    const char* conn = keep_alive ? "keep-alive" : "close";

    char hdr[1024];
    int hlen = 0;
    if (is_partial) {
        hlen = snprintf(hdr, sizeof(hdr),
            "HTTP/1.1 206 Partial Content\r\n"
            "Content-Type: %s\r\n"
            "Accept-Ranges: bytes\r\n"
            "Content-Range: bytes %lld-%lld/%lld\r\n"
            "Content-Length: %lld\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Headers: Range, Content-Type, Accept, Origin\r\n"
            "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n"
            "Cross-Origin-Resource-Policy: cross-origin\r\n"
            "Cache-Control: %s\r\n"
            "Connection: %s\r\n\r\n",
            ct, (long long)start, (long long)end, (long long)total, (long long)to_send, cache, conn);
    } else {
        hlen = snprintf(hdr, sizeof(hdr),
            "HTTP/1.1 200 OK\r\n"
            "Content-Type: %s\r\n"
            "Accept-Ranges: bytes\r\n"
            "Content-Length: %lld\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Headers: Range, Content-Type, Accept, Origin\r\n"
            "Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n"
            "Cross-Origin-Resource-Policy: cross-origin\r\n"
            "Cache-Control: %s\r\n"
            "Connection: %s\r\n\r\n",
            ct, (long long)to_send, cache, conn);
    }

    if (hlen <= 0 || !send_all(sock, hdr, (size_t)hlen)) {
        CloseHandle(hf);
        return false;
    }
    if (head_only || to_send <= 0) {
        CloseHandle(hf);
        return true;
    }

    LARGE_INTEGER seek_pos;
    seek_pos.QuadPart = start;
    if (!SetFilePointerEx(hf, seek_pos, nullptr, FILE_BEGIN)) {
        CloseHandle(hf);
        return false;
    }

    std::vector<char> buf(262144);
    int64_t remaining = to_send;
    bool sent_ok = true;
    while (remaining > 0 && g_http.running.load()) {
        DWORD want = (DWORD)std::min<int64_t>(remaining, (int64_t)buf.size());
        DWORD got = 0;
        if (!ReadFile(hf, buf.data(), want, &got, nullptr) || got == 0) {
            sent_ok = false;
            break;
        }
        if (!send_all(sock, buf.data(), got)) {
            sent_ok = false;
            break;
        }
        remaining -= (int64_t)got;
    }

    CloseHandle(hf);
    return sent_ok && remaining == 0;
}

static void handle_client(SOCKET sock) {
    int one = 1;
    setsockopt(sock, IPPROTO_TCP, TCP_NODELAY, (const char*)&one, sizeof(one));
    int sndbuf = 524288;
    setsockopt(sock, SOL_SOCKET, SO_SNDBUF, (const char*)&sndbuf, sizeof(sndbuf));
    DWORD snd_timeout = 15000;
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, (const char*)&snd_timeout, sizeof(snd_timeout));

    std::string leftover;
    char tmp[8192];

    for (int req_num = 0; req_num < 64 && g_http.running.load(); ++req_num) {
        DWORD rcv_timeout = (req_num == 0) ? 10000 : 5000;
        setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, (const char*)&rcv_timeout, sizeof(rcv_timeout));

        std::string raw = std::move(leftover);
        leftover.clear();
        size_t hdr_end = std::string::npos;

        while ((hdr_end = raw.find("\r\n\r\n")) == std::string::npos) {
            if (raw.size() > 65536) {
                send_simple(sock, 400, "text/plain", "Header too large", 16, false, false);
                closesocket(sock);
                return;
            }
            int n = recv(sock, tmp, sizeof(tmp), 0);
            if (n <= 0) {
                closesocket(sock);
                return;
            }
            raw.append(tmp, (size_t)n);
        }

        std::string header_block = raw.substr(0, hdr_end);
        std::string body = raw.substr(hdr_end + 4);

        size_t line_end = header_block.find("\r\n");
        std::string req_line = header_block.substr(0, line_end == std::string::npos ? header_block.size() : line_end);
        size_t sp1 = req_line.find(' ');
        size_t sp2 = sp1 == std::string::npos ? std::string::npos : req_line.find(' ', sp1 + 1);
        if (sp1 == std::string::npos || sp2 == std::string::npos) {
            send_simple(sock, 400, "text/plain", "Bad request", 11, false, false);
            closesocket(sock);
            return;
        }

        std::string method = req_line.substr(0, sp1);
        std::string target = req_line.substr(sp1 + 1, sp2 - sp1 - 1);
        std::string proto  = req_line.substr(sp2 + 1);

        size_t content_length = 0;
        std::string range_hdr;
        std::string conn_hdr;
        size_t pos = (line_end == std::string::npos) ? header_block.size() : (line_end + 2);
        while (pos < header_block.size()) {
            size_t nl = header_block.find("\r\n", pos);
            if (nl == std::string::npos) nl = header_block.size();
            std::string line = header_block.substr(pos, nl - pos);
            pos = nl + 2;
            size_t colon = line.find(':');
            if (colon == std::string::npos) continue;
            std::string key = to_lower(line.substr(0, colon));
            std::string val = line.substr(colon + 1);
            while (!val.empty() && (val.front() == ' ' || val.front() == '\t')) val.erase(val.begin());
            while (!val.empty() && (val.back() == ' ' || val.back() == '\t' || val.back() == '\r')) val.pop_back();
            if (key == "content-length") {
                content_length = (size_t)_strtoi64(val.c_str(), nullptr, 10);
            } else if (key == "range") {
                range_hdr = val;
            } else if (key == "connection") {
                conn_hdr = to_lower(val);
            }
        }

        bool keep_alive = (proto.find("1.1") != std::string::npos) && (conn_hdr.find("close") == std::string::npos);

        if (method == "OPTIONS") {
            if (!send_simple(sock, 204, "text/plain", "", 0, true, keep_alive) || !keep_alive) break;
            if (!body.empty()) leftover = std::move(body);
            continue;
        }

        if (content_length > 16u * 1024u * 1024u) {
            send_simple(sock, 413, "application/json; charset=utf-8", "{\"error\":\"payload_too_large\"}", 29, false, false);
            break;
        }

        while (body.size() < content_length) {
            int n = recv(sock, tmp, (int)std::min<size_t>(sizeof(tmp), content_length - body.size()), 0);
            if (n <= 0) {
                closesocket(sock);
                return;
            }
            body.append(tmp, (size_t)n);
        }
        if (body.size() > content_length) {
            leftover = body.substr(content_length);
            body.resize(content_length);
        }

        std::string path_only = target;
        size_t qpos = target.find('?');
        if (qpos != std::string::npos) path_only = target.substr(0, qpos);
        path_only = url_decode(path_only);
        bool head_only = (method == "HEAD");

        bool sent_ok = false;

        // 1. Registered media streaming route (64-bit Range support!)
        if (path_only.starts_with("/media/")) {
            std::string id = path_only.substr(7);
            std::string local_path;
            {
                std::lock_guard<std::mutex> lk(g_http.media_mtx);
                auto it = g_http.media_map.find(id);
                if (it != g_http.media_map.end()) local_path = it->second;
            }
            if (local_path.empty()) {
                const char* msg = "{\"error\":\"media_not_registered\"}";
                sent_ok = send_simple(sock, 404, "application/json; charset=utf-8", msg, strlen(msg), head_only, keep_alive);
            } else {
                std::wstring wp = utf8_to_w(local_path.data(), local_path.size());
                sent_ok = stream_file_with_range(sock, wp, local_path, range_hdr, head_only, false, keep_alive);
            }
        }
        // 2. Blood API route queue
        else if (path_only.starts_with("/api/")) {
            auto req = std::make_shared<PendingApi>();
            req->method = method;
            req->path_and_query = target;
            req->body = std::move(body);
            {
                std::lock_guard<std::mutex> lk(g_http.api_mtx);
                req->id = g_http.next_req_id++;
                g_http.queue.push_back(req);
                g_http.inflight[req->id] = req;
            }
            g_http.api_cv.notify_one();

            std::unique_lock<std::mutex> ul(req->mtx);
            bool ok = req->cv.wait_for(ul, std::chrono::seconds(180), [&req]() {
                return req->done || !g_http.running.load();
            });
            if (!ok || !req->done) {
                std::lock_guard<std::mutex> lk(g_http.api_mtx);
                g_http.inflight.erase(req->id);
                const char* msg = "{\"error\":\"api_timeout\"}";
                sent_ok = send_simple(sock, 504, "application/json; charset=utf-8", msg, strlen(msg), head_only, false);
                keep_alive = false;
            } else {
                sent_ok = send_simple(sock, req->status, req->content_type.c_str(), req->resp_body.data(), req->resp_body.size(), head_only, keep_alive);
            }
        }
        // 3. Static web assets from web_root
        else {
            if (path_only.find("..") != std::string::npos || path_only.find('\\') != std::string::npos || path_only.find('\0') != std::string::npos) {
                sent_ok = send_simple(sock, 403, "text/plain", "Forbidden", 9, head_only, keep_alive);
            } else {
                std::string rel = (path_only == "/" || path_only.empty()) ? "index.html" : path_only.substr(1);
                std::wstring wrel = utf8_to_w(rel.data(), rel.size());
                for (wchar_t& ch : wrel) if (ch == L'/') ch = L'\\';
                std::wstring full = g_http.web_root + L"\\" + wrel;

                DWORD attr = GetFileAttributesW(full.c_str());
                if (attr == INVALID_FILE_ATTRIBUTES || (attr & FILE_ATTRIBUTE_DIRECTORY)) {
                    sent_ok = send_simple(sock, 404, "text/plain", "Not found", 9, head_only, keep_alive);
                } else {
                    sent_ok = stream_file_with_range(sock, full, rel, range_hdr, head_only, true, keep_alive);
                }
            }
        }

        if (!sent_ok || !keep_alive) break;
    }

    closesocket(sock);
}

static void worker_loop() {
    while (true) {
        SOCKET client = INVALID_SOCKET;
        {
            std::unique_lock<std::mutex> lk(g_http.sock_mtx);
            g_http.sock_cv.wait(lk, []() {
                return !g_http.sock_queue.empty() || !g_http.running.load();
            });
            if (!g_http.running.load() && g_http.sock_queue.empty()) break;
            if (!g_http.sock_queue.empty()) {
                client = g_http.sock_queue.front();
                g_http.sock_queue.pop_front();
            }
        }
        if (client != INVALID_SOCKET) {
            if (!g_http.running.load()) {
                closesocket(client);
            } else {
                handle_client(client);
            }
        }
    }
}

static bool dir_has_index_html(const std::wstring& dir) {
    if (dir.empty()) return false;
    std::wstring idx = dir + L"\\index.html";
    DWORD attr = GetFileAttributesW(idx.c_str());
    return attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_DIRECTORY) == 0;
}

static std::wstring get_exe_dir_w() {
    wchar_t exe_path[MAX_PATH] = {};
    DWORD n = GetModuleFileNameW(nullptr, exe_path, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return L"";
    std::wstring s(exe_path, n);
    size_t sl = s.find_last_of(L"\\/");
    return sl == std::wstring::npos ? L"" : s.substr(0, sl);
}

static std::wstring resolve_web_root_dir(const std::wstring& requested) {
    std::wstring exe_dir = get_exe_dir_w();
    std::vector<std::wstring> candidates;
    if (!exe_dir.empty()) {
        candidates.push_back(exe_dir + L"\\web");
    }
    if (!requested.empty()) {
        candidates.push_back(requested);
    }
    candidates.push_back(L"web");
    candidates.push_back(L"clippa-v2\\web");
    if (!exe_dir.empty()) {
        candidates.push_back(exe_dir + L"\\..\\web");
    }
    for (auto c : candidates) {
        while (!c.empty() && (c.back() == L'\\' || c.back() == L'/')) c.pop_back();
        if (dir_has_index_html(c)) {
            wchar_t full[MAX_PATH] = {};
            DWORD flen = GetFullPathNameW(c.c_str(), MAX_PATH, full, nullptr);
            if (flen > 0 && flen < MAX_PATH) {
                std::wstring res(full, flen);
                while (!res.empty() && (res.back() == L'\\' || res.back() == L'/')) res.pop_back();
                return res;
            }
            return c;
        }
    }
    std::wstring fb = requested;
    while (!fb.empty() && (fb.back() == L'\\' || fb.back() == L'/')) fb.pop_back();
    return fb;
}

extern "C" uint32_t clippa_native_http_start(const uint8_t* web_root, uint64_t web_root_len, uint32_t preferred_port) {
    if (g_http.running.load()) clippa_native_http_stop();

    WSADATA wsa = {};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 0;

    std::wstring req_root = utf8_to_w((const char*)web_root, (size_t)web_root_len);
    g_http.web_root = resolve_web_root_dir(req_root);

    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) return 0;

    int reuse = 1;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, (const char*)&reuse, sizeof(reuse));

    sockaddr_in addr = {};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons((u_short)preferred_port);

    if (bind(s, (sockaddr*)&addr, sizeof(addr)) == SOCKET_ERROR) {
        closesocket(s);
        return 0;
    }

    sockaddr_in bound = {};
    int blen = sizeof(bound);
    if (getsockname(s, (sockaddr*)&bound, &blen) == SOCKET_ERROR) {
        closesocket(s);
        return 0;
    }

    if (listen(s, 256) == SOCKET_ERROR) {
        closesocket(s);
        return 0;
    }

    g_http.listen_sock = s;
    g_http.running.store(true);

    constexpr size_t kWorkerCount = 64;
    g_http.workers.reserve(kWorkerCount);
    for (size_t i = 0; i < kWorkerCount; ++i) {
        g_http.workers.emplace_back(worker_loop);
    }

    g_http.accept_thread = std::thread([]() {
        while (g_http.running.load()) {
            SOCKET client = accept(g_http.listen_sock, nullptr, nullptr);
            if (client == INVALID_SOCKET) {
                if (!g_http.running.load()) break;
                Sleep(5);
                continue;
            }
            {
                std::lock_guard<std::mutex> lk(g_http.sock_mtx);
                g_http.sock_queue.push_back(client);
            }
            g_http.sock_cv.notify_one();
        }
    });

    return (uint32_t)ntohs(bound.sin_port);
}

extern "C" void clippa_native_http_stop(void) {
    g_http.running.store(false);
    if (g_http.listen_sock != INVALID_SOCKET) {
        closesocket(g_http.listen_sock);
        g_http.listen_sock = INVALID_SOCKET;
    }
    if (g_http.accept_thread.joinable()) {
        g_http.accept_thread.join();
    }
    {
        std::lock_guard<std::mutex> lk(g_http.api_mtx);
        for (auto& kv : g_http.inflight) {
            std::lock_guard<std::mutex> rlk(kv.second->mtx);
            kv.second->cv.notify_all();
        }
        g_http.inflight.clear();
        g_http.queue.clear();
    }
    g_http.api_cv.notify_all();
    {
        std::lock_guard<std::mutex> lk(g_http.sock_mtx);
        while (!g_http.sock_queue.empty()) {
            closesocket(g_http.sock_queue.front());
            g_http.sock_queue.pop_front();
        }
    }
    g_http.sock_cv.notify_all();
    for (auto& w : g_http.workers) {
        if (w.joinable()) w.join();
    }
    g_http.workers.clear();
}

extern "C" void clippa_native_http_register_media(const uint8_t* id, uint64_t id_len, const uint8_t* path, uint64_t path_len) {
    if (!id || id_len == 0 || !path || path_len == 0) return;
    std::string k((const char*)id, (size_t)id_len);
    std::string v((const char*)path, (size_t)path_len);
    std::lock_guard<std::mutex> lk(g_http.media_mtx);
    g_http.media_map[std::move(k)] = std::move(v);
}

extern "C" uint32_t clippa_native_http_pop_req(
    uint32_t wait_ms,
    uint64_t* out_req_id,
    uint8_t* out_method, uint64_t method_cap, uint64_t* out_method_len,
    uint8_t* out_path, uint64_t path_cap, uint64_t* out_path_len,
    uint8_t* out_body, uint64_t body_cap, uint64_t* out_body_len
) {
    std::shared_ptr<PendingApi> req;
    {
        std::unique_lock<std::mutex> lk(g_http.api_mtx);
        if (g_http.queue.empty()) {
            g_http.api_cv.wait_for(lk, std::chrono::milliseconds(wait_ms), []() {
                return !g_http.queue.empty() || !g_http.running.load();
            });
        }
        if (g_http.queue.empty()) return 0;
        req = g_http.queue.front();
        g_http.queue.pop_front();
    }

    if (out_req_id) *out_req_id = req->id;
    uint64_t mlen = std::min<uint64_t>(method_cap, req->method.size());
    if (out_method && mlen > 0) memcpy(out_method, req->method.data(), (size_t)mlen);
    if (out_method_len) *out_method_len = mlen;

    uint64_t plen = std::min<uint64_t>(path_cap, req->path_and_query.size());
    if (out_path && plen > 0) memcpy(out_path, req->path_and_query.data(), (size_t)plen);
    if (out_path_len) *out_path_len = plen;

    uint64_t blen = std::min<uint64_t>(body_cap, req->body.size());
    if (out_body && blen > 0) memcpy(out_body, req->body.data(), (size_t)blen);
    if (out_body_len) *out_body_len = blen;
    return 1;
}

extern "C" void clippa_native_http_reply(
    uint64_t req_id,
    uint32_t status_code,
    const uint8_t* content_type, uint64_t ct_len,
    const uint8_t* body, uint64_t body_len
) {
    std::shared_ptr<PendingApi> req;
    {
        std::lock_guard<std::mutex> lk(g_http.api_mtx);
        auto it = g_http.inflight.find(req_id);
        if (it == g_http.inflight.end()) return;
        req = it->second;
        g_http.inflight.erase(it);
    }
    {
        std::lock_guard<std::mutex> rlk(req->mtx);
        req->status = status_code;
        if (content_type && ct_len > 0) {
            req->content_type.assign((const char*)content_type, (size_t)ct_len);
        }
        if (body && body_len > 0) {
            req->resp_body.assign((const char*)body, (size_t)body_len);
        } else {
            req->resp_body.clear();
        }
        req->done = true;
    }
    req->cv.notify_one();
}
