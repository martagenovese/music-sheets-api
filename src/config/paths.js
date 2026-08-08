const path = require('path');

// __dirname qui e' src/config, quindi risaliamo di uno per arrivare a src/
const SRC_DIR = path.join(__dirname, '..');

module.exports = {
  FILE_DIR: path.join(SRC_DIR, 'filesheets'),
  DATA_DIR: path.join(SRC_DIR, '..', 'data'),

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