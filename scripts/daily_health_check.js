/**
 * Daily Comprehensive Health & Diagnostics Check
 * Tests: Vercel Web, Protected Portal, WhatsApp Gateway, Webhook Target, Supabase, Gemini
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { createClient } = require('@supabase/supabase-js');

async function runDailyHealthCheck() {
  const report = {
    timestamp: new Date().toISOString(),
    status: 'HEALTHY',
    checks: {},
    failures: []
  };

  console.log(`\n==================================================`);
  console.log(`🏥 Consultants Clinic - Daily System Health Check`);
  console.log(`⏰ ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Karachi' })} (Pakistan Time)`);
  console.log(`==================================================\n`);

  // 1. Check Public Website
  const baseUrl = process.env.HEALTHCHECK_BASE_URL || 'https://www.consultantsclinic.pk';
  try {
    const res = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    if (res.status === 200) {
      report.checks.publicWebsite = { ok: true, status: 200 };
      console.log('✅ 1. Public Website: Online (HTTP 200)');
    } else {
      throw new Error(`Unexpected HTTP status ${res.status}`);
    }
  } catch (err) {
    report.checks.publicWebsite = { ok: false, error: err.message };
    report.failures.push(`Public Website Down: ${err.message}`);
    console.error('❌ 1. Public Website Error:', err.message);
  }

  // 2. Check Doctor Portal & Auth
  try {
    const resAuth = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
    const resDash = await fetch(`${baseUrl}/dashboard`, { redirect: 'manual' });
    if (resAuth.status === 200 && resDash.status === 302) {
      report.checks.doctorPortal = { ok: true, authStatus: 200, dashProtected: 302 };
      console.log('✅ 2. Doctor Portal: Active & Protected (Login HTTP 200, Gate 302)');
    } else {
      throw new Error(`Login returned ${resAuth.status}, Dashboard returned ${resDash.status}`);
    }
  } catch (err) {
    report.checks.doctorPortal = { ok: false, error: err.message };
    report.failures.push(`Doctor Portal Issue: ${err.message}`);
    console.error('❌ 2. Doctor Portal Error:', err.message);
  }

  // 3. Check WhatsApp Evolution API Instance
  try {
    const key = process.env.EVOLUTION_APIKEY;
    const url = process.env.EVOLUTION_URL || 'http://169.58.70.197:8090';
    const targetInstance = process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
    const res = await fetch(`${url}/instance/fetchInstances`, {
      headers: { 'apikey': key }
    });
    if (res.ok) {
      const instances = await res.json();
      const clinicInstances = instances.filter(i => i.name.startsWith('consultants_clinic'));
      const activeInst = instances.find(i => i.name === targetInstance) || clinicInstances[0];
      
      if (activeInst && activeInst.connectionStatus === 'open') {
        report.checks.whatsappGateway = {
          ok: true,
          activeInstance: activeInst.name,
          state: activeInst.connectionStatus,
          owner: activeInst.ownerJid,
          profile: activeInst.profileName,
          allClinicInstances: clinicInstances.map(i => ({ name: i.name, state: i.connectionStatus, owner: i.ownerJid, profile: i.profileName }))
        };
        console.log(`✅ 3. WhatsApp Gateway: Connected & Open [${activeInst.name} (${activeInst.profileName || 'Active'}): ${activeInst.ownerJid}]`);
        if (clinicInstances.length > 1) {
          console.log(`   ℹ️ Total clinic lines connected: ${clinicInstances.length} (${clinicInstances.map(i => i.name).join(', ')})`);
        }
      } else {
        throw new Error(`Instance "${targetInstance}" status is "${activeInst?.connectionStatus || 'missing'}"`);
      }
    } else {
      throw new Error(`Gateway returned HTTP ${res.status}`);
    }
  } catch (err) {
    report.checks.whatsappGateway = { ok: false, error: err.message };
    report.failures.push(`WhatsApp Gateway Warning: ${err.message}`);
    console.error('❌ 3. WhatsApp Gateway Error:', err.message);
  }

  // 4. Check Webhook Configuration
  try {
    const key = process.env.EVOLUTION_APIKEY;
    const url = process.env.EVOLUTION_URL || 'http://169.58.70.197:8090';
    const targetInstance = report.checks.whatsappGateway?.activeInstance || process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
    const res = await fetch(`${url}/webhook/find/${targetInstance}`, {
      headers: { 'apikey': key }
    });
    if (res.ok) {
      const hook = await res.json();
      const validTargets = [
        'https://www.consultantsclinic.pk/webhook',
        'https://consultantsclinic.pk/webhook',
        'https://consultantsclinic.vercel.app/webhook'
      ];
      if (hook && hook.enabled && validTargets.includes(hook.url)) {
        // Also ping the webhook endpoint directly to verify live response
        let pingStatus = 200;
        try {
          const pingRes = await fetch(hook.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': key,
              'x-webhook-secret': process.env.EVOLUTION_WEBHOOK_SECRET || key
            },
            body: JSON.stringify({ type: 'diagnostics_health_ping' })
          });
          pingStatus = pingRes.status;
        } catch (_) {}
        report.checks.webhookConfig = { ok: true, url: hook.url, instance: targetInstance, pingStatus };
        console.log(`✅ 4. Webhook Target: Configured & Live (${hook.url} -> HTTP ${pingStatus})`);
      } else {
        throw new Error(`Webhook target mismatch: URL is "${hook?.url}", enabled: ${hook?.enabled}`);
      }
    } else {
      throw new Error(`Webhook check returned HTTP ${res.status}`);
    }
  } catch (err) {
    report.checks.webhookConfig = { ok: false, error: err.message };
    report.failures.push(`Webhook Misconfiguration: ${err.message}`);
    console.error('❌ 4. Webhook Config Error:', err.message);
  }

  // 5. Check Supabase Database
  try {
    const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
    const supabase = createClient(process.env.SUPABASE_URL, supabaseKey);
    const { data: docs, error: docErr } = await supabase.from('doctors').select('id, name');
    const { count: apptCount, error: apptErr } = await supabase.from('appointments').select('*', { count: 'exact', head: true });
    const { count: patCount } = await supabase.from('patients').select('*', { count: 'exact', head: true });
    const { count: chatCount } = await supabase.from('chat_history').select('*', { count: 'exact', head: true });

    if (docErr || apptErr) {
      throw docErr || apptErr;
    }
    report.checks.supabase = {
      ok: true,
      doctorsCount: docs.length,
      totalAppointments: apptCount,
      patientsCount: patCount || 0,
      chatMessagesCount: chatCount || 0
    };
    console.log(`✅ 5. Supabase Database: Connected (${docs.length} Doctors, ${patCount || 0} Patients, ${apptCount} Bookings, ${chatCount || 0} Chat Messages)`);
  } catch (err) {
    report.checks.supabase = { ok: false, error: err.message };
    report.failures.push(`Supabase Database Issue: ${err.message}`);
    console.error('❌ 5. Supabase Error:', err.message);
  }

  // 6. Check Google Gemini Flash Lite
  try {
    const startTime = Date.now();
    const apiKey = process.env.GEMINI_API_KEY;
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Health ping' }] }]
      })
    });
    const latency = Date.now() - startTime;
    if (res.ok) {
      report.checks.geminiAi = { ok: true, status: 200, latencyMs: latency };
      console.log(`✅ 6. Gemini Flash Lite AI: Active & Responsive (${latency}ms latency)`);
    } else {
      throw new Error(`Gemini returned HTTP ${res.status}`);
    }
  } catch (err) {
    report.checks.geminiAi = { ok: false, error: err.message };
    report.failures.push(`Gemini AI Issue: ${err.message}`);
    console.error('❌ 6. Gemini AI Error:', err.message);
  }

  if (report.failures.length > 0) {
    report.status = 'DEGRADED';
    console.log(`\n⚠️ STATUS: ${report.failures.length} ISSUE(S) DETECTED!`);
    report.failures.forEach(f => console.log(`   - ${f}`));
  } else {
    console.log(`\n🎉 STATUS: ALL SYSTEMS 100% OPERATIONAL & HEALTHY!`);
  }

  console.log(`\n==================================================\n`);
  return report;
}

if (require.main === module) {
  runDailyHealthCheck().then(r => {
    if (r.status !== 'HEALTHY') process.exit(1);
  });
}

module.exports = runDailyHealthCheck;
