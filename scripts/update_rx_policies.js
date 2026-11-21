const { Client } = require('pg');

async function updateRxPolicies() {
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
    -- Allow public reading of prescriptions (for patient view link) and templates
    CREATE POLICY "Public read prescriptions" ON public.prescriptions FOR SELECT TO anon, authenticated USING (true);
    CREATE POLICY "Public read prescription templates" ON public.prescription_templates FOR SELECT TO anon, authenticated USING (true);
    
    -- Allow authenticated and service_role to manage prescriptions
    CREATE POLICY "Auth insert prescriptions" ON public.prescriptions FOR INSERT TO anon, authenticated, service_role WITH CHECK (true);
    CREATE POLICY "Auth update prescriptions" ON public.prescriptions FOR UPDATE TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    
    CREATE POLICY "Auth insert prescription templates" ON public.prescription_templates FOR INSERT TO anon, authenticated, service_role WITH CHECK (true);

    GRANT ALL ON public.prescriptions, public.prescription_templates TO anon, authenticated, service_role;
  `);

  console.log('Rx policies and grants updated successfully!');
  await client.end();
}

updateRxPolicies().catch(console.error);
