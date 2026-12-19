import SwiftUI
import AVKit
import Combine

struct Channel: Identifiable, Decodable {
    let id, name, group: String
    let available: Bool
    let version: String?
    let qualities: [Int]?
}
struct Catalog: Decodable { let channels: [Channel]; let viewer: String?; let iosBuild: Int? }
struct Viewer: Decodable { let name: String }

@MainActor final class Television: ObservableObject {
    let player = AVPlayer()
    static let bundled: URL = {
        let domain = Bundle.main.object(forInfoDictionaryKey: "TVDomain") as? String ?? ""
        return URL(string: domain.isEmpty ? "https://localhost" : "https://" + domain)!
    }()
    var base: URL {
        if Self.bundled.host != "localhost" { return Self.bundled }
        return URL(string: UserDefaults.standard.string(forKey: "viewerSite") ?? "") ?? Self.bundled
    }
    @Published var channels: [Channel] = []
    @Published var user = ""
    @Published var now: Channel?
    @Published var preferred = 0
    var heights: [Int] { channels.first { $0.id == now?.id }?.qualities ?? [] }
    func setHeight(_ height: Int) {
        preferred = height
        if let channel = now {
            attempts = 0
            play(channel, resume: true)
        }
    }
    private func applyHeight(_ height: Int) {
        player.currentItem?.preferredMaximumResolution = height > 0 ? CGSize(width: CGFloat(height) * 2, height: CGFloat(height)) : .zero
    }
    @Published var message = "正在同步频道…"
    private var retry: Task<Void,Never>?
    private var stall: Task<Void,Never>?
    private var attempts = 0
    private var observer: AnyCancellable?
    private var revision = 0
    @Published var updateAvailable = false
    private var refreshing: Int?
    private var lastVersion: String?
    private var offline = false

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
        guard refreshing != previous else { return }
        refreshing = previous
        defer { if refreshing == previous { refreshing = nil } }
        do {
            let catalog: Catalog = try await request("api/channels")
            guard previous == revision else { return }
            let installed = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
            updateAvailable = (catalog.iosBuild ?? 0) > (Int(installed) ?? 0)
            user = catalog.viewer ?? user
            channels = catalog.channels.filter { $0.available }
            if let current = now {
                if let latest = catalog.channels.first(where: { $0.id == current.id }) {
                    let changed = lastVersion != nil && latest.version != nil && lastVersion != latest.version
                    if latest.available {
                        if (offline || changed) && (retry != nil || player.currentItem?.status == .failed) {
                            attempts = 0
                            play(latest, resume: true)
                        }
                        lastVersion = latest.version
                    }
                    offline = !latest.available
                } else { stop() }
            }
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
        stall?.cancel()
        stall = nil
        retry?.cancel()
        retry = nil
        observer = nil
        player.replaceCurrentItem(with: nil)
        now = nil
    }
    func play(_ channel: Channel, resume: Bool = false) {
        stop()
        if !resume { attempts = 0; preferred = 0; lastVersion = channel.version; offline = false }
        now = channel
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        message = "正在连接 " + channel.name
        let route = attempts == 0 ? "mobile" : (attempts % 2 == 1 ? "safe" : "live")
        let path = preferred > 0 && attempts == 0 ? "select/\(channel.id)/\(preferred)" : route + "/" + channel.id
        let url = base.appendingPathComponent(path + ".m3u8")
        let cookies = HTTPCookieStorage.shared.cookies(for: url) ?? []
        let asset = AVURLAsset(url: url, options: [AVURLAssetHTTPCookiesKey: cookies])
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 3
        observer = item.publisher(for: \.status).receive(on: DispatchQueue.main).sink { [weak self, weak item] state in
            guard let self, let item, self.player.currentItem === item else { return }
            if state == .failed { self.reconnect() }
            if state == .readyToPlay { self.player.playImmediately(atRate: 1); Task { await self.refresh() } }
        }
        player.replaceCurrentItem(with: item)
        applyHeight(preferred)
        player.play()
    }
    func playbackChanged(_ state: AVPlayer.TimeControlStatus) {
        stall?.cancel()
        guard let item = player.currentItem, let channel = now else { return }
        if state == .playing {
            item.preferredForwardBufferDuration = 12
            attempts = 0
            retry?.cancel()
            retry = nil
            message = channel.name + " · 直播中"
        } else if state == .waitingToPlayAtSpecifiedRate {
            message = "正在缓冲 " + channel.name
            stall = Task { [weak self, weak item] in
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                guard !Task.isCancelled, let self, let item,
                      self.player.currentItem === item,
                      self.player.timeControlStatus == .waitingToPlayAtSpecifiedRate else { return }
                self.reconnect()
            }
        }
    }
    func reconnect() {
        guard let channel = now, retry == nil else { return }
        let delay = min(20, 1 << min(attempts,5))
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
    var body: some Scene { WindowGroup { LaunchScreen().preferredColorScheme(.dark) } }
}

@MainActor struct LaunchScreen: View {
    @AppStorage("viewerSite") private var site = ""
    @State private var host = ""
    private var origin: String? {
        let input = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let value = input.hasPrefix("https://") ? input : "https://" + input
        guard let url = URL(string: value), let domain = url.host, domain.contains("."),
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.path.isEmpty || url.path == "/" else { return nil }
        return "https://" + domain + (url.port.map { ":" + String($0) } ?? "")
    }
    var body: some View {
        if Television.bundled.host == "localhost" && site.isEmpty {
            NavigationStack {
                Form {
                    Section("输入你信任的晴空电视站点域名") {
                        TextField("tv.example.com", text: $host).keyboardType(.URL)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button("连接站点") { if let value = origin { site = value } }
                            .disabled(origin == nil)
                    }
                }.navigationTitle("晴空电视")
            }
        } else { TVScreen() }
    }
}
struct TVScreen: View {
    @StateObject private var tv = Television()
    @AppStorage("viewerSite") private var site = ""
    @State private var query = ""
    @State private var name = ""
    @State private var password = ""
    @State private var login = false
    @State private var busy = false
    @Environment(\.scenePhase) var phase
    let accent = Color(red:0.70, green:0.96, blue:0.49)
    @State private var selected = "全部"
    @Environment(\.verticalSizeClass) private var vertical
    private var groups: [String] {
        ["全部"] + Array(Set(tv.channels.map { $0.group })).sorted()
    }
    private var filtered: [Channel] {
        tv.channels.filter { channel in
            if !query.isEmpty {
                return (channel.name + channel.group + channel.id).localizedCaseInsensitiveContains(query)
            }
            return selected == "全部" || selected == channel.group
        }
    }
    private var guide: some View {
        VStack(spacing: 10) {
            TextField("搜索频道或地区", text: $query)
                .textFieldStyle(.roundedBorder).padding(.horizontal)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(groups, id: \.self) { group in
                        Button(group) { selected = group; query = "" }
                            .font(.subheadline.bold())
                            .foregroundColor(selected == group ? Color.black : Color.white)
                            .padding(.horizontal, 16).padding(.vertical, 9)
                            .background(selected == group ? accent : Color.white.opacity(0.08), in: Capsule())
                    }
                }.padding(.horizontal)
            }
            ScrollView {
            if filtered.isEmpty {
                Text(query.isEmpty ? "暂无可播频道，下拉刷新" : "没有找到相关频道")
                    .foregroundColor(.secondary).padding()
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 146), spacing: 10)], spacing: 10) {
                ForEach(filtered) { channel in
                    let active = tv.now?.id == channel.id
                    Button { tv.play(channel) } label: {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(channel.name).font(.headline).foregroundColor(.white)
                                .lineLimit(1).minimumScaleFactor(0.75)
                            HStack {
                                Text(channel.group).font(.caption).foregroundColor(.secondary)
                                Spacer()
                                Image(systemName: active ? "waveform" : "play.circle.fill")
                            }
                        }.padding(14).background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 14))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(active ? accent : .clear))
                    }
                }
            }.padding(.horizontal)
            }.id(selected + ":" + query).scrollDismissesKeyboard(.immediately).refreshable { await tv.refresh() }
        }
        .onChange(of: groups) { updated in if !updated.contains(selected) { selected = "全部" } }
    }
    private var credentials: some View {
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
    private var screen: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if tv.now != nil {
                    VideoPlayer(player:tv.player).aspectRatio(16/9, contentMode:.fit)
                        .frame(maxHeight: vertical == .compact ? .infinity : 360)
                }
                HStack {
                    Text(tv.message).font(.subheadline).foregroundColor(accent)
                    Spacer()
                    if tv.updateAvailable {
                        Link("更新", destination: tv.base.appendingPathComponent("apps"))
                    }
                    if tv.now != nil {
                        Button("收起") { tv.stop(); tv.message = "选择频道开始观看" }
                    } else {
                        Text(String(tv.channels.count) + " 个频道").font(.caption).foregroundColor(.secondary)
                    }
                }.padding(.horizontal)
                if vertical != .compact || tv.now == nil { guide }
            }
            .navigationTitle("晴空电视").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 6) {
                        Image("Brand").resizable().frame(width: 28, height: 28).clipShape(RoundedRectangle(cornerRadius: 7))
                        Text("晴空电视").font(.headline)
                    }
                }
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                if Television.bundled.host == "localhost" && tv.user.isEmpty {
                    Button("站点") { tv.stop(); site = "" }
                }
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
            }
            .sheet(isPresented:$login) {
                credentials
            }
        }
    }
    var body: some View {
        screen
        .tint(accent)
        .task(id:phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await tv.refresh()
                try? await Task.sleep(nanoseconds:5_000_000_000)
            }
        }
        .onReceive(tv.player.publisher(for: \.timeControlStatus).receive(on: DispatchQueue.main)) { state in
            tv.playbackChanged(state)
        }
        .onReceive(NotificationCenter.default.publisher(for:.AVPlayerItemFailedToPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem, item === tv.player.currentItem { tv.reconnect() }
        }
        .onReceive(NotificationCenter.default.publisher(for:.AVPlayerItemDidPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem, item === tv.player.currentItem { tv.reconnect() }
        }
    }
}
