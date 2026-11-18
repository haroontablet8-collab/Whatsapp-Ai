require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

async function verifyAll() {
  console.log('================================================================');
  console.log(' SUPABASE MULTI-DATABASE & RLS SECURITY STATUS CHECK');
  console.log('================================================================');

  const targets = [
    {
      name: 'Primary Clinic Database',
      url: process.env.SUPABASE_URL,
      key: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY,
      keyType: (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) ? 'SERVICE_ROLE / SECRET (Privileged)' : 'PUBLISHABLE / ANON_KEY'
    },
    {
      name: 'Dr. Saqib Dedicated Practice Database',
      url: process.env.DR_SAQIB_SUPABASE_URL,
      key: process.env.DR_SAQIB_SUPABASE_SECRET_KEY || process.env.DR_SAQIB_SECRET_KEY || process.env.DR_SAQIB_SUPABASE_SERVICE_ROLE_KEY || process.env.DR_SAQIB_SERVICE_ROLE_KEY || process.env.DR_SAQIB_SUPABASE_PUBLISHABLE_KEY || process.env.DR_SAQIB_SUPABASE_ANON_KEY,
      keyType: (process.env.DR_SAQIB_SUPABASE_SECRET_KEY || process.env.DR_SAQIB_SECRET_KEY || process.env.DR_SAQIB_SUPABASE_SERVICE_ROLE_KEY || process.env.DR_SAQIB_SERVICE_ROLE_KEY) ? 'SERVICE_ROLE / SECRET (Privileged)' : 'PUBLISHABLE / ANON_KEY'
    }
  ];

  const tables = [
    'doctors',
    'patients',
    'appointments',
    'chat_history',
    'emergency_alerts',
    'doctor_applications',
    'invoices',
    'blocked_slots',
    'audit_logs',
    'paused_chats'
  ];

  for (const t of targets) {
    console.log(`\n🔍 Checking [${t.name}]`);
    console.log(`   URL: ${t.url || 'Not Set'}`);
    console.log(`   Key Type: ${t.keyType}`);

    if (!t.url || !t.key) {
      console.log('   ⚠️ Credentials missing, skipping.');
      continue;
    }

    try {
      const client = createClient(t.url, t.key);
      for (const tbl of tables) {
        const { data, error, count } = await client.from(tbl).select('*', { count: 'exact' }).limit(1);
        if (error) {
          console.log(`   ❌ Table "${tbl}": ${error.message} (Code: ${error.code})`);
        } else {
          console.log(`   ✅ Table "${tbl}": Accessible (${count !== null ? count : data.length} records)`);
        }
      }
    } catch (err) {
      console.log(`   ❌ Connection Exception: ${err.message}`);
    }
  }

  console.log('\n================================================================');
  console.log(' Setup Guide: Run SUPABASE_ROW_LEVEL_SECURITY.sql in the SQL');
  console.log(' Editor of both Supabase projects to enable RLS across all tables.');
  console.log('================================================================\n');
}

verifyAll();
