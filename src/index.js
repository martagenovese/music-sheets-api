const express = require('express');
const app = require('./app');
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Listening on port ${PORT}`);
});
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

