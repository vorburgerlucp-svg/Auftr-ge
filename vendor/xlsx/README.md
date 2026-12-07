# SheetJS (XLSX-Import, lokal eingebunden)

- Bibliothek: SheetJS Community Edition, Version **0.20.3**
- Quelle: offizielles Paket `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (Datei `dist/xlsx.full.min.js`)
- Lizenz: Apache-2.0 (siehe `LICENSE-SheetJS.txt`)
- SHA-256 des Tarballs `xlsx-0.20.3.tgz`: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`
- SHA-256 der eingebundenen Datei `xlsx-0.20.3.full.min.js` steht unten.
- Warum nicht 0.18.5 (npm): betroffen von CVE-2023-30533 (Prototype Pollution, behoben ab 0.19.3) und CVE-2024-22363 (ReDoS, behoben ab 0.20.2). 0.18.5 wird nicht mehr verwendet.
- Keine CDN-Abhängigkeit: die Datei wird vom eigenen Server ausgeliefert.
- Verwendung nur zum Lesen: `XLSX.read` mit Datentyp `array`. Keine Makroausführung, keine externen Verknüpfungen, keine Ausgabe- oder Schreibfunktionen für die Anwendung.
cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41 *vendor/xlsx/xlsx-0.20.3.full.min.js
