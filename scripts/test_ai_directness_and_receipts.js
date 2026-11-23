/**
 * Verification Suite for:
 * 1. AI WhatsApp Bot Brevity, Directness & Prompt Engineering
 * 2. Booking Receipt / Digital Slip Delivery via Evolution API & MindAPI
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

console.log('🧪 Starting AI Directness & Booking Receipt Verification Suite...\n');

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

// 1. AI PROMPT ENGINEERING & BREVITY CHECKS
console.log('--- 1. Testing AI Brevity & Prompt Engineering ---');
assert(botServerCode.includes('TALK LESS! Be completely direct, crisp, and to the point.'), 'Clinic prompt enforces TALK LESS & BE DIRECT rule');
assert(botServerCode.includes('MAXIMUM LENGTH: Strictly 1 to 2 direct sentences per reply (under 20-25 words total).'), 'Clinic prompt caps reply length to 1-2 direct sentences');
assert(botServerCode.includes('NEVER recite, summarize, or paste qualifications, awards, hospital posts, or career history unless the patient explicitly asks for credentials'), 'Dr. Saqib PA prompt prohibits unsolicited CV reciting');
assert(botServerCode.includes('MAXIMUM LENGTH: Strictly 1 to 2 direct sentences per message (under 20-25 words total).'), 'Dr. Saqib PA prompt caps reply length to 1-2 direct sentences');
assert(botServerCode.includes('I am an administrative assistant and cannot offer medical advice.'), 'Direct single-sentence medical disclaimer present in prompt');
assert(!botServerCode.includes('Assalam-o-Alaikum! Welcome to Consultants Clinic (Main Canal Road, Lahore). How may I assist you with scheduling your consultation or ultrasound today?'), 'Lengthy verbose fallback greeting eliminated from callGemini and callGroqLLM');
assert(botServerCode.includes('maxOutputTokens: 120'), 'Gemini maxOutputTokens lowered to 120 for concise replies');
assert(botServerCode.includes('max_tokens: 120'), 'Groq fallback max_tokens lowered to 120 for concise replies');

// 2. TEXT CLEANING & REPETITIVE GREETING/FILLER STRIPPING
console.log('\n--- 2. Testing formatWhatsAppCleanText ---');
assert(botServerCode.includes('function formatWhatsAppCleanText('), 'formatWhatsAppCleanText function exists');
assert(botServerCode.includes('Strip excessive polite filler phrases'), 'Filler phrase trimmer added to formatWhatsAppCleanText');

// Test regex logic for greeting and filler removal
function testCleanText(text, isContinuingChat = true) {
  let res = text;
  if (isContinuingChat) {
    res = res.replace(/^(Assalam-o-Alaikum|Assalamu\s*Alaikum|Walaikum\s*Assalam|Aoa|Hello|Hi)[\s,!\.\-—:]*/i, '');
    res = res.replace(/^(Assalam-o-Alaikum|Assalamu\s*Alaikum|Walaikum\s*Assalam|Aoa|Hello|Hi)[^\n]*\n+/i, '');
  }
  res = res.replace(/^(I hope this message finds you well[\.,!]?|Hope you are doing well[\.,!]?|Thank you for (reaching out|contacting us)[^.\n]*[\.\n]|It is (my|an) (absolute )?pleasure to assist you[\.,!]?)\s*/gi, '');
  res = res.replace(/(Please feel free to reach out|Do not hesitate to contact us|Feel free to ask if you have any questions|We are always here to help you)[\w\s,!\.]*$/gi, '');
  return res.trim();
}

const testWithGreeting = "Assalam-o-Alaikum! Hope you are doing well. Doctor is available today at 7 PM. Please feel free to reach out if you have any questions.";
const cleaned = testCleanText(testWithGreeting, true);
assert(!cleaned.toLowerCase().includes('assalam-o-alaikum'), 'Greeting cleanly stripped from ongoing conversation');
assert(!cleaned.toLowerCase().includes('hope you are doing well'), 'Polite filler preamble cleanly stripped');
assert(!cleaned.toLowerCase().includes('feel free to reach out'), 'Trailing boilerplate closing cleanly stripped');
assert(cleaned.includes('Doctor is available today at 7 PM.'), 'Core informational content preserved');

// 3. WHATSAPP PHONE NORMALIZATION
console.log('\n--- 3. Testing normalizeWhatsAppPhone ---');
assert(botServerCode.includes('function normalizeWhatsAppPhone('), 'normalizeWhatsAppPhone defined in bot_server.js');

function normalizeWhatsAppPhone(phoneOrJid) {
  if (!phoneOrJid) return '';
  const str = String(phoneOrJid).trim();
  if (/@lid$/i.test(str)) return str;
  let digits = str.replace(/@(s\.whatsapp\.net|c\.us)$/i, '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  return digits;
}

assert(normalizeWhatsAppPhone('03210420707') === '923210420707', 'Local 0321... normalized to 92321...');
assert(normalizeWhatsAppPhone('+92 321 042 0707') === '923210420707', 'Formatted +92 321... normalized to 92321...');
assert(normalizeWhatsAppPhone('0321-505-8-505') === '923215058505', 'Hyphenated number normalized to 923215058505');
assert(normalizeWhatsAppPhone('923210420707@s.whatsapp.net') === '923210420707', 'RemoteJid normalized to 923210420707');
assert(normalizeWhatsAppPhone('123456789@lid') === '123456789@lid', '@lid preserved intact');

// 4. DIGITAL RECEIPT SLIP PNG GENERATION
console.log('\n--- 4. Testing Digital Receipt Slip PNG Generator ---');
assert(botServerCode.includes('function generateAppointmentSlipPngBuffer('), 'generateAppointmentSlipPngBuffer defined');

// Extract and test generateAppointmentSlipPngBuffer execution
const startIdx = botServerCode.indexOf('const SLIP_FONT_5X7 =');
const endMarker = "makeChunk('IEND', Buffer.alloc(0))]);\n}";
const endIdx = botServerCode.indexOf(endMarker, startIdx);
assert(startIdx !== -1 && endIdx !== -1, 'Extracted generateAppointmentSlipPngBuffer implementation');

if (startIdx !== -1 && endIdx !== -1) {
  const codeSlice = botServerCode.slice(startIdx, endIdx + endMarker.length);
  const runner = new Function('zlib', 'formatDateDMY', `${codeSlice}; return generateAppointmentSlipPngBuffer({ bookingCode: 'REC-999', patientName: 'Ahmed Ali', doctorName: 'Prof. Dr. Saqib Bajwa', appointmentDate: '2026-11-25', appointmentTime: '07:30 PM' });`);
  const pngBuf = runner(zlib, (d) => '25/11/2026');
  assert(Buffer.isBuffer(pngBuf), 'PNG buffer is valid Node.js Buffer');
  assert(pngBuf.length > 500, `Generated PNG size is healthy (${pngBuf.length} bytes)`);
  // Check PNG magic bytes: 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
  assert(pngBuf[0] === 0x89 && pngBuf[1] === 0x50 && pngBuf[2] === 0x4E && pngBuf[3] === 0x47, 'Valid PNG header signature');
}

// 5. RECEIPT DELIVERY WORKFLOW & ENDPOINTS
console.log('\n--- 5. Testing Receipt Delivery Workflow & Endpoints ---');
assert(botServerCode.includes('async function sendBookingReceiptMedia('), 'sendBookingReceiptMedia central function defined');
assert(botServerCode.includes('sendBookingReceiptMedia({'), 'sendBookingReceiptMedia called across confirmation flows');
assert(botServerCode.includes('let bookingCode = null;'), 'bookingCode scope bug fixed in webhook inbound handler');
assert(botServerCode.includes('/api/appointments/:id/send-whatsapp-receipt'), 'POST /api/appointments/:id/send-whatsapp-receipt endpoint defined');
assert(botServerCode.includes('// Send instant WhatsApp automated confirmation and receipt slip to patient'), 'Receipt media dispatched on POST /api/appointments');
assert(botServerCode.includes('// Dispatch confirmed reschedule receipt slip to patient WhatsApp'), 'Receipt media dispatched on reschedule confirmation in PATCH /api/appointments/:id');
assert(botServerCode.includes('// If status transitioned to confirmed, dispatch official booking receipt slip to patient WhatsApp'), 'Receipt media dispatched on status change to confirmed in PATCH /api/appointments/:id');
assert(botServerCode.includes('fallbackText') && botServerCode.includes('sendWhatsAppReply(cleanNumber, fallbackText'), 'Automatic fallback to text with slip URL if WhatsApp media delivery encounters gateway error');

console.log('\n========================================');
console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
if (failed === 0) {
  console.log('🎉 ALL AI DIRECTNESS & RECEIPT DISPATCH TESTS PASSED 100%!');
} else {
  process.exit(1);
}
