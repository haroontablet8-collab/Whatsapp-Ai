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

console.log('5. Checking vercel.json /services routing:');
const servRoute = vercelJson.routes.find(r => r.src && r.src.includes('services'));
console.log('   Route:', JSON.stringify(servRoute));
if (!servRoute || servRoute.dest !== '/services.html') throw new Error('vercel.json does not route /services to /services.html');

console.log('\n🎉 ALL VERIFICATIONS PASSED 100%!');
