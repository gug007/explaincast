// macOS's own voices, for a narration the local voice can't speak, all on this Mac:
//   applevoice voices <language>         the voices for "ru", "uk", ..., as JSON
//                                        (quality 1 built-in, 2 enhanced, 3 premium)
//   applevoice say <voice id> <out.wav>  says the text on stdin into a 16-bit WAV
//   applevoice ready <language>          readies Apple's dictation for the language,
//                                        downloading it from Apple once
//   applevoice words <audio> <language>  the words of the audio with their times, as
//                                        JSON, from Apple's on-device dictation
// Dictation needs macOS 26 or later; speaking works on any.
import AVFoundation
import Foundation
import Speech

let args = CommandLine.arguments
func fail(_ message: String, _ code: Int32 = 1) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(code)
}
func printJSON(_ value: Any) {
    let data = try! JSONSerialization.data(withJSONObject: value, options: [])
    print(String(data: data, encoding: .utf8)!)
}
guard args.count >= 3 else { fail("usage: applevoice voices|say|ready|words ...") }

// Says stdin's text into `out`, waiting on the run loop for the synthesizer.
func say(voiceId: String, to out: String) {
    guard let voice = AVSpeechSynthesisVoice(identifier: voiceId) else { fail("macOS has no voice \(voiceId)") }
    let text = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    let synth = AVSpeechSynthesizer()
    var file: AVAudioFile?
    var frames: AVAudioFramePosition = 0
    var done = false
    var error: Error?
    synth.write(utterance) { buffer in
        guard let pcm = buffer as? AVAudioPCMBuffer else { return }
        if pcm.frameLength == 0 { done = true; return }
        do {
            if file == nil {
                let settings: [String: Any] = [
                    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: pcm.format.sampleRate,
                    AVNumberOfChannelsKey: pcm.format.channelCount, AVLinearPCMBitDepthKey: 16,
                    AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
                ]
                file = try AVAudioFile(forWriting: URL(fileURLWithPath: out), settings: settings,
                                       commonFormat: pcm.format.commonFormat, interleaved: pcm.format.isInterleaved)
            }
            try file!.write(from: pcm)
            frames += AVAudioFramePosition(pcm.frameLength)
        } catch let e {
            error = e
            done = true
        }
    }
    let deadline = Date().addingTimeInterval(120)
    while !done && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    if let error { fail("could not write \(out): \(error.localizedDescription)") }
    // A sandbox around the command lets the synthesizer run and gives no sound.
    if frames == 0 { fail("macOS gave no sound for the line; a sandbox around this command blocks speech, so run it outside one", 3) }
}

switch args[1] {
case "voices":
    let language = args[2].lowercased()
    let voices = AVSpeechSynthesisVoice.speechVoices().filter {
        $0.language.lowercased() == language || $0.language.lowercased().hasPrefix(language + "-")
    }
    printJSON(voices.map { ["id": $0.identifier, "name": $0.name, "language": $0.language, "quality": $0.quality.rawValue] })

case "say":
    guard args.count >= 4 else { fail("usage: applevoice say <voice id> <out.wav>") }
    say(voiceId: args[2], to: args[3])

case "ready", "words":
    guard #available(macOS 26.0, *) else {
        fail("Apple's on-device dictation, which times the words, needs macOS 26 or later; on this Mac set \"voice\": \"openai\" in video.json for the cloud voice", 2)
    }
    let language = args[1] == "ready" ? args[2] : (args.count >= 4 ? args[3] : "")
    guard let locale = await DictationTranscriber.supportedLocale(equivalentTo: Locale(identifier: language)) else {
        fail("Apple's dictation has no \(language) on this Mac", 2)
    }
    let module = DictationTranscriber(locale: locale, contentHints: [], transcriptionOptions: [], reportingOptions: [],
                                      attributeOptions: [.audioTimeRange])
    if let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
        if args[1] == "ready" { print("downloading") }
        try await request.downloadAndInstall()
    }
    if args[1] == "ready" { exit(0) }

    let analyzer = SpeechAnalyzer(modules: [module])
    let audio = try AVAudioFile(forReading: URL(fileURLWithPath: args[2]))
    let collect = Task {
        var runs: [(text: String, start: Double, end: Double)] = []
        for try await result in module.results {
            for run in result.text.runs {
                let text = String(result.text[run.range].characters)
                let range = run.audioTimeRange
                runs.append((text, range?.start.seconds ?? -1, range?.end.seconds ?? -1))
            }
        }
        return runs
    }
    if let last = try await analyzer.analyzeSequence(from: audio) {
        try await analyzer.finalizeAndFinish(through: last)
    } else {
        await analyzer.cancelAndFinishNow()
    }
    // A word can come in pieces ("55" as "5" and "5 "): it ends where the text
    // has a space.
    var words: [[String: Any]] = []
    var word = ""
    var start = -1.0
    var end = -1.0
    func close() {
        let w = word.trimmingCharacters(in: .whitespacesAndNewlines)
        if !w.isEmpty { words.append(["word": w, "start": max(start, 0), "end": max(end, start, 0)]) }
        (word, start, end) = ("", -1, -1)
    }
    for run in try await collect.value {
        for (i, piece) in run.text.split(separator: " ", omittingEmptySubsequences: false).enumerated() {
            if i > 0 { close() }
            if piece.isEmpty { continue }
            word += piece
            if start < 0 && run.start >= 0 { start = run.start }
            if run.end >= 0 { end = run.end }
        }
    }
    close()
    printJSON(words)

default:
    fail("usage: applevoice voices|say|ready|words ...")
}
