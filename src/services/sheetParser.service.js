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
// assoluto DENTRO PDFS_DIR, impedendo path traversal.
const resolveImagePath = (rawInput) => {
  if (!rawInput || typeof rawInput !== 'string') {
    throw new Error('filename is required');
  }

  const candidate = path.isAbsolute(rawInput) ? rawInput : path.join(config.PDFS_DIR, rawInput);
  const resolved = path.resolve(candidate);
  const resolvedPdfsDir = path.resolve(config.PDFS_DIR);

  if (!resolved.startsWith(resolvedPdfsDir + path.sep) && resolved !== resolvedPdfsDir) {
    throw new Error('filename must be inside the pdfs directory');
  }

  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${path.basename(resolved)}`);
  }

  return resolved;
};

// Cartella derivata dedicata a UN file sorgente: storage/derived/<basename>/
// Cosi' gli output di sheet diversi non si mischiano mai tra loro.
const deriveOutputDir = (imagePath) => {
  const base = path.basename(imagePath, path.extname(imagePath));
  return path.join(config.DERIVED_DIR, base);
};

// Parser generico: prende il path assoluto di un'immagine o PDF (dentro
// PDFS_DIR) e restituisce { parsed, layouts, sourceFiles, audiveris, warnings }.
const parseSheetImage = async (imagePath, { saveToFile = false, outputFile } = {}) => {
  const outputDir = deriveOutputDir(imagePath);
  let musicXmlFiles = findMusicXmlFiles(imagePath, outputDir);
  let audiverisResult;
  const warnings = [];

  if (!musicXmlFiles.length) {
    audiverisResult = await runAudiveris(imagePath, outputDir);
    musicXmlFiles = findMusicXmlFiles(imagePath, outputDir);
    if (!musicXmlFiles.length) {
      throw new Error('Audiveris ran but no MusicXML produced');
    }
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

  const omrFiles = findOmrFiles(imagePath, outputDir);
  const layouts = musicXmlFiles.map((_, index) => {
    const omrPath = omrFiles.length === 1 ? omrFiles[0] : omrFiles[index];
    return omrPath ? inspectOmrLayout(omrPath) : null;
  });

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