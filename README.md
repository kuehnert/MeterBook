# MeterBook
<!-- Version: 2026-11-21 -->

Zählerstände per Foto erfassen, Verbrauch und Kosten auswerten. Selbst gehostet.

- **Android-App** – Zähler fotografieren, der Stand wird automatisch erkannt (Claude), du bestätigst. Funktioniert auch ohne Netz, z. B. im Keller: die Ablesung wird gesendet, sobald wieder Verbindung besteht. Erinnert wöchentlich oder monatlich ans Ablesen.
- **KI-Einschätzung** – nach neuen Ablesungen ordnet Claude den Verbrauch ein: Grundverbrauch bei Abwesenheit, aktuelles Nutzungsverhalten, Auffälligkeiten (App und Web).
- **Web-Frontend** – Zähler, Zählwerke (z. B. HT/NT), Tarife mit Gültigkeitszeiträumen, Abschläge, Gerätewechsel, Diagramme, Abrechnungsperioden, PDF-Jahresbericht, Excel-Export, Import alter Ablesungen, Nutzerverwaltung.
- **Server** – NestJS + SQLite in einem Docker-Container, mehrere Nutzer mit getrennten Daten.

```
server/   NestJS-API (TypeScript, Prisma/SQLite)
web/      Web-Frontend (React, Mantine)
android/  Android-App (Kotlin, Jetpack Compose)
```

## Server einrichten (Docker)

1. Repository auf den Server holen (oder in Dockhand als Git-Stack anlegen).
2. `.env.example` nach `.env` kopieren und ausfüllen:
   - `JWT_SECRET` – zufällige Zeichenkette, z. B. `openssl rand -hex 32`
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` – erster Administrator (nur beim allerersten Start)
   - `ANTHROPIC_API_KEY` – für die automatische Erkennung und die KI-Einschätzung (leer = beides aus)
   - optional `BACKUP_TOKEN`, `BACKUP_INTERVAL_HOURS`, `PHOTO_RETENTION_DAYS` – siehe [Sicherung](#sicherung) und [Fotos](#fotos)
3. Starten:
   ```bash
   docker compose up -d
   ```
4. Cloudflare Tunnel auf `http://<host>:3000` zeigen lassen. Die Web-Oberfläche liegt unter `/`, die API unter `/api`.

> Falls du **Cloudflare Access** vor die Seite schaltest: Die App meldet sich selbst an und kommt nicht durch die Access-Anmeldung. Für den Pfad `/api/*` braucht es dann eine Bypass-Regel.

Daten liegen in `./data` (SQLite-Datei `meterbook.db`, Ordner `photos/` und `backups/`).

### Daten-Ordner unter Windows

Unter Windows mit Docker Desktop ist `./data` ein Windows-Ordner, der in den Linux-Container eingebunden wird. Für eine Datenbankdatei ist das langsamer und beim Sperren der Datei weniger zuverlässig als ein **benanntes Docker-Volume**. Umstieg ohne Datenverlust:

1. Im Web unter **Sicherung → Jetzt sichern**, dann die Sicherung herunterladen.
2. In `docker-compose.yml` `- ./data:/data` durch `- meterbook-data:/data` ersetzen und unten `volumes: { meterbook-data: {} }` einkommentieren, `docker compose up -d`.
3. Mit dem Admin-Zugang aus der `.env` anmelden, **Sicherung → Aus Datei wiederherstellen**.

Danach liegen die automatischen Sicherungen im Volume; zum Kopieren auf ein anderes Gerät siehe [Sicherung](#sicherung).

### Versionen und Updates

Images liegen in der GitHub Container Registry unter `ghcr.io/kuehnert/meterbook`:

| Tag | Bedeutung |
|---|---|
| `0.2.0` | genau dieses Release – **für den Betrieb empfohlen** |
| `0.2` | neuestes Release der Reihe 0.2.x |
| `latest` | neuestes Release |
| `edge` | aktueller Stand von `main` – nur für die [Testumgebung](#testumgebung) |

In `docker-compose.yml` die gewünschte Version eintragen, z. B. `image: ghcr.io/kuehnert/meterbook:0.2.0`. Update: Version erhöhen, dann `docker compose pull && docker compose up -d`. Die Version des laufenden Servers steht im Web unter **Einstellungen**.

Da das Repo privat ist, auf dem Server einmal `docker login ghcr.io` mit einem GitHub-Token (Recht `read:packages`).

Neues Release veröffentlichen (setzt die Version in Server, Web und Android, committet, taggt und pusht):

```bash
node scripts/release.mjs 0.2.1 --push
```

Selbst bauen statt Image: in `docker-compose.yml` `build: .` statt `image:` eintragen und `docker compose up -d --build`.

### Testumgebung

Neue Versionen erst ausprobieren, bevor sie auf die echten Daten losgelassen werden:

- **Server:** `docker-compose.dev.yml` startet neben der Produktion einen zweiten Stack mit dem Image `edge` (jeder Push auf `main`), eigenem Ordner `data-dev/`, Port 3001 und eigenem Admin. Im Web steht oben ein orangefarbenes **dev**.
  ```bash
  cp .env.example .env.dev        # eigenes JWT_SECRET und eigener Admin!
  docker compose -f docker-compose.dev.yml --env-file .env.dev up -d
  ```
  Für eine eigene Adresse im Cloudflare Tunnel z. B. `meterbook-dev.example.de` → `http://<host>:3001`.
- **Echte Daten zum Testen:** in der Produktion eine Sicherung herunterladen und in der Testumgebung unter **Sicherung → Aus Datei wiederherstellen** einspielen. Die Produktion bleibt unberührt.
- **App:** Die Debug-Version heißt **MeterBook Dev** (`net.mister_k.meterbook.dev`) und lässt sich neben der echten App installieren – mit eigener Server-Adresse und Anmeldung.
- **Ablauf:** auf `main` entwickeln → `edge` in der Testumgebung prüfen → `node scripts/release.mjs X.Y.Z --push` → Version in der Produktions-`docker-compose.yml` erhöhen.

## Sicherung

Eine Sicherung ist eine ZIP-Datei mit allen Nutzern (inkl. Passwort-Hashes), Zählern, Ablesungen, Tarifen, Abschlägen und Fotos – unabhängig von der Datenbank.

- **Automatisch:** alle `BACKUP_INTERVAL_HOURS` Stunden (Standard 24) nach `/data/backups`; die letzten `BACKUP_KEEP` (14) automatischen bleiben, manuelle bleiben, bis man sie löscht.
- **Im Web** (Administratoren): **Sicherung** – jetzt sichern, herunterladen, löschen, wiederherstellen (vorher wird der aktuelle Stand automatisch gesichert), Fotos aufräumen.
- **Per Skript über HTTP** (`BACKUP_TOKEN` setzen), z. B. täglich per Windows-Aufgabenplanung oder cron auf einem anderen Rechner – so liegt eine Kopie nicht auf derselben Platte:
  ```bash
  curl -fsS -H "Authorization: Bearer $BACKUP_TOKEN" https://meterbook.example.de/api/backup -o meterbook-$(date +%F).zip
  ```
  Mit `?store=true` bleibt zusätzlich eine Kopie auf dem Server.
- **Per Skript im Container:**
  ```bash
  docker exec meterbook node dist/cli.js backup                  # nach /data/backups
  docker exec meterbook node dist/cli.js list
  docker exec meterbook node dist/cli.js restore /data/backups/<datei>.zip --yes
  docker cp meterbook:/data/backups ./meterbook-backups           # Sicherungen herauskopieren
  ```

Nach einem Wiederherstellen müssen sich alle neu anmelden.

### Datenmitnahme für Nutzer

Jeder Nutzer kann unter **Einstellungen → Meine Daten** alle eigenen Daten als ZIP herunterladen und wieder einlesen – z. B. auf einem neu aufgesetzten Server. Beim Einlesen wird nur ergänzt: Zähler mit gleichem Namen werden zusammengeführt, Ablesungen zum selben Zeitpunkt nicht verdoppelt. Vorher zeigt **Prüfen**, was dazukäme.

## Fotos

**Eingang:** Fotos landen sofort im Eingang, die Erkennung läuft auf dem Server im Hintergrund – man kann mehrere Zähler direkt nacheinander fotografieren. Die Android-App lädt Fotos auch später hoch, wenn gerade kein Netz da ist, und meldet per Benachrichtigung, sobald Ergebnisse zum Prüfen bereitliegen. Im Eingang (App und Web) prüft man ein Foto nach dem anderen und speichert die Ablesung oder verwirft das Foto.

**Fertige Bilder:** Statt zu fotografieren lassen sich in App und Web über **Aus Fotos wählen** vorhandene Bilder in den Eingang legen, auch mehrere auf einmal. Als Ablesezeit gilt die Aufnahmezeit aus dem Bild (EXIF), sonst das Datum aus der Mediathek.

**Zuschnitt:** Beim Speichern wird das Foto auf den Bereich mit den Ziffern (plus Rand) zugeschnitten, der Rest des Bildes wird verworfen – die Vorschau beim Prüfen zeigt genau diesen Ausschnitt. Mit „Ganzes Foto behalten“ bleibt es vollständig. Ältere, bestätigte Fotos lassen sich unter **Sicherung → Fotos zuschneiden** oder per `docker exec meterbook node dist/cli.js photos-crop` nachträglich zuschneiden (vorher wird automatisch gesichert); Fotos ohne bekannte Ziffernlage bleiben unverändert.

**Aufbewahrung:** Fotos werden nach `PHOTO_RETENTION_DAYS` Tagen gelöscht (Standard 400, `0` = nie); die Ablesungen mit Wert und Erkennungsergebnis bleiben. 400 Tage decken eine ganze Abrechnungsperiode plus die Zeit bis zur Jahresabrechnung ab. Fotos im Eingang, die nie einem Zähler zugeordnet wurden, verschwinden nach 30 Tagen.

**Testen ohne API-Schlüssel:** `OCR_FAKE=1` simuliert die Erkennung (nur für die Entwicklung, nie in der Produktion).

## KI-Einschätzung

Zwei Minuten nach der letzten neuen, geänderten oder gelöschten Ablesung (oder Abwesenheit) erstellt der Server im Hintergrund eine gemeinsame Einschätzung für alle Zähler des Nutzers. Sie steht auf der Übersicht und beim jeweiligen Zähler; auf der Übersicht im Web lässt sie sich auch von Hand neu erstellen.

- Der Server rechnet, Claude deutet nur: An die Anthropic-API gehen die Verbräuche zwischen den Ablesungen, Monatswerte, Abrechnung, Preise, Abwesenheiten sowie Name, Ort und **Notizen** der Zähler – keine E-Mail-Adresse, kein Nutzername, keine Zählernummer.
- In den Notizen eines Zählers (*Einstellungen* des Zählers) helfen Angaben wie „Im Urlaub laufen Kühlschrank und Mini-PC weiter“ oder „Heizung bei Abwesenheit auf 16 Grad“.
- `INSIGHTS_MODEL` wählt das Modell (Standard `claude-opus-5-6`), `off` schaltet die Funktion ab.

## E-Mail und Erinnerungen

**Einrichten:** In der `.env` `PUBLIC_URL` (Adresse der Web-App, für die Links), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` und `MAIL_FROM` setzen – bei SMTP2Go `mail.smtp2go.com`, Port 587 (oder 2525), dazu einen SMTP-Benutzer aus dem SMTP2Go-Konto; die Absender-Domain muss dort bestätigt sein. Ohne `SMTP_HOST` verschickt MeterBook nichts, sondern legt jede Mail als `.eml`-Datei unter `/data/mail-outbox` ab – praktisch für die Testumgebung.

**Einladung:** Unter **Nutzer → Nutzer anlegen** mit „Einladung per E-Mail senden“ bekommt die Person einen Link (7 Tage gültig), legt ihr Passwort selbst fest und ist direkt angemeldet. Über das Brief-Symbol in der Nutzerliste lässt sich die Einladung – oder für bestehende Konten ein Link zum Passwort festlegen – erneut senden. Eine offene Registrierung gibt es bewusst nicht.

**Passwort vergessen:** auf der Anmeldeseite (Web und App). Der Link gilt eine Stunde; danach sind alle anderen Sitzungen des Kontos abgemeldet.

**Erinnerungen** (je Nutzer unter **Einstellungen**, gilt für Web, App und E-Mail gemeinsam):
- *Wöchentlich* jeden Montag um 9 Uhr, *monatlich* am 1. um 9 Uhr (Zeitzone `TZ`).
- Fällig ist ein Zähler, der seit dem Termin noch nicht abgelesen wurde; Ablesungen vom Vortag zählen mit.
- Per E-Mail kommt genau eine Mail je Termin mit allen fälligen Zählern (abschaltbar). War der Server um 9 Uhr aus, wird sie am selben Tag nachgeholt.
- Die Android-App zeigt die Erinnerung, bis alles abgelesen ist – angeheftet oder, falls weggewischt, täglich neu. Aus der Benachrichtigung heraus: **Ablesen** oder **Überspringen**.
- **Überspringen** gilt für den aktuellen oder schon vorab für den nächsten Termin (z. B. im Urlaub). Mit dem nächsten Termin ist der alte erledigt – Erinnerungen stapeln sich nie.

## Datenbank

MeterBook nutzt **SQLite**: eine Datei, kein zusätzlicher Dienst. Für einige Haushalte mit wöchentlichen Ablesungen (einige tausend Zeilen im Jahr) ist das schneller als jeder Datenbankserver – Postgres brächte hier keinen spürbaren Gewinn, aber einen zweiten Container und aufwendigere Sicherungen. Sollte sich das ändern, ist der Umstieg über das Sicherungsformat möglich: Sicherung erstellen, Server mit Postgres aufsetzen, Sicherung einspielen.

## Erste Schritte

1. Im Web-Frontend anmelden, unter **Zähler hinzufügen** die Zähler anlegen. Vorlagen gibt es für Strom (digital, 1.8.0), Heizstrom HT/NT (Stichtag Juli) und Wasser.
2. Beim Zähler unter **Tarife & Abschläge** Preise eintragen. Bei Preisänderungen einfach einen neuen Tarif ab dem Stichtag anlegen; die Kosten werden zeitanteilig aufgeteilt.
3. Alte Jahreswerte unter **Berichte & Export → Importieren** einlesen (Vorlage zum Herunterladen).
4. App installieren, Server-Adresse und Zugangsdaten eingeben, ablesen.

Für weitere Personen (z. B. Familie) legt ein Administrator unter **Nutzer** ein eigenes Konto an. Jedes Konto sieht nur seine eigenen Zähler.

## Wie gerechnet wird

- Zwischen zwei Ablesungen wird linear interpoliert; daraus entstehen Werte für Wochen, Monate und Abrechnungsperioden. Liegen um eine Periodengrenze mehr als 45 Tage zwischen den Ablesungen, ist der Wert als *geschätzt* markiert.
- Laufende Perioden werden anhand des Verlaufs im Vorjahr hochgerechnet (Heizstrom im Winter höher), sonst mit dem Jahresdurchschnitt.
- In der Ansicht *Tage* zählt nur bis zur letzten Ablesung als Verbrauch; Tage danach erscheinen grau als Prognose.
- **Abwesenheit** (*Einstellungen → Abwesenheit*, gilt für alle Zähler): Die Prognose nutzt den in dieser Zeit gemessenen Verbrauch, ohne passende Ablesungen den eingestellten Anteil des Üblichen. Ein niedriger Verbrauch löst dann keine Warnung aus. Ohne letzten Tag gilt sie jeweils bis heute.
- Gerätewechsel (Endstand alt / Anfangsstand neu) werden herausgerechnet, die Reihe läuft ohne Sprung weiter.
- Plausibilitätsprüfung beim Erfassen: fallender Stand, ungewöhnlich hoher oder niedriger Verbrauch.

## Entwicklung

```bash
cd server && cp .env.example .env && npm install && npx prisma migrate dev && npm run dev
cd web && npm install && npm run dev          # http://localhost:5173, API-Proxy auf :3000
cd server && npm test                          # Tests der Verbrauchs- und Kostenrechnung, Zahlen, Zeitstempel
cd web && npm test                             # Tests der Datums- und Zahleneingabe
```

Android: Ordner `android/` in Android Studio öffnen. `./gradlew assembleDebug` baut **MeterBook Dev**, `./gradlew assembleRelease` die echte App (nach `apk/meterbook-X.Y.Z.apk`).

### Android-App veröffentlichen

Die App gibt es zum Download auf [kuehnert.online/meterbook](https://kuehnert.online/meterbook/) (und staging.kuehnert.online/meterbook), aus dem gemeinsamen App-Store unter `https://store.kuehnert.online/meterbook`: `latest.json` (die neueste Version), `releases.json` (alle noch vorhandenen) und die APK unter `/meterbook/X.Y.Z/meterbook-X.Y.Z.apk`.

Gebaut, signiert und veröffentlicht wird sie bei GitHub: `node scripts/release.mjs X.Y.Z --push` setzt das Tag `vX.Y.Z`, und `.github/workflows/apk.yml` baut daraus die APK, hängt sie als Artefakt an und lädt sie mit dem `publish.mjs` des Stores hoch (gleichzeitig baut `docker.yml` das Server-Image). Von Hand gestartet (Run workflow) baut er nur.

**Updates in der App:** Die App fragt höchstens einmal am Tag `latest.json`, lädt eine neuere APK im WLAN von selbst (über mobile Daten auf Knopfdruck), prüft Prüfsumme, Paketname, Signatur und Versionscode und installiert auf Knopfdruck unter *Einstellungen → Updates*. **MeterBook Dev** aktualisiert sich nicht. Version 0.4.0 und älter kennen das noch nicht, dort die neue APK einmal von Hand installieren.

Einmalig einrichten:

1. **Signaturschlüssel.** Alle Versionen müssen mit demselben Schlüssel signiert sein, sonst lehnt Android das Update ab. Er liegt außerhalb des Repos (`meterbook-release.jks` und `keystore.properties` mit Passwort); **gut aufbewahren**, ohne ihn gibt es nie wieder ein Update. Auf GitHub als Secrets:

   ```sh
   gh secret set METERBOOK_KEYSTORE_BASE64 -R kuehnert/MeterBook < meterbook-release.jks.base64   # base64 -w0 meterbook-release.jks
   gh secret set METERBOOK_KEYSTORE_PASSWORD -R kuehnert/MeterBook                              # storePassword aus keystore.properties
   ```

   Lokal signiert `./gradlew assembleRelease` damit, wenn `android/keystore.properties` (nicht eingecheckt) auf den Schlüssel zeigt; ohne die Datei mit dem Debug-Schlüssel des Rechners – solche APKs lassen sich nicht über die veröffentlichte App installieren.
2. **App-Store.** Auf der Admin-Seite (`https://store.kuehnert.online/admin`) das Programm `meterbook` anlegen und dort einen Upload-Schlüssel erzeugen, dann:

   ```sh
   gh secret set APPSTORE_TOKEN -R kuehnert/MeterBook
   ```

Von Hand geht es auch: `./gradlew assembleRelease`, dann mit `APPSTORE_TOKEN` in der Umgebung

```sh
curl -fsSL https://store.kuehnert.online/publish.mjs -o publish.mjs
node publish.mjs publish --app meterbook --version X.Y.Z --file apk:android:apk/meterbook-X.Y.Z.apk [--dry-run]
```
