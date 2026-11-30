/**
 * Consultants Clinic - Platform Overhaul End-to-End Verification Suite
 * Covers:
 * - Single-source-of-truth doctor updates, deletions & fee propagation
 * - Deployment parity (Vercel, Netlify, Express, dist/)
 * - Auth 12-char password policy, per-user salted scrypt$v2, legacy migration
 * - Session rotation, logout JTI revocation, sessionVersion invalidation, CSRF
 * - Rate-limit X-Forwarded-For spoofing defense
 * - CSP strictness & zero inline JS/handlers
 * - Broken local links & missing assets check
 */

process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SECRET_KEY = '';
process.env.SUPABASE_PUBLISHABLE_KEY = '';
process.env.DR_SAQIB_SUPABASE_URL = '';
process.env.SESSION_SECRET = 'overhaul_suite_session_secret_hex_123456';
process.env.ADMIN_PASSWORD = 'OverhaulAdminPassword#2026';
process.env.DR_SAQIB_PASSWORD = 'OverhaulSaqibPassword#2026';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

let passed = 0;
let failed = 0;

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${detail ? ` (${detail})` : ''}`);
  }
}

function req(port, { method = 'GET', path: reqPath, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (body && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (body && !h['Content-Length']) h['Content-Length'] = Buffer.byteLength(body);
    const r = http.request({ hostname: '127.0.0.1', port, method, path: reqPath, headers: h }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

function extractCookies(setCookieHeader) {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : (setCookieHeader ? [setCookieHeader] : []);
  const out = {};
  for (const item of list) {
    const pair = item.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) out[pair.slice(0, eq).trim()] = decodeURIComponent(pair.slice(eq + 1).trim());
  }
  return out;
}

async function main() {
  const app = require('../bot_server');
  const { buildPublicDist } = require('./build_public');
  buildPublicDist();

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;

  try {
    console.log('\n=== 1. Password Hashing, Legacy Migration & 12-Char Enforcement ===');
    const h1 = app.hashPassword('StrongClinicPass#2026');
    const h2 = app.hashPassword('StrongClinicPass#2026');
    check('Per-user salted scrypt$v2 format used', h1.startsWith('scrypt$v2$'));
    check('Salts are unique per hash', h1 !== h2);
    check('Validates strong password', app.verifyPassword('StrongClinicPass#2026', { passwordHash: h1 }));
    check('Rejects wrong password', !app.verifyPassword('WrongClinicPass#2026', { passwordHash: h1 }));
    check('Validates min password length (12)', app.validatePasswordStrength('short123') !== null && app.validatePasswordStrength('StrongClinicPass#2026') === null);

    // Seed legacy SHA-256 hash account and test transparent migration on /api/login
    const legacyPlain = 'LegacyDoctorPass#2026';
    const legacySha = crypto.createHash('sha256').update('cc_pwd_v1:' + legacyPlain).digest('hex');
    const store = await app.getSystemStore('DOCTOR_CREDENTIALS', {});
    store['dr_legacy_test'] = {
      username: 'dr.legacy',
      passwordHash: legacySha,
      role: 'doctor',
      name: 'Dr. Legacy Migration',
      status: 'approved'
    };
    await app.saveSystemStore('DOCTOR_CREDENTIALS', store);
    check('Detects legacy hash needs rehash', app.needsPasswordRehash({ passwordHash: legacySha }));

    const legLogin = await req(port, {
      method: 'POST',
      path: '/api/login',
      body: JSON.stringify({ username: 'dr.legacy', password: legacyPlain })
    });
    check('Legacy account logs in cleanly', legLogin.status === 200);
    const updatedStore = await app.getSystemStore('DOCTOR_CREDENTIALS', {});
    check('Legacy hash migrated transparently to scrypt$v2', updatedStore['dr_legacy_test'].passwordHash.startsWith('scrypt$v2$'));

    console.log('\n=== 2. Session Rotation, CSRF & Session Revocation ===');
    const adminLogin = await req(port, {
      method: 'POST',
      path: '/api/login',
      body: JSON.stringify({ username: 'Haroon', password: process.env.ADMIN_PASSWORD })
    });
    check('Admin login succeeds (200)', adminLogin.status === 200);
    const cookies = extractCookies(adminLogin.headers['set-cookie']);
    const loginJson = JSON.parse(adminLogin.body || '{}');
    const cookieHeader = `clinic_portal_session=${encodeURIComponent(cookies.clinic_portal_session)}; clinic_csrf_token=${encodeURIComponent(cookies.clinic_csrf_token)}`;
    check('Session token uses 5-part format with jti & sessionVersion', (cookies.clinic_portal_session || '').split('.').length === 5);

    // CSRF rejection without X-CSRF-Token
    const noCsrfRes = await req(port, {
      method: 'POST',
      path: '/api/team/doctors',
      headers: { Cookie: cookieHeader },
      body: JSON.stringify({ name: 'Dr. Blocked Csrf', specialty: 'ENT' })
    });
    check('CSRF blocks mutating API call missing X-CSRF-Token (403)', noCsrfRes.status === 403);

    // Reject weak <12 char password change
    const weakPwRes = await req(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': loginJson.csrfToken },
      body: JSON.stringify({ targetUser: 'dr.legacy', newPassword: 'short' })
    });
    check('Password change rejects < 12 character password (400)', weakPwRes.status === 400);

    // Password change revokes old session token via sessionVersion bump
    const legCookies = extractCookies(legLogin.headers['set-cookie']);
    const legCookieHeader = `clinic_portal_session=${encodeURIComponent(legCookies.clinic_portal_session)}`;
    const strongChangeRes = await req(port, {
      method: 'POST',
      path: '/api/admin/change-password',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': loginJson.csrfToken },
      body: JSON.stringify({ targetUser: 'dr.legacy', newPassword: 'UpdatedDoctorPass#2026!' })
    });
    check('Strong 12+ char password change succeeds (200)', strongChangeRes.status === 200);
    const legAfterPwChange = await req(port, { path: '/api/me', headers: { Cookie: legCookieHeader } });
    check('Old session invalidated immediately after password change', JSON.parse(legAfterPwChange.body).authenticated === false);

    // Logout JTI revocation
    const meBeforeLogout = await req(port, { path: '/api/me', headers: { Cookie: cookieHeader } });
    check('Admin session authenticated before logout', JSON.parse(meBeforeLogout.body).authenticated === true);
    const logoutRes = await req(port, {
      method: 'POST',
      path: '/api/logout',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': loginJson.csrfToken }
    });
    check('POST /api/logout succeeds', logoutRes.status === 200);
    const meAfterLogout = await req(port, { path: '/api/me', headers: { Cookie: cookieHeader } });
    check('Token JTI revoked permanently on logout', JSON.parse(meAfterLogout.body).authenticated === false);

    console.log('\n=== 3. Rate-Limit X-Forwarded-For Spoofing Resistance ===');
    // Re-authenticate fresh admin
    const freshAdmin = await req(port, {
      method: 'POST',
      path: '/api/login',
      body: JSON.stringify({ username: 'Haroon', password: process.env.ADMIN_PASSWORD })
    });
    const freshCookies = extractCookies(freshAdmin.headers['set-cookie']);
    const freshJson = JSON.parse(freshAdmin.body || '{}');
    const freshCookieHdr = `clinic_portal_session=${encodeURIComponent(freshCookies.clinic_portal_session)}; clinic_csrf_token=${encodeURIComponent(freshCookies.clinic_csrf_token)}`;

    console.log('\n=== 2b. Test Accounts Removed, Names/Timings & Doctor One-Time Reset Notifications ===');
    for (const badUser of ['superadmin', 'dr.ahmed', 'dr.arooj']) {
      const badLogin = await req(port, {
        method: 'POST',
        path: '/api/login',
        body: JSON.stringify({ username: badUser, password: 'AnyPassword#2026!' })
      });
      check(`Removed test account "${badUser}" cannot authenticate`, badLogin.status === 401, `HTTP ${badLogin.status}`);
    }

    const pubClinicCheck = await req(port, { path: '/api/public/clinic' });
    const pubJsonCheck = JSON.parse(pubClinicCheck.body || '{}');
    const docsListCheck = pubJsonCheck.doctors || [];
    const saqibDocCheck = docsListCheck.find(d => String(d.canonicalId || d.id).includes('saqib'));
    const safiaDocCheck = docsListCheck.find(d => String(d.canonicalId || d.id).includes('safia'));
    check('Canonical doctor name fixed to Prof. Dr. Saqib Bajwa', saqibDocCheck && saqibDocCheck.name === 'Prof. Dr. Saqib Bajwa', saqibDocCheck && saqibDocCheck.name);
    check('Dr. Safia Ashraf timing fixed to 4:00 PM – 7:00 PM', safiaDocCheck && /4:00 PM\s*[–-]\s*7:00 PM/i.test(safiaDocCheck.todayTiming || safiaDocCheck.timings || ''), safiaDocCheck && (safiaDocCheck.todayTiming || safiaDocCheck.timings));

    const drLogin = await req(port, {
      method: 'POST',
      path: '/api/login',
      body: JSON.stringify({ username: 'dr.saqib', password: 'OverhaulSaqibPassword#2026' })
    });
    const drLoginData = JSON.parse(drLogin.body || '{}');
    const drCookies = extractCookies(drLogin.headers['set-cookie']);
    const drCookieHdr = `clinic_portal_session=${encodeURIComponent(drCookies.clinic_portal_session || '')}; clinic_csrf_token=${encodeURIComponent(drCookies.clinic_csrf_token || '')}`;
    check('Doctor receives firstLoginPromptPending=true on first login', drLogin.status === 200 && drLoginData.user?.firstLoginPromptPending === true);

    const drDash1 = await req(port, {
      path: '/api/dashboard-data',
      headers: { Cookie: drCookieHdr }
    });
    const drDash1Json = JSON.parse(drDash1.body || '{}');
    check('Doctor does NOT see passwordResetRequests list', Array.isArray(drDash1Json.passwordResetRequests) && drDash1Json.passwordResetRequests.length === 0);

    const reqResetRes = await req(port, {
      method: 'POST',
      path: '/api/password-reset-requests',
      headers: {
        Cookie: drCookieHdr,
        'X-CSRF-Token': drCookies.clinic_csrf_token || '',
        Origin: `http://127.0.0.1:${port}`
      },
      body: JSON.stringify({ username: 'dr.saqib', note: 'Need admin password reset' })
    });
    check('Doctor can submit admin-only password reset notification', reqResetRes.status === 201);

    const firstResetRes = await req(port, {
      method: 'POST',
      path: '/api/doctor/first-login-password',
      headers: {
        Cookie: drCookieHdr,
        'X-CSRF-Token': drCookies.clinic_csrf_token || '',
        Origin: `http://127.0.0.1:${port}`
      },
      body: JSON.stringify({ password: 'DrSaqibNewSecure#2026', confirmPassword: 'DrSaqibNewSecure#2026' })
    });
    const firstResetData = JSON.parse(firstResetRes.body || '{}');
    const drNewCookies = extractCookies(firstResetRes.headers['set-cookie']);
    check('Doctor updates password cleanly on first login', firstResetRes.status === 200 && firstResetData.firstLoginPromptPending === false);

    const drSecondLogin = await req(port, {
      method: 'POST',
      path: '/api/login',
      body: JSON.stringify({ username: 'dr.saqib', password: 'DrSaqibNewSecure#2026' })
    });
    const drSecondData = JSON.parse(drSecondLogin.body || '{}');
    check('First-login prompt is shown ONLY once (false on second login)', drSecondLogin.status === 200 && drSecondData.user?.firstLoginPromptPending === false);

    const saDash = await req(port, {
      path: '/api/dashboard-data',
      headers: { Cookie: freshCookieHdr }
    });
    const saDashJson = JSON.parse(saDash.body || '{}');
    const resetNotifs = saDashJson.passwordResetRequests || [];
    check('Superadmin sees doctor password reset notification', resetNotifs.some(r => r.username === 'dr.saqib' && r.status === 'pending'));

    // Verify booking code strips Prof. Dr. prefixes cleanly and appointment channel satisfies DB CHECK constraint
    const codeSaqib = await app.generateDoctorBookingCode('Prof. Dr. Saqib Bajwa', '2026-11-30');
    check('generateDoctorBookingCode strips Prof. Dr. prefixes cleanly', /^SAQIB-\d{3}-30NOV$/.test(codeSaqib), codeSaqib);

    const webBookRes = await req(port, {
      method: 'POST',
      path: '/api/appointments',
      body: JSON.stringify({
        patientName: 'Test Booking Patient',
        patientPhone: '03001234567',
        doctorName: 'Prof. Dr. Saqib Bajwa',
        appointmentDate: '2026-12-03',
        appointmentTime: '07:00 PM',
        privacyAccepted: true,
        source: 'web_form',
        channel: 'website'
      })
    });
    const webBookJson = JSON.parse(webBookRes.body || '{}');
    check('Web booking normalizes channel to DB-valid "web" with SAQIB code', webBookRes.status === 201 && webBookJson.appointment?.channel === 'web' && /^SAQIB-/.test(webBookJson.bookingRef || ''), JSON.stringify(webBookJson.appointment));

    const staffBookRes = await req(port, {
      method: 'POST',
      path: '/api/appointments',
      headers: { Cookie: freshCookieHdr, 'X-CSRF-Token': freshJson.csrfToken, Origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({
        patientName: 'Staff Booking Patient',
        patientPhone: '03009876543',
        doctorName: 'Dr. Safia Ashraf',
        appointmentDate: '2026-12-03',
        appointmentTime: '04:00 PM',
        channel: 'dashboard'
      })
    });
    const staffBookJson = JSON.parse(staffBookRes.body || '{}');
    check('Staff booking maps "dashboard" to DB-valid "walk-in" channel', staffBookRes.status === 201 && staffBookJson.appointment?.channel === 'walk-in', JSON.stringify(staffBookJson.appointment));

    const drMeAfter = await req(port, {
      path: '/api/me',
      headers: { Cookie: `clinic_portal_session=${encodeURIComponent(drNewCookies.clinic_portal_session || '')}; clinic_csrf_token=${encodeURIComponent(drNewCookies.clinic_csrf_token || '')}` }
    });
    check('Doctor session stays active after first-login password change', drMeAfter.status === 200 && JSON.parse(drMeAfter.body || '{}').authenticated === true);

    // Verify arbitrary X-Forwarded-For chain from untrusted local hop resolves to trusted peer/first proxy, never spoofed leftmost IP
    const ip1 = app.getClientIp({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } });
    const ip2 = app.getClientIp({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '8.8.4.4' } });
    check('getClientIp ignores untrusted arbitrary X-Forwarded-For spoofing', ip1 === '127.0.0.1' && ip2 === '127.0.0.1');

    // Brute force auth limiter triggers 429 even when X-Forwarded-For header changes every request
    let saw429 = false;
    for (let i = 0; i < 15; i++) {
      const bf = await req(port, {
        method: 'POST',
        path: '/api/login',
        headers: { 'X-Forwarded-For': `203.0.113.${i + 10}` },
        body: JSON.stringify({ username: 'attacker', password: 'WrongPassword123!' })
      });
      if (bf.status === 429) {
        saw429 = true;
        break;
      }
    }
    check('Auth rate limiter enforces 429 even with spoofed X-Forwarded-For rotation', saw429);

    console.log('\n=== 4. Single Source of Truth: Doctor Update, Deactivation & Fee Propagation ===');
    const addDocRes = await req(port, {
      method: 'POST',
      path: '/api/team/doctors',
      headers: { Cookie: freshCookieHdr, 'X-CSRF-Token': freshJson.csrfToken },
      body: JSON.stringify({
        name: 'Dr. Propagation Check',
        specialty: 'Endocrinology',
        phone: '03218887766',
        fee: 5200,
        timings: '5:00 PM – 8:00 PM Daily'
      })
    });
    check('Create/update doctor succeeds', addDocRes.status === 201);

    // Check public API + WhatsApp system prompt propagation
    const pubClinic1 = JSON.parse((await req(port, { path: '/api/public/clinic' })).body);
    const foundPubDoc = (pubClinic1.doctors || []).find(d => d.name.includes('Propagation Check'));
    check('New doctor & custom fee appear in /api/public/clinic', Boolean(foundPubDoc) && foundPubDoc.fee === 5200);
    const aiPrompt1 = await app.buildClinicSystemPrompt();
    check('New doctor & fee appear dynamically in WhatsApp AI prompt', aiPrompt1.includes('Propagation Check') && aiPrompt1.includes('5,200'));

    // Deactivate/delete doctor -> verify removed from /api/public/clinic, /api/doctors, and AI prompt
    const delDocRes = await req(port, {
      method: 'DELETE',
      path: '/api/team/doctors/' + encodeURIComponent('Dr. Propagation Check'),
      headers: { Cookie: freshCookieHdr, 'X-CSRF-Token': freshJson.csrfToken }
    });
    check('Delete/deactivate doctor succeeds', delDocRes.status === 200);
    const pubClinic2 = JSON.parse((await req(port, { path: '/api/public/clinic' })).body);
    check('Deleted doctor excluded from /api/public/clinic', !(pubClinic2.doctors || []).some(d => d.name.includes('Propagation Check')));
    const aiPrompt2 = await app.buildClinicSystemPrompt();
    check('Deleted doctor excluded from WhatsApp AI prompt', !aiPrompt2.includes('Propagation Check'));

    console.log('\n=== 5. Vercel & Netlify Parity, dist/ Security, Offline Safety & Link Integrity ===');
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
    const netlifyCfg = fs.readFileSync(path.join(__dirname, '../netlify.toml'), 'utf8');
    check('Netlify publishes safe dist/ directory, not repo root', /publish\s*=\s*"dist"/.test(netlifyCfg));
    check('Vercel and Netlify CSP prohibit unsafe-eval and inline scripts',
      !JSON.stringify(vercelCfg).includes('unsafe-eval') &&
      !netlifyCfg.includes('unsafe-eval') &&
      !/script-src[^;"]*'unsafe-inline'/.test(JSON.stringify(vercelCfg)) &&
      !/script-src[^;"]*'unsafe-inline'/.test(netlifyCfg)
    );
    check('Both vercel.json and netlify.toml handle /privacy and /terms',
      JSON.stringify(vercelCfg).includes('/privacy.html') && netlifyCfg.includes('/privacy.html') &&
      JSON.stringify(vercelCfg).includes('/terms.html') && netlifyCfg.includes('/terms.html')
    );

    const distRoot = path.join(__dirname, '../dist');
    const leaked = ['.env', 'bot_server.js', 'dashboard.html', 'package.json', 'supabase_authoritative_schema.sql', 'scripts']
      .filter(f => fs.existsSync(path.join(distRoot, f)));
    check('dist/ contains zero sensitive or internal files', leaked.length === 0, leaked.join(','));

    const swSrc = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
    const offlineSrc = fs.readFileSync(path.join(__dirname, '../offline.html'), 'utf8');
    check('Offline shell does not precache dynamic root or claim stale consultation fees',
      !swSrc.includes("  '/'") && !/7:00 PM|Rs\.\s*3,000|PKR/i.test(offlineSrc)
    );

    // Check internal links & local image paths across all built public HTML pages
    const htmlPages = fs.readdirSync(distRoot).filter(f => f.endsWith('.html'));
    const brokenRefs = [];
    for (const page of htmlPages) {
      const content = fs.readFileSync(path.join(distRoot, page), 'utf8');
      for (const m of content.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
        const ref = m[1];
        if (!ref || ref.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(ref)) continue;
        const cleanRef = ref.split('?')[0].split('#')[0];
        if (!cleanRef || cleanRef === '/') continue;
        // Allow server routes handled by rewrites (/services, /appointment, /privacy, /terms, /login, /doctor-signup, /about, /doctors, /contact, /dashboard, /portal)
        const knownRoutes = new Set(['/services', '/departments', '/appointment', '/book', '/privacy', '/terms', '/login', '/doctor-signup', '/about', '/doctors', '/contact', '/dashboard', '/portal', '/robots.txt', '/manifest.json', '/favicon.ico']);
        if (knownRoutes.has(cleanRef)) continue;
        const rel = cleanRef.startsWith('/') ? cleanRef.slice(1) : cleanRef;
        if (!fs.existsSync(path.join(distRoot, rel)) && !fs.existsSync(path.join(__dirname, '..', rel))) {
          brokenRefs.push(`${page} -> ${ref}`);
        }
      }
    }
    check('Zero broken local links or missing assets in built public pages', brokenRefs.length === 0, brokenRefs.join('; '));
  } finally {
    server.close();
  }

  console.log(`\n=== Platform Overhaul Suite Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
