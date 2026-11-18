/**
 * Automated Production Smoke & Integrity Test
 * Tests endpoints, status codes, content markers, and SSL.
 */
const https = require('https');

const TARGETS = [
  { url: 'https://consultantsclinic.vercel.app/', check: 'Consultants Clinic' },
  { url: 'https://consultantsclinic.vercel.app/appointment.html', check: 'Appointment' },
  { url: 'https://consultantsclinic.vercel.app/api/doctors', check: 'doctors' },
  { url: 'https://dr-saqib.vercel.app/', check: 'Consultants Clinic' },
  { url: 'https://dr-saqib.vercel.app/appointment.html', check: 'Appointment' }
];

function fetchUrl(target) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    https.get(target.url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const duration = Date.now() - start;
        const passedCheck = data.includes(target.check);
        resolve({
          url: target.url,
          status: res.statusCode,
          durationMs: duration,
          passed: res.statusCode === 200 && passedCheck
        });
      });
    }).on('error', err => reject(err));
  });
}

async function runSmokeTests() {
  console.log('🧪 [AUTOMATED WEBSITE SMOKE TEST] Running checks across production...\n');
  let failures = 0;
  for (const t of TARGETS) {
    try {
      const res = await fetchUrl(t);
      if (res.passed) {
        console.log(`✅ PASS: ${res.url} (Status: ${res.status}, ${res.durationMs}ms)`);
      } else {
        console.error(`❌ FAIL: ${res.url} (Status: ${res.status}, missing content marker "${t.check}")`);
        failures++;
      }
    } catch (err) {
      console.error(`❌ ERROR: ${t.url} - ${err.message}`);
      failures++;
    }
  }

  console.log('\n----------------------------------------');
  if (failures === 0) {
    console.log('🎉 ALL AUTOMATED TESTS PASSED (100% HEALTHY)\n');
    process.exit(0);
  } else {
    console.error(`⚠️ ${failures} TARGET(S) FAILED HEALTH CHECKS\n`);
    process.exit(1);
  }
}

runSmokeTests();
