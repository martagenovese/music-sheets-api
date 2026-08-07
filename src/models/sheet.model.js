const pool = require('../config/db');

exports.getAll = async () => {
  const [rows] = await pool.query('SELECT * FROM sheets');
  return rows;
};

exports.getById = async (id) => {
  const [rows] = await pool.query('SELECT * FROM sheets WHERE id = ?', [id]);
  return rows[0];
};

exports.create = async (owner, path) => {
  const [result] = await pool.query(
    'INSERT INTO sheets (owner, path) VALUES (?, ?)',
    [owner, path]
  );
  return exports.getById(result.insertId);
};

exports.deleteById = async (id) => {
  const [result] = await pool.query('DELETE FROM sheets WHERE id = ?', [id]);
  return result;
};
