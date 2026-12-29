// Clicks the simulator's screen with the Mac's own mouse, at a share of its
// window: swift sim-click.swift 0.39 0.74
import CoreGraphics
import Foundation

let across = Double(CommandLine.arguments[1])!, down = Double(CommandLine.arguments[2])!
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
let frames = windows
  .filter { $0[kCGWindowOwnerName as String] as? String == "Simulator" && $0[kCGWindowLayer as String] as? Int == 0 }
  .compactMap { $0[kCGWindowBounds as String] as? [String: Double] }
guard let box = frames.max(by: { $0["Height"]! < $1["Height"]! }) else { print("no simulator window"); exit(1) }
let bar = 28.0
let at = CGPoint(x: box["X"]! + box["Width"]! * across, y: box["Y"]! + bar + (box["Height"]! - bar) * down)
print("window \(box), click at \(at)")
for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
  CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cghidEventTap)
  usleep(150_000)
}
