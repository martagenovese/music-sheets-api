const path = require('path');

// __dirname qui e' src/config, quindi risaliamo di uno per arrivare a src/
const SRC_DIR = path.join(__dirname, '..');

module.exports = {
  // File originali caricati dall'utente (pdf, jpg, png). NON contiene mai
  // output di Audiveris.
  PDFS_DIR: path.join(SRC_DIR, 'storage', 'pdfs'),

  // Tutto cio' che Audiveris produce (.omr, .mxl, .musicxml, .xml), separato
  // in una sottocartella per file sorgente (storage/derived/<basename>/...).
  DERIVED_DIR: path.join(SRC_DIR, 'storage', 'derived'),

  DATA_DIR: path.join(SRC_DIR, '..', 'data'),

  ALLOWED_UPLOAD_EXTENSIONS: ['.pdf', '.jpg', '.jpeg', '.png'],

  audiveris: {
    // Comando/wrapper custom, se impostato ha priorita' su tutto il resto
    cmd: process.env.AUDIVERIS_CMD || null,
    // In alternativa: eseguire come jar con java
    jar: process.env.AUDIVERIS_JAR || null,
    javaCmd: process.env.JAVA_CMD || 'java',
    // Path di default sull'installazione Windows standard
    defaultExePath: 'C:\\Program Files\\Audiveris\\Audiveris.exe'
  }
};