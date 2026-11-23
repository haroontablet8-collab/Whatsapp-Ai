const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('🧪 Starting Apple HIG Dashboard & Skeleton Verification Test Suite...\n');

const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard.html'), 'utf8');
const apiHtml = fs.readFileSync(path.join(__dirname, '..', 'api', 'dashboard.html'), 'utf8');

let passed = 0;
function test(desc, fn) {
  try {
    fn();
    console.log(`✅ PASS: ${desc}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${desc}`);
    console.error(err);
    process.exit(1);
  }
}

// 1. Exact Sync Test
test('dashboard.html and api/dashboard.html are identical byte-for-byte', () => {
  assert.strictEqual(html, apiHtml, 'api/dashboard.html must match dashboard.html');
});

// 2. Title and Clinical Branding
test('Initial page title is generic Consultants Clinic Portal without doctor hardcoding', () => {
  assert(html.includes('<title id="dashboardPageTitle">Consultants Clinic Portal</title>'), 'Title must be Consultants Clinic Portal');
  assert(!html.includes('Prof. Dr. Saqib Bajwa | Clinical Portal'), 'Hardcoded doctor in title must be removed');
});

test('Sidebar branding displays Consultants Clinic / Clinical Portal', () => {
  assert(html.includes('Consultants Clinic'), 'Sidebar must display Consultants Clinic branding');
  assert(html.includes('Clinical Portal'), 'Sidebar subtitle must display Clinical Portal');
});

// 3. Skeleton Loading State in Initial HTML
test('Initial HTML contains sidebar skeleton placeholder with animate-pulse', () => {
  assert(html.includes('id="sidebarNavSkeleton"'), 'sidebarNavSkeleton must exist');
  assert(html.includes('animate-pulse'), 'Skeleton must use animated pulse');
  assert(html.includes('<nav id="dashboardNav" class="hidden'), 'Real nav must start hidden until session resolves');
});

test('Initial HTML contains top greeting skeleton placeholder and no hardcoded doctor greeting', () => {
  assert(html.includes('id="topGreetingSkeleton"'), 'topGreetingSkeleton must exist');
  assert(html.includes('id="topGreetingContent" class="hidden'), 'topGreetingContent must start hidden');
  assert(!html.includes('Welcome, Prof. Dr. Saqib Bajwa'), 'Initial HTML must NOT contain hardcoded Saqib greeting');
});

test('Initial HTML contains header user pill skeleton placeholder', () => {
  assert(html.includes('id="topHeaderUserSkeleton"'), 'topHeaderUserSkeleton must exist');
  assert(html.includes('id="topHeaderUserContent" class="hidden'), 'topHeaderUserContent must start hidden');
});

// 4. Apple HIG Touch Targets (>= 44pt)
test('Sidebar navigation items have min-h-[44px] touch target class', () => {
  const navBtns = [
    'id="nav-schedule"',
    'id="nav-appointments"',
    'id="nav-patients"',
    'id="nav-prescriptions"',
    'id="nav-invoices"',
    'id="nav-team"',
    'id="nav-applications"',
    'id="nav-pa"',
    'id="nav-chats"',
    'id="nav-settings"'
  ];
  navBtns.forEach(btnId => {
    assert(html.includes(`${btnId} class="w-full min-h-[44px]`), `${btnId} must have min-h-[44px] for Apple HIG compliance`);
  });
});

test('Drawer close and header actions meet touch target recommendations', () => {
  assert(html.includes('min-h-[44px] min-w-[44px]'), 'Mobile drawer button must have >= 44x44 target');
});

// 5. Apple HIG Navigation Grouping
test('Sidebar navigation is organized into logical HIG groups', () => {
  assert(html.includes('id="nav-group-operations"'), 'Clinical Operations group must exist');
  assert(html.includes('Clinical Operations'), 'Clinical Operations heading must exist');
  assert(html.includes('id="nav-group-team"'), 'Team & Roster group must exist');
  assert(html.includes('Team &amp; Roster'), 'Team & Roster heading must exist');
  assert(html.includes('id="nav-group-diagnostics"'), 'Automation & Diagnostics group must exist');
  assert(html.includes('Automation &amp; Diagnostics'), 'Automation & Diagnostics heading must exist');
  assert(html.includes('id="nav-group-settings"'), 'Preferences / Settings group must exist');
});

// 6. Clinic AI Control Polish & Declutter
test('Clinic AI Control uses clean vector SVGs instead of raw informal emojis', () => {
  const paSection = html.substring(html.indexOf('id="section-pa"'), html.indexOf('<!-- VIEW 9: SUPER ADMIN AUDIT LOG -->'));
  assert(!paSection.includes('🤖'), 'Raw robot emoji must be replaced with vector SVG');
  assert(!paSection.includes('🛡️'), 'Raw shield emoji must be replaced with vector SVG');
  assert(!paSection.includes('📱'), 'Raw mobile emoji must be replaced with vector SVG');
});

test('Clinic AI Control has streamlined telemetry cards and guardrails', () => {
  assert(html.includes('id="paActiveStatusBadge"'), 'paActiveStatusBadge must exist');
  assert(html.includes('AI Receptionist Active'), 'Must display AI Receptionist Active');
  assert(html.includes('Gemini 2.5 Flash'), 'Primary AI Model telemetry card must exist');
  assert(html.includes('Anti-Prompt Injection'), 'Anti-Prompt Injection card must exist');
  assert(html.includes('System Prompt Shield'), 'System Prompt Shield card must exist');
  assert(html.includes('Prescription Safety Shield'), 'Prescription Safety Shield card must exist');
});

// 7. Dynamic Role UI and Skeleton Reveal Logic
test('applyRoleUI function reveals content and hides skeletons cleanly', () => {
  assert(html.includes("if (navSkeleton) navSkeleton.classList.add('hidden')"), 'Must hide nav skeleton on role apply');
  assert(html.includes("if (navEl) navEl.classList.remove('hidden')"), 'Must reveal real nav on role apply');
  assert(html.includes("if (greetingSkeleton) greetingSkeleton.classList.add('hidden')"), 'Must hide greeting skeleton on role apply');
  assert(html.includes("if (greetingContent) greetingContent.classList.remove('hidden')"), 'Must reveal greeting content on role apply');
  assert(html.includes("if (headerUserSkeleton) headerUserSkeleton.classList.add('hidden')"), 'Must hide header user skeleton on role apply');
  assert(html.includes("if (headerUserContent) headerUserContent.classList.remove('hidden')"), 'Must reveal header user content on role apply');
});

test('updateNavGroupVisibility dynamically hides empty sidebar groups', () => {
  assert(html.includes('function updateNavGroupVisibility()'), 'updateNavGroupVisibility helper must exist');
  assert(html.includes("id: 'nav-group-team'"), 'Group helper must manage team group');
  assert(html.includes("id: 'nav-group-diagnostics'"), 'Group helper must manage diagnostics group');
});

console.log(`\n========================================`);
console.log(`Results: ${passed} PASSED, 0 FAILED`);
console.log(`🎉 ALL APPLE HIG & SKELETON VERIFICATIONS PASSED 100%!`);
