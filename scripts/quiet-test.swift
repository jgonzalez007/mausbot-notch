// Focus / screen-sharing detection: swiftc macos/QuietMonitor.swift scripts/quiet-test.swift
import Foundation

@main
enum QuietTest {
    static func check(_ ok: Bool, _ name: String) {
        if !ok { print("FAIL - \(name)"); exit(1) }
        print("ok   - \(name)")
    }

    static func main() {
        let on = #"{"data":[{"storeAssertionRecords":[{"assertionDetails":{"assertionDetailsModeIdentifier":"com.apple.donotdisturb.mode.default"}}]}],"header":{}}"#
        let off = #"{"data":[{"storeAssertionRecords":[]}],"header":{}}"#
        let offNoKey = #"{"data":[{}]}"#
        check(QuietDetection.focusIsOn(assertionsJSON: Data(on.utf8)) == true, "a Focus assertion means Focus is on")
        check(QuietDetection.focusIsOn(assertionsJSON: Data(off.utf8)) == false, "no assertion records means Focus is off")
        check(QuietDetection.focusIsOn(assertionsJSON: Data(offNoKey.utf8)) == false, "a store without records means off")
        check(QuietDetection.focusIsOn(assertionsJSON: Data("nope".utf8)) == nil, "an unknown file is unknown, not off")
        check(QuietDetection.focusIsOn(assertionsJSON: Data(#"{"other":1}"#.utf8)) == nil, "an unknown shape is unknown")
        check(QuietDetection.sharing(runningProcessNames: ["CptHost"], mirrored: false), "Zoom sharing helper means sharing")
        check(QuietDetection.sharing(runningProcessNames: [], mirrored: true), "a mirrored display means presenting")
        check(!QuietDetection.sharing(runningProcessNames: ["Safari"], mirrored: false), "ordinary apps are not sharing")
        print("quiet-test: all assertions passed")
    }
}
