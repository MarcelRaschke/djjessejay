"""Chromium smoke and real-model QA for iVDJ v7+."""
import argparse
import array
import functools
import hashlib
import math
import os
from pathlib import Path
import re
import tempfile
import threading
import time
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]
STEM_NAMES = ("drums", "bass", "other", "vocals")
RATE = 44100
FRAMES = int(8.1 * RATE)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def make_fixture(path):
    samples = array.array("h")
    for i in range(FRAMES):
        t = i / RATE
        kick = .27 * math.sin(math.tau * 52 * t) * math.exp(-38 * (t % .48))
        bass = .15 * math.sin(math.tau * 110 * t) * (1 - math.exp(-22 * (t % .24)))
        lead = .15 * math.sin(math.tau * 440 * t) * math.sin(math.pi * (t % .48) / .48)
        samples.extend((int(32767 * (kick + bass + lead)), int(32767 * (kick + bass + lead * .7))))
    with wave.open(str(path), "wb") as audio:
        audio.setparams((2, 2, RATE, FRAMES, "NONE", "not compressed"))
        audio.writeframes(samples.tobytes())


def report(module, message):
    print(f"{module}: {message}", flush=True)


def check_moe(page):
    """MoE Generator: Text zu Pattern, Wiederholbarkeit, Übergabe, ein Schritt zurück."""
    lit = "document.querySelectorAll('.moe-cell.on').length"
    totals = "() => [STEPS, bpm, TRACKS.reduce((n, t) => n + grid[t.key].filter(c => c.active).length, 0)]"
    page.get_by_role("button", name="MoE Generator", exact=True).click()
    page.locator("#moe-prompt").fill("Techno-Kick mit Afro-Percussion, ohne Clap, 128 BPM <img src=x onerror=alert(1)>")
    expect(page.locator("#moe-facts")).to_contain_text("128 BPM")
    assert page.locator(".moe-cell.on[data-part='clap']").count() == 0
    assert page.locator("#ivdj-moe img").count() == 0
    snapshot = "[...document.querySelectorAll('.moe-cell')].map(c => +c.classList.contains('on')).join('')"
    first = page.evaluate(snapshot)
    page.locator("#moe-next").click()
    assert page.evaluate(snapshot) != first
    page.locator("#moe-prev").click()
    assert page.evaluate(snapshot) == first

    page.locator("#moe-play").click()
    expect(page.locator(".moe-cell.now")).to_have_count(8)
    page.locator("#moe-play").click()
    with tempfile.TemporaryDirectory() as folder:
        with page.expect_download() as download:
            # Take wechselt, während gerechnet wird: Der Name muss zum gerechneten Take passen.
            page.evaluate("() => { document.getElementById('moe-wav').click(); document.getElementById('moe-next').click(); }")
        assert download.value.suggested_filename.startswith("moe-take-1-128bpm-")
        path = Path(folder) / "loop.wav"
        download.value.save_as(path)
        with wave.open(str(path)) as audio:
            assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) == (2, 3, RATE)
            assert audio.getnframes() == round(64 * 15 / 128 * RATE)
            assert any(audio.readframes(RATE))
    page.locator("#moe-prev").click()

    # Text ändern und im selben Moment abspielen: Es zählt der neue Text, nicht der vor der Tipp-Pause.
    tempo = page.evaluate("""() => {
        const text = document.getElementById('moe-prompt'), play = document.getElementById('moe-play'), old = text.value;
        const type = value => { text.value = value; text.dispatchEvent(new Event('input', { bubbles: true })); };
        type('House, 90 BPM'); play.click();
        const shown = document.getElementById('moe-facts').textContent;
        type(old); play.click();
        return shown;
    }""")
    assert tempo.startswith("90 BPM"), tempo
    expect(page.locator("#moe-play")).to_have_text("Stopp")
    page.locator("#moe-play").click()
    expect(page.locator("#moe-facts")).to_contain_text("128 BPM")

    page.select_option("#moe-bars-count", "2")
    before, expected = page.evaluate(totals), page.evaluate(lit)
    page.locator("#moe-send").click()
    assert page.evaluate(totals) == [32, 128, expected]
    assert page.locator(".ba-cell").count() == 256
    assert page.locator(".ba-cell.active").count() == expected
    page.keyboard.press("Control+z")
    assert page.evaluate(totals) == before
    assert page.locator(".ba-cell.active").count() == before[2]
    page.get_by_role("button", name="Studio", exact=True).click()
    report("moe", "Text zu Pattern, Take wiederholbar, WAV-Loop exakt, Übergabe und Rückgängig geprüft")


def check_modules(page, fixture):
    page.get_by_role("button", name="Module", exact=True).click()
    cards = page.locator("#features-grid details")
    expect(cards).to_have_count(13)
    cards.first.locator("summary").focus()
    page.keyboard.press("Enter")
    expect(cards.first).to_have_attribute("open", "")
    source = page.locator("script").all_text_contents()
    app = "\n".join(source)
    for module, marker in {
        "voice": r"\b(?:webkit)?SpeechRecognition\s*\(",
        "neuralvfx": r"\b(?:styleTransfer|neuralStyle)\s*\(",
        "collab": r"\b(?:webkit)?RTCPeerConnection\s*\(",
        "haptic": r"navigator\.vibrate\s*\(",
        "mobile": r"new\s+(?:WebSocket|QRCode)\s*\(",
    }.items():
        assert not re.search(marker, app, re.IGNORECASE), module
        report(module, "Modulkarte sichtbar, kein Implementierungspfad gefunden")

    page.get_by_role("button", name="Beat Architekt", exact=True).click()
    page.get_by_role("button", name="Four-on-Floor", exact=True).click()
    assert page.evaluate("grid.kick.flatMap((step, i) => step.active ? [i] : [])") == [0, 4, 8, 12]
    expect(page.locator(".ba-cell.kick.active")).to_have_count(4)
    page.get_by_role("button", name="Breakbeat", exact=True).click()
    assert page.evaluate("grid.kick.flatMap((step, i) => step.active ? [i] : [])") == [0, 6, 10]
    page.locator("#aiPrompt").fill("progressive house")
    page.locator("button[data-on-click='generatePatternFromPrompt']").click()
    expect(page.locator("#aiStatus")).to_contain_text("geschützte KI-Dienst")
    report("musicgen", "Vorlagen verändern den Sequencer, Pages-Demo sendet keine KI-Anfrage")

    page.locator("#playBtn").click()
    page.wait_for_function("isPlaying && audioCtx.state === 'running' && currentStep >= 0", timeout=5000)
    assert page.evaluate("""() => {
      const result = analyzeCurrentMix();
      return Boolean(result && Number.isFinite(result.loudness.integrated) && result.recommendations.length);
    }""")
    page.locator("#playBtn").click()
    report("aidj", "Sequencer-Wiedergabe und heuristische Mixempfehlungen ausgeführt")

    page.locator("#phase34SetlistToggleBtn").click()
    page.locator("button[data-on-click='generateSetlist']").click()
    assert page.locator("#setlistTableBody tr").count() >= 2
    assert page.evaluate("() => camelotDistance('12A', '1A') === 1 && camelotDistance('8A', '8B') === 1")
    page.locator("#phase34SetlistToggleBtn").click()
    report("harmonic", "Camelot-Abstand und Demo-Setlist ausgeführt")

    analysis = page.evaluate("""() => {
      const rate = 48000;
      const audio = new AudioBuffer({ length: 6 * rate, numberOfChannels: 1, sampleRate: rate });
      const samples = audio.getChannelData(0);
      const silence = detectSampleBPM(audio).bpm;
      for (let beat = 0; beat < 12; beat++) {
        for (let i = 0; i < 1800; i++) samples[beat * 23040 + i] = Math.sin(i * 0.08) * Math.exp(-i / 350);
      }
      const tempo = detectSampleBPM(audio);
      const loops = suggestLoopRegions(audio, tempo.bpm, tempo.onsets);
      return { tempo: tempo.bpm, count: loops.length, silence, valid: loops.every(loop =>
        loop.startTime >= 0 && loop.startTime < loop.endTime && loop.endTime <= audio.duration) };
    }""")
    assert analysis["tempo"] == 125 and analysis["silence"] is None, analysis
    assert analysis["count"] == 4 and analysis["valid"], analysis
    report("mixpoint", "Vier Loopvorschläge mit gültigen Zeitgrenzen erzeugt")

    page.locator("#cloudSyncToggle").click()
    page.locator("button[data-on-click='testCloudConnection']").click()
    expect(page.locator("#cloudConnectionStatus")).to_contain_text("deaktiviert")
    page.locator("#cloudSyncModal button[data-on-click='closeCloudSyncModal']").click()
    report("cloud", "Dialog erreichbar, externer Sync deaktiviert")

    page.get_by_role("button", name="Studio", exact=True).click()
    for deck in ("a", "b"):
        page.locator(f"#mx-file-{deck}").set_input_files(str(fixture))
    expect(page.locator("#mx-forward")).to_be_enabled()
    page.locator("#mx-bpm-b").fill("120")
    page.locator("#mx-sync").click()
    assert abs(page.locator("#mx-b").evaluate("(audio) => audio.playbackRate") - 125 / 120) < 1e-6
    page.locator("#mx-forward").click()
    page.wait_for_function("document.getElementById('mx-b').currentTime >= .019")
    report("beatmatch", "125 BPM im 48-kHz-Testsignal erkannt, Stille ignoriert, Deck-Tempo und ±20-ms-Bedienung geprüft")

    page.locator("#mx-a").evaluate("(audio) => audio.play()")
    page.wait_for_function("""() => document.getElementById('mx-viz').getContext('2d')
      .getImageData(0, 0, 800, 100).data.some(value => value !== 0)""")
    page.locator("#mx-cross").fill("100")
    page.wait_for_function("""() => !document.getElementById('mx-viz').getContext('2d')
      .getImageData(0, 0, 800, 100).data.some(value => value !== 0)""")
    page.locator("#mx-a").evaluate("(audio) => audio.pause()")
    report("vizsync", "Canvas reagiert auf Audiosignal und Crossfader")


def check_stems(page, fixture, temp, real_model):
    invalid = temp / "invalid.wav"
    invalid.write_bytes(b"invalid")
    status = page.locator("#real-stem-status")
    picker = page.locator("#real-stem-file")
    run = page.locator("#real-stem-run")
    cancel = page.locator("#real-stem-cancel")
    expect(run).to_be_disabled()
    picker.set_input_files(str(invalid))
    run.click()
    expect(status).to_contain_text("nicht als Audio gelesen")
    expect(run).to_be_enabled()

    page.evaluate("""() => {
      document.getElementById('real-stem-load').click();
      const cancel = document.getElementById('real-stem-cancel');
      if (cancel.hidden) throw new Error('Abbruchschaltfläche fehlt.');
      cancel.click();
    }""")
    expect(status).to_contain_text("Abgebrochen")
    expect(cancel).to_be_hidden()
    if not real_model:
        report("stem", "Dateifehler und Abbruch geprüft. Echter Modelltest mit --model.")
        return

    start = time.monotonic()
    picker.set_input_files(str(fixture))
    run.click()
    page.wait_for_function("""() => {
      const status = document.getElementById('real-stem-status').textContent;
      return status.startsWith('Vier Stems bereit') || status.includes('fehlgeschlagen') ||
        status.includes('Worker wurde beendet') || status.includes('Zeitlimit');
    }""", timeout=310000)
    expect(status).to_contain_text("Vier Stems bereit", timeout=1000)
    duration = time.monotonic() - start
    hashes = set()
    for name in STEM_NAMES:
        link = page.locator(f'#real-stem-results a[download="fixture-{name}.wav"]')
        with page.expect_download() as started:
            link.click()
        path = temp / f"{name}.wav"
        started.value.save_as(path)
        with wave.open(str(path)) as audio:
            assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate(), audio.getnframes()) == (2, 3, RATE, FRAMES)
            pcm = audio.readframes(FRAMES)
        assert any(pcm), name
        hashes.add(hashlib.sha256(pcm).digest())
    assert len(hashes) == 4
    report("stem", f"Echtes HT-Demucs, zwei Abschnitte, vier unterschiedliche WAV-Signale, {duration:.1f} s")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", action="store_true", help="Download the pinned model and run real inference")
    parser.add_argument("--use-env-proxy", action="store_true", help="Use the HTTPS_PROXY environment setting")
    args = parser.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/ivdj-v7/"
    proxy = None
    if args.use_env_proxy:
        proxy = {"server": os.environ["HTTPS_PROXY"], "bypass": "127.0.0.1,localhost"}
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        temp = Path(directory)
        fixture = temp / "fixture.wav"
        make_fixture(fixture)
        browser = playwright.chromium.launch(executable_path=os.getenv("IVDJ_CHROMIUM"), proxy=proxy)
        page = browser.new_page(viewport={"width": 1440, "height": 900}, ignore_https_errors=args.use_env_proxy)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url, wait_until="domcontentloaded")
        check_modules(page, fixture)
        check_moe(page)
        check_stems(page, fixture, temp, args.model)
        assert not errors, errors

        mobile = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        mobile.goto(url, wait_until="domcontentloaded")
        for tab in ("Studio", "Module", "MoE Generator", "Beat Architekt", "Architektur"):
            mobile.get_by_role("button", name=tab, exact=True).click()
            assert mobile.evaluate("document.documentElement.scrollWidth === window.innerWidth"), tab
        report("mobile-layout", "390 px, alle fünf Ansichten, reduzierte Bewegung")
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    main()
