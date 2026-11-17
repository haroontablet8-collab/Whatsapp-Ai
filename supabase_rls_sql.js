const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, 'SUPABASE_ROW_LEVEL_SECURITY.sql'), 'utf8');

module.exports = {
  MASTER_RLS_SQL: sql
};
