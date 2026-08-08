const fs = require('fs');
const { parseStringPromise } = require('xml2js');
const AdmZip = require('adm-zip');

const durationTypeLabels = {
  whole: 'whole',
  half: 'half',
  quarter: 'quarter',
  eighth: 'eighth',
  '16th': 'sixteenth',
  '32nd': 'thirtysecond',
  '64th': 'sixtyfourth'
};

// Un nome di parte e' "generico" (quindi non informativo) se e' vuoto,
// o del tipo "Part1", "PartX", "Voice", o coincide col semplice id numerico.
const isGenericPartName = (name, partId) => {
  if (!name || !name.trim()) return true;
  const trimmed = name.trim();
  if (trimmed === partId) return true;
  if (/^part\s*\d*$/i.test(trimmed)) return true;
  return false;
};

// Legge UN file MusicXML (dentro .mxl o come .xml/.musicxml) e restituisce
// { metadata, voices } etichettato per voce, adattandosi automaticamente al
// numero di parti e rilevando eventuali voci multiple dentro la stessa parte
// (es. un divisi in alcune battute).
const parseOutputFile = async (outFile) => {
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

    // Raccogliamo le note per ogni parte, tenendo traccia del valore reale
    // di <voice> nel MusicXML: se dentro la stessa parte compare piu' di
    // un valore di voce con contenuto reale (es. un divisi in alcune
    // battute), le separiamo in sotto-voci invece di mischiarle o perderle.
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
            dots
          }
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
      voiceCount: xmlVoiceIds.length
    });
  });

  return {
    metadata: {
      divisions,
      timeSignature: beatsPerMeasure && beatType ? `${beatsPerMeasure}/${beatType}` : null,
      partCount: xmlParts.length,
      parts: partsMetadata,
      measureCount: maxMeasure
    },
    voices
  };
};

// Unisce i risultati di piu' movimenti (piu' file MusicXML) in un unico
// oggetto { metadata, voices }, rinumerando le misure in modo continuo
// e taggando ogni nota con il movimento di provenienza.
const mergeMovements = (movementResults, sourceFiles) => {
  const merged = {
    metadata: {
      sourceFiles,
      divisions: movementResults[0] ? movementResults[0].metadata.divisions : null,
      timeSignature: movementResults[0] ? movementResults[0].metadata.timeSignature : null,
      partCount: movementResults[0] ? movementResults[0].metadata.partCount : 0,
      parts: movementResults[0] ? movementResults[0].metadata.parts : [],
      movementCount: movementResults.length
    },
    voices: {}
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
          movement: movementIndex + 1
        });
      });
    });
    measureOffset += result.metadata.measureCount;
  });

  return merged;
};

module.exports = {
  parseOutputFile,
  mergeMovements
};