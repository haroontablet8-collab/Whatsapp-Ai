const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, 'supabase_authoritative_schema.sql'), 'utf8');

module.exports = {
  MASTER_RLS_SQL: sql
};
