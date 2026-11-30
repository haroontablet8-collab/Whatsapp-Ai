/**
 * Consultants Clinic - Comprehensive Automated Website Vulnerability & Security Test Suite
 * Evaluates defenses against OWASP Top 10, CWE-598, XSS, IDOR, Broken Auth, and Info Leaks.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

// Colors for terminal reporting
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assertTest(name, condition, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ${GREEN}✔ [PASS]${RESET} ${name} ${details ? `(${CYAN}${details}${RESET})` : ''}`);
  } else {
    failedTests++;
    console.error(`  ${RED}✖ [FAIL]${RESET} ${name} ${details ? `(${YELLOW}${details}${RESET})` : ''}`);
  }
}

function makeRequest(serverPort, options, postData = null) {
  return new Promise((resolve, reject) => {
    const reqOptions = {
      hostname: '127.0.0.1',
      port: serverPort,
      path: options.path,
      method: options.method || 'GET',
      headers: options.headers || {}
    };

    if (postData && !reqOptions.headers['Content-Type']) {
      reqOptions.headers['Content-Type'] = 'application/json';
    }
    if (postData && !reqOptions.headers['Content-Length']) {
      reqOptions.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(reqOptions, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: body
        });
      });
    });

    req.on('error', (err) => reject(err));
    if (postData) req.write(postData);
    req.end();
  });
}

async function runTestSuite() {
  console.log(`\n${BOLD}================================================================${RESET}`);
  console.log(`${BOLD} 🛡️  CONSULTANTS CLINIC - WEBSITE VULNERABILITY DEFENSE TEST SUITE ${RESET}`);
  console.log(`${BOLD}================================================================${RESET}\n`);

  // Isolate test server from live Supabase so zero production state is touched
  process.env.NODE_ENV = 'test';
  process.env.SUPABASE_URL = '';
  process.env.SUPABASE_SECRET_KEY = '';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'vuln_suite_session_secret_hex_123456';

  // Start in-memory express server from bot_server.js on an ephemeral port
  const app = require('../bot_server');
  const server = app.listen(0);
  const port = server.address().port;
  console.log(`Test server running locally on ephemeral port ${port}...\n`);

  try {
    // -------------------------------------------------------------------------
    // TEST CATEGORY 1: HTTP Security Headers & Framing Defense (OWASP A05)
    // -------------------------------------------------------------------------
    console.log(`${BOLD}Category 1: HTTP Defensive Security Headers & Clickjacking${RESET}`);
    {
      const res = await makeRequest(port, { path: '/' });
      assertTest('X-Content-Type-Options is nosniff', res.headers['x-content-type-options'] === 'nosniff');
      assertTest('X-Frame-Options is DENY (Anti-Clickjacking)', res.headers['x-frame-options'] === 'DENY');
      assertTest('Strict-Transport-Security (HSTS) is active', !!res.headers['strict-transport-security'] && res.headers['strict-transport-security'].includes('max-age'));
      assertTest('Referrer-Policy is strict-origin-when-cross-origin', res.headers['referrer-policy'] === 'strict-origin-when-cross-origin');
      const csp = res.headers['content-security-policy'] || '';
      assertTest('Content-Security-Policy (CSP) enforces strict frame-ancestors and zero unsafe-eval', csp.includes("frame-ancestors 'none'") && !csp.includes('unsafe-eval'));
      assertTest('CSP script-src does not allow unsafe-inline', /script-src[^;]+/.test(csp) && !csp.match(/script-src[^;]+/)[0].includes('unsafe-inline'));
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 2: Sensitive Static File & Info Leak Protection (OWASP A01 / A05)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 2: Sensitive File & Source Code Exposure Protection${RESET}`);
    {
      const envRes = await makeRequest(port, { path: '/.env' });
      assertTest('Blocking direct exposure of /.env', envRes.statusCode === 404, `Status: ${envRes.statusCode}`);

      const envLocalRes = await makeRequest(port, { path: '/.env.local' });
      assertTest('Blocking direct exposure of /.env.local', envLocalRes.statusCode === 404, `Status: ${envLocalRes.statusCode}`);

      const pkgRes = await makeRequest(port, { path: '/package.json' });
      assertTest('Blocking direct exposure of /package.json', pkgRes.statusCode === 404, `Status: ${pkgRes.statusCode}`);

      const sqlRes = await makeRequest(port, { path: '/supabase_authoritative_schema.sql' });
      assertTest('Blocking direct exposure of authoritative schema SQL', sqlRes.statusCode === 404, `Status: ${sqlRes.statusCode}`);

      const anySqlRes = await makeRequest(port, { path: '/arbitrary_backup.sql' });
      assertTest('Blocking direct exposure of arbitrary .sql paths', anySqlRes.statusCode === 404, `Status: ${anySqlRes.statusCode}`);
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 3: Cross-Site Scripting (XSS) & Input Validation (OWASP A03)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 3: XSS & Malicious Input Validation Defense${RESET}`);
    {
      // 1. Script tag in patient name
      const xssNamePayload = JSON.stringify({
        patient_name: "<script>alert('xss')</script>",
        patient_phone: '03211234567',
        doctor_name: 'Dr. Rashid Mehmood',
        appointment_date: '2026-11-20'
      });
      const xssNameRes = await makeRequest(port, { path: '/api/appointments', method: 'POST' }, xssNamePayload);
      assertTest('Rejecting <script> tags in patient name', xssNameRes.statusCode === 400, `Rejected with HTTP ${xssNameRes.statusCode}`);

      // 2. SQL injection / quote in patient name
      const sqliNamePayload = JSON.stringify({
        patient_name: "admin' OR '1'='1",
        patient_phone: '03211234567',
        doctor_name: 'Dr. Rashid Mehmood',
        appointment_date: '2026-11-20'
      });
      const sqliNameRes = await makeRequest(port, { path: '/api/appointments', method: 'POST' }, sqliNamePayload);
      assertTest('Rejecting SQL injection syntax in patient name', sqliNameRes.statusCode === 400, `Rejected with HTTP ${sqliNameRes.statusCode}`);

      // 3. Malformed phone number injection
      const xssPhonePayload = JSON.stringify({
        patient_name: 'Safe Patient Name',
        patient_phone: 'javascript:alert(1)',
        doctor_name: 'Dr. Rashid Mehmood',
        appointment_date: '2026-11-20'
      });
      const xssPhoneRes = await makeRequest(port, { path: '/api/appointments', method: 'POST' }, xssPhonePayload);
      assertTest('Rejecting malicious strings in phone number', xssPhoneRes.statusCode === 400, `Rejected with HTTP ${xssPhoneRes.statusCode}`);

      // 4. Past date scheduling injection
      const pastDatePayload = JSON.stringify({
        patient_name: 'Safe Patient Name',
        patient_phone: '03211234567',
        doctor_name: 'Dr. Rashid Mehmood',
        appointment_date: '2020-01-01'
      });
      const pastDateRes = await makeRequest(port, { path: '/api/appointments', method: 'POST' }, pastDatePayload);
      assertTest('Rejecting appointments for past dates', pastDateRes.statusCode === 400, `Rejected with HTTP ${pastDateRes.statusCode}`);

      // 5. Sunday consultation injection
      const sundayPayload = JSON.stringify({
        patient_name: 'Safe Patient Name',
        patient_phone: '03211234567',
        doctor_name: 'Dr. Rashid Mehmood',
        appointment_date: '2026-11-22' // Sunday
      });
      const sundayRes = await makeRequest(port, { path: '/api/appointments', method: 'POST' }, sundayPayload);
      assertTest('Rejecting bookings on closed clinic days (Sunday)', sundayRes.statusCode === 400, `Rejected with HTTP ${sundayRes.statusCode}`);
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 4: CWE-598 (Sensitive Password Transmission in URL Query)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 4: CWE-598 Credential Exposure Defense${RESET}`);
    {
      const queryPwRes = await makeRequest(port, {
        path: '/api/admin/run-database-setup?password=LeakedViaQueryParam123',
        method: 'POST'
      });
      // Should reject with 401 (not logged in) or 400 (forbidden query param)
      assertTest('Rejecting password transmission via URL query parameters', queryPwRes.statusCode === 400 || queryPwRes.statusCode === 401, `Status: ${queryPwRes.statusCode}`);
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 5: IDOR Defense (Insecure Direct Object Reference on Cancellations)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 5: IDOR & 2-Factor Verification Defense on Cancellations${RESET}`);
    {
      // 1. Attempting cancellation with only an appointment ID (no registered phone)
      const idorPayload1 = JSON.stringify({ appointmentId: 'apt_123456789' });
      const idorRes1 = await makeRequest(port, { path: '/api/appointments/cancel', method: 'POST' }, idorPayload1);
      assertTest('Blocking appointment cancellation without phone + booking reference', idorRes1.statusCode === 400, `Rejected with HTTP ${idorRes1.statusCode}`);

      // 2. Attempting cancellation with phone but no booking reference
      const idorPayload2 = JSON.stringify({ phone: '03211234567' });
      const idorRes2 = await makeRequest(port, { path: '/api/appointments/cancel', method: 'POST' }, idorPayload2);
      assertTest('Blocking appointment cancellation without booking reference', idorRes2.statusCode === 400, `Rejected with HTTP ${idorRes2.statusCode}`);
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 6: Authentication & Authorization Controls (OWASP A01 / A07)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 6: Role-Based Access Control & Forged Session Defense${RESET}`);
    {
      // 1. Unauthorized access to admin credentials
      const unauthCredsRes = await makeRequest(port, { path: '/api/admin/credentials' });
      assertTest('Rejecting unauthenticated access to /api/admin/credentials', unauthCredsRes.statusCode === 401, `Status: ${unauthCredsRes.statusCode}`);

      // 2. Unauthorized access to doctor credentials edit
      const unauthPutCreds = await makeRequest(port, { path: '/api/admin/credentials/dr_saqib', method: 'PUT' }, JSON.stringify({ role: 'superadmin' }));
      assertTest('Rejecting unauthenticated modification of doctor accounts', unauthPutCreds.statusCode === 401, `Status: ${unauthPutCreds.statusCode}`);

      // 3. Forged Session Cookie with fabricated signature
      const forgedCookie = 'cc_auth=admin.9999999999999.badf00dbadf00dbadf00dbadf00d1234';
      const forgedRes = await makeRequest(port, {
        path: '/api/me',
        headers: { Cookie: forgedCookie }
      });
      const forgedData = JSON.parse(forgedRes.body || '{}');
      assertTest('Rejecting forged / tampered HMAC session tokens', forgedData.authenticated === false, `Authenticated: ${forgedData.authenticated}`);

      // 4. Invalid Login Brute-Force Check
      const invalidLoginRes = await makeRequest(port, { path: '/api/login', method: 'POST' }, JSON.stringify({
        username: 'non_existent_attacker',
        password: 'wrong_password_123'
      }));
      assertTest('Rejecting invalid credentials with HTTP 401', invalidLoginRes.statusCode === 401, `Status: ${invalidLoginRes.statusCode}`);
    }

    // -------------------------------------------------------------------------
    // TEST CATEGORY 7: Frontend Template Sanitization Audit (dashboard.js & public HTML)
    // -------------------------------------------------------------------------
    console.log(`\n${BOLD}Category 7: Frontend Template Sanitization & External JS Audit${RESET}`);
    {
      const dashboardHtmlSrc = fs.readFileSync(path.join(__dirname, '../dashboard.html'), 'utf8');
      const dashboardJsSrc = fs.readFileSync(path.join(__dirname, '../js/dashboard.js'), 'utf8');
      const portalAuthJsSrc = fs.readFileSync(path.join(__dirname, '../js/portal-auth.js'), 'utf8');

      assertTest('dashboard.html contains zero inline <script> blocks', !/<script(?![^>]*\bsrc=)/i.test(dashboardHtmlSrc));
      assertTest('dashboard.html contains zero inline on*= attributes', !/\son[a-z]+\s*=/i.test(dashboardHtmlSrc));
      assertTest('escapeHtml() utility is defined in js/dashboard.js', dashboardJsSrc.includes('function escapeHtml(str)'));
      assertTest('Patient names in patient grid are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(p.name)}'));
      assertTest('Patient clinical notes in patient grid are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(p.notes)}'));
      assertTest('Appointment table patient names are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(apt.patientName)}'));
      assertTest('Appointment table doctor names are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(apt.doctorName)}'));
      assertTest('Audit log actors are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(l.actor || \'System\')}'));
      assertTest('Audit log action details are HTML-escaped', dashboardJsSrc.includes('${escapeHtml(l.details || \'\')}'));
      assertTest('External portal-auth.js handles login/signup cleanly', portalAuthJsSrc.includes('/api/login') && portalAuthJsSrc.includes('/api/doctor-applications'));

      const mainJsSrc = fs.readFileSync(path.join(__dirname, '../js/main.js'), 'utf8');
      const hasSafeTextContent = mainJsSrc.includes('btnTextSpan.textContent') && mainJsSrc.includes('appointment-form');
      assertTest('appointment.html / main.js uses safe DOM text assignments', hasSafeTextContent);
    }

  } catch (err) {
    console.error(`\n${RED}Test execution exception:${RESET}`, err);
  } finally {
    server.close();
  }

  // Final Summary
  console.log(`\n${BOLD}================================================================${RESET}`);
  console.log(`${BOLD} VULNERABILITY TESTING SUMMARY ${RESET}`);
  console.log(`================================================================`);
  console.log(`  Total Tests Run:  ${BOLD}${totalTests}${RESET}`);
  console.log(`  Tests Passed:     ${GREEN}${BOLD}${passedTests}${RESET}`);
  console.log(`  Tests Failed:     ${failedTests > 0 ? RED : GREEN}${BOLD}${failedTests}${RESET}`);
  console.log(`  Defense Rate:     ${BOLD}${Math.round((passedTests / totalTests) * 100)}%${RESET}`);
  console.log(`================================================================\n`);

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite();
