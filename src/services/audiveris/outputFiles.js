const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

// Trova tutti i file MusicXML (.mxl/.musicxml/.xml) prodotti da Audiveris
// per un dato input, cercando dentro outputDir (non piu' accanto al file
// sorgente: input e output sono ora in cartelle separate).
const findMusicXmlFiles = (imagePath, outputDir) => {
  const base = path.basename(imagePath, path.extname(imagePath));
  const extPriority = ['.mxl', '.musicxml', '.xml'];
  const found = new Set();

  if (!fs.existsSync(outputDir)) {
    return [];
  }

  // Caso 1: singolo file dentro outputDir, es. mayItBe.mxl
  extPriority.forEach((ext) => {
    const direct = path.join(outputDir, `${base}${ext}`);
    if (fs.existsSync(direct)) {
      found.add(direct);
    }
  });

  // Caso 2: "book folder" dedicata dentro outputDir (nominata come l'input
  // senza estensione) contenente uno o piu' file per movimento.
  const bookDir = path.join(outputDir, base);
  if (fs.existsSync(bookDir) && fs.statSync(bookDir).isDirectory()) {
    fs.readdirSync(bookDir)
      .filter((f) => extPriority.some((ext) => f.endsWith(ext)))
      .forEach((f) => found.add(path.join(bookDir, f)));
  }

  // Caso 3: file multipli dentro outputDir con suffisso numerico,
  // es. mayItBe-1.mxl, mayItBe-2.mxl (naming da movimento).
  fs.readdirSync(outputDir)
    .filter((f) => f.startsWith(`${base}-`) && extPriority.some((ext) => f.endsWith(ext)))
    .forEach((f) => found.add(path.join(outputDir, f)));

  return [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
};

// Trova il/i file .omr generati da Audiveris per un dato input, dentro outputDir.
const findOmrFiles = (imagePath, outputDir) => {
  const base = path.basename(imagePath, path.extname(imagePath));
  const found = [];

  if (!fs.existsSync(outputDir)) {
    return found;
  }

  const directOmr = path.join(outputDir, `${base}.omr`);
  if (fs.existsSync(directOmr)) {
    found.push(directOmr);
  }

  const bookDir = path.join(outputDir, base);
  if (fs.existsSync(bookDir) && fs.statSync(bookDir).isDirectory()) {
    fs.readdirSync(bookDir)
      .filter((f) => f.endsWith('.omr'))
      .sort()
      .forEach((f) => found.push(path.join(bookDir, f)));
  }

  return found;
};

// Legge il layout OMR (.omr) di UN sheet: quante parti sono state
// riconosciute e la loro struttura. Non assume alcun numero fisso di parti
// ne' un'etichettatura SATB predefinita: l'etichetta reale viene decisa in
// musicxml/parser.js a partire dal nome effettivamente scritto sullo spartito.
const inspectOmrLayout = (omrPath) => {
  if (!fs.existsSync(omrPath)) {
    return null;
  }

  const zip = new AdmZip(omrPath);
  const bookEntry = zip.getEntries().find((entry) => /book\.xml$/i.test(entry.entryName));
  if (!bookEntry) {
    return null;
  }

  const xml = bookEntry.getData().toString('utf8');
  const logicalPartRegex = /<logical-part id="([^"]+)"[^>]*staff-count="([^"]+)"[^>]*>/g;
  const parts = [];
  const seenIds = new Set();
  let partMatch;

  while ((partMatch = logicalPartRegex.exec(xml))) {
    const partId = partMatch[1];
    const staffCount = partMatch[2];
    if (seenIds.has(partId)) {
      continue;
    }
    seenIds.add(partId);
    parts.push({ partId, staffCount });
  }

  parts.sort((left, right) => Number(left.partId) - Number(right.partId));

  return { sourceFile: omrPath, partCount: parts.length, parts };
};

module.exports = {
  findMusicXmlFiles,
  findOmrFiles,
  inspectOmrLayout
};