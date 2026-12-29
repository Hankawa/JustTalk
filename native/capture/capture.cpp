// Pictures of one window or screen, for showing it to others. Chromium asks Windows for permission to capture before every single picture, which takes
// 40 to 80 ms on some computers (docs/research/10-screens.md); this asks once. The graphics card makes the picture as small as the viewers need and converts
// it to NV12, so only that travels through memory. No sound, no files, no network.
//
//   capture.exe window <handle> | screen <x> <y>       (a point on that screen, in real pixels)
//   stdin:  "<width> <height> <pictures per second>\n"  the largest size anybody needs; 0 0 0 pauses; the end of stdin ends the program
//   stdout: for every picture 32 bytes, "JTCF", width, height, width and height of the window itself (32 bit each), 4 bytes of nothing, time in ms of the
//           performance counter (64 bit), then the NV12 picture
//   capture.exe owner <handle>                         prints the process a window belongs to
//   capture.exe watch                                  for the in-game overlay (0.7.6): while it runs, prints a line whenever the window in front
//           changes: "fg <handle> <process> <full> <notification state> <x> <y> <width> <height>"; full is 1 when that window covers its whole
//           monitor (borderless or exclusive full screen; a maximised window leaves the taskbar), x y width height are that monitor in real
//           pixels, the notification state is SHQueryUserNotificationState (2 busy/full screen, 3 Direct3D full screen, 4 presentation).
//           stdin: "focus <handle>" gives the keyboard back to that window (the game, after the overlay's interactive layer closed);
//           the end of stdin ends it
// Ends with 0 when the window is closed, 2 when Windows cannot do this.
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <fcntl.h>
#include <io.h>
#include <timeapi.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Metadata.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>
using winrt::check_hresult;
using winrt::com_ptr;
namespace cap = winrt::Windows::Graphics::Capture;
namespace dx = winrt::Windows::Graphics::DirectX;
using Access = ::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess;

static std::atomic<int> wantW{0}, wantH{0}, wantFps{0};
static std::atomic<bool> over{false};
static HANDLE wake;
static double now() {
  static LARGE_INTEGER f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return x; }();
  LARGE_INTEGER t;
  QueryPerformanceCounter(&t);
  return t.QuadPart * 1000.0 / f.QuadPart;
}
static bool put(const void* p, size_t n) {
  auto h = GetStdHandle(STD_OUTPUT_HANDLE);
  auto b = static_cast<const char*>(p);
  while (n) {
    DWORD k = 0;
    if (!WriteFile(h, b, (DWORD)std::min<size_t>(n, 1 << 20), &k, nullptr) || !k) return false;
    b += k;
    n -= k;
  }
  return true;
}
struct Scaler {
  com_ptr<ID3D11Device> dev;
  com_ptr<ID3D11DeviceContext> ctx;
  com_ptr<ID3D11VideoDevice> vdev;
  com_ptr<ID3D11VideoContext1> vctx;
  com_ptr<ID3D11VideoProcessorEnumerator> en;
  com_ptr<ID3D11VideoProcessor> vp;
  com_ptr<ID3D11Texture2D> out, back;
  com_ptr<ID3D11VideoProcessorOutputView> view;
  int iw = 0, ih = 0, ow = 0, oh = 0;
  void size(int a, int b, int c, int d) {
    if (a == iw && b == ih && c == ow && d == oh) return;
    iw = a, ih = b, ow = c, oh = d;
    en = nullptr, vp = nullptr, out = nullptr, back = nullptr, view = nullptr;
    D3D11_VIDEO_PROCESSOR_CONTENT_DESC cd{D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, {60, 1}, (UINT)iw, (UINT)ih, {60, 1}, (UINT)ow, (UINT)oh,
                                          D3D11_VIDEO_USAGE_OPTIMAL_QUALITY};
    check_hresult(vdev->CreateVideoProcessorEnumerator(&cd, en.put()));
    check_hresult(vdev->CreateVideoProcessor(en.get(), 0, vp.put()));
    D3D11_TEXTURE2D_DESC t{(UINT)ow, (UINT)oh, 1, 1, DXGI_FORMAT_NV12, {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET, 0, 0};
    check_hresult(dev->CreateTexture2D(&t, nullptr, out.put()));
    t.Usage = D3D11_USAGE_STAGING, t.BindFlags = 0, t.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    check_hresult(dev->CreateTexture2D(&t, nullptr, back.put()));
    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC o{D3D11_VPOV_DIMENSION_TEXTURE2D};
    check_hresult(vdev->CreateVideoProcessorOutputView(out.get(), en.get(), &o, view.put()));
    vctx->VideoProcessorSetStreamColorSpace1(vp.get(), 0, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709);
    vctx->VideoProcessorSetOutputColorSpace1(vp.get(), DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709);
    vctx->VideoProcessorSetStreamAutoProcessingMode(vp.get(), 0, FALSE); // no beautifying by the driver
  }
  void run(ID3D11Texture2D* in) {
    com_ptr<ID3D11VideoProcessorInputView> iv;
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC d{0, D3D11_VPIV_DIMENSION_TEXTURE2D, {0, 0}};
    check_hresult(vdev->CreateVideoProcessorInputView(in, en.get(), &d, iv.put()));
    RECT from{0, 0, iw, ih};
    vctx->VideoProcessorSetStreamSourceRect(vp.get(), 0, TRUE, &from);
    D3D11_VIDEO_PROCESSOR_STREAM s{TRUE};
    s.pInputSurface = iv.get();
    check_hresult(vctx->VideoProcessorBlt(vp.get(), view.get(), 0, 1, &s));
    ctx->CopyResource(back.get(), out.get());
    ctx->Flush();
  }
  bool read(std::vector<char>& b) {
    D3D11_MAPPED_SUBRESOURCE m;
    for (int i = 0;; i++) {
      auto r = ctx->Map(back.get(), 0, D3D11_MAP_READ, i < 200 ? D3D11_MAP_FLAG_DO_NOT_WAIT : 0, &m);
      if (r == DXGI_ERROR_WAS_STILL_DRAWING) {
        Sleep(1);
        continue;
      }
      if (FAILED(r)) return false;
      break;
    }
    b.resize((size_t)ow * oh * 3 / 2);
    auto p = static_cast<const char*>(m.pData);
    for (int y = 0; y < oh * 3 / 2; y++) memcpy(b.data() + (size_t)y * ow, p + (size_t)y * m.RowPitch, ow);
    ctx->Unmap(back.get(), 0);
    return true;
  }
};
static void orders() {
  std::string l;
  char c;
  DWORD n;
  while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), &c, 1, &n, nullptr) && n) {
    if (c != '\n') {
      if (l.size() < 64) l += c;
      continue;
    }
    int w = 0, h = 0, f = 0;
    if (sscanf_s(l.c_str(), "%d %d %d", &w, &h, &f) == 3) {
      wantW = std::clamp(w, 0, 3840), wantH = std::clamp(h, 0, 2160), wantFps = std::clamp(f, 0, 60);
      SetEvent(wake);
    }
    l.clear();
  }
  over = true;
  SetEvent(wake);
}
// ---- watch: which window is in front, and does it fill its monitor -----------------------------------------------------------------
static bool shell(HWND h) {
  wchar_t c[64] = {};
  GetClassNameW(h, c, 64);
  return !wcscmp(c, L"Progman") || !wcscmp(c, L"WorkerW") || !wcscmp(c, L"Shell_TrayWnd") || !wcscmp(c, L"Shell_SecondaryTrayWnd");
}
static void focus(HWND h) {
  if (!IsWindow(h)) return;
  // a background process may not take the foreground; sharing input with the thread that has it may (the overlay's own window, here)
  HWND f = GetForegroundWindow();
  DWORD me = GetCurrentThreadId(), ft = f ? GetWindowThreadProcessId(f, nullptr) : 0, tt = GetWindowThreadProcessId(h, nullptr);
  if (ft && ft != me) AttachThreadInput(me, ft, TRUE);
  if (tt && tt != me && tt != ft) AttachThreadInput(me, tt, TRUE);
  if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
  BringWindowToTop(h);
  SetForegroundWindow(h);
  SetFocus(h);
  if (tt && tt != me && tt != ft) AttachThreadInput(me, tt, FALSE);
  if (ft && ft != me) AttachThreadInput(me, ft, FALSE);
  printf("focused %d\n", GetForegroundWindow() == h ? 1 : 0);
  fflush(stdout);
}
static int watch() {
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  std::thread([] {
    char line[128];
    while (fgets(line, sizeof line, stdin)) {
      unsigned long long h = 0;
      if (sscanf_s(line, "focus %llu", &h) == 1) focus(reinterpret_cast<HWND>(static_cast<intptr_t>(h)));
    }
    over = true;
  }).detach();
  std::string last;
  while (!over) {
    HWND h = GetForegroundWindow();
    DWORD p = 0;
    int full = 0, x = 0, y = 0, w = 0, ht = 0;
    if (h) {
      GetWindowThreadProcessId(h, &p);
      RECT r{};
      if (FAILED(DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r))) GetWindowRect(h, &r);
      MONITORINFO mi{sizeof mi};
      if (GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mi)) {
        const RECT& m = mi.rcMonitor;
        x = m.left, y = m.top, w = m.right - m.left, ht = m.bottom - m.top;
        full = !shell(h) && !IsIconic(h) && !(IsZoomed(h) && (GetWindowLongW(h, GWL_STYLE) & WS_CAPTION) == WS_CAPTION) && r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
      }
    }
    QUERY_USER_NOTIFICATION_STATE q{};
    if (FAILED(SHQueryUserNotificationState(&q))) q = QUNS_ACCEPTS_NOTIFICATIONS;
    char out[160];
    snprintf(out, sizeof out, "fg %llu %lu %d %d %d %d %d %d\n", static_cast<unsigned long long>(reinterpret_cast<intptr_t>(h)), p, full, static_cast<int>(q), x, y, w, ht);
    if (last != out) {
      last = out;
      fputs(out, stdout);
      fflush(stdout);
    }
    Sleep(250);
  }
  return 0;
}

static int run(int argc, char** argv) {
  if (argc >= 2 && !strcmp(argv[1], "watch")) return watch();
  if (argc < 3) return 1;
  if (!strcmp(argv[1], "owner")) {
    DWORD p = 0;
    GetWindowThreadProcessId(reinterpret_cast<HWND>(static_cast<intptr_t>(_strtoi64(argv[2], nullptr, 10))), &p);
    printf("%lu\n", p);
    fflush(stdout);
    return p ? 0 : 1;
  }
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  winrt::init_apartment();
  timeBeginPeriod(1); // the ordinary 15.6 ms are too coarse for 60 pictures a second
  if (!cap::GraphicsCaptureSession::IsSupported()) return 2;
  wake = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  Scaler s;
  check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
                                  nullptr, 0, D3D11_SDK_VERSION, s.dev.put(), nullptr, s.ctx.put()));
  s.dev.as<ID3D11Multithread>()->SetMultithreadProtected(TRUE);
  auto dxgi = s.dev.as<IDXGIDevice>();
  dxgi->SetGPUThreadPriority(5); // a few microseconds per picture, which must not wait behind a game
  s.vdev = s.dev.as<ID3D11VideoDevice>();
  s.vctx = s.ctx.as<ID3D11VideoContext1>();
  com_ptr<::IInspectable> raw;
  check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), raw.put()));
  auto wdev = raw.as<dx::Direct3D11::IDirect3DDevice>();
  auto make = winrt::get_activation_factory<cap::GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
  cap::GraphicsCaptureItem item{nullptr};
  HWND hwnd = nullptr;
  if (!strcmp(argv[1], "window")) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(_strtoi64(argv[2], nullptr, 10)));
    check_hresult(make->CreateForWindow(hwnd, winrt::guid_of<cap::GraphicsCaptureItem>(), winrt::put_abi(item)));
  } else {
    POINT p{atoi(argv[2]), argc > 3 ? atoi(argv[3]) : 0};
    check_hresult(make->CreateForMonitor(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST), winrt::guid_of<cap::GraphicsCaptureItem>(), winrt::put_abi(item)));
  }
  item.Closed([](auto&&, auto&&) { over = true; SetEvent(wake); });
  auto size = item.Size();
  const auto fmt = dx::DirectXPixelFormat::B8G8R8A8UIntNormalized;
  auto pool = cap::Direct3D11CaptureFramePool::CreateFreeThreaded(wdev, fmt, 2, size);
  pool.FrameArrived([](auto&&, auto&&) { SetEvent(wake); });
  auto session = pool.CreateCaptureSession(item);
  using winrt::Windows::Foundation::Metadata::ApiInformation;
  const auto name = L"Windows.Graphics.Capture.GraphicsCaptureSession";
  try {
    if (ApiInformation::IsPropertyPresent(name, L"IsBorderRequired")) session.IsBorderRequired(false);
  } catch (...) { /* then there is a yellow frame */ }
  session.StartCapture();
  std::thread(orders).detach();
  cap::Direct3D11CaptureFrame held{nullptr};
  std::vector<char> nv12;
  double sent = 0;
  while (!over) {
    const int w = wantW, h = wantH, fps = wantFps;
    const double every = fps ? 1000.0 / fps : 0, t = now();
    while (auto f = pool.TryGetNextFrame()) {
      if (held) held.Close();
      held = f;
    }
    if (hwnd && !IsWindow(hwnd)) break;
    if (!w || !h || !fps) {
      // nobody watches: no picture is made
      if (held) held.Close(), held = nullptr;
      WaitForSingleObject(wake, 500);
      continue;
    }
    const bool fresh = !!held;
    // what does not move is repeated once a second, for people who have just started to watch
    const double due = fresh ? sent + every - 1.5 : sent + 1000;
    if (t < due) {
      // the latest picture waits for its turn instead of being lost, otherwise the end of a movement would be missing
      WaitForSingleObject(wake, (DWORD)std::max(1.0, due - t));
      continue;
    }
    if (fresh) {
      auto c = held.ContentSize();
      if (c.Width < 8 || c.Height < 8) {
        held.Close(), held = nullptr;
        continue;
      }
      com_ptr<ID3D11Texture2D> tex;
      check_hresult(held.Surface().as<Access>()->GetInterface(winrt::guid_of<ID3D11Texture2D>(), tex.put_void()));
      D3D11_TEXTURE2D_DESC d;
      tex->GetDesc(&d);
      const int iw = std::min<int>(c.Width, d.Width) & ~1, ih = std::min<int>(c.Height, d.Height) & ~1;
      const double k = std::min({1.0, (double)w / iw, (double)h / ih});
      // the memory of a texture may be larger than the window while it is being resized
      s.size(iw, ih, std::max(16, (int)std::lround(iw * k) & ~1), std::max(16, (int)std::lround(ih * k) & ~1));
      s.run(tex.get());
      held.Close(), held = nullptr;
      if (c.Width != size.Width || c.Height != size.Height) {
        size = c;
        pool.Recreate(wdev, fmt, 2, size);
      }
      if (!s.read(nv12)) return 3;
    } else if (nv12.empty()) {
      WaitForSingleObject(wake, 100);
      continue;
    }
    sent = std::max(t, sent + every); // an even rhythm as long as it keeps up
    if (sent > t + every) sent = t;
    struct {
      char mark[4] = {'J', 'T', 'C', 'F'};
      uint32_t w, h, sw, sh, zero = 0;
      double at;
    } head;
    static_assert(sizeof head == 32);
    head.w = s.ow, head.h = s.oh, head.sw = s.iw, head.sh = s.ih, head.at = t;
    if (!put(&head, sizeof head) || !put(nv12.data(), nv12.size())) break;
  }
  session.Close();
  pool.Close();
  return 0;
}
int main(int argc, char** argv) {
  _setmode(_fileno(stdout), _O_BINARY);
  int r = 2;
  try {
    r = run(argc, argv);
  } catch (winrt::hresult_error const& e) {
    fprintf(stderr, "%08x %ls\n", (unsigned)e.code(), e.message().c_str());
  } catch (...) {
    fprintf(stderr, "unknown\n");
  }
  fflush(stderr);
  ExitProcess(r); // the listening thread still waits for input
}
