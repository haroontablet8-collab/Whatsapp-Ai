const { Client } = require('pg');

async function addDoctorName() {
  const client = new Client({
    host: 'aws-1-eu-central-1.pooler.supabase.com',
    port: 5432,
    user: 'postgres.xnmxengybpwgyqyxhumt',
    password: '8AVQqDXm0lmROKAv',
    database: 'postgres',
    ssl: { rejectUnauthorized: false }
  });

  await client.connect();

  await client.query(`
    ALTER TABLE public.prescriptions ADD COLUMN IF NOT EXISTS doctor_name TEXT DEFAULT 'Prof. Dr. Saqib Bajwa';
    NOTIFY pgrst, 'reload schema';
  `);

  console.log('doctor_name column added to prescriptions and schema reloaded!');
  await client.end();
}

addDoctorName().catch(console.error);
