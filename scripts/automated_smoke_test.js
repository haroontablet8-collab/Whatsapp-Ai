/**
 * Consultants Clinic - Automated Local Integration & Route Smoke Test
 * Never mutates production DB or sends live patient messages.
 */
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SECRET_KEY = '';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'smoke_test_session_secret_hex_123456';

const http = require('http');
const app = require('../bot_server');

function requestPath(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

async function runSmokeTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;
  let failures = 0;

  try {
    const expectedOk = [
      { path: '/', marker: 'Consultants Clinic' },
      { path: '/services', marker: 'Clinical Departments' },
      { path: '/departments', marker: 'dept-gastroenterology' },
      { path: '/appointment', marker: 'Book a Medical Consultation' },
      { path: '/book', marker: 'appointment-form' },
      { path: '/privacy', marker: 'Privacy Policy' },
      { path: '/terms', marker: 'Terms of Medical Care' },
      { path: '/login', marker: 'Clinical Portal' },
      { path: '/doctor-signup', marker: 'Create account' },
      { path: '/api/public/clinic', marker: 'WEB10' },
      { path: '/api/doctors', marker: 'doc_saqib_saeed_bajwa' }
    ];

    for (const t of expectedOk) {
      const r = await requestPath(port, t.path);
      if (r.status === 200 && r.body.includes(t.marker)) {
        console.log(`PASS 200 ${t.path}`);
      } else {
        console.error(`FAIL ${t.path}: status=${r.status}, missing "${t.marker}"`);
        failures++;
      }
    }

    const expected404 = ['/.env', '/.env.local', '/package.json', '/bot_server.js', '/supabase_authoritative_schema.sql', '/arbitrary_notes.md', '/api/dashboard.html'];
    for (const p of expected404) {
      const r = await requestPath(port, p);
      if (r.status === 404) {
        console.log(`PASS 404 blocked ${p}`);
      } else {
        console.error(`FAIL ${p}: expected 404, got ${r.status}`);
        failures++;
      }
    }

    const dashUnauth = await requestPath(port, '/dashboard.html');
    if (dashUnauth.status === 302 && dashUnauth.headers.location === '/login') {
      console.log('PASS 302 unauthenticated /dashboard.html redirected to /login');
    } else {
      console.error(`FAIL /dashboard.html unauth check: status=${dashUnauth.status}`);
      failures++;
    }
  } finally {
    server.close();
  }

  console.log(`\nSmoke checks complete: ${failures} failure(s).`);
  if (failures > 0) process.exit(1);
}

runSmokeTests();
