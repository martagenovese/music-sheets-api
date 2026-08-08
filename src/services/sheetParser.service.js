const fs = require('fs');
const path = require('path');
const fsp = fs.promises;
const config = require('../config/paths');
const { runAudiveris, summarizeAudiverisLog } = require('./audiveris/runner');
const { findMusicXmlFiles, findOmrFiles, inspectOmrLayout } = require('./audiveris/outputFiles');
const { parseOutputFile, mergeMovements } = require('./musicxml/parser');

const emptyResult = {
  metadata: {
    sourceFiles: [],
    divisions: null,
    timeSignature: null,
    partCount: 0,
    parts: [],
    movementCount: 0
  },
  voices: {}
};

// Risolve un nome file (o path relativo) fornito dall'utente in un path
// assoluto DENTRO FILE_DIR, impedendo path traversal.
const resolveImagePath = (rawInput) => {
  if (!rawInput || typeof rawInput !== 'string') {
    throw new Error('filename is required');
  }

  const candidate = path.isAbsolute(rawInput) ? rawInput : path.join(config.FILE_DIR, rawInput);
  const resolved = path.resolve(candidate);
  const resolvedFileDir = path.resolve(config.FILE_DIR);

  if (!resolved.startsWith(resolvedFileDir + path.sep) && resolved !== resolvedFileDir) {
    throw new Error('filename must be inside the file directory');
  }

  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  return resolved;
};

// Parser generico: prende il path assoluto di un'immagine o PDF (dentro
// FILE_DIR) e restituisce { parsed, layouts, sourceFiles, audiveris, warnings }.
// Gestisce sia un singolo output sia piu' output (PDF multipagina con piu'
// brani), ed e' resiliente a pagine/movimenti singolarmente problematici.
const parseSheetImage = async (imagePath, { saveToFile = false, outputFile } = {}) => {
  let musicXmlFiles = findMusicXmlFiles(imagePath);
  let audiverisResult;
  const warnings = [];

  if (!musicXmlFiles.length) {
    audiverisResult = await runAudiveris(imagePath);
    musicXmlFiles = findMusicXmlFiles(imagePath);
    if (!musicXmlFiles.length) {
      throw new Error('Audiveris ran but no MusicXML produced');
    }
    // Teniamo solo un riassunto del log (poche righe rilevanti), non il
    // dump completo: e' rumore per chi consuma l'API in caso di successo.
    audiverisResult = {
      used: audiverisResult.used,
      skippedSheets: audiverisResult.skippedSheets,
      retriedWithSheets: audiverisResult.retriedWithSheets,
      resumedFromProject: audiverisResult.resumedFromProject,
      logExcerpt: summarizeAudiverisLog(audiverisResult.stdout)
    };
  }

  if (audiverisResult && audiverisResult.skippedSheets && audiverisResult.skippedSheets.length) {
    warnings.push({
      type: 'skipped_pages',
      message: `Pagine escluse perche' Audiveris non ha trovato pentagrammi validi: ${audiverisResult.skippedSheets.join(', ')}`,
      pages: audiverisResult.skippedSheets
    });
  }

  const omrFiles = findOmrFiles(imagePath);
  const layouts = musicXmlFiles.map((_, index) => {
    const omrPath = omrFiles.length === 1 ? omrFiles[0] : omrFiles[index];
    return omrPath ? inspectOmrLayout(omrPath) : null;
  });

  // Ogni movimento viene parsato in isolamento: se un file e' corrotto o
  // malformato, non blocca gli altri movimenti gia' andati a buon fine.
  const movementResults = [];
  for (let i = 0; i < musicXmlFiles.length; i += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await parseOutputFile(musicXmlFiles[i]);
      movementResults.push(result);
    } catch (parseErr) {
      warnings.push({
        type: 'movement_parse_failed',
        message: `Impossibile leggere ${musicXmlFiles[i]}: ${parseErr.message}`,
        file: musicXmlFiles[i]
      });
    }
  }

  if (!movementResults.length) {
    const err = new Error('Nessun movimento e\' stato letto con successo');
    err.warnings = warnings;
    throw err;
  }

  const parsed = mergeMovements(movementResults, musicXmlFiles);
  parsed.metadata.warnings = warnings;

  if (saveToFile) {
    const payload = {
      generatedAt: new Date().toISOString(),
      sourceFiles: musicXmlFiles,
      layouts,
      warnings,
      parsed
    };
    const baseName = path.basename(imagePath, path.extname(imagePath));
    const resolvedOutputFile = outputFile || path.join(config.DATA_DIR, `${baseName}-parsed.json`);
    await fsp.mkdir(path.dirname(resolvedOutputFile), { recursive: true });
    await fsp.writeFile(resolvedOutputFile, JSON.stringify(payload, null, 2), 'utf8');
    return { savedTo: resolvedOutputFile, payload, audiveris: audiverisResult, sourceFiles: musicXmlFiles, warnings };
  }

  return { parsed, layouts, audiveris: audiverisResult, sourceFiles: musicXmlFiles, warnings };
};

module.exports = {
  emptyResult,
  resolveImagePath,
  parseSheetImage
};