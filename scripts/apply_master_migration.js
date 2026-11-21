const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function runMigration() {
  console.log('Connecting to Supabase PostgreSQL at aws-1-eu-central-1.pooler.supabase.com...');
  const client = new Client({
    host: 'aws-1-eu-central-1.pooler.supabase.com',
    port: 5432,
    user: 'postgres.xnmxengybpwgyqyxhumt',
    password: '8AVQqDXm0lmROKAv',
    database: 'postgres',
    ssl: { rejectUnauthorized: false }
  });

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

  // Verify created tables
  const tablesRes = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
    ORDER BY table_name;
  `);
  console.log('All public tables created (' + tablesRes.rows.length + ' tables):');
  console.log(tablesRes.rows.map(r => r.table_name).join(', '));

  // Verify sample count
  const docCount = await client.query('SELECT count(*) FROM public.doctors');
  const specCount = await client.query('SELECT count(*) FROM public.specialties');
  const schedCount = await client.query('SELECT count(*) FROM public.doctor_schedules');
  const discCount = await client.query('SELECT count(*) FROM public.discounts');
  console.log({
    doctors: docCount.rows[0].count,
    specialties: specCount.rows[0].count,
    schedules: schedCount.rows[0].count,
    discounts: discCount.rows[0].count
  });

  await client.end();
  console.log('Migration finished cleanly!');
}

runMigration().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
