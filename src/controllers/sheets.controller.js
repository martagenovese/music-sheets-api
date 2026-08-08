const Sheet = require('../models/sheet.model');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { parseStringPromise } = require('xml2js');
const AdmZip = require('adm-zip');
const fsp = fs.promises;

const IMG_DIR = path.join(__dirname, '..', 'img');
const DATA_DIR = path.join(__dirname, '..', '..', 'data');

const emptyResult = {
  metadata: {
    sourceFile: null,
    divisions: null,
    timeSignature: null,
    partCount: 0,
    parts: []
  },
  voices: {}
};

exports.getAll = async (req, res, next) => {
  try {
    res.json(await Sheet.getAll());
  } catch (err) {
    next(err);
  }
};

exports.getOne = async (req, res, next) => {
  try {
    const sheet = await Sheet.getById(req.params.id);
    if (!sheet) return res.status(404).json({ error: 'Not found' });
    res.json(sheet);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const { owner, path } = req.body;
    if (!owner || !path) {
      return res.status(400).json({ error: 'owner and path are required' });
    }
    res.status(201).json(await Sheet.create(owner, path));
  } catch (err) {
    next(err);
  }
};

// Risolve un nome file (o path relativo) fornito dall'utente in un path
// assoluto DENTRO IMG_DIR, impedendo path traversal (es. "../../etc/passwd").
const resolveImagePath = (rawInput) => {
  if (!rawInput || typeof rawInput !== 'string') {
    throw new Error('filename is required');
  }

  const candidate = path.isAbsolute(rawInput)
    ? rawInput
    : path.join(IMG_DIR, rawInput);

  const resolved = path.resolve(candidate);
  const resolvedImgDir = path.resolve(IMG_DIR);

  if (!resolved.startsWith(resolvedImgDir + path.sep) && resolved !== resolvedImgDir) {
    throw new Error('filename must be inside the img directory');
  }

  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  return resolved;
};

const durationTypeLabels = {
  whole: 'whole',
  half: 'half',
  quarter: 'quarter',
  eighth: 'eighth',
  '16th': 'sixteenth',
  '32nd': 'thirtysecond',
  '64th': 'sixtyfourth'
};

// Legge il layout OMR (.omr, generato da Audiveris accanto al file sorgente)
// per sapere quante parti/voci sono state riconosciute e come si chiamano.
const inspectOmrLayout = (imagePath) => {
  const omrPath = imagePath.replace(/\.(jpe?g|png|pdf)$/i, '.omr');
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

    parts.push({
      partId,
      staffCount,
      suggestedLabel: `part-${partId}`
    });
  }

  parts.sort((left, right) => Number(left.partId) - Number(right.partId));

  if (parts.length === 4) {
    ['soprano', 'alto', 'tenor', 'bass'].forEach((label, index) => {
      if (parts[index]) {
        parts[index].suggestedLabel = label;
      }
    });
  }

  return {
    sourceFile: omrPath,
    partCount: parts.length,
    parts
  };
};

// Legge il MusicXML (dentro .mxl o come .xml/.musicxml) e restituisce
// { metadata, voices } etichettato per voce quando possibile.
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
      const name = sp['part-name'] && sp['part-name'][0] ? sp['part-name'][0] : id;
      partNameById[id] = name;
    });
  }

  const layoutParts = layout && Array.isArray(layout.parts) ? layout.parts : [];
  const xmlParts = scorePartwise.part || [];
  const voices = {};

  xmlParts.forEach((p, partIndex) => {
    const pid = p.$.id;
    const partLabel = (layoutParts[partIndex] && layoutParts[partIndex].suggestedLabel)
      || partNameById[pid]
      || `part-${partIndex + 1}`;

    const notes = [];
    const measures = p.measure || [];
    measures.forEach((m, measureIndex) => {
      const measureNumber = m.$ && m.$.number ? Number(m.$.number) : measureIndex + 1;
      const measureNotes = m.note || [];
      measureNotes.forEach((n) => {
        const pitch = n.pitch && n.pitch[0];
        const step = pitch && pitch.step && pitch.step[0];
        const octave = pitch && pitch.octave && pitch.octave[0];
        const alter = pitch && pitch.alter && pitch.alter[0];
        const isRest = !!n.rest;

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
            dots
          }
        };

        if (alter) {
          note.alter = Number(alter);
        }

        notes.push(note);
      });
    });

    voices[partLabel] = notes;
  });

  return {
    metadata: {
      sourceFile: layout ? layout.sourceFile : null,
      divisions,
      timeSignature: beatsPerMeasure && beatType ? `${beatsPerMeasure}/${beatType}` : null,
      partCount: layout ? layout.partCount : xmlParts.length,
      parts: layoutParts
    },
    voices
  };
};

const runAudiveris = (imagePath) => {
  const audCmd = process.env.AUDIVERIS_CMD;
  const audJar = process.env.AUDIVERIS_JAR;
  const javaCmd = process.env.JAVA_CMD || 'java';

  return new Promise((resolve, reject) => {
    let exe;
    let args = ['-batch', '-export', imagePath];
    if (audCmd) {
      exe = audCmd;
    } else if (audJar) {
      exe = javaCmd;
      args = ['-jar', audJar, '-batch', '-export', imagePath];
    } else {
      const defaultPath = 'C:\\Program Files\\Audiveris\\Audiveris.exe';
      if (fs.existsSync(defaultPath)) {
        exe = defaultPath;
      } else {
        return reject(new Error('No AUDIVERIS_CMD, AUDIVERIS_JAR set, and no default Audiveris found'));
      }
    }

    execFile(exe, args, (err, stdout, stderr) => {
      if (err) return reject({ err, stdout, stderr, used: exe });
      resolve({ stdout, stderr, used: exe });
    });
  });
};

// Parser generico: prende il path assoluto di un'immagine (dentro IMG_DIR)
// e restituisce { parsed, layout, sourceFile, audiveris? }.
const parseSheetImage = async (imagePath, { saveToFile = false, outputFile } = {}) => {
  const candidates = [
    imagePath.replace(/\.(jpe?g|png|pdf)$/i, '.xml'),
    imagePath.replace(/\.(jpe?g|png|pdf)$/i, '.musicxml'),
    imagePath.replace(/\.(jpe?g|png|pdf)$/i, '.mxl')
  ];
  const existingOut = candidates.find((p) => fs.existsSync(p));
  const layout = inspectOmrLayout(imagePath);
  let parsed;
  let audiverisResult;
  let outFile = existingOut;

  if (existingOut) {
    parsed = await parseOutputFile(existingOut, layout);
  } else {
    audiverisResult = await runAudiveris(imagePath);
    outFile = candidates.find((p) => fs.existsSync(p));
    if (!outFile) {
      throw new Error('Audiveris ran but no MusicXML produced');
    }
    parsed = await parseOutputFile(outFile, layout);
  }

  if (saveToFile) {
    const payload = {
      generatedAt: new Date().toISOString(),
      sourceFile: outFile,
      layout,
      parsed
    };
    const baseName = path.basename(imagePath, path.extname(imagePath));
    const resolvedOutputFile = outputFile
      || path.join(DATA_DIR, `${baseName}-parsed.json`);
    await fsp.mkdir(path.dirname(resolvedOutputFile), { recursive: true });
    await fsp.writeFile(resolvedOutputFile, JSON.stringify(payload, null, 2), 'utf8');
    return { savedTo: resolvedOutputFile, payload, audiveris: audiverisResult, sourceFile: outFile };
  }

  return { parsed, layout, audiveris: audiverisResult, sourceFile: outFile };
};

// GET /sheets/parse?filename=jinglebells.jpg
exports.parseSheet = async (req, res, next) => {
  try {
    const filename = req.query.filename || req.params.filename;
    const imagePath = resolveImagePath(filename);
    const result = await parseSheetImage(imagePath);
    return res.json({
      parsed: result.parsed,
      layout: result.layout,
      audiveris: result.audiveris,
      sourceFile: result.sourceFile
    });
  } catch (err) {
    if (err.message === 'filename is required' || err.message.includes('must be inside') || err.message.startsWith('File not found')) {
      return res.status(400).json({ error: err.message });
    }
    const diag = err && typeof err === 'object' ? err : { err };
    return res.json({ parsed: emptyResult, note: 'Audiveris failed or not configured', diagnostics: diag });
  }
};

// GET /sheets/parse-to-file?filename=jinglebells.jpg&outputFile=...
exports.parseSheetToFile = async (req, res, next) => {
  try {
    const filename = req.query.filename || req.params.filename;
    const outputFile = req.query.outputFile;
    const imagePath = resolveImagePath(filename);
    const result = await parseSheetImage(imagePath, { saveToFile: true, outputFile });
    return res.status(201).json({
      savedTo: result.savedTo,
      sourceFile: result.sourceFile,
      layout: result.payload.layout,
      generatedAt: result.payload.generatedAt
    });
  } catch (err) {
    if (err.message === 'filename is required' || err.message.includes('must be inside') || err.message.startsWith('File not found')) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
};