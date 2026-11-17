require('dotenv').config();
const localtunnel = require('localtunnel');

let currentTunnel = null;
let isReconnecting = false;

async function syncEvolutionWebhook(tunnelUrl) {
  try {
    const res = await fetch('http://169.58.70.197:8090/webhook/set/consultants_clinic', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': process.env.EVOLUTION_APIKEY || ''
      },
      body: JSON.stringify({
        webhook: {
          enabled: true,
          url: `${tunnelUrl}/webhook`,
          webhookByEvents: false,
          events: ['MESSAGES_UPSERT']
        }
      })
    });
    if (res.ok) {
      console.log(`✅ [EVOLUTION SYNCED]: Webhook set to ${tunnelUrl}/webhook`);
    } else {
      console.warn(`⚠️ [EVOLUTION WARN]: Status ${res.status}`);
    }
  } catch (e) {
    console.error('⚠️ Could not sync Evolution webhook:', e.message);
  }
}

async function startTunnel() {
  if (isReconnecting) return;
  isReconnecting = true;

  try {
    if (currentTunnel) {
      try { currentTunnel.close(); } catch (_) {}
      currentTunnel = null;
    }

    console.log('🔄 Establishing localtunnel connection...');
    currentTunnel = await localtunnel({ port: 3000 });
    console.log(`🌐 [TUNNEL ONLINE]: ${currentTunnel.url}`);

    await syncEvolutionWebhook(currentTunnel.url);

    currentTunnel.on('close', () => {
      console.log('⚠️ Tunnel closed. Reconnecting in 3 seconds...');
      isReconnecting = false;
      setTimeout(startTunnel, 3000);
    });

    currentTunnel.on('error', (err) => {
      console.error('⚠️ Tunnel error:', err.message);
      isReconnecting = false;
      setTimeout(startTunnel, 3000);
    });

  } catch (err) {
    console.error('⚠️ Tunnel connection error, retrying in 5 seconds:', err.message);
    isReconnecting = false;
    setTimeout(startTunnel, 5000);
  } finally {
    isReconnecting = false;
  }
}

// Active Health-check Heartbeat: Pings tunnel every 25 seconds
// 1. Keeps the tunnel alive on loca.lt servers so it never idles out
// 2. If it detects 503 or dead socket, it automatically restarts and resyncs Evolution
setInterval(async () => {
  if (!currentTunnel || !currentTunnel.url || isReconnecting) return;

  try {
    const res = await fetch(currentTunnel.url, {
      headers: { 'bypass-tunnel-reminder': '1' },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) {
      console.log(`⚠️ Health-check failed (Status ${res.status}). Restarting tunnel...`);
      startTunnel();
    }
  } catch (err) {
    console.log(`⚠️ Health-check ping error (${err.message}). Restarting tunnel...`);
    startTunnel();
  }
}, 25000);

startTunnel();
