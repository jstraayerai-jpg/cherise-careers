// ─────────────────────────────────────────────────────────────────────────────
//  AfterglowExport — copies the photographs in one Photos album to a folder.
//
//  STATUS: WRITTEN AGAINST APPLE'S DOCUMENTATION. NOT YET COMPILED OR RUN.
//  This file was written on a machine without Swift or macOS. Expect to fix
//  small things on the first build (a renamed argument label, an availability
//  annotation). The logic is deliberately small and conservative for that reason.
//  See ../README.md for the on-device checklist.
//
//  What it does
//    1. Asks for full access to Photos (read) and explains when it is not given.
//    2. Finds the album called "Afterglow" (configurable) — adding a photograph
//       to that album is the parent's "this one may be shared" gesture.
//    3. For every asset in the album that has not been exported before, writes
//       the photograph (and, for a Live Photo, its paired video with the same
//       base name) into the export folder. Originals that live only in iCloud
//       are downloaded: isNetworkAccessAllowed = true.
//    4. Remembers what it exported (a small JSON ledger keyed by the asset's
//       local identifier), so every run is incremental. On macOS 13+ it also
//       keeps a persistent change token and skips the album scan entirely when
//       the library reports no changes since the last run.
//
//  What it never does: modify, delete or add anything in the Photos library;
//  read Photos' internal database; touch any album but the one named.
//
//  Only public PhotoKit API is used:
//    PHPhotoLibrary.authorizationStatus(for:) / requestAuthorization(for:handler:)
//    PHAssetCollection.fetchAssetCollections(with:subtype:options:)
//    PHAsset.fetchAssets(in:options:)
//    PHAssetResource.assetResources(for:)
//    PHAssetResourceManager.writeData(for:toFile:options:completionHandler:)
//    PHPhotoLibrary.currentChangeToken / fetchPersistentChanges(since:)  (macOS 13+)
//
//  Exit codes
//    0  finished (possibly with nothing new)
//    2  Photos access denied or restricted
//    3  Photos access is "limited" — an album cannot be read that way
//    4  the album was not found
//    5  finished, but some photographs could not be exported (they are retried next run)
//    64 bad arguments
// ─────────────────────────────────────────────────────────────────────────────

import Foundation
import Photos

// MARK: - Arguments

struct Options {
    var album = "Afterglow"
    var outDir = ("~/Pictures/Afterglow Export" as NSString).expandingTildeInPath
    var supportDir = ("~/Library/Application Support/Afterglow" as NSString).expandingTildeInPath
    var requestAccessOnly = false
    var originalsOnly = false
    var verbose = false
    var timeoutSeconds = 900
    var maxAssets = 0 // 0 = no limit
}

func usage() -> Never {
    print("""
    AfterglowExport — copy the photographs in a Photos album to a folder.

      afterglow-export [--album "Afterglow"] [--out <folder>] [--support <folder>]
                       [--originals-only] [--max <n>] [--timeout <seconds>]
                       [--request-access] [--verbose]

      --album            the album to read (default: Afterglow)
      --out              where to write files (default: ~/Pictures/Afterglow Export)
      --support          where the ledger and change token live
                         (default: ~/Library/Application Support/Afterglow)
      --originals-only   export the untouched original even when you edited the
                         photograph in Photos (default: export what you see in Photos)
      --max              stop after this many new photographs (0 = all)
      --timeout          seconds to wait for one file, e.g. an iCloud download (default 900)
      --request-access   only ask for Photos access, report the answer, and exit
      --verbose          say more
    """)
    exit(64)
}

func parseOptions() -> Options {
    var o = Options()
    var args = Array(CommandLine.arguments.dropFirst())
    func value(_ name: String) -> String {
        guard !args.isEmpty else {
            FileHandle.standardError.write("\(name) needs a value\n".data(using: .utf8)!)
            exit(64)
        }
        return args.removeFirst()
    }
    while !args.isEmpty {
        let a = args.removeFirst()
        switch a {
        case "--album": o.album = value(a)
        case "--out": o.outDir = (value(a) as NSString).expandingTildeInPath
        case "--support": o.supportDir = (value(a) as NSString).expandingTildeInPath
        case "--max": o.maxAssets = Int(value(a)) ?? 0
        case "--timeout": o.timeoutSeconds = max(30, Int(value(a)) ?? 900)
        case "--originals-only": o.originalsOnly = true
        case "--request-access": o.requestAccessOnly = true
        case "--verbose": o.verbose = true
        case "--help", "-h": usage()
        default:
            // launchd and `open` can add arguments of their own (e.g. -psn_…); ignore those.
            if a.hasPrefix("-psn") { continue }
            FileHandle.standardError.write("Unknown option \(a)\n".data(using: .utf8)!)
            usage()
        }
    }
    return o
}

let options = parseOptions()

func log(_ message: String) {
    let stamp = ISO8601DateFormatter().string(from: Date())
    print("\(stamp)  \(message)")
    fflush(stdout)
}

func note(_ message: String) {
    if options.verbose { log(message) }
}

func fail(_ message: String, code: Int32) -> Never {
    let stamp = ISO8601DateFormatter().string(from: Date())
    FileHandle.standardError.write("\(stamp)  \(message)\n".data(using: .utf8)!)
    exit(code)
}

// MARK: - Authorization

/// Full read access is required: with "limited" access PhotoKit cannot fetch user albums.
func ensureAccess() {
    var status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    if status == .notDetermined {
        // The system shows the prompt; our NSPhotoLibraryUsageDescription is its text.
        let gate = DispatchSemaphore(value: 0)
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { answer in
            status = answer
            gate.signal()
        }
        gate.wait()
    }
    switch status {
    case .authorized:
        note("Photos access: granted.")
    case .limited:
        fail("Photos access is set to “Selected Photos”. Afterglow needs to read one album, which only works with full access. Open System Settings → Privacy & Security → Photos and choose “Full Access” for AfterglowExport. (It only ever reads the “\(options.album)” album.)", code: 3)
    case .denied, .restricted:
        fail("Photos access was not given. Open System Settings → Privacy & Security → Photos and switch AfterglowExport on. If it is not in the list, run this app once by double-clicking it (a job started in the background can be refused without a prompt).", code: 2)
    case .notDetermined:
        fail("macOS did not ask for Photos access. Run AfterglowExport once by double-clicking it, answer the prompt, then try again.", code: 2)
    @unknown default:
        fail("Photos returned an authorization state this version does not know.", code: 2)
    }
}

// MARK: - Ledger (what has been exported)

struct LedgerEntry: Codable {
    var files: [String]
    var exportedAt: Date
    var modified: Date?
}

final class Ledger {
    private let url: URL
    private(set) var entries: [String: LedgerEntry] = [:]

    init(directory: String) {
        url = URL(fileURLWithPath: directory).appendingPathComponent("exported.json")
        if let data = try? Data(contentsOf: url) {
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            entries = (try? decoder.decode([String: LedgerEntry].self, from: data)) ?? [:]
        }
    }

    func has(_ id: String, modified: Date?) -> Bool {
        guard let entry = entries[id] else { return false }
        // An edit in Photos changes modificationDate: export the new look as a new file.
        if let then = entry.modified, let now = modified, now.timeIntervalSince(then) > 1 { return false }
        return true
    }

    func record(_ id: String, files: [String], modified: Date?) {
        entries[id] = LedgerEntry(files: files, exportedAt: Date(), modified: modified)
    }

    func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? encoder.encode(entries) else { return }
        try? data.write(to: url, options: .atomic)
    }
}

// MARK: - Persistent change token (macOS 13+): a cheap "has anything changed?" gate

#if !NO_CHANGE_TOKEN
@available(macOS 13.0, *)
enum ChangeGate {
    static func tokenURL(_ directory: String) -> URL {
        URL(fileURLWithPath: directory).appendingPathComponent("change-token.bin")
    }

    /// True when Photos reports no changes at all since the saved token.
    /// Any doubt (no token, expired token, an error) answers false, which means "scan the album".
    static func nothingChanged(directory: String) -> Bool {
        guard let data = try? Data(contentsOf: tokenURL(directory)),
              let token = try? NSKeyedUnarchiver.unarchivedObject(ofClass: PHPersistentChangeToken.self, from: data)
        else { return false }
        do {
            let changes = try PHPhotoLibrary.shared().fetchPersistentChanges(since: token)
            var count = 0
            changes.enumerateChanges { _, stop in
                count += 1
                stop.pointee = true // one change is enough to know we must look
            }
            return count == 0
        } catch {
            // Tokens expire and details can be unavailable; Apple's advice is to refetch.
            return false
        }
    }

    static func save(directory: String) {
        let token = PHPhotoLibrary.shared().currentChangeToken
        if let data = try? NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: true) {
            try? data.write(to: tokenURL(directory), options: .atomic)
        }
    }
}
#endif

// MARK: - Export

func findAlbum(named name: String) -> PHAssetCollection? {
    let fetch = PHFetchOptions()
    fetch.predicate = NSPredicate(format: "localizedTitle == %@", name)
    let albums = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: fetch)
    if albums.count > 1 {
        log("There are \(albums.count) albums called “\(name)”. Using the first; rename the others to avoid surprises.")
    }
    return albums.firstObject
}

/// Which resources to write for an asset: the still (or the video), plus a Live Photo's paired video.
func resourcesToExport(for asset: PHAsset) -> [PHAssetResource] {
    let all = PHAssetResource.assetResources(for: asset)
    func pick(_ edited: PHAssetResourceType, _ original: PHAssetResourceType) -> PHAssetResource? {
        if !options.originalsOnly, let e = all.first(where: { $0.type == edited }) { return e }
        return all.first(where: { $0.type == original })
    }
    var out: [PHAssetResource] = []
    if asset.mediaType == .image {
        if let still = pick(.fullSizePhoto, .photo) { out.append(still) }
        if asset.mediaSubtypes.contains(.photoLive), let motion = pick(.fullSizePairedVideo, .pairedVideo) { out.append(motion) }
    } else if asset.mediaType == .video {
        if let video = pick(.fullSizeVideo, .video) { out.append(video) }
    }
    return out
}

func originalName(for asset: PHAsset, fallback: String) -> String {
    let all = PHAssetResource.assetResources(for: asset)
    let original = all.first(where: { $0.type == .photo || $0.type == .video })
    return original?.originalFilename ?? fallback
}

/// A short, stable, filename-safe tag from the asset's local identifier ("UUID/L0/001" → first 8 of the UUID).
func shortID(_ localIdentifier: String) -> String {
    let head = localIdentifier.split(separator: "/").first.map(String.init) ?? localIdentifier
    return String(head.replacingOccurrences(of: "-", with: "").prefix(8)).lowercased()
}

func write(_ resource: PHAssetResource, to destination: URL) -> Error? {
    let request = PHAssetResourceRequestOptions()
    request.isNetworkAccessAllowed = true // download the original from iCloud when it is not on this Mac
    // Write under a dot-name first: the sync script ignores dot-files, so it never sees half a file.
    let partial = destination.deletingLastPathComponent().appendingPathComponent(".\(destination.lastPathComponent).partial")
    try? FileManager.default.removeItem(at: partial)

    var failure: Error?
    let gate = DispatchSemaphore(value: 0)
    PHAssetResourceManager.default().writeData(for: resource, toFile: partial, options: request) { error in
        failure = error
        gate.signal()
    }
    if gate.wait(timeout: .now() + .seconds(options.timeoutSeconds)) == .timedOut {
        try? FileManager.default.removeItem(at: partial)
        return NSError(domain: "Afterglow", code: 1, userInfo: [NSLocalizedDescriptionKey: "timed out after \(options.timeoutSeconds) s (a slow iCloud download?)"])
    }
    if let failure = failure {
        try? FileManager.default.removeItem(at: partial)
        return failure
    }
    do {
        try? FileManager.default.removeItem(at: destination)
        try FileManager.default.moveItem(at: partial, to: destination)
        return nil
    } catch {
        return error
    }
}

func export() -> Int32 {
    ensureAccess()
    if options.requestAccessOnly {
        log("Photos access is granted. Nothing was exported (--request-access).")
        return 0
    }

    let fm = FileManager.default
    do {
        try fm.createDirectory(atPath: options.outDir, withIntermediateDirectories: true)
        try fm.createDirectory(atPath: options.supportDir, withIntermediateDirectories: true)
    } catch {
        fail("Could not create \(options.outDir) or \(options.supportDir): \(error.localizedDescription)", code: 64)
    }

    let ledger = Ledger(directory: options.supportDir)

    #if !NO_CHANGE_TOKEN
    if #available(macOS 13.0, *), !ledger.entries.isEmpty, ChangeGate.nothingChanged(directory: options.supportDir) {
        log("Photos reports no changes since the last run. Nothing to export.")
        return 0
    }
    #endif

    guard let album = findAlbum(named: options.album) else {
        fail("No album called “\(options.album)” was found. Create it in Photos (File → New Album), add a photograph, and wait for iCloud Photos to finish syncing on this Mac.", code: 4)
    }

    let sort = PHFetchOptions()
    sort.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
    let assets = PHAsset.fetchAssets(in: album, options: sort)
    note("“\(options.album)” holds \(assets.count) item(s).")

    var exported = 0
    var failed = 0
    var skipped = 0
    let outURL = URL(fileURLWithPath: options.outDir)

    for index in 0 ..< assets.count {
        if options.maxAssets > 0 && exported >= options.maxAssets { break }
        let asset = assets.object(at: index)
        let id = asset.localIdentifier
        if ledger.has(id, modified: asset.modificationDate) {
            skipped += 1
            continue
        }
        let resources = resourcesToExport(for: asset)
        if resources.isEmpty {
            log("Skipping one item: Photos offers no exportable file for it (\(id)).")
            failed += 1
            continue
        }

        // Both halves of a Live Photo share one base name, which is how the server pairs them.
        // Named after the camera's own file (IMG_1234), even when the edited rendition is exported.
        let firstName = originalName(for: asset, fallback: resources[0].originalFilename)
        let stem = (firstName as NSString).deletingPathExtension
        let tag = shortID(id)
        var written: [String] = []
        var problem: Error?
        for resource in resources {
            let ext = (resource.originalFilename as NSString).pathExtension
            let name = "\(stem)__\(tag).\(ext.isEmpty ? "bin" : ext)"
            let destination = outURL.appendingPathComponent(name)
            if let error = write(resource, to: destination) {
                problem = error
                break
            }
            // The file's date becomes the capture date, which the sync script passes on as a hint.
            if let taken = asset.creationDate {
                try? fm.setAttributes([.modificationDate: taken], ofItemAtPath: destination.path)
            }
            written.append(name)
        }
        if let problem = problem {
            failed += 1
            for name in written { try? fm.removeItem(at: outURL.appendingPathComponent(name)) }
            log("Could not export \(firstName): \(problem.localizedDescription). It will be tried again next time.")
            continue
        }
        ledger.record(id, files: written, modified: asset.modificationDate)
        ledger.save() // after every asset: an interrupted run loses nothing
        exported += 1
        log("Exported \(written.joined(separator: " + "))")
    }

    #if !NO_CHANGE_TOKEN
    if #available(macOS 13.0, *), failed == 0 {
        ChangeGate.save(directory: options.supportDir) // only when clean, so failures are retried
    }
    #endif

    log("AfterglowExport: \(assets.count) in the album · \(skipped) already exported · \(exported) exported · \(failed) failed")
    return failed > 0 ? 5 : 0
}

exit(export())
