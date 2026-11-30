// Isolated Local Ephemeral Server for Playwright & Integration Tests
// Strictly runs in-memory with zero Supabase network calls or production patient records.
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SECRET_KEY = '';
process.env.SUPABASE_PUBLISHABLE_KEY = '';
process.env.DR_SAQIB_SUPABASE_URL = '';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'local_playwright_session_secret_hex_1234567890';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdminTest#2026!';
process.env.DR_SAQIB_PASSWORD = process.env.DR_SAQIB_PASSWORD || 'DrSaqibTestPass#2026!';

const PORT = Number(process.env.PLAYWRIGHT_TEST_PORT || 4199);
const app = require('../bot_server');

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`Isolated Playwright test server running on http://127.0.0.1:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
