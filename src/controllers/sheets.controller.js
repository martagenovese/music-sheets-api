const Sheet = require('../models/sheet.model');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { parseStringPromise } = require('xml2js');
const AdmZip = require('adm-zip');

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

exports.parseJinglebells = async (req, res, next) => {
  try {
    const imagePath = path.join(__dirname, '..', 'img', 'jinglebells.jpg');

    // Helper: fallback hardcoded notes for the four voices
    const fallback = {
      soprano: ['G4', 'G4', 'G4', 'E4', 'D4', 'C4'],
      alto: ['E4', 'E4', 'D4', 'C4', 'B3'],
      tenor: ['C3', 'C3', 'D3', 'E3'],
      bass: ['G2', 'G2', 'G2', 'E2']
    };

    // Helper to parse an existing output file (xml/musicxml/mxl)
    const parseOutputFile = async (outFile) => {
      let xml;
      if (/\.mxl$/i.test(outFile)) {
        const zip = new AdmZip(outFile);
        const entries = zip.getEntries();
        const xmlEntry = entries.find(e => /\.musicxml$|\.xml$/i.test(e.entryName));
        if (!xmlEntry) {
          throw new Error('No XML entry found inside MXL');
        }
        xml = xmlEntry.getData().toString('utf8');
      } else {
        xml = fs.readFileSync(outFile, 'utf8');
      }
      const parsed = await parseStringPromise(xml);
      const parts = {};
      const scorePartList = parsed['score-partwise'] && parsed['score-partwise']['part-list'] && parsed['score-partwise']['part-list'][0]['score-part'];
      const partNameById = {};
      if (scorePartList) {
        scorePartList.forEach((sp) => {
          const id = sp.$.id;
          const name = sp['part-name'] && sp['part-name'][0] ? sp['part-name'][0] : id;
          partNameById[id] = name;
        });
      }
      const xmlParts = parsed['score-partwise']['part'] || [];
      xmlParts.forEach((p) => {
        const pid = p.$.id;
        const name = partNameById[pid] || pid;
        parts[name] = [];
        const measures = p.measure || [];
        measures.forEach((m) => {
          const notes = m.note || [];
          notes.forEach((n) => {
            if (n.rest) return;
            if (!n.pitch) return;
            const step = n.pitch[0].step && n.pitch[0].step[0];
            const octave = n.pitch[0].octave && n.pitch[0].octave[0];
            if (step && octave) parts[name].push(`${step}${octave}`);
          });
        });
      });
      return parts;
    };

    // Check for existing exported MusicXML/MXL before running Audiveris
    const audCmd = process.env.AUDIVERIS_CMD; // path to audiveris CLI wrapper (recommended)
    // Alternatively support running Audiveris as a JAR via JAVA_CMD + AUDIVERIS_JAR
    const audJar = process.env.AUDIVERIS_JAR; // path to audiveris.jar
    const javaCmd = process.env.JAVA_CMD || 'java';

    const runAudiveris = () => {
      return new Promise((resolve, reject) => {
        let exe;
        let args = ['-batch', '-export', imagePath];
        if (audCmd) {
          exe = audCmd;
        } else if (audJar) {
          exe = javaCmd;
          args = ['-jar', audJar, '-batch', '-export', imagePath];
        } else {
          // Try common install path on Windows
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

    // Try to locate existing output before running Audiveris
    const candidates = [
      imagePath.replace(/\.jpe?g$/i, '.xml'),
      imagePath.replace(/\.jpe?g$/i, '.musicxml'),
      imagePath.replace(/\.jpe?g$/i, '.mxl')
    ];
    const existingOut = candidates.find((p) => fs.existsSync(p));
    if (existingOut) {
      try {
        const parts = await parseOutputFile(existingOut);
        return res.json({ parsed: parts, note: 'parsed existing exported file' });
      } catch (e) {
        return res.status(502).json({ error: 'Failed to parse existing exported file', details: e.message });
      }
    }

    try {
      const result = await runAudiveris();
      const outFile = candidates.find((p) => fs.existsSync(p));
      if (outFile) {
        const parts = await parseOutputFile(outFile);
        return res.json({ parsed: parts, audiveris: result });
      }
      return res.status(502).json({ error: 'Audiveris ran but no MusicXML produced', audiveris: result });
    } catch (runErr) {
      const diag = runErr && typeof runErr === 'object' ? runErr : { err: runErr };
      return res.json({ parsed: fallback, note: 'fallback used; Audiveris failed or not configured', diagnostics: diag });
    }

    // Fallback: return a simple hardcoded set of notes for testing
    return res.json({ parsed: fallback, note: 'fallback used; set AUDIVERIS_CMD env to enable real parsing' });
  } catch (err) {
    next(err);
  }
};

