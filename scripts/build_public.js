const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const PUBLIC_FILES = [
  'index.html',
  'services.html',
  'appointment.html',
  'login.html',
  'doctor-signup.html',
  'privacy.html',
  'terms.html',
  'offline.html',
  '404.html',
  'manifest.json',
  'sw.js',
  'robots.txt'
];

const PUBLIC_DIRS = ['assets', 'css', 'js'];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function buildPublicDist() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  let copiedFiles = 0;
  for (const file of PUBLIC_FILES) {
    const src = path.join(ROOT, file);
    if (!fs.existsSync(src)) {
      throw new Error(`Required public file missing: ${file}`);
    }
    fs.copyFileSync(src, path.join(DIST, file));
    copiedFiles += 1;
  }

  for (const dir of PUBLIC_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) {
      copyRecursive(src, path.join(DIST, dir));
    }
  }

  // Explicitly ensure no sensitive or internal dashboard shell files exist inside dist/
  const forbidden = ['.env', 'bot_server.js', 'clinic_catalog.js', 'dashboard.html', 'package.json', 'vercel.json', 'netlify.toml', 'api', 'scripts'];
  for (const f of forbidden) {
    if (fs.existsSync(path.join(DIST, f))) {
      throw new Error(`Security violation: internal path leaked into dist/: ${f}`);
    }
  }

  console.log(`Built safe public dist/ bundle (${copiedFiles} top-level public files + ${PUBLIC_DIRS.join(', ')}).`);
}

if (require.main === module) {
  buildPublicDist();
}

module.exports = { buildPublicDist, PUBLIC_FILES, PUBLIC_DIRS };
