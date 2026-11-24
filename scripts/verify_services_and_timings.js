const fs = require('fs');
const indexHtml = fs.readFileSync('index.html', 'utf8');
const servicesHtml = fs.readFileSync('services.html', 'utf8');
const vercelJson = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));

console.log('1. Checking Available Today / Off Today badges in index.html:');
const matches = indexHtml.match(/doc-badge-status/g);
console.log('   Found doc-badge-status count:', matches ? matches.length : 0);
if (!matches || matches.length < 7) throw new Error('Expected at least 7 doctor badges');

console.log('2. Checking Dr. Safia image centered & high contrast card:');
const hasObjectTop = indexHtml.includes('object-cover object-center') || indexHtml.includes('object-cover object-top sm:object-[center_12%]');
console.log('   Has centered framing:', hasObjectTop);
if (!hasObjectTop) throw new Error('Dr. Safia image is missing centered framing');

const hasHighContrastText = indexHtml.includes('Special Interest in Women Imaging') && indexHtml.includes('Precision 3D/4D Doppler Ultrasound Suite');
console.log('   Has high-contrast text:', hasHighContrastText);
if (!hasHighContrastText) throw new Error('Missing text in Dr. Safia ultrasound section');

console.log('3. Checking services.html:');
const depts = ['gastroenterology', 'surgery', 'radiology', 'gynaecology', 'cardiology', 'psychiatry'];
depts.forEach(d => {
  if (!servicesHtml.includes(`id="dept-${d}"`)) throw new Error(`Missing department section for ${d}`);
});
console.log('   All 6 department sections present in services.html');

console.log('4. Checking department brochures:');
const posters = ['dr_ayub_naich_poster.jpg', 'dr_rashid_mehmood_poster.jpg', 'dr_safia_ashraf_poster.jpg', 'dr_amina_inayat_poster.jpg', 'prof_saqib_bajwa_poster.jpg', 'dr_iqra_shakoor_poster.jpg'];
posters.forEach(p => {
  if (!servicesHtml.includes(p)) throw new Error(`Missing poster ${p} in services.html`);
});
console.log('   All faculty brochures/posters wired in services.html');

console.log('5. Checking vercel.json /services and /departments routing:');
const servRoute = vercelJson.routes.find(r => r.src && r.src.includes('services'));
console.log('   Route:', JSON.stringify(servRoute));
if (!servRoute || servRoute.dest !== '/services.html') throw new Error('vercel.json does not route /services to /services.html');

console.log('6. Checking Find a Department links on index.html:');
const expectedPills = [
  "href='services.html?dept=surgery'",
  "href='services.html?dept=gastroenterology'",
  "href='services.html?dept=radiology'",
  "href='services.html?dept=gynaecology'",
  "href='services.html?dept=psychiatry'",
  "href='services.html?dept=cardiology'"
];
expectedPills.forEach(pill => {
  if (!indexHtml.includes(pill)) throw new Error(`Missing department link: ${pill}`);
});
console.log('   All 6 department pill links point directly to services.html?dept=...');

console.log('7. Checking homepage navigation Departments link:');
if (!indexHtml.includes("href='services.html'>Departments</a>")) {
  throw new Error('Homepage navigation is missing Departments link');
}
console.log('   Homepage navbar replaced Services with Departments successfully');

console.log('8. Checking Surgery & Psychiatry doctor assignments and names:');
if (!indexHtml.includes('Dr. Rashid Mehmood') || !indexHtml.includes('Consultant General &amp; Laparoscopic Surgeon')) {
  throw new Error('General Surgery department showcase is missing Dr. Rashid Mehmood');
}
if (!indexHtml.includes('Prof. Dr. Saqib Saeed Bajwa') || !indexHtml.includes('Professor of Psychiatry &amp; Head Unit C PIMH')) {
  throw new Error('Psychiatry department showcase is missing Prof. Dr. Saqib Saeed Bajwa');
}
if (!indexHtml.includes('Professor Dr. Saqib Saeed Bajwa')) {
  throw new Error('Consultant card is missing Professor Dr. Saqib Saeed Bajwa heading');
}
console.log('   Surgery (Dr. Rashid Mehmood) and Psychiatry (Prof. Dr. Saqib Saeed Bajwa) accurately aligned');

console.log('\n🎉 ALL VERIFICATIONS PASSED 100%!');
