import SwiftUI
import AVKit
import Combine

struct Channel: Identifiable, Decodable {
    let id, name, group: String
    let available: Bool
    let qualities: [Int]?
}
struct Catalog: Decodable { let channels: [Channel] }
struct Viewer: Decodable { let name: String }

@MainActor final class Television: ObservableObject {
    let player = AVPlayer()
    let base = URL(string: "https://" + (Bundle.main.object(forInfoDictionaryKey: "TVDomain") as? String ?? "localhost"))!
    @Published var channels: [Channel] = []
    @Published var user = ""
    @Published var now: Channel?
    @Published var preferred = 0
    var heights: [Int] { channels.first { $0.id == now?.id }?.qualities ?? [] }
    func setHeight(_ height: Int) {
        preferred = height
        player.currentItem?.preferredMaximumResolution = height > 0 ? CGSize(width: CGFloat(height) * 2, height: CGFloat(height)) : .zero
    }
    @Published var message = "正在同步频道…"
    private var retry: Task<Void,Never>?
    private var attempts = 0
    private var observer: AnyCancellable?
    private var revision = 0

    func request<T: Decodable>(_ path: String, _ body: [String:String]? = nil) async throws -> T {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(T.self, from: data)
    }
    func refresh() async {
        let previous = revision
        do {
            let account: Viewer = try await request("api/session")
            let catalog: Catalog = try await request("api/channels")
            guard previous == revision else { return }
            user = account.name
            channels = catalog.channels.filter { $0.available }
            if let current = now, !catalog.channels.contains(where: { $0.id == current.id }) { stop() }
            if now == nil { message = channels.isEmpty ? "暂无可播频道，请登录或下拉刷新" : "选择频道开始观看" }
        } catch { if now == nil { message = "同步失败，请下拉刷新" } }
    }
    func authenticate(_ body: [String:String]) async -> Bool {
        do {
            let account: Viewer = try await request("api/session",body)
            revision += 1
            stop()
            user = account.name
            channels = []
            await refresh()
            return true
        } catch { message = "操作失败，请检查账号或网络"; return false }
    }
    func stop() {
        retry?.cancel()
        retry = nil
        observer = nil
        player.replaceCurrentItem(with: nil)
        now = nil
    }
    func play(_ channel: Channel, resume: Bool = false) {
        stop()
        if !resume { attempts = 0; preferred = 0 }
        now = channel
        message = "正在连接 " + channel.name
        let url = base.appendingPathComponent("live/" + channel.id + ".m3u8")
        let cookies = HTTPCookieStorage.shared.cookies(for: url) ?? []
        let asset = AVURLAsset(url: url, options: [AVURLAssetHTTPCookiesKey: cookies])
        let item = AVPlayerItem(asset: asset)
        observer = item.publisher(for: \.status).receive(on: DispatchQueue.main).sink { [weak self, weak item] state in
            guard let self, let item, self.player.currentItem === item else { return }
            if state == .failed { self.reconnect() }
            if state == .readyToPlay { self.message = channel.name + " · 直播中"; Task { await self.refresh() } }
        }
        player.replaceCurrentItem(with: item)
        setHeight(preferred)
        player.play()
    }
    func reconnect() {
        guard let channel = now, retry == nil else { return }
        let delay = min(20, 2 << min(attempts,4))
        attempts += 1
        message = "连接中断，" + String(delay) + " 秒后重连"
        retry = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay) * 1_000_000_000)
            guard !Task.isCancelled else { return }
            self?.play(channel, resume: true)
        }
    }
}

@main struct QingkongApp: App {
    var body: some Scene { WindowGroup { TVScreen().preferredColorScheme(.dark) } }
}
struct TVScreen: View {
    @StateObject private var tv = Television()
    @State private var query = "", name = "", password = ""
    @State private var login = false, busy = false
    @Environment(\.scenePhase) var phase
    let accent = Color(red:0.70, green:0.96, blue:0.49)
    var body: some View {
        NavigationStack {
            VStack(spacing: 10) {
                VideoPlayer(player:tv.player).aspectRatio(16/9, contentMode:.fit)
                Text(tv.message).font(.subheadline).foregroundColor(accent)
                TextField("搜索频道或地区", text:$query).textFieldStyle(.roundedBorder).padding(.horizontal)
                List(tv.channels.filter { query.isEmpty || ($0.name+$0.group+$0.id).localizedCaseInsensitiveContains(query) }) { channel in
                    Button { tv.play(channel) } label: {
                        HStack {
                            Image(systemName:tv.now?.id == channel.id ? "waveform" : "play.circle")
                            Text(channel.name).foregroundColor(.white)
                            Spacer()
                            Text(channel.group).font(.caption).foregroundColor(.secondary)
                        }.padding(.vertical,5)
                    }
                }.refreshable { await tv.refresh() }
            }
            .navigationTitle("晴空电视").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if tv.heights.count > 1 {
                    Menu(tv.preferred == 0 ? "画质 · 自动" : String(tv.preferred) + "p") {
                        Button("自动") { tv.setHeight(0) }
                        ForEach(tv.heights, id: \.self) { h in
                            Button("最高 " + String(h) + "p") { tv.setHeight(h) }
                        }
                    }
                }
                Button(tv.user.isEmpty ? "登录" : "退出") {
                    if tv.user.isEmpty { login = true }
                    else { Task { _ = await tv.authenticate(["logout":"yes"]) } }
                }
            }
            .sheet(isPresented:$login) {
                Form {
                    Section("观看账号") {
                        TextField("用户名", text:$name).textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username)
                        SecureField("密码", text:$password).textContentType(.password)
                        Button("登录观看") {
                            busy = true
                            Task {
                                let ok = await tv.authenticate(["name":name,"password":password])
                                password = ""; busy = false
                                if ok { login = false }
                            }
                        }.disabled(busy || name.isEmpty || password.isEmpty)
                        Text(tv.message).font(.caption)
                    }
                }.presentationDetents([.medium])
            }
        }
        .tint(accent)
        .task(id:phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await tv.refresh()
                try? await Task.sleep(nanoseconds:30_000_000_000)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for:.AVPlayerItemFailedToPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem, item === tv.player.currentItem { tv.reconnect() }
        }
        .onReceive(NotificationCenter.default.publisher(for:.AVPlayerItemDidPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem, item === tv.player.currentItem { tv.reconnect() }
        }
    }
}
