/**
 * Automated Test Suite: Audit Log & Password Change Verification
 * Tests password change endpoints, logAudit categorization, and GET /api/admin/audit-logs
 */

const http = require('http');
const path = require('path');
const fs = require('fs');

// Auto-resolve node_modules from parent/main worktree if not in local worktree
const candidateNodeModules = [
  path.join(__dirname, '..', 'node_modules'),
  path.resolve('C:/Users/Haroon/Documents/Antigravity/Baba-website/node_modules')
];
for (const cand of candidateNodeModules) {
  if (fs.existsSync(cand)) {
    if (!process.env.NODE_PATH || !process.env.NODE_PATH.includes(cand)) {
      process.env.NODE_PATH = (process.env.NODE_PATH ? process.env.NODE_PATH + path.delimiter : '') + cand;
      require('module').Module._initPaths();
    }
    break;
  }
}

// Ensure VERCEL env is set so bot_server does not start its default listener on port 3000
process.env.VERCEL = '1';
process.env.NODE_ENV = 'test';

const app = require('../bot_server');
const { logAudit, normalizeAuditLog, getSystemStore, saveSystemStore } = require('../bot_server');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

async function run() {
  console.log('\n============================================================');
  console.log('🧪 RUNNING AUDIT LOG & PASSWORD CHANGE TEST SUITE');
  console.log('============================================================\n');

  // --- UNIT TESTS: logAudit and normalizeAuditLog ---
  console.log('1️⃣ Testing logAudit classification & normalizeAuditLog...');

  // Reset audit logs for a clean test run
  await saveSystemStore('AUDIT_LOGS', []);

  // 1.1 Routine Login (Small Log)
  const loginLog = await logAudit(
    { username: 'test_user', role: 'admin' },
    'User Login',
    'Signed in as admin (test_user)'
  );
  assert(loginLog && loginLog.action === 'User Login', 'User login log created');
  assert(loginLog.logType === 'small', 'User login classified as logType: "small"');
  assert(loginLog.critical === false, 'User login marked critical: false');
  assert(loginLog.isCritical === false, 'User login marked isCritical: false');

  // 1.2 Password Changed (Big Log)
  const passLog = await logAudit(
    { username: 'superadmin', role: 'superadmin' },
    'Password Changed',
    'Changed password for Dr. Saqib (@dr_saqib)',
    { critical: true, is_critical: true }
  );
  assert(passLog && passLog.action === 'Password Changed', 'Password change log created');
  assert(passLog.logType === 'big', 'Password change classified as logType: "big"');
  assert(passLog.critical === true, 'Password change marked critical: true');
  assert(passLog.isCritical === true, 'Password change marked isCritical: true');
  assert(passLog.is_critical === true, 'Password change marked is_critical: true');

  // 1.3 Bot Stop / Start (Big Log)
  const botLog = await logAudit(
    { username: 'superadmin', role: 'superadmin' },
    'Bot Power Switch',
    'AI Receptionist turned OFF (PAUSED)'
  );
  assert(botLog.logType === 'big', 'Bot switch classified as logType: "big"');
  assert(botLog.critical === true, 'Bot switch marked critical: true');

  // 1.4 Account Deletion (Big Log)
  const delLog = await logAudit(
    { username: 'superadmin', role: 'superadmin' },
    'Removed Doctor',
    'Dr. Test Doctor'
  );
  assert(delLog.logType === 'big', 'Doctor removal classified as logType: "big"');
  assert(delLog.critical === true, 'Doctor removal marked critical: true');

  // 1.5 Doctor Addition (Big Log)
  const addDocLog = await logAudit(
    { username: 'superadmin', role: 'superadmin' },
    'Added / Updated Doctor',
    'Dr. New Specialist (Cardiology)'
  );
  assert(addDocLog.logType === 'big', 'Doctor addition classified as logType: "big"');
  assert(addDocLog.critical === true, 'Doctor addition marked critical: true');

  // 1.6 normalizeAuditLog handles legacy un-flagged entries
  const legacyEntry = { action: 'Password Changed', details: 'Changed password for admin' };
  const normalized = normalizeAuditLog(legacyEntry);
  assert(normalized.critical === true, 'normalizeAuditLog auto-flags legacy password change as critical');
  assert(normalized.logType === 'big', 'normalizeAuditLog sets logType to "big"');

  // --- INTEGRATION TESTS: HTTP Endpoints ---
  console.log('\n2️⃣ Starting test HTTP server for endpoint verification...');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`   Server listening on ${baseUrl}`);

  // Helper for requests
  async function api(endpoint, options = {}) {
    const url = `${baseUrl}${endpoint}`;
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    let data;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    return { status: res.status, headers: res.headers, data };
  }

  // 2.1 Login as SuperAdmin
  console.log('\n3️⃣ Authenticating as SuperAdmin...');
  const loginRes = await api('/api/login', {
    method: 'POST',
    body: { username: 'superadmin', password: 'Saqib#SuperAdmin2026' }
  });
  assert(loginRes.status === 200 && loginRes.data?.success, 'Superadmin logged in successfully');
  const cookieHeader = loginRes.headers.get('set-cookie');
  assert(Boolean(cookieHeader), 'Session cookie received');
  const authCookie = cookieHeader ? cookieHeader.split(';')[0] : '';

  // 2.2 Verify GET /api/admin/audit-logs endpoint works
  console.log('\n4️⃣ Testing GET /api/admin/audit-logs and /api/audit-logs...');
  const auditRes = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  assert(auditRes.status === 200, 'GET /api/admin/audit-logs returns 200');
  assert(auditRes.data && auditRes.data.success === true, 'GET /api/admin/audit-logs returns success: true');
  assert(Array.isArray(auditRes.data.logs), 'Returns logs array');
  assert(Array.isArray(auditRes.data.bigLogs), 'Returns bigLogs array');
  assert(Array.isArray(auditRes.data.smallLogs), 'Returns smallLogs array');
  assert(typeof auditRes.data.counts?.total === 'number', 'Returns counts object');

  // Verify /api/audit-logs alias also works
  const aliasRes = await api('/api/audit-logs', {
    headers: { Cookie: authCookie }
  });
  assert(aliasRes.status === 200 && aliasRes.data?.success, 'GET /api/audit-logs alias returns 200 with success');

  // 2.3 Test POST /api/admin/change-password
  console.log('\n5️⃣ Testing POST /api/admin/change-password...');
  const changePassRes = await api('/api/admin/change-password', {
    method: 'POST',
    headers: { Cookie: authCookie },
    body: { targetUser: 'Lamees', newPassword: 'LameesNewPass#2026' }
  });
  assert(changePassRes.status === 200 && changePassRes.data?.success, 'POST /api/admin/change-password succeeded');

  // Verify it appeared in GET /api/admin/audit-logs
  const checkAudit1 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const passEntry1 = checkAudit1.data.logs.find(l => l.action === 'Password Changed' && l.details.includes('Lamees'));
  assert(Boolean(passEntry1), 'Audit log entry created for Lamees password change');
  assert(passEntry1 && passEntry1.critical === true, 'Lamees password change audit entry has critical: true');
  assert(passEntry1 && passEntry1.logType === 'big', 'Lamees password change audit entry has logType: "big"');
  assert(checkAudit1.data.bigLogs.some(l => l.action === 'Password Changed' && l.details.includes('Lamees')), 'Present in bigLogs list');

  // 2.4 Test PUT /api/users/:id/password
  console.log('\n6️⃣ Testing PUT /api/users/:id/password...');
  const userPassRes = await api('/api/users/haroon/password', {
    method: 'PUT',
    headers: { Cookie: authCookie },
    body: { password: 'HaroonUpdated#789' }
  });
  assert(userPassRes.status === 200 && userPassRes.data?.success, 'PUT /api/users/haroon/password succeeded');

  const checkAudit2 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const passEntry2 = checkAudit2.data.logs.find(l => l.action === 'Password Changed' && l.details.toLowerCase().includes('haroon'));
  assert(Boolean(passEntry2), 'Audit log entry created for Haroon password change via /api/users/:id/password');
  assert(passEntry2 && passEntry2.critical === true, 'Haroon password change has critical: true');
  assert(checkAudit2.data.bigLogs.some(l => l.action === 'Password Changed' && l.details.toLowerCase().includes('haroon')), 'Haroon entry in bigLogs');

  // 2.5 Test PA Creation and PATCH /api/doctor-pa/:id/password
  console.log('\n7️⃣ Testing PATCH /api/doctor-pa/:id/password...');
  // Create a PA first
  const createPARes = await api('/api/doctor/pas', {
    method: 'POST',
    headers: { Cookie: authCookie },
    body: {
      name: 'Audit Test PA',
      username: 'audittestpa_' + Date.now().toString(36).slice(-4),
      phone: '03210420707',
      password: 'InitialPAPass#123',
      doctorName: 'Prof. Dr. Saqib Bajwa'
    }
  });
  assert(createPARes.status === 201 && createPARes.data?.success, 'Test PA created');
  const paId = createPARes.data?.pa?.id || createPARes.data?.pa?.username;

  // Change PA password via PATCH /api/doctor-pa/:id/password
  const paPassRes = await api(`/api/doctor-pa/${encodeURIComponent(paId)}/password`, {
    method: 'PATCH',
    headers: { Cookie: authCookie },
    body: { password: 'NewPAPassword#456' }
  });
  assert(paPassRes.status === 200 && paPassRes.data?.success, 'PATCH /api/doctor-pa/:id/password succeeded');

  const checkAudit3 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const paLogEntry = checkAudit3.data.logs.find(l => l.action === 'Password Changed' && (l.details.includes('Audit Test PA') || l.details.includes(paId)));
  assert(Boolean(paLogEntry), 'Audit log entry created for PA password change');
  assert(paLogEntry && paLogEntry.critical === true, 'PA password change has critical: true');
  assert(paLogEntry && paLogEntry.logType === 'big', 'PA password change has logType: "big"');

  // 2.6 Test PUT /api/team/doctors/:id and PATCH /api/admin/doctors/:id with password
  console.log('\n8️⃣ Testing PATCH /api/admin/doctors/:id password update...');
  const docUpdateRes = await api('/api/admin/doctors/Dr.%20M.%20Ayub%20Naich', {
    method: 'PATCH',
    headers: { Cookie: authCookie },
    body: {
      name: 'Dr. M. Ayub Naich',
      specialty: 'Pediatric Surgeon',
      password: 'AyubNewPass#2026'
    }
  });
  assert(docUpdateRes.status === 200 && docUpdateRes.data?.success, 'PATCH /api/admin/doctors/:id succeeded');

  const checkAudit4 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const docPassLog = checkAudit4.data.logs.find(l => l.action === 'Password Changed' && l.details.includes('Ayub'));
  assert(Boolean(docPassLog), 'Doctor password change wrote to audit log');
  assert(docPassLog && docPassLog.critical === true, 'Doctor password change has critical: true');

  // 2.7 Test Admin member update with password: PATCH /api/admin/admins/:id
  console.log('\n9️⃣ Testing PATCH /api/admin/admins/:id password update...');
  const admUpdateRes = await api('/api/admin/admins/adm_lamees', {
    method: 'PATCH',
    headers: { Cookie: authCookie },
    body: {
      name: 'Admin Lamees',
      password: 'LameesNewPass#888'
    }
  });
  assert(admUpdateRes.status === 200 && admUpdateRes.data?.success, 'PATCH /api/admin/admins/:id succeeded');

  const checkAudit5 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const admPassLog = checkAudit5.data.logs.find(l => l.action === 'Password Changed' && l.details.includes('Lamees'));
  assert(Boolean(admPassLog), 'Admin staff password change wrote to audit log');
  assert(admPassLog && admPassLog.critical === true, 'Admin staff password change has critical: true');

  // 2.8 Test PUT /api/admin/credentials/:key with password
  console.log('\n🔟 Testing PUT /api/admin/credentials/:key password update...');
  const credUpdateRes = await api('/api/admin/credentials/dr_safia', {
    method: 'PUT',
    headers: { Cookie: authCookie },
    body: {
      name: 'Dr. Safia Ashraf',
      password: 'SafiaNewPass#321'
    }
  });
  assert(credUpdateRes.status === 200 && credUpdateRes.data?.success, 'PUT /api/admin/credentials/:key succeeded');

  const checkAudit6 = await api('/api/admin/audit-logs', {
    headers: { Cookie: authCookie }
  });
  const credPassLog = checkAudit6.data.logs.find(l => l.action === 'Password Changed' && l.details.includes('Safia'));
  assert(Boolean(credPassLog), 'Credentials update with password wrote to audit log');
  assert(credPassLog && credPassLog.critical === true, 'Credentials password change has critical: true');

  // 2.9 Test Dashboard Data returns audit logs for both SuperAdmin and Admin
  console.log('\n1️⃣1️⃣ Testing /api/dashboard-data audit logs for Admin and SuperAdmin...');
  const dashSuper = await api('/api/dashboard-data', {
    headers: { Cookie: authCookie }
  });
  assert(Array.isArray(dashSuper.data?.auditLogs) && dashSuper.data.auditLogs.length > 0, 'SuperAdmin receives auditLogs in /api/dashboard-data');

  // Login as admin Haroon and test dashboard data
  const haroonLogin = await api('/api/login', {
    method: 'POST',
    body: { username: 'Haroon', password: 'HaroonUpdated#789' }
  });
  const haroonCookie = haroonLogin.headers.get('set-cookie')?.split(';')[0];
  if (haroonCookie) {
    const dashAdmin = await api('/api/dashboard-data', {
      headers: { Cookie: haroonCookie }
    });
    assert(Array.isArray(dashAdmin.data?.auditLogs) && dashAdmin.data.auditLogs.length > 0, 'Admin Haroon receives non-empty auditLogs in /api/dashboard-data');
    const adminAuditApi = await api('/api/admin/audit-logs', {
      headers: { Cookie: haroonCookie }
    });
    assert(adminAuditApi.status === 200 && adminAuditApi.data?.success, 'Admin Haroon can access GET /api/admin/audit-logs');
  }

  // Close server
  await new Promise(resolve => server.close(resolve));
  console.log('   Server closed cleanly.');

  // Summary
  console.log('\n============================================================');
  console.log(`🏁 TEST SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('============================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch(err => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
