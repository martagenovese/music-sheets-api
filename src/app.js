const express = require('express');
const routes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const { logRequest } = require('./utils/serverLogger');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
	logRequest(req, res);
	next();
});
app.use('/', routes);
app.use(errorHandler);

module.exports = app;
