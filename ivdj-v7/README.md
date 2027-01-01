# iVDJ v7+ · Blue Dimension Studio

Öffne `/ivdj-v7/` über HTTPS oder starte im Repository `python -m http.server 8000` und öffne [das lokale Studio](http://localhost:8000/ivdj-v7/).

Der Mixer spielt zwei lokale Dateien über einen Equal-Power-Crossfader ab. Die BPM-Eingaben bestimmen den Wiedergabefaktor von Deck B. Mit ±20 ms kannst du die Beatphase nach Gehör verschieben. Das Frequenzspektrum zeigt den gemischten Ausgang.

Die Stem-Trennung lädt [HT-Demucs](https://huggingface.co/StemSplitio/htdemucs-onnx/tree/d54ed9eb60e258ea82131c6ee14578628816456a) (MIT, 166 MB) und [ONNX Runtime Web 1.26.0](https://www.npmjs.com/package/onnxruntime-web/v/1.26.0) (MIT). Ein Web Worker prüft den Modell-Hash und führt die Inferenz auf WASM aus. Die eingelesenen Dateien bleiben auf dem Gerät. Die Ausgabe umfasst vier gleich lange Stereo-WAVs mit 44,1 kHz und 24 Bit. Die Eingabegrenzen liegen bei 30 Sekunden, 32 MiB und höchstens zwei Kanälen. Falls ein Stem sonst clippen würde, bekommen alle vier Ausgaben dieselbe Pegelabsenkung.

## MoE Generator

Der Reiter «MoE Generator» macht aus einer Beschreibung ein Pattern für die acht Spuren des Beat Architekt. Zehn Stil-Experten (House, Deep House, Progressive, Techno, Minimal, Electro, Breakbeat, Drum & Bass, Afro House, Trance) schlagen pro Sechzehntel eine Trefferwahrscheinlichkeit vor. Ein Router vergibt je Spur Gewichte aus den Stichwörtern (Softmax), behält die stärksten 1 bis 4 und mischt deren Wahrscheinlichkeiten. «Techno-Kick mit Afro-Percussion» gewichtet deshalb Kick und Perc verschieden.

- Router und Experten sind von Hand gesetzte Regeln, kein trainiertes Netz. Das Modul ruft keinen KI-Dienst und kein fremdes Ziel auf.
- Gleicher Text, gleiche Mischung und gleiche Take-Nummer ergeben immer dasselbe Pattern.
- Erkannt werden auch Tempo («124 BPM»), Tonart («8A», «F-Moll», «F# minor»), Dichte, Swing und Ausschlüsse («ohne Clap», «kein Techno»).
- «In den Beat Architekt» überschreibt Raster, Tempo, Swing und Länge. Ein einziges Ctrl+Z stellt den alten Stand her.
- Die Basstöne stecken nur im Vorhören, im WAV und im MIDI. Der Sequencer im Beat Architekt spielt Bass auf fester Tonhöhe.

`moe-core.mjs` enthält Router, Mischung und MIDI ohne DOM, `moe-ui.mjs` die Oberfläche und den Klang.

Im Modulregister stehen die Prüfungen und Grenzen der 13 Module. Android-Hardware, audiovisuelle Latenz und Trennqualität mit Musikmaterial sind noch zu prüfen.

## Prüfungen

```sh
node --test .github/ivdj-v7/stem-core.test.mjs .github/ivdj-v7/moe-core.test.mjs
python -m pip install playwright
python -m playwright install chromium
python .github/ivdj-v7/browser.py --model
```

Der Browser-Test lädt mit `--model` die echte Laufzeit und das Modell, verarbeitet ein synthetisches 8,1-Sekunden-Signal in zwei Abschnitten und prüft alle vier Downloads. Ohne dieses Flag führt er die Modul-, UI- und Fehlerpfadprüfungen aus. `IVDJ_CHROMIUM` akzeptiert alternativ den Pfad zu einer installierten Chromium-Binärdatei.

## Phase 58–61 · Kandidat (noch keine Produktionsabnahme)

- **58:** Der Browser speichert keinen Anthropic-Schlüssel mehr; nur auf der Produktions-Origin wird der gleichursprüngliche API-Pfad angeboten. Der lokale Proxy-Kandidat und die IP-Fenster-/Negativtests sind unter `.github/ivdj-v7/`. Die echte zonenweite Cloudflare-Regel (POST, nur Pfad, 10/60 s, 600 s blockiert) und bestätigte Access-Identität müssen separat geprüft werden.
- **59:** Statt zweier in v7 tatsächlich vorhandener CDN-Encoder (davon `opus-wasm@0.1.0` nicht im npm-Registry) arbeitet der Kandidat mit FFmpeg/WASM für MP3, AAC, AIFF und Opus sowie PCM-WAV. Das ONNX-Runtime-Paket liegt ebenfalls lokal. Package-SHA512 und Ausgabe-SHA256 werden geprüft, der Upstream-FFmpeg-CDN-Fallback wird deterministisch auf die eigene Core-Datei geändert. Lokal erzeugen: `python .github/ivdj-v7/vendor.py --fetch --out ivdj-v7/vendor`. Netzabrufe für das optionale HT-Demucs-Modell bleiben separat, modellhash-geprüft und dokumentiert. Package-Artefakte sind **nicht** eingecheckt.
- **60:** Alle bisherigen dynamischen Script-Elemente entfallen. Gleichursprüngliche ESM-Imports (CORS-Semantik) ersetzen sie; ein erneut eingeführtes DOM-Script-Element wird im Gate abgewiesen. Kein stiller Fremd-Fallback oder falsch benannter WAV-Export.
- **61:** `_headers` enthält ausschließlich die Produktionsroute `/ivdj/*`. Die lokale Alias-Route ist für einen echten Chromium-Header- und `crossOriginIsolated`-Test vorbereitet. GitHub Pages kann diese Header nicht setzen; Meta-Tags sind kein Ersatz. Der Produktionspfad benötigt eine eigene bestätigte Route und darf keine globale COOP/COEP-Regel für die Künstlerseite setzen.

**Release-Sperre:** npm `@ffmpeg/core@0.12.10` erklärt GPL-2.0-or-later, der npm-Archivversand enthält keine vollständige Lizenz-/Corresponding-Source-Beilage. Vor öffentlicher Redistribution müssen die exakten Quelltexte, Buildanweisungen, Lizenzen und Drittanbieter-Hinweise für diese Buildversion nachgewiesen und entsprechend geliefert werden. Die Test-Downloads/Builds verbleiben lokal auf dem CI-Runner; keine öffentliche Binärdatei in diesem PR. Das neue Gate prüft ein Paket mit tatsächlichen, hashgebundenen Quell-/Lizenz-Evidenzen und menschlichem Review. Die Produktionsroute bleibt gesondert abzunehmen. Diese Sperre ist keine erfolgreiche Abnahme.

**Öffentliche Demo ohne FFmpeg:** Der Pages-Schritt baut das Profil `pages` (`vendor.py --profile pages`). Es enthält nur die ONNX-Laufzeit (MIT) samt `LICENSE` und `ThirdPartyNotices.txt` aus dem gepinnten Quellstand. `ffmpeg-export.mjs` liefert dort nur WAV; MP3, AAC, AIFF und Opus melden, dass sie nicht enthalten sind. (Der Master-Export der Oberfläche ist davon unabhängig ohne Funktion, weil `performExport()` auf das nirgends definierte `playbackState` zugreift.) `vendor-release.py --site _site` prüft danach das fertige Verzeichnis nach Dateiname, Prüfsumme und GPL-Kennung im Inhalt. Findet sich FFmpeg, gilt wieder die volle Nachweispflicht und der Deploy stoppt. `gate/vendor-redistribution` prüft weiterhin das volle Paket und bleibt bis zum Nachweis rot. `python .github/ivdj-v7/pages-bundle.py` testet Bundle, Sperre und Browser lokal.

`node --test .github/ivdj-v7/readiness.test.mjs` prüft lokale Negativfälle. Der echte Chromium-Lauf `python .github/ivdj-v7/readiness-browser.py` benötigt das oben gebaute Vendor-Verzeichnis und Playwright/Chromium. Vorherige reale Geräteaudio-/SDR-/Release-Signatur-Gates bleiben unabhängig offen.

Stand 2026-12-27: `main` (d80635f) liegt genau einen Commit hinter dem Default-Branch (484c2b9, v6-Gates/Datenschutz). Kein Force-Push oder Löschen; erst die Differenz in einem geprüften PR nach `main` übernehmen und anschliessend Default-/Pages-/Dependabot-Einstellungen kontrolliert umstellen. HTTP HEAD auf `https://djjessejay.ch/ivdj/` ergab 404; Produktionsroute und Zonengate sind derzeit nicht akzeptiert.

Lokale Core-Abnahme: `node --test .github/ivdj-v7/vendor-core.test.mjs` nutzt die tatsächlich gepinnte WASM-Datei und kodiert/dekodiert eine synthetische Stereo-Sekunde in vier Formate. Host-ffprobe bestätigt nach Möglichkeit Codec und Kanalzahl. Worker-/CORS-/Browser-Integration und physisches Audio bleiben getrennt.
Der Stereo-Test deckte einen WASM-Speicherzugriffsfehler im libopus-Pfad auf; die geprüfte native Opus-Implementierung des gepinnten FFmpeg-Kerns wird stattdessen explizit mit dessen experimentellem Codec-Schalter verwendet. Reale Browser-Abnahme bleibt erforderlich.
