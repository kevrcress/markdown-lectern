// Renders an SVG to transparent PNGs with AppKit (macOS 14+ reads SVG natively).
// Usage: swift scripts/render-svg.swift <in.svg> <out-prefix> <size>...
// Writes <out-prefix>-<size>.png for each size.
import AppKit

let args = CommandLine.arguments
guard args.count >= 4, let image = NSImage(contentsOfFile: args[1]) else {
  FileHandle.standardError.write("usage: render-svg.swift <in.svg> <out-prefix> <size>...\n".data(using: .utf8)!)
  exit(2)
}
for arg in args.dropFirst(3) {
  guard let size = Int(arg), size > 0,
    let rep = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4,
      hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
    let ctx = NSGraphicsContext(bitmapImageRep: rep)
  else { exit(3) }
  rep.size = NSSize(width: size, height: size)
  NSGraphicsContext.saveGraphicsState()
  ctx.imageInterpolation = .high
  NSGraphicsContext.current = ctx
  NSColor.clear.set()
  NSRect(x: 0, y: 0, width: size, height: size).fill()
  image.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero, operation: .sourceOver, fraction: 1)
  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { exit(4) }
  try png.write(to: URL(fileURLWithPath: "\(args[2])-\(size).png"))
}
