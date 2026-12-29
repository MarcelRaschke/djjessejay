<!-- SPDX-License-Identifier: MIT -->
# Roadmap iVDJ v6: Phasen 46–56

Stand: 2026-12-27. Elf Phasen in sechs Stufen. Jede Phase ist erst abgenommen, wenn ihr Abnahmekriterium als automatischer Test im CI läuft und grün ist. Ausnahme ist Phase 53, ein manueller Test mit Protokoll. Ein einmal eingeführtes Gate bleibt für alle späteren Phasen Pflicht.

Alle Abhängigkeiten in der Spalte „Nach“ sind verbindlich (Entscheidung vom 2026-12-27). Eine Phase beginnt erst, wenn die Gates ihrer Vorgänger grün sind.

## Überblick

| Phase | Ziel | Abnahme | CI-Gate | Nach | Stufe | Issue |
| --- | --- | --- | --- | --- | --- | --- |
| 46 | Sicherheitsbasis: kein Fremdinhalt als HTML, CSP, keine Fremdabrufe beim Start | XSS-Nutzlast in jedem Eingabepfad ohne Wirkung; Startprotokoll nur eigene Origin | `gate/security` | – | 1 | #18 |
| 47 | Attrappen entfernen: Stem-Trennung, Release-Planung, Workspaces, Landing-Page-Angaben | keine Erfolgsmeldung ohne Ereignis; keine doppelten Deklarationen | `gate/no-stubs` | – | 1 | #19 |
| 48 | Cloud Sync mit Firebase reparieren, Opt-in, eigene Konfiguration | Specs gegen Firebase-Emulator; ohne Konfiguration kein Abruf zu Google | `gate/sync` | 46 | 2 | #20 |
| 49 | KI-Proxy im Compose-Stack, Schlüssel nur serverseitig | Schlüssel in keiner Browser-Anfrage; 401 ohne Anmeldung | `gate/ai-proxy` | 46 | 2 | #21 |
| 50 | KI-Kennzeichnung für Video und Stems | `ffprobe` und `mkvinfo` zeigen die Kennzeichnung | `gate/ai-label` | 49 | 3 | #22 |
| 51 | Kollaboration über eigenes WebSocket-Relay | zwei Kontexte konvergieren; Viewer serverseitig abgewiesen | `gate/collab` | 46 | 2 | #23 |
| 52 | Echte Stem-Trennung (HTDemucs, ONNX) | SDR je Stem über festgelegter Schwelle | `gate/stems-sdr` | 47, 50 | 4 | #24 |
| 53 | Bildschirmleser-Test mit NVDA und VoiceOver | Protokoll ohne Blocker | `a11y/axe`, `a11y/screenreader` | 47, 51, 52 | 5 | #25 |
| 54 | Datenschutz und Compliance (revDSG, DSGVO, EU AI Act) | Datenflussinventar vollständig; Export und Löschung Ende-zu-Ende; keine Personendaten in Logs | `gate/privacy` | 48, 50, 51 | 4 | #26 |
| 55 | Leistung und Last | Latenzbudgets (P95, P99) unter Ziel-Last; keine Audio-Aussetzer | `gate/perf` | 51, 52 | 5 | #27 |
| 56 | Release 1.0 und Abschluss | alle Gates in einem Lauf; Build reproduzierbar und signiert; Rollback in Staging erprobt | `gate/release` | 53, 54, 55 | 6 | #28 |

## Definition of Done (jede Phase)

- Abnahmekriterium als Test im Repository, läuft im Gate der Phase
- Negativtest: Der Test schlägt fehl, wenn die Schutzmassnahme entfernt wird
- Alle Gates früherer Phasen bleiben grün
- Kurze Notiz im Changelog, was sich für Nutzer ändert

## Phasen im Detail

Jede Phase hat ein eigenes Issue mit Umfang, Testplan, CI-Gate und Abhängigkeiten (Label `roadmap-46-56`, #18 bis #28). Phase 52 kann auf dem Entwurf #17 (HT-Demucs im Web Worker) aufbauen. Die ausführliche Spezifikation liegt im privaten Planungsdokument; die Issues sind die öffentliche Arbeitsfassung.

## Entscheidungen (2026-12-27)

- [x] Abhängigkeiten: alle bisher vorgeschlagenen Abhängigkeiten sind verbindlich (siehe Spalte „Nach“).
- [x] 51, Konvergenz: CRDT (z. B. Yjs) statt Server-Reihenfolge mit Versionsnummer. Das heutige Relay ordnet auf dem Server und muss umgebaut werden. Die Abweisung von Viewern bleibt serverseitig.
- [x] 52, Laufort: beides. Browser als Standard am Desktop, Compose-Stack als Ausweg für schwächere Geräte. Beide Wege laufen durch `gate/stems-sdr`.
- [x] 52, Testset: beides. Das CI-Gate nutzt eigene Stems mit geklärten Rechten. MUSDB18-HQ wird nur lokal zum Vergleich mit veröffentlichten Werten verwendet und nicht ins Repository aufgenommen.
- [x] 50, Kennzeichnung: Zu `AI_GENERATED`, `AI_MODEL`, `AI_PROVIDER` und `CREATED` kommt ein Urheber-Feld. Sein Wert wird pro Export frei eingetragen.
- [x] 49 und 55, Grenzen: Die Kandidatenwerte aus `ivdj-v6/qa/README.md` sind verbindlich (Proxy P95/P99 150/300 ms, Relay 100/200 ms, Audio 5/10 ms Verspätung bei 8 Proxy- und 16 Relay-Clients über 30 Minuten). Bestehende Proxy-Grenzen bleiben: 10 Anfragen pro Minute und Konto, höchstens 2048 Tokens und 24 KB pro Anfrage. Neu kommt eine Tagesgrenze pro Konto dazu.
- [x] 56, Signatur: beides. GitHub Artifact Attestations (Sigstore, schlüssellos) im CI und zusätzlich eine PGP-Signatur (ed25519) des Projektinhabers auf dem Release. Die Freigabe erteilt der Projektinhaber über eine geschützte GitHub-Umgebung.
- [x] 53, Prüfperson: Marcel Raschke (Projektinhaber) führt den Test mit NVDA und VoiceOver durch und unterschreibt das Protokoll.

## Noch offen

- [ ] 50: Name des Urheber-Tags (Vorschlag `ARTIST`, entsprechend `artist` in Matroska und WAV-INFO `IART`)
- [ ] 49: Höhe der Tagesgrenze pro Konto
- [ ] 51: CRDT-Bibliothek festlegen und mit dem Vanilla-first-Grundsatz abwägen (Yjs ist eine Laufzeitabhängigkeit)
- [ ] 52: Quelle der eigenen Stems und endgültige SDR-Schwellen; bis dahin gelten die Kandidatenwerte in `ivdj-v6/tests/stems_quality.py`
- [ ] 52: Browser-Weg ohne Fremdabruf (Phase 46). Die ONNX-Runtime liegt seit #51 unter `ivdj-v7/vendor/onnx/`. Das Modell wird noch von Hugging Face geladen, gepinnt per SHA-256.
