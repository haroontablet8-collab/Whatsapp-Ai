const { execSync } = require('child_process');

// Synchronize environment variables to Vercel without hardcoding secrets in source control.
// Values are read from the execution environment or local .env
const requiredEnvs = [
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'PUBLIC_URL',
  'SESSION_SECRET',
  'GEMINI_API_KEY',
  'EVOLUTION_URL',
  'EVOLUTION_APIKEY',
  'EVOLUTION_INSTANCE'
];

console.log('Synchronizing environment variables to Vercel...');

for (const name of requiredEnvs) {
  const val = process.env[name];
  if (!val) {
    console.warn(`⚠️  Skipping ${name}: not set in process.env`);
    continue;
  }
  try {
    console.log(`Setting ${name}...`);
    execSync(`cmd /c npx vercel env add ${name} --environment production,preview,development --value "${val}" --yes --force`, {
      stdio: 'pipe'
    });
    console.log(`✓ Set ${name}`);
  } catch (err) {
    console.warn(`! Issue setting ${name}:`, err.message);
  }
}

console.log('Environment variable synchronization complete.');
