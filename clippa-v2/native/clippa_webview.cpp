// ClippaClippa v2 — Native Win32 Edge WebView2 Host Window
// Uses the official Microsoft WebView2.h COM header with dynamic WebView2Loader.dll
// loading (exe dir -> PATH -> installed system loader -> browser fallback).

#include "clippa_native.h"

#include <windows.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <shlobj.h>
#include <objbase.h>
#include "webview2/WebView2.h"

#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#ifndef DWMWA_USE_IMMERSIVE_DARK_MODE
#define DWMWA_USE_IMMERSIVE_DARK_MODE 20
#endif

static std::wstring wv_utf8_to_wide(const uint8_t* s, uint64_t len) {
    if (!s || len == 0) return L"";
    int n = MultiByteToWideChar(CP_UTF8, 0, (const char*)s, (int)len, nullptr, 0);
    if (n <= 0) return L"";
    std::wstring out((size_t)n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, (const char*)s, (int)len, out.data(), n);
    return out;
}

typedef HRESULT (STDAPICALLTYPE *FnCreateCoreWebView2EnvironmentWithOptions)(
    PCWSTR browserExecutableFolder,
    PCWSTR userDataFolder,
    ICoreWebView2EnvironmentOptions* environmentOptions,
    ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler* environmentCreatedHandler
);

struct WebViewHostState {
    std::atomic<bool> is_open{ false };
    std::atomic<bool> dark_mode{ true };
    HWND hwnd = nullptr;
    ICoreWebView2Controller* controller = nullptr;
    ICoreWebView2* webview = nullptr;
    std::wstring url;
    std::wstring title;
    uint32_t init_w = 1440;
    uint32_t init_h = 880;
    std::thread ui_thread;
    HANDLE ready_evt = nullptr;
};

static WebViewHostState g_wv;

static void apply_dwm_theme(HWND hwnd, bool dark) {
    if (!hwnd) return;
    BOOL val = dark ? TRUE : FALSE;
    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &val, sizeof(val));
}

// Minimal COM callback helper (zero WIL/WRL dependency!)
struct ControllerCompletedHandler : public ICoreWebView2CreateCoreWebView2ControllerCompletedHandler {
    std::atomic<ULONG> refs{ 1 };
    HWND hwnd;
    std::wstring url;
    ControllerCompletedHandler(HWND h, std::wstring u) : hwnd(h), url(std::move(u)) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler)) {
            *ppv = static_cast<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG r = --refs;
        if (r == 0) delete this;
        return r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Controller* controller) override {
        if (FAILED(result) || !controller) return S_OK;
        g_wv.controller = controller;
        controller->AddRef();

        RECT rc = {};
        GetClientRect(hwnd, &rc);
        controller->put_Bounds(rc);
        controller->put_IsVisible(TRUE);

        ICoreWebView2* wv = nullptr;
        if (SUCCEEDED(controller->get_CoreWebView2(&wv)) && wv) {
            g_wv.webview = wv;
            ICoreWebView2Settings* settings = nullptr;
            if (SUCCEEDED(wv->get_Settings(&settings)) && settings) {
                settings->put_IsScriptEnabled(TRUE);
                settings->put_IsWebMessageEnabled(TRUE);
                settings->put_AreDefaultScriptDialogsEnabled(TRUE);
                settings->put_IsStatusBarEnabled(FALSE);
                settings->put_AreDevToolsEnabled(TRUE);
                settings->Release();
            }
            wv->Navigate(url.c_str());
        }
        return S_OK;
    }
};

struct EnvCompletedHandler : public ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler {
    std::atomic<ULONG> refs{ 1 };
    HWND hwnd;
    std::wstring url;
    EnvCompletedHandler(HWND h, std::wstring u) : hwnd(h), url(std::move(u)) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler)) {
            *ppv = static_cast<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG r = --refs;
        if (r == 0) delete this;
        return r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Environment* env) override {
        if (FAILED(result) || !env) return S_OK;
        auto* cb = new ControllerCompletedHandler(hwnd, url);
        env->CreateCoreWebView2Controller(hwnd, cb);
        cb->Release();
        return S_OK;
    }
};

static HMODULE load_webview2_loader() {
    // 1. Check beside executable first
    wchar_t exe_path[MAX_PATH] = {};
    if (GetModuleFileNameW(nullptr, exe_path, MAX_PATH) > 0) {
        std::wstring dir = exe_path;
        size_t sl = dir.find_last_of(L"\\/");
        if (sl != std::wstring::npos) {
            std::wstring p1 = dir.substr(0, sl) + L"\\WebView2Loader.dll";
            if (HMODULE m = LoadLibraryW(p1.c_str())) return m;
            std::wstring p2 = dir.substr(0, sl) + L"\\native\\webview2\\WebView2Loader.dll";
            if (HMODULE m = LoadLibraryW(p2.c_str())) return m;
        }
    }
    // 2. Standard search path
    if (HMODULE m = LoadLibraryW(L"WebView2Loader.dll")) return m;
    // 3. Common system locations
    if (HMODULE m = LoadLibraryW(L"C:\\Program Files\\Common Files\\Adobe\\Microsoft\\EdgeWebView\\WebView2Loader.dll")) return m;
    return nullptr;
}

static std::wstring get_webview_userdata_dir() {
    wchar_t local[MAX_PATH] = {};
    if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, local))) {
        std::wstring dir = std::wstring(local) + L"\\ClippaClippa\\WebView2Data";
        SHCreateDirectoryExW(nullptr, dir.c_str(), nullptr);
        return dir;
    }
    return L"";
}

static HICON create_clippa_fallback_icon(int sz) {
    BITMAPV5HEADER bi = {};
    bi.bV5Size = sizeof(BITMAPV5HEADER);
    bi.bV5Width = sz;
    bi.bV5Height = -sz;
    bi.bV5Planes = 1;
    bi.bV5BitCount = 32;
    bi.bV5Compression = BI_BITFIELDS;
    bi.bV5RedMask = 0x00FF0000;
    bi.bV5GreenMask = 0x0000FF00;
    bi.bV5BlueMask = 0x000000FF;
    bi.bV5AlphaMask = 0xFF000000;

    void* bits = nullptr;
    HDC hdc = GetDC(nullptr);
    HBITMAP hColor = CreateDIBSection(hdc, reinterpret_cast<BITMAPINFO*>(&bi), DIB_RGB_COLORS, &bits, nullptr, 0);
    ReleaseDC(nullptr, hdc);
    if (!hColor || !bits) return nullptr;

    uint32_t* px = static_cast<uint32_t*>(bits);
    const float r = sz * 0.21f;
    const float fsz = (float)sz;
    for (int y = 0; y < sz; ++y) {
        for (int x = 0; x < sz; ++x) {
            float fx = (x + 0.5f) / fsz;
            float fy = (y + 0.5f) / fsz;
            // Rounded square SDF in pixel space
            float dx = std::max(0.0f, std::max(r - (x + 0.5f), (x + 0.5f) - (fsz - r)));
            float dy = std::max(0.0f, std::max(r - (y + 0.5f), (y + 0.5f) - (fsz - r)));
            float dist = sqrtf(dx * dx + dy * dy);
            if (dist > r) {
                px[y * sz + x] = 0x00000000u;
                continue;
            }
            // Play triangle (matching index.html SVG: (9/24, 7.5/24) -> (17/24, 12/24) -> (9/24, 16.5/24))
            float t = (fx - 0.375f) / (0.7083f - 0.375f);
            bool in_play = (t >= 0.0f && t <= 1.0f && fabsf(fy - 0.5f) <= 0.1875f * (1.0f - t));
            if (in_play) {
                px[y * sz + x] = 0xFF06111Fu; // #06111F
            } else {
                px[y * sz + x] = 0xFF4D9BFFu; // #4D9BFF
            }
        }
    }

    HBITMAP hMask = CreateBitmap(sz, sz, 1, 1, nullptr);
    ICONINFO ii = {};
    ii.fIcon = TRUE;
    ii.hbmMask = hMask;
    ii.hbmColor = hColor;
    HICON hIcon = CreateIconIndirect(&ii);
    DeleteObject(hColor);
    DeleteObject(hMask);
    return hIcon;
}

static LRESULT CALLBACK wv_wnd_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
        case WM_GETMINMAXINFO: {
            auto* mmi = reinterpret_cast<MINMAXINFO*>(lp);
            mmi->ptMinTrackSize.x = 1120;
            mmi->ptMinTrackSize.y = 700;
            return 0;
        }
        case WM_SIZE:
            if (g_wv.controller) {
                RECT rc = {};
                GetClientRect(hwnd, &rc);
                g_wv.controller->put_Bounds(rc);
            }
            return 0;
        case WM_APP + 1:
            apply_dwm_theme(hwnd, wp != 0);
            InvalidateRect(hwnd, nullptr, TRUE);
            return 0;
        case WM_ERASEBKGND: {
            HDC hdc = (HDC)wp;
            RECT rc = {};
            GetClientRect(hwnd, &rc);
            HBRUSH br = CreateSolidBrush(g_wv.dark_mode.load() ? RGB(0, 0, 0) : RGB(238, 242, 240));
            FillRect(hdc, &rc, br);
            DeleteObject(br);
            return 1;
        }
        case WM_DESTROY:
            if (g_wv.webview) { g_wv.webview->Release(); g_wv.webview = nullptr; }
            if (g_wv.controller) { g_wv.controller->Close(); g_wv.controller->Release(); g_wv.controller = nullptr; }
            g_wv.hwnd = nullptr;
            g_wv.is_open.store(false);
            PostQuitMessage(0);
            return 0;
        default:
            return DefWindowProcW(hwnd, msg, wp, lp);
    }
}

extern "C" uint32_t clippa_native_webview_open(
    const uint8_t* url, uint64_t url_len,
    const uint8_t* title, uint64_t title_len,
    uint32_t width, uint32_t height
) {
    if (g_wv.is_open.load()) return 1;
    g_wv.url = wv_utf8_to_wide(url, url_len);
    g_wv.title = wv_utf8_to_wide(title, title_len);
    g_wv.init_w = width > 0 ? width : 1440;
    g_wv.init_h = height > 0 ? height : 880;
    g_wv.ready_evt = CreateEventW(nullptr, TRUE, FALSE, nullptr);

    g_wv.ui_thread = std::thread([]() {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

        HMODULE hLoader = load_webview2_loader();
        auto fnCreate = hLoader
            ? reinterpret_cast<FnCreateCoreWebView2EnvironmentWithOptions>(GetProcAddress(hLoader, "CreateCoreWebView2EnvironmentWithOptions"))
            : nullptr;

        if (!fnCreate) {
            // Graceful fallback to default browser if WebView2Loader.dll isn't present
            ShellExecuteW(nullptr, L"open", g_wv.url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            g_wv.is_open.store(false);
            SetEvent(g_wv.ready_evt);
            return;
        }

        const wchar_t* cls_name = L"ClippaClippaV2WebViewWnd";
        HINSTANCE hInst = GetModuleHandleW(nullptr);
        HICON hIconBig = static_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), LR_DEFAULTCOLOR));
        if (!hIconBig) hIconBig = create_clippa_fallback_icon(32);
        HICON hIconSm = static_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_DEFAULTCOLOR));
        if (!hIconSm) hIconSm = create_clippa_fallback_icon(16);

        WNDCLASSEXW wc = {};
        wc.cbSize = sizeof(wc);
        wc.style = CS_HREDRAW | CS_VREDRAW;
        wc.lpfnWndProc = wv_wnd_proc;
        wc.hInstance = hInst;
        wc.hIcon = hIconBig;
        wc.hIconSm = hIconSm;
        wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
        wc.lpszClassName = cls_name;
        RegisterClassExW(&wc);

        int sw = GetSystemMetrics(SM_CXSCREEN);
        int sh = GetSystemMetrics(SM_CYSCREEN);
        int win_w = (int)std::min<uint32_t>(g_wv.init_w, (uint32_t)(sw - 40));
        int win_h = (int)std::min<uint32_t>(g_wv.init_h, (uint32_t)(sh - 60));
        int x = std::max(0, (sw - win_w) / 2);
        int y = std::max(0, (sh - win_h) / 2);

        HWND hwnd = CreateWindowExW(
            0, cls_name, g_wv.title.c_str(),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            x, y, win_w, win_h,
            nullptr, nullptr, wc.hInstance, nullptr
        );
        if (!hwnd) {
            g_wv.is_open.store(false);
            SetEvent(g_wv.ready_evt);
            return;
        }

        g_wv.hwnd = hwnd;
        g_wv.is_open.store(true);
        apply_dwm_theme(hwnd, g_wv.dark_mode.load());
        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);
        SetEvent(g_wv.ready_evt);

        std::wstring udd = get_webview_userdata_dir();
        auto* envCb = new EnvCompletedHandler(hwnd, g_wv.url);
        HRESULT hr = fnCreate(nullptr, udd.empty() ? nullptr : udd.c_str(), nullptr, envCb);
        envCb->Release();
        if (FAILED(hr)) {
            ShellExecuteW(nullptr, L"open", g_wv.url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            DestroyWindow(hwnd);
        }

        MSG msg = {};
        while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        CoUninitialize();
    });

    WaitForSingleObject(g_wv.ready_evt, 5000);
    CloseHandle(g_wv.ready_evt);
    g_wv.ready_evt = nullptr;
    return g_wv.is_open.load() ? 1u : 0u;
}

extern "C" uint32_t clippa_native_webview_is_open(void) {
    return g_wv.is_open.load() ? 1u : 0u;
}

extern "C" void clippa_native_webview_set_dark(uint32_t dark) {
    g_wv.dark_mode.store(dark != 0);
    if (g_wv.hwnd) {
        PostMessageW(g_wv.hwnd, WM_APP + 1, dark ? 1 : 0, 0);
    }
}

extern "C" void clippa_native_webview_close(void) {
    if (g_wv.hwnd) {
        PostMessageW(g_wv.hwnd, WM_CLOSE, 0, 0);
    }
    if (g_wv.ui_thread.joinable()) {
        g_wv.ui_thread.join();
    }
}

extern "C" uint64_t clippa_native_get_recovery_dir(uint8_t* out_utf8, uint64_t out_cap) {
    if (!out_utf8 || out_cap == 0) return 0;
    wchar_t local[MAX_PATH] = {};
    if (FAILED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, local))) {
        return 0;
    }
    std::wstring dir = std::wstring(local) + L"\\ClippaClippa\\Recovery";
    SHCreateDirectoryExW(nullptr, dir.c_str(), nullptr);
    int n = WideCharToMultiByte(CP_UTF8, 0, dir.c_str(), (int)dir.size(), nullptr, 0, nullptr, nullptr);
    if (n <= 0 || (uint64_t)n > out_cap) return 0;
    WideCharToMultiByte(CP_UTF8, 0, dir.c_str(), (int)dir.size(), (char*)out_utf8, n, nullptr, nullptr);
    return (uint64_t)n;
}

extern "C" void clippa_native_attach_console_if_needed(void) {
    HANDLE hErr = GetStdHandle(STD_ERROR_HANDLE);
    if (hErr != nullptr && hErr != INVALID_HANDLE_VALUE) {
        DWORD ftype = GetFileType(hErr);
        if (ftype == FILE_TYPE_PIPE || ftype == FILE_TYPE_DISK || ftype == FILE_TYPE_CHAR) {
            return;
        }
    }
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
        FILE* fp = nullptr;
        freopen_s(&fp, "CONOUT$", "w", stdout);
        freopen_s(&fp, "CONOUT$", "w", stderr);
    }
}
