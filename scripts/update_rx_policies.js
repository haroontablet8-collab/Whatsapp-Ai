/**
 * DEPRECATED AND RETIRED: This script previously created permissive anonymous policies.
 * It is now replaced by the secure database containment migration (database_containment_and_hardening.sql).
 * Running this script will strictly DROP any permissive policies on prescriptions.
 */
const { Client } = require('pg');

async function lockdownRxPolicies() {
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

  console.log('Revoking permissive anonymous prescription policies...');
  await client.query(`
    BEGIN;
    DROP POLICY IF EXISTS "Public read prescriptions" ON public.prescriptions;
    DROP POLICY IF EXISTS "Public read prescription templates" ON public.prescription_templates;
    DROP POLICY IF EXISTS "Auth insert prescriptions" ON public.prescriptions;
    DROP POLICY IF EXISTS "Auth update prescriptions" ON public.prescriptions;
    DROP POLICY IF EXISTS "Auth insert prescription templates" ON public.prescription_templates;

    REVOKE ALL ON public.prescriptions FROM anon, authenticated, PUBLIC;
    REVOKE ALL ON public.prescription_templates FROM anon, authenticated, PUBLIC;
    COMMIT;
  `);

  console.log('✓ Insecure prescription policies dropped and client privileges revoked.');
  await client.end();
}

if (require.main === module) {
  lockdownRxPolicies().catch(console.error);
}

module.exports = { lockdownRxPolicies };
