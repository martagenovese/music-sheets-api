const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('../../config/paths');

// Estrae dal log stdout di Audiveris il numero totale di sheet (pagine)
// nel PDF, es. da "Book | 4 sheets in .../mayItBe.pdf".
const extractTotalSheets = (stdout) => {
  const match = stdout && stdout.match(/(\d+)\s+sheets in/);
  return match ? Number(match[1]) : null;
};

// Estrae i numeri di sheet che Audiveris ha marcato come invalidi, es. da
// "[mayItBe#4] SheetStub | Sheet mayItBe#4 flagged as invalid.".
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

// Converte una lista di numeri di sheet validi in una stringa di range
// compatibile con l'opzione CLI "-sheets" di Audiveris (es. [1,2,3,5] -> "1-3,5").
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

// Estrae solo le righe di log realmente utili (errori, warning, esito
// finale) da un output Audiveris potenzialmente molto lungo.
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

// Esegue Audiveris su imagePath, scrivendo tutti gli output (.omr, .mxl,
// .xml) dentro outputDir invece che accanto al file sorgente.
const runAudiveris = (imagePath, outputDir) => {
  const { cmd: audCmd, jar: audJar, javaCmd, defaultExePath } = config.audiveris;

  fs.mkdirSync(outputDir, { recursive: true });

  const buildInvocation = (targetPath, extraArgs = []) => {
    let exe;
    // "--" e' fondamentale: dice al parser CLI di Audiveris che da qui in
    // poi c'e' solo il file di input, non altri valori per -sheets (che
    // altrimenti "ingoia" anche il path come se fosse un numero di pagina).
    let args = ['-batch', '-export', '-output', outputDir, ...extraArgs, '--', targetPath];
    if (audCmd) {
      exe = audCmd;
    } else if (audJar) {
      exe = javaCmd;
      args = ['-jar', audJar, ...args];
    } else if (fs.existsSync(defaultExePath)) {
      exe = defaultExePath;
    } else {
      throw new Error('No AUDIVERIS_CMD, AUDIVERIS_JAR set, and no default Audiveris found');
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
    // Se l'errore e' dovuto a pagine invalide (es. pagina senza pentagrammi
    // in un PDF multipagina), ritenta escludendo solo quelle pagine.
    const stdout = failure && failure.stdout;
    const invalidSheets = extractInvalidSheets(stdout);
    const totalSheets = extractTotalSheets(stdout);

    if (!invalidSheets.length || !totalSheets) {
      throw failure; // non e' il caso "pagina invalida": propaga l'errore originale
    }

    const validSheets = [];
    for (let n = 1; n <= totalSheets; n += 1) {
      if (!invalidSheets.includes(n)) {
        validSheets.push(n);
      }
    }

    if (!validSheets.length) {
      throw failure; // nessuna pagina valida, non ha senso ritentare
    }

    // Il primo tentativo (fallito solo per l'export finale) ha comunque gia'
    // salvato il progetto .omr con i risultati OMR delle pagine valide,
    // dentro outputDir. Ripartire da li' invece che dal file originale
    // evita di rianalizzare da zero le pagine gia' riuscite.
    const base = path.basename(imagePath, path.extname(imagePath));
    const omrProjectPath = path.join(outputDir, `${base}.omr`);
    const retryTarget = fs.existsSync(omrProjectPath) ? omrProjectPath : imagePath;

    const sheetRange = toSheetRangeArg(validSheets);
    return execute(retryTarget, ['-sheets', sheetRange]).then((result) => ({
      ...result,
      skippedSheets: invalidSheets,
      retriedWithSheets: sheetRange,
      resumedFromProject: retryTarget === omrProjectPath
    }));
  });
};

module.exports = {
  runAudiveris,
  summarizeAudiverisLog,
  extractTotalSheets,
  extractInvalidSheets,
  toSheetRangeArg
};