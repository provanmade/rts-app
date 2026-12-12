// Every path comes from an environment variable with a default that works in a
// fresh clone. The real locations are set only by the mini's LaunchAgent.
const path = require('node:path');
const root = path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
module.exports = {
  root,
  DATA_DIR,
  DB_PATH: path.join(DATA_DIR, 'rts.db'),
  LOG_DIR: path.join(DATA_DIR, 'logs'),
  BACKUP_DIR: path.resolve(process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups')),
  CONFIG_PATH: path.resolve(process.env.CONFIG_PATH || path.join(root, 'config.json')),
  PORT: Number(process.env.PORT || 3010),
};
