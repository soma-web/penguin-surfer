# 🐧 Pinguin-Surfen

Ein Bewegungsspiel für Kinder mit einem Balance-Board. Der Fernseher zeigt einen Pinguin, der auf den Wellen surft (3D mit Three.js). Ein Handy liegt auf dem Balance-Board und steuert den Pinguin über das Gyroskop: Brett nach links kippen, Pinguin fährt nach links.

Keine App-Installation auf dem Handy nötig. Der Fernseher zeigt einen QR-Code, das Handy scannt ihn und wird im Browser zur Steuerung.

## So wird gespielt

1. **Fernseher:** Spiel öffnen (TV-App oder Browser, siehe unten). Ein QR-Code und ein Spiel-Code erscheinen.
2. **Handy:** QR-Code scannen (gleiches WLAN). Beim ersten Mal kommt eine Sicherheitswarnung wegen des eigenen Zertifikats: bestätigen.
3. Auf **„Los geht's 🏄“** tippen und die Bewegungssensoren erlauben.
4. Handy aufs Brett legen oder festkleben, dann **„Einstellen“** drücken:
   - Brett gerade halten und still stehen.
   - Brett nach **rechts** kippen und festhalten.

   Danach ist egal, wie herum das Handy auf dem Brett liegt.
   Beim ersten Mal startet das Einstellen von selbst. Der Fernseher zeigt mit einem großen Countdown und einem kleinen Brett-Bild, was zu tun ist, niemand muss aufs Handy schauen. Klappt es nicht, probiert das Handy es noch zweimal von allein.
5. Zum Starten nach rechts kippen und festhalten (oder **OK** auf der Fernbedienung). Eine Runde dauert 90 Sekunden: Fische sammeln, über Rampen springen (dabei gibt es Fische in der Luft), Bojen und Felsen ausweichen.
   Es gibt kein „Game over“ und keinen Punktabzug: Ein Zusammenstoß macht nur „Hoppla!“ und bremst kurz. Für Fisch-Reihen gibt es Lob („Super!“, „Klasse!“ …), zwischendurch kommen Delfine und ein Regenbogen vorbei. Am Ende gibt es 1 bis 3 Sterne, mindestens einen immer.

**Pause:** OK auf der Fernbedienung, oder auf dem Handy **⏸ Pause**. Weiter geht's mit OK, **▶ Weiter** oder nach rechts kippen und festhalten. Geht die Verbindung zum Handy verloren, pausiert das Spiel von selbst.

**Für Eltern** (auf dem Handy unter **⚙ Optionen**): Rundenlänge 1, 1½ oder 2 Minuten, Musik und Geräusche getrennt an/aus. Der Fernseher merkt sich die Einstellungen.

**Ohne Handy:** Pfeiltasten bzw. Fernbedienung, OK/Enter zum Starten, ▼ = neu einstellen, `M` = Ton an/aus.
Auf einem Handy ohne Gyroskop (oder am PC) erscheint eine Wischfläche zum Lenken mit dem Finger.

### Einstellungen am Fernseher (URL-Parameter)

| Parameter | Wirkung |
|---|---|
| `?mode=normal` | schwerer (Standard ist der leichte Kinder-Modus) |
| `?mute` | Ton aus |
| `?time=60` | Rundenlänge in Sekunden |
| `?debug` | zeigt FPS, Draw Calls und Auflösung |
| `?q=low` | weniger Effekte für schwache Geräte |
| `?scale=0.5` | feste Render-Auflösung statt automatischer Anpassung |

Die Auflösung passt sich automatisch an: Fällt die Bildrate unter 40 FPS, rechnet das Spiel mit weniger Pixeln.

Alle Geräusche werden live mit WebAudio erzeugt (keine Audiodateien). Browser erlauben Ton erst nach dem ersten Tastendruck, deshalb zeigt der Fernseher bis dahin „🔇 Drück OK für Ton“.

## Server betreiben

Der Server liefert beide Seiten aus und verbindet Fernseher und Handy:

- **HTTP :8080** für den Fernseher
- **HTTPS :8443** für das Handy (iOS und Android geben das Gyroskop nur über HTTPS frei). Das Zertifikat wird beim ersten Start selbst erzeugt.
- **WebSocket** `/ws` für die Nachrichten zwischen beiden

### Lokal am PC

```powershell
npm install
npm run dev              # Entwicklungsserver
npm run build; npm start # Produktions-Build
npm test                 # Tests (Vitest)
npm run typecheck
```

Beim Start stehen die Adressen im Terminal. Windows fragt beim ersten Mal nach der Firewall: „Private Netzwerke“ erlauben.

### Docker / Dockge

Das [Dockerfile](Dockerfile) baut ein schlankes Node-Image, [deploy/compose.yaml](deploy/compose.yaml) ist der Stack für Dockge.

```bash
npm run deploy                         # Standard: soma@192.168.178.118
bash deploy/deploy.sh user@mein-server # anderer Host
```

Das Skript kopiert den Quellcode per SSH nach `/opt/stacks/penguin-surf/app`, legt die `compose.yaml` daneben und startet `docker compose up -d --build`. Der Stack erscheint danach in Dockge.

Wichtig in der `compose.yaml`:

- `PUBLIC_HOST`: die LAN-IP des Servers. Sie landet im QR-Code und im Zertifikat. Bei einem anderen Host anpassen.
- `./data:/data`: hier liegt das Zertifikat, damit es Neustarts übersteht (sonst müsste man die Warnung auf dem Handy jedes Mal neu bestätigen).

## TV-App (Android TV / Google TV / Chromecast)

Im Ordner `android/` liegt eine kleine WebView-App, die das Spiel im Vollbild öffnet und mit Banner im TV-Menü erscheint. Sie wird ohne Gradle gebaut, gebraucht werden nur ein JDK und die Android-SDK-Build-Tools.

```bash
bash android/build.sh http://192.168.178.118:8080/   # Server-Adresse als Startseite
adb connect <TV-IP>:<Port>
adb install -r android/build/penguin-surf.apk
```

Server-Adresse später ändern, ohne neu zu bauen:

```bash
adb shell am start -n app.penguinsurf.tv/.MainActivity --es url "http://<server>:8080/"
```

**Chromecast mit Google TV:** ADB läuft dort über „Kabelloses Debugging“ (Entwickleroptionen). Einmal koppeln mit `adb pair <IP>:<Kopplungs-Port>`, danach `adb connect <IP>:<Port>`. Der Port ändert sich nach einem Neustart, `adb mdns services` zeigt den aktuellen.

**Icon auf den Startbildschirm:** Die App steht unter *Apps*. Dort OK gedrückt halten und „Zu Favoriten hinzufügen“ wählen.

> Hinweis: Auf älteren Fernsehern (z. B. Sony BRAVIA von 2015) bricht WebGL im Spiel ab. Ein Chromecast mit Google TV läuft flüssig.

## Aufbau des Codes

| Datei | Inhalt |
|---|---|
| `server/index.ts` | HTTP + HTTPS + WebSocket, Zertifikat, LAN-IP |
| `server/hub.ts` | Sitzungen: Fernseher erstellt, Handy tritt bei, Nachrichten weiterleiten |
| `server/net.ts` | richtige LAN-IP finden (virtuelle Adapter überspringen) |
| `src/controller/gyro.ts` | Neigungs-Mathe (Schwerkraft-Vektor, unabhängig von Drehung und Einbaulage) |
| `src/controller/calibrator.ts` | 2-Schritt-Kalibrierung als Zustandsautomat |
| `src/controller/main.ts` | Handy-Oberfläche |
| `src/tv/game.ts` | Spiellogik ohne Grafik (Spawnen, Kollisionen, Timer, Schwierigkeit) |
| `src/tv/main.ts`, `ocean.ts`, `props.ts`, `characters/` | Grafik |
| `src/tv/dynres.ts` | automatische Auflösungsanpassung |
| `src/tv/sound.ts` | Soundeffekte mit WebAudio |
| `android/` | TV-App (WebView-Hülle) |
| `deploy/` | Docker-Compose-Stack und Deploy-Skript |

Die Spiellogik, Kalibrierung, Netzwerk-Erkennung und Sitzungsverwaltung sind ohne Browser testbar und haben Unit-Tests (`*.test.ts`).
