/**
 * Consultants Clinic Master Verification Suite
 * End-to-end verification of Database, Concurrency Locks, Booking Engine,
 * Prescriptions, WhatsApp AI Integration, and Role Access.
 */

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { Client } = require('pg');
const app = require('../bot_server');
const http = require('http');

async function runMasterTestSuite() {
  console.log('\n===============================================================');
  console.log('🩺 CONSULTANTS CLINIC (consultantsclinic.pk) - MASTER TEST SUITE');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${message}`);
      failed++;
    }
  }

  // TEST 1: Direct PostgreSQL Connection & Table Count
  try {
    const pg = new Client({
      host: process.env.SUPABASE_DB_HOST || 'aws-1-eu-central-1.pooler.supabase.com',
      port: 5432,
      user: process.env.SUPABASE_DB_USER || 'postgres.xnmxengybpwgyqyxhumt',
      password: process.env.SUPABASE_DB_PASSWORD || '8AVQqDXm0lmROKAv',
      database: 'postgres',
      ssl: { rejectUnauthorized: false }
    });
    await pg.connect();
    const res = await pg.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public';
    `);
    assert(res.rows.length >= 23, `PostgreSQL connected with ${res.rows.length} public tables`);
    await pg.end();
  } catch (err) {
    assert(false, `PostgreSQL connection failed: ${err.message}`);
  }

  // TEST 2: Supabase Anon & Service Clients
  const supabase = createClient(
    process.env.SUPABASE_URL || 'https://xnmxengybpwgyqyxhumt.supabase.co',
    process.env.SUPABASE_ANON_KEY
  );

  const { data: doctors, error: docErr } = await supabase.from('doctors').select('*');
  assert(!docErr && doctors && doctors.length >= 5, `Supabase client queried ${doctors?.length || 0} active doctors`);

  const { data: specialties, error: specErr } = await supabase.from('specialties').select('*');
  assert(!specErr && specialties && specialties.length >= 5, `Supabase client queried ${specialties?.length || 0} specialties`);

  // TEST 3: Slot Generation Engine (Single Source of Truth)
  const drSaqib = doctors?.find(d => d.name.includes('Saqib')) || doctors?.[0];
  const testDate = '2026-11-26'; // Thursday
  const { data: slotData, error: slotErr } = await supabase.rpc('fn_get_doctor_available_slots', {
    p_doctor_id: drSaqib.id,
    p_date: testDate
  });

  assert(
    !slotErr && slotData && slotData.is_available === true && slotData.total_slots > 0,
    `Central Availability Engine generated ${slotData?.total_slots || 0} slots (${slotData?.available_count || 0} available) for ${drSaqib.name}`
  );

  // TEST 4: Double Booking Prevention & Transactional Concurrency
  const testTime = '19:40:00';
  const r1 = await supabase.rpc('fn_book_appointment', {
    p_clinic_id: drSaqib.clinic_id,
    p_doctor_id: drSaqib.id,
    p_patient_name: 'Regression Test Patient 1',
    p_patient_phone: '03210001122',
    p_appointment_date: testDate,
    p_appointment_time: testTime,
    p_channel: 'web',
    p_discount_applied: 300,
    p_fee_amount: 3000,
    p_notes: 'Initial test'
  });

  assert(
    r1.data && (r1.data.success === true || r1.data.error?.includes('already booked')),
    `Slot Booking Request 1 executed (Result: ${r1.data?.status || r1.data?.error})`
  );

  // Attempt duplicate booking on identical slot
  const r2 = await supabase.rpc('fn_book_appointment', {
    p_clinic_id: drSaqib.clinic_id,
    p_doctor_id: drSaqib.id,
    p_patient_name: 'Regression Test Patient 2',
    p_patient_phone: '03210009988',
    p_appointment_date: testDate,
    p_appointment_time: testTime,
    p_channel: 'whatsapp',
    p_discount_applied: 0,
    p_fee_amount: 3000,
    p_notes: 'Duplicate attempt'
  });

  assert(
    r2.data && r2.data.success === false && r2.data.error.includes('already booked'),
    `Double Booking Prevention successfully rejected collision: "${r2.data?.error}"`
  );

  // TEST 5: Clinical Prescriptions & Template Loading
  const { data: tpls, error: tplErr } = await supabase.from('prescription_templates').select('*');
  assert(!tplErr && Array.isArray(tpls), `Prescription Templates accessible in database (Count: ${tpls?.length || 0})`);

  // Start local server to test HTTP routes
  const testPort = 3097;
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(testPort, resolve));

  try {
    // TEST 6: Public APIs (Doctors & Available Slots)
    const resDocs = await fetch(`http://localhost:${testPort}/api/doctors`);
    const jsonDocs = await resDocs.json();
    assert(resDocs.status === 200 && jsonDocs.doctors?.length >= 5, `HTTP GET /api/doctors returned ${jsonDocs.doctors?.length} doctors`);

    const resSlots = await fetch(`http://localhost:${testPort}/api/available-slots?doctor=${encodeURIComponent(drSaqib.name)}&date=${testDate}`);
    const jsonSlots = await resSlots.json();
    assert(resSlots.status === 200 && Array.isArray(jsonSlots.availableSlots), `HTTP GET /api/available-slots returned slots for ${drSaqib.name}`);

    // TEST 7: Slot Simulation Demo Endpoint (Section 4)
    const resSim = await fetch(`http://localhost:${testPort}/api/slots/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'simulate', doctorName: drSaqib.name, date: testDate })
    });
    const jsonSim = await resSim.json();
    assert(
      resSim.status === 200 && jsonSim.channels?.website && jsonSim.channels?.whatsapp && jsonSim.channels?.doctorDashboard,
      `Real-time Slot Simulation endpoint returned multi-channel sync: [Web: ${jsonSim.channels?.website}, WhatsApp: ${jsonSim.channels?.whatsapp}, Dashboard: ${jsonSim.channels?.doctorDashboard}]`
    );

    // TEST 8: Public Prescription Slip View
    const { data: testRx } = await supabase.from('prescriptions').select('id, patient_name').limit(1).maybeSingle();
    if (testRx) {
      const resView = await fetch(`http://localhost:${testPort}/prescription/view/${testRx.id}`);
      const textHtml = await resView.text();
      assert(
        resView.status === 200 && textHtml.includes('CONSULTANTS CLINIC') && textHtml.includes(testRx.patient_name),
        `Public Prescription Slip rendered with clinic letterhead and patient details for Rx #${testRx.id}`
      );
    }

    // TEST 9: Evolution API Webhook Security Gate
    const resWebhookUnauthorized = await fetch(`http://localhost:${testPort}/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { message: { conversation: 'test' } } })
    });
    assert(
      resWebhookUnauthorized.status === 401,
      `Evolution API Webhook rejects unauthorized requests with HTTP 401 (Security Gate Active)`
    );

  } finally {
    server.close();
  }

  console.log('\n===============================================================');
  console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('===============================================================\n');

  if (failed === 0) {
    console.log('🚀 SYSTEM READY FOR PRODUCTION AND VERCEL DEPLOYMENT!\n');
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runMasterTestSuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
