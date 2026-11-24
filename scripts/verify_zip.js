const { execSync } = require('child_process');

try {
  const output = execSync('tar -tf consultants_clinic_clean_tester.zip', { encoding: 'utf8' });
  const lines = output.split(/\r?\n/).filter(Boolean);
  const sensitive = lines.filter(l => 
    (l.includes('.env') && !l.includes('.env.example')) || 
    l.includes('sync_vercel_envs') || 
    l.includes('node_modules') || 
    l.includes('.git') ||
    l.includes('.vercel') ||
    l.includes('.netlify')
  );
  console.log('Sensitive files found in zip:', sensitive.length > 0 ? sensitive : 'NONE (100% clean)');
  console.log('Has .env.example:', lines.includes('.env.example'));
  console.log('Has TESTER_README.md:', lines.includes('TESTER_README.md'));
  console.log('Total files included:', lines.length);
} catch (e) {
  console.error(e.message);
}
