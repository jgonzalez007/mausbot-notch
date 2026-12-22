import Foundation
import CoreGraphics
import Darwin

/// Tells the bridge when the Mac is in Focus or sharing its screen, so quiet previews wait in
/// the notch's Missed list instead of popping up (POST /api/quiet). Also re-syncs pending bot
/// threads after the Mac wakes (POST /api/resync), since timers and polls stall while asleep.
///
/// Focus: macOS has no public "is Focus on" API for apps outside the Communication Notifications
/// entitlement, so this reads the system's Focus assertions file. That file needs Full Disk Access;
/// without it Focus is reported as unknown and nothing changes (a Shortcuts automation can call
/// /api/quiet instead).
/// Screen sharing: a mirrored display (presenting), or a known screen-share helper running.
enum QuietDetection {
    /// Process names that only run while a screen is being shared or presented.
    static let sharingProcessNames: Set<String> = [
        "CptHost",            // Zoom while sharing
        "caphost",            // Zoom (newer builds)
        "ScreenSharingAgent", // macOS Screen Sharing session
        "SSInvitationAgent"   // macOS Screen Sharing invitation in progress
    ]

    /// Parses ~/Library/DoNotDisturb/DB/Assertions.json. Returns nil if the shape isn't known.
    /// A Focus that is on has at least one store assertion record.
    static func focusIsOn(assertionsJSON data: Data) -> Bool? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let stores = root["data"] as? [[String: Any]] else { return nil }
        for store in stores {
            if let records = store["storeAssertionRecords"] as? [Any], !records.isEmpty { return true }
        }
        return false
    }

    static func sharing(runningProcessNames: Set<String>, mirrored: Bool) -> Bool {
        return mirrored || !runningProcessNames.isDisjoint(with: sharingProcessNames)
    }
}

final class QuietMonitor {
    private let port: Int
    private let token: () -> String?
    private var timer: Timer?
    private var lastSent: [String: Bool] = [:]
    private var wakeObserver: NSObjectProtocol?

    init(port: Int, token: @escaping () -> String?) {
        self.port = port
        self.token = token
    }

    func start(workspaceCenter: NotificationCenter, wakeName: Notification.Name) {
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.check() }
        check()
        wakeObserver = workspaceCenter.addObserver(forName: wakeName, object: nil, queue: .main) { [weak self] _ in
            self?.post(path: "/api/resync", body: [:])
            self?.lastSent = [:] // the bridge may have restarted while asleep: tell it again
            self?.check()
        }
    }

    private func check() {
        DispatchQueue.global(qos: .utility).async { [weak self] in
            guard let self = self else { return }
            let focus = Self.readFocus()
            let sharing = QuietDetection.sharing(runningProcessNames: Self.runningProcessNames(), mirrored: Self.anyDisplayMirrored())
            DispatchQueue.main.async {
                if let focus = focus { self.send(source: "focus", on: focus) }
                self.send(source: "sharing", on: sharing)
            }
        }
    }

    private func send(source: String, on: Bool) {
        guard lastSent[source] != on else { return }
        lastSent[source] = on
        post(path: "/api/quiet", body: ["source": source, "on": on]) { [weak self] ok in
            if !ok { DispatchQueue.main.async { self?.lastSent[source] = nil } } // retry on the next check
        }
    }

    private func post(path: String, body: [String: Any], completion: ((Bool) -> Void)? = nil) {
        guard let url = URL(string: "http://127.0.0.1:\(port)\(path)"), let token = token(), !token.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: body) else {
            completion?(false)
            return
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 5
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = data
        URLSession.shared.dataTask(with: req) { _, response, _ in
            completion?((response as? HTTPURLResponse)?.statusCode == 200)
        }.resume()
    }

    private static func readFocus() -> Bool? {
        let path = NSHomeDirectory() + "/Library/DoNotDisturb/DB/Assertions.json"
        guard let data = FileManager.default.contents(atPath: path) else { return nil } // no Full Disk Access
        return QuietDetection.focusIsOn(assertionsJSON: data)
    }

    private static func anyDisplayMirrored() -> Bool {
        var count: UInt32 = 0
        guard CGGetOnlineDisplayList(0, nil, &count) == .success, count > 0 else { return false }
        var displays = [CGDirectDisplayID](repeating: 0, count: Int(count))
        guard CGGetOnlineDisplayList(count, &displays, &count) == .success else { return false }
        return displays.prefix(Int(count)).contains { CGDisplayIsInMirrorSet($0) != 0 }
    }

    private static func runningProcessNames() -> Set<String> {
        let capacity = proc_listallpids(nil, 0)
        guard capacity > 0 else { return [] }
        var pids = [pid_t](repeating: 0, count: Int(capacity) + 32)
        let found = pids.withUnsafeMutableBufferPointer { buf in
            proc_listallpids(buf.baseAddress, Int32(buf.count * MemoryLayout<pid_t>.size))
        }
        guard found > 0 else { return [] }
        var names = Set<String>()
        var nameBuf = [CChar](repeating: 0, count: 256)
        for pid in pids.prefix(Int(found)) where pid > 0 {
            if proc_name(pid, &nameBuf, UInt32(nameBuf.count)) > 0 {
                let name = String(cString: nameBuf)
                if QuietDetection.sharingProcessNames.contains(name) { names.insert(name) }
            }
        }
        return names
    }
}
