const app = require('./app');
const { server } = require('./config/env');
const { logServerEvent } = require('./utils/serverLogger');

app.listen(server.port, server.host, () => {
  console.log(`Listening on ${server.host}:${server.port}`);
  logServerEvent(`Listening on ${server.host}:${server.port}`);
});

