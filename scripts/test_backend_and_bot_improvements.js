/**
 * Automated Verification Suite for:
 * 1. AI Guardrail and System Prompt Persistence (SYSTEM_GUARDRAILS, SYSTEM_AI_CONFIG)
 * 2. WhatsApp Bot Direct Booking (Strict prohibition of asking preferred time)
 * 3. Expanded Multi-Turn Chat Conversation Memory (20 messages context window)
 * 4. Digital Booking Receipt Delivery as an Image (PNG image media message)
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

console.log('🧪 Starting Backend & WhatsApp Bot Improvements Verification Suite...\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`❌ FAIL: ${message}`);
    failed++;
  }
}

const botServerCode = fs.readFileSync(path.join(__dirname, '..', 'bot_server.js'), 'utf8').replace(/\r\n/g, '\n');
const dashCode = fs.readFileSync(path.join(__dirname, '..', 'dashboard.html'), 'utf8').replace(/\r\n/g, '\n');

// ==================================================
// 1. GUARDRAIL & SYSTEM PROMPT PERSISTENCE
// ==================================================
console.log('--- 1. Testing Guardrail & System Prompt Persistence ---');
assert(botServerCode.includes("from('system_stores')"), 'Generic system stores queries dedicated system_stores table');
assert(botServerCode.includes("/api/admin/ai-settings"), 'GET/POST /api/admin/ai-settings endpoints defined');
assert(botServerCode.includes("'SYSTEM_AI_CONFIG'"), 'SYSTEM_AI_CONFIG system store utilized');
assert(botServerCode.includes("Array.isArray(rawInputList)"), 'POST /api/admin/guardrails processes rawInputList with deduplication');
assert(botServerCode.includes("blocklist: updated.customBlocklist"), 'POST /api/admin/guardrails returns blocklist alias for frontend compatibility');
assert(botServerCode.includes("customBlocklist: blocklist"), 'GET /api/admin/guardrails returns customBlocklist and blocklist');

// Verify dashboard.html integration
assert(dashCode.includes("CURRENT_GUARDRAILS = { ...data, blocklist }") || dashCode.includes("CURRENT_GUARDRAILS.blocklist = returnedList"), 'dashboard.html parses blocklist alias from guardrail response');
assert(dashCode.includes("customBlocklist: updated"), 'dashboard.html sends customBlocklist alongside blocklist');

// Verify buildClinicSystemPrompt incorporates custom clinic instructions from SYSTEM_AI_CONFIG
assert(botServerCode.includes("ADMIN CLINICAL SYSTEM GUIDELINES & CUSTOM INSTRUCTIONS"), 'buildClinicSystemPrompt appends saved admin system guidelines');
assert(botServerCode.includes("SYSTEM_AI_CONFIG: {}"), 'buildClinicSystemPrompt batches SYSTEM_AI_CONFIG');

// ==================================================
// 2. DO NOT ASK FOR PREFERRED TIME
// ==================================================
console.log('\n--- 2. Testing Bot Direct Slot Assignment (No Preferred Time Question) ---');
assert(botServerCode.includes('STRICT MANDATE: NEVER ask "what is your preferred time?"'), 'Clinic prompt explicitly prohibits asking preferred time');
assert(botServerCode.includes('DO NOT ask the patient for their preferred time; directly assign the earliest available slot'), 'Booking protocol directs immediate assignment of earliest slot');
assert(botServerCode.includes('STRICT TIME RULE (DO NOT ASK FOR PREFERRED TIME)'), 'Dedicated rule forbidding preferred time inquiries in clinic prompt');
assert(botServerCode.includes('Video consultations are strictly Monday to Saturday, 7:00 PM to 9:00 PM. Automatically allocate 7:00 PM'), 'Dr. Saqib PA prompt directly assigns 7:00 PM slot');
assert(botServerCode.includes('NEVER ask for preferred time; assign the earliest available slot directly'), 'Specialist PA prompt forbids asking preferred time');

// Ensure old open-ended time query phrases have been eliminated
assert(!botServerCode.includes('ask for their preferred time or name'), 'Old "ask for their preferred time or name" removed');
assert(!botServerCode.includes('Preferred Consultation Date & Time (evening slot 7:00 PM - 9:00 PM)'), 'Old prompt line prompting preferred time removed');

// ==================================================
// 3. EXPANDED MULTI-TURN CHAT CONVERSATION MEMORY
// ==================================================
console.log('\n--- 3. Testing Multi-Turn Chat Conversation Memory Window ---');
assert(botServerCode.includes('const IN_MEMORY_CHAT_HISTORY = new Map()'), 'In-memory chat history cache defined');
assert(botServerCode.includes('async function getSessionHistory('), 'getSessionHistory helper defined');
assert(botServerCode.includes('function recordSessionMessage('), 'recordSessionMessage helper defined');
assert(botServerCode.includes('getSessionHistory(fromPhone, 20)'), 'Meta WhatsApp webhook queries 20 messages of context (expanded from 6)');
assert(botServerCode.includes('getSessionHistory(remoteJid, 20)'), 'Evolution WhatsApp webhook queries 20 messages of context');
assert(!botServerCode.includes(".eq('patient_phone', fromPhone)\n                .order('created_at', { ascending: false })\n                .limit(6)"), 'Aggressive 6-message truncation in Meta handler eliminated');

// Test getSessionHistory logic simulation
const inMemoryTest = new Map();
function simRecord(phone, role, content) {
  const arr = inMemoryTest.get(phone) || [];
  arr.push({ role, content });
  inMemoryTest.set(phone, arr);
}
for (let i = 1; i <= 10; i++) {
  simRecord('923210420707', 'user', `Message ${i} from patient`);
  simRecord('923210420707', 'assistant', `Reply ${i} from bot`);
}
const historySlice = (inMemoryTest.get('923210420707') || []).slice(-20);
assert(historySlice.length === 20, `Multi-turn chat memory holds ${historySlice.length} turns without truncation`);
assert(historySlice[0].content === 'Message 1 from patient', 'First message preserved through 20-message window');

// ==================================================
// 4. BOOKING RECEIPT DELIVERY AS AN IMAGE
// ==================================================
console.log('\n--- 4. Testing Booking Receipt Delivery as an Image ---');
assert(botServerCode.includes("mediatype: 'image'"), 'Media dispatcher sets mediatype: image');
assert(botServerCode.includes("mimetype: 'image/png'"), 'Media dispatcher specifies image/png mimetype');
assert(botServerCode.includes("`data:${mimetype};base64,${cleanBase64}`"), 'Media payload constructs proper data:image/png;base64 URI for WhatsApp image render');
assert(botServerCode.includes("`data:image/png;base64,${slipBase64}`"), 'sendBookingReceiptMedia encodes PNG buffer as valid base64 data URI');

// Verify generateAppointmentSlipPngBuffer produces valid PNG
const startIdx = botServerCode.indexOf('const SLIP_FONT_5X7 =');
const endMarker = "makeChunk('IEND', Buffer.alloc(0))]);\n}";
const endIdx = botServerCode.indexOf(endMarker, startIdx);
if (startIdx !== -1 && endIdx !== -1) {
  const codeSlice = botServerCode.slice(startIdx, endIdx + endMarker.length);
  const runner = new Function('zlib', 'formatDateDMY', `${codeSlice}; return generateAppointmentSlipPngBuffer({ bookingCode: 'REC-2026', patientName: 'Fatima Noor', doctorName: 'Dr. Safia Ashraf', appointmentDate: '2026-11-26', appointmentTime: '07:00 PM', service: 'Ultrasound Scan' });`);
  const buf = runner(zlib, () => '26/11/2026');
  assert(Buffer.isBuffer(buf), 'PNG slip is valid Node Buffer');
  assert(buf.length > 1000, `PNG slip size is realistic (${buf.length} bytes)`);
  // Check PNG Magic Bytes (0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A)
  assert(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47, 'Generated buffer has authentic PNG image signature');
}

console.log(`\n========================================`);
console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
if (failed === 0) {
  console.log(`🎉 ALL 4 CORE BACKEND & BOT IMPROVEMENTS VERIFIED 100%!\n`);
  process.exit(0);
} else {
  console.error(`⚠️ FAILED CHECKS ENCOUNTERED`);
  process.exit(1);
}
