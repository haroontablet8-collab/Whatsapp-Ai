const { execSync } = require('child_process');

const envs = [
  { name: 'SUPABASE_URL', val: 'https://xnmxengybpwgyqyxhumt.supabase.co' },
  { name: 'SUPABASE_ANON_KEY', val: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhubXhlbmd5YnB3Z3lxeXhodW10Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3MzQ5ODEsImV4cCI6MjExMDMxMDk4MX0.t3kMs_g3zFcFZcpnRZ7AJVFjLH5rrl8O67HicfO-pZI' },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', val: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhubXhlbmd5YnB3Z3lxeXhodW10Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NDczNDk4MSwiZXhwIjoyMTEwMzEwOTgxfQ.xT62Pj5q0XBFZLDtzFDXmeeeih9ig5xGGAzbo2YeQWc' },
  { name: 'NEXT_PUBLIC_SUPABASE_URL', val: 'https://xnmxengybpwgyqyxhumt.supabase.co' },
  { name: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', val: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhubXhlbmd5YnB3Z3lxeXhodW10Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3MzQ5ODEsImV4cCI6MjExMDMxMDk4MX0.t3kMs_g3zFcFZcpnRZ7AJVFjLH5rrl8O67HicfO-pZI' },
  { name: 'PUBLIC_URL', val: 'https://clinicweb.vercel.app' },
  { name: 'SESSION_SECRET', val: '3eb96646f84e1454d08c98983e630ae51bc87aba68ff03efddd27814fc642a93' },
  { name: 'GEMINI_API_KEY', val: 'AQ.Ab8RN6IjZnGW7HH4rhFAe9bfnJKQmqXSt7hRUFUPLW_lwRDM9Q' },
  { name: 'EVOLUTION_URL', val: 'http://169.58.70.197:8090' },
  { name: 'EVOLUTION_APIKEY', val: 'Ece097c2aa6d5a996d3e840056251f6187bed80c82d205098879bcecfc70b19c' },
  { name: 'EVOLUTION_INSTANCE', val: 'consultants_clinic_ai' }
];

for (const env of envs) {
  try {
    console.log(`Setting ${env.name}...`);
    execSync(`cmd /c npx vercel env add ${env.name} --environment production,preview,development --value "${env.val}" --yes --force`, {
      stdio: 'pipe'
    });
    console.log(`✓ Set ${env.name}`);
  } catch (err) {
    console.warn(`! Issue setting ${env.name}:`, err.message);
  }
}

console.log('All environment variables synchronized to Vercel clinicweb!');
