// Clicks the simulator's screen with the Mac's own mouse, at a share of its
// window, holding the button down for some seconds:
// swift sim-click.swift 0.39 0.74 0.3
import CoreGraphics
import Foundation

let across = Double(CommandLine.arguments[1])!, down = Double(CommandLine.arguments[2])!
let hold = CommandLine.arguments.count > 3 ? Double(CommandLine.arguments[3])! : 0.15
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
func send(_ type: CGEventType, _ at: CGPoint, then wait: Double) {
  CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cghidEventTap)
  usleep(UInt32(wait * 1_000_000))
}
// The mouse comes from a little way off, so a second click at the same spot
// is a real move too.
func click(_ at: CGPoint, hold: Double = 0.15) {
  send(.mouseMoved, CGPoint(x: at.x + 6, y: at.y + 6), then: 0.15)
  send(.mouseMoved, at, then: 0.3)
  send(.leftMouseDown, at, then: hold)
  send(.leftMouseUp, at, then: 0.15)
}
// A question from the Mac itself ("Allow ... to find devices on local
// networks?") stands over everything and takes the click. Its left button,
// "Don't Allow", puts it away.
for window in windows where window[kCGWindowOwnerName as String] as? String == "UserNotificationCenter" {
  guard let ask = window[kCGWindowBounds as String] as? [String: Double], ask["Height"]! > 100 else { continue }
  print("a question from the Mac \(ask), put away")
  click(CGPoint(x: ask["X"]! + ask["Width"]! * 0.27, y: ask["Y"]! + ask["Height"]! * 0.88))
  sleep(2)
}
let frames = windows
  .filter { $0[kCGWindowOwnerName as String] as? String == "Simulator" && $0[kCGWindowLayer as String] as? Int == 0 }
  .compactMap { $0[kCGWindowBounds as String] as? [String: Double] }
guard let box = frames.max(by: { $0["Height"]! < $1["Height"]! }) else { print("no simulator window"); exit(1) }
let bar = 28.0
let at = CGPoint(x: box["X"]! + box["Width"]! * across, y: box["Y"]! + bar + (box["Height"]! - bar) * down)
print("window \(box), click at \(at), held \(hold) s")
click(at, hold: hold)
