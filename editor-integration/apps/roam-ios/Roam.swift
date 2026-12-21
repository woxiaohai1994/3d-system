import CoreMotion
import SwiftUI
import VisionKit
import WebKit

// A QR code or browser handoff may only point at a temporary LAN pairing endpoint.
func pairingURL(_ raw: String) -> URL? {
  guard let url = URL(string: raw), ["http", "https"].contains(url.scheme),
    url.user == nil, url.password == nil, let port = url.port, (1024...65535).contains(port),
    url.query == nil, url.fragment == nil, let host = url.host,
    url.path.range(of: "^/join/[A-Za-z0-9_-]{32}$", options: .regularExpression) != nil
  else { return nil }
  return privateAddress(host) ? url : nil
}

func privateAddress(_ host: String) -> Bool {
  let parts = host.split(separator: ".").compactMap { UInt8($0) }
  guard parts.count == 4, parts.map(String.init).joined(separator: ".") == host,
    parts[0] == 10 || (parts[0] == 172 && (16...31).contains(parts[1]))
      || (parts[0] == 192 && parts[1] == 168)
  else { return false }
  return true
}

final class Discovery: NSObject, ObservableObject, NetServiceBrowserDelegate, NetServiceDelegate {
  let browser = NetServiceBrowser()
  var services: [String: NetService] = [:]
  @Published var hosts: [String: URL] = [:]
  override init() {
    super.init()
    browser.delegate = self
  }
  func search() {
    browser.stop()
    services.values.forEach { $0.stop() }
    services.removeAll()
    hosts.removeAll()
    browser.searchForServices(ofType: "_oakroam._tcp.", inDomain: "local.")
  }
  func netServiceBrowser(
    _ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool
  ) {
    services[service.name] = service
    service.delegate = self
    service.resolve(withTimeout: 6)
  }
  func netServiceBrowser(
    _ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool
  ) {
    services.removeValue(forKey: service.name)?.stop()
    hosts.removeValue(forKey: service.name)
  }
  func netServiceDidResolveAddress(_ service: NetService) {
    guard let txt = service.txtRecordData(),
      let value = NetService.dictionary(fromTXTRecord: txt)["ip"],
      let ip = String(data: value, encoding: .utf8),
      let url = libraryURL("http://\(ip):\(service.port)/projects")
    else { return }
    hosts[service.name] = url
  }
}

func libraryURL(_ raw: String) -> URL? {
  guard let url = URL(string: raw), url.scheme == "http", url.port == 3003, url.path == "/projects",
    url.query == nil, url.fragment == nil, url.user == nil, url.password == nil,
    let host = url.host, privateAddress(host)
  else { return nil }
  return url
}

struct Library: UIViewRepresentable {
  let url: URL
  let select: (URL?) -> Void
  func makeCoordinator() -> Delegate { Delegate(self) }
  func makeUIView(context: Context) -> WKWebView {
    let web = WKWebView()
    web.navigationDelegate = context.coordinator
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.isOpaque = false
    web.load(URLRequest(url: url))
    return web
  }
  func updateUIView(_ view: WKWebView, context: Context) {}
  static func dismantleUIView(_ view: WKWebView, coordinator: Delegate) {
    view.navigationDelegate = nil
    view.stopLoading()
  }
  final class Delegate: NSObject, WKNavigationDelegate {
    let page: Library
    init(_ page: Library) { self.page = page }
    func webView(
      _ web: WKWebView, decidePolicyFor action: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
      guard action.targetFrame?.isMainFrame == true, let dest = action.request.url else {
        decisionHandler(.cancel)
        return
      }
      if dest == page.url {
        decisionHandler(.allow)
        return
      }
      decisionHandler(.cancel)
      guard dest.host == page.url.host else { return }
      if dest.path == "/leave" {
        page.select(nil)
      } else if let join = pairingURL(dest.absoluteString) {
        page.select(join)
      }
    }
    func webView(
      _ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
      withError error: Error
    ) {
      if (error as NSError).code != NSURLErrorCancelled { page.select(nil) }
    }
    func webViewWebContentProcessDidTerminate(_ web: WKWebView) { web.reload() }
  }
}

@main
struct RoamApp: App {
  var body: some Scene { WindowGroup { Home().preferredColorScheme(.dark) } }
}

struct Home: View {
  @State private var link: URL?
  @StateObject private var discovery = Discovery()
  @State private var library: URL?
  @State private var automatic = true
  @Environment(\.scenePhase) private var phase
  @AppStorage("lastComputer") private var last = ""
  func browse(_ address: URL) {
    automatic = false
    error = ""
    library = address
    last = address.absoluteString
  }
  @State private var scanning = false
  @State private var error = ""
  @State private var input = ""
  func join(_ value: String) {
    scanning = false
    guard let url = pairingURL(value.trimmingCharacters(in: .whitespacesAndNewlines)) else {
      error = "请扫描电脑上「连接手机」的配对码"
      return
    }
    error = ""
    input = ""
    automatic = false
    library = nil
    link = url
  }
  var body: some View {
    Group {
      if let link {
        Monitor(link: link) { message in
          self.link = nil
          self.error = message
        }.id(link).ignoresSafeArea().statusBarHidden().persistentSystemOverlays(.hidden)
      } else if let library {
        Library(url: library) { target in
          if let target {
            self.link = target
          } else {
            self.library = nil
            automatic = false
            discovery.search()
          }
        }.id(library).ignoresSafeArea()
      } else {
        ScrollView {
          VStack(spacing: 20) {
            Image(systemName: "viewfinder").font(.system(size: 50, weight: .light)).padding(
              .top, 32)
            Text("栎庭漫游").font(.largeTitle.bold())
            HStack {
              Text(discovery.hosts.isEmpty ? "正在查找同一 Wi-Fi 的导演台…" : "选择电脑").foregroundStyle(
                .secondary)
              Button("刷新") {
                automatic = true
                discovery.search()
              }
            }
            ForEach(discovery.hosts.keys.sorted(), id: \.self) { name in
              Button {
                if let url = discovery.hosts[name] { browse(url) }
              } label: {
                Label(name, systemImage: "desktopcomputer").frame(maxWidth: .infinity)
              }.buttonStyle(.borderedProminent).controlSize(.large)
            }
            if discovery.hosts.isEmpty, let previous = libraryURL(last) {
              Button("连接上次的电脑") { browse(previous) }
            }
            if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
              Button {
                scanning = true
              } label: {
                Label("扫码连接", systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity)
              }.buttonStyle(.borderedProminent).controlSize(.large)
            }
            HStack {
              TextField("粘贴配对链接", text: $input).textFieldStyle(.roundedBorder).keyboardType(.URL)
                .autocorrectionDisabled().textInputAutocapitalization(.never)
              Button("连接") { join(input) }.disabled(input.isEmpty)
            }
            Text(error).foregroundStyle(.orange)
          }.multilineTextAlignment(.center).frame(maxWidth: 420).padding(26)
        }
        .sheet(isPresented: $scanning) {
          NavigationStack {
            Scanner(
              join: join,
              fail: {
                scanning = false
                error = "请允许相机权限，或粘贴配对链接"
              }
            )
            .navigationTitle("扫描电脑配对码").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("取消") { scanning = false } }
          }
        }
      }
    }
    .onAppear { discovery.search() }
    .onChange(of: phase) { _, value in
      if value == .active && library == nil && link == nil {
        discovery.search()
      } else if value == .background {
        discovery.browser.stop()
      }
    }
    .task(id: discovery.hosts) {
      try? await Task.sleep(for: .milliseconds(600))
      guard !Task.isCancelled, automatic, !scanning, link == nil, library == nil, input.isEmpty
      else { return }
      let targets = Array(discovery.hosts.values)
      if let target = targets.first(where: { $0.absoluteString == last })
        ?? (targets.count == 1 ? targets.first : nil)
      {
        browse(target)
      }
    }
    .onOpenURL { url in
      guard url.scheme == "oakroam", url.host == "connect",
        let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(
          where: { $0.name == "url" })?.value
      else { return }
      join(value)
    }
    #if DEBUG && targetEnvironment(simulator)
      .onAppear { if let test = ProcessInfo.processInfo.environment["ROAM_PAIR"] { join(test) } }
    #endif
  }
}

struct Scanner: UIViewControllerRepresentable {
  let join: (String) -> Void
  let fail: () -> Void
  func makeCoordinator() -> Delegate { Delegate(join) }
  func makeUIViewController(context: Context) -> DataScannerViewController {
    let scanner = DataScannerViewController(
      recognizedDataTypes: [.barcode(symbologies: [.qr])], recognizesMultipleItems: false,
      isHighlightingEnabled: true)
    scanner.delegate = context.coordinator
    Task { @MainActor in
      do { try scanner.startScanning() } catch { fail() }
    }
    return scanner
  }
  func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
  final class Delegate: NSObject, DataScannerViewControllerDelegate {
    let join: (String) -> Void
    init(_ join: @escaping (String) -> Void) { self.join = join }
    func dataScanner(
      _ scanner: DataScannerViewController, didAdd items: [RecognizedItem],
      allItems: [RecognizedItem]
    ) {
      if case .barcode(let barcode) = items.first, let value = barcode.payloadStringValue {
        scanner.stopScanning()
        join(value)
      }
    }
  }
}

struct Monitor: UIViewRepresentable {
  let link: URL
  let leave: (String) -> Void
  func makeCoordinator() -> Bridge { Bridge(link, leave) }
  func makeUIView(context: Context) -> WKWebView {
    let config = WKWebViewConfiguration()
    config.allowsInlineMediaPlayback = true
    config.mediaTypesRequiringUserActionForPlayback = []
    config.userContentController.add(context.coordinator, name: "oakMotion")
    let web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = context.coordinator
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.scrollView.bounces = false
    context.coordinator.web = web
    web.load(URLRequest(url: link))
    return web
  }
  func updateUIView(_ web: WKWebView, context: Context) {}
  static func dismantleUIView(_ web: WKWebView, coordinator: Bridge) {
    coordinator.stop()
    web.configuration.userContentController.removeScriptMessageHandler(forName: "oakMotion")
    web.stopLoading()
  }
}

@MainActor final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  let link: URL
  let leave: (String) -> Void
  let motion = CMMotionManager()
  weak var web: WKWebView?
  var allowed = false
  var pending = false
  init(_ link: URL, _ leave: @escaping (String) -> Void) {
    self.link = link
    self.leave = leave
    super.init()
    NotificationCenter.default.addObserver(
      self, selector: #selector(stop), name: UIApplication.willResignActiveNotification, object: nil
    )
  }
  @objc func stop() {
    motion.stopDeviceMotionUpdates()
    pending = false
  }
  func valid(_ url: URL?) -> Bool {
    guard let url else { return false }
    return url.scheme == link.scheme && url.host == link.host && url.port == link.port
      && (url == link || url.path == "/phone")
  }
  func webView(
    _ web: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    decisionHandler(
      action.targetFrame?.isMainFrame == true && valid(action.request.url) ? .allow : .cancel)
  }
  func webView(
    _ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    if let http = response.response as? HTTPURLResponse, http.statusCode >= 400 {
      decisionHandler(.cancel)
      leave("配对已过期，请在电脑生成新码")
    } else {
      decisionHandler(.allow)
    }
  }
  func webView(
    _ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) {
    guard (error as NSError).code != NSURLErrorCancelled else { return }
    leave("无法连接，请允许本地网络访问并检查电脑配对")
  }
  func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
    stop()
    web.reload()
  }
  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, valid(message.frameInfo.request.url),
      web?.url?.path == "/phone",
      let command = message.body as? String
    else { return }
    if command == "exit" {
      stop()
      leave("")
      return
    }
    if command == "stop" {
      stop()
      return
    }
    if command == "pulse" {
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      return
    }
    guard command == "start", UIApplication.shared.applicationState == .active else { return }
    guard motion.isDeviceMotionAvailable else {
      unavailable()
      return
    }
    if allowed {
      start()
      return
    }
    let ask = UIAlertController(
      title: "使用陀螺仪调整视角？", message: "仅在本次漫游开启时向当前配对页面提供手机转动数据。", preferredStyle: .alert)
    ask.addAction(
      UIAlertAction(title: "取消", style: .cancel) { [weak self] _ in self?.unavailable() })
    ask.addAction(
      UIAlertAction(title: "允许", style: .default) { [weak self] _ in
        self?.allowed = true
        self?.start()
      })
    web?.window?.rootViewController?.present(ask, animated: true)
  }
  func unavailable() {
    stop()
    web?.evaluateJavaScript("window.dispatchEvent(new Event('oakUnavailable'))")
  }
  func start() {
    guard UIApplication.shared.applicationState == .active, !motion.isDeviceMotionActive else {
      return
    }
    motion.deviceMotionUpdateInterval = 1.0 / 60.0
    motion.startDeviceMotionUpdates(to: .main) { [weak self] sample, error in
      guard let self, let web = self.web, self.motion.isDeviceMotionActive, !self.pending else {
        return
      }
      guard let sample, error == nil else {
        self.unavailable()
        return
      }
      let rate = sample.rotationRate
      self.pending = true
      web.callAsyncJavaScript(
        "window.dispatchEvent(new CustomEvent('oakRate',{detail:[x,y,t]}))",
        arguments: [
          "x": rate.x * 180 / Double.pi, "y": rate.y * 180 / Double.pi, "t": sample.timestamp,
        ],
        in: nil, in: .page
      ) { [weak self] _ in self?.pending = false }
    }
  }
}
