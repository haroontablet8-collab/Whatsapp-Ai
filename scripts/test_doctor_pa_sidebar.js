const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Starting Doctor PA Sidebar & Direct DB Placement Verification Suite...\n');

const dashboardHtml = fs.readFileSync(path.join(__dirname, '..', 'dashboard.html'), 'utf8');
const apiDashboardHtml = fs.readFileSync(path.join(__dirname, '..', 'api', 'dashboard.html'), 'utf8');
const botServer = fs.readFileSync(path.join(__dirname, '..', 'bot_server.js'), 'utf8');

// 1. Dashboard parity
assert(dashboardHtml === apiDashboardHtml, 'dashboard.html and api/dashboard.html must be identical byte-for-byte');
console.log('✅ PASS: dashboard.html and api/dashboard.html are identical byte-for-byte');

// 2. PA in sidebar under Team & Roster
assert(dashboardHtml.includes('id="nav-group-team"'), 'Sidebar contains nav-group-team');
assert(dashboardHtml.includes('id="nav-team"'), 'Sidebar contains nav-team button');
assert(dashboardHtml.includes('id="nav-team-label"'), 'Sidebar contains nav-team-label');
assert(dashboardHtml.includes("navTeamLabel.textContent = 'Personal Assistant (PA)'"), 'Doctor role receives Personal Assistant (PA) label in sidebar');
console.log('✅ PASS: Sidebar navigation displays Personal Assistant (PA) under TEAM & ROSTER for doctors');

// 3. Section Team contains dedicated Doctor PA view
assert(dashboardHtml.includes('id="doctorTeamPaView"'), 'section-team contains doctorTeamPaView');
assert(dashboardHtml.includes('id="adminTeamGrid"'), 'section-team contains adminTeamGrid');
assert(dashboardHtml.includes("if (doctorTeamPaView) doctorTeamPaView.classList.remove('hidden')"), 'Doctor role reveals doctorTeamPaView in section-team');
console.log('✅ PASS: section-team displays dedicated Personal Assistant view when doctor is logged in');

// 4. PA card removed from Section Settings
const settingsSectionMatch = dashboardHtml.match(/<section id="section-settings"[\s\S]*?<\/section>/);
assert(settingsSectionMatch, 'section-settings exists');
const settingsHtml = settingsSectionMatch[0];
assert(!settingsHtml.includes('id="doctorPaSettingsCard"'), 'section-settings must NOT contain doctorPaSettingsCard');
console.log('✅ PASS: Personal Assistant management is removed from Settings tab');

// 5. Backend direct database placement
assert(botServer.includes("app.post('/api/doctor/pas'"), 'POST /api/doctor/pas endpoint exists');
assert(botServer.includes("requireRole('doctor', 'superadmin', 'admin')"), 'POST /api/doctor/pas allows doctor role');
assert(botServer.includes("role: 'pa'"), 'PA role assigned directly');
assert(botServer.includes("await saveSystemStore('DOCTOR_CREDENTIALS', credsStore)"), 'Saves credentials directly to database');
console.log('✅ PASS: Doctor has full authorization to add PA directly to the database');

console.log('\n🎉 ALL DOCTOR PA SIDEBAR & DB TESTS PASSED 100%!');
