const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function runMigration() {
  const connectionString = process.env.DATABASE_URL;
  const pgHost = process.env.PGHOST || 'aws-1-eu-central-1.pooler.supabase.com';
  const pgUser = process.env.PGUSER || 'postgres.xnmxengybpwgyqyxhumt';
  const pgPassword = process.env.PGPASSWORD;
  const pgDatabase = process.env.PGDATABASE || 'postgres';
  const pgPort = parseInt(process.env.PGPORT || '5432', 10);

  if (!connectionString && !pgPassword) {
    console.error('❌ Error: DATABASE_URL or PGPASSWORD environment variable must be set.');
    process.exit(1);
  }

  const sslConfig = process.env.PG_CA_CERT
    ? { rejectUnauthorized: true, ca: process.env.PG_CA_CERT }
    : { rejectUnauthorized: process.env.NODE_ENV === 'production' };

  const clientConfig = connectionString
    ? { connectionString, ssl: sslConfig }
    : {
        host: pgHost,
        port: pgPort,
        user: pgUser,
        password: pgPassword,
        database: pgDatabase,
        ssl: sslConfig
      };

  console.log(`Connecting to PostgreSQL database (${pgHost})...`);
  const client = new Client(clientConfig);

  await client.connect();
  console.log('Connected successfully!');

  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'supabase_master_clinic_schema.sql'), 'utf8');
  console.log('Executing supabase_master_clinic_schema.sql (' + schemaSql.length + ' bytes)...');
  await client.query(schemaSql);
  console.log('Master schema created successfully!');

  const seedSql = fs.readFileSync(path.join(__dirname, '..', 'supabase_seed_data.sql'), 'utf8');
  console.log('Executing supabase_seed_data.sql (' + seedSql.length + ' bytes)...');
  await client.query(seedSql);
  console.log('Seed data inserted successfully!');

  const tablesRes = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
    ORDER BY table_name;
  `);
  console.log('All public tables created (' + tablesRes.rows.length + ' tables):');
  console.log(tablesRes.rows.map(r => r.table_name).join(', '));

  await client.end();
  console.log('Migration execution finished.');
}

if (require.main === module) {
  runMigration().catch(err => {
    console.error('Migration error:', err);
    process.exit(1);
  });
}

module.exports = { runMigration };
