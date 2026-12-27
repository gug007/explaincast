// ocr <language>[,<language>...] <image>... : prints "<image>\t<text>" for every
// line of text Vision reads in each image, images in the order given, once for
// each language.
// ocr --languages : prints the languages this macOS has.
import AppKit
import Foundation
import Vision

func request(_ languages: [String]? = nil) -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    if let languages { request.recognitionLanguages = languages }
    return request
}

let args = Array(CommandLine.arguments.dropFirst())
if args.first == "--languages" {
    print(try request().supportedRecognitionLanguages().joined(separator: " "))
    exit(0)
}

let files = Array(args.dropFirst())
for language in args[0].split(separator: ",").map(String.init) {
    var found = [[String]](repeating: [], count: files.count)
    var failure: Error?
    let lock = NSLock()

    DispatchQueue.concurrentPerform(iterations: files.count) { i in
        guard let image = NSImage(contentsOfFile: files[i]),
              let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
        let request = request([language])
        do {
            try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])
        } catch {
            lock.withLock { failure = error }
        }
        let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        lock.withLock { found[i] = lines }
    }

    if let failure {
        FileHandle.standardError.write(Data("\(language): \(failure.localizedDescription)\n".utf8))
        exit(1)
    }
    for (i, file) in files.enumerated() {
        for line in found[i] { print("\(file)\t\(line)") }
    }
}
