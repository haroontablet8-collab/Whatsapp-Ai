const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Testing Doctor Timing Dropdown & Live Availability Sync ---');

// 1. Verify index.html contains dropdown structure and chevrons
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const expectedDoctors = [
  'Dr. Malik Muhammad Ayub Naich',
  'Prof. Dr. Saqib Bajwa',
  'Dr. Safia Ashraf',
  'Dr. Rashid Mehmood',
  'Dr. Amina Inayat',
  'Dr. Suleman Amin',
  'Dr. Iqra Shakoor'
];

let dropdownCount = 0;
let chevronCount = 0;

expectedDoctors.forEach(docName => {
  assert(
    indexHtml.includes(`data-doctor-name="${docName}"`),
    `Missing data-doctor-name for ${docName} in index.html`
  );
  assert(
    indexHtml.includes(`data-action="toggle-timing-dropdown" data-doctor-name="${docName}"`),
    `Missing CSP timing dropdown trigger for ${docName} in index.html`
  );
});
assert(!indexHtml.includes('doc-badge-time'), 'Outside badge must not render doc-badge-time in index.html');
assert(!indexHtml.includes('doc-badge-sep'), 'Outside badge must not render doc-badge-sep in index.html');

const dropdownMatches = indexHtml.match(/class="doctor-timing-dropdown/g);
assert(dropdownMatches && dropdownMatches.length === 7, `Expected 7 doctor-timing-dropdown, got ${dropdownMatches ? dropdownMatches.length : 0}`);

const chevronMatches = indexHtml.match(/class="doc-chevron/g);
assert(chevronMatches && chevronMatches.length === 7, `Expected 7 doc-chevron, got ${chevronMatches ? chevronMatches.length : 0}`);

const menuMatches = indexHtml.match(/class="doctor-dropdown-menu/g);
assert(menuMatches && menuMatches.length === 7, `Expected 7 doctor-dropdown-menu, got ${menuMatches ? menuMatches.length : 0}`);

console.log('✓ index.html has all 7 doctor dropdowns, downward chevron arrows, and menus');

// 2. Verify css/style.css has .pulse-available and .pulse-leave
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
assert(css.includes('.pulse-available'), 'Missing .pulse-available in style.css');
assert(css.includes('.pulse-leave'), 'Missing .pulse-leave in style.css');
assert(css.includes('pulse-ring-leave'), 'Missing pulse-ring-leave animation in style.css');
console.log('✓ css/style.css has .pulse-available and .pulse-leave with red ring animation');

// 3. Verify js/main.js has toggleDoctorTimingDropdown and syncPublicDoctorsDirectory
const mainJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'main.js'), 'utf8');
assert(mainJs.includes('window.toggleDoctorTimingDropdown'), 'Missing toggleDoctorTimingDropdown in js/main.js');
assert(mainJs.includes('doc.isOnLeaveToday'), 'Missing doc.isOnLeaveToday check in js/main.js');
assert(mainJs.includes('pulse-leave'), 'Missing pulse-leave in js/main.js');
assert(mainJs.includes('Off Today'), 'Missing Off Today in js/main.js');
assert(mainJs.includes('Available'), 'Missing Available in js/main.js');
console.log('✓ js/main.js has toggleDoctorTimingDropdown and live leave/available state sync');

// 4. Verify bot_server.js getActiveDoctors includes today's leave/available fields
const botServer = fs.readFileSync(path.join(__dirname, '..', 'bot_server.js'), 'utf8');
assert(botServer.includes('isOnLeaveToday'), 'Missing isOnLeaveToday in bot_server.js');
assert(botServer.includes('isAvailableToday'), 'Missing isAvailableToday in bot_server.js');
assert(botServer.includes('BLOCKED_SLOTS: []'), 'Missing BLOCKED_SLOTS in getActiveDoctors batch store');
console.log('✓ bot_server.js getActiveDoctors calculates live leave status for doctors');

console.log('--- ALL DOCTOR TIMING DROPDOWN TESTS PASSED (4/4) ---');
