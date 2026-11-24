const { Client } = require('pg');

async function addDoctorName() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString && !process.env.PGPASSWORD) {
    console.error('DATABASE_URL or PGPASSWORD environment variable required.');
    process.exit(1);
  }

  const client = new Client({
    connectionString: connectionString || undefined,
    host: process.env.PGHOST || 'aws-1-eu-central-1.pooler.supabase.com',
    port: parseInt(process.env.PGPORT || '5432', 10),
    user: process.env.PGUSER || 'postgres.xnmxengybpwgyqyxhumt',
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE || 'postgres',
    ssl: { rejectUnauthorized: process.env.NODE_ENV === 'production' }
  });

  await client.connect();

  await client.query(`
    ALTER TABLE public.prescriptions ADD COLUMN IF NOT EXISTS doctor_name TEXT DEFAULT 'Prof. Dr. Saqib Bajwa';
    NOTIFY pgrst, 'reload schema';
  `);

  console.log('doctor_name column added to prescriptions and schema reloaded!');
  await client.end();
}

if (require.main === module) {
  addDoctorName().catch(console.error);
}

module.exports = { addDoctorName };
