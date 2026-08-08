const app = require('./app');
const { server } = require('./config/env');

app.listen(server.port, server.host, () => {
  console.log(`Listening on ${server.host}:${server.port}`);
});

