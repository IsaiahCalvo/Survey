// Clicks the simulator's screen with the Mac's own mouse, at a share of its
// window: swift sim-click.swift 0.39 0.74
import CoreGraphics
import Foundation

let across = Double(CommandLine.arguments[1])!, down = Double(CommandLine.arguments[2])!
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
func click(_ at: CGPoint) {
  for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cghidEventTap)
    usleep(150_000)
  }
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
print("window \(box), click at \(at)")
click(at)
