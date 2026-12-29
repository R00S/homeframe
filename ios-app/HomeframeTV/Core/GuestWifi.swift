import CoreGraphics
import CoreImage
import Foundation

/// The guests' Wi-Fi card (#370; the server's moments/wifi.py `card_for_tv`),
/// as the Android TV app's GuestWifi.kt reads it. A TV the admin ticked, or a
/// Guest TV, has `wifi: true` in its config and a Wi-Fi tile on the home
/// screen; the card is asked for when the screen opens (`tv_wifi` over the
/// socket, backend tv/ha_proxy.py), so the password is never in the config.
/// The server decides whether the password is shown in words (not on a Kid or
/// Guest TV unless the house allows it); the code's text is the server's,
/// escaped and quoted there as phones read it. This app only draws it.
struct WifiCard: Equatable {
    var ssid: String
    var security: String
    /// What the code carries: `WIFI:T:WPA;S:…;P:…;;`.
    var qr: String
    /// The password in words: empty when the server left it out.
    var password = ""
    /// The network does not announce its name.
    var hidden = false

    /// The code only: say how to get on without a camera.
    var asks: Bool { password.isEmpty && security != "nopass" }

    /// The card in a `tv_answer` to `tv_wifi`; nil when the server said no or did not answer.
    init?(answer: J?) {
        guard let answer, answer["ok"].bool == true else { return nil }
        let w = answer["wifi"]
        ssid = w["ssid"].str
        qr = w["qr"].str
        guard !ssid.isEmpty, qr.hasPrefix("WIFI:") else { return nil }
        security = w["security"].string ?? "WPA"
        password = w["password"].str
        hidden = w["hidden"].bool ?? false
    }
}

/// A QR code's modules, dark or light, `size` by `size`, without the quiet zone.
struct QRModules: Equatable {
    let size: Int
    let dark: [Bool]

    func isDark(_ x: Int, _ y: Int) -> Bool { dark[y * size + x] }

    /// The light border a scanner needs around the code, in modules.
    static let quiet = 4

    /// The code for `text` at the screens' level (M), by tvOS's own generator;
    /// nil when it cannot be made. Plain ASCII goes in as it is; anything else
    /// as UTF-8, which phones' cameras read ("Café" stays "Café").
    static func make(_ text: String) -> QRModules? {
        guard !text.isEmpty,
              let data = text.data(using: text.allSatisfy(\.isASCII) ? .isoLatin1 : .utf8),
              let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(data, forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let image = filter.outputImage else { return nil }
        // One pixel a module, with the generator's own light border around it.
        let width = Int(image.extent.width), height = Int(image.extent.height)
        guard width > 0, width == height else { return nil }
        var pixels = [UInt8](repeating: 255, count: width * height * 4)
        let context = CIContext(options: [.useSoftwareRenderer: true])
        context.render(image, toBitmap: &pixels, rowBytes: width * 4,
                       bounds: image.extent, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
        let darkAt = { (x: Int, y: Int) in pixels[(y * width + x) * 4] < 128 }
        // The code's own edge: its finder patterns reach every side.
        var low = width, high = -1
        for y in 0..<height {
            for x in 0..<width where darkAt(x, y) {
                low = min(low, x, y)
                high = max(high, x, y)
            }
        }
        guard high >= low else { return nil }
        let size = high - low + 1
        var dark = [Bool](repeating: false, count: size * size)
        for y in 0..<size {
            for x in 0..<size { dark[y * size + x] = darkAt(low + x, low + y) }
        }
        return QRModules(size: size, dark: dark)
    }
}
