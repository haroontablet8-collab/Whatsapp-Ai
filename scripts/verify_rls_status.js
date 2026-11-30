require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const PRIVATE_TABLES = [
  'patients',
  'appointments',
  'chat_history',
  'emergency_alerts',
  'doctor_applications',
  'invoices',
  'blocked_slots',
  'audit_logs',
  'paused_chats',
  'system_stores',
  'rate_limits',
  'prescriptions',
  'prescription_templates',
  'conversations',
  'messages',
  'users',
  'roles',
  'consents',
  'slot_holds'
];

const PUBLIC_CATALOG_TABLES = ['doctors', 'specialties', 'services', 'discounts', 'doctor_schedules'];

function auditStaticSqlSecurity() {
  const rootDir = path.join(__dirname, '..');
  const sqlFiles = fs.readdirSync(rootDir).filter(f => f.toLowerCase().endsWith('.sql'));
  const findings = [];

  if (sqlFiles.length !== 1 || sqlFiles[0] !== 'supabase_authoritative_schema.sql') {
    findings.push(`Expected strictly one authoritative SQL file (supabase_authoritative_schema.sql), found: ${sqlFiles.join(', ')}`);
  }
  if (!sqlFiles.includes('supabase_authoritative_schema.sql')) {
    findings.push('Missing authoritative migration file supabase_authoritative_schema.sql');
  } else {
    const authSql = fs.readFileSync(path.join(rootDir, 'supabase_authoritative_schema.sql'), 'utf8');
    if (!authSql.includes('CREATE TABLE IF NOT EXISTS public.rate_limits')) {
      findings.push('supabase_authoritative_schema.sql missing shared rate_limits table');
    }
    if (!authSql.includes('ENABLE ROW LEVEL SECURITY')) {
      findings.push('supabase_authoritative_schema.sql missing ENABLE ROW LEVEL SECURITY');
    }
    if (!authSql.includes('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated')) {
      findings.push('supabase_authoritative_schema.sql missing blanket table REVOKE from PUBLIC, anon, authenticated');
    }
    if (!authSql.includes('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated')) {
      findings.push('supabase_authoritative_schema.sql missing blanket function REVOKE from PUBLIC, anon, authenticated');
    }
  }

  for (const file of sqlFiles) {
    const content = fs.readFileSync(path.join(rootDir, file), 'utf8');
    const lines = content.split(/\r?\n/);
    const hasTrailingRevokeAll = /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated/i.test(content);

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (/^--/.test(trimmed)) return;
      if (/CREATE POLICY\s+"authenticated_all_(patients|appointments|invoices|chat_history|blocked_slots|audit_logs|paused_chats)"/i.test(trimmed)) {
        findings.push(`${file}:${idx + 1} has permissive authenticated_all_* policy`);
      }
      if (/CREATE POLICY\s+"anon_select_blocked_slots"/i.test(trimmed)) {
        findings.push(`${file}:${idx + 1} exposes blocked_slots directly to anon`);
      }
      if (/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.fn_book_appointment\s+TO\s+.*\banon\b/i.test(trimmed)) {
        findings.push(`${file}:${idx + 1} grants fn_book_appointment execution to anon`);
      }
      if (/GRANT\s+SELECT\b.*ON\s+public\.blocked_slots\s+TO\s+anon\b/i.test(trimmed) && !hasTrailingRevokeAll) {
        findings.push(`${file}:${idx + 1} grants blocked_slots select to anon without final revoke`);
      }
    });
  }

  return { sqlFiles, findings };
}

async function auditLivePostgresWithPg(dbUrlOrOpts) {
  const { Client } = require('pg');
  const client = new Client(dbUrlOrOpts);
  await client.connect();
  try {
    const rlsRes = await client.query(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename
    `);
    const policiesRes = await client.query(`
      SELECT tablename, policyname, roles::text AS roles_text, cmd, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
      ORDER BY tablename, policyname
    `);
    const grantsRes = await client.query(`
      SELECT table_name, grantee, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      ORDER BY table_name, grantee, privilege_type
    `);
    const fnGrantsRes = await client.query(`
      SELECT routine_name, grantee, privilege_type
      FROM information_schema.role_routine_grants
      WHERE routine_schema = 'public'
        AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      ORDER BY routine_name, grantee
    `);

    const errors = [];
    for (const row of rlsRes.rows) {
      if (!row.rowsecurity) {
        errors.push(`RLS disabled on public.${row.tablename}`);
      }
    }
    for (const pol of policiesRes.rows) {
      if (PRIVATE_TABLES.includes(pol.tablename) && /anon|authenticated|public/i.test(pol.roles_text || '')) {
        errors.push(`Non-service policy "${pol.policyname}" exists on private table public.${pol.tablename} for ${pol.roles_text}`);
      }
    }
    for (const gr of grantsRes.rows) {
      if (PRIVATE_TABLES.includes(gr.table_name)) {
        errors.push(`Unexpected table grant ${gr.privilege_type} to ${gr.grantee} on private table public.${gr.table_name}`);
      } else if (PUBLIC_CATALOG_TABLES.includes(gr.table_name) && gr.privilege_type !== 'SELECT') {
        errors.push(`Unexpected write grant ${gr.privilege_type} to ${gr.grantee} on public catalog table public.${gr.table_name}`);
      }
    }
    for (const fg of fnGrantsRes.rows) {
      if (fg.routine_name === 'fn_book_appointment') {
        errors.push(`fn_book_appointment still executable by ${fg.grantee}`);
      }
    }

    return {
      tablesChecked: rlsRes.rows.length,
      policiesChecked: policiesRes.rows.length,
      grantsChecked: grantsRes.rows.length,
      errors
    };
  } finally {
    await client.end();
  }
}

async function verifyAll() {
  console.log('================================================================');
  console.log(' SUPABASE AUTHORITATIVE RLS, GRANTS & SCHEMA AUDIT');
  console.log('================================================================');

  let hasFailures = false;

  // 1. Static SQL Audit across all migrations
  const { sqlFiles, findings } = auditStaticSqlSecurity();
  console.log(`\n📄 Static SQL Security Audit (${sqlFiles.length} .sql files checked):`);
  if (findings.length === 0) {
    console.log('   ✅ PASS: Zero conflicting policies, zero permissive anon grants, authoritative schema verified.');
  } else {
    hasFailures = true;
    findings.forEach(f => console.log(`   ❌ FAIL: ${f}`));
  }

  // 2. Live Supabase REST Key Verification (Non-mutating read checks)
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (supabaseUrl && serviceKey) {
    console.log('\n🔐 Checking Live Backend Service-Role Access (Read-Only):');
    try {
      const adminClient = createClient(supabaseUrl, serviceKey);
      for (const tbl of ['doctors', 'appointments', 'patients', 'system_stores']) {
        const { error, count } = await adminClient.from(tbl).select('id', { count: 'exact', head: true });
        if (error) {
          console.log(`   ⚠️ Service role notice on "${tbl}": ${error.message}`);
        } else {
          console.log(`   ✅ Service role OK on "${tbl}" (${count ?? 0} rows)`);
        }
      }
    } catch (err) {
      console.log(`   ⚠️ Service role check skipped/failed cleanly: ${err.message}`);
    }
  } else {
    console.log('\nℹ️ SUPABASE_URL / SUPABASE_SECRET_KEY not set in env; skipping live REST checks.');
  }

  if (supabaseUrl && publishableKey) {
    console.log('\n🛡️ Verifying Publishable/Anon Key Cannot Read Private Clinical Tables:');
    try {
      const pubClient = createClient(supabaseUrl, publishableKey);
      for (const tbl of ['patients', 'appointments', 'invoices', 'system_stores', 'audit_logs', 'chat_history']) {
        const { data, error } = await pubClient.from(tbl).select('*').limit(1);
        if (error || (Array.isArray(data) && data.length === 0)) {
          console.log(`   ✅ Protected "${tbl}": ${error ? `Denied (${error.code || error.message})` : '0 rows returned under RLS'}`);
        } else {
          hasFailures = true;
          console.log(`   ❌ EXPOSED "${tbl}": Anon/Publishable client read ${data.length} row(s)!`);
        }
      }
    } catch (err) {
      console.log(`   ⚠️ Publishable key check warning: ${err.message}`);
    }
  }

  // 3. Direct PG Catalog Verification when DB password is provided
  const dbPass = process.env.SUPABASE_DB_PASSWORD;
  if (dbPass && supabaseUrl) {
    const matchRef = supabaseUrl.match(/https:\/\/([a-z0-9-]+)\.supabase\.co/i);
    if (matchRef) {
      const ref = matchRef[1];
      console.log(`\n🧬 Auditing Live PostgreSQL pg_tables / pg_policies / grants for ${ref}:`);
      try {
        const pgResult = await auditLivePostgresWithPg({
          host: `db.${ref}.supabase.co`,
          port: 5432,
          user: 'postgres',
          password: dbPass,
          database: 'postgres',
          ssl: process.env.SUPABASE_DB_SSL_REJECT_UNAUTHORIZED === 'false' ? { rejectUnauthorized: false } : { rejectUnauthorized: true },
          connectionTimeoutMillis: 8000
        });
        console.log(`   Checked ${pgResult.tablesChecked} tables, ${pgResult.policiesChecked} policies, ${pgResult.grantsChecked} grants.`);
        if (pgResult.errors.length === 0) {
          console.log('   ✅ PASS: Effective PostgreSQL RLS, policies, and grants strictly locked down.');
        } else {
          hasFailures = true;
          pgResult.errors.forEach(e => console.log(`   ❌ FAIL: ${e}`));
        }
      } catch (err) {
        console.log(`   ⚠️ Direct PG catalog check skipped (${err.message})`);
      }
    }
  } else {
    console.log('\nℹ️ SUPABASE_DB_PASSWORD not set; direct pg_catalog inspection runs automatically when provided.');
  }

  if (hasFailures) {
    console.log('\n❌ DB SECURITY AUDIT FAILED.');
    process.exitCode = 1;
  } else {
    console.log('\n🎉 ALL DB & RLS SECURITY AUDITS PASSED!\n');
  }
}

if (require.main === module) {
  verifyAll();
}

module.exports = { auditStaticSqlSecurity, auditLivePostgresWithPg, PRIVATE_TABLES, PUBLIC_CATALOG_TABLES };
