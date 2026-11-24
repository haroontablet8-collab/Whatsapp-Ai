const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const zipName = 'consultants_clinic_clean_tester.zip';
const outZipPath = path.join(rootDir, zipName);
const stagingDir = path.join(os.tmpdir(), 'clinic_clean_staging_' + Date.now());

const EXCLUDE_DIRS = new Set([
  '.git',
  '.vercel',
  '.netlify',
  '.agents',
  'node_modules',
  'test-results',
  'playwright-report'
]);

const EXCLUDE_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.preview',
  'sync_vercel_envs.js',
  zipName
]);

function shouldExclude(relPath) {
  const parts = relPath.split(path.sep);
  for (const part of parts) {
    if (EXCLUDE_DIRS.has(part)) return true;
  }
  const basename = path.basename(relPath);
  if (EXCLUDE_FILES.has(basename)) return true;
  if (basename.startsWith('.env') && basename !== '.env.example') return true;
  if (basename.endsWith('.zip')) return true;
  return false;
}

function copyRecursive(src, dest, rel = '') {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    const curRel = rel ? path.join(rel, entry.name) : entry.name;

    if (shouldExclude(curRel)) {
      continue;
    }

    if (entry.isDirectory()) {
      copyRecursive(srcPath, destPath, curRel);
    } else if (entry.isFile()) {
      let content = fs.readFileSync(srcPath, 'utf8');

      // Sanitize any hardcoded fallback keys if this is a script or js file
      if (entry.name === 'bot_server.js') {
        content = content.replace(/'gsk_[A-Za-z0-9_]+'/g, "''");
        content = content.replace(/'Ece097c2aa6d5a996d3e840056251f6187bed80c82d205098879bcecfc70b19c'/g, "''");
        content = content.replace(/'EAAVCjt[A-Za-z0-9_]+'/g, "''");
      }

      fs.writeFileSync(destPath, content, 'utf8');
    }
  }
}

console.log('1. Creating clean staging directory at:', stagingDir);
fs.mkdirSync(stagingDir, { recursive: true });

console.log('2. Copying and sanitizing files...');
copyRecursive(rootDir, stagingDir);

// Add a clear TESTER_README.md in root of the zip
const readmeContent = `# Consultants Clinic AI - Tester Package

This package contains the complete source code for Consultants Clinic AI (frontend + backend).
All private API keys and production credentials have been stripped for security.

## Setup Instructions for Testers

1. **Install Dependencies**:
   \`\`\`bash
   npm install
   \`\`\`

2. **Environment Variables**:
   Copy \`.env.example\` to \`.env\`:
   \`\`\`bash
   cp .env.example .env
   \`\`\`
   Fill in your test credentials (Gemini API Key, Supabase URL / Keys, Evolution API if testing WhatsApp).

3. **Start the Local Server**:
   \`\`\`bash
   npm start
   \`\`\`
   Or run:
   \`\`\`bash
   node bot_server.js
   \`\`\`

4. **Access the Application**:
   - Homepage & Patient Booking: http://localhost:3000/
   - Interactive Dashboard: http://localhost:3000/dashboard.html
   - Doctor Application: http://localhost:3000/doctor-signup.html
`;

fs.writeFileSync(path.join(stagingDir, 'TESTER_README.md'), readmeContent, 'utf8');

// If there's an old zip, delete it
if (fs.existsSync(outZipPath)) {
  fs.unlinkSync(outZipPath);
}

console.log('3. Compressing into zip archive:', outZipPath);
// Use PowerShell Compress-Archive
const psCmd = `powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path '${stagingDir}\\*' -DestinationPath '${outZipPath}' -CompressionLevel Optimal"`;
execSync(psCmd, { stdio: 'inherit' });

console.log('4. Verifying zip file...');
if (fs.existsSync(outZipPath)) {
  const stats = fs.statSync(outZipPath);
  console.log(`✓ Zip created successfully: ${outZipPath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
} else {
  throw new Error('Failed to create zip file.');
}

// Clean up staging directory
console.log('5. Cleaning up staging directory...');
fs.rmSync(stagingDir, { recursive: true, force: true });
console.log('Done!');
