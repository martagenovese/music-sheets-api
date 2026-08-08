const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { parseStringPromise } = require('xml2js');
const AdmZip = require('adm-zip');
const fsp = fs.promises;

const FILESHEETS_DIR = path.join(__dirname, '..', 'filesheets');
const LEGACY_IMG_DIR = path.join(__dirname, '..', 'img');
const DATA_DIR = path.join(__dirname, '..', '..', 'data');

const emptyResult = {
  metadata: {
    sourceFiles: [],
    divisions: null,
    timeSignature: null,
    partCount: 0,
    parts: [],
    movementCount: 0,
  },
  voices: {},
};

const durationTypeLabels = {
  whole: 'whole',
  half: 'half',
  quarter: 'quarter',
  eighth: 'eighth',
  '16th': 'sixteenth',
  '32nd': 'thirtysecond',
  '64th': 'sixtyfourth',
};

const resolveImagePath = (rawInput) => {
  if (!rawInput || typeof rawInput !== 'string') {
    throw new Error('filename is required');
  }

  const candidate = path.isAbsolute(rawInput) ? rawInput : path.join(FILESHEETS_DIR, rawInput);
  let resolved = path.resolve(candidate);

  if (!fs.existsSync(resolved) && !path.isAbsolute(rawInput)) {
    const legacyCandidate = path.join(LEGACY_IMG_DIR, rawInput);
    const legacyResolved = path.resolve(legacyCandidate);
    if (fs.existsSync(legacyResolved)) {
      resolved = legacyResolved;
    }
  }

  const allowedDirs = [path.resolve(FILESHEETS_DIR), path.resolve(LEGACY_IMG_DIR)];
  const insideAllowedDir = allowedDirs.some((dir) => resolved.startsWith(dir + path.sep) || resolved === dir);

  if (!insideAllowedDir) {
    throw new Error('filename must be inside the filesheets directory');
  }

  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  return resolved;
};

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

const findOmrFiles = (imagePath) => {
  const dir = path.dirname(imagePath);
  const base = path.basename(imagePath, path.extname(imagePath));
  const found = [];

  const directOmr = path.join(dir, `${base}.omr`);
  if (fs.existsSync(directOmr)) {
    found.push(directOmr);
  }

  const bookDir = path.join(dir, base);
  if (fs.existsSync(bookDir) && fs.statSync(bookDir).isDirectory()) {
    fs.readdirSync(bookDir)
      .filter((f) => f.endsWith('.omr'))
      .sort()
      .forEach((f) => found.push(path.join(bookDir, f)));
  }

  return found;
};

const findMusicXmlFiles = (imagePath) => {
  const dir = path.dirname(imagePath);
  const base = path.basename(imagePath, path.extname(imagePath));
  const extPriority = ['.mxl', '.musicxml', '.xml'];
  const found = new Set();

  extPriority.forEach((ext) => {
    const direct = path.join(dir, `${base}${ext}`);
    if (fs.existsSync(direct)) {
      found.add(direct);
    }
  });

  const bookDir = path.join(dir, base);
  if (fs.existsSync(bookDir) && fs.statSync(bookDir).isDirectory()) {
    fs.readdirSync(bookDir)
      .filter((f) => extPriority.some((ext) => f.endsWith(ext)))
      .forEach((f) => found.add(path.join(bookDir, f)));
  }

  fs.readdirSync(dir)
    .filter((f) => f.startsWith(`${base}-`) && extPriority.some((ext) => f.endsWith(ext)))
    .forEach((f) => found.add(path.join(dir, f)));

  return [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
};

const isGenericPartName = (name, partId) => {
  if (!name || !name.trim()) return true;
  const trimmed = name.trim();
  if (trimmed === partId) return true;
  if (/^part\s*\d*$/i.test(trimmed)) return true;
  return false;
};

const parseOutputFile = async (outFile, layout) => {
  let xml;
  if (/\.mxl$/i.test(outFile)) {
    const zip = new AdmZip(outFile);
    const entries = zip.getEntries();
    const xmlEntry = entries.find((e) => /\.musicxml$|\.xml$/i.test(e.entryName));
    if (!xmlEntry) {
      throw new Error('No XML entry found inside MXL');
    }
    xml = xmlEntry.getData().toString('utf8');
  } else {
    xml = fs.readFileSync(outFile, 'utf8');
  }

  const parsed = await parseStringPromise(xml);
  const scorePartwise = parsed['score-partwise'];

  const firstAttributes = scorePartwise.part
    && scorePartwise.part[0].measure
    && scorePartwise.part[0].measure[0].attributes
    && scorePartwise.part[0].measure[0].attributes[0];
  const divisions = firstAttributes && firstAttributes.divisions
    ? Number(firstAttributes.divisions[0])
    : 1;
  const timeSig = firstAttributes && firstAttributes.time && firstAttributes.time[0];
  const beatsPerMeasure = timeSig && timeSig.beats ? Number(timeSig.beats[0]) : null;
  const beatType = timeSig && timeSig['beat-type'] ? Number(timeSig['beat-type'][0]) : null;

  const scorePartList = scorePartwise['part-list'] && scorePartwise['part-list'][0]['score-part'];
  const partNameById = {};
  if (scorePartList) {
    scorePartList.forEach((sp) => {
      const id = sp.$.id;
      const name = sp['part-name'] && sp['part-name'][0] ? sp['part-name'][0] : null;
      partNameById[id] = name;
    });
  }

  const xmlParts = scorePartwise.part || [];
  const voices = {};
  const partsMetadata = [];
  let maxMeasure = 0;

  xmlParts.forEach((p, partIndex) => {
    const pid = p.$.id;
    const rawName = partNameById[pid];
    const baseLabel = !isGenericPartName(rawName, pid)
      ? rawName.trim()
      : `part-${partIndex + 1}`;

    const notesByXmlVoice = {};
    const measures = p.measure || [];
    measures.forEach((m, measureIndex) => {
      const measureNumber = m.$ && m.$.number ? Number(m.$.number) : measureIndex + 1;
      maxMeasure = Math.max(maxMeasure, measureNumber);
      const measureNotes = m.note || [];
      measureNotes.forEach((n) => {
        const pitch = n.pitch && n.pitch[0];
        const step = pitch && pitch.step && pitch.step[0];
        const octave = pitch && pitch.octave && pitch.octave[0];
        const alter = pitch && pitch.alter && pitch.alter[0];
        const isRest = !!n.rest;
        const xmlVoice = n.voice && n.voice[0] ? n.voice[0] : '1';

        const durationUnits = n.duration ? Number(n.duration[0]) : null;
        const beats = durationUnits !== null ? durationUnits / divisions : null;
        const rawType = n.type && n.type[0] ? n.type[0] : null;
        const durationType = rawType ? (durationTypeLabels[rawType] || rawType) : null;
        const dots = (n.dot || []).length;

        const note = {
          measure: measureNumber,
          isRest,
          pitch: step && octave ? `${step}${octave}` : null,
          duration: {
            units: durationUnits,
            beats,
            type: durationType,
            dots,
          },
        };

        if (alter) {
          note.alter = Number(alter);
        }

        if (!notesByXmlVoice[xmlVoice]) {
          notesByXmlVoice[xmlVoice] = [];
        }
        notesByXmlVoice[xmlVoice].push(note);
      });
    });

    const xmlVoiceIds = Object.keys(notesByXmlVoice).sort((a, b) => Number(a) - Number(b));
    const hasMultipleVoices = xmlVoiceIds.length > 1;

    xmlVoiceIds.forEach((voiceId, voiceIndex) => {
      const label = hasMultipleVoices
        ? `${baseLabel} (voce ${voiceIndex + 1})`
        : baseLabel;
      voices[label] = notesByXmlVoice[voiceId];
    });

    partsMetadata.push({
      partId: pid,
      label: baseLabel,
      partName: rawName || null,
      voiceCount: xmlVoiceIds.length,
    });
  });

  return {
    metadata: {
      divisions,
      timeSignature: beatsPerMeasure && beatType ? `${beatsPerMeasure}/${beatType}` : null,
      partCount: xmlParts.length,
      parts: partsMetadata,
      measureCount: maxMeasure,
    },
    voices,
  };
};

const mergeMovements = (movementResults, sourceFiles) => {
  const merged = {
    metadata: {
      sourceFiles,
      divisions: movementResults[0] ? movementResults[0].metadata.divisions : null,
      timeSignature: movementResults[0] ? movementResults[0].metadata.timeSignature : null,
      partCount: movementResults[0] ? movementResults[0].metadata.partCount : 0,
      parts: movementResults[0] ? movementResults[0].metadata.parts : [],
      movementCount: movementResults.length,
    },
    voices: {},
  };

  let measureOffset = 0;

  movementResults.forEach((result, movementIndex) => {
    Object.entries(result.voices).forEach(([label, notes]) => {
      if (!merged.voices[label]) {
        merged.voices[label] = [];
      }
      notes.forEach((note) => {
        merged.voices[label].push({
          ...note,
          measure: note.measure + measureOffset,
          movement: movementIndex + 1,
        });
      });
    });
    measureOffset += result.metadata.measureCount;
  });

  return merged;
};

const extractTotalSheets = (stdout) => {
  const match = stdout && stdout.match(/(\d+)\s+sheets in/);
  return match ? Number(match[1]) : null;
};

const extractInvalidSheets = (stdout) => {
  if (!stdout) return [];
  const invalid = new Set();
  const regex = /\[[^\]]*#(\d+)\][^\n]*flagged as invalid/g;
  let match;
  while ((match = regex.exec(stdout))) {
    invalid.add(Number(match[1]));
  }
  return [...invalid];
};

const toSheetRangeArg = (sheetNumbers) => {
  const sorted = [...sheetNumbers].sort((a, b) => a - b);
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i += 1) {
    const curr = sorted[i];
    if (curr !== prev + 1) {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = curr;
    }
    prev = curr;
  }

  return ranges.join(',');
};

const summarizeAudiverisLog = (stdout) => {
  if (!stdout) return [];
  return stdout
    .split(/\r?\n/)
    .filter((line) => /^(WARN|ERROR)\b/.test(line.trim())
      || /flagged as invalid/.test(line)
      || /exported to/.test(line)
      || /Could not export/.test(line))
    .slice(-15);
};

const runAudiveris = (imagePath) => {
  const audCmd = process.env.AUDIVERIS_CMD;
  const audJar = process.env.AUDIVERIS_JAR;
  const javaCmd = process.env.JAVA_CMD || 'java';

  const buildInvocation = (targetPath, extraArgs = []) => {
    let exe;
    let args = ['-batch', '-export', ...extraArgs, '--', targetPath];
    if (audCmd) {
      exe = audCmd;
    } else if (audJar) {
      exe = javaCmd;
      args = ['-jar', audJar, '-batch', '-export', ...extraArgs, '--', targetPath];
    } else {
      const defaultPath = 'C:\\Program Files\\Audiveris\\Audiveris.exe';
      if (fs.existsSync(defaultPath)) {
        exe = defaultPath;
      } else {
        throw new Error('No AUDIVERIS_CMD, AUDIVERIS_JAR set, and no default Audiveris found');
      }
    }
    return { exe, args };
  };

  const execute = (targetPath, extraArgs = []) => new Promise((resolve, reject) => {
    const { exe, args } = buildInvocation(targetPath, extraArgs);
    execFile(exe, args, (err, stdout, stderr) => {
      if (err) return reject({ err, stdout, stderr, used: exe });
      resolve({ stdout, stderr, used: exe });
    });
  });

  return execute(imagePath).catch((failure) => {
    const stdout = failure && failure.stdout;
    const invalidSheets = extractInvalidSheets(stdout);
    const totalSheets = extractTotalSheets(stdout);

    if (!invalidSheets.length || !totalSheets) {
      throw failure;
    }

    const validSheets = [];
    for (let n = 1; n <= totalSheets; n += 1) {
      if (!invalidSheets.includes(n)) {
        validSheets.push(n);
      }
    }

    if (!validSheets.length) {
      throw failure;
    }

    const omrProjectPath = imagePath.replace(/\.(jpe?g|png|pdf)$/i, '.omr');
    const retryTarget = fs.existsSync(omrProjectPath) ? omrProjectPath : imagePath;

    const sheetRange = toSheetRangeArg(validSheets);
    return execute(retryTarget, ['-sheets', sheetRange]).then((result) => ({
      ...result,
      skippedSheets: invalidSheets,
      retriedWithSheets: sheetRange,
      resumedFromProject: retryTarget === omrProjectPath,
    }));
  });
};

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
    audiverisResult = {
      used: audiverisResult.used,
      skippedSheets: audiverisResult.skippedSheets,
      retriedWithSheets: audiverisResult.retriedWithSheets,
      resumedFromProject: audiverisResult.resumedFromProject,
      logExcerpt: summarizeAudiverisLog(audiverisResult.stdout),
    };
  }

  if (audiverisResult && audiverisResult.skippedSheets && audiverisResult.skippedSheets.length) {
    warnings.push({
      type: 'skipped_pages',
      message: `Pagine escluse perche' Audiveris non ha trovato pentagrammi validi: ${audiverisResult.skippedSheets.join(', ')}`,
      pages: audiverisResult.skippedSheets,
    });
  }

  const omrFiles = findOmrFiles(imagePath);
  const layouts = musicXmlFiles.map((_, index) => {
    const omrPath = omrFiles.length === 1 ? omrFiles[0] : omrFiles[index];
    return omrPath ? inspectOmrLayout(omrPath) : null;
  });

  const movementResults = [];
  for (let i = 0; i < musicXmlFiles.length; i += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await parseOutputFile(musicXmlFiles[i], layouts[i]);
      movementResults.push(result);
    } catch (parseErr) {
      warnings.push({
        type: 'movement_parse_failed',
        message: `Impossibile leggere ${musicXmlFiles[i]}: ${parseErr.message}`,
        file: musicXmlFiles[i],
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
      parsed,
    };
    const baseName = path.basename(imagePath, path.extname(imagePath));
    const resolvedOutputFile = outputFile || path.join(DATA_DIR, `${baseName}-parsed.json`);
    await fsp.mkdir(path.dirname(resolvedOutputFile), { recursive: true });
    await fsp.writeFile(resolvedOutputFile, JSON.stringify(payload, null, 2), 'utf8');
    return { savedTo: resolvedOutputFile, payload, audiveris: audiverisResult, sourceFiles: musicXmlFiles, warnings };
  }

  return { parsed, layouts, audiveris: audiverisResult, sourceFiles: musicXmlFiles, warnings };
};

const isInputValidationError = (err) => {
  const message = err && typeof err.message === 'string' ? err.message : null;
  if (!message) {
    return false;
  }
  return message === 'filename is required'
    || message.includes('must be inside')
    || message.startsWith('File not found');
};

const describeError = (err) => {
  if (err && err.err && (err.stdout !== undefined || err.stderr !== undefined)) {
    return {
      message: err.err && err.err.message ? err.err.message : 'Audiveris execution failed',
      exitCode: err.err && err.err.code,
      command: err.used,
      logExcerpt: summarizeAudiverisLog(err.stdout),
      stderr: err.stderr && err.stderr.length > 2000 ? `${err.stderr.slice(0, 2000)}... (troncato)` : err.stderr,
    };
  }
  if (err instanceof Error) {
    return { message: err.message, stack: err.stack };
  }
  return { message: 'Unknown error', raw: err };
};

module.exports = {
  emptyResult,
  resolveImagePath,
  inspectOmrLayout,
  findOmrFiles,
  findMusicXmlFiles,
  parseOutputFile,
  mergeMovements,
  extractTotalSheets,
  extractInvalidSheets,
  toSheetRangeArg,
  summarizeAudiverisLog,
  runAudiveris,
  parseSheetImage,
  isInputValidationError,
  describeError,
};