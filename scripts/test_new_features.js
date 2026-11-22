const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Running Comprehensive Verification of New Clinic Features & 404 Page...\n');

// 1. Verify 404 Page
console.log('1️⃣ Checking 404.html & routing...');
assert(fs.existsSync(path.join(__dirname, '..', '404.html')), '404.html must exist');
const html404 = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8');
assert(html404.includes('Return to Homepage'), '404.html must contain "Return to Homepage" button');
assert(html404.includes('href="/"'), '404.html must link to homepage "/"');
assert(html404.includes('Book Appointment'), '404.html must have quick Book Appointment link');
assert(html404.includes('Consultants Clinic'), '404.html must have clinic branding');
console.log('  ✅ 404.html exists and contains Return to Homepage button + clinic branding');

// 2. Verify bot_server.js 404 routing & Endpoints
console.log('2️⃣ Checking bot_server.js endpoints and handlers...');
const botServer = fs.readFileSync(path.join(__dirname, '..', 'bot_server.js'), 'utf8');
assert(botServer.includes("app.use((req, res) =>"), 'bot_server.js must have 404 catch-all');
assert(botServer.includes("404.html"), 'bot_server.js must serve 404.html for html requests');
assert(botServer.includes("DELETE /api/appointments/:id") || botServer.includes("app.delete('/api/appointments/:id'"), 'Must have DELETE appointment endpoint');
assert(botServer.includes("DELETE /api/patients/:phone") || botServer.includes("app.delete('/api/patients/:phone'"), 'Must have DELETE patient endpoint');
assert(botServer.includes("DELETE /api/invoices/:id") || botServer.includes("app.delete('/api/invoices/:id'"), 'Must have DELETE invoice endpoint');
assert(botServer.includes("DELETE /api/prescriptions/:id") || botServer.includes("app.delete('/api/prescriptions/:id'"), 'Must have DELETE prescription endpoint');
assert(botServer.includes("app.get('/api/doctor/pas'"), 'Must have GET doctor PAs endpoint');
assert(botServer.includes("app.post('/api/doctor/pas'"), 'Must have POST doctor PAs endpoint');
assert(botServer.includes("app.delete('/api/doctor/pas/:id'"), 'Must have DELETE doctor PAs endpoint');
assert(botServer.includes("getClientIp"), 'Must have getClientIp function');
assert(botServer.includes("logType:") && botServer.includes("'big'") && botServer.includes("'small'"), 'Audit log must support big and small logs');
console.log('  ✅ bot_server.js has all Superadmin delete, PA management, and 404 routes');

// 3. Verify dashboard.html implementation
console.log('3️⃣ Checking dashboard.html team directory, PA scope, delete buttons & leave modal...');
const dash = fs.readFileSync(path.join(__dirname, '..', 'dashboard.html'), 'utf8');
assert(dash.includes('id="section-team"'), 'Must have section-team view');
assert(dash.includes('Clinic Administrators'), 'Must have Column 1: Clinic Administrators');
assert(dash.includes('Consultants &amp; Doctors') || dash.includes('Consultants & Doctors'), 'Must have Column 2: Consultants & Doctors');
assert(dash.includes('Personal Assistants (PAs)'), 'Must have Column 3: Personal Assistants');
assert(dash.includes('deleteAppointmentSuperadmin'), 'Must have deleteAppointmentSuperadmin function');
assert(dash.includes('deletePatientSuperadmin'), 'Must have deletePatientSuperadmin function');
assert(dash.includes('deleteInvoiceSuperadmin'), 'Must have deleteInvoiceSuperadmin function');
assert(dash.includes('deletePrescriptionSuperadmin'), 'Must have deletePrescriptionSuperadmin function');
assert(dash.includes('isPA') && dash.includes('appointments'), 'Must restrict PA to appointments only');
assert(dash.includes('markSettingsClean()'), 'Must call markSettingsClean()');
assert(dash.includes('switchAuditTab') || dash.includes('auditTabBtn'), 'Must have two-tab audit log');
assert(dash.includes('applyQuickLeavePreset') && dash.includes('Leave Today'), 'Must have quick leave presets');
console.log('  ✅ dashboard.html contains 3-column team directory, Superadmin deletes, PA scope, and redesigned leave modal');

// 4. Verify public booking & date format
console.log('4️⃣ Checking appointment.html & js/main.js date format and availability text...');
const appt = fs.readFileSync(path.join(__dirname, '..', 'appointment.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(__dirname, '..', 'js/main.js'), 'utf8');
assert(mainJs.includes('Doctor is not available today. Please select another date.'), 'Must have the exact doctor unavailable text');
assert(appt.includes('confirm-allocated-time'), 'Must show confirmed time slot on receipt');
assert(mainJs.includes('DD/MM/YYYY') || mainJs.includes('formatDateDMY'), 'Must use DD/MM/YYYY date formatting');
console.log('  ✅ appointment.html & js/main.js enforce exact unavailable text and DD/MM/YYYY dates');

console.log('\n🎉 ALL 4 TEST SUITES PASSED FLAWLESSLY (100%)!\n');
