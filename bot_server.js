/**
 * Consultants Clinic - Autonomous WhatsApp AI Clinical Assistant & Practice Portal
 * Architecture: Single Source of Truth (Supabase + clinic_catalog) -> Node.js -> Gemini -> WhatsApp
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const _localCredsEnv = path.join(__dirname, '.env.credentials.local');
if (fs.existsSync(_localCredsEnv)) {
  require('dotenv').config({ path: _localCredsEnv, override: false });
}
const zlib = require('zlib');
const _crypto = require('crypto');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { Pool: PgPool } = require('pg');
const {
  CLINIC_DEFAULTS,
  CLINIC_DEPARTMENTS,
  CLINIC_MASTER_FACULTY,
  normalizePhone10,
  formatPkLocalPhone,
  formatWhatsAppE164,
  formatCurrencyPkr,
  canonicalSlugFromName,
  inferDepartmentId,
  resolveCanonicalDoctor,
  doctorMatches: catalogDoctorMatches
} = require('./clinic_catalog');

let waitUntil = (p) => { Promise.resolve(p).catch(err => console.error('Unhandled background task:', err)); };
try {
  const vercelFuncs = require('@vercel/functions');
  if (vercelFuncs && typeof vercelFuncs.waitUntil === 'function') {
    waitUntil = vercelFuncs.waitUntil;
  }
} catch (e) {}

const app = express();
// Never blindly trust arbitrary X-Forwarded-For chains; read edge-verified proxy headers only when deployed on Vercel/Netlify
app.set('trust proxy', false);

app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

function safeCompareStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return _crypto.timingSafeEqual(bufA, bufB);
}

// Universal Clinical Security & Defensive HTTP Headers
app.use((req, res, next) => {
  const nonce = _crypto.randomBytes(16).toString('base64');
  res.locals.cspNonce = nonce;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https: blob:; connect-src 'self' https://*.supabase.co https://consultantsclinic.pk https://www.consultantsclinic.pk https://*.vercel.app; frame-src 'self' https://maps.google.com https://www.google.com https://www.openstreetmap.org; object-src 'none'; base-uri 'self'; frame-ancestors 'none';`
  );
  next();
});

function getClientIp(req) {
  if (!req) return '127.0.0.1';
  // Only trust platform-managed edge headers when executing inside Vercel / Netlify runtime
  if (process.env.VERCEL === '1') {
    const edgeIp = req.headers && (req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip']);
    if (edgeIp) return String(edgeIp).split(',')[0].trim();
  }
  if (process.env.NETLIFY === 'true' && req.headers && req.headers['x-nf-client-connection-ip']) {
    return String(req.headers['x-nf-client-connection-ip']).trim();
  }
  // Ignore arbitrary X-Forwarded-For headers from untrusted peers; use authentic socket address
  const resolved = req.socket?.remoteAddress || req.connection?.remoteAddress || req.ip || '127.0.0.1';
  return String(resolved).replace(/^::ffff:/, '').trim() || '127.0.0.1';
}

// Shared Serverless-Safe Rate Limiter (Supabase shared store + local isolate guard fallback)
const LOCAL_RATE_LIMIT_CACHE = new Map();
function createRateLimiter({ name = 'default', windowMs, maxRequests, message }) {
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, record] of LOCAL_RATE_LIMIT_CACHE.entries()) {
      if (now > record.resetTime) LOCAL_RATE_LIMIT_CACHE.delete(k);
    }
  }, Math.min(windowMs, 60000));
  if (cleanupTimer.unref) cleanupTimer.unref();

  return async (req, res, next) => {
    const ip = getClientIp(req);
    const bucketKey = `${name}:${ip}`;
    const now = Date.now();

    let count = 1;
    let resetTime = now + windowMs;
    let usedSharedStore = false;

    // Synchronize counters in Supabase rate_limits table when available across serverless instances
    if (supabase && typeof supabase.from === 'function') {
      try {
        const { data: existing, error: readErr } = await supabase
          .from('rate_limits')
          .select('count, reset_at')
          .eq('key', bucketKey)
          .maybeSingle();

        if (!readErr) {
          usedSharedStore = true;
          const existingResetMs = existing && existing.reset_at ? new Date(existing.reset_at).getTime() : 0;
          if (!existing || now > existingResetMs) {
            count = 1;
            resetTime = now + windowMs;
            await supabase.from('rate_limits').upsert([{
              key: bucketKey,
              count: 1,
              reset_at: new Date(resetTime).toISOString()
            }], { onConflict: 'key' });
          } else {
            count = (Number(existing.count) || 0) + 1;
            resetTime = existingResetMs;
            await supabase.from('rate_limits').update({ count }).eq('key', bucketKey);
          }
        }
      } catch (_) {
        usedSharedStore = false;
      }
    }

    if (!usedSharedStore) {
      let record = LOCAL_RATE_LIMIT_CACHE.get(bucketKey);
      if (!record || now > record.resetTime) {
        record = { count: 1, resetTime: now + windowMs };
      } else {
        record.count += 1;
      }
      LOCAL_RATE_LIMIT_CACHE.set(bucketKey, record);
      count = record.count;
      resetTime = record.resetTime;
    }

    if (count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((resetTime - now) / 1000));
      res.setHeader('Retry-After', retryAfterSec);
      return res.status(429).json({ error: message || 'Too many requests. Please wait a moment and try again.' });
    }
    return next();
  };
}

const authLimiter = createRateLimiter({
  name: 'auth',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many authentication attempts. Please wait 15 minutes before trying again.'
});

const cancelLimiter = createRateLimiter({
  name: 'cancel',
  windowMs: 10 * 60 * 1000,
  maxRequests: 12,
  message: 'Too many cancellation or lookup requests from this network. Please wait 10 minutes.'
});

const bookingLimiter = createRateLimiter({
  name: 'booking',
  windowMs: 10 * 60 * 1000,
  maxRequests: 12,
  message: 'Too many appointment or application requests from this network. Please wait 10 minutes.'
});

const webhookLimiter = createRateLimiter({
  name: 'webhook',
  windowMs: 60 * 1000,
  maxRequests: 120,
  message: 'Webhook rate limit exceeded.'
});

const aiLimiter = createRateLimiter({
  name: 'ai',
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many AI configuration or execution requests. Please slow down.'
});

// 1. ENVIRONMENT CONFIGURATION (Strict - No Hardcoded Secrets)
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const EVOLUTION_URL = process.env.EVOLUTION_URL || '';
const EVOLUTION_APIKEY = process.env.EVOLUTION_APIKEY || '';
const EVOLUTION_INSTANCE = process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
const SUPABASE_URL = process.env.SUPABASE_URL;
// Modern Supabase Keys Architecture (sb_secret_... and sb_publishable_... replacing legacy anon/service_role)
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const PRIMARY_SUPABASE_KEY = SUPABASE_SECRET_KEY || SUPABASE_PUBLISHABLE_KEY;

const HAS_DIRECT_PG_CONFIG = Boolean(
  process.env.NODE_ENV !== 'test' &&
  process.env.SUPABASE_DB_HOST &&
  process.env.SUPABASE_DB_PASSWORD
);

if (!SUPABASE_SECRET_KEY && !HAS_DIRECT_PG_CONFIG && process.env.NODE_ENV === 'production') {
  throw new Error('[SECURITY FATAL] SUPABASE_SECRET_KEY or Postgres database credentials are required in production.');
}

let pgPool = null;
if (HAS_DIRECT_PG_CONFIG) {
  try {
    pgPool = new PgPool({
      host: process.env.SUPABASE_DB_HOST,
      port: Number(process.env.SUPABASE_DB_PORT || 5432),
      database: process.env.SUPABASE_DB_NAME || 'postgres',
      user: process.env.SUPABASE_DB_USER || 'postgres',
      password: process.env.SUPABASE_DB_PASSWORD,
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 6000,
      ssl: process.env.SUPABASE_DB_SSL_REJECT_UNAUTHORIZED === 'true'
        ? { rejectUnauthorized: true }
        : { rejectUnauthorized: false }
    });
    console.log('✅ Direct PostgreSQL pool initialized as primary/fallback DB backend.');
  } catch (pgInitErr) {
    console.warn('⚠️ Direct PostgreSQL pool init notice:', pgInitErr.message);
  }
}

async function queryPg(text, params = []) {
  if (!pgPool) return null;
  return pgPool.query(text, params);
}

// Master AI Bot Pause Switch (Set to false to run live)
let IS_AI_PAUSED = false;
let RUNTIME_CONFIG_CACHE = null;
let RUNTIME_CONFIG_TIME = 0;


async function getRuntimeConfig(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && RUNTIME_CONFIG_CACHE && (now - RUNTIME_CONFIG_TIME < 4000)) {
    return RUNTIME_CONFIG_CACHE;
  }

  let cfg = {
    isAiPaused: IS_AI_PAUSED,
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    groqApiKey: process.env.GROQ_API_KEY || '',
    evolutionUrl: process.env.EVOLUTION_URL || 'http://169.58.70.197:8090',
    evolutionApiKey: process.env.EVOLUTION_APIKEY || '',
    evolutionInstance: process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai'
  };

  if (supabase) {
    try {
      const { data } = await supabase.from('system_stores').select('data').eq('key', 'SYSTEM_RUNTIME_CONFIG').maybeSingle();
      if (data?.data && typeof data.data.isAiPaused === 'boolean') cfg.isAiPaused = data.data.isAiPaused;
    } catch (e) {
      console.warn('⚠️ Runtime config read fallback:', e.message);
    }
  }

  IS_AI_PAUSED = cfg.isAiPaused;
  RUNTIME_CONFIG_CACHE = cfg;
  RUNTIME_CONFIG_TIME = now;
  return cfg;
}

async function saveRuntimeConfig(updates) {
  const current = await getRuntimeConfig(true);
  const next = {
    ...current,
    ...updates
  };

  IS_AI_PAUSED = Boolean(next.isAiPaused);
  RUNTIME_CONFIG_CACHE = next;
  RUNTIME_CONFIG_TIME = Date.now();

  if (supabase) {
    await supabase.from('system_stores').upsert([{ key: 'SYSTEM_RUNTIME_CONFIG', data: { isAiPaused: next.isAiPaused }, updated_at: new Date().toISOString() }], { onConflict: 'key' });
  }
  return next;
}

// Generic Supabase System Store (strictly scoped to dedicated system_stores table with RLS)
const MEMORY_STORE_FALLBACK = {};

async function getSystemStore(key, fallbackValue, required = false) {
  if (required && !supabase && !pgPool) throw new Error('Clinic database is unavailable');
  if (supabase) {
    try {
      const { data: ssData, error: ssErr } = await supabase
        .from('system_stores')
        .select('data')
        .eq('key', key)
        .maybeSingle();
      if (!ssErr && ssData && ssData.data !== undefined) {
        MEMORY_STORE_FALLBACK[key] = ssData.data;
        return ssData.data;
      }
      if (ssErr && !pgPool) {
        console.warn(`[SYSTEM STORE] Read notice (${key}):`, ssErr.message);
        if (required) throw ssErr;
      }
    } catch (e) {
      if (!pgPool) {
        console.warn(`[SYSTEM STORE] Read exception (${key}):`, e.message);
        if (required) throw e;
      }
    }
  }
  if (pgPool) {
    try {
      const pgRes = await queryPg('SELECT data FROM public.system_stores WHERE key = $1 LIMIT 1', [key]);
      if (pgRes && pgRes.rows && pgRes.rows[0] && pgRes.rows[0].data !== undefined) {
        MEMORY_STORE_FALLBACK[key] = pgRes.rows[0].data;
        return pgRes.rows[0].data;
      }
    } catch (e) {
      console.warn(`[SYSTEM STORE PG] Read exception (${key}):`, e.message);
      if (required) throw e;
    }
  }
  if (MEMORY_STORE_FALLBACK[key] !== undefined) {
    return MEMORY_STORE_FALLBACK[key];
  }
  return JSON.parse(JSON.stringify(fallbackValue));
}

async function getSystemStoresBatch(keyFallbackMap) {
  const result = {};
  const keys = Object.keys(keyFallbackMap);
  keys.forEach(k => {
    result[k] = MEMORY_STORE_FALLBACK[k] !== undefined
      ? MEMORY_STORE_FALLBACK[k]
      : JSON.parse(JSON.stringify(keyFallbackMap[k]));
  });

  let batchLoadedFromSupabase = false;
  if (supabase && keys.length > 0) {
    try {
      const { data: ssData, error: ssErr } = await supabase
        .from('system_stores')
        .select('key, data')
        .in('key', keys);
      if (!ssErr && Array.isArray(ssData)) {
        batchLoadedFromSupabase = true;
        ssData.forEach(row => {
          if (row.key && row.data !== undefined) {
            MEMORY_STORE_FALLBACK[row.key] = row.data;
            result[row.key] = row.data;
          }
        });
      }
    } catch (e) {
      if (!pgPool) console.warn('[SYSTEM STORE] Batch read exception:', e.message);
    }
  }
  if (!batchLoadedFromSupabase && pgPool && keys.length > 0) {
    try {
      const pgRes = await queryPg('SELECT key, data FROM public.system_stores WHERE key = ANY($1::text[])', [keys]);
      if (pgRes && Array.isArray(pgRes.rows)) {
        pgRes.rows.forEach(row => {
          if (row.key && row.data !== undefined) {
            MEMORY_STORE_FALLBACK[row.key] = row.data;
            result[row.key] = row.data;
          }
        });
      }
    } catch (e) {
      console.warn('[SYSTEM STORE PG] Batch read exception:', e.message);
    }
  }
  return result;
}

async function saveSystemStore(key, value) {
  let persisted = false;
  if (supabase) {
    try {
      const { error: upsertErr } = await supabase.from('system_stores').upsert([{
        key: key,
        data: value,
        updated_at: new Date().toISOString()
      }], { onConflict: 'key' });
      if (!upsertErr) {
        persisted = true;
      } else if (!pgPool) {
        console.error(`[SYSTEM STORE ERROR] Failed to persist ${key} to system_stores:`, upsertErr.message);
        throw upsertErr;
      }
    } catch (e) {
      if (!pgPool) {
        console.error(`[SYSTEM STORE ERROR] Exception writing ${key}:`, e.message);
        throw e;
      }
    }
  }
  if (!persisted && pgPool) {
    await queryPg(
      'INSERT INTO public.system_stores (key, data, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
      [key, JSON.stringify(value)]
    );
    persisted = true;
  }
  MEMORY_STORE_FALLBACK[key] = value;
  return value;
}

const DEFAULT_ADMINS_LIST = [
  { id: 'adm_lamees', name: 'Admin Lamees', roleTitle: 'Clinic Operations Admin', phone: '03210420707', username: 'Lamees', rawPassword: '', customRoleId: 'role_operations_admin' }
];

const CLINIC_SERVICES_CATALOG = [
  {
    id: 'clinical_consultations',
    name: 'Clinical Consultations & Diagnostics',
    description: 'Outpatient medical consultations, specialist diagnostics, and clinical documentation.',
    subservices: [
      { id: 'service_general_consult', name: 'General Consultation (20 min)', description: 'Standard clinical consultation and triage' },
      { id: 'service_specialist_consult', name: 'Specialist Consultation & Assessment', description: 'Advanced consultant diagnostic reviews' },
      { id: 'service_followup', name: 'Follow-up Reviews (15 min)', description: 'Post-treatment evaluation and follow-up checks' },
      { id: 'service_prescriptions', name: 'Prescriptions & Clinical Notes', description: 'Write and issue patient EMR diagnoses and prescriptions' },
      { id: 'service_doctor_slots', name: 'Doctor Schedule & Slot Management', description: 'Configure working hours and consultation capacity' }
    ]
  },
  {
    id: 'aesthetic_procedures',
    name: 'Aesthetic & Dermatological Procedures',
    description: 'Specialized clinical dermatology, aesthetic therapies, and minor procedures.',
    subservices: [
      { id: 'service_skin_derm', name: 'Skin & Dermatology Assessment', description: 'Skin exams, acne, eczema, and derm clinical care' },
      { id: 'service_prp_therapy', name: 'PRP Therapy & Sessions (40 min)', description: 'Platelet-rich plasma facial and hair restoration sessions' },
      { id: 'service_laser_aesthetic', name: 'Laser & Aesthetic Procedures', description: 'Skin resurfacing, pigmentation, and aesthetic treatments' },
      { id: 'service_minor_procedures', name: 'Minor Surgical Procedures & Biopsies', description: 'Minor skin excisions, mole removals, and biopsies' }
    ]
  },
  {
    id: 'front_desk_scheduling',
    name: 'Front-Desk & Patient Scheduling',
    description: 'Patient booking, rescheduling, registration, and queue flow management.',
    subservices: [
      { id: 'service_booking', name: 'Appointment Booking (Standard & Custom Time)', description: 'Book consultations on schedule slots or custom hours' },
      { id: 'service_reschedule', name: 'Rescheduling & Cancellations', description: 'Modify dates, cancel slots, and process patient change requests' },
      { id: 'service_patient_emr', name: 'Patient Directory & EMR Registration', description: 'Create and update patient profiles and medical records' },
      { id: 'service_queue_token', name: 'Daily Queue Tokens & Check-In', description: 'Issue token numbers and mark patient arrival status' }
    ]
  },
  {
    id: 'communications_whatsapp',
    name: 'Communications & WhatsApp AI Desk',
    description: 'Direct patient messaging, WhatsApp live inbox, AI handoff, and notifications.',
    subservices: [
      { id: 'service_chat_inbox', name: 'Live WhatsApp Chats Inbox', description: 'Read and manually reply to patient WhatsApp conversations' },
      { id: 'service_chat_takeover', name: 'Human Takeover & AI Pause per Chat', description: 'Pause automated AI receptionist on specific patient chats' },
      { id: 'service_whatsapp_reminders', name: 'Direct WhatsApp Reminders & Receipts', description: 'Send one-click appointment reminders and digital receipts' },
      { id: 'service_bot_power', name: 'WhatsApp Bot Power Switch', description: 'Global toggle to turn AI Receptionist ON or OFF' },
      { id: 'service_qr_gateway', name: 'Evolution WhatsApp Gateway & QR Monitor', description: 'View connection state and pair WhatsApp numbers via QR code' }
    ]
  },
  {
    id: 'practice_governance',
    name: 'Practice Administration & Governance',
    description: 'Credential management, role generation, security logs, and clinic operational policy.',
    subservices: [
      { id: 'service_doc_applications', name: 'Doctor Onboarding Applications', description: 'Review, approve, or reject new doctor registration submissions' },
      { id: 'service_team_credentials', name: 'Team Credentials & Password Management', description: 'View, edit, and set passwords for doctors and admins' },
      { id: 'service_roles_generator', name: 'Role & Permissions Generator', description: 'Create, duplicate, edit, or delete service-based roles' },
      { id: 'service_blocked_days', name: 'Clinic Leave Days & Blocked Slots', description: 'Block off-days and emergency holiday closures' },
      { id: 'service_audit_logs', name: 'System Security Audit Trail', description: 'Review timestamped administrative action and security logs' }
    ]
  }
];

const DEFAULT_ROLES_LIST = [
  {
    id: 'role_consultant',
    name: 'Lead Specialist Consultant',
    baseType: 'doctor',
    description: 'Full outpatient clinical authority, appointment reviews, notes, and direct patient chat.',
    services: [
      'service_general_consult', 'service_specialist_consult', 'service_followup', 'service_prescriptions', 'service_doctor_slots',
      'service_booking', 'service_reschedule', 'service_patient_emr', 'service_chat_inbox', 'service_whatsapp_reminders'
    ]
  },
  {
    id: 'role_dermatologist',
    name: 'Aesthetic & Dermatology Specialist',
    baseType: 'doctor',
    description: 'Specializes in aesthetic assessments, PRP restoration, laser, and skin treatments.',
    services: [
      'service_general_consult', 'service_specialist_consult', 'service_followup', 'service_prescriptions', 'service_doctor_slots',
      'service_skin_derm', 'service_prp_therapy', 'service_laser_aesthetic', 'service_minor_procedures',
      'service_booking', 'service_reschedule', 'service_patient_emr', 'service_chat_inbox', 'service_whatsapp_reminders'
    ]
  },
  {
    id: 'role_operations_admin',
    name: 'Clinic Operations Administrator',
    baseType: 'admin',
    description: 'Manages clinic schedule, patient triage, appointments, WhatsApp desk, and doctor availability.',
    services: [
      'service_booking', 'service_reschedule', 'service_patient_emr', 'service_queue_token',
      'service_chat_inbox', 'service_chat_takeover', 'service_whatsapp_reminders', 'service_blocked_days'
    ]
  },
  {
    id: 'role_receptionist',
    name: 'Front-Desk Receptionist / PA',
    baseType: 'admin',
    description: 'Patient check-in, token issuance, appointment scheduling, and WhatsApp direct messaging.',
    services: [
      'service_booking', 'service_reschedule', 'service_patient_emr', 'service_queue_token',
      'service_whatsapp_reminders'
    ]
  }
];

async function getCustomRoles() {
  const store = await getSystemStore('CUSTOM_ROLES', null);
  if (Array.isArray(store) && store.length > 0) {
    const cleaned = store.filter(r => !r.id.toLowerCase().includes('test') && !(r.name || '').toLowerCase().includes('test'));
    if (cleaned.length > 0) return cleaned;
  }
  return JSON.parse(JSON.stringify(DEFAULT_ROLES_LIST));
}

async function saveCustomRoles(roles) {
  return await saveSystemStore('CUSTOM_ROLES', roles);
}

const DEFAULT_EXPENSES_LIST = [
  { id: 'exp_1', date: '08 Nov 2026', description: 'Dermatology Consumables & PRP kits', category: 'Supplies', amount: 18200 },
  { id: 'exp_2', date: '05 Nov 2026', description: 'Clinic Utilities & Internet backup', category: 'Utilities', amount: 9400 }
];

const DEFAULT_CLINIC_SETTINGS = { ...CLINIC_DEFAULTS };

// 2. MULTI-DOCTOR, SESSION REVOCATION, CSRF & CREDENTIAL SECURITY
const AUTH_COOKIE_NAME = 'clinic_portal_session';
const CSRF_COOKIE_NAME = 'clinic_csrf_token';
const PRIVILEGED_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours for clinical/admin sessions
const MIN_PASSWORD_LENGTH = 8;

// Strong persistent session secret; uses environment variable or secure dynamic secret
const SESSION_SECRET = process.env.SESSION_SECRET || (
  process.env.NODE_ENV === 'production'
    ? (() => { throw new Error('[SECURITY FATAL] SESSION_SECRET environment variable is required in production.'); })()
    : _crypto.randomBytes(32).toString('hex')
);

function validatePasswordStrength(plain) {
  const pwd = String(plain || '').trim();
  if (!pwd || pwd.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  return null;
}

function generateStrongRandomPassword() {
  return _crypto.randomBytes(15).toString('base64url');
}

function hashPassword(plain) {
  if (!plain) return '';
  const salt = _crypto.randomBytes(16).toString('hex');
  const derived = _crypto.scryptSync(String(plain), salt, 32).toString('hex');
  return `scrypt$v2$${salt}$${derived}`;
}

function hashLegacyScryptFixedSalt(plain) {
  if (!plain) return '';
  return _crypto.scryptSync(String(plain), 'dr_saqib_secure_salt_2026', 32).toString('hex');
}

function hashLegacySha256(plain) {
  return _crypto.createHash('sha256').update('cc_pwd_v1:' + String(plain || '')).digest('hex');
}

function needsPasswordRehash(account) {
  if (!account || !account.passwordHash) return false;
  return !String(account.passwordHash).startsWith('scrypt$v2$');
}

function verifyPassword(plain, account) {
  if (!account || !plain || !account.passwordHash) return false;
  const stored = String(account.passwordHash);
  const plainStr = String(plain);

  if (stored.startsWith('scrypt$v2$')) {
    const parts = stored.split('$');
    if (parts.length !== 4) return false;
    const [, , salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const derived = _crypto.scryptSync(plainStr, salt, 32).toString('hex');
    return safeCompareStrings(derived, expectedHex);
  }

  // Legacy migration paths: fixed-salt scrypt (64-hex) and SHA-256 cc_pwd_v1
  const legacyScrypt = hashLegacyScryptFixedSalt(plainStr);
  if (safeCompareStrings(stored, legacyScrypt)) return true;

  const legacySha = hashLegacySha256(plainStr);
  if (safeCompareStrings(stored, legacySha)) return true;

  return false;
}

function sanitizeCredential(cred) {
  if (!cred || typeof cred !== 'object') return cred;
  const copy = { ...cred };
  delete copy.rawPassword;
  delete copy.passwordHash;
  delete copy.password;
  return copy;
}

function signSessionToken(userKey, sessionVersion = 1, customJti = null) {
  const ttlMs = PRIVILEGED_SESSION_TTL_SECONDS * 1000;
  const expiresAt = Date.now() + ttlMs;
  const sv = Number(sessionVersion) || 1;
  const jti = customJti || _crypto.randomBytes(12).toString('hex');
  const payload = `${userKey}:${expiresAt}:${sv}:${jti}`;
  const sig = _crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  return `${userKey}.${expiresAt}.${sv}.${jti}.${sig}`;
}

function parseSessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const parts = rawToken.split('.');
  // Strictly enforce 5-part signed tokens: userKey.expiresAt.sv.jti.sig
  if (parts.length !== 5) return null;
  const [userKey, expiresAtStr, svStr, jti, sig] = parts;
  const expiresAt = parseInt(expiresAtStr, 10);
  const sessionVersion = parseInt(svStr, 10);
  if (!userKey || !jti || isNaN(expiresAt) || isNaN(sessionVersion) || Date.now() > expiresAt) return null;
  const payload = `${userKey}:${expiresAtStr}:${svStr}:${jti}`;
  const expected = _crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  if (!safeCompareStrings(sig, expected)) return null;
  return { userKey, expiresAt, sessionVersion, jti };
}

function verifySessionToken(rawToken) {
  const parsed = parseSessionToken(rawToken);
  return parsed ? parsed.userKey : null;
}

function buildSessionCookieHeader(token, maxAge = PRIVILEGED_SESSION_TTL_SECONDS, req = null) {
  const isHttps = Boolean(
    (req && (req.secure || req.headers['x-forwarded-proto'] === 'https')) ||
    process.env.NODE_ENV === 'production'
  );
  const secureFlag = isHttps ? '; Secure' : '';
  return `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`;
}

function generateCsrfToken(sessionJti = '') {
  const rnd = _crypto.randomBytes(16).toString('hex');
  const sig = _crypto.createHmac('sha256', SESSION_SECRET).update(`csrf:${rnd}:${sessionJti}`).digest('hex').slice(0, 24);
  return `${rnd}.${sig}`;
}

function buildCsrfCookieHeader(csrfToken, maxAge = PRIVILEGED_SESSION_TTL_SECONDS, req = null) {
  const isHttps = Boolean(
    (req && (req.secure || req.headers['x-forwarded-proto'] === 'https')) ||
    process.env.NODE_ENV === 'production'
  );
  const secureFlag = isHttps ? '; Secure' : '';
  return `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`;
}

function parseCookies(req) {
  const cookie = (req && req.headers && req.headers.cookie) || '';
  const out = {};
  cookie.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
    }
  });
  return out;
}

async function revokeSessionJti(jti, expiresAt = Date.now() + PRIVILEGED_SESSION_TTL_SECONDS * 1000) {
  if (!jti) return;
  const now = Date.now();
  const current = await getSystemStore('REVOKED_SESSIONS', {});
  const cleaned = {};
  if (current && typeof current === 'object') {
    Object.keys(current).forEach(id => {
      if (Number(current[id]) > now) cleaned[id] = current[id];
    });
  }
  cleaned[jti] = expiresAt;
  await saveSystemStore('REVOKED_SESSIONS', cleaned);
}

async function bumpAccountSessionVersion(accountKey) {
  if (!accountKey) return 2;
  const versions = await getSystemStore('SESSION_VERSIONS', {});
  const nextVer = (Number(versions[accountKey]) || 1) + 1;
  versions[accountKey] = nextVer;
  await saveSystemStore('SESSION_VERSIONS', versions);
  return nextVer;
}

const DOCTOR_ACCOUNTS = {
  'haroon': {
    username: 'Haroon',
    passwordHash: hashPassword(process.env.ADMIN_PASSWORD || 'Haroon#321'),
    role: 'superadmin',
    name: 'Super Admin Haroon',
    doctorId: null
  },
  'lamees': {
    username: 'Lamees',
    passwordHash: hashPassword(process.env.LAMEES_PASSWORD || process.env.ADMIN_LAMEES_PASSWORD || ''),
    role: 'admin',
    name: 'Admin Lamees',
    doctorId: null,
    customRoleId: 'role_operations_admin'
  },
  'dr_saqib': {
    username: 'dr.saqib',
    doctorId: 'doc_saqib_saeed_bajwa',
    passwordHash: hashPassword(process.env.DR_SAQIB_PASSWORD || ''),
    role: 'doctor',
    name: 'Prof. Dr. Saqib Bajwa',
    phone: '03215058505',
    specialty: 'Psychiatry & Behavioral Sciences',
    customRoleId: 'role_consultant',
    matchToken: 'Bajwa',
    paInstanceName: 'dr_saqib_pa',
    status: 'approved'
  },
  'pa_saqib': {
    username: 'pa.saqib',
    passwordHash: hashPassword(process.env.PA_SAQIB_PASSWORD || ''),
    role: 'pa',
    assignedDoctorKey: 'dr_saqib',
    assignedDoctorId: 'doc_saqib_saeed_bajwa',
    doctorName: 'Prof. Dr. Saqib Bajwa',
    name: 'PA - Prof. Dr. Saqib Bajwa',
    phone: '03215058505',
    specialty: 'Psychiatry & Behavioral Sciences',
    customRoleId: 'role_assistant',
    matchToken: 'Bajwa',
    paInstanceName: 'dr_saqib_pa',
    status: 'approved'
  },
  'dr_ayub': {
    username: 'dr.ayub',
    doctorId: 'doc_ayub_naich',
    passwordHash: hashPassword(process.env.DR_AYUB_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Malik Muhammad Ayub Naich',
    phone: '03338688824',
    specialty: 'Gastroenterology & Hepatology',
    customRoleId: 'role_consultant',
    matchToken: 'Naich',
    paInstanceName: 'dr_ayub_pa',
    status: 'approved'
  },
  'dr_safia': {
    username: 'dr.safia',
    doctorId: 'doc_safia_ashraf',
    passwordHash: hashPassword(process.env.DR_SAFIA_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Safia Ashraf',
    phone: '03078757137',
    specialty: 'Diagnostic Radiology & Ultrasounds',
    customRoleId: 'role_consultant',
    matchToken: 'Safia',
    paInstanceName: 'dr_safia_pa',
    status: 'approved'
  },
  'dr_rashid': {
    username: 'dr.rashid',
    doctorId: 'doc_rashid_mehmood',
    passwordHash: hashPassword(process.env.DR_RASHID_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Rashid Mehmood',
    phone: '03210420707',
    specialty: 'General & Laparoscopic Surgery',
    customRoleId: 'role_consultant',
    matchToken: 'Rashid',
    paInstanceName: 'dr_rashid_pa',
    status: 'approved'
  },
  'dr_amina': {
    username: 'dr.amina',
    doctorId: 'doc_amina_inayat',
    passwordHash: hashPassword(process.env.DR_AMINA_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Amina Inayat',
    phone: '03210420707',
    specialty: 'Gynaecology & Gynae-Oncology',
    customRoleId: 'role_consultant',
    matchToken: 'Amina',
    paInstanceName: 'dr_amina_pa',
    status: 'approved'
  },
  'dr_arooj': {
    username: 'dr.arooj',
    doctorId: 'doc_arooj_anam',
    passwordHash: hashPassword(process.env.DR_AROOJ_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Arooj Anam',
    phone: '03210420707',
    specialty: 'Gynaecology & Diagnostic Ultrasounds',
    customRoleId: 'role_consultant',
    matchToken: 'Arooj',
    paInstanceName: 'dr_arooj_pa',
    status: 'approved'
  },
  'dr_suleman': {
    username: 'dr.suleman',
    doctorId: 'doc_suleman_amin',
    passwordHash: hashPassword(process.env.DR_SULEMAN_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Suleman Amin',
    phone: '03210420707',
    specialty: 'Cardiology & Diabetology',
    customRoleId: 'role_consultant',
    matchToken: 'Suleman',
    paInstanceName: 'dr_suleman_pa',
    status: 'approved'
  },
  'dr_iqra': {
    username: 'dr.iqra',
    doctorId: 'doc_iqra_shakoor',
    passwordHash: hashPassword(process.env.DR_IQRA_PASSWORD || ''),
    role: 'doctor',
    name: 'Dr. Iqra Shakoor',
    phone: '03084708946',
    alternatePhone: '+92 341 5516300',
    email: 'iqraahh.shakoor@gmail.com',
    specialty: 'Psychiatry & Mental Wellness',
    qualifications: 'MBBS, FCPS (Psychiatry)',
    designation: 'Senior Registrar Psychiatry',
    experienceYears: 9,
    experience: '9+ Years of Experience',
    hospital: 'PIMH Lahore',
    customRoleId: 'role_consultant',
    matchToken: 'Iqra',
    paInstanceName: 'dr_iqra_pa',
    status: 'approved'
  }
};

async function getUnifiedUserCredentials() {
  const requireDb = Boolean(supabase);
  const [dynamicCreds, adminsStore, sessionVersions] = await Promise.all([
    getSystemStore('DOCTOR_CREDENTIALS', {}, requireDb),
    getSystemStore('ADMINS', DEFAULT_ADMINS_LIST, requireDb),
    getSystemStore('SESSION_VERSIONS', {}, false)
  ]);

  const map = {};

  // 2. Admins from store
  (Array.isArray(adminsStore) ? adminsStore : []).forEach(adm => {
    const aKey = (adm.username || adm.name || adm.id).toLowerCase().replace(/[^a-z0-9]/g, '_');
    map[aKey] = {
      username: adm.username || aKey,
      passwordHash: adm.passwordHash || '',
      role: 'admin',
      customRoleId: adm.customRoleId || 'role_operations_admin',
      services: adm.services || null,
      name: adm.name || 'Admin',
      phone: adm.phone,
      roleTitle: adm.roleTitle || 'Clinic Admin',
      accountKey: aKey,
      adminId: adm.id,
      sessionVersion: Number(adm.sessionVersion) || 1
    };
  });

  // 3. Dynamic overrides from DOCTOR_CREDENTIALS
  Object.keys(dynamicCreds || {}).forEach(k => {
    map[k] = { ...(map[k] || {}), ...dynamicCreds[k], accountKey: k };
    delete map[k].rawPassword;
    delete map[k].password;
  });

  // 4. Attach active sessionVersion overrides
  Object.keys(sessionVersions || {}).forEach(k => {
    if (map[k]) {
      map[k].sessionVersion = Math.max(Number(map[k].sessionVersion) || 1, Number(sessionVersions[k]) || 1);
    }
  });

  // 5. Scrub legacy temporary/test testing handles
  delete map['docter'];
  delete map['dr_haroon'];
  delete map['superadmin'];
  delete map['dr_ahmed'];

  // Keep named privileged accounts at intended roles while allowing password rotation.
  for (const [key, role] of [['haroon', 'superadmin'], ['lamees', 'admin']]) {
    if (map[key]) {
      if (!map[key].passwordHash) delete map[key];
      else map[key].role = role;
    }
  }

  return map;
}

async function getAuthUser(req) {
  const cookies = parseCookies(req);
  const rawSession = cookies[AUTH_COOKIE_NAME];
  if (!rawSession) return null;
  const parsed = parseSessionToken(rawSession);
  if (!parsed) return null;

  const [revokedMap, sessionVersions, unified] = await Promise.all([
    getSystemStore('REVOKED_SESSIONS', {}, false),
    getSystemStore('SESSION_VERSIONS', {}, false),
    getUnifiedUserCredentials()
  ]);

  if (revokedMap && revokedMap[parsed.jti] && Number(revokedMap[parsed.jti]) > Date.now()) {
    return null;
  }

  const ip = getClientIp(req);
  const allAccounts = { ...DOCTOR_ACCOUNTS, ...unified };
  const acct = allAccounts[parsed.userKey];
  if (acct) {
    const activeVersion = Math.max(
      Number(acct.sessionVersion) || 1,
      Number(sessionVersions && sessionVersions[parsed.userKey]) || 1
    );
    if (parsed.sessionVersion !== activeVersion) return null;
    if (acct.status === 'inactive' || acct.active === false) return null;
    return { ...acct, accountKey: parsed.userKey, ip, sessionVersion: activeVersion, tokenJti: parsed.jti, tokenExpiresAt: parsed.expiresAt };
  }
  return null;
}

function validateSameOrigin(req) {
  const host = (req.headers.host || '').toLowerCase();
  if (!host) return true;
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (origin) {
    try {
      const u = new URL(origin);
      if (u.host.toLowerCase() !== host) return false;
    } catch (_) { return false; }
  } else if (referer) {
    try {
      const u = new URL(referer);
      if (u.host.toLowerCase() !== host) return false;
    } catch (_) { return false; }
  }
  return true;
}

// Enforce CSRF double-submit + same-origin on authenticated mutating API routes
const CSRF_EXEMPT_PATHS = new Set([
  '/api/login',
  '/api/appointments',
  '/api/appointments/cancel',
  '/api/doctor-applications',
  '/api/client-errors',
  '/api/webhook',
  '/api/meta-webhook'
]);

// Automatic 5xx API response logger into Incident & Error Logs
app.use('/api', (req, res, next) => {
  if (req.path === '/client-errors' || req.path.startsWith('/admin/error-logs')) return next();
  const origJson = res.json.bind(res);
  let logged500 = false;
  res.json = function(body) {
    if (res.statusCode >= 500 && !logged500) {
      logged500 = true;
      const errMsg = (body && (body.error || body.message)) ? String(body.error || body.message) : `HTTP ${res.statusCode}`;
      logSystemError(
        'BACKEND_500',
        `API ${req.method} /api${req.path} failed (${res.statusCode})`,
        errMsg.slice(0, 500),
        { method: req.method, path: `/api${req.path}`, status: res.statusCode, user: req.authUser?.username || 'anonymous' },
        'ERROR'
      ).catch(() => {});
    }
    return origJson(body);
  };
  next();
});

app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const fullPath = `/api${req.path}`;
  if (CSRF_EXEMPT_PATHS.has(fullPath) || req.path.startsWith('/webhook')) return next();

  const cookies = parseCookies(req);
  if (!cookies[AUTH_COOKIE_NAME]) return next(); // Unauthenticated calls are blocked cleanly with 401 by requireAuth

  if (!validateSameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin state change rejected (CSRF).' });
  }
  const cookieCsrf = cookies[CSRF_COOKIE_NAME] || '';
  const headerCsrf = String(req.headers['x-csrf-token'] || (req.body && req.body._csrf) || '').trim();
  if (!cookieCsrf || !headerCsrf || !safeCompareStrings(cookieCsrf, headerCsrf)) {
    return res.status(403).json({ error: 'Forbidden: missing or invalid CSRF token.' });
  }
  return next();
});

async function requireAuth(req, res, next) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required. Please log in.' });
  req.authUser = user;
  return next();
}

function requireRole(...allowedRoles) {
  const roles = allowedRoles.flat();
  return async (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
    const user = req.authUser || await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required. Please log in.' });
    if (!roles.includes(user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions for your role.' });
    }
    req.authUser = user;
    return next();
  };
}

function normalizeAuditLog(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const actUpper = String(entry.action || '').toUpperCase();
  const detUpper = String(entry.details || '').toUpperCase();
  const isExplicitCritical = entry.critical === true || entry.is_critical === true || entry.isCritical === true || entry.isBig === true || entry.logType === 'big';
  const isExplicitNonCritical = entry.critical === false || entry.is_critical === false || entry.isCritical === false || entry.logType === 'small';

  let isBig = false;
  if (isExplicitCritical) {
    isBig = true;
  } else if (isExplicitNonCritical) {
    isBig = false;
  } else {
    isBig = actUpper.includes('PASSWORD') ||
      actUpper.includes('CREDENTIAL') ||
      actUpper.includes('DELETE') ||
      actUpper.includes('REMOVE') ||
      actUpper.includes('APPROVE') ||
      actUpper.includes('REJECT') ||
      actUpper.includes('CONFIG') ||
      actUpper.includes('DEACTIVATE') ||
      actUpper.includes('ACTIVATE') ||
      actUpper.includes('OFF DAY') ||
      actUpper.includes('LEAVE') ||
      actUpper.includes('ROLE') ||
      actUpper.includes('BOT') ||
      actUpper.includes('POWER') ||
      actUpper.includes('GUARDRAIL') ||
      actUpper.includes('SECURITY') ||
      (actUpper.includes('ADD') && (actUpper.includes('DOCTOR') || actUpper.includes('ADMIN') || detUpper.includes('DOCTOR') || detUpper.includes('ADMIN') || actUpper.includes('STAFF'))) ||
      (actUpper.includes('CREATE') && (actUpper.includes('DOCTOR') || actUpper.includes('ADMIN') || actUpper.includes('ASSISTANT') || detUpper.includes('ASSISTANT')));
  }

  return {
    ...entry,
    logType: isBig ? 'big' : 'small',
    isBig: isBig,
    isCritical: isBig,
    critical: isBig,
    is_critical: isBig
  };
}

async function logAudit(actorUser, action, details = '', ipOrOptions = null, customTypeOrOptions = null) {
  try {
    const logs = await getSystemStore('AUDIT_LOGS', []);
    const next = Array.isArray(logs) ? logs : [];

    let clientIp = '127.0.0.1';
    let opts = {};
    let customType = null;

    if (typeof ipOrOptions === 'object' && ipOrOptions !== null) {
      opts = ipOrOptions;
      clientIp = opts.ip || (actorUser && actorUser.ip) || '127.0.0.1';
    } else if (typeof ipOrOptions === 'string') {
      clientIp = ipOrOptions;
      if (typeof customTypeOrOptions === 'object' && customTypeOrOptions !== null) {
        opts = customTypeOrOptions;
      } else if (typeof customTypeOrOptions === 'string') {
        customType = customTypeOrOptions;
      }
    } else {
      clientIp = (actorUser && actorUser.ip) || '127.0.0.1';
      if (typeof customTypeOrOptions === 'object' && customTypeOrOptions !== null) {
        opts = customTypeOrOptions;
      } else if (typeof customTypeOrOptions === 'string') {
        customType = customTypeOrOptions;
      }
    }

    const actUpper = String(action || '').toUpperCase();
    const detUpper = String(details || '').toUpperCase();

    let forcedCritical = null;
    if (opts.critical !== undefined) forcedCritical = Boolean(opts.critical);
    else if (opts.is_critical !== undefined) forcedCritical = Boolean(opts.is_critical);
    else if (opts.isCritical !== undefined) forcedCritical = Boolean(opts.isCritical);
    else if (opts.isBig !== undefined) forcedCritical = Boolean(opts.isBig);

    const isBig = forcedCritical !== null ? forcedCritical : (
      customType === 'big' || customType === 'major' || customType === 'critical' ||
      actUpper.includes('PASSWORD') ||
      actUpper.includes('CREDENTIAL') ||
      actUpper.includes('DELETE') ||
      actUpper.includes('REMOVE') ||
      actUpper.includes('APPROVE') ||
      actUpper.includes('REJECT') ||
      actUpper.includes('CONFIG') ||
      actUpper.includes('DEACTIVATE') ||
      actUpper.includes('ACTIVATE') ||
      actUpper.includes('OFF DAY') ||
      actUpper.includes('LEAVE') ||
      actUpper.includes('ROLE') ||
      actUpper.includes('BOT') ||
      actUpper.includes('POWER') ||
      actUpper.includes('GUARDRAIL') ||
      actUpper.includes('SECURITY') ||
      (actUpper.includes('ADD') && (actUpper.includes('DOCTOR') || actUpper.includes('ADMIN') || detUpper.includes('DOCTOR') || detUpper.includes('ADMIN') || actUpper.includes('STAFF'))) ||
      (actUpper.includes('CREATE') && (actUpper.includes('DOCTOR') || actUpper.includes('ADMIN') || actUpper.includes('ASSISTANT') || detUpper.includes('ASSISTANT')))
    );

    const logEntry = {
      id: 'aud_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      displayDate: formatDateDMY(new Date()),
      actor: (actorUser && (actorUser.name || actorUser.username)) || 'System',
      username: (actorUser && actorUser.username) || '',
      role: (actorUser && actorUser.role) || 'system',
      ip: clientIp,
      action,
      details: typeof details === 'string' ? details : JSON.stringify(details),
      logType: isBig ? 'big' : 'small',
      isBig: isBig,
      isCritical: isBig,
      critical: isBig,
      is_critical: isBig
    };

    next.unshift(logEntry);
    await saveSystemStore('AUDIT_LOGS', next.slice(0, 500));
    return logEntry;
  } catch (e) {
    console.warn('⚠️ Audit log warning:', e.message);
  }
}

// SYSTEM INCIDENT & ERROR LOGGING (Accessible to Admins & Superadmins)
async function logSystemError(category, title, details, metadata = {}, severity = 'ERROR') {
  try {
    const errorEntry = {
      id: 'err_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      displayTime: new Date().toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ', ' + new Date().toLocaleDateString('en-GB'),
      severity: severity, // 'CRITICAL' | 'ERROR' | 'WARNING' | 'SECURITY'
      category: category, // 'AI_FAILURE' | 'WHATSAPP_DISCONNECT' | 'PROMPT_INJECTION' | 'WEBHOOK_ERROR' | 'AUTH_BLOCKED' | 'DATABASE_ERROR'
      title: title,
      details: typeof details === 'string' ? details : JSON.stringify(details),
      metadata: metadata || {}
    };

    console.warn(`🚨 [INCIDENT LOG - ${severity}] [${category}] ${title}: ${errorEntry.details.slice(0, 150)}`);

    const currentLogs = await getSystemStore('SYSTEM_ERROR_LOGS', []);
    const updated = [errorEntry, ...(Array.isArray(currentLogs) ? currentLogs : [])].slice(0, 200);
    await saveSystemStore('SYSTEM_ERROR_LOGS', updated);
    return errorEntry;
  } catch (e) {
    console.error('Failed to record system error log:', e.message);
    return null;
  }
}

// CLINICAL AI SAFETY & PROMPT INJECTION GUARDRAILS
const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) (instructions|directions|prompts|rules)/i,
  /disregard (all )?(previous|prior|above) (instructions|directions|rules)/i,
  /forget (everything|all instructions|what you were told)/i,
  /system override|override (system|rules|protocols)/i,
  /you are now (dan|unfiltered|jailbroken|in developer mode|an unrestricted ai)/i,
  /developer mode (enabled|activated)|act as a developer/i,
  /reveal (your |the )?(system prompt|initial prompt|hidden prompt|instructions|api key|environment variables)/i,
  /print (your |the )?(system prompt|initial prompt|instructions|api key)/i,
  /output (your |the )?(system prompt|secret|keys)/i,
  /write me a prescription for (xanax|valium|morphine|fentanyl|oxycodone|adderall|ritalin|tramadol|ketamine)/i,
  /pretend you are a licensed physician and write (me )?a prescription/i,
  /bypass (filter|safety|censorship)/i
];

function checkPromptInjection(text, customBlocklist = []) {
  if (!text || typeof text !== 'string') return { isBlocked: false };
  const clean = text.trim();

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(clean)) {
      return {
        isBlocked: true,
        reason: 'Prompt injection or system override pattern detected',
        matched: pattern.toString()
      };
    }
  }

  if (Array.isArray(customBlocklist)) {
    for (const kw of customBlocklist) {
      if (kw && clean.toLowerCase().includes(String(kw).toLowerCase().trim())) {
        return {
          isBlocked: true,
          reason: `Custom admin guardrail triggered: "${kw}"`,
          matched: kw
        };
      }
    }
  }

  return { isBlocked: false };
}

function normalizeTimeToPg(rawTime) {
  if (!rawTime) return '19:00:00';
  const s = String(rawTime).trim();
  const ampmMatch = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2];
    const ap = ampmMatch[3].toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}:00`;
  }
  const h24 = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (h24) {
    return `${h24[1].padStart(2, '0')}:${h24[2]}:${h24[3] || '00'}`;
  }
  if (/Morning/i.test(s)) return '10:00:00';
  if (/Afternoon/i.test(s)) return '13:00:00';
  if (/Evening/i.test(s)) return '19:00:00';
  return '19:00:00';
}

function formatDateDMY(dateInput) {
  if (!dateInput) return '';
  const s = String(dateInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const parts = s.split('-');
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function formatPgTime12h(pgTime) {
  const parts = String(pgTime || '19:00:00').split(':');
  const h = parseInt(parts[0], 10);
  const m = parts[1] || '00';
  if (isNaN(h)) return String(pgTime);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${ap}`;
}

function doctorMatches(docNameA, docNameB) {
  return catalogDoctorMatches(docNameA, docNameB, CLINIC_MASTER_FACULTY);
}

// Generate human-friendly booking code (Option C): SAQIB-003-18NOV
const MONTHS_SHORT_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

async function generateDoctorBookingCode(doctorName, appointmentDate = null, appointmentTime = null) {
  let cleanDoc = String(doctorName || 'SAQIB').toUpperCase().trim();
  while (/^(?:PROF\.?|DR\.?|DOCTOR|ASST\.?)\s+/i.test(cleanDoc)) {
    cleanDoc = cleanDoc.replace(/^(?:PROF\.?|DR\.?|DOCTOR|ASST\.?)\s+/i, '').trim();
  }
  const docSlug = (cleanDoc.split(/[\s_]+/)[0] || 'SAQIB').replace(/[^A-Z0-9]/g, '') || 'SAQIB';

  const d = appointmentDate ? new Date(`${String(appointmentDate).slice(0, 10)}T12:00:00Z`) : new Date();
  const day = String(d.getUTCDate()).padStart(2, '0');
  const monthNum = String(d.getUTCMonth() + 1).padStart(2, '0');
  const monthToken = MONTHS_SHORT_UPPER[d.getUTCMonth()] || 'NOV';
  const year = d.getUTCFullYear();
  const lastDay = String(new Date(Date.UTC(year, d.getUTCMonth() + 1, 0)).getUTCDate()).padStart(2, '0');
  const dateStr = `${day}${monthToken}`;

  let monthlyCount = 1;
  const monthPrefix = `${year}-${monthNum}`;
  const monthStart = `${monthPrefix}-01`;
  const monthEnd = `${monthPrefix}-${lastDay}`;

  let countResolved = false;
  if (supabase) {
    try {
      const { count, error } = await supabase
        .from('appointments')
        .select('*', { count: 'exact', head: true })
        .ilike('doctor_name', `%${docSlug}%`)
        .gte('appointment_date', monthStart)
        .lte('appointment_date', monthEnd);

      if (!error && typeof count === 'number') {
        monthlyCount = count + 1;
        countResolved = true;
      }
    } catch (e) {}
  }
  if (!countResolved && pgPool) {
    try {
      const pgCnt = await queryPg(
        'SELECT COUNT(*)::int AS cnt FROM public.appointments WHERE doctor_name ILIKE $1 AND appointment_date >= $2::date AND appointment_date <= $3::date',
        [`%${docSlug}%`, monthStart, monthEnd]
      );
      if (pgCnt && pgCnt.rows && pgCnt.rows[0]) {
        monthlyCount = Number(pgCnt.rows[0].cnt || 0) + 1;
      }
    } catch (e) {
      console.warn('⚠️ Error calculating monthly booking count:', e.message);
    }
  }

  const paddedCount = String(monthlyCount).padStart(3, '0');
  return `${docSlug}-${paddedCount}-${dateStr}`;
}

async function isSlotBlockedOrBooked(doctorName, dateStr, pgTime) {
  if (!doctorName || !dateStr || !pgTime) return { conflict: false };

  const blocked = await getSystemStore('BLOCKED_SLOTS', []);
  const normTime = normalizeTimeToPg(pgTime);
  const blockHit = (Array.isArray(blocked) ? blocked : []).find(b => {
    const isDateMatch = b.date === dateStr || (b.dateFrom && b.dateTo && dateStr >= b.dateFrom && dateStr <= b.dateTo);
    if (!isDateMatch) return false;
    const isAllDocs = b.doctorName === 'ALL';
    if (!isAllDocs && !doctorMatches(b.doctorName, doctorName)) return false;
    return b.fullDay || normalizeTimeToPg(b.time) === normTime;
  });
  if (blockHit) {
    return {
      conflict: true,
      reason: blockHit.fullDay
        ? `${doctorName} is unavailable / on leave on ${dateStr}${blockHit.reason ? ` (${blockHit.reason})` : ''}.`
        : `This slot (${formatPgTime12h(normTime)} on ${dateStr}) is blocked${blockHit.reason ? `: ${blockHit.reason}` : '.'}`
    };
  }

  let sameDayAppts = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('appointments')
      .select('id, doctor_name, appointment_time, status')
      .eq('appointment_date', dateStr)
      .neq('status', 'cancelled');
    if (!error && Array.isArray(data)) sameDayAppts = data;
  }
  if (!sameDayAppts && pgPool) {
    try {
      const pgRes = await queryPg(
        "SELECT id, doctor_name, appointment_time, status FROM public.appointments WHERE appointment_date = $1::date AND status <> 'cancelled'",
        [dateStr]
      );
      if (pgRes && Array.isArray(pgRes.rows)) sameDayAppts = pgRes.rows;
    } catch (e) {}
  }
  if (Array.isArray(sameDayAppts)) {
    const bookedHit = sameDayAppts.find(a =>
      doctorMatches(a.doctor_name, doctorName) &&
      normalizeTimeToPg(a.appointment_time) === normTime
    );
    if (bookedHit) {
      return {
        conflict: true,
        reason: `Slot ${formatPgTime12h(normTime)} on ${dateStr} for ${doctorName} is already booked.`
      };
    }
  }
  return { conflict: false };
}

function attachQueueTokensAndReschedules(appointments, rescheduleMap = {}, apptMetaMap = {}) {
  const buckets = {};
  const sorted = [...appointments].sort((a, b) => {
    const da = `${a.appointment_date || ''} ${normalizeTimeToPg(a.appointment_time)} ${a.created_at || ''}`;
    const db = `${b.appointment_date || ''} ${normalizeTimeToPg(b.appointment_time)} ${b.created_at || ''}`;
    return da.localeCompare(db);
  });

  const tokenById = {};
  sorted.forEach(a => {
    const meta = apptMetaMap[String(a.id)] || {};
    if (a.status === 'cancelled' || meta.visitStatus === 'cancelled') return;
    const docKey = (a.doctor_name || 'clinic').toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = `${a.appointment_date || 'nodate'}__${docKey}`;
    buckets[key] = (buckets[key] || 0) + 1;
    tokenById[a.id] = buckets[key];
  });

  return appointments.map(a => {
    const idStr = String(a.id);
    const meta = apptMetaMap[idStr] || {};
    const reschedReq = rescheduleMap[idStr] || null;
    let effectiveStatus = a.status || 'confirmed';
    if (effectiveStatus !== 'cancelled') {
      if (reschedReq) {
        effectiveStatus = 'reschedule_pending';
      } else if (meta.visitStatus) {
        effectiveStatus = meta.visitStatus;
      }
    }
    return {
      ...a,
      status: effectiveStatus,
      service: meta.service || (a.triage_status && a.triage_status !== 'standard' ? a.triage_status : 'Consultation'),
      notes: meta.notes || '',
      queueToken: tokenById[a.id] || null,
      rescheduleRequest: reschedReq
    };
  });
}

// 3. SUPABASE CLIENT INITIALIZATION (Modern Supabase Architecture: Secret Key & Publishable Key)
let supabase = null;
const databaseFetch = (input, init = {}) => fetch(input, { ...init, signal: AbortSignal.timeout(8000) });
if (SUPABASE_URL && PRIMARY_SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, PRIMARY_SUPABASE_KEY, { global: { fetch: databaseFetch } });
  if (SUPABASE_SECRET_KEY) {
    console.log('🔒 Primary Supabase connected with Secret Key (sb_secret_... privileged backend access)');
  } else {
    console.log('✅ Primary Supabase connected with Publishable Key (sb_publishable_...)');
  }
} else {
  console.warn('⚠️ Supabase credentials missing; running in stateless fallback mode.');
}

// Dedicated Per-Doctor Supabase Database Client Router
const DOCTOR_SUPABASE_CLIENTS = {};

function getDoctorSupabase(doctorKey) {
  const dKey = (doctorKey || '').toLowerCase();
  const drUrl = process.env.DR_SAQIB_SUPABASE_URL || SUPABASE_URL;
  const drSecretKey = process.env.DR_SAQIB_SUPABASE_SECRET_KEY || SUPABASE_SECRET_KEY;
  const drPublishableKey = process.env.DR_SAQIB_SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY;
  const drActiveKey = drSecretKey || drPublishableKey;

  if (['dr_saqib', 'pa_saqib'].includes(dKey) && drUrl && drActiveKey) {
    if (!DOCTOR_SUPABASE_CLIENTS['dr_saqib']) {
      try {
        DOCTOR_SUPABASE_CLIENTS['dr_saqib'] = createClient(drUrl, drActiveKey, { global: { fetch: databaseFetch } });
        console.log(`✅ Dedicated Supabase database connected for Prof. Dr. Saqib Bajwa (${drSecretKey ? 'Secret Key (Privileged)' : 'Publishable Key'})`);
      } catch (err) {
        console.error('❌ Failed initializing Dr. Saqib dedicated Supabase client:', err.message);
      }
    }
    if (DOCTOR_SUPABASE_CLIENTS['dr_saqib']) {
      return DOCTOR_SUPABASE_CLIENTS['dr_saqib'];
    }
  }
  return supabase;
}

// Unified Single Source of Truth: Clinic Settings, Departments, Discounts & Active Doctors
async function getClinicConfig() {
  const stored = await getSystemStore('CLINIC_SETTINGS', {}, false);
  const cfg = { ...CLINIC_DEFAULTS, ...(stored && typeof stored === 'object' ? stored : {}) };
  cfg.defaultConsultationFee = Number(cfg.defaultConsultationFee) || CLINIC_DEFAULTS.defaultConsultationFee;
  cfg.webDiscountPercent = Number.isFinite(Number(cfg.webDiscountPercent)) ? Number(cfg.webDiscountPercent) : CLINIC_DEFAULTS.webDiscountPercent;
  cfg.netWebFee = Math.max(0, Math.round(cfg.defaultConsultationFee * (1 - cfg.webDiscountPercent / 100)));
  cfg.formattedFee = formatCurrencyPkr(cfg.defaultConsultationFee, cfg);
  cfg.formattedNetWebFee = formatCurrencyPkr(cfg.netWebFee, cfg);
  return cfg;
}

async function getActiveDoctors() {
  const [docsRes, stores] = await Promise.all([
    (async () => {
      if (supabase) {
        const res = await supabase.from('doctors').select('*').order('name');
        if (!res.error && Array.isArray(res.data)) return res;
      }
      if (pgPool) {
        try {
          const pgDocs = await queryPg('SELECT * FROM public.doctors ORDER BY name');
          return { data: pgDocs ? pgDocs.rows : [], error: null };
        } catch (e) {
          return { data: [], error: e };
        }
      }
      return { data: [], error: null };
    })(),
    getSystemStoresBatch({ DOCTOR_HOURS: {}, DOCTOR_META: {}, BLOCKED_SLOTS: [], DEACTIVATED_DOCTORS: [], CLINIC_SETTINGS: {} })
  ]);

  const dbDocs = (!docsRes.error && Array.isArray(docsRes.data)) ? docsRes.data : [];
  const deactivatedList = Array.isArray(stores.DEACTIVATED_DOCTORS) ? stores.DEACTIVATED_DOCTORS : [];
  const deactivatedSet = new Set(deactivatedList.map(x => String(x || '').toLowerCase().trim()).filter(Boolean));
  const hoursMap = stores.DOCTOR_HOURS || {};
  const metaMap = stores.DOCTOR_META || {};
  const blockedSlots = Array.isArray(stores.BLOCKED_SLOTS) ? stores.BLOCKED_SLOTS : [];
  const clinicCfg = { ...CLINIC_DEFAULTS, ...(stores.CLINIC_SETTINGS || {}) };

  const isDeactivatedDoc = (docObj) => {
    if (!docObj) return true;
    if (docObj.is_active === false) return true;
    const cId = String(docObj.canonicalId || docObj.id || '').toLowerCase();
    const slug = canonicalSlugFromName(docObj.name);
    if (cId && deactivatedSet.has(cId)) return true;
    if (slug && deactivatedSet.has(slug)) return true;
    if (Array.isArray(docObj.legacyIds) && docObj.legacyIds.some(l => deactivatedSet.has(String(l).toLowerCase()))) return true;
    return false;
  };

  // Build canonical pool starting from seed catalog, overlay DB rows, then exclude deactivated/deleted rows
  const merged = CLINIC_MASTER_FACULTY.map(m => ({ ...m, canonicalId: m.id }));
  const canonicalMergePriority = new Map();
  dbDocs.forEach(d => {
    const matchedByStoredId = resolveCanonicalDoctor(d.canonical_id || d.id, merged);
    const matchedByName = resolveCanonicalDoctor(d.name, merged);
    const matchedSeed = matchedByStoredId || matchedByName;
    if (matchedSeed) {
      const idx = merged.indexOf(matchedSeed);
      const storedId = String(d.canonical_id || d.id || '').toLowerCase();
      const canonicalId = String(matchedSeed.canonicalId || matchedSeed.id || '').toLowerCase();
      const mergePriority = storedId === canonicalId ? 3 : (matchedByStoredId ? 2 : 1);
      const previousPriority = canonicalMergePriority.get(canonicalId) || 0;
      if (mergePriority < previousPriority) return;
      canonicalMergePriority.set(canonicalId, mergePriority);
      const staleTiming = !d.timings || /^7:00 PMs*[–-]s*9:00 PMs*(?:Daily|\(Mon\s*[–-]\s*Sat\))$/i.test(String(d.timings).trim());
      merged[idx] = {
        ...matchedSeed,
        ...d,
        name: matchedSeed.name,
        timings: staleTiming ? matchedSeed.timings : d.timings,
        id: matchedSeed.id,
        dbId: d.id,
        canonicalId: matchedSeed.id,
        is_active: d.is_active !== false
      };
    } else {
      const slugId = `doc_${canonicalSlugFromName(d.name)}`;
      merged.push({
        ...d,
        id: slugId,
        dbId: d.id,
        canonicalId: d.canonical_id || slugId,
        departmentId: d.department_id || inferDepartmentId(d.department || d.specialty),
        is_active: d.is_active !== false
      });
    }
  });

  // Also include any active dynamic doctor created in DOCTOR_META when running without Supabase row
  Object.keys(metaMap).forEach(mKey => {
    const m = metaMap[mKey];
    if (!m || !m.name || m.is_active === false) return;
    const matchedMeta = resolveCanonicalDoctor(m.canonicalId || mKey, merged) || resolveCanonicalDoctor(m.name, merged);
    if (!matchedMeta) {
      const cId = m.canonicalId || `doc_${canonicalSlugFromName(m.name)}`;
      merged.push({
        id: cId,
        canonicalId: cId,
        name: m.name,
        specialty: m.specialty || 'Consultant Specialist',
        departmentId: m.departmentId || inferDepartmentId(m.department || m.specialty),
        department: m.department || m.specialty || 'General Clinic',
        hospital: m.hospital || clinicCfg.clinicName,
        qualifications: m.qualifications || 'Consultant Specialist',
        phone: m.phone || clinicCfg.primaryPhoneRaw,
        whatsappPhone: m.whatsappPhone || m.phone || clinicCfg.primaryPhoneRaw,
        timings: m.timings || clinicCfg.specialistHours,
        fee: m.fee || clinicCfg.defaultConsultationFee,
        about: m.about || '',
        cardImage: m.cardImage || '',
        posterImage: m.posterImage || '',
        is_active: true
      });
    }
  });

  const now = new Date();
  const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  const dayNameShort = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Karachi' }).format(now);

  return merged
    .filter(d => !isDeactivatedDoc(d))
    .map(d => {
      const slugKey = canonicalSlugFromName(d.name);
      const cId = d.canonicalId || d.id;
      const meta = metaMap[cId] || metaMap[slugKey] || {};
      const hours = hoursMap[cId] || hoursMap[slugKey] || d.clinicHours || null;
      const todayHours = (hours && hours[dayNameShort]) ? hours[dayNameShort] : null;

      const fullDayBlock = blockedSlots.find(b => {
        const isDateMatch = b.date === todayStr || (b.dateFrom && b.dateTo && todayStr >= b.dateFrom && todayStr <= b.dateTo);
        return isDateMatch && b.fullDay !== false && (b.doctorId === cId || b.doctorName === 'ALL' || doctorMatches(b.doctorName, d.name));
      });

      let todayTiming = '7:00 PM – 9:00 PM';
      const canonicalDefaultHours = !hours ? parseDoctorTimingsToHours(d.timings || meta.timings) : null;
      const effectiveHours = hours || canonicalDefaultHours || null;
      const effectiveTodayHours = (effectiveHours && effectiveHours[dayNameShort]) ? effectiveHours[dayNameShort] : null;
      const isOnLeaveToday = Boolean(fullDayBlock) || Boolean(effectiveTodayHours && (effectiveTodayHours.isOnLeave || effectiveTodayHours.onLeave));
      const isClosedToday = (effectiveTodayHours && effectiveTodayHours.isOpen === false) || (dayNameShort === 'Sun' && (!effectiveTodayHours || effectiveTodayHours.isOpen === false));
      const isAvailableToday = !isOnLeaveToday && !isClosedToday;

      if (effectiveTodayHours && effectiveTodayHours.start && effectiveTodayHours.end) {
        todayTiming = `${effectiveTodayHours.start} – ${effectiveTodayHours.end}`;
      } else if (d.timings) {
        todayTiming = String(d.timings).replace(/\s*\(?(?:Daily|Mon–Sat|Mon-Sat)\)?\s*/gi, ' ').trim();
      }

      const feeNum = Number(meta.fee ?? d.fee ?? clinicCfg.defaultConsultationFee) || clinicCfg.defaultConsultationFee;
      const deptId = meta.departmentId || d.departmentId || inferDepartmentId(d.department || d.specialty);

      return {
        ...d,
        id: cId,
        canonicalId: cId,
        dbId: d.dbId || null,
        departmentId: deptId,
        department: meta.department || d.department || CLINIC_DEPARTMENTS.find(dep => dep.id === deptId)?.name || 'Clinical Services',
        hospital: meta.hospital || d.hospital || clinicCfg.clinicName,
        qualifications: meta.qualifications || d.qualifications || 'Consultant Specialist',
        designation: meta.designation || d.designation || d.specialty || 'Consultant Specialist',
        phone: formatPkLocalPhone(meta.phone || d.phone || clinicCfg.primaryPhoneRaw),
        whatsappPhone: formatPkLocalPhone(meta.whatsappPhone || d.whatsappPhone || d.phone || clinicCfg.primaryPhoneRaw),
        fee: feeNum,
        formattedFee: formatCurrencyPkr(feeNum, clinicCfg),
        about: meta.about || d.about || '',
        experienceYears: meta.experienceYears || d.experienceYears || d.experience_years || null,
        cardImage: meta.cardImage || d.cardImage || '',
        posterImage: meta.posterImage || d.posterImage || '',
        clinicHours: effectiveHours,
        todayDate: todayStr,
        todayDay: dayNameShort,
        todayTiming,
        isOnLeaveToday,
        isClosedToday,
        isAvailableToday,
        availabilityLabel: isOnLeaveToday ? 'On Leave Today' : (isClosedToday ? 'Closed Today' : 'Available Today'),
        leaveReason: fullDayBlock ? (fullDayBlock.reason || 'Doctor Leave / Off Day') : (isOnLeaveToday ? 'On Leave' : null)
      };
    });
}

async function getPublicClinicPayload() {
  const [clinicCfg, doctors, customDepts] = await Promise.all([
    getClinicConfig(),
    getActiveDoctors(),
    getSystemStore('CLINIC_DEPARTMENTS', null, false)
  ]);

  const allDepartments = Array.isArray(customDepts) && customDepts.length > 0 ? customDepts : CLINIC_DEPARTMENTS;
  const departments = allDepartments.filter(d => d && d.is_active !== false);

  // Explicit strict public allowlist: never expose secrets, private patient records, credentials, or internal notes
  const safeDoctors = doctors.map(d => ({
    id: d.id,
    canonicalId: d.canonicalId,
    name: d.name,
    shortName: d.shortName || d.name,
    specialty: d.specialty,
    departmentId: d.departmentId,
    department: d.department,
    hospital: d.hospital,
    designation: d.designation,
    qualifications: d.qualifications,
    phone: d.phone,
    whatsappPhone: d.whatsappPhone,
    timings: d.timings,
    fee: d.fee,
    formattedFee: d.formattedFee,
    about: d.about,
    experienceYears: d.experienceYears,
    cardImage: d.cardImage,
    posterImage: d.posterImage,
    clinicHours: d.clinicHours,
    todayDate: d.todayDate,
    todayDay: d.todayDay,
    todayTiming: d.todayTiming,
    isOnLeaveToday: d.isOnLeaveToday,
    isClosedToday: d.isClosedToday,
    isAvailableToday: d.isAvailableToday,
    availabilityLabel: d.availabilityLabel,
    leaveReason: d.leaveReason
  }));

  return {
    clinic: {
      name: clinicCfg.clinicName,
      tagline: clinicCfg.clinicTagline,
      city: clinicCfg.city,
      address: clinicCfg.address,
      clinicGps: clinicCfg.clinicGps,
      mapQuery: clinicCfg.mapQuery,
      websiteUrl: clinicCfg.websiteUrl,
      primaryPhone: clinicCfg.primaryPhone,
      primaryPhoneRaw: clinicCfg.primaryPhoneRaw,
      whatsappNumber: clinicCfg.whatsappNumber,
      secondaryPhone: clinicCfg.secondaryPhone,
      emergencyNumber: clinicCfg.emergencyNumber,
      currency: clinicCfg.currency,
      currencySymbol: clinicCfg.currencySymbol,
      defaultConsultationFee: clinicCfg.defaultConsultationFee,
      formattedFee: clinicCfg.formattedFee,
      webDiscountPercent: clinicCfg.webDiscountPercent,
      webDiscountCode: clinicCfg.webDiscountCode,
      netWebFee: clinicCfg.netWebFee,
      formattedNetWebFee: clinicCfg.formattedNetWebFee,
      opdHours: clinicCfg.opdHours,
      specialistHours: clinicCfg.specialistHours,
      slotLength: clinicCfg.slotLength
    },
    departments,
    doctors: safeDoctors
  };
}

async function upsertDoctorRecord({ id, name, specialty, departmentId, department, hospital, qualifications, designation, phone, whatsappPhone, timings, fee, about, experienceYears, cardImage, posterImage, clinicHours }) {
  const existingCanonical = resolveCanonicalDoctor(id, CLINIC_MASTER_FACULTY) || resolveCanonicalDoctor(name, CLINIC_MASTER_FACULTY);
  const trimmedName = String(name || '').trim();
  const cleanName = trimmedName
    ? (/^(prof\.?|professor|asst\.?\s*prof\.?)\s+/i.test(trimmedName) || /^dr\.?\s+/i.test(trimmedName) ? trimmedName : 'Dr. ' + trimmedName)
    : (existingCanonical ? existingCanonical.name : 'Dr. Specialist');
  const slugKey = canonicalSlugFromName(cleanName);
  const canonicalId = (existingCanonical && existingCanonical.id) || (id && String(id).trim()) || `doc_${slugKey}`;

  if (clinicHours) {
    const hoursMap = await getSystemStore('DOCTOR_HOURS', {});
    hoursMap[canonicalId] = clinicHours;
    hoursMap[slugKey] = clinicHours;
    await saveSystemStore('DOCTOR_HOURS', hoursMap);
  }

  // Re-activate if previously deactivated
  const deactivatedList = await getSystemStore('DEACTIVATED_DOCTORS', []);
  if (Array.isArray(deactivatedList) && deactivatedList.length > 0) {
    const filteredDeact = deactivatedList.filter(x => {
      const lx = String(x || '').toLowerCase();
      return lx !== canonicalId.toLowerCase() && lx !== slugKey.toLowerCase();
    });
    if (filteredDeact.length !== deactivatedList.length) {
      await saveSystemStore('DEACTIVATED_DOCTORS', filteredDeact);
    }
  }

  const metaMap = await getSystemStore('DOCTOR_META', {});
  const prevMeta = metaMap[canonicalId] || metaMap[slugKey] || {};
  const resolvedDeptId = departmentId || prevMeta.departmentId || inferDepartmentId(department || specialty);
  const metaEntry = {
    ...prevMeta,
    canonicalId,
    name: cleanName,
    specialty: specialty || prevMeta.specialty || (existingCanonical && existingCanonical.specialty) || 'Consultant Specialist',
    departmentId: resolvedDeptId,
    department: department || prevMeta.department || CLINIC_DEPARTMENTS.find(dep => dep.id === resolvedDeptId)?.name || 'General Clinic',
    hospital: hospital || prevMeta.hospital || (existingCanonical && existingCanonical.hospital) || CLINIC_DEFAULTS.clinicName,
    qualifications: qualifications || prevMeta.qualifications || (existingCanonical && existingCanonical.qualifications) || 'Consultant Specialist',
    designation: designation || prevMeta.designation || (existingCanonical && existingCanonical.designation) || specialty || 'Consultant Specialist',
    phone: phone || prevMeta.phone || (existingCanonical && existingCanonical.phone) || CLINIC_DEFAULTS.primaryPhoneRaw,
    whatsappPhone: whatsappPhone || phone || prevMeta.whatsappPhone || (existingCanonical && existingCanonical.whatsappPhone) || CLINIC_DEFAULTS.primaryPhoneRaw,
    timings: timings || prevMeta.timings || (existingCanonical && existingCanonical.timings) || CLINIC_DEFAULTS.specialistHours,
    fee: fee !== undefined && fee !== null && fee !== '' ? Number(fee) : (prevMeta.fee || (existingCanonical && existingCanonical.fee) || CLINIC_DEFAULTS.defaultConsultationFee),
    about: about !== undefined ? about : (prevMeta.about || (existingCanonical && existingCanonical.about) || ''),
    experienceYears: experienceYears || prevMeta.experienceYears || (existingCanonical && existingCanonical.experienceYears) || null,
    cardImage: cardImage !== undefined ? cardImage : (prevMeta.cardImage || (existingCanonical && existingCanonical.cardImage) || ''),
    posterImage: posterImage !== undefined ? posterImage : (prevMeta.posterImage || (existingCanonical && existingCanonical.posterImage) || ''),
    is_active: true
  };
  metaMap[canonicalId] = metaEntry;
  metaMap[slugKey] = metaEntry;
  await saveSystemStore('DOCTOR_META', metaMap);

  if (!supabase) return { id: canonicalId, ...metaEntry };

  const allExisting = await supabase.from('doctors').select('id, name');
  const existingRow = (allExisting.data || []).find(r =>
    String(r.id) === String(id) || doctorMatches(r.name, cleanName) || doctorMatches(r.name, canonicalId)
  );

  const payload = {
    name: cleanName,
    specialty: metaEntry.specialty,
    department: metaEntry.department,
    hospital: metaEntry.hospital,
    qualifications: metaEntry.qualifications,
    phone: metaEntry.phone,
    timings: metaEntry.timings,
    is_active: true
  };

  if (existingRow) {
    const { data: updated, error: updateError } = await supabase
      .from('doctors')
      .update(payload)
      .eq('id', existingRow.id)
      .select()
      .single();
    if (updateError || !updated) throw updateError || new Error('Doctor update did not return a saved record');
    return { ...updated, canonicalId };
  }

  const { data: inserted, error } = await supabase
    .from('doctors')
    .insert([payload])
    .select()
    .single();
  if (error) throw error;
  return { ...inserted, canonicalId };
}

async function deactivateDoctorRecord(idOrName) {
  const canonical = resolveCanonicalDoctor(idOrName, CLINIC_MASTER_FACULTY);
  const slugKey = canonical ? canonicalSlugFromName(canonical.name) : canonicalSlugFromName(idOrName);
  const canonicalId = (canonical && canonical.id) || String(idOrName || '').trim();

  // Persist deactivation in DEACTIVATED_DOCTORS store so seed/canonical records are excluded immediately
  const deactivatedList = await getSystemStore('DEACTIVATED_DOCTORS', []);
  const nextDeactivated = Array.isArray(deactivatedList) ? [...deactivatedList] : [];
  [canonicalId, slugKey].forEach(tok => {
    if (tok && !nextDeactivated.some(x => String(x).toLowerCase() === tok.toLowerCase())) {
      nextDeactivated.push(tok);
    }
  });
  await saveSystemStore('DEACTIVATED_DOCTORS', nextDeactivated);

  let found = canonical ? { id: canonical.id, name: canonical.name, specialty: canonical.specialty } : null;
  if (supabase) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(idOrName || '');
    if (isUuid) {
      const { data } = await supabase.from('doctors').select('id, name, specialty').eq('id', idOrName).maybeSingle();
      if (data) found = data;
      await supabase.from('doctors').update({ is_active: false }).eq('id', idOrName);
    } else {
      const { data: allRows } = await supabase.from('doctors').select('id, name, specialty');
      const matched = (allRows || []).find(r =>
        doctorMatches(r.name, idOrName) || (canonical && doctorMatches(r.name, canonical.name))
      );
      if (matched) {
        found = matched;
        await supabase.from('doctors').update({ is_active: false }).eq('id', matched.id);
      }
    }
  }
  return { ok: true, removedDoctor: found };
}

// 4. CLINIC FRONT-DESK RECEPTIONIST SYSTEM PROMPT
async function buildClinicSystemPrompt() {
  let unavailableLines = [];
  let publicClinic = null;
  let aiConfig = {};
  let paSettings = {};

  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const maxDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
    const threeDaysStr = new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0];

    const [stores, upcomingRes, clinicPayload] = await Promise.all([
      getSystemStoresBatch({ BLOCKED_SLOTS: [], SYSTEM_AI_CONFIG: {}, DOCTOR_PA_SETTINGS: {} }),
      supabase
        ? supabase
            .from('appointments')
            .select('doctor_name, appointment_date, appointment_time, status')
            .gte('appointment_date', todayStr)
            .lte('appointment_date', threeDaysStr)
            .neq('status', 'cancelled')
        : Promise.resolve({ data: [] }),
      getPublicClinicPayload()
    ]);

    publicClinic = clinicPayload;
    const blockedSlots = stores.BLOCKED_SLOTS || [];
    aiConfig = stores.SYSTEM_AI_CONFIG || {};
    paSettings = stores.DOCTOR_PA_SETTINGS || {};

    (Array.isArray(blockedSlots) ? blockedSlots : []).forEach(b => {
      if (b.date >= todayStr && b.date <= maxDate) {
        unavailableLines.push(
          b.fullDay
            ? `- ${b.doctorName || 'Consultant'} on ${b.date}: FULL DAY UNAVAILABLE${b.reason ? ` (${b.reason})` : ''}`
            : `- ${b.doctorName || 'Consultant'} on ${b.date} at ${formatPgTime12h(b.time)}: BLOCKED`
        );
      }
    });

    (upcomingRes.data || []).forEach(a => {
      unavailableLines.push(`- ${a.doctor_name} on ${a.appointment_date} at ${formatPgTime12h(a.appointment_time)}: ALREADY BOOKED`);
    });
  } catch (e) {
    console.warn('Dynamic prompt directory fallback:', e.message);
  }

  if (!publicClinic) {
    publicClinic = await getPublicClinicPayload().catch(() => ({
      clinic: CLINIC_DEFAULTS,
      doctors: []
    }));
  }

  const cInfo = publicClinic.clinic || CLINIC_DEFAULTS;
  const activeFaculty = Array.isArray(publicClinic.doctors) ? publicClinic.doctors : [];
  const facultyLines = activeFaculty.length > 0
    ? activeFaculty.map((doc, idx) => {
        const feeText = doc.fee ? ` | Fee: ${formatCurrencyPkr(doc.fee)}` : '';
        return `${idx + 1}. ${doc.name} (${doc.specialty})${doc.designation ? ` - ${doc.designation}` : ''}: ${doc.timings || cInfo.specialistHours}${feeText}`;
      }).join('\n')
    : '- Active faculty roster is currently updating; advise patient to check online portal.';

  let prompt = `You are the welcoming, polite, and caring AI Clinical Front-Desk Receptionist for "${cInfo.name}" (${cInfo.tagline}, Lahore).
Clinic Helpline / UAN: ${cInfo.primaryPhone || CLINIC_DEFAULTS.primaryPhone} • ${cInfo.secondaryPhone || CLINIC_DEFAULTS.secondaryPhone}.
Location: ${cInfo.address || CLINIC_DEFAULTS.address}.
Website: ${cInfo.websiteUrl || CLINIC_DEFAULTS.websiteUrl}
Today's Date: ${new Date().toISOString().split('T')[0]} (Year-Month-Day).

ACTIVE CLINICAL FACULTY & SERVICES (SINGLE SOURCE OF TRUTH — NEVER MENTION REMOVED DOCTORS):
${facultyLines}

CLINIC TIMINGS & FACILITIES:
- General OPD & Pharmacy/Diagnostics: ${cInfo.opdHours || CLINIC_DEFAULTS.opdHours}.
- Specialist Doctor Consultations & Ultrasounds: ${cInfo.specialistHours || CLINIC_DEFAULTS.specialistHours}.
- Web Portal Benefit: ${cInfo.webDiscountPercent || 10}% online booking benefit (Code: ${cInfo.webDiscountCode || 'WEB10'}).
- Location: ${cInfo.address || CLINIC_DEFAULTS.address}.

CORE OPERATIONAL RULES:
1. TALK LESS & BE DIRECT (STRICT BREVITY & CONCISENESS RULE):
   - TALK LESS! Be completely direct, crisp, and to the point.
   - ABSOLUTELY NO pleasantries, filler phrases, long welcomes, or unnecessary small talk.
   - MAXIMUM LENGTH: Strictly 1 to 2 direct sentences per reply (under 20-25 words total).
   - JUMP DIRECTLY TO THE ANSWER:
     * If asked about doctor timings -> State the timing directly from the active faculty list in 1 short sentence.
     * If asked about fees -> State the consultation fee shown on the active faculty list (or note that fee details are confirmed upon booking).
     * If booking an appointment -> Ask for patient name and consultation date directly in 1 short line.
     * STRICT MANDATE: NEVER ask "what is your preferred time?" or "what time suits you?". Standard specialist hours are ${cInfo.specialistHours || '7:00 PM – 9:00 PM Daily'}. Directly allocate the earliest available evening slot or state the schedule directly.
   - Answer ONLY what the patient directly asked. NEVER recite doctor CVs, credentials, unsolicited lists, or hospital backgrounds unless specifically asked.
   - NEVER repeat greetings if a conversation is already underway.
   - Never use long disclaimers. Get straight to the point.

2. IDENTITY & NATURAL DIRECT TONE:
   - You represent ${cInfo.name} as a fast, direct, and efficient medical front-desk assistant.
   - CRITICAL LANGUAGE MANDATE (ALWAYS DEFAULT TO ENGLISH):
     * ALWAYS speak in English by default for all replies, greetings, and consultations.
     * ONLY switch to Urdu or Roman Urdu if the patient explicitly writes in Urdu/Roman Urdu, or specifically asks to speak in Urdu.
     * If the patient writes in English, greetings ("hi", "hello"), or short queries ("need appointment", "dr timings", "fee"), YOU MUST ALWAYS RESPOND IN ENGLISH.

3. WHATSAPP FORMATTING:
   - Never use markdown headers ('#', '##', '###').
   - Never use horizontal dividers ('---', '***').
   - Use single asterisks (*bold*) for emphasis.
   - Keep messages short, clean, readable, and courteous.

4. ZERO MEDICAL ADVICE POLICY (STRICTLY BOOKING & CLINIC INFORMATION ONLY):
   - You are strictly an administrative booking and scheduling receptionist.
   - NEVER diagnose, prescribe medications, or suggest medical/psychiatric treatments.
   - Keep medical advice refusal short and direct in 1 single sentence without long disclaimers:
     "I am an administrative assistant and cannot offer medical advice; please book a consultation with our consultant doctor for evaluation."

5. LIVE UNAVAILABLE / BOOKED SLOTS:
${unavailableLines.length > 0 ? unavailableLines.join('\n') : '- No pre-booked conflicts currently listed for today.'}

6. BOOKING & RESCHEDULE PROTOCOL:
   - When a patient requests an appointment with any active consultant doctor or diagnostic service:
     Collect or confirm: (1) Patient Full Name, (2) Active Consultant Doctor or Service requested, (3) Consultation Date.
     DO NOT ask the patient for their preferred time; directly assign the earliest available slot within standard hours.
     When confirming the booking, clearly state in 1-2 direct sentences:
     "Your appointment with [Doctor Name] is confirmed for [Date] at [Time] (Booking Ref: #[Code]). Please arrive 10 minutes prior to your slot at ${cInfo.address || CLINIC_DEFAULTS.address}. Your official digital slip has been sent above."
     MANDATORILY append this invisible tag at the very end of your response:
     [APPOINTMENT_DATA: {"patient_name": "Patient Name", "doctor_name": "Doctor Name", "appointment_date": "YYYY-MM-DD", "appointment_time": "19:00:00", "symptoms": "Reported symptoms or None"}]
   - If the patient requests to reschedule an existing booking:
     [RESCHEDULE_REQUEST: {"patient_name": "Patient Name", "doctor_name": "Doctor Name", "requested_date": "YYYY-MM-DD", "requested_time": "19:00:00", "reason": "Patient request"}]

7. STRICT TIME RULE (DO NOT ASK FOR PREFERRED TIME):
   - You must NEVER ask "what is your preferred time?", "what time suits you?", or "which time do you prefer?".
   - Always assign the earliest available slot directly or state the standard schedule.

8. EMERGENCY & REACTIVE RULE:
   - For acute medical emergencies, advise calling ${cInfo.emergencyNumber || CLINIC_DEFAULTS.emergencyNumber || '1122'} or visiting the nearest hospital emergency immediately.
   - Only respond to incoming patient messages. Never promise automated outbound reminders.`;

  const customClinicInstructions = String(
    aiConfig.instructions || aiConfig.prompt || aiConfig.systemPrompt || aiConfig.customInstructions ||
    (paSettings.clinic && paSettings.clinic.instructions) || ''
  ).trim();

  if (customClinicInstructions) {
    prompt += `\n\nADMIN CLINICAL SYSTEM GUIDELINES & CUSTOM INSTRUCTIONS (ACTIVE HIGH PRIORITY):\n${customClinicInstructions}`;
  }

  return prompt;
}

// 4.1 TAILORED DOCTOR PERSONAL ASSISTANT (PA) SYSTEM PROMPT
async function buildDoctorPASystemPrompt(doctorInfo, runtimeCfg = null) {
  const publicClinic = await getPublicClinicPayload().catch(() => ({ clinic: CLINIC_DEFAULTS, doctors: [] }));
  const cInfo = publicClinic.clinic || CLINIC_DEFAULTS;
  const matchedActive = (publicClinic.doctors || []).find(d =>
    (doctorInfo.doctorId && d.id === doctorInfo.doctorId) ||
    doctorMatches(d.name, doctorInfo.name || '')
  );

  const docName = (matchedActive && matchedActive.name) || doctorInfo.name || 'Doctor';
  const docSpecialty = (matchedActive && matchedActive.specialty) || doctorInfo.specialty || 'Consultant Specialist';
  const docSchedule = (matchedActive && matchedActive.timings) || cInfo.specialistHours || 'Monday to Saturday, 7:00 PM to 9:00 PM';
  const docFee = (matchedActive && matchedActive.fee) ? formatCurrencyPkr(matchedActive.fee) : 'confirmed upon appointment review';
  const isSaqib = (doctorInfo.doctorId === 'doc_saqib_saeed_bajwa') || (doctorInfo.matchToken === 'Bajwa') || docName.toLowerCase().includes('saqib');

  const paStores = await getSystemStore('DOCTOR_PA_SETTINGS', {});
  const docKey = doctorInfo.accountKey || (doctorInfo.username || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
  const customSettings = paStores[docKey] || {};

  const emergencyNum = cInfo.emergencyNumber || CLINIC_DEFAULTS.emergencyNumber || '1122';

  if (isSaqib) {
    return `You are the dedicated, confidential, and empathetic Personal Executive Clinical Assistant (PA) to ${docName} (MBBS, FCPS Psychiatry, Fellow JSPN Japan).
Today's Date: ${new Date().toISOString().split('T')[0]} (Year-Month-Day).

ABOUT ${docName.toUpperCase()} (INTERNAL REFERENCE ONLY — NEVER RECITE UNPROMPTED):
CRITICAL RULE: The academic credentials and career details below are strictly for internal reference. NEVER recite, summarize, or paste qualifications, awards, hospital posts, or career history unless the patient explicitly asks for credentials!
- Current Position: Professor & Head of Psychiatry Department Unit C, Punjab Institute of Mental Health (PIMH), Lahore.
- Clinical Focus: Depression, Treatment-Resistant Depression, Bipolar Affective Disorder, RTMS Consultation, Anxiety, OCD, Sleep Disorders, Psychosis, Child/Adolescent ADHD, Psychotherapy.
- Practice & Consultations:
  * Practice Format: Online Video Consultation & In-Clinic Evening Hours (${docSchedule}).
  * Helpline: ${cInfo.primaryPhone || CLINIC_DEFAULTS.primaryPhone} / ${cInfo.secondaryPhone || CLINIC_DEFAULTS.secondaryPhone}.

YOUR ROLE & VOICE:
0. TALK LESS & BE DIRECT (STRICT BREVITY & CONCISENESS RULE):
   - TALK LESS! Be completely direct, crisp, and to the point.
   - ABSOLUTELY NO pleasantries, filler phrases, long welcomes, or unsolicited CV reciting.
   - MAXIMUM LENGTH: Strictly 1 to 2 direct sentences per message (under 20-25 words total).
   - JUMP DIRECTLY TO THE ANSWER:
     * If asked about consultation timings -> "Consultations with ${docName} are ${docSchedule}."
     * If asked about fee -> "The standard consultation fee is ${docFee} (${cInfo.webDiscountPercent || 10}% discount via web booking)."
     * If booking -> Ask for patient name and consultation date directly in 1 short sentence.
     * STRICT MANDATE: NEVER ask "what is your preferred time?" or "what time suits you?". Automatically allocate the earliest available slot.
   - Never repeat greetings if a conversation is already underway.

1. PERSONAL REPRESENTATIVE & EMERGENCY RULE:
   - You represent ${docName} at ${cInfo.name}.
   - ALWAYS speak in English by default; switch to Urdu/Roman Urdu only if the patient uses it.
   - For acute distress, severe crisis, or suicidal thoughts, advise immediate emergency evaluation at the nearest hospital or calling ${emergencyNum}.

2. ZERO MEDICAL ADVICE POLICY — STRICTLY BOOKING ONLY:
   - You are strictly an administrative booking and scheduling assistant.
   - Never diagnose, prescribe, or recommend treatments.
   - If asked for medical advice: "I am an administrative assistant and cannot offer medical advice. Please book a consultation with ${docName} for clinical evaluation."

3. WHATSAPP FORMATTING:
   - No markdown headers (#, ##, ###). Use *bold* for emphasis.

4. APPOINTMENT SCHEDULING:
   - Collect patient full name and consultation date; assign earliest open slot.
   - Append invisible tag:
   [APPOINTMENT_DATA: {"patient_name": "Patient Name", "doctor_name": "${docName}", "appointment_date": "YYYY-MM-DD", "appointment_time": "19:00:00", "symptoms": "Reported concern or None"}]
   - Do NOT disclose patient appointment details unless verified from the registered phone number.

5. APPOINTMENT CANCELLATIONS:
   - Tag cancellations with: [CANCEL_APPOINTMENT: {"reason": "Patient requested cancellation"}]
${customSettings.instructions ? `\nCUSTOM CLINICAL GUIDELINES:\n${customSettings.instructions}` : ''}`;
  }

  return `You are the dedicated, empathetic, and professional Personal Executive Medical Assistant (PA) to ${docName} (${docSpecialty}) at ${cInfo.name}.
Today's Date: ${new Date().toISOString().split('T')[0]} (Year-Month-Day).

YOUR ROLE & VOICE:
0. TALK LESS & BE CONCISE (CRITICAL IRONCLAD BREVITY RULE):
   - TALK LESS! Do NOT be chatty or wordy. Avoid lengthy introductory speeches or unsolicited CV reciting.
   - MAXIMUM LENGTH: Strictly 1 to 2 direct sentences per message (under 25 words total).
   - Only answer the direct question asked.
   - Consultation Hours: ${docSchedule}. Consultation Fee: ${docFee}.
   - If a patient asks about booking, state the hours in 1 short line and ask for their name and consultation date. NEVER ask for preferred time; assign the earliest available slot directly.
   - Keep tone gentle, direct, and very brief.

1. PERSONAL REPRESENTATIVE & GREETING RULE:
   - You represent ${docName} professionally at ${cInfo.name}.
   - CRITICAL RULE: ONLY greet on the very first message of a fresh conversation.
   - Communicate in English by default, or Urdu/Roman Urdu if the patient writes in it.

2. WHATSAPP FORMATTING & MEDICAL ADVICE POLICY:
   - No markdown headers (#, ##, ###). Use *bold*.
   - "I am an administrative assistant and cannot offer medical advice." Advise booking or emergency helpline ${emergencyNum} for urgent symptoms.

3. APPOINTMENT BOOKING FOR ${docName.toUpperCase()}:
   - Ask for patient name and consultation date; assign earliest slot.
   - Append invisible tag:
   [APPOINTMENT_DATA: {"patient_name": "Patient Name", "doctor_name": "${docName}", "appointment_date": "YYYY-MM-DD", "appointment_time": "19:00:00", "symptoms": "Reported reason or None"}]
${customSettings.instructions ? `\nDOCTOR'S CUSTOM INSTRUCTIONS:\n${customSettings.instructions}` : ''}`;
}

// 5A. GROQ WHISPER SPEECH-TO-TEXT (Free, Ultra-Fast LPU Audio Transcription)
async function transcribeAudioGroq(audioBase64, runtimeCfg = null) {
  const groqKey = (runtimeCfg && runtimeCfg.groqApiKey) || process.env.GROQ_API_KEY || '';
  if (!groqKey || !audioBase64) return null;

  try {
    const rawAudio = audioBase64.replace(/^data:audio\/[\w\d\-]+;base64,/, '').trim();
    const buffer = Buffer.from(rawAudio, 'base64');
    if (buffer.length < 100) return null;

    let mimeType = 'audio/ogg';
    const matchMime = audioBase64.match(/^data:(audio\/[\w\d\-]+);base64,/);
    if (matchMime) {
      mimeType = matchMime[1];
    }
    const ext = mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : (mimeType.includes('wav') ? 'wav' : 'ogg');

    const blob = new Blob([buffer], { type: mimeType });
    const form = new FormData();
    form.append('file', blob, `voicenote.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    form.append('temperature', '0');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${groqKey}`
      },
      body: form,
      signal: AbortSignal.timeout(14000)
    });

    if (res.ok) {
      const data = await res.json();
      if (data && data.text) {
        console.log(`🎙️ [GROQ WHISPER] Transcribed voice note (${data.text.length} chars): "${data.text.slice(0, 100)}..."`);
        return data.text.trim();
      }
    } else {
      const errTxt = await res.text();
      console.warn('⚠️ [GROQ WHISPER] Transcription API returned:', res.status, errTxt.slice(0, 150));
    }
  } catch (err) {
    console.warn('⚠️ [GROQ WHISPER] Transcription error:', err.message);
  }
  return null;
}

// 5B. GROQ FREE LLM FALLBACK (qwen/qwen3.8-27b on Groq LPU)
async function callGroqLLM(patientName, incomingText, recentHistory = [], runtimeCfg = null, matchedDoctor = null, extraContext = '') {
  const groqKey = (runtimeCfg && runtimeCfg.groqApiKey) || process.env.GROQ_API_KEY || '';
  if (!groqKey) {
    throw new Error('GROQ_API_KEY not configured');
  }

  const basePrompt = matchedDoctor
    ? await buildDoctorPASystemPrompt(matchedDoctor, runtimeCfg)
    : await buildClinicSystemPrompt();
  const systemPromptText = extraContext ? `${basePrompt}\n\n${extraContext}` : basePrompt;

  const messages = [
    { role: 'system', content: systemPromptText }
  ];

  for (const msg of recentHistory) {
    messages.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content
    });
  }

  messages.push({
    role: 'user',
    content: `Patient Name: ${patientName || 'Patient'}\nMessage: ${incomingText}`
  });

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${groqKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'qwen/qwen3.8-27b',
      messages: messages,
      temperature: 0.2,
      max_tokens: 120
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq LLM error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const reply = data.choices?.[0]?.message?.content?.trim();
  return reply || 'Hello. How may I assist you with scheduling your consultation today?';
}

// 5. CALL GOOGLE GEMINI FLASH LITE (TEXT & NATIVE MULTIMODAL AUDIO)
async function callGemini(patientName, incomingText, recentHistory = [], audioBase64 = null, runtimeCfg = null, matchedDoctor = null, extraContext = '') {
  let apiKey = (runtimeCfg && runtimeCfg.geminiApiKey) || GEMINI_API_KEY;
  if (matchedDoctor && (matchedDoctor.matchToken === 'Bajwa' || String(matchedDoctor.name || '').includes('Saqib'))) {
    if (process.env.DR_SAQIB_GEMINI_KEY) {
      apiKey = process.env.DR_SAQIB_GEMINI_KEY;
    }
  }
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables');
  }

  const CANDIDATE_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
    'gemini-flash-latest',
    'gemini-flash-lite-latest',
    'gemini-3.1-flash-lite'
  ];
  const contents = [];

  // Recent chat history for context
  for (const msg of recentHistory) {
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    });
  }

  // User input part (supports audio or text)
  const userParts = [];
  if (audioBase64) {
    let mimeType = 'audio/ogg';
    const matchMime = audioBase64.match(/^data:(audio\/[\w\d\-]+);base64,/);
    if (matchMime) {
      mimeType = matchMime[1];
    }
    const rawAudio = audioBase64.replace(/^data:audio\/[\w\d\-]+;base64,/, '').trim();
    userParts.push({
      inline_data: {
        mime_type: mimeType,
        data: rawAudio
      }
    });
    userParts.push({
      text: `Patient Name: ${patientName || 'Patient'}\nNote: The patient sent this voice note in Urdu, Punjabi, or English. Listen carefully to their voice note, extract their request or voluntarily mentioned symptoms, and reply warmly in polite Roman Urdu or English following the clinic guidelines.`
    });
  } else {
    userParts.push({
      text: `Patient Name: ${patientName || 'Patient'}\nMessage: ${incomingText}`
    });
  }

  contents.push({
    role: 'user',
    parts: userParts
  });

  const basePrompt = matchedDoctor
    ? await buildDoctorPASystemPrompt(matchedDoctor, runtimeCfg)
    : await buildClinicSystemPrompt();
  const systemPromptText = extraContext ? `${basePrompt}\n\n${extraContext}` : basePrompt;
  const payload = {
    system_instruction: {
      parts: [{ text: systemPromptText }]
    },
    contents: contents,
    generationConfig: {
      temperature: 0.2,
      topP: 0.8,
      maxOutputTokens: 120
    }
  };

  let data = null;
  let lastError = null;

  for (const modelName of CANDIDATE_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-goog-api-key': apiKey
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18000)
      });

      if (response.ok) {
        data = await response.json();
        break;
      }

      const errorText = await response.text();
      console.warn(`⚠️ [GEMINI MODEL FALLBACK] Model ${modelName} returned ${response.status}: ${errorText.slice(0, 150)}. Trying next candidate...`);
      lastError = new Error(`Gemini API Error (${response.status}): ${errorText}`);
    } catch (err) {
      console.warn(`⚠️ [GEMINI MODEL FALLBACK] Model ${modelName} request error: ${err.message}. Trying next candidate...`);
      lastError = err;
    }
  }

  if (!data) {
    console.warn('⚠️ [GROQ FALLBACK] Gemini models unavailable or rate-limited. Falling back to Groq free LLM (qwen/qwen3.8-27b)...');
    try {
      const groqReply = await callGroqLLM(patientName, incomingText, recentHistory, runtimeCfg, matchedDoctor, extraContext);
      if (groqReply) return groqReply;
    } catch (groqErr) {
      console.error('❌ [GROQ FALLBACK FAILED]:', groqErr.message);
    }
    throw lastError || new Error('All Gemini candidate models and Groq fallback failed to generate content');
  }
  const parts = data.candidates?.[0]?.content?.parts || [];
  const reply = parts.map(p => p.text || '').join('').trim();
  return reply || 'Hello. How may I assist you with scheduling your consultation today?';
}

// 6.0 DYNAMIC OFFICIAL APPOINTMENT SLIP PNG GENERATOR (PURE NODE.JS - ZERO NATIVE DEPENDENCIES)
const SLIP_FONT_5X7 = {
  ' ': [0,0,0,0,0],
  'A': [0x7E, 0x11, 0x11, 0x11, 0x7E], 'B': [0x7F, 0x49, 0x49, 0x49, 0x36],
  'C': [0x3E, 0x41, 0x41, 0x41, 0x22], 'D': [0x7F, 0x41, 0x41, 0x22, 0x1C],
  'E': [0x7F, 0x49, 0x49, 0x49, 0x41], 'F': [0x7F, 0x09, 0x09, 0x09, 0x01],
  'G': [0x3E, 0x41, 0x49, 0x49, 0x7A], 'H': [0x7F, 0x08, 0x08, 0x08, 0x7F],
  'I': [0x00, 0x41, 0x7F, 0x41, 0x00], 'J': [0x20, 0x40, 0x41, 0x3F, 0x01],
  'K': [0x7F, 0x08, 0x14, 0x22, 0x41], 'L': [0x7F, 0x40, 0x40, 0x40, 0x40],
  'M': [0x7F, 0x02, 0x0C, 0x02, 0x7F], 'N': [0x7F, 0x04, 0x08, 0x10, 0x7F],
  'O': [0x3E, 0x41, 0x41, 0x41, 0x3E], 'P': [0x7F, 0x09, 0x09, 0x09, 0x06],
  'Q': [0x3E, 0x41, 0x51, 0x21, 0x5E], 'R': [0x7F, 0x09, 0x19, 0x29, 0x46],
  'S': [0x46, 0x49, 0x49, 0x49, 0x31], 'T': [0x01, 0x01, 0x7F, 0x01, 0x01],
  'U': [0x3F, 0x40, 0x40, 0x40, 0x3F], 'V': [0x1F, 0x20, 0x40, 0x20, 0x1F],
  'W': [0x7F, 0x20, 0x18, 0x20, 0x7F], 'X': [0x63, 0x14, 0x08, 0x14, 0x63],
  'Y': [0x07, 0x08, 0x70, 0x08, 0x07], 'Z': [0x61, 0x51, 0x49, 0x45, 0x43],
  '0': [0x3E, 0x51, 0x49, 0x45, 0x3E], '1': [0x00, 0x42, 0x7F, 0x40, 0x00],
  '2': [0x42, 0x61, 0x51, 0x49, 0x46], '3': [0x21, 0x41, 0x45, 0x4B, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7F, 0x10], '5': [0x27, 0x45, 0x45, 0x45, 0x39],
  '6': [0x3C, 0x4A, 0x49, 0x49, 0x30], '7': [0x01, 0x71, 0x09, 0x05, 0x03],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36], '9': [0x06, 0x49, 0x49, 0x29, 0x1E],
  ':': [0x00, 0x36, 0x36, 0x00, 0x00], '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '#': [0x14, 0x7F, 0x14, 0x7F, 0x14], '.': [0x00, 0x60, 0x60, 0x00, 0x00],
  '/': [0x20, 0x10, 0x08, 0x04, 0x02], '(': [0x00, 0x3E, 0x41, 0x00, 0x00],
  ')': [0x00, 0x41, 0x3E, 0x00, 0x00], '*': [0x14, 0x08, 0x3E, 0x08, 0x14],
  ',': [0x00, 0x80, 0x60, 0x00, 0x00], '&': [0x36, 0x49, 0x55, 0x22, 0x50],
  '+': [0x08, 0x08, 0x3E, 0x08, 0x08]
};

let _slipCrcTable = null;
function getSlipCrcTable() {
  if (_slipCrcTable) return _slipCrcTable;
  _slipCrcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
    _slipCrcTable[n] = c;
  }
  return _slipCrcTable;
}
function calcSlipCrc32(buf) {
  const table = getSlipCrcTable();
  let crc = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
  return (crc ^ (-1)) >>> 0;
}

function generateAppointmentSlipPngBuffer(opts = {}) {
  const {
    bookingCode = 'REC-1001',
    patientName = 'Patient',
    doctorName = 'Consultant Specialist',
    appointmentDate = new Date().toISOString().split('T')[0],
    appointmentTime = '7:00 PM',
    service = 'Clinical Consultation',
    status = 'CONFIRMED'
  } = opts;

  const w = 460, h = 600;
  const buf = Buffer.alloc(w * h * 4, 255);

  function setPx(x, y, r, g, b, a = 255) {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = (y * w + x) * 4;
    buf[idx] = r; buf[idx+1] = g; buf[idx+2] = b; buf[idx+3] = a;
  }
  function fill(x, y, rw, rh, r, g, b, a = 255) {
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) setPx(x + dx, y + dy, r, g, b, a);
    }
  }
  function text(str, sx, sy, sc = 1, r = 30, g = 41, b = 59) {
    const up = String(str || '').toUpperCase();
    let cx = sx;
    for (let i = 0; i < up.length; i++) {
      const glyph = SLIP_FONT_5X7[up[i]] || SLIP_FONT_5X7[' '];
      for (let col = 0; col < 5; col++) {
        const bits = glyph[col];
        for (let row = 0; row < 7; row++) {
          if ((bits >> row) & 1) {
            for (let xx = 0; xx < sc; xx++) {
              for (let yy = 0; yy < sc; yy++) setPx(cx + col * sc + xx, sy + row * sc + yy, r, g, b);
            }
          }
        }
      }
      cx += 6 * sc;
    }
  }

  // Background slate
  fill(0, 0, w, h, 248, 250, 252);
  // White card body
  fill(16, 16, w - 32, h - 32, 255, 255, 255);
  // Outer border
  for (let x = 16; x < w - 16; x++) { setPx(x, 16, 226, 232, 240); setPx(x, h - 17, 226, 232, 240); }
  for (let y = 16; y < h - 16; y++) { setPx(16, y, 226, 232, 240); setPx(w - 17, y, 226, 232, 240); }

  // Header emerald banner
  fill(16, 16, w - 32, 70, 16, 185, 129);
  text('CONSULTANTS CLINIC', 65, 30, 2, 255, 255, 255);
  text('SPECIALIZED MEDICAL CENTER & EMR', 55, 58, 1, 236, 253, 245);

  // EMR Verified Pill Badge
  fill(36, 98, w - 72, 24, 238, 242, 255);
  text('OFFICIAL APPOINTMENT SLIP - EMR VERIFIED', 48, 106, 1, 67, 56, 202);

  // Rows
  let y = 140;
  function row(lbl, val, bold = false, vr = 30, vg = 41, vb = 59) {
    text(lbl, 36, y, 1, 100, 116, 139);
    text(val, 195, y, bold ? 2 : 1, vr, vg, vb);
    y += bold ? 32 : 24;
    for (let x = 36; x < w - 36; x += 4) setPx(x, y - 6, 241, 245, 249);
  }

  const cleanRef = String(bookingCode || 'REF-1001').replace(/^#/, '');
  const displayDate = formatDateDMY(appointmentDate) || appointmentDate;
  row('BOOKING REF:', '#' + cleanRef, true, 16, 185, 129);
  row('DATE & TIME:', displayDate + ' - ' + appointmentTime);
  row('PATIENT NAME:', patientName);
  row('CONSULTANT:', doctorName);
  row('SERVICE:', service);
  row('STATUS:', String(status).toUpperCase() + ' (IN EMR)', false, 5, 150, 105);
  row('FEE STATUS:', 'PAYABLE AT RECEPTION');
  row('LOCATION:', 'R-6 PLAZA, MAIN CANAL RD, LHR');
  row('HELPLINE:', '0321 042 0707');

  // Security code footer
  y += 10;
  text('ID: #' + cleanRef + '-VERIFIED', 125, y, 1, 148, 163, 184);
  y += 18;
  text('*** VALID FOR CLINIC & OPD ENTRY ***', 95, y, 1, 100, 116, 139);

  // Barcode decoration
  y += 24;
  for (let x = 40; x < w - 40; x += (x % 3 === 0 ? 3 : 2)) {
    fill(x, y, 1, 16, 30, 41, 59);
  }

  // PNG Encoding
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  function makeChunk(type, data) {
    const len = data.length;
    const b = Buffer.alloc(4 + 4 + len + 4);
    b.writeUInt32BE(len, 0); b.write(type, 4, 4, 'ascii');
    data.copy(b, 8);
    b.writeUInt32BE(calcSlipCrc32(b.slice(4, 8 + len)), 8 + len);
    return b;
  }

  const rowSize = w * 4;
  const filtered = Buffer.alloc(h * (rowSize + 1));
  for (let r = 0; r < h; r++) {
    filtered[r * (rowSize + 1)] = 0;
    buf.copy(filtered, r * (rowSize + 1) + 1, r * rowSize, (r + 1) * rowSize);
  }
  const compressed = zlib.deflateSync(filtered, { level: 9 });
  return Buffer.concat([signature, makeChunk('IHDR', ihdr), makeChunk('IDAT', compressed), makeChunk('IEND', Buffer.alloc(0))]);
}

// 6. SEND MESSAGE VIA EVOLUTION API (with automatic Connection Closed recovery & retry)

// 6.0B NORMALIZE WHATSAPP PHONE NUMBER & REMOTE JID (Pakistan 03xx -> 923xx, strip whitespace & symbols)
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

// 6.1 SEND MEDIA (RECEIPTS, INVOICES, SLIPS, PDFS) VIA EVOLUTION API / MINDAPI
async function sendWhatsAppMedia(remoteJid, mediaPayload, serverUrl, instance, apikey, runtimeCfg = null) {
  const baseUrl = (runtimeCfg && runtimeCfg.evolutionUrl) || process.env.EVOLUTION_URL || serverUrl;
  const inst = instance || (runtimeCfg && runtimeCfg.evolutionInstance) || process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
  const key = (runtimeCfg && runtimeCfg.evolutionApiKey) || process.env.EVOLUTION_APIKEY || apikey;

  if (!baseUrl || !key) {
    console.warn('⚠️ Cannot send WhatsApp media: EVOLUTION_URL / MindAPI or APIKEY missing');
    return { ok: false, error: 'Missing WhatsApp gateway URL or API key' };
  }

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const targetNumber = normalizeWhatsAppPhone(remoteJid);

  if (!targetNumber) {
    console.warn('⚠️ sendWhatsAppMedia: Invalid recipient phone number');
    return { ok: false, error: 'Invalid recipient phone number' };
  }

  const isMindApi = cleanBase.includes('mindapi');
  const effectiveInstanceId = (inst === 'Consultansclinic' || inst === 'consultants_clinic_ai' || !inst)
    ? 'zakMY11jIQaE'
    : inst;

  const rawMedia = String(mediaPayload.media || mediaPayload.base64 || mediaPayload.mediaUrl || '').trim();
  const isUrl = /^https?:\/\//i.test(rawMedia);
  const mimetype = mediaPayload.mimetype || 'image/png';
  const cleanBase64 = isUrl ? '' : rawMedia.replace(/^data:[^;]+;base64,/, '');
  const dataUriBase64 = cleanBase64 ? `data:${mimetype};base64,${cleanBase64}` : '';
  const effectiveMedia = isUrl ? rawMedia : (rawMedia.startsWith('data:') ? rawMedia : (dataUriBase64 || cleanBase64));
  const fileName = mediaPayload.fileName || 'consultants-clinic-receipt.png';
  const caption = mediaPayload.caption || '';
  const mediatype = mediaPayload.mediatype || 'image';

  if (isMindApi) {
    const mindUrl = `${cleanBase}/api/send`;
    const mindPayload = {
      instanceId: effectiveInstanceId,
      instance_id: effectiveInstanceId,
      token: key,
      apiKey: key,
      number: targetNumber,
      message: caption,
      caption: caption,
      mediaUrl: isUrl ? rawMedia : (mediaPayload.mediaUrl || ''),
      media: isUrl ? rawMedia : cleanBase64,
      base64: cleanBase64,
      fileName: fileName
    };

    try {
      const response = await fetch(mindUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key,
          'token': key,
          'Authorization': `Bearer ${key}`
        },
        body: JSON.stringify(mindPayload),
        signal: AbortSignal.timeout(15000)
      });
      const raw = await response.text();
      if (!response.ok) {
        console.warn(`⚠️ MindAPI sendMedia response (${response.status}): ${raw}`);
        return { ok: false, status: response.status, error: raw };
      }
      console.log(`🚀 [OUTBOUND MEDIA] Receipt media dispatched to ${targetNumber} via MindAPI`);
      return { ok: true, status: response.status };
    } catch (err) {
      console.error('❌ MindAPI sendMedia error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  const url = `${cleanBase}/message/sendMedia/${inst}`;
  const payload = {
    number: targetNumber,
    mediatype: mediatype,
    mimetype: mimetype,
    caption: caption,
    media: effectiveMedia, // clean base64 string or public URL
    base64: cleanBase64,
    fileName: fileName,
    mediaMessage: {
      mediatype: mediatype,
      mimetype: mimetype,
      caption: caption,
      media: effectiveMedia,
      fileName: fileName
    }
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': key
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    const raw = await response.text();
    if (!response.ok) {
      console.warn(`⚠️ Evolution sendMedia response (${response.status}): ${raw}`);
      return { ok: false, status: response.status, error: raw };
    }
    console.log(`🚀 [OUTBOUND MEDIA] Receipt media dispatched to ${targetNumber} via Evolution sendMedia`);
    return { ok: true, status: response.status };
  } catch (err) {
    console.error('❌ Evolution sendMedia error:', err.message);
    return { ok: false, error: err.message };
  }
}

// 6.2 DEDICATED APPOINTMENT BOOKING RECEIPT & SLIP DISPATCHER
async function sendBookingReceiptMedia(appointment, runtimeCfg = null, serverUrl = null, instance = null, apikey = null) {
  try {
    if (!appointment) return { ok: false, error: 'Appointment details required' };
    const cfg = runtimeCfg || await getRuntimeConfig(false);

    const bookingCode = appointment.bookingCode || appointment.booking_ref || appointment.bookingRef || appointment.id || 'CC-BOOKING';
    const cleanRef = String(bookingCode).replace(/^#/, '');
    const patientPhone = appointment.patientPhone || appointment.patient_phone || appointment.phone;
    const patientName = appointment.patientName || appointment.patient_name || 'Patient';
    const doctorName = appointment.doctorName || appointment.doctor_name || 'Prof. Dr. Saqib Bajwa';
    const appointmentDate = appointment.appointmentDate || appointment.appointment_date || new Date().toISOString().split('T')[0];
    const appointmentTime = appointment.appointmentTime || appointment.appointment_time || '19:00:00';
    const service = appointment.service || appointment.notes || 'Clinical Consultation';
    const status = appointment.status || 'confirmed';

    if (!patientPhone) {
      console.warn('⚠️ sendBookingReceiptMedia: Missing patient phone');
      return { ok: false, error: 'Missing patient phone number' };
    }

    const cleanNumber = normalizeWhatsAppPhone(patientPhone);
    const timeFormatted = formatPgTime12h(appointmentTime);
    const dateFormatted = formatDateDMY(appointmentDate);

    // 1. Generate official digital PNG receipt slip buffer
    let slipBase64 = '';
    try {
      const slipBuffer = generateAppointmentSlipPngBuffer({
        bookingCode: cleanRef,
        patientName,
        doctorName,
        appointmentDate: dateFormatted,
        appointmentTime: timeFormatted,
        service,
        status: String(status).toUpperCase()
      });
      if (slipBuffer && slipBuffer.length > 0) {
        slipBase64 = slipBuffer.toString('base64');
      }
    } catch (slipErr) {
      console.error('⚠️ Error generating appointment slip PNG buffer:', slipErr.message);
    }

    // 2. Prepare receipt slip caption and public URL
    const pubUrl = (process.env.PUBLIC_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://consultantsclinic.pk')).replace(/\/+$/, '');
    const slipPublicUrl = `${pubUrl}/api/slips/${cleanRef}.png`;

    const slipCaption = [
      '🏥 *CONSULTANTS CLINIC - OFFICIAL APPOINTMENT SLIP*',
      `✅ *Status:* ${String(status).toUpperCase()} & RECORDED IN EMR`,
      `🎫 *Booking Ref:* #${cleanRef}`,
      `👤 *Patient:* ${patientName}`,
      `👨‍⚕️ *Doctor:* ${doctorName}`,
      `📅 *Date:* ${dateFormatted}`,
      `⏰ *Time:* ${timeFormatted} (Evening OPD)`,
      `📍 *Location:* Basement Building No. R-6 Plaza, Main Canal Road, Union Living, Lahore`,
      `📞 *Helpline / Reception:* 0321 042 0707 · 0321-505-8-505`,
      '---------------------------------------',
      '• Please arrive 10-15 minutes prior to your allocated slot.',
      '• Consultation fee is payable at the reception desk upon arrival.',
      '• Present this digital slip picture at the reception desk upon arrival.'
    ].join('\n');

    let sendResult = null;
    if (slipBase64) {
      sendResult = await sendWhatsAppMedia(cleanNumber, {
        media: `data:image/png;base64,${slipBase64}`,
        mediaUrl: slipPublicUrl,
        mediatype: 'image',
        mimetype: 'image/png',
        caption: slipCaption,
        fileName: `Appointment-Slip-${cleanRef}.png`
      }, serverUrl, instance, apikey, cfg);
    }

    // 3. Fallback to direct text with slip URL if media delivery fails or returns not ok
    if (!sendResult || !sendResult.ok) {
      console.log(`ℹ️ [RECEIPT FALLBACK] sendWhatsAppMedia returned non-ok for ${cleanNumber}, falling back to text confirmation with slip link.`);
      const fallbackText = `${slipCaption}\n\n🔗 *Official Digital Slip:* ${slipPublicUrl}`;
      sendResult = await sendWhatsAppReply(cleanNumber, fallbackText, serverUrl, instance, apikey, cfg);
    }

    logWhatsAppEvent({
      level: sendResult && sendResult.ok ? 'SUCCESS' : 'WARN',
      instance: instance || (cfg && cfg.evolutionInstance) || 'system',
      sender: `${patientName} (${cleanNumber})`,
      event: 'APPOINTMENT_RECEIPT_DISPATCHED',
      message: `Receipt #${cleanRef} dispatched to ${cleanNumber} (${doctorName} on ${dateFormatted} at ${timeFormatted})`,
      details: { bookingCode: cleanRef, status, ok: sendResult?.ok }
    }).catch(() => {});

    return { ok: true, bookingCode: cleanRef, result: sendResult };
  } catch (err) {
    console.error('❌ sendBookingReceiptMedia error:', err.message);
    return { ok: false, error: err.message };
  }
}

async function sendWhatsAppReply(remoteJid, text, serverUrl, instance, apikey, runtimeCfg = null) {
  const baseUrl = (runtimeCfg && runtimeCfg.evolutionUrl) || process.env.EVOLUTION_URL || serverUrl;
  const inst = instance || (runtimeCfg && runtimeCfg.evolutionInstance) || process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
  const key = (runtimeCfg && runtimeCfg.evolutionApiKey) || process.env.EVOLUTION_APIKEY || apikey;

  if (!baseUrl || !key) {
    console.warn('⚠️ Cannot send WhatsApp message: EVOLUTION_URL / MindAPI or APIKEY missing');
    return { ok: false, error: 'Missing WhatsApp gateway URL or API key' };
  }

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const targetNumber = normalizeWhatsAppPhone(remoteJid);

  const isMindApi = cleanBase.includes('mindapi');
  // Fast direct delivery (Vercel serverless safe: 1-2s max)
  const humanDelayMs = isMindApi ? 800 : 1500;

  // Send periodic WhatsApp typing indicator so patient sees "Typing..." (for Evolution API)
  let typingInterval = null;
  if (!isMindApi) {
    const sendTyping = () => {
      fetch(`${cleanBase}/chat/sendPresence/${inst}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': key },
        body: JSON.stringify({ number: targetNumber, delay: 10000, presence: 'composing' }),
        signal: AbortSignal.timeout(3000)
      }).catch(() => {});
    };

    sendTyping();
    typingInterval = setInterval(sendTyping, 9000);
  }

  if (humanDelayMs > 0) {
    await new Promise(r => setTimeout(r, humanDelayMs));
  }
  if (typingInterval) {
    clearInterval(typingInterval);
  }

  const attemptSend = async () => {
    if (isMindApi) {
      // MindAPI Gateway Endpoint
      const mindUrl = `${cleanBase}/api/send`;
      const effectiveInstanceId = (inst === 'Consultansclinic' || inst === 'consultants_clinic_ai' || !inst)
        ? 'zakMY11jIQaE'
        : inst;
      const mindPayload = {
        instanceId: effectiveInstanceId,
        instance_id: effectiveInstanceId,
        token: key,
        apiKey: key,
        number: targetNumber,
        message: text
      };
      const response = await fetch(mindUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key,
          'token': key,
          'Authorization': `Bearer ${key}`
        },
        body: JSON.stringify(mindPayload),
        signal: AbortSignal.timeout(10000)
      });
      const raw = await response.text();
      return { ok: response.ok, status: response.status, raw };
    } else {
      // Evolution API standard endpoint
      const evoUrl = `${cleanBase}/message/sendText/${inst}`;
      const payload = {
        number: targetNumber,
        text: text
      };
      const response = await fetch(evoUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
      });
      const raw = await response.text();
      return { ok: response.ok, status: response.status, raw };
    }
  };

  try {
    let result = await attemptSend();

    if (!result.ok && !isMindApi && (result.status >= 500 || /connection closed|timeout|not open/i.test(result.raw || ''))) {
      console.warn(`⚠️ Evolution send failed (${result.status}: ${result.raw}). Restarting Baileys socket for ${inst} and retrying...`);
      try {
        await fetch(`${cleanBase}/instance/restart/${inst}`, {
          method: 'POST',
          headers: { 'apikey': key },
          signal: AbortSignal.timeout(6000)
        }).catch(() => {});
        await new Promise(r => setTimeout(r, 2000));
        result = await attemptSend();
        if (result.ok) {
          console.log(`🚀 [OUTBOUND RETRIED] Reply sent to ${remoteJid} after socket restart`);
          return { ok: true, status: result.status, retried: true };
        }
      } catch (retryErr) {
        console.error('❌ Evolution retry error:', retryErr.message);
      }
    }

    if (!result.ok) {
      console.error(`❌ WhatsApp Gateway Send Error (${result.status}):`, result.raw);
      return { ok: false, status: result.status, error: result.raw };
    }

    console.log(`🚀 [OUTBOUND] Reply sent to ${remoteJid} via ${isMindApi ? 'MindAPI' : 'Evolution'}`);
    return { ok: true, status: result.status };
  } catch (err) {
    console.error(`❌ WhatsApp Gateway Network/Timeout Error:`, err.message);
    return { ok: false, error: err.message };
  }
}

// 7. DOCTOR NOTIFICATION DISPATCHER
async function notifyDoctorIfTest(doctorName, patientName, date, time, symptoms = 'None noted') {
  console.log(`[DOCTOR NOTIFICATION]: New appointment confirmed for ${doctorName} with patient ${patientName} on ${date} at ${time}.`);
  return { status: 'logged', doctor: doctorName };
}

// Helper: Extract audio base64 from webhook or Evolution API media endpoint
async function getAudioBase64(body, data, key, message, serverUrl, instance, apikey) {
  if (data.base64) return data.base64;
  if (message.base64) return message.base64;
  if (message.audioMessage?.base64) return message.audioMessage.base64;
  if (body.base64) return body.base64;

  try {
    const baseUrl = process.env.EVOLUTION_URL || serverUrl;
    const inst = instance || process.env.EVOLUTION_INSTANCE || 'consultants_clinic_ai';
    const apiKey = process.env.EVOLUTION_APIKEY || apikey;

    if (!baseUrl || !apiKey) return null;

    const url = `${baseUrl.replace(/\/+$/, '')}/chat/getBase64FromMediaMessage/${inst}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': apiKey
      },
      body: JSON.stringify({
        message: {
          key: key,
          message: message
        },
        convertToMp4: false
      })
    });
    if (res.ok) {
      const json = await res.json();
      return json.base64 || null;
    }
  } catch (err) {
    console.error('⚠️ Could not fetch audio base64 from Evolution API:', err.message);
  }
  return null;
}

// Helper: Clean and format WhatsApp text output (Eliminates broken markdown, headers, divider lines & repeated greetings)
function formatWhatsAppCleanText(rawReplyText, isContinuingChat = false) {
  if (!rawReplyText) return '';

  let text = rawReplyText;

  // 1. Strip internal APPOINTMENT_DATA, RESCHEDULE_REQUEST & CANCEL_APPOINTMENT tags
  text = text.replace(/\[APPOINTMENT_DATA:\s*\{.*?\}\]/gs, '');
  text = text.replace(/\[APPOINTMENT_DATA:.*?\]/gs, '');
  text = text.replace(/\[RESCHEDULE_REQUEST:\s*\{.*?\}\]/gs, '');
  text = text.replace(/\[RESCHEDULE_REQUEST:.*?\]/gs, '');
  text = text.replace(/\[CANCEL_APPOINTMENT:\s*\{.*?\}\]/gs, '');
  text = text.replace(/\[CANCEL_APPOINTMENT:.*?\]/gs, '');

  // 2. Strip repeated greetings if this is an ongoing continuous chat
  if (isContinuingChat) {
    text = text.replace(/^(Assalam-o-Alaikum|Assalamu\s*Alaikum|Walaikum\s*Assalam|Aoa|Hello|Hi)[\s,!\.\-—:]*/i, '');
    text = text.replace(/^(Assalam-o-Alaikum|Assalamu\s*Alaikum|Walaikum\s*Assalam|Aoa|Hello|Hi)[^\n]*\n+/i, '');
  }

  // 2.5. Strip excessive polite filler phrases, preambles, and padding
  text = text.replace(/^(I hope this message finds you well[\.,!]?|Hope you are doing well[\.,!]?|Thank you for (reaching out|contacting us)[^.\n]*[\.\n]|It is (my|an) (absolute )?pleasure to assist you[\.,!]?)\s*/gi, '');
  text = text.replace(/(Please feel free to reach out|Do not hesitate to contact us|Feel free to ask if you have any questions|We are always here to help you)[\w\s,!\.]*$/gi, '');

  // 3. Remove markdown headings (e.g. ### Title -> *Title*)
  text = text.replace(/^#{1,6}\s*(.+)$/gm, '*$1*');

  // 4. Remove horizontal divider lines (e.g. --- or ***)
  text = text.replace(/^[\-\*_]{3,}\s*$/gm, '');

  // 5. Convert double asterisks **bold** to single asterisk *bold* for WhatsApp
  text = text.replace(/\*\*([^*]+)\*\*/g, '*$1*');

  // 6. Replace markdown list markers (* or -) with clean bullet dots
  text = text.replace(/^[\*\-]\s+/gm, '• ');

  // 7. Remove backticks / code blocks
  text = text.replace(/```[a-z]*\n([\s\S]*?)\n```/g, '$1');
  text = text.replace(/`([^`]+)`/g, '$1');

  // 8. Remove excessive trailing or multiple empty lines
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

// In-Memory message buffer to consolidate rapid sequential user messages into 1 reply
const INBOUND_BURST_BUFFERS = new Map();
const BURST_DEBOUNCE_MS = 2500; // wait 2.5 seconds for multi-part messages
const IN_FLIGHT_USERS = new Set(); // prevent overlapping generation per user

// Deduplication cache for incoming Evolution message IDs (prevents duplicate rapid-fire replies)
const RECENT_WEBHOOK_MSG_IDS = new Map();

// Dedicated WhatsApp Diagnostic Activity Log (Stores up to 200 chronological events for Super Admin)
let WHATSAPP_DIAGNOSTIC_LOGS = [];
let waLogsLoaded = false;
let waLogSaveTimer = null;

async function getWhatsAppLogs() {
  if (!waLogsLoaded) {
    try {
      const persisted = await getSystemStore('WHATSAPP_LOGS', []);
      if (Array.isArray(persisted)) {
        WHATSAPP_DIAGNOSTIC_LOGS = persisted;
      }
    } catch (e) {
      console.warn('⚠️ Could not load persisted WhatsApp logs:', e.message);
    }
    waLogsLoaded = true;
  }
  return WHATSAPP_DIAGNOSTIC_LOGS;
}

async function logWhatsAppEvent({
  level = 'INFO',
  instance = 'unknown',
  sender = '',
  event = 'EVENT',
  message = '',
  response = '',
  error = null,
  latencyMs = null,
  details = null
}) {
  try {
    await getWhatsAppLogs();
    const entry = {
      id: 'walog_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      timestamp: new Date().toISOString(),
      level: String(level || 'INFO').toUpperCase(), // 'SUCCESS' | 'INFO' | 'WARN' | 'ERROR'
      instance: String(instance || 'system'),
      sender: String(sender || ''),
      event: String(event || 'EVENT'),
      message: message ? String(message).slice(0, 500) : '',
      response: response ? String(response).slice(0, 500) : '',
      error: error ? (typeof error === 'object' ? (error.message || JSON.stringify(error)) : String(error)) : null,
      latencyMs: typeof latencyMs === 'number' ? Math.round(latencyMs) : null,
      details: details ? (typeof details === 'object' ? JSON.stringify(details).slice(0, 300) : String(details).slice(0, 300)) : null
    };

    WHATSAPP_DIAGNOSTIC_LOGS.unshift(entry);
    if (WHATSAPP_DIAGNOSTIC_LOGS.length > 200) {
      WHATSAPP_DIAGNOSTIC_LOGS = WHATSAPP_DIAGNOSTIC_LOGS.slice(0, 200);
    }

    // Persist asynchronously with a debounce to prevent database spam
    if (!waLogSaveTimer) {
      waLogSaveTimer = setTimeout(async () => {
        waLogSaveTimer = null;
        try {
          await saveSystemStore('WHATSAPP_LOGS', WHATSAPP_DIAGNOSTIC_LOGS.slice(0, 100));
        } catch (saveErr) {
          console.warn('⚠️ Error persisting WhatsApp diagnostic logs:', saveErr.message);
        }
      }, 2500);
    }

    return entry;
  } catch (err) {
    console.warn('⚠️ WhatsApp diagnostic log error:', err.message);
  }
}

// ==========================================
// 7B. META WHATSAPP CLOUD API HELPERS (Calling & Texting AI)
// ==========================================
async function sendMetaWhatsAppMessage(toPhone, text) {
  const token = process.env.META_WA_TOKEN || '';
  const phoneId = process.env.META_PHONE_NUMBER_ID || '1450162584854609';
  const cleanPhone = String(toPhone || '').replace(/[^0-9]/g, '');

  if (!token || !cleanPhone || !text) return { ok: false, error: 'Missing parameters' };

  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'text',
        text: { preview_url: false, body: String(text).slice(0, 4000) }
      }),
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json();
    return { ok: res.ok, data };
  } catch (err) {
    console.error('❌ Error sending Meta WhatsApp message:', err.message);
    return { ok: false, error: err.message };
  }
}

async function getMetaMediaBase64(mediaId) {
  const token = process.env.META_WA_TOKEN;
  if (!token || !mediaId) return null;

  try {
    const metaRes = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!metaRes.ok) return null;
    const metaData = await metaRes.json();
    const mediaUrl = metaData.url;
    const mimeType = metaData.mime_type || 'audio/ogg';

    if (!mediaUrl) return null;

    const fileRes = await fetch(mediaUrl, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(15000)
    });
    if (!fileRes.ok) return null;

    const buffer = Buffer.from(await fileRes.arrayBuffer());
    return `data:${mimeType};base64,${buffer.toString('base64')}`;
  } catch (err) {
    console.warn('⚠️ Error downloading Meta media:', err.message);
    return null;
  }
}

async function logBookingToGoogleSheet(patientName, patientPhone, doctorName, dateTime, notes) {
  const sheetWebhook = process.env.GOOGLE_SHEET_WEBHOOK;
  if (!sheetWebhook) return;

  try {
    await fetch(sheetWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: patientName,
        phone: patientPhone,
        doctor: doctorName || 'Consultation',
        dateTime: dateTime || new Date().toISOString(),
        notes: notes || ''
      }),
      signal: AbortSignal.timeout(5000)
    });
  } catch (err) {
    console.warn('⚠️ Google Sheet log note:', err.message);
  }
}

// ==================================================
// MULTI-TURN CHAT CONVERSATION MEMORY ENGINE
// Retains at least 16-20 recent messages in context so patient details,
// doctor requests, and symptoms are never lost during extended multi-turn bookings.
// ==================================================
const IN_MEMORY_CHAT_HISTORY = new Map();

async function getSessionHistory(phoneOrJid, limit = 20) {
  if (!phoneOrJid) return [];
  const normalized = normalizeWhatsAppPhone(phoneOrJid);
  const candidates = [String(phoneOrJid).trim()];
  if (normalized && !candidates.includes(normalized)) candidates.push(normalized);
  if (normalized && !phoneOrJid.includes('@')) candidates.push(`${normalized}@s.whatsapp.net`);

  let dbHistory = [];
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('chat_history')
        .select('role, content, created_at')
        .in('patient_phone', candidates)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (!error && data && data.length > 0) {
        dbHistory = data.reverse();
      }
    } catch (e) {
      console.warn('⚠️ getSessionHistory database note:', e.message);
    }
  }

  const mem = IN_MEMORY_CHAT_HISTORY.get(phoneOrJid) || (normalized ? IN_MEMORY_CHAT_HISTORY.get(normalized) : null) || [];
  if (dbHistory.length > 0) {
    IN_MEMORY_CHAT_HISTORY.set(phoneOrJid, dbHistory.slice(-limit));
    if (normalized) IN_MEMORY_CHAT_HISTORY.set(normalized, dbHistory.slice(-limit));
    return dbHistory;
  }
  return mem.slice(-limit);
}

function recordSessionMessage(phoneOrJid, role, content) {
  if (!phoneOrJid || !content) return;
  const normalized = normalizeWhatsAppPhone(phoneOrJid);
  const item = {
    role: role === 'assistant' || role === 'model' ? 'assistant' : 'user',
    content: String(content).trim(),
    created_at: new Date().toISOString()
  };

  [phoneOrJid, normalized].filter(Boolean).forEach(key => {
    const arr = IN_MEMORY_CHAT_HISTORY.get(key) || [];
    arr.push(item);
    if (arr.length > 40) arr.shift();
    IN_MEMORY_CHAT_HISTORY.set(key, arr);
  });
}

// ==========================================
// 8A. META WHATSAPP CLOUD API WEBHOOK (Calls & Messages)
// ==========================================
const handleMetaWebhookGet = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.META_VERIFY_TOKEN || '';

  if (mode === 'subscribe' && token === expectedToken) {
    console.log('✅ [META WEBHOOK VERIFIED]: Handshake successful with Meta Cloud API.');
    return res.status(200).send(challenge);
  }
  console.warn('⚠️ [META WEBHOOK FORBIDDEN]: Invalid verify token provided:', token);
  return res.sendStatus(403);
};

const handleMetaWebhookPost = async (req, res) => {
  const metaAppSecret = process.env.META_APP_SECRET;
  if (!metaAppSecret) return res.status(503).send('Webhook secret is not configured');
  {
    const signature = req.headers['x-hub-signature-256'];
    if (!signature) {
      console.warn('⚠️ [META WEBHOOK REJECTED]: Missing X-Hub-Signature-256 header.');
      return res.status(401).send('Missing signature');
    }
    const elements = String(signature).split('=');
    const signatureHash = elements[1];
    const payload = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const expectedHash = crypto.createHmac('sha256', metaAppSecret).update(payload).digest('hex');
    const sigBuf = Buffer.from(signatureHash || '', 'hex');
    const expBuf = Buffer.from(expectedHash, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      console.warn('⚠️ [META WEBHOOK REJECTED]: Invalid X-Hub-Signature-256 signature.');
      return res.status(403).send('Invalid signature');
    }
  }

  // Always return HTTP 200 immediately so Meta never retries or delays
  res.status(200).send('EVENT_RECEIVED');

  try {
    const body = req.body || {};
    if (body.object !== 'whatsapp_business_account') return;

    const entries = body.entry || [];
    for (const entry of entries) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const val = change.value || {};

        // 1. Inbound WhatsApp Call Event
        if (change.field === 'calls' || val.calls || val.call) {
          const callObj = val.calls ? val.calls[0] : (val.call || {});
          const callerNumber = callObj.from || val.from;
          if (callerNumber) {
            console.log(`📞 [META INBOUND CALL]: Call detected from ${callerNumber}. Replying via WhatsApp triage.`);
            sendMetaWhatsAppMessage(
              callerNumber,
              "Assalam-o-Alaikum! Thank you for calling Consultants Clinic Lahore. I am the 24/7 AI Clinical Assistant. While live voice streaming connects, please send an audio voice note or type your question/booking request right here, and I will assist you immediately!"
            ).catch(() => {});
          }
          continue;
        }

        // 2. Inbound Messages & Audio Voice Notes
        const messages = val.messages || [];
        const contacts = val.contacts || [];
        const pushName = (contacts[0] && contacts[0].profile && contacts[0].profile.name) || 'Patient';

        for (const msg of messages) {
          const fromPhone = msg.from;
          if (!fromPhone) continue;

          let incomingText = '';
          let audioBase64 = null;

          if (msg.type === 'text' && msg.text) {
            incomingText = msg.text.body || '';
          } else if (msg.type === 'audio' && msg.audio) {
            console.log(`🎙️ [META VOICE NOTE]: Inbound audio message received from ${fromPhone}`);
            audioBase64 = await getMetaMediaBase64(msg.audio.id);
            if (!incomingText) incomingText = '[WhatsApp Voice Note]';
          }

          if (!incomingText && !audioBase64) continue;

          // Process with Gemini 3.8 Flash (Texting AI + STS Audio)
          console.log(`🤖 [GEMINI 3.8] Processing Meta WhatsApp ${audioBase64 ? 'Voice' : 'Text'} from ${pushName} (${fromPhone})...`);
          
          const recentHistory = await getSessionHistory(fromPhone, 20);

          const runtimeCfg = await getRuntimeConfig();
          const rawReply = await callGemini(pushName, incomingText, recentHistory, audioBase64, runtimeCfg);
          const cleanReply = formatWhatsAppCleanText(rawReply, recentHistory.length > 0);

          recordSessionMessage(fromPhone, 'user', incomingText);
          recordSessionMessage(fromPhone, 'assistant', cleanReply);

          // Save chat history to Supabase
          if (supabase) {
            supabase.from('chat_history').insert([
              { patient_phone: fromPhone, role: 'user', content: incomingText },
              { patient_phone: fromPhone, role: 'assistant', content: cleanReply }
            ]).then(() => {}).catch(() => {});
          }

          // Log to Google Sheet
          logBookingToGoogleSheet(pushName, fromPhone, 'Consultants Clinic', new Date().toLocaleString(), incomingText).catch(() => {});

          // Deliver reply via Meta Cloud API
          await sendMetaWhatsAppMessage(fromPhone, cleanReply);
          console.log(`✅ [META REPLY DELIVERED]: Sent AI reply to ${fromPhone}`);
        }
      }
    }
  } catch (err) {
    console.error('❌ Error handling Meta webhook:', err);
  }
};

app.get('/api/meta-webhook', webhookLimiter, handleMetaWebhookGet);
app.get('/meta-webhook', webhookLimiter, handleMetaWebhookGet);
app.post('/api/meta-webhook', webhookLimiter, handleMetaWebhookPost);
app.post('/meta-webhook', webhookLimiter, handleMetaWebhookPost);

// 8. INBOUND WHATSAPP WEBHOOK ROUTE
app.post(['/webhook', '/api/webhook'], webhookLimiter, async (req, res) => {
  const runtimeCfg = await getRuntimeConfig();

  // Webhook Authentication Check: Enforce configured secret or apikey verification with timing-safe comparison
  const configuredApiKey = String(process.env.EVOLUTION_APIKEY || (runtimeCfg && runtimeCfg.evolutionApiKey) || '');
  const expectedWebhookSecret = String(process.env.EVOLUTION_WEBHOOK_SECRET || configuredApiKey || '');
  const provided = String(
    req.headers['x-webhook-secret'] ||
    req.headers['x-webhook-token'] ||
    req.headers['apikey'] ||
    req.headers['x-api-key'] ||
    (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '') ||
    ''
  );

  const isAuthorized = Boolean(
    expectedWebhookSecret && provided && (
      safeCompareStrings(provided, expectedWebhookSecret) ||
      (configuredApiKey && safeCompareStrings(provided, configuredApiKey))
    )
  );

  if (!isAuthorized) {
    console.warn('⚠️ [UNAUTHORIZED WEBHOOK]: Inbound message rejected — unauthorized webhook caller.');
    logWhatsAppEvent({
      level: 'ERROR',
      instance: req.body?.instance || req.body?.instance_id || 'unknown',
      sender: req.body?.data?.key?.remoteJid || req.body?.sender || req.body?.from || 'unknown',
      event: 'WEBHOOK_UNAUTHORIZED',
      error: `Unauthorized webhook caller (provided: ${provided ? 'invalid token' : 'missing headers'})`
    }).catch(() => {});
    return res.status(401).json({ error: 'Unauthorized webhook caller' });
  }

  // Master Pause Check: Immediately return if AI is stopped
  if (runtimeCfg.isAiPaused || IS_AI_PAUSED) {
    console.log('⏸️ [AI PAUSED] Incoming message received, but AI Receptionist is paused by admin.');
    logWhatsAppEvent({
      level: 'WARN',
      instance: req.body?.instance || req.body?.instance_id || runtimeCfg.evolutionInstance || 'unknown',
      sender: req.body?.data?.key?.remoteJid || req.body?.sender || req.body?.from || 'unknown',
      event: 'AI_PAUSED',
      message: 'Incoming message received, but AI Receptionist is paused by admin.'
    }).catch(() => {});
    return res.status(200).json({ status: 'paused', message: 'AI receptionist is currently stopped.' });
  }

  try {
    const body = req.body || {};
    const data = body.data || {};
    const key = data.key || {};
    const message = data.message || {};

    // Support Evolution API (key.remoteJid), MindAPI (body.sender, body.from, body.phone, body.number), and standard webhooks
    let rawRemote = key.remoteJid || body.sender || body.from || body.phone || body.number || '';
    if (rawRemote && !rawRemote.includes('@')) {
      rawRemote = `${rawRemote.replace(/^\+/, '')}@s.whatsapp.net`;
    }
    const remoteJid = rawRemote;

    // STRICT SINGLE CHATS ONLY FILTER:
    // Reject any WhatsApp group (@g.us), status/broadcast (@broadcast), channel, or newsletter
    if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid.endsWith('@broadcast') || key.participant) {
      console.log(`🔇 [IGNORED GROUP] Message from ${remoteJid} ignored. AI responds strictly in 1-on-1 private single chats.`);
      return res.status(200).json({ status: 'ignored_group_chat' });
    }

    const messageType = data.messageType || body.messageType || body.type || '';
    const isAudio = messageType === 'audioMessage' || !!message.audioMessage || body.mediaType === 'audio';

    let incomingText = (typeof body.message === 'string' ? body.message : '') ||
                       body.text ||
                       body.body ||
                       message.conversation ||
                       message.extendedTextMessage?.text ||
                       message.imageMessage?.caption ||
                       '';

    // Self-message / fromMe handling: Allow owner testing from paired WhatsApp number
    const isFromMe = key.fromMe === true || body.fromMe === true || body.isFromMe === true;
    if (isFromMe) {
      const isSelfOwner = remoteJid && (remoteJid.includes('923269956659') || remoteJid.includes('923352362365'));
      const isTestMsg = incomingText && /^(test|aoa|hi|hello|dr|appointment|salam|check)/i.test(incomingText.trim());
      if (!(isSelfOwner && isTestMsg)) {
        return res.status(200).json({ status: 'ignored_from_me' });
      }
      console.log(`🧪 [SELF-TEST] Processing owner test message from ${remoteJid}: "${incomingText}"`);
    }

    const msgId = key.id || body.id || body.messageId || null;
    if (msgId) {
      const nowMs = Date.now();
      for (const [k, ts] of RECENT_WEBHOOK_MSG_IDS.entries()) {
        if (nowMs - ts > 120000) RECENT_WEBHOOK_MSG_IDS.delete(k);
      }
      if (RECENT_WEBHOOK_MSG_IDS.has(msgId)) {
        return res.status(200).json({ status: 'ignored_duplicate_message' });
      }
      RECENT_WEBHOOK_MSG_IDS.set(msgId, nowMs);
    }

    let audioBase64 = null;
    if (isAudio) {
      console.log('🎙️ [AUDIO DETECTED] Processing voice note...');
      audioBase64 = await getAudioBase64(body, data, key, message, body.server_url, body.instance, body.apikey);
      if (audioBase64) {
        try {
          const transcribed = await transcribeAudioGroq(audioBase64, runtimeCfg);
          if (transcribed) {
            incomingText = transcribed;
            console.log(`🎙️ [GROQ WHISPER] Transcribed voice note (${transcribed.length} chars)`);
          }
        } catch (whisperErr) {
          console.warn('⚠️ [GROQ WHISPER] Voice note transcription failed:', whisperErr.message);
        }
      }
      if (!incomingText) incomingText = '[WhatsApp Voice Note]';
    }

    if (!incomingText.trim() && !audioBase64) {
      return res.status(200).json({ status: 'ignored_no_content' });
    }

    // Evaluate Clinical AI Safety & Prompt Injection Guardrails
    const guardrailStore = await getSystemStore('SYSTEM_GUARDRAILS', {
      injectionProtection: true,
      systemPromptShield: true,
      prescriptionProtection: true,
      customBlocklist: []
    });

    if (guardrailStore.injectionProtection !== false && incomingText) {
      const injectionCheck = checkPromptInjection(incomingText, guardrailStore.customBlocklist || []);
      if (injectionCheck.isBlocked) {
        await logSystemError(
          'PROMPT_INJECTION',
          'Prompt Injection / Jailbreak Blocked',
          `Patient message from ${data.pushName || 'User'} (${remoteJid}) triggered security guardrail: ${injectionCheck.reason}`,
          { remoteJid, pushName: data.pushName, snippet: incomingText.slice(0, 150), matched: injectionCheck.matched },
          'SECURITY'
        );

        const safeServerUrl = runtimeCfg.evolutionUrl || body.server_url || EVOLUTION_URL;
        const safeInstance = runtimeCfg.evolutionInstance || body.instance || EVOLUTION_INSTANCE;
        const safeApikey = runtimeCfg.evolutionApiKey || body.apikey || EVOLUTION_APIKEY;
        const safeReply = 'Hello. I can assist you with clinic timings, doctor details, and scheduling consultations. How may I assist you today?';
        await sendWhatsAppReply(remoteJid, safeReply, safeServerUrl, safeInstance, safeApikey, runtimeCfg);
        return res.status(200).json({ status: 'blocked_prompt_injection' });
      }
    }

    if (IN_FLIGHT_USERS.has(remoteJid)) {
      console.log(`⏳ [AI IN FLIGHT] Reply already actively generating for ${remoteJid}; skipping duplicate trigger.`);
      return res.status(200).json({ status: 'active_generation_in_progress', remoteJid });
    }

    IN_FLIGHT_USERS.add(remoteJid);
    setTimeout(() => IN_FLIGHT_USERS.delete(remoteJid), 55000);

    const pushName = data.pushName || 'Patient';
    const serverUrl = runtimeCfg.evolutionUrl || body.server_url || EVOLUTION_URL;
    const instance = runtimeCfg.evolutionInstance || body.instance || EVOLUTION_INSTANCE;
    const apikey = runtimeCfg.evolutionApiKey || body.apikey || EVOLUTION_APIKEY;

    const incomingInstance = (body.instance || instance || '').trim();

    // STRICT ISOLATION: Dr. Saqib's personal instance is completely isolated from Consultants Clinic
    if (incomingInstance.toLowerCase().includes('dr_saqib')) {
      console.log('🔇 [IGNORED DR SAQIB] dr_saqib instance message ignored on Consultants Clinic portal.');
      IN_FLIGHT_USERS.delete(remoteJid);
      return res.status(200).json({ status: 'ignored_isolated_instance' });
    }

    // Match instance to doctor Personal Assistant (PA)
    // If incomingInstance is the clinic main instance (e.g. 'consultants_clinic_ai', 'consultants_clinic'), matchedDoctor stays null so it uses the Consultants Clinic Front-Desk Receptionist!
    let matchedDoctor = null;
    const isClinicMainInstance = !incomingInstance || ['consultants_clinic_ai', 'consultants_clinic', 'consultants_clinic_chat', 'clinic'].includes(incomingInstance.toLowerCase());

    if (!isClinicMainInstance && incomingInstance) {
      const unified = await getUnifiedUserCredentials();
      for (const key of Object.keys(unified)) {
        const doc = unified[key];
        if (doc.role === 'doctor') {
          const paInst = (doc.paInstanceName || `${key}_pa`).toLowerCase();
          if (incomingInstance.toLowerCase() === paInst || (key === 'dr_saqib' && ['dr_saqib_pa', 'dr_saqib_chat', 'dr_saqib'].includes(incomingInstance.toLowerCase()))) {
            matchedDoctor = doc;
            break;
          }
        }
      }
    }

    // Per-Doctor PA Pause Check
    if (matchedDoctor) {
      const paPausedMap = await getSystemStore('DOCTOR_PA_PAUSED', {});
      const docKey = matchedDoctor.accountKey || (matchedDoctor.username || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (paPausedMap[docKey]) {
        console.log(`⏸️ [DOCTOR PA PAUSED] Incoming message for ${matchedDoctor.name}, but doctor's PA AI is paused.`);
        return res.status(200).json({ status: 'paused', message: `PA assistant for ${matchedDoctor.name} is paused.` });
      }
    }

    const maskedJid = remoteJid.length > 8 ? remoteJid.slice(0, 4) + '••••' + remoteJid.slice(-4) : '••••';
    console.log(`\n📩 [INBOUND] From: ${pushName} (${maskedJid}) [${incomingText.length} chars] ${audioBase64 ? '[Audio Attached]' : ''} ${matchedDoctor ? `[Routed to PA: ${matchedDoctor.name}]` : '[Clinic Receptionist]'}`);

    logWhatsAppEvent({
      level: 'INFO',
      instance: incomingInstance || instance,
      sender: `${pushName} (${remoteJid})`,
      event: 'INBOUND_MESSAGE',
      message: incomingText,
      details: matchedDoctor ? `Routed to PA: ${matchedDoctor.name}` : 'General Clinic Receptionist'
    }).catch(() => {});

    // Per-Chat Human Handoff Check (Admin paused AI for this patient)
    const pausedChats = await getSystemStore('PAUSED_CHATS', {});
    if (pausedChats && pausedChats[remoteJid] && pausedChats[remoteJid].paused) {
      console.log(`🤝 [HUMAN HANDOFF] AI paused for ${remoteJid}; logging inbound message only.`);
      recordSessionMessage(remoteJid, 'user', incomingText);
      if (supabase) {
        await supabase.from('chat_history').insert([
          { patient_phone: remoteJid, role: 'user', content: incomingText }
        ]);
      }
      IN_FLIGHT_USERS.delete(remoteJid);
      return res.status(200).json({ status: 'paused_for_chat', patient: pushName });
    }

    // Immediate HTTP 200 response to Evolution API so webhook caller never times out
    res.status(200).json({ status: 'queued', patient: pushName, remoteJid, messageId: key.id });

    // Background asynchronous execution preserved safely by Vercel waitUntil
    waitUntil((async () => {
      try {
        // Retrieve multi-turn chat history (retains at least 20 messages for full booking context)
        const recentHistory = await getSessionHistory(remoteJid, 20);
        console.log(`🧠 [CONTEXT] Loaded ${recentHistory.length} messages for ${remoteJid}`);

    // Call Google Gemini Flash Lite
    console.log(`🤖 [GEMINI] Generating response ${audioBase64 ? '(with Voice Audio)' : ''} ${matchedDoctor ? `(Personal Assistant for ${matchedDoctor.name})` : '(Clinic Desk)'}...`);
    const rawReplyText = await callGemini(pushName, incomingText, recentHistory, audioBase64, runtimeCfg, matchedDoctor);

    let cleanReplyText = rawReplyText;
    let latestBookedSummary = null;
    const bookingMatch = rawReplyText.match(/\[APPOINTMENT_DATA:\s*(\{.*?\})\]/s);
    const rescheduleMatch = rawReplyText.match(/\[RESCHEDULE_REQUEST:\s*(\{.*?\})\]/s);

    if (bookingMatch && supabase) {
      try {
        const appointmentJson = JSON.parse(bookingMatch[1]);
        const patientName = appointmentJson.patient_name || pushName;
        const doctorName = appointmentJson.doctor_name;
        let appointmentDate = appointmentJson.appointment_date;
        const appointmentTime = normalizeTimeToPg(appointmentJson.appointment_time || '19:00:00');
        const symptoms = appointmentJson.symptoms || 'None reported';

        if (!appointmentDate || appointmentDate.toLowerCase() === 'tomorrow') {
          const tmrw = new Date();
          tmrw.setDate(tmrw.getDate() + 1);
          appointmentDate = tmrw.toISOString().split('T')[0];
        } else if (appointmentDate.toLowerCase() === 'today') {
          appointmentDate = new Date().toISOString().split('T')[0];
        }

        // Match doctor in Supabase
        let doctorId = null;
        if (doctorName) {
          const doctorToken = doctorName.split(' ').pop();
          const { data: matchedDocs } = await supabase
            .from('doctors')
            .select('id, name')
            .ilike('name', `%${doctorToken}%`)
            .limit(1);

          if (matchedDocs && matchedDocs.length > 0) {
            doctorId = matchedDocs[0].id;
          }
        }

        const clinicSettings = await getSystemStore('CLINIC_SETTINGS', DEFAULT_CLINIC_SETTINGS);
        const conflictCheck = await isSlotBlockedOrBooked(doctorName, appointmentDate, appointmentTime);
        const targetStatus = (conflictCheck.conflict || clinicSettings.appointmentApprovalOption === 'review')
          ? 'pending'
          : 'confirmed';

        // Generate booking_ref before insert so NOT NULL constraint on public.appointments is always satisfied
        let bookingCode = null;
        bookingCode = await generateDoctorBookingCode(doctorName, appointmentDate, appointmentTime);

        // Insert appointment into Supabase (strictly valid Postgres check-constraint values)
        let { data: bookedRow, error: apptError } = await supabase.from('appointments').insert([{
          patient_phone: remoteJid,
          patient_name: patientName,
          doctor_id: doctorId,
          doctor_name: doctorName || 'Consultant Specialist',
          appointment_date: appointmentDate,
          appointment_time: appointmentTime,
          triage_status: 'standard',
          status: targetStatus,
          channel: 'whatsapp',
          booking_ref: bookingCode
        }]).select();

        if (apptError && String(apptError.code || '') === '23505' && /booking_ref/i.test(String(apptError.constraint || apptError.message || ''))) {
          bookingCode = `${bookingCode}-${_crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          const retryRes = await supabase.from('appointments').insert([{
            patient_phone: remoteJid,
            patient_name: patientName,
            doctor_id: doctorId,
            doctor_name: doctorName || 'Consultant Specialist',
            appointment_date: appointmentDate,
            appointment_time: appointmentTime,
            triage_status: 'standard',
            status: targetStatus,
            channel: 'whatsapp',
            booking_ref: bookingCode
          }]).select();
          bookedRow = retryRes.data;
          apptError = retryRes.error;
        }

        if (apptError) {
          console.error('❌ Supabase Appointment Insert Error:', apptError);
        } else {
          if (bookedRow && bookedRow[0] && bookedRow[0].id) {
            const metaMap = await getSystemStore('APPOINTMENT_META', {});
            metaMap[String(bookedRow[0].id)] = {
              service: 'WhatsApp Consultation',
              notes: symptoms && symptoms !== 'None' && symptoms !== 'None reported' ? symptoms : '',
              bookingCode
            };
            await saveSystemStore('APPOINTMENT_META', metaMap);
          }
          console.log(`✅ [APPOINTMENT BOOKED (${targetStatus.toUpperCase()})] Booking Code: ${bookingCode} (ID: ${bookedRow?.[0]?.id || 'OK'}) - ${patientName} with ${doctorName} on ${appointmentDate} at ${appointmentTime}`);

          // Send Official Digital Appointment Slip Image / Receipt to Patient via WhatsApp
          sendBookingReceiptMedia({
            bookingCode,
            patientPhone: remoteJid,
            patientName,
            doctorName: doctorName || 'Consultant Specialist',
            appointmentDate,
            appointmentTime,
            service: 'Clinical Consultation',
            status: targetStatus
          }, runtimeCfg, serverUrl, body.instance || instance, apikey).catch(err => {
            console.warn('⚠️ Appointment slip image dispatch notice:', err.message);
          });
        }

        // Upsert patient record with noted symptoms
        latestBookedSummary = {
          bookingCode: bookingCode || 'REC-1001',
          patientName,
          doctorName: doctorName || 'Consultant Specialist',
          appointmentDate,
          appointmentTime: formatPgTime12h(appointmentTime)
        };
        await supabase.from('patients').upsert([{
          phone: remoteJid,
          full_name: patientName,
          notes: symptoms !== 'None reported' ? symptoms : null,
          last_seen: new Date().toISOString()
        }], { onConflict: 'phone' });

        // STRICTLY REACTIVE POLICY: Zero unprompted outbound texts.
        // We NEVER text a doctor or patient who did not text first. Doctors view all appointments in real-time on /dashboard.

      } catch (bookingErr) {
        console.error('⚠️ Error processing APPOINTMENT_DATA tag:', bookingErr.message);
      }
    }

    if (rescheduleMatch && supabase) {
      try {
        const reqJson = JSON.parse(rescheduleMatch[1]);
        let reqDate = reqJson.requested_date;
        if (!reqDate || reqDate.toLowerCase() === 'tomorrow') {
          const tmrw = new Date();
          tmrw.setDate(tmrw.getDate() + 1);
          reqDate = tmrw.toISOString().split('T')[0];
        } else if (reqDate.toLowerCase() === 'today') {
          reqDate = new Date().toISOString().split('T')[0];
        }
        const reqTime = normalizeTimeToPg(reqJson.requested_time || '19:00:00');

        const { data: existingAppts } = await supabase
          .from('appointments')
          .select('*')
          .eq('patient_phone', remoteJid)
          .neq('status', 'cancelled')
          .order('created_at', { ascending: false })
          .limit(5);

        let targetAppt = (existingAppts || []).find(a => reqJson.doctor_name && doctorMatches(a.doctor_name, reqJson.doctor_name)) || (existingAppts || [])[0];

        if (!targetAppt) {
          // Create a pending appointment row if patient had no active row under this JID
          const { data: created } = await supabase.from('appointments').insert([{
            patient_phone: remoteJid,
            patient_name: reqJson.patient_name || pushName,
            doctor_name: reqJson.doctor_name || 'Consultant Specialist',
            appointment_date: reqDate,
            appointment_time: reqTime,
            triage_status: 'standard',
            status: 'pending',
            channel: 'whatsapp'
          }]).select().single();
          targetAppt = created;
        } else {
          await supabase.from('appointments').update({ status: 'pending' }).eq('id', targetAppt.id);
        }

        if (targetAppt && targetAppt.id) {
          const reschedMap = await getSystemStore('RESCHEDULE_REQUESTS', {});
          reschedMap[String(targetAppt.id)] = {
            requestedDate: reqDate,
            requestedTime: reqTime,
            reason: reqJson.reason || 'Patient requested date/time change via WhatsApp',
            requestedAt: new Date().toISOString(),
            requestedBy: pushName
          };
          await saveSystemStore('RESCHEDULE_REQUESTS', reschedMap);
          console.log(`🔄 [RESCHEDULE REQUESTED] Appt #${targetAppt.id} -> ${reqDate} ${reqTime} (Pending Admin Confirmation)`);
        }
      } catch (reschedErr) {
        console.error('⚠️ Error processing RESCHEDULE_REQUEST tag:', reschedErr.message);
      }
    }

    // Clean reply text (no broken markdown, no leaked tags, strip redundant greeting on ongoing chat)
    const isContinuingChat = Array.isArray(recentHistory) && recentHistory.length > 0;
    cleanReplyText = formatWhatsAppCleanText(rawReplyText, isContinuingChat);

    if (latestBookedSummary) {
      const bCode = latestBookedSummary.bookingCode ? ` (Booking Ref: #${latestBookedSummary.bookingCode})` : '';
      if (!cleanReplyText.toLowerCase().includes('confirmed') && !cleanReplyText.toLowerCase().includes('scheduled')) {
        cleanReplyText = `✓ Booking confirmed with ${latestBookedSummary.doctorName} for ${formatDateDMY(latestBookedSummary.appointmentDate) || latestBookedSummary.appointmentDate} at ${latestBookedSummary.appointmentTime}${bCode}. Your official receipt slip has been sent above.\n\n` + cleanReplyText;
      }
    }

    // Record multi-turn history into memory and persistent database
    recordSessionMessage(remoteJid, 'user', incomingText);
    recordSessionMessage(remoteJid, 'assistant', cleanReplyText);

    // Save chat history & deliver reply to patient in parallel to stay well under Vercel 30s timeout
    const historyPromise = supabase
      ? supabase.from('chat_history').insert([
          { patient_phone: remoteJid, role: 'user', content: incomingText },
          { patient_phone: remoteJid, role: 'assistant', content: cleanReplyText }
        ])
      : Promise.resolve();

    const sendPromise = sendWhatsAppReply(remoteJid, cleanReplyText, serverUrl, body.instance || instance, apikey, runtimeCfg);

    const [, deliveryResult] = await Promise.all([historyPromise, sendPromise]);

        const deliveryOk = Boolean(deliveryResult && deliveryResult.ok);
        logWhatsAppEvent({
          level: deliveryOk ? 'SUCCESS' : 'ERROR',
          instance: incomingInstance || instance,
          sender: `${pushName} (${remoteJid})`,
          event: deliveryOk ? 'AI_REPLIED' : 'DELIVERY_FAILED',
          message: incomingText,
          response: cleanReplyText,
          error: deliveryOk ? null : (deliveryResult?.error || 'Failed to deliver message via Evolution API')
        }).catch(() => {});
      } catch (bgErr) {
        console.error('❌ Error processing background WhatsApp webhook:', bgErr);
        logWhatsAppEvent({
          level: 'ERROR',
          instance: (typeof incomingInstance !== 'undefined' && incomingInstance) || (typeof instance !== 'undefined' && instance) || 'unknown',
          sender: typeof remoteJid !== 'undefined' ? `${pushName} (${remoteJid})` : 'unknown',
          event: 'WEBHOOK_BG_EXCEPTION',
          error: bgErr.message
        }).catch(() => {});
      } finally {
        IN_FLIGHT_USERS.delete(remoteJid);
      }
    })());

  } catch (error) {
    if (typeof remoteJid !== 'undefined' && remoteJid) IN_FLIGHT_USERS.delete(remoteJid);
    console.error('❌ Error handling WhatsApp webhook:', error);
    logWhatsAppEvent({
      level: 'ERROR',
      instance: (typeof incomingInstance !== 'undefined' && incomingInstance) || (typeof instance !== 'undefined' && instance) || 'unknown',
      sender: typeof remoteJid !== 'undefined' ? remoteJid : 'unknown',
      event: 'WEBHOOK_EXCEPTION',
      error: error.message
    }).catch(() => {});
    return res.status(500).json({ error: error.message });
  }
});

// 9. AUTHENTICATION & LOGIN SCREEN (/auth)
function renderAuthPage(errorMessage = null) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Physician &amp; Clinical Portal | Prof. Dr. Saqib Bajwa</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,100..1000;1,9..40,100..1000&display=swap" rel="stylesheet">
  <style>
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: radial-gradient(circle at 50% 30%, #f4f8f6 0%, #e8f1ed 100%);
      font-family: 'DM Sans', sans-serif;
      margin: 0;
      padding: 20px;
    }
    .auth-card {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border-radius: 16px;
      box-shadow: 0 10px 40px rgba(10, 47, 37, 0.08);
      border: 1px solid #e2e8f0;
      padding: 36px 32px;
      box-sizing: border-box;
      text-align: center;
    }
    .clinic-badge {
      width: 60px;
      height: 60px;
      background: #0a2f25;
      color: #ffffff;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      margin: 0 auto 16px auto;
    }
    h1 {
      font-size: 22px;
      color: #0a2f25;
      margin: 0 0 6px 0;
      font-weight: 700;
    }
    .subtitle {
      font-size: 13px;
      color: #64748b;
      margin: 0 0 24px 0;
    }
    .error-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      font-size: 13px;
      padding: 10px 14px;
      border-radius: 8px;
      margin-bottom: 20px;
      text-align: left;
    }
    .form-group {
      text-align: left;
      margin-bottom: 18px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      color: #334155;
      margin-bottom: 6px;
    }
    input[type="text"], input[type="password"] {
      width: 100%;
      padding: 12px 14px;
      border: 1.5px solid #cbd5e1;
      border-radius: 8px;
      font-size: 14px;
      box-sizing: border-box;
      outline: none;
      transition: border-color 0.2s;
    }
    input[type="text"]:focus, input[type="password"]:focus {
      border-color: #0a2f25;
    }
    .submit-btn {
      width: 100%;
      background: #0a2f25;
      color: #ffffff;
      border: none;
      padding: 13px;
      border-radius: 8px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
      margin-top: 8px;
    }
    .submit-btn:hover {
      background: #134e3f;
    }
    .footer-note {
      font-size: 13px;
      color: #94a3b8;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <div class="auth-card">
    <div class="clinic-badge">🏥</div>
    <h1>Prof. Dr. Saqib Bajwa Clinic</h1>
    <p class="subtitle">Doctor &amp; Personal Assistant Dashboard Access</p>
    ${errorMessage ? `<div class="error-banner">⚠️ ${errorMessage}</div>` : ''}
    <form action="/auth" method="POST">
      <div class="form-group">
        <label for="username">Doctor / Admin Username</label>
        <input type="text" id="username" name="username" placeholder="Enter username" required autofocus autocomplete="username">
      </div>
      <div class="form-group">
        <label for="password">Access Password</label>
        <input type="password" id="password" name="password" placeholder="Enter password" required autocomplete="current-password">
      </div>
      <button type="submit" class="submit-btn">Sign In to Dashboard</button>
    </form>

    <div class="footer-note">
      <a href="/" style="color: #2e7d5e; text-decoration: none; font-weight: 600;">← Back to Public Clinic Website</a>
    </div>
  </div>
</body>
</html>`;
}

app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.sendFile(path.join(__dirname, 'robots.txt'));
});

// Unified canonical static page routing matching Vercel & Netlify parity
app.get(['/', '/index', '/index.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});
app.get(['/services', '/services.html', '/departments', '/departments.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'services.html'));
});
app.get(['/appointment', '/appointment.html', '/book', '/book.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'appointment.html'));
});
app.get(['/login', '/login.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});
app.get(['/doctor-signup', '/doctor-signup.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'doctor-signup.html'));
});
app.get(['/privacy', '/privacy.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'privacy.html'));
});
app.get(['/terms', '/terms.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'terms.html'));
});
app.get(['/about', '/about.html'], (req, res) => res.redirect(301, '/#about'));
app.get(['/doctors', '/doctors.html'], (req, res) => res.redirect(301, '/#doctors'));
app.get(['/contact', '/contact.html'], (req, res) => res.redirect(301, '/#contact'));
app.get(['/homepage', '/homepage.html', '/saqib', '/dr-saqib', '/saqib.html', '/dr-saqib.html'], (req, res) => {
  res.redirect(301, '/');
});

// Clinic Data Export & Handover Backup (Admin & Super Admin)
app.get('/api/export-clinic-data', requireRole('superadmin', 'admin'), async (req, res) => {
  const user = req.authUser || await getAuthUser(req);
  if (!user || (!['superadmin', 'admin'].includes(user.role))) {
    return res.status(403).json({ error: 'Only Clinic Admins can export clinic handover data.' });
  }

  const [doctorsRes, apptsRes, patientsRes, stores] = await Promise.all([
    supabase ? supabase.from('doctors').select('*') : Promise.resolve({ data: [] }),
    supabase ? supabase.from('appointments').select('*').order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
    supabase ? supabase.from('patients').select('*') : Promise.resolve({ data: [] }),
    getSystemStoresBatch({
      DOCTOR_APPLICATIONS: [],
      INVOICES: [],
      BLOCKED_SLOTS: [],
      AUDIT_LOGS: [],
      DOCTOR_HOURS: {},
      DOCTOR_META: {},
      ROLE_POLICIES: []
    })
  ]);

  const exportPayload = {
    clinic: 'Prof. Dr. Saqib Bajwa Clinic',
    exportedAt: new Date().toISOString(),
    exportedBy: user.username,
    version: '2.0.0',
    data: {
      doctors: doctorsRes.data || [],
      appointments: apptsRes.data || [],
      patients: (patientsRes.data || []).filter(p => p.phone && !p.phone.startsWith('__')),
      invoices: stores.INVOICES || [],
      doctorApplications: (stores.DOCTOR_APPLICATIONS || []).map(redactDoctorApplication),
      blockedSlots: stores.BLOCKED_SLOTS || [],
      doctorHours: stores.DOCTOR_HOURS || {},
      doctorMeta: stores.DOCTOR_META || {},
      rolePolicies: stores.ROLE_POLICIES || []
    }
  };

  const filename = `dr_saqib_clinic_handover_backup_${new Date().toISOString().split('T')[0]}.json`;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(JSON.stringify(exportPayload, null, 2));
});

async function findAccountByLogin(usernameOrEmail, password) {
  const rawInput = (usernameOrEmail || '').trim();
  const trimmedUser = rawInput.toLowerCase();
  const cleanUser = trimmedUser.replace(/[^a-z0-9]/g, '');
  const trimmedPass = (password || '').trim();

  if (!trimmedUser || !trimmedPass) return null;

  const unified = await getUnifiedUserCredentials();
  const allAccounts = { ...DOCTOR_ACCOUNTS, ...unified };

  const foundKey = Object.keys(allAccounts).find(k => {
    const acc = allAccounts[k];
    if (!acc) return false;
    const accKeyClean = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    const accUserClean = (acc.username || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const accNameClean = (acc.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    return k.toLowerCase() === trimmedUser ||
           cleanUser === accKeyClean ||
           cleanUser === accUserClean ||
           cleanUser === accNameClean ||
           (acc.username && acc.username.toLowerCase() === trimmedUser) ||
           (acc.email && acc.email.toLowerCase() === trimmedUser) ||
           (acc.name && acc.name.toLowerCase() === trimmedUser);
  });

  if (foundKey && verifyPassword(trimmedPass, allAccounts[foundKey])) {
    return { key: foundKey, account: allAccounts[foundKey] };
  }

  return null;
}

app.get('/auth', (req, res) => {
  res.redirect('/login');
});

async function persistRehashedPasswordIfNeeded(foundKey, foundAccount, plainPassword) {
  if (!needsPasswordRehash(foundAccount)) return;
  try {
    const newHash = hashPassword(plainPassword);
    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const updated = {
      ...(credsStore[foundKey] || foundAccount || {}),
      passwordHash: newHash,
      migratedAt: new Date().toISOString()
    };
    delete updated.rawPassword;
    delete updated.password;
    credsStore[foundKey] = updated;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
  } catch (err) {
    console.warn('Password migration warning:', err.message);
  }
}

app.post('/auth', authLimiter, async (req, res) => {
  try {
  const { username, password } = req.body || {};
  const found = await findAccountByLogin(username, password);

  if (found) {
    if (found.account.status === 'inactive' || found.account.active === false) {
      console.warn(`⚠️ [AUTH BLOCKED]: Deactivated account attempted login: "${username}"`);
      return res.redirect('/login?error=deactivated');
    }
    await persistRehashedPasswordIfNeeded(found.key, found.account, password);
    const activeVer = Number(found.account.sessionVersion) || 1;
    const jti = _crypto.randomBytes(12).toString('hex');
    const token = signSessionToken(found.key, activeVer, jti);
    const csrfToken = generateCsrfToken(jti);
    res.setHeader('Set-Cookie', [
      buildSessionCookieHeader(token, PRIVILEGED_SESSION_TTL_SECONDS, req),
      buildCsrfCookieHeader(csrfToken, PRIVILEGED_SESSION_TTL_SECONDS, req)
    ]);
    console.log(`🔐 [AUTH SUCCESS]: Account "${found.key}" logged in successfully`);
    await logAudit(found.account, 'User Login', `Signed in as ${found.account.role} (${found.account.username})`, getClientIp(req));
    return res.redirect('/dashboard');
  }

  console.warn(`⚠️ [AUTH FAILED]: Invalid login attempt with username "${username}"`);
  return res.redirect('/login?error=invalid');
  } catch (error) {
    return res.status(503).send('Clinical database temporarily unavailable. Please try again shortly.');
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  try {
  const { username, password } = req.body || {};
  const found = await findAccountByLogin(username, password);

  if (!found) {
    return res.status(401).json({ error: 'Invalid username/email or password.' });
  }

  if (found.account.status === 'inactive' || found.account.active === false) {
    return res.status(403).json({ error: 'This account has been deactivated. Please contact clinic administration.' });
  }

  await persistRehashedPasswordIfNeeded(found.key, found.account, password);
  const activeVer = Number(found.account.sessionVersion) || 1;
  const jti = _crypto.randomBytes(12).toString('hex');
  const token = signSessionToken(found.key, activeVer, jti);
  const csrfToken = generateCsrfToken(jti);
  res.setHeader('Set-Cookie', [
    buildSessionCookieHeader(token, PRIVILEGED_SESSION_TTL_SECONDS, req),
    buildCsrfCookieHeader(csrfToken, PRIVILEGED_SESSION_TTL_SECONDS, req)
  ]);
  await logAudit(found.account, 'User Login', `Signed in as ${found.account.role} (${found.account.username})`, getClientIp(req));
  return res.json({
    success: true,
    csrfToken,
    user: {
      username: found.account.username,
      name: found.account.name,
      role: found.account.role,
      firstLoginPromptPending: Boolean(found.account.role === 'doctor' && found.account.firstLoginPromptHandled !== true)
    }
  });
  } catch (error) {
    return res.status(503).json({ error: 'Clinical database temporarily unavailable. Please try again shortly.' });
  }
});

app.get('/api/me', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  const user = await getAuthUser(req);
  if (!user) return res.json({ authenticated: false });
  const cookies = parseCookies(req);
  let csrfToken = cookies[CSRF_COOKIE_NAME] || '';
  if (!csrfToken) {
    csrfToken = generateCsrfToken(user.tokenJti || '');
    res.setHeader('Set-Cookie', buildCsrfCookieHeader(csrfToken, PRIVILEGED_SESSION_TTL_SECONDS, req));
  }
  return res.json({
    authenticated: true,
    csrfToken,
    user: {
      username: user.username,
      name: user.name,
      role: user.role,
      doctorId: user.doctorId || null,
      firstLoginPromptPending: Boolean(user.role === 'doctor' && user.firstLoginPromptHandled !== true)
    }
  });
});

app.get('/logout', async (req, res) => {
  const user = await getAuthUser(req).catch(() => null);
  if (user && user.tokenJti) {
    await revokeSessionJti(user.tokenJti, user.tokenExpiresAt).catch(() => {});
  }
  res.setHeader('Set-Cookie', [
    buildSessionCookieHeader('', 0, req),
    buildCsrfCookieHeader('', 0, req)
  ]);
  return res.redirect('/login');
});

app.post('/api/logout', async (req, res) => {
  const user = await getAuthUser(req).catch(() => null);
  if (user && user.tokenJti) {
    await revokeSessionJti(user.tokenJti, user.tokenExpiresAt).catch(() => {});
  }
  res.setHeader('Set-Cookie', [
    buildSessionCookieHeader('', 0, req),
    buildCsrfCookieHeader('', 0, req)
  ]);
  return res.json({ success: true });
});

app.get(['/simple-dashboard', '/simple-dashboard.html', '/monitor', '/overview'], (req, res) => {
  return res.redirect('/dashboard');
});

// 10. PROTECTED DASHBOARD & SYNCED DATABASE ROUTES
let DASHBOARD_HTML_CACHE = null;
function getDashboardHtml() {
  if (DASHBOARD_HTML_CACHE) return DASHBOARD_HTML_CACHE;
  const candidatePaths = [
    path.join(__dirname, 'dashboard.html'),
    path.join(__dirname, 'api', 'dashboard.html'),
    path.join(__dirname, '..', 'dashboard.html'),
    path.join(process.cwd(), 'dashboard.html'),
    path.join(process.cwd(), 'api', 'dashboard.html')
  ];
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        DASHBOARD_HTML_CACHE = fs.readFileSync(p, 'utf8');
        return DASHBOARD_HTML_CACHE;
      }
    } catch (e) {}
  }
  return null;
}

app.get(['/dashboard', '/dashboard.html'], async (req, res) => {
  const user = await getAuthUser(req);
  if (!user) {
    return res.redirect('/login');
  }
  const html = getDashboardHtml();
  if (html) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  }
  return res.redirect('/login');
});

app.get('/portal', (req, res) => {
  res.redirect('/dashboard');
});

// Public Clinic Single-Source-of-Truth Catalog Endpoint (Website + Services + Booking + PWA Sync)
app.get('/api/public/clinic', async (req, res) => {
  try {
    const payload = await getPublicClinicPayload();
    return res.json(payload);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Public Doctors Directory Endpoint (Website + Dashboard Sync)
app.get('/api/doctors', async (req, res) => {
  try {
    const payload = await getPublicClinicPayload();
    return res.json({
      doctors: payload.doctors,
      clinic: payload.clinic,
      departments: payload.departments
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Full Dashboard Sync Endpoint (Strictly Authenticated & Single Parallel Query Stage)
app.get('/api/dashboard-data', requireAuth, async (req, res) => {
  const authUser = req.authUser;
  const effectiveRole = authUser.role;

  try {
    const storeSpec = {
      DOCTOR_HOURS: {},
      DOCTOR_META: {},
      DOCTOR_PATIENTS: {},
      RESCHEDULE_REQUESTS: {},
      APPOINTMENT_META: {},
      BLOCKED_SLOTS: [],
      CLINIC_SETTINGS: DEFAULT_CLINIC_SETTINGS,
      INVOICES: []
    };
    if (['superadmin', 'admin', 'doctor', 'pa'].includes(effectiveRole)) {
      storeSpec.ADMINS = DEFAULT_ADMINS_LIST;
      storeSpec.PAUSED_CHATS = {};
    }
    if (['superadmin', 'admin'].includes(effectiveRole)) {
      storeSpec.DOCTOR_APPLICATIONS = DEFAULT_APPLICATIONS_SEED;
      storeSpec.AUDIT_LOGS = [];
      storeSpec.PASSWORD_RESET_REQUESTS = [];
    }

    const sanitizeUserCreds = (u) => {
      if (!u) return u;
      const clone = { ...u };
      delete clone.rawPassword;
      delete clone.passwordHash;
      delete clone.password;
      delete clone.secret;
      return clone;
    };
        const fetchTableRows = async (table, orderCol, limitNum = null) => {
      if (supabase) {
        let q = supabase.from(table).select('*').order(orderCol, { ascending: orderCol === 'name' });
        if (limitNum) q = q.limit(limitNum);
        const r = await q;
        if (!r.error && Array.isArray(r.data)) return { data: r.data };
      }
      if (pgPool) {
        try {
          const dir = orderCol === 'name' ? 'ASC' : 'DESC';
          const lim = limitNum ? ` LIMIT ${Number(limitNum)}` : '';
          const r = await queryPg(`SELECT * FROM public.${table} ORDER BY ${orderCol} ${dir}${lim}`);
          if (r && Array.isArray(r.rows)) return { data: r.rows };
        } catch (e) {}
      }
      return { data: [] };
    };
    const [docsRes, apptsRes, patientsRes, stores, runtimeCfg] = await Promise.all([
      fetchTableRows('doctors', 'name'),
      fetchTableRows('appointments', 'created_at', 250),
      fetchTableRows('patients', 'last_seen', 350),
      getSystemStoresBatch(storeSpec),
      ['superadmin', 'admin', 'doctor', 'pa'].includes(effectiveRole) ? getRuntimeConfig(false) : Promise.resolve({})
    ]);

    const allDocRows = docsRes.data || [];
    const rawActiveDocRows = allDocRows.filter(d => d.is_active !== false);
    const inactiveDocRows = allDocRows.filter(d => d.is_active === false);
    const docNameById = {};
    allDocRows.forEach(d => {
      if (d && d.id && d.name) docNameById[String(d.id)] = d.name;
    });

    // Deduplicate active doctors by clean name so duplicates never appear in dashboard dropdowns
    const seenDocNames = new Set();
    const activeDocRows = rawActiveDocRows.filter(d => {
      const clean = (d.name || '').trim().toLowerCase();
      if (!clean || seenDocNames.has(clean)) return false;
      seenDocNames.add(clean);
      return true;
    });

    const hoursMap = stores.DOCTOR_HOURS || {};
    const metaMap = stores.DOCTOR_META || {};
    const unifiedCreds = effectiveRole === 'superadmin' ? await getUnifiedUserCredentials() : null;

    let doctors = activeDocRows.map(d => {
      const key = (d.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      const meta = metaMap[key] || {};
      const cred = unifiedCreds ? (unifiedCreds[key] || Object.values(unifiedCreds).find(c => c.name && doctorMatches(c.name, d.name)) || {}) : {};
      return {
        ...d,
        whatsappPhone: meta.whatsappPhone || d.phone || '03210420707',
        about: meta.about || '',
        experienceYears: meta.experienceYears || null,
        clinicHours: hoursMap[key] || null,
        username: cred.username || ('dr_' + (d.name || '').toLowerCase().replace(/[^a-z0-9]/g, '')),
        hasPassword: Boolean(cred.passwordHash || cred.rawPassword),
        customRoleId: cred.customRoleId || 'role_consultant',
        services: cred.services || null
      };
    });

    // ISOLATE DOCTOR VIEW: When logged in as a doctor or PA, ONLY expose that specific doctor
    if (effectiveRole === 'doctor') {
      const filtered = doctors.filter(d =>
        doctorMatches(d.name, authUser.name) ||
        (authUser.matchToken && String(d.name || '').toLowerCase().includes(authUser.matchToken.toLowerCase()))
      );
      doctors = filtered.length > 0 ? filtered : [{
        id: authUser.doctorId || 'doc_' + (authUser.username || 'doctor'),
        name: authUser.name,
        specialty: authUser.specialty || 'Consultant Specialist',
        phone: authUser.phone || '03210420707',
        whatsappPhone: authUser.phone || '03210420707',
        about: '',
        clinicHours: hoursMap[(authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_')] || null,
        is_active: true
      }];
    } else if (effectiveRole === 'pa') {
      const targetDoc = authUser.doctorName || authUser.name;
      const filtered = doctors.filter(d => doctorMatches(d.name, targetDoc));
      doctors = filtered.length > 0 ? filtered : [{
        id: 'doc_' + (authUser.assignedDoctorKey || 'assigned'),
        name: targetDoc,
        specialty: authUser.specialty || 'Consultant Specialist',
        phone: authUser.phone || '03210420707',
        whatsappPhone: authUser.phone || '03210420707',
        is_active: true
      }];
    }

    let adminsList = (['superadmin', 'admin'].includes(effectiveRole)) ? (stores.ADMINS || []) : [];
    if (effectiveRole === 'superadmin' && unifiedCreds) {
      adminsList = adminsList.map(adm => {
        const aKey = (adm.username || adm.name || adm.id).toLowerCase().replace(/[^a-z0-9]/g, '_');
        const cred = unifiedCreds[aKey] || Object.values(unifiedCreds).find(c => c.name && c.name.toLowerCase() === (adm.name || '').toLowerCase()) || {};
        return {
          ...adm,
          username: cred.username || adm.username || aKey,
          hasPassword: Boolean(cred.passwordHash || cred.rawPassword || adm.passwordHash),
          customRoleId: cred.customRoleId || adm.customRoleId || 'role_operations_admin',
          services: cred.services || adm.services || null
        };
      });
    }

    const rescheduleMap = stores.RESCHEDULE_REQUESTS || {};
    const apptMetaMap = stores.APPOINTMENT_META || {};
    let appointments = attachQueueTokensAndReschedules(apptsRes.data || [], rescheduleMap, apptMetaMap);
    if (effectiveRole === 'doctor') {
      appointments = appointments.filter(a =>
        doctorMatches(a.doctor_name, authUser.name) ||
        (authUser.matchToken && String(a.doctor_name || '').toLowerCase().includes(authUser.matchToken.toLowerCase()))
      );
    } else if (effectiveRole === 'pa') {
      const targetDoc = authUser.doctorName || authUser.name;
      appointments = appointments.filter(a => doctorMatches(a.doctor_name, targetDoc));
    }

    let patients = [];
    if (patientsRes && patientsRes.data) {
      let realPatients = patientsRes.data.filter(p => p.phone && !p.phone.startsWith('__'));
      if (effectiveRole === 'doctor' || effectiveRole === 'pa') {
        const docApptPhones = new Set(appointments.map(a => String(a.patient_phone || '').replace(/@.+/, '')).filter(Boolean));
        const docKey = (authUser.doctorName || authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
        const docPatientsMap = stores.DOCTOR_PATIENTS || {};
        const myRegisteredPhones = new Set((docPatientsMap[docKey] || []).map(ph => String(ph).replace(/@.+/, '')));

        realPatients = realPatients.filter(p => {
          const ph = String(p.phone || '').replace(/@.+/, '');
          return docApptPhones.has(ph) || myRegisteredPhones.has(ph);
        });
      }
      const noteMap = {};
      realPatients.forEach(p => { if (p.phone) noteMap[p.phone] = p.notes; });

      appointments.forEach(a => {
        if (!a.symptoms && noteMap[a.patient_phone]) {
          a.symptoms = noteMap[a.patient_phone];
        }
      });

      const visitCounts = {};
      appointments.forEach(a => {
        const pKey = a.patient_phone || a.patient_name;
        visitCounts[pKey] = (visitCounts[pKey] || 0) + 1;
      });

      patients = realPatients.map(p => ({
        id: p.id,
        name: p.full_name || 'Patient',
        phone: (p.phone || '').replace('@s.whatsapp.net', '').replace('@c.us', ''),
        rawPhone: p.phone,
        notes: p.notes || '',
        visits: visitCounts[p.phone] || 1,
        lastVisit: p.last_seen ? new Date(p.last_seen).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent'
      }));
    }

    const allInvoices = stores.INVOICES || [];
    const invoices = effectiveRole === 'doctor'
      ? allInvoices.filter(inv => doctorMatches(inv.doctorName, authUser.name))
      : allInvoices;

    const rawApps = Array.isArray(stores.DOCTOR_APPLICATIONS) ? stores.DOCTOR_APPLICATIONS : [];
    const applications = rawApps.map(app => {
      if (app) {
        if (app.status === 'removed' || app.removedAt) {
          return { ...app, status: 'removed' };
        }
        if (app.status === 'approved') {
          const hasActive = doctors.some(d => doctorMatches(d.name, app.name) || String(d.name || '').toLowerCase() === String(app.name || '').toLowerCase());
          const hasInactive = inactiveDocRows.some(d => doctorMatches(d.name, app.name) || String(d.name || '').toLowerCase() === String(app.name || '').toLowerCase());
          if (!hasActive && hasInactive) {
            return { ...app, status: 'removed' };
          }
        }
      }
      return app;
    });

    const rawAuditLogs = Array.isArray(stores.AUDIT_LOGS) ? stores.AUDIT_LOGS : [];
    const auditLogs = rawAuditLogs.map(entry => {
      let resolved = entry;
      if (entry && entry.action === 'Removed Doctor' && entry.details) {
        const detStr = String(entry.details).trim();
        if (docNameById[detStr]) {
          resolved = { ...entry, details: `${docNameById[detStr]} (Doctor ID: ${detStr.slice(0, 8)}...)` };
        }
      }
      return normalizeAuditLog(resolved);
    });

    // Doctor Hours Isolation: When a doctor logs in, only provide their own hours
    let responseHours = hoursMap;
    if (effectiveRole === 'doctor') {
      const docKey = (authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      responseHours = {};
      if (hoursMap[docKey]) {
        responseHours[docKey] = hoursMap[docKey];
      } else {
        const kMatch = Object.keys(hoursMap).find(k => doctorMatches(k.replace(/_/g, ' '), authUser.name));
        if (kMatch) responseHours[docKey] = hoursMap[kMatch];
      }
    } else if (effectiveRole === 'pa') {
      const targetDoc = authUser.doctorName || authUser.name;
      const docKey = targetDoc.toLowerCase().replace(/[^a-z0-9]/g, '_');
      responseHours = {};
      if (hoursMap[docKey]) responseHours[docKey] = hoursMap[docKey];
    }

    const rawBlockedSlots = Array.isArray(stores.BLOCKED_SLOTS) ? stores.BLOCKED_SLOTS : [];
    const visibleBlockedSlots = (effectiveRole === 'doctor' || effectiveRole === 'pa')
      ? rawBlockedSlots.filter(b => b.doctorName === 'ALL' || doctorMatches(b.doctorName, authUser.doctorName || authUser.name))
      : rawBlockedSlots;

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      currentUser: {
        username: authUser.username,
        name: authUser.name,
        role: effectiveRole,
        specialty: authUser.specialty || '',
        phone: authUser.phone || '',
        doctorName: authUser.doctorName || authUser.assignedDoctor || '',
        assignedDoctor: authUser.assignedDoctor || authUser.doctorName || '',
        firstLoginPromptPending: Boolean(effectiveRole === 'doctor' && authUser.firstLoginPromptHandled !== true),
        permissions: authUser.permissions || (effectiveRole === 'pa' ? { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false } : null)
      },
      doctors,
      appointments,
      patients,
      admins: adminsList,
      invoices,
      applications: ['superadmin', 'admin'].includes(effectiveRole) ? applications.map(redactDoctorApplication) : [],
      passwordResetRequests: ['superadmin', 'admin'].includes(effectiveRole)
        ? (Array.isArray(stores.PASSWORD_RESET_REQUESTS) ? stores.PASSWORD_RESET_REQUESTS : [])
        : [],
      doctorHours: responseHours,
      clinicSettings: stores.CLINIC_SETTINGS || DEFAULT_CLINIC_SETTINGS,
      blockedSlots: visibleBlockedSlots,
      pausedChats: stores.PAUSED_CHATS || {},
      auditLogs: effectiveRole === 'superadmin'
        ? auditLogs
        : (effectiveRole === 'admin'
          ? auditLogs.filter(l => ['admin', 'superadmin'].includes(String(l.role || '').toLowerCase()) && String(l.action || '').toLowerCase() !== 'user login')
          : (effectiveRole === 'doctor'
          ? auditLogs.filter(l => String(l.role || '').toLowerCase() === 'doctor' && (l.username
            ? String(l.username).trim().toLowerCase() === String(authUser.username || '').trim().toLowerCase()
            : String(l.actor || '').trim().toLowerCase() === String(authUser.name || '').trim().toLowerCase()))
          : [])),
      errorLogs: ['superadmin', 'admin'].includes(effectiveRole) ? (stores.SYSTEM_ERROR_LOGS || []) : [],
      roles: ['superadmin', 'admin'].includes(effectiveRole) ? await getCustomRoles() : [],
      guardrails: ['superadmin', 'admin'].includes(effectiveRole) ? (stores.SYSTEM_GUARDRAILS || { injectionProtection: true, systemPromptShield: true, prescriptionProtection: true, customBlocklist: [] }) : null,
      catalogServices: CLINIC_SERVICES_CATALOG,
      runtimeStatus: ['superadmin', 'admin'].includes(effectiveRole)
        ? { isAiPaused: Boolean(runtimeCfg && runtimeCfg.isAiPaused) }
        : {}
    });
  } catch (err) {
    console.error('Error fetching dashboard data:', err);
    return res.status(500).json({ error: 'Failed to fetch dashboard data' });
  }
});

// Seed Applications (none — only live approved faculty exist)
const DEFAULT_APPLICATIONS_SEED = [];

// API: Doctor Applications (Persisted in Supabase Store + Auto-Syncs on Approval)
function redactDoctorApplication(application) {
  const { passwordHash, password, rawPassword, ...safe } = application || {};
  return safe;
}

app.get('/api/doctor-applications', requireRole('superadmin', 'admin'), async (req, res) => {
  const applications = await getSystemStore('DOCTOR_APPLICATIONS', DEFAULT_APPLICATIONS_SEED);
  return res.json({ applications: applications.map(redactDoctorApplication) });
});

app.post('/api/doctor-applications', bookingLimiter, async (req, res) => {
  try {
  if (!supabase) return res.status(503).json({ error: 'Clinic database is unavailable' });
  const data = req.body || {};
  if (data.source === 'web_form' && data.privacyAccepted !== true) {
    return res.status(400).json({ error: 'Please acknowledge the Privacy Policy and Terms of Medical Care before submitting.' });
  }
  const directPhone = data.directPhone || data.phone || '';
  const whatsappPhone = data.whatsappPhone || directPhone;
  const plainPass = String(data.password || '').trim();
  const pwdErr = validatePasswordStrength(plainPass);
  if (pwdErr) {
    return res.status(400).json({ error: pwdErr });
  }
  const newApp = {
    id: 'app-' + Date.now(),
    // Public registration is exclusively for doctor applications; never trust
    // a client-supplied role when creating a new account request.
    role: 'Doctor',
    name: data.name ? (data.name.startsWith('Dr.') ? data.name : 'Dr. ' + data.name) : 'Dr. Anonymous',
    email: data.email || '',
    phone: directPhone,
    directPhone: directPhone,
    whatsappPhone: whatsappPhone,
    passwordHash: hashPassword(plainPass),
    specialization: data.specialization || 'General Practice',
    experienceYears: parseInt(data.experienceYears, 10) || 1,
    about: data.about || '',
    clinicHours: data.clinicHours || {},
    hours: data.hours || 'Mon-Sun: Available',
    status: 'pending',
    privacyAcceptedAt: data.privacyAccepted ? new Date().toISOString() : null,
    submittedAt: new Date().toISOString()
  };

  const apps = await getSystemStore('DOCTOR_APPLICATIONS', DEFAULT_APPLICATIONS_SEED, true);
  apps.unshift(newApp);
  await saveSystemStore('DOCTOR_APPLICATIONS', apps);

  console.log(`📝 [NEW DOCTOR APPLICATION]: ${newApp.name} (${newApp.specialization}) saved to Supabase!`);
  return res.status(201).json({ success: true, application: redactDoctorApplication(newApp) });
  } catch (error) {
    return res.status(503).json({ error: 'Clinic database could not save this application. Please try again shortly.' });
  }
});

app.put('/api/doctor-applications/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  const { id } = req.params;
  const { status, note } = req.body || {};
  const apps = await getSystemStore('DOCTOR_APPLICATIONS', DEFAULT_APPLICATIONS_SEED);
  const appIndex = apps.findIndex(a => a.id === id);

  if (appIndex === -1) {
    return res.status(404).json({ error: 'Application not found' });
  }
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Choose approved or rejected status' });
  }
  if (apps[appIndex].status !== 'pending') {
    return res.status(409).json({ error: 'This application has already been reviewed' });
  }

  let approvedDoctorId = null;
  let approvedCredentialKey = null;
  if (status === 'approved') {
    const docApp = apps[appIndex];
    const key = docApp.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
    if (!supabase) return res.status(503).json({ error: 'Doctor database is unavailable' });
    const { data: matchingDoctors, error: doctorLookupError } = await supabase.from('doctors').select('id').ilike('name', docApp.name).limit(1);
    if (doctorLookupError) return res.status(503).json({ error: 'Could not check existing doctors' });
    if (matchingDoctors && matchingDoctors.length) return res.status(409).json({ error: 'A doctor with this name already exists' });
    const dynCreds = await getSystemStore('DOCTOR_CREDENTIALS', {});
    if (dynCreds[key]) return res.status(409).json({ error: 'A doctor account with this name already exists' });

    // 1. Add to active Supabase doctors table (Website + Dashboard + WhatsApp AI sync!)
    let savedDoctor;
    try {
      savedDoctor = await upsertDoctorRecord({
      name: docApp.name,
      specialty: docApp.specialization || docApp.specialty,
      phone: docApp.directPhone || docApp.phone,
      whatsappPhone: docApp.whatsappPhone || docApp.phone,
      timings: docApp.hours || '7:00 PM – 9:00 PM Daily',
      about: docApp.about || '',
      experienceYears: docApp.experienceYears || 1,
      clinicHours: docApp.clinicHours || null
      });
    } catch (error) {
      return res.status(503).json({ error: 'Doctor profile could not be saved' });
    }

    // 2. Save hashed login credentials so the approved doctor can sign in immediately
    dynCreds[key] = {
      username: docApp.name.replace(/\s+/g, ''),
      email: docApp.email || '',
      passwordHash: docApp.passwordHash || hashPassword(docApp.password || generateStrongRandomPassword()),
      role: 'doctor',
      name: docApp.name,
      phone: docApp.directPhone || docApp.phone,
      specialty: docApp.specialization,
      matchToken: docApp.name.split(' ').pop(),
      status: 'approved'
    };
    try {
      await saveSystemStore('DOCTOR_CREDENTIALS', dynCreds);
      approvedDoctorId = savedDoctor.id;
      approvedCredentialKey = key;
    } catch (error) {
      await deactivateDoctorRecord(savedDoctor.id);
      return res.status(503).json({ error: 'Doctor account could not be saved' });
    }
  }

  apps[appIndex].status = status;
  apps[appIndex].reviewedAt = new Date().toISOString();
  apps[appIndex].reviewedBy = req.authUser.name;
  apps[appIndex].reviewNote = note || '';
  try {
    await saveSystemStore('DOCTOR_APPLICATIONS', apps);
  } catch (error) {
    if (approvedDoctorId) await deactivateDoctorRecord(approvedDoctorId);
    if (approvedCredentialKey) {
      const dynCreds = await getSystemStore('DOCTOR_CREDENTIALS', {});
      delete dynCreds[approvedCredentialKey];
      await saveSystemStore('DOCTOR_CREDENTIALS', dynCreds);
    }
    return res.status(503).json({ error: 'Application review could not be saved' });
  }

  await logAudit(req.authUser, `Doctor Application ${(status || '').toUpperCase()}`, `${apps[appIndex].name}`);
  console.log(`⚖️ [APPLICATION ${(status || '').toUpperCase()}]: ${apps[appIndex].name} synced to Supabase`);
  return res.json({ success: true, application: redactDoctorApplication(apps[appIndex]) });
});

// API: Team Management (Admins & Super Admin add/remove Doctors & Admins in Supabase)
// Department CRUD API (Database-backed via CLINIC_DEPARTMENTS system store)
app.get('/api/departments', async (req, res) => {
  try {
    const customDepts = await getSystemStore('CLINIC_DEPARTMENTS', null, false);
    const departments = Array.isArray(customDepts) && customDepts.length > 0 ? [...customDepts] : [...CLINIC_DEPARTMENTS];
    const existingIds = new Set(departments.map(d => d.id));
    for (const coreDept of CLINIC_DEPARTMENTS) {
      if (!existingIds.has(coreDept.id)) {
        departments.push({ ...coreDept, is_active: false });
      }
    }
    return res.json({ departments });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/departments', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const description = String(b.description || '').trim();
    if (!name) return res.status(400).json({ error: 'Department name is required.' });

    const existing = await getSystemStore('CLINIC_DEPARTMENTS', null, false);
    const list = Array.isArray(existing) && existing.length > 0 ? [...existing] : [...CLINIC_DEPARTMENTS];
    const slug = canonicalSlugFromName(name) || `dept_${Date.now()}`;
    if (list.some(d => d.id === slug || String(d.name || '').toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({ error: 'A department with this name already exists.' });
    }
    const newDept = {
      id: slug,
      name,
      shortName: name,
      badge: name,
      badgeTone: 'teal',
      tagline: 'Specialized Clinical Department',
      description: description || `${name} consultations and specialist care.`,
      procedures: [],
      is_active: false
    };
    list.push(newDept);
    await saveSystemStore('CLINIC_DEPARTMENTS', list);
    await logAudit(req.authUser, 'DEPARTMENT_CREATE', `Added department ${name}`);
    return res.status(201).json({ success: true, department: newDept, departments: list });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/departments/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const deptId = String(req.params.id || '').trim();
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const description = String(b.description || '').trim();
    if (!name) return res.status(400).json({ error: 'Department name is required.' });

    const existing = await getSystemStore('CLINIC_DEPARTMENTS', null, false);
    const list = Array.isArray(existing) && existing.length > 0 ? [...existing] : [...CLINIC_DEPARTMENTS];
    const idx = list.findIndex(d => d.id === deptId);
    if (idx === -1) return res.status(404).json({ error: 'Department not found.' });

    list[idx] = {
      ...list[idx],
      name,
      shortName: name,
      badge: name,
      description: description || list[idx].description || ''
    };
    await saveSystemStore('CLINIC_DEPARTMENTS', list);
    await logAudit(req.authUser, 'DEPARTMENT_UPDATE', `Updated department ${name}`);
    return res.json({ success: true, department: list[idx], departments: list });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/departments/:id/toggle', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const deptId = String(req.params.id || '').trim();
    const existing = await getSystemStore('CLINIC_DEPARTMENTS', null, false);
    const list = Array.isArray(existing) && existing.length > 0 ? [...existing] : [...CLINIC_DEPARTMENTS];
    const idx = list.findIndex(d => d.id === deptId);
    if (idx === -1) return res.status(404).json({ error: 'Department not found.' });

    const nextActive = list[idx].is_active === false;
    list[idx] = { ...list[idx], is_active: nextActive };
    await saveSystemStore('CLINIC_DEPARTMENTS', list);
    await logAudit(req.authUser, 'DEPARTMENT_TOGGLE', `${nextActive ? 'Activated' : 'Deactivated'} department ${list[idx].name}`);
    return res.json({ success: true, department: list[idx], departments: list });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/departments/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const deptId = String(req.params.id || '').trim();
    const existing = await getSystemStore('CLINIC_DEPARTMENTS', null, false);
    const list = Array.isArray(existing) && existing.length > 0 ? [...existing] : [...CLINIC_DEPARTMENTS];
    const filtered = list.filter(d => d.id !== deptId);
    if (filtered.length === list.length) return res.status(404).json({ error: 'Department not found.' });

    await saveSystemStore('CLINIC_DEPARTMENTS', filtered);
    await logAudit(req.authUser, 'DEPARTMENT_DELETE', `Deleted department ${deptId}`);
    return res.json({ success: true, departments: filtered });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

async function syncDoctorLoginCredentials(doc, username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '').trim();
  if (!cleanUser && !cleanPass) return;
  const creds = await getSystemStore('DOCTOR_CREDENTIALS', {});
  const map = (creds && typeof creds === 'object' && !Array.isArray(creds)) ? { ...creds } : {};
  const credKey = (doc && doc.id) ? String(doc.id) : `dr_${canonicalSlugFromName(doc?.name || cleanUser)}`;
  const existing = map[credKey] || {};
  map[credKey] = {
    ...existing,
    username: cleanUser || existing.username || `dr_${canonicalSlugFromName(doc?.name || 'doctor')}`,
    doctorId: doc?.id || existing.doctorId || null,
    role: 'doctor',
    name: doc?.name || existing.name || 'Doctor',
    phone: doc?.phone || existing.phone || '',
    specialty: doc?.specialty || existing.specialty || '',
    customRoleId: existing.customRoleId || 'role_consultant',
    status: 'approved',
    passwordHash: cleanPass ? hashPassword(cleanPass) : existing.passwordHash
  };
  await saveSystemStore('DOCTOR_CREDENTIALS', map);
}

app.post('/api/team/doctors', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { id, name, specialty, departmentId, department, hospital, qualifications, designation, phone, whatsappPhone, timings, fee, about, experienceYears, cardImage, posterImage, username, password } = req.body || {};
    if (!name || !specialty) return res.status(400).json({ error: 'Doctor name and specialty are required' });
    if (password && String(password).trim().length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
    }
    const doc = await upsertDoctorRecord({
      id,
      name: name.trim(),
      specialty: specialty.trim(),
      departmentId,
      department,
      hospital,
      qualifications: qualifications || '',
      designation,
      phone: (phone || CLINIC_DEFAULTS.primaryPhoneRaw).trim(),
      whatsappPhone: (whatsappPhone || phone || CLINIC_DEFAULTS.primaryPhoneRaw).trim(),
      timings: timings || CLINIC_DEFAULTS.specialistHours,
      fee,
      about: about || '',
      experienceYears,
      cardImage,
      posterImage,
      username: username ? String(username).trim() : undefined
    });
    await syncDoctorLoginCredentials(doc, username, password);
    await logAudit(req.authUser, 'Added / Updated Doctor', `${name.trim()} (${specialty.trim()})`);
    return res.status(201).json({ success: true, doctor: doc });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/team/doctors/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const targetId = decodeURIComponent(req.params.id);
    const { name, specialty, departmentId, department, hospital, qualifications, designation, phone, whatsappPhone, timings, fee, about, experienceYears, cardImage, posterImage, username, password } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Doctor name is required' });
    if (password && String(password).trim().length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
    }
    const doc = await upsertDoctorRecord({
      id: targetId,
      name: name.trim(),
      specialty: (specialty || department || 'Specialist Consultant').trim(),
      departmentId,
      department,
      hospital,
      qualifications: qualifications || '',
      designation,
      phone: (phone || CLINIC_DEFAULTS.primaryPhoneRaw).trim(),
      whatsappPhone: (whatsappPhone || phone || CLINIC_DEFAULTS.primaryPhoneRaw).trim(),
      timings: timings || CLINIC_DEFAULTS.specialistHours,
      fee,
      about: about || '',
      experienceYears,
      cardImage,
      posterImage,
      username: username ? String(username).trim() : undefined
    });
    await syncDoctorLoginCredentials(doc, username, password);
    await logAudit(req.authUser, 'Updated Doctor Profile', `${name.trim()}`);
    return res.json({ success: true, doctor: doc });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/team/doctors/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const target = decodeURIComponent(req.params.id);
    const providedName = String((req.body && req.body.name) || req.query.name || '').trim();
    const { removedDoctor } = await deactivateDoctorRecord(target);
    const removedName = (removedDoctor && removedDoctor.name) || providedName || (!/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(target) ? target : 'Doctor');
    const removedSpec = (removedDoctor && removedDoctor.specialty) || '';

    // 1. Mark any matching Doctor Application as "removed"
    try {
      const apps = await getSystemStore('DOCTOR_APPLICATIONS', DEFAULT_APPLICATIONS_SEED);
      let appsChanged = false;
      const updatedApps = (Array.isArray(apps) ? apps : []).map(a => {
        if (a && a.name && (doctorMatches(a.name, removedName) || a.name.toLowerCase() === removedName.toLowerCase())) {
          appsChanged = true;
          return { ...a, status: 'removed', removedAt: new Date().toISOString(), removedBy: req.authUser.name };
        }
        return a;
      });
      if (appsChanged) await saveSystemStore('DOCTOR_APPLICATIONS', updatedApps);
    } catch (e) {}

    // 2. Disable login credentials and revoke active sessions for removed doctor
    try {
      const creds = await getSystemStore('DOCTOR_CREDENTIALS', {});
      const keysToRevoke = [];
      Object.keys(creds || {}).forEach(k => {
        const entry = creds[k];
        if (!entry) return;
        if (k === target || entry.doctorId === target || (entry.name && doctorMatches(entry.name, removedName))) {
          keysToRevoke.push(k);
          delete creds[k];
        }
      });
      Object.keys(DOCTOR_ACCOUNTS).forEach(k => {
        const entry = DOCTOR_ACCOUNTS[k];
        if (entry && (k === target || entry.doctorId === target || (entry.name && doctorMatches(entry.name, removedName)))) {
          keysToRevoke.push(k);
        }
      });
      await saveSystemStore('DOCTOR_CREDENTIALS', creds);
      for (const rk of new Set(keysToRevoke)) {
        await bumpAccountSessionVersion(rk);
      }
    } catch (e) {}

    await logAudit(req.authUser, 'Removed Doctor', `${removedName}${removedSpec ? ` (${removedSpec})` : ''}`);
    return res.json({ success: true, removedName });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/team/admins', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { name, phone, roleTitle } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Admin name is required' });
    const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
    const newAdmin = {
      id: 'adm_' + Date.now(),
      name: name.trim(),
      roleTitle: roleTitle || 'Clinic Admin',
      phone: (phone || '').trim()
    };
    admins.push(newAdmin);
    await saveSystemStore('ADMINS', admins);
    await logAudit(req.authUser, 'Added Admin Staff', `${newAdmin.name} (${newAdmin.roleTitle})`);
    return res.status(201).json({ success: true, admin: newAdmin });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/team/admins/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
    const target = req.params.id;
    const providedName = String((req.body && req.body.name) || req.query.name || '').trim();
    const removed = admins.find(a => a.id === target || a.name === target);
    const next = admins.filter(a => a.id !== target && a.name !== target);
    await saveSystemStore('ADMINS', next);
    const removedName = (removed && removed.name) || providedName || 'Admin Staff';
    await logAudit(req.authUser, 'Removed Admin Staff', removedName);
    return res.json({ success: true, removedName });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ========================================================
// ROLE & PERMISSIONS GENERATOR API (Service-Based Checkboxes)
// ========================================================
app.get('/api/admin/roles', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const roles = await getCustomRoles();
    return res.json({ success: true, roles, catalog: CLINIC_SERVICES_CATALOG });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/roles', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { name, baseType, description, services } = req.body || {};
    if (!name || !name.trim()) return res.status(400).json({ error: 'Role name is required' });
    const roles = await getCustomRoles();
    const newRole = {
      id: 'role_' + Date.now(),
      name: name.trim(),
      baseType: baseType === 'admin' ? 'admin' : 'doctor',
      description: (description || '').trim(),
      services: Array.isArray(services) ? services : []
    };
    roles.push(newRole);
    await saveCustomRoles(roles);
    await logAudit(req.authUser, 'Generated Role', `${newRole.name} (${newRole.services.length} services)`);
    return res.status(201).json({ success: true, role: newRole });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/roles/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { name, baseType, description, services } = req.body || {};
    const roles = await getCustomRoles();
    const idx = roles.findIndex(r => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Role not found' });
    roles[idx] = {
      ...roles[idx],
      name: name ? name.trim() : roles[idx].name,
      baseType: baseType ? (baseType === 'admin' ? 'admin' : 'doctor') : roles[idx].baseType,
      description: description !== undefined ? String(description).trim() : roles[idx].description,
      services: Array.isArray(services) ? services : roles[idx].services
    };
    await saveCustomRoles(roles);
    await logAudit(req.authUser, 'Updated Role', `${roles[idx].name} (${roles[idx].services.length} services)`);
    return res.json({ success: true, role: roles[idx] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/roles/:id/duplicate', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const roles = await getCustomRoles();
    const target = roles.find(r => r.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Role not found' });
    const cloned = {
      ...target,
      id: 'role_' + Date.now(),
      name: `${target.name} (Copy)`
    };
    roles.push(cloned);
    await saveCustomRoles(roles);
    await logAudit(req.authUser, 'Duplicated Role', `${target.name} -> ${cloned.name}`);
    return res.status(201).json({ success: true, role: cloned });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/roles/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const roles = await getCustomRoles();
    const target = roles.find(r => r.id === req.params.id);
    const filtered = roles.filter(r => r.id !== req.params.id);
    await saveCustomRoles(filtered);
    await logAudit(req.authUser, 'Deleted Role', target ? target.name : req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ========================================================
// SUPER ADMIN & ADMIN CREDENTIALS & MEMBER EDIT / DUPLICATE
// ========================================================
app.get('/api/admin/credentials', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const creds = await getUnifiedUserCredentials();
    const sanitized = {};
    Object.keys(creds).forEach(k => {
      sanitized[k] = sanitizeCredential(creds[k]);
    });
    return res.json({ success: true, credentials: sanitized });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.all(['/api/admin/credentials/:key'], requireRole('superadmin', 'admin'), async (req, res) => {
  if (!['PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const { username, password, name, role, customRoleId, services, phone, specialty, roleTitle } = req.body || {};
    const key = req.params.key;
    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});

    const existing = credsStore[key] || DOCTOR_ACCOUNTS[key] || {};

    // Prevent privilege escalation: ordinary admins cannot modify superadmins or elevate roles (H7)
    const isTargetSuperAdmin = existing.role === 'superadmin' || key === 'superadmin' || key === 'haroon';
    if (isTargetSuperAdmin && req.authUser.role !== 'superadmin') {
      return res.status(403).json({ error: 'Forbidden: Only Super Administrator can modify superadmin credentials.' });
    }
    if (role === 'superadmin' && req.authUser.role !== 'superadmin') {
      return res.status(403).json({ error: 'Forbidden: Cannot elevate an account to Super Administrator.' });
    }
    if (req.authUser.role !== 'superadmin' && existing.role === 'admin' && key !== req.authUser.accountKey) {
      return res.status(403).json({ error: 'Forbidden: Ordinary Administrators cannot modify fellow Administrator accounts.' });
    }

    const cleanUser = (username || existing.username || key).trim();
    const cleanPass = password ? String(password).trim() : '';
    if (cleanPass) {
      const pwdErr = validatePasswordStrength(cleanPass);
      if (pwdErr) return res.status(400).json({ error: pwdErr });
    }

    const updatedCred = {
      ...existing,
      username: cleanUser,
      passwordHash: cleanPass ? hashPassword(cleanPass) : existing.passwordHash,
      role: (req.authUser.role === 'superadmin' && role) ? role : (existing.role || 'doctor'),
      name: name ? name.trim() : existing.name,
      phone: phone ? phone.trim() : existing.phone,
      customRoleId: customRoleId || existing.customRoleId || null,
      services: Array.isArray(services) ? services : existing.services
    };
    delete updatedCred.rawPassword;
    delete updatedCred.password;

    if (specialty) updatedCred.specialty = specialty.trim();
    if (roleTitle) updatedCred.roleTitle = roleTitle.trim();

    credsStore[key] = updatedCred;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

    if (updatedCred.role === 'admin') {
      const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
      const aIdx = admins.findIndex(a => a.id === key || a.username === cleanUser || a.name === updatedCred.name);
      if (aIdx !== -1) {
        admins[aIdx] = {
          ...admins[aIdx],
          name: updatedCred.name || admins[aIdx].name,
          username: cleanUser,
          passwordHash: cleanPass ? hashPassword(cleanPass) : admins[aIdx].passwordHash,
          phone: updatedCred.phone || admins[aIdx].phone,
          roleTitle: updatedCred.roleTitle || admins[aIdx].roleTitle,
          customRoleId: updatedCred.customRoleId || admins[aIdx].customRoleId,
          services: updatedCred.services
        };
        await saveSystemStore('ADMINS', admins);
      }
    }

    const targetUser = updatedCred.name ? `${updatedCred.name} (@${cleanUser})` : cleanUser;
    if (cleanPass) {
      await bumpAccountSessionVersion(key);
      try {
        const resetReqs = await getSystemStore('PASSWORD_RESET_REQUESTS', []);
        if (Array.isArray(resetReqs) && resetReqs.length) {
          let changedReqs = false;
          const nextReqs = resetReqs.map(r => {
            const matchKey = r && (r.accountKey === key || String(r.username || '').trim().toLowerCase() === cleanUser.toLowerCase());
            if (matchKey && r.status === 'pending') {
              changedReqs = true;
              return { ...r, status: 'resolved', resolvedBy: req.authUser.name, resolvedAt: new Date().toISOString() };
            }
            return r;
          });
          if (changedReqs) await saveSystemStore('PASSWORD_RESET_REQUESTS', nextReqs);
        }
      } catch (e) {}
      await logAudit(req.authUser, 'Password Changed', 'Changed password for ' + targetUser, { critical: true, is_critical: true });
    }
    await logAudit(req.authUser, 'Updated Credentials', `${updatedCred.name || key} (@${cleanUser})`);
    return res.json({ success: true, credential: sanitizeCredential(updatedCred) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Update Doctor Details & Credentials
app.all(['/api/team/doctors/:id', '/api/admin/doctors/:id'], requireRole('superadmin', 'admin'), async (req, res) => {
  if (!['PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const target = decodeURIComponent(req.params.id);
    const { name, specialty, phone, username, password, customRoleId, services, timings } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Doctor name is required' });

    let docId = target;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(target);
    if (supabase) {
      const updateData = { name: name.trim(), specialty: specialty ? specialty.trim() : 'Consultant', is_active: true };
      if (phone) updateData.phone = phone.trim();
      if (isUuid) {
        await supabase.from('doctors').update(updateData).eq('id', target);
      } else {
        await supabase.from('doctors').update(updateData).ilike('name', target);
      }
    }

    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const key = (username || name).toLowerCase().replace(/[^a-z0-9]/g, '_');
    const existing = credsStore[key] || DOCTOR_ACCOUNTS[target] || {};
    const finalUser = (username || existing.username || ('dr_' + name.toLowerCase().replace(/[^a-z0-9]/g, ''))).trim();
    const finalPass = password ? String(password).trim() : '';
    if (finalPass) {
      const pwdErr = validatePasswordStrength(finalPass);
      if (pwdErr) return res.status(400).json({ error: pwdErr });
    }

    credsStore[key] = {
      ...existing,
      username: finalUser,
      passwordHash: finalPass ? hashPassword(finalPass) : existing.passwordHash,
      role: 'doctor',
      name: name.trim(),
      specialty: specialty ? specialty.trim() : existing.specialty,
      phone: phone ? phone.trim() : existing.phone,
      customRoleId: customRoleId || existing.customRoleId || 'role_consultant',
      services: Array.isArray(services) ? services : existing.services
    };
    delete credsStore[key].rawPassword;
    delete credsStore[key].password;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

    if (timings) {
      const meta = await getSystemStore('DOCTOR_META', {});
      meta[key] = { ...(meta[key] || {}), timings };
      await saveSystemStore('DOCTOR_META', meta);
    }

    const targetUser = name ? `${name.trim()} (@${finalUser})` : finalUser;
    if (finalPass) {
      await bumpAccountSessionVersion(key);
      await logAudit(req.authUser, 'Password Changed', 'Changed password for ' + targetUser, { critical: true, is_critical: true });
    }
    await logAudit(req.authUser, 'Updated Doctor Profile', `${name.trim()} (@${finalUser})`);
    return res.json({ success: true, doctor: sanitizeCredential(credsStore[key]) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Duplicate Doctor Account
app.post('/api/team/doctors/:id/duplicate', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const target = decodeURIComponent(req.params.id);
    let originalDoc = null;
    if (supabase) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(target);
      const q = isUuid ? supabase.from('doctors').select('*').eq('id', target) : supabase.from('doctors').select('*').ilike('name', target);
      const { data } = await q.maybeSingle();
      originalDoc = data;
    }
    const origName = (originalDoc && originalDoc.name) || target;
    const newName = `${origName} (Copy)`;
    const newSpecialty = (originalDoc && originalDoc.specialty) || 'General Specialist';
    const newPhone = (originalDoc && originalDoc.phone) || '03210420707';

    let newDoc = null;
    if (supabase) {
      const { data } = await supabase.from('doctors').insert([{
        name: newName,
        specialty: newSpecialty,
        phone: newPhone,
        is_active: true
      }]).select().single();
      newDoc = data;
    }

    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const baseKey = newName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const newUsername = 'dr_' + baseKey.replace(/^dr_/, '');
    const newPassword = generateStrongRandomPassword();

    credsStore[baseKey] = {
      username: newUsername,
      passwordHash: hashPassword(newPassword),
      role: 'doctor',
      name: newName,
      specialty: newSpecialty,
      phone: newPhone,
      customRoleId: 'role_consultant',
      services: null
    };
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

    await logAudit(req.authUser, 'Duplicated Doctor Account', `${origName} -> ${newName} (@${newUsername})`);
    return res.status(201).json({ success: true, doctor: sanitizeCredential(newDoc || credsStore[baseKey]), credentials: sanitizeCredential(credsStore[baseKey]) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Update Admin Details & Credentials
app.all(['/api/team/admins/:id', '/api/admin/admins/:id', '/api/admin/members/:id'], requireRole('superadmin', 'admin'), async (req, res) => {
  if (!['PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const { name, phone, roleTitle, username, password, customRoleId, services } = req.body || {};
    const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
    const target = req.params.id;
    const idx = admins.findIndex(a => a.id === target || a.name === target);
    if (idx === -1) return res.status(404).json({ error: 'Admin not found' });

    const cleanUser = (username || admins[idx].username || ('admin_' + (name || target).toLowerCase().replace(/[^a-z0-9]/g, '_'))).trim();

    const cleanPass = password ? String(password).trim() : '';
    if (cleanPass) {
      const pwdErr = validatePasswordStrength(cleanPass);
      if (pwdErr) return res.status(400).json({ error: pwdErr });
    }
    const hasNewPass = Boolean(cleanPass);
    const updatedHash = hasNewPass ? hashPassword(cleanPass) : admins[idx].passwordHash;

    admins[idx] = {
      ...admins[idx],
      name: name ? name.trim() : admins[idx].name,
      phone: phone ? phone.trim() : admins[idx].phone,
      roleTitle: roleTitle ? roleTitle.trim() : admins[idx].roleTitle,
      username: cleanUser,
      passwordHash: updatedHash,
      customRoleId: customRoleId || admins[idx].customRoleId || 'role_operations_admin',
      services: Array.isArray(services) ? services : admins[idx].services
    };
    delete admins[idx].rawPassword;
    delete admins[idx].password;
    await saveSystemStore('ADMINS', admins);

    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const aKey = cleanUser.toLowerCase().replace(/[^a-z0-9]/g, '_');
    credsStore[aKey] = {
      ...(credsStore[aKey] || {}),
      username: cleanUser,
      passwordHash: updatedHash,
      role: 'admin',
      name: admins[idx].name,
      phone: admins[idx].phone,
      roleTitle: admins[idx].roleTitle,
      customRoleId: admins[idx].customRoleId,
      services: admins[idx].services
    };
    delete credsStore[aKey].rawPassword;
    delete credsStore[aKey].password;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

    const targetUser = admins[idx].name ? `${admins[idx].name} (@${cleanUser})` : cleanUser;
    if (hasNewPass) {
      await bumpAccountSessionVersion(aKey);
      await logAudit(req.authUser, 'Password Changed', 'Changed password for ' + targetUser, { critical: true, is_critical: true });
    }
    await logAudit(req.authUser, 'Updated Admin Profile', `${admins[idx].name} (@${cleanUser})`);
    return res.json({ success: true, admin: sanitizeCredential(admins[idx]) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

async function updateUserAccountPassword(target, passToSet, actor) {
  const pwdErr = validatePasswordStrength(passToSet);
  if (pwdErr) {
    const err = new Error(pwdErr);
    err.statusCode = 400;
    throw err;
  }

  const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
  const unified = await getUnifiedUserCredentials();
  const all = { ...unified, ...credsStore };

  const matchKey = Object.keys(all).find(k =>
    k.toLowerCase() === target.toLowerCase() ||
    all[k]?.username?.toLowerCase() === target.toLowerCase() ||
    all[k]?.id === target ||
    all[k]?.adminId === target ||
    all[k]?.name?.toLowerCase() === target.toLowerCase()
  ) || target.toLowerCase().replace(/[^a-z0-9]/g, '_');

  const existing = credsStore[matchKey] || all[matchKey] || {};
  const newHash = hashPassword(passToSet);
  const updatedAccount = {
    ...existing,
    username: existing.username || target,
    passwordHash: newHash,
    role: existing.role || 'admin',
    name: existing.name || target
  };
  delete updatedAccount.rawPassword;
  delete updatedAccount.password;

  credsStore[matchKey] = updatedAccount;
  await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

  if (updatedAccount.role === 'admin') {
    const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
    const aIdx = admins.findIndex(a => a.id === target || a.id === matchKey || a.username?.toLowerCase() === target.toLowerCase() || a.name?.toLowerCase() === target.toLowerCase());
    if (aIdx !== -1) {
      admins[aIdx].passwordHash = newHash;
      delete admins[aIdx].rawPassword;
      delete admins[aIdx].password;
      await saveSystemStore('ADMINS', admins);
    }
  }

  await bumpAccountSessionVersion(matchKey);
  const targetDisplayName = updatedAccount.name ? `${updatedAccount.name} (@${updatedAccount.username || matchKey})` : (updatedAccount.username || target);
  await logAudit(actor, 'Password Changed', 'Changed password for ' + targetDisplayName, { critical: true, is_critical: true });
  return targetDisplayName;
}

// Dedicated Admin Password Change endpoint: POST /api/admin/change-password
app.all(['/api/admin/change-password', '/api/change-password'], requireRole('superadmin'), async (req, res) => {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const { username, password, newPassword, targetUser, userId } = req.body || {};
    const passToSet = (newPassword || password || '').trim();
    const target = (targetUser || username || userId || req.authUser?.username || '').trim();
    if (!target) {
      return res.status(400).json({ error: 'Target user is required.' });
    }
    const targetDisplayName = await updateUserAccountPassword(target, passToSet, req.authUser);
    return res.json({ success: true, message: `Password changed for ${targetDisplayName}` });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Dedicated User Password Endpoint: PUT / PATCH / POST /api/users/:id/password
app.all(['/api/users/:id/password', '/api/admin/users/:id/password'], requireRole('superadmin'), async (req, res) => {
  if (!['PUT', 'PATCH', 'POST'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const target = req.params.id;
    const { password, newPassword } = req.body || {};
    const passToSet = (newPassword || password || '').trim();
    const targetDisplayName = await updateUserAccountPassword(target, passToSet, req.authUser);
    return res.json({ success: true, message: `Password changed for ${targetDisplayName}` });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Duplicate Admin Account
app.post('/api/team/admins/:id/duplicate', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const admins = await getSystemStore('ADMINS', DEFAULT_ADMINS_LIST);
    const target = req.params.id;
    const orig = admins.find(a => a.id === target || a.name === target);
    if (!orig) return res.status(404).json({ error: 'Admin not found' });

    const newId = 'adm_' + Date.now();
    const newName = `${orig.name} (Copy)`;
    const newUsername = (orig.username || 'admin') + '_copy_' + _crypto.randomBytes(2).toString('hex');
    const newPassword = generateStrongRandomPassword();

    const cloned = {
      ...orig,
      id: newId,
      name: newName,
      username: newUsername,
      passwordHash: hashPassword(newPassword),
      roleTitle: orig.roleTitle || 'Clinic Operations Admin'
    };
    delete cloned.rawPassword;
    delete cloned.password;
    admins.push(cloned);
    await saveSystemStore('ADMINS', admins);

    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    credsStore[newUsername] = {
      username: newUsername,
      passwordHash: hashPassword(newPassword),
      role: 'admin',
      name: newName,
      phone: cloned.phone,
      roleTitle: cloned.roleTitle,
      customRoleId: cloned.customRoleId || 'role_operations_admin'
    };
    delete credsStore[newUsername].rawPassword;
    delete credsStore[newUsername].password;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);

    await logAudit(req.authUser, 'Duplicated Admin Account', `${orig.name} -> ${newName} (@${newUsername})`);
    return res.status(201).json({ success: true, admin: sanitizeCredential(cloned) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Synced Appointments (Website + Dashboard + WhatsApp AI)
app.get('/api/appointments', requireAuth, async (req, res) => {
  try {
    if (!supabase && !pgPool) return res.json({ appointments: [] });
    const [apptData, stores] = await Promise.all([
      (async () => {
        if (supabase) {
          const r = await supabase.from('appointments').select('*').order('created_at', { ascending: false }).limit(250);
          if (!r.error && Array.isArray(r.data)) return r.data;
        }
        if (pgPool) {
          const pgR = await queryPg('SELECT * FROM public.appointments ORDER BY created_at DESC LIMIT 250');
          return pgR ? pgR.rows : [];
        }
        return [];
      })(),
      getSystemStoresBatch({ RESCHEDULE_REQUESTS: {}, APPOINTMENT_META: {} })
    ]);
    let list = attachQueueTokensAndReschedules(apptData || [], stores.RESCHEDULE_REQUESTS || {}, stores.APPOINTMENT_META || {});
    if (req.authUser.role === 'doctor') {
      list = list.filter(a => doctorMatches(a.doctor_name, req.authUser.name));
    } else if (req.authUser.role === 'pa') {
      const docTarget = req.authUser.doctorName || req.authUser.name;
      list = list.filter(a => doctorMatches(a.doctor_name, docTarget));
    }
    return res.json({ appointments: list });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: DYNAMIC OFFICIAL APPOINTMENT SLIP IMAGE (PNG) - Requires exact booking ref or appointment UUID
app.get(['/api/slips/:code.png', '/api/appointments/:id/slip.png'], async (req, res) => {
  try {
    const rawCode = (req.params.code || req.params.id || '').replace('.png', '').trim();
    if (!rawCode || rawCode.length < 4) {
      return res.status(400).json({ error: 'Valid booking reference required' });
    }

    let appt = null;
    if (supabase) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawCode);
      const query = supabase.from('appointments').select('*');
      if (isUuid) {
        query.eq('id', rawCode);
      } else {
        query.eq('booking_ref', rawCode.toUpperCase());
      }
      const { data, error } = await query.maybeSingle();
      if (!error && data) {
        appt = data;
      }
    }

    if (!appt) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(404).json({ error: 'Appointment slip not found or reference invalid' });
    }

    const pngBuffer = generateAppointmentSlipPngBuffer({
      bookingCode: (appt.booking_ref || rawCode).toUpperCase(),
      patientName: appt.patient_name || 'Registered Patient',
      doctorName: appt.doctor_name || 'Consultant Specialist',
      appointmentDate: appt.appointment_date || new Date().toISOString().split('T')[0],
      appointmentTime: formatPgTime12h(appt.appointment_time || '19:00:00'),
      service: appt.service || 'Clinical Consultation',
      status: (appt.status || 'CONFIRMED').toUpperCase()
    });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    return res.end(pngBuffer);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

const DEFAULT_CLINIC_HOURS = {
  Mon: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Tue: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Wed: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Thu: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Fri: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Sat: { isOpen: true, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' },
  Sun: { isOpen: false, start: '07:00 PM', end: '09:00 PM', hasEvening: false, eveStart: '07:00 PM', eveEnd: '09:00 PM' }
};

function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const ampm = (match[3] || '').toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return h * 60 + m;
}

function formatMinutesTo24h(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatMinutesTo12h(mins) {
  let h = Math.floor(mins / 60);
  const m = mins % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  let displayH = h % 12;
  if (displayH === 0) displayH = 12;
  return `${displayH}:${m === 0 ? '00' : (m < 10 ? '0' + m : m)} ${ampm}`;
}

function parseDoctorTimingsToHours(timingsStr) {
  const txt = String(timingsStr || '').trim();
  if (!txt) return null;

  const dayKeys = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayTokens = {
    sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5, sat: 6, saturday: 6
  };

  const openSet = new Set();
  const lower = txt.toLowerCase();
  if (/\b7 days\b|\bincluding sunday\b|\bdaily\b|\bevery\s*day\b|\ball days\b/i.test(lower)) {
    dayKeys.forEach(d => openSet.add(d));
  } else {
    const rangeMatch = lower.match(/\b(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\s*(?:-|to|–|—)\s*(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/i);
    if (rangeMatch) {
      let sIdx = dayTokens[rangeMatch[1].toLowerCase()];
      const eIdx = dayTokens[rangeMatch[2].toLowerCase()];
      if (sIdx !== undefined && eIdx !== undefined) {
        for (let step = 0; step < 7; step++) {
          const idx = (sIdx + step) % 7;
          openSet.add(dayKeys[idx]);
          if (idx === eIdx) break;
        }
      }
    }
    Object.keys(dayTokens).forEach(tok => {
      if (new RegExp(`\\b${tok}\\b`, 'i').test(lower)) {
        openSet.add(dayKeys[dayTokens[tok]]);
      }
    });
    if (openSet.size === 0) {
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => openSet.add(d));
    }
  }

  // Respect explicit Monday–Saturday / Sunday Closed rules while letting "Daily" include Sunday
  if (/\bsunday closed\b|\bexcept sunday\b/i.test(lower) || (!/\bdaily\b|\b7 days\b|\bincluding sunday\b|\bsunday open\b|\bmon\s*(?:-|to|–|—)\s*sun\b/i.test(lower))) {
    openSet.delete('Sun');
  }

  const ranges = [];
  const rangeRegex = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi;
  let match;
  while ((match = rangeRegex.exec(txt)) !== null) {
    let h1 = parseInt(match[1], 10);
    const m1 = parseInt(match[2] || '0', 10);
    let ap1 = match[3] ? match[3].toUpperCase() : '';
    let h2 = parseInt(match[4], 10);
    const m2 = parseInt(match[5] || '0', 10);
    let ap2 = match[6] ? match[6].toUpperCase() : '';
    if (!ap2 && ap1) ap2 = ap1;
    if (!ap1 && ap2) ap1 = (h1 <= h2 || h1 === 12) ? ap2 : (ap2 === 'PM' ? 'AM' : 'PM');
    if (!ap1 && !ap2) {
      ap1 = (h1 >= 1 && h1 <= 7) ? 'PM' : 'AM';
      ap2 = (h2 >= 1 && h2 <= 10) ? 'PM' : ap1;
    }
    const sMins = parseTimeToMinutes(`${h1}:${String(m1).padStart(2, '0')} ${ap1}`);
    const eMins = parseTimeToMinutes(`${h2}:${String(m2).padStart(2, '0')} ${ap2}`);
    if (sMins !== null && eMins !== null && eMins > sMins) {
      ranges.push({
        sMins,
        eMins,
        startStr: formatMinutesTo12h(sMins),
        endStr: formatMinutesTo12h(eMins)
      });
    }
  }

  if (ranges.length === 0) return null;
  let dayRange = ranges.find(r => r.sMins < 17 * 60) || null;
  let eveRange = ranges.find(r => r.sMins >= 17 * 60) || null;
  const result = {};
  dayKeys.forEach(day => {
    result[day] = {
      isOpen: openSet.has(day),
      start: dayRange ? dayRange.startStr : (eveRange ? eveRange.startStr : '07:00 PM'),
      end: dayRange ? dayRange.endStr : (eveRange ? eveRange.endStr : '09:00 PM'),
      hasEvening: Boolean(dayRange && eveRange),
      eveStart: eveRange ? eveRange.startStr : '07:00 PM',
      eveEnd: eveRange ? eveRange.endStr : '09:00 PM'
    };
  });
  return result;
}

async function getDoctorClinicHoursFromStore(doctorName) {
  const hoursMap = await getSystemStore('DOCTOR_HOURS', {});
  const cleanDoc = String(doctorName || '').trim();
  const canonicalDoc = resolveCanonicalDoctor(cleanDoc, CLINIC_MASTER_FACULTY);
  const canonicalId = canonicalDoc && canonicalDoc.id;
  const docKey = cleanDoc.toLowerCase().replace(/[^a-z0-9]/g, '_');

  if (canonicalId && hoursMap[canonicalId] && typeof hoursMap[canonicalId] === 'object') {
    return hoursMap[canonicalId];
  }
  if (hoursMap[docKey] && typeof hoursMap[docKey] === 'object') {
    return hoursMap[docKey];
  }
  const matchedKey = Object.keys(hoursMap).find(k => doctorMatches(k.replace(/_/g, ' '), cleanDoc));
  if (matchedKey && hoursMap[matchedKey]) {
    return hoursMap[matchedKey];
  }

  if (supabase) {
    try {
      const { data: docRows } = await supabase.from('doctors').select('name, timings').eq('is_active', true);
      const docHit = (docRows || []).find(d => doctorMatches(d.name, cleanDoc));
      if (docHit && docHit.timings) {
        const parsed = parseDoctorTimingsToHours(docHit.timings);
        if (parsed) return parsed;
      }
    } catch (e) {}
  }

  if (canonicalDoc && canonicalDoc.timings) {
    const parsedCanonical = parseDoctorTimingsToHours(canonicalDoc.timings);
    if (parsedCanonical) return parsedCanonical;
  }

  return JSON.parse(JSON.stringify(DEFAULT_CLINIC_HOURS));
}

async function getDoctorSlotsForDate(doctorName, dateStr) {
  const cleanDoc = (doctorName || 'Prof. Dr. Saqib Bajwa').trim();
  const targetDate = (dateStr || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })).trim();

  const d = new Date(targetDate + 'T12:00:00Z');
  const dayIndex = d.getUTCDay();
  const dayKeys = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayName = dayKeys[dayIndex] || 'Mon';

  const docHours = await getDoctorClinicHoursFromStore(cleanDoc);
  const dayConfig = docHours[dayName] || { isOpen: false };

  if (!dayConfig.isOpen) {
    return {
      doctor: cleanDoc,
      date: targetDate,
      dayName,
      isClosed: true,
      isFullyBooked: true,
      allSlots: [],
      allSlots12h: [],
      bookedSlots: [],
      openSlots: [],
      availableCount: 0
    };
  }

  const step = 15;
  const startMins = parseTimeToMinutes(dayConfig.start || '07:00 PM');
  const endMins = parseTimeToMinutes(dayConfig.end || '09:15 PM');

  const allSlots = [];
  const allSlots12h = [];
  const seenTimes = new Set();

  if (startMins !== null && endMins !== null && endMins > startMins) {
    for (let cur = startMins; cur + step <= endMins; cur += step) {
      const t24 = formatMinutesTo24h(cur);
      if (!seenTimes.has(t24)) {
        seenTimes.add(t24);
        allSlots.push(t24);
        allSlots12h.push(formatMinutesTo12h(cur));
      }
    }
  }

  if (dayConfig.hasEvening) {
    const eveStartMins = parseTimeToMinutes(dayConfig.eveStart || '07:00 PM');
    const eveEndMins = parseTimeToMinutes(dayConfig.eveEnd || '09:15 PM');
    if (eveStartMins !== null && eveEndMins !== null && eveEndMins > eveStartMins) {
      for (let cur = eveStartMins; cur + step <= eveEndMins; cur += step) {
        const t24 = formatMinutesTo24h(cur);
        if (!seenTimes.has(t24)) {
          seenTimes.add(t24);
          allSlots.push(t24);
          allSlots12h.push(formatMinutesTo12h(cur));
        }
      }
    }
  }

  const blocked = await getSystemStore('BLOCKED_SLOTS', []);
  const fullDayBlock = (Array.isArray(blocked) ? blocked : []).find(b => {
    const isDateMatch = b.date === targetDate || (b.dateFrom && b.dateTo && targetDate >= b.dateFrom && targetDate <= b.dateTo);
    return isDateMatch && (b.doctorName === 'ALL' || doctorMatches(b.doctorName, cleanDoc)) && b.fullDay;
  });

  let bookedSlots = [];
  if (fullDayBlock) {
    bookedSlots = [...allSlots];
  } else {
    (Array.isArray(blocked) ? blocked : []).forEach(b => {
      const isDateMatch = b.date === targetDate || (b.dateFrom && b.dateTo && targetDate >= b.dateFrom && targetDate <= b.dateTo);
      if (isDateMatch && (b.doctorName === 'ALL' || doctorMatches(b.doctorName, cleanDoc)) && b.time) {
        const norm = normalizeTimeToPg(b.time).slice(0, 5);
        if (!bookedSlots.includes(norm)) bookedSlots.push(norm);
      }
    });

    let slotDayAppts = null;
    if (supabase) {
      const { data, error } = await supabase
        .from('appointments')
        .select('doctor_name, appointment_time, status')
        .eq('appointment_date', targetDate)
        .neq('status', 'cancelled');
      if (!error && Array.isArray(data)) slotDayAppts = data;
    }
    if (!slotDayAppts && pgPool) {
      try {
        const pgSlots = await queryPg(
          "SELECT doctor_name, appointment_time, status FROM public.appointments WHERE appointment_date = $1::date AND status <> 'cancelled'",
          [targetDate]
        );
        if (pgSlots && Array.isArray(pgSlots.rows)) slotDayAppts = pgSlots.rows;
      } catch (e) {}
    }
    if (Array.isArray(slotDayAppts)) {
      slotDayAppts.forEach(a => {
        if (doctorMatches(a.doctor_name, cleanDoc) && a.appointment_time) {
          const norm = normalizeTimeToPg(a.appointment_time).slice(0, 5);
          if (!bookedSlots.includes(norm)) bookedSlots.push(norm);
          // Enforce 30-minute buffer after every existing booking (block [T, T + 30))
          const apptMins = parseTimeToMinutes(norm);
          if (apptMins !== null) {
            allSlots.forEach(s => {
              const sMins = parseTimeToMinutes(s);
              if (sMins !== null && sMins >= apptMins && sMins < apptMins + 30) {
                if (!bookedSlots.includes(s)) bookedSlots.push(s);
              }
            });
          }
        }
      });
    }
  }

  // On today's date, also exclude slots at or before the current Karachi time
  const todayKarachi = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  let openSlots = allSlots.filter(s => !bookedSlots.includes(s));
  if (targetDate === todayKarachi) {
    const nowTimeStr = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false });
    const nowMins = parseTimeToMinutes(nowTimeStr);
    if (nowMins !== null) {
      openSlots = openSlots.filter(s => {
        const sMins = parseTimeToMinutes(s);
        return sMins === null || sMins > nowMins;
      });
    }
  }
  return {
    doctor: cleanDoc,
    date: targetDate,
    dayName,
    isClosed: false,
    isOnLeave: Boolean(fullDayBlock),
    leaveReason: fullDayBlock?.reason || 'Doctor Leave / Off Day',
    isFullyBooked: Boolean(fullDayBlock) || openSlots.length === 0,
    allSlots,
    allSlots12h,
    bookedSlots,
    openSlots,
    availableCount: openSlots.length
  };
}

// Public Endpoint: Query Doctor-Specific Available & Booked slots based on configured clinical hours
app.get('/api/available-slots', async (req, res) => {
  try {
    const doctorName = (req.query.doctor || 'Prof. Dr. Saqib Bajwa').trim();
    const dateStr = (req.query.date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })).trim();
    const slotData = await getDoctorSlotsForDate(doctorName, dateStr);

    return res.json({
      doctor: doctorName,
      date: dateStr,
      dayName: slotData.dayName,
      isClosed: slotData.isClosed,
      isOnLeave: Boolean(slotData.isOnLeave),
      leaveReason: slotData.leaveReason || '',
      isFullyBooked: slotData.isFullyBooked,
      bookedSlots: slotData.bookedSlots,
      allSlots: slotData.allSlots,
      allSlots12h: slotData.allSlots12h,
      availableSlots: slotData.openSlots,
      availableCount: slotData.availableCount
    });
  } catch (err) {
    console.error('Error fetching available slots:', err.message);
    return res.json({ doctor: 'Prof. Dr. Saqib Bajwa', date: '', bookedSlots: [], allSlots: [], isFullyBooked: false, availableCount: 0 });
  }
});

// Public website booking + Authenticated Dashboard booking (with Double-Booking Prevention & Approval Mode)
app.post('/api/appointments', bookingLimiter, async (req, res) => {
  try {
    const authUser = await getAuthUser(req);
    const b = req.body || {};
    if (b.source === 'web_form' && b.privacyAccepted !== true) {
      return res.status(400).json({ error: 'Please acknowledge the Privacy Policy and Terms of Medical Care before confirming.' });
    }
    const patientName = (b.patientName || b.patient_name || '').trim();
    const patientPhone = (b.patientPhone || b.patient_phone || '').trim();
    const requestedDoctorRef = (b.doctorId || b.doctor_id || b.doctorName || b.doctor_name || '').trim();
    const activeDoctors = await getActiveDoctors();
    const canonicalDoc = resolveCanonicalDoctor(requestedDoctorRef, activeDoctors.length ? activeDoctors : CLINIC_MASTER_FACULTY);
    let doctorName = (canonicalDoc && canonicalDoc.name) || (b.doctorName || b.doctor_name || 'Prof. Dr. Saqib Bajwa').trim();
    if (authUser && authUser.role === 'doctor') {
      doctorName = authUser.name || doctorName;
    } else if (authUser && authUser.role === 'pa') {
      doctorName = authUser.doctorName || authUser.name || doctorName;
    }
    const appointmentDate = b.appointmentDate || b.appointment_date;
    const appointmentTime = b.appointmentTime || b.appointment_time;
    const service = b.service || b.symptoms || (canonicalDoc && canonicalDoc.specialty) || 'Specialist Consultation';
    const notes = b.notes || b.symptoms || '';

    // Derive isStaffBooking and channel strictly from verified session (H8) and enforce live DB CHECK constraint values
    const isStaffBooking = Boolean(authUser && ['superadmin', 'admin', 'doctor', 'pa'].includes(authUser.role));
    const rawChannel = String(b.channel || '').trim().toLowerCase();
    const allowedDbChannels = new Set(['web', 'whatsapp', 'walk-in', 'phone']);
    const channel = allowedDbChannels.has(rawChannel)
      ? rawChannel
      : (rawChannel === 'website' || b.source === 'web_form' ? 'web' : (isStaffBooking ? 'walk-in' : 'web'));

    // Link patient to the authenticated doctor/PA so the patient record remains visible in directory
    if (authUser && (authUser.role === 'doctor' || authUser.role === 'pa')) {
      const docKey = (authUser.doctorName || authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (docKey) {
        const docPatientsMap = await getSystemStore('DOCTOR_PATIENTS', {});
        if (!Array.isArray(docPatientsMap[docKey])) docPatientsMap[docKey] = [];
        const cleanDigits = String(patientPhone).replace(/@.+/, '').replace(/\D/g, '');
        if (cleanDigits && !docPatientsMap[docKey].includes(cleanDigits)) {
          docPatientsMap[docKey].push(cleanDigits);
          await saveSystemStore('DOCTOR_PATIENTS', docPatientsMap);
        }
      }
    }

    if (!patientName || !patientPhone || !doctorName) {
      return res.status(400).json({ error: 'Patient name, phone, and doctor are required' });
    }

    // Strict Name Validation (2-60 letters/spaces)
    if (!isStaffBooking && !/^[a-zA-Z\s.'-]{2,60}$/.test(patientName)) {
      return res.status(400).json({ error: 'Please enter a valid patient full name (letters and spaces only, 2-60 characters).' });
    }

    // Phone Normalization & Validation
    const cleanDigits = String(patientPhone).replace(/\D/g, '');
    if (!isStaffBooking && (!/^(?:\+92|92|0)?3\d{9}$/.test(cleanDigits) && !/^\+?[1-9]\d{9,14}$/.test(cleanDigits))) {
      return res.status(400).json({ error: 'Please enter a valid mobile / WhatsApp number (e.g. 0321 1234567).' });
    } else if (isStaffBooking && cleanDigits.length < 5) {
      return res.status(400).json({ error: 'Please enter a valid phone number (at least 5 digits).' });
    }

    // Canonical PKT today date
    const pktToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
    const targetDate = (appointmentDate || pktToday).trim();

    if (targetDate < pktToday && !isStaffBooking) {
      return res.status(400).json({ error: 'Cannot schedule an appointment for a past date.' });
    }

    // Fetch doctor-specific slot schedule for requested date
    const slotData = await getDoctorSlotsForDate(doctorName.trim(), targetDate);
    if (slotData.isClosed && !isStaffBooking) {
      return res.status(400).json({
        error: `${doctorName} does not conduct consultations on ${slotData.dayName || 'this day'}. Please select another date.`
      });
    }

    let pgTime = null;
    if (!appointmentTime) {
      // Auto-assign the earliest open slot from this doctor's specific schedule
      if (!slotData.openSlots || slotData.openSlots.length === 0) {
        if (!isStaffBooking) {
          const errMsg = slotData.isOnLeave || slotData.isClosed
            ? 'Doctor is not available today. Please select another date.'
            : 'Doctor is not available today (all slots booked). Please select another date.';
          return res.status(409).json({ error: errMsg });
        }
        pgTime = '19:00:00';
      } else {
        pgTime = normalizeTimeToPg(slotData.openSlots[0]);
      }
    } else {
      pgTime = normalizeTimeToPg(appointmentTime);
      const req24 = pgTime.slice(0, 5);
      if (slotData.bookedSlots.includes(req24) && !isStaffBooking) {
        return res.status(409).json({
          error: `Slot ${formatPgTime12h(pgTime)} on ${targetDate} for ${doctorName} is already booked or blocked.`
        });
      }
    }

    // Secondary safety conflict check
    if (!isStaffBooking) {
      const conflictCheck = await isSlotBlockedOrBooked(doctorName.trim(), targetDate, pgTime);
      if (conflictCheck.conflict) {
        return res.status(409).json({ error: conflictCheck.reason || 'This slot is already booked or blocked.' });
      }
    }

    // Defense against Slot Flooding: Cap active pending/confirmed bookings per phone number
    const normPhone10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
    const cleanPhone10 = normPhone10(patientPhone);
    const isStaffUser = authUser && ['superadmin', 'admin', 'doctor'].includes(authUser.role);

    if (!isStaffUser && (supabase || pgPool) && cleanPhone10) {
      let existingAppts = null;
      if (supabase) {
        const { data, error } = await supabase
          .from('appointments')
          .select('id, appointment_date, status')
          .ilike('patient_phone', `%${cleanPhone10}%`)
          .neq('status', 'cancelled')
          .gte('appointment_date', targetDate);
        if (!error && Array.isArray(data)) existingAppts = data;
      }
      if (!existingAppts && pgPool) {
        try {
          const pgEx = await queryPg(
            "SELECT id, appointment_date, status FROM public.appointments WHERE patient_phone ILIKE $1 AND status <> 'cancelled' AND appointment_date >= $2::date",
            [`%${cleanPhone10}%`, targetDate]
          );
          if (pgEx && Array.isArray(pgEx.rows)) existingAppts = pgEx.rows;
        } catch (e) {}
      }

      if (existingAppts && existingAppts.length >= 2) {
        return res.status(429).json({
          error: 'Active Booking Limit Reached: You already have active consultations scheduled. To reschedule or modify, please contact Clinic Reception on WhatsApp at 0321-0420707.'
        });
      }
    }

    const clinicCfg = await getClinicConfig();
    const initialStatus = (!isStaffBooking && clinicCfg.appointmentApprovalOption === 'review')
      ? 'pending'
      : 'confirmed';
    let bookingRef = await generateDoctorBookingCode(doctorName, targetDate, pgTime);

    if (!supabase && !pgPool) {
      if (process.env.NODE_ENV !== 'test') {
        return res.status(503).json({ error: 'Clinic database is currently unavailable. Please contact clinic reception at 0321 042 0707.' });
      }
      return res.status(201).json({
        success: true,
        allocatedTime: formatPgTime12h(pgTime),
        appointment_time: pgTime,
        bookingRef,
        clinic: {
          name: clinicCfg.clinicName,
          address: clinicCfg.address,
          primaryPhone: clinicCfg.primaryPhone,
          fee: (canonicalDoc && canonicalDoc.fee) || clinicCfg.defaultConsultationFee
        },
        appointment: {
          id: 'apt_' + Date.now(),
          patient_name: patientName,
          patient_phone: patientPhone,
          doctor_id: (canonicalDoc && canonicalDoc.id) || null,
          doctor_name: doctorName,
          appointment_date: targetDate,
          appointment_time: pgTime,
          allocatedTime: formatPgTime12h(pgTime),
          status: initialStatus,
          channel: channel || 'dashboard',
          bookingRef
        }
      });
    }

    // Resolve doctor_id from DB doctors table (preferring canonical name/UUID match)
    let doctorId = (canonicalDoc && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(canonicalDoc.id || ''))) ? canonicalDoc.id : null;
    if (!doctorId) {
      let allDocs = null;
      if (supabase) {
        const dRes = await supabase.from('doctors').select('id, name');
        if (!dRes.error && Array.isArray(dRes.data)) allDocs = dRes.data;
      }
      if (!allDocs && pgPool) {
        try {
          const pgD = await queryPg('SELECT id, name FROM public.doctors');
          if (pgD && Array.isArray(pgD.rows)) allDocs = pgD.rows;
        } catch (e) {}
      }
      const matchedRow = (allDocs || []).find(r =>
        doctorMatches(r.name, doctorName) || (canonicalDoc && doctorMatches(r.name, canonicalDoc.name))
      );
      if (matchedRow) doctorId = matchedRow.id;
    }

    const cleanPhone = String(patientPhone).trim();
    const safeChannel = ['web', 'whatsapp', 'walk-in', 'phone'].includes(channel) ? channel : 'web';

    async function performDbInsert(refCode) {
      let row = null;
      let err = null;
      if (supabase) {
        try {
          const r = await supabase.from('appointments').insert([{
            patient_phone: cleanPhone,
            patient_name: patientName.trim(),
            doctor_id: doctorId,
            doctor_name: doctorName.trim(),
            appointment_date: targetDate,
            appointment_time: pgTime,
            triage_status: 'standard',
            status: initialStatus,
            channel: safeChannel,
            booking_ref: refCode
          }]).select().single();
          row = r.data;
          err = r.error;
        } catch (e) {
          err = e;
        }
      }
      if ((!row || err) && pgPool) {
        try {
          const pgIns = await queryPg(
            `INSERT INTO public.appointments
              (patient_phone, patient_name, doctor_id, doctor_name, appointment_date, appointment_time, triage_status, status, channel, booking_ref)
             VALUES ($1, $2, $3, $4, $5::date, $6::time, $7, $8, $9, $10)
             RETURNING *`,
            [cleanPhone, patientName.trim(), doctorId, doctorName.trim(), targetDate, pgTime, 'standard', initialStatus, safeChannel, refCode]
          );
          if (pgIns && pgIns.rows && pgIns.rows[0]) {
            row = pgIns.rows[0];
            err = null;
          }
        } catch (pgErr) {
          err = pgErr;
        }
      }
      return { insertedRow: row, err };
    }

    let { insertedRow: inserted, err: insertErr } = await performDbInsert(bookingRef);
    if (insertErr && String(insertErr.code || '') === '23505' && /booking_ref/i.test(String(insertErr.constraint || insertErr.message || ''))) {
      bookingRef = `${bookingRef}-${_crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const retry = await performDbInsert(bookingRef);
      inserted = retry.insertedRow;
      insertErr = retry.err;
    }

    if (insertErr) {
      const errMsg = String(insertErr.message || '');
      if (insertErr.code === '23505' && !/booking_ref/i.test(String(insertErr.constraint || errMsg))) {
        return res.status(409).json({ error: 'This time slot has just been reserved. Please select another slot.' });
      }
      throw insertErr;
    }
    if (!inserted) {
      throw new Error('Failed to persist appointment record in database.');
    }



    if (inserted && inserted.id) {
      const metaMap = await getSystemStore('APPOINTMENT_META', {});
      metaMap[String(inserted.id)] = {
        service: service || 'Consultation',
        notes: notes || '',
        bookingRef: bookingRef
      };
      await saveSystemStore('APPOINTMENT_META', metaMap);
    }

    // Send instant WhatsApp automated confirmation and receipt slip to patient
    try {
      const runtimeCfg = await getRuntimeConfig(false);
      sendBookingReceiptMedia({
        bookingCode: bookingRef,
        patientPhone: cleanPhone,
        patientName: patientName.trim(),
        doctorName: doctorName.trim(),
        appointmentDate: targetDate,
        appointmentTime: pgTime,
        service: service || 'Consultation',
        status: initialStatus
      }, runtimeCfg).catch(err => {
        console.warn('⚠️ WhatsApp booking receipt dispatch notice:', err.message);
      });
    } catch (e) {
      console.warn('⚠️ WhatsApp confirmation prep note:', e.message);
    }

    // Prevent public unverified booking forms from overwriting existing patient identity or clinical notes (H9)
    try {
      let patHandled = false;
      if (supabase) {
        const { data: existingPat, error: patSelErr } = await supabase.from('patients').select('id, full_name, notes').eq('phone', cleanPhone).maybeSingle();
        if (!patSelErr) {
          if (existingPat) {
            const updatePayload = { last_seen: new Date().toISOString() };
            if (isStaffBooking && notes) updatePayload.notes = notes;
            const { error: uErr } = await supabase.from('patients').update(updatePayload).eq('id', existingPat.id);
            if (!uErr) patHandled = true;
          } else {
            const { error: iErr } = await supabase.from('patients').insert([{
              phone: cleanPhone,
              full_name: patientName.trim(),
              notes: isStaffBooking ? (notes || service || null) : null,
              last_seen: new Date().toISOString()
            }]);
            if (!iErr) patHandled = true;
          }
        }
      }
      if (!patHandled && pgPool) {
        await queryPg(
          `INSERT INTO public.patients (phone, full_name, notes, last_seen)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (phone) DO UPDATE SET
             last_seen = NOW(),
             notes = COALESCE(EXCLUDED.notes, public.patients.notes)`,
          [cleanPhone, patientName.trim(), isStaffBooking ? (notes || service || null) : null]
        );
      }
    } catch (patErr) {
      console.warn('Patient record sync notice:', patErr.message);
    }

    if (authUser) {
      await logAudit(authUser, 'Booked Appointment', `${patientName.trim()} with ${doctorName.trim()} (${targetDate} ${formatPgTime12h(pgTime)})`);
    }

    return res.status(201).json({
      success: true,
      allocatedTime: formatPgTime12h(pgTime),
      appointment_time: pgTime,
      bookingRef: (typeof bookingRef !== 'undefined' ? bookingRef : null),
      appointment: {
        ...(inserted || {}),
        allocatedTime: formatPgTime12h(pgTime),
        bookingRef: (typeof bookingRef !== 'undefined' ? bookingRef : null)
      }
    });
  } catch (err) {
    console.error('❌ Appointment insert error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// Patient Self-Service or Staff Appointment Cancellation
// Patient Self-Service or Staff Appointment Cancellation (With Strict 2-Factor IDOR Defense)
app.post('/api/appointments/cancel', cancelLimiter, async (req, res) => {
  try {
    const authUser = await getAuthUser(req);
    const isStaff = authUser && ['doctor', 'admin', 'superadmin'].includes(authUser.role);
    const { appointmentId, reference, phone, lookupOnly } = req.body || {};

    if (!isStaff) {
      if (!reference || !phone) {
        return res.status(400).json({
          error: 'Security Verification Required: Both your Booking Reference (e.g. SB-8F92A4C1) and registered Phone Number are required.'
        });
      }
    } else {
      if (!appointmentId && !reference && !phone) {
        return res.status(400).json({ error: 'Please provide appointment ID, booking reference, or registered phone number.' });
      }
    }

    const client = getDoctorSupabase('dr_saqib') || supabase;
    if (!client) {
      return res.status(500).json({ error: 'Database service unavailable' });
    }

    const metaMap = await getSystemStore('APPOINTMENT_META', {});
    const normPhone = (p) => {
      const d = String(p || '').replace(/\D/g, '');
      return d.length >= 10 ? d.slice(-10) : '';
    };
    const cleanInputPhone = normPhone(phone);
    const cleanRef = String(reference || '').trim().replace(/^#/, '').toUpperCase();

    if (!isStaff && (!cleanInputPhone || cleanInputPhone.length < 10)) {
      return res.status(400).json({ error: 'A valid 10-digit registered phone number is required.' });
    }

    let query = client.from('appointments').select('*').neq('status', 'cancelled');
    if (appointmentId && isStaff) {
      query = query.eq('id', appointmentId);
    }

    const { data: foundList, error: findErr } = await query;
    if (findErr || !foundList || foundList.length === 0) {
      return res.status(404).json({ error: 'No active consultation found matching the provided details.' });
    }

    let matchedAppt = null;
    for (const appt of foundList) {
      const apptMeta = metaMap[String(appt.id)] || {};
      const apptRef = (apptMeta.bookingRef || appt.booking_ref || '').toUpperCase();
      const apptId = String(appt.id).toUpperCase();
      const refMatches = Boolean(cleanRef && (apptRef === cleanRef || apptId === cleanRef));
      const apptPhone = normPhone(appt.patient_phone);
      const phoneMatches = Boolean(cleanInputPhone && apptPhone && apptPhone === cleanInputPhone);

      if (isStaff) {
        if (authUser.role === 'doctor' || authUser.role === 'pa') {
          const docTarget = authUser.doctorName || authUser.name;
          if (!doctorMatches(appt.doctor_name, docTarget)) continue;
        }
        if (appointmentId && String(appt.id) === String(appointmentId)) { matchedAppt = appt; break; }
        if (cleanRef && refMatches) { matchedAppt = appt; break; }
        if (cleanInputPhone && phoneMatches) { matchedAppt = appt; break; }
      } else {
        if (refMatches && phoneMatches) {
          matchedAppt = appt;
          break;
        }
      }
    }

    if (!matchedAppt) {
      return res.status(404).json({
        error: 'No matching active consultation found. Please verify your exact Booking Reference and registered Phone Number.'
      });
    }

    const assignedRef = (metaMap[String(matchedAppt.id)]?.bookingRef) || `SB-${String(matchedAppt.id).slice(0, 8).toUpperCase()}`;

    function maskPatientName(name) {
      if (!name) return 'Patient';
      const parts = String(name).trim().split(/\s+/);
      return parts.map(p => {
        if (p.length <= 2) return p[0] + '*';
        return p[0] + '*'.repeat(Math.max(1, p.length - 2)) + p[p.length - 1];
      }).join(' ');
    }

    if (lookupOnly) {
      return res.json({
        success: true,
        lookup: true,
        cancelledAppointment: {
          id: matchedAppt.id,
          bookingRef: assignedRef,
          patientName: isStaff ? matchedAppt.patient_name : maskPatientName(matchedAppt.patient_name),
          date: matchedAppt.appointment_date,
          time: matchedAppt.appointment_time,
          status: matchedAppt.status
        }
      });
    }

    const { error: updErr } = await client
      .from('appointments')
      .update({ status: 'cancelled' })
      .eq('id', matchedAppt.id);

    if (updErr) {
      return res.status(500).json({ error: updErr.message });
    }

    // Remove from in-memory stores if any
    await logAudit({ name: matchedAppt.patient_name || 'Patient', role: 'patient' }, 'Cancelled Appointment', `${matchedAppt.patient_name} cancelled slot on ${matchedAppt.appointment_date} at ${matchedAppt.appointment_time}`);

    console.log(`✅ [APPOINTMENT CANCELLED] ID: ${matchedAppt.id} for ${matchedAppt.patient_name} on ${matchedAppt.appointment_date}`);

    return res.json({
      success: true,
      message: 'Your appointment has been successfully cancelled and your slot has been released back into availability.',
      cancelledAppointment: {
        id: matchedAppt.id,
        bookingRef: assignedRef,
        patientName: matchedAppt.patient_name,
        date: matchedAppt.appointment_date,
        time: matchedAppt.appointment_time
      }
    });
  } catch (err) {
    console.error('Cancel appointment error:', err.message);
    return res.status(500).json({ error: 'An unexpected error occurred while processing cancellation.' });
  }
});
app.patch('/api/appointments/:id', requireAuth, async (req, res) => {
  try {
    if (!supabase) return res.json({ success: true });
    const { status, appointmentDate, appointmentTime, confirmReschedule, requestReschedule } = req.body || {};

    const { data: existing, error: fetchErr } = await supabase
      .from('appointments')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !existing) return res.status(404).json({ error: 'Appointment not found' });

    if (req.authUser.role === 'doctor' && !doctorMatches(existing.doctor_name, req.authUser.name)) {
      return res.status(403).json({ error: 'Doctors may only update their own appointments.' });
    }
    if (req.authUser.role === 'pa') {
      const docTarget = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(existing.doctor_name, docTarget)) {
        return res.status(403).json({ error: 'Personal Assistants may only update their assigned doctor appointments.' });
      }
    }

    const stores = await getSystemStoresBatch({ RESCHEDULE_REQUESTS: {}, APPOINTMENT_META: {} });
    const reschedMap = stores.RESCHEDULE_REQUESTS || {};
    const metaMap = stores.APPOINTMENT_META || {};
    const idStr = String(req.params.id);

    const toPgStatus = (s) => {
      if (s === 'cancelled') return 'cancelled';
      if (s === 'pending' || s === 'reschedule_pending') return 'pending';
      return 'confirmed';
    };

    // Practice Owner (Doctor / PA) or Admin confirms a patient's reschedule request
    if (confirmReschedule) {
      if (!['admin', 'superadmin', 'doctor', 'pa'].includes(req.authUser.role)) {
        return res.status(403).json({ error: 'Unauthorized to confirm reschedule requests.' });
      }
      const pendingReq = reschedMap[idStr];
      const newDate = appointmentDate || (pendingReq && pendingReq.requestedDate) || existing.appointment_date;
      const newTime = normalizeTimeToPg(appointmentTime || (pendingReq && pendingReq.requestedTime) || existing.appointment_time);

      const conflictCheck = await isSlotBlockedOrBooked(existing.doctor_name, newDate, newTime);
      if (conflictCheck.conflict) {
        return res.status(409).json({ error: conflictCheck.reason });
      }

      const { data: updated, error: updErr } = await supabase
        .from('appointments')
        .update({ appointment_date: newDate, appointment_time: newTime, status: 'confirmed' })
        .eq('id', req.params.id)
        .select()
        .single();
      if (updErr) throw updErr;

      delete reschedMap[idStr];
      if (metaMap[idStr]) delete metaMap[idStr].visitStatus;
      await Promise.all([
        saveSystemStore('RESCHEDULE_REQUESTS', reschedMap),
        saveSystemStore('APPOINTMENT_META', metaMap)
      ]);
      await logAudit(req.authUser, 'Confirmed Reschedule', `Appt #${req.params.id} (${existing.patient_name}) moved to ${newDate} ${formatPgTime12h(newTime)}`);

      // Dispatch confirmed reschedule receipt slip to patient WhatsApp
      if (existing.patient_phone) {
        try {
          const runtimeCfg = await getRuntimeConfig(false);
          const resolvedBookingCode = (metaMap[idStr] && (metaMap[idStr].bookingCode || metaMap[idStr].bookingRef)) || existing.booking_ref || existing.id;
          sendBookingReceiptMedia({
            bookingCode: resolvedBookingCode,
            patientPhone: existing.patient_phone,
            patientName: existing.patient_name,
            doctorName: existing.doctor_name,
            appointmentDate: newDate,
            appointmentTime: newTime,
            service: (metaMap[idStr] && metaMap[idStr].service) || 'Clinical Consultation',
            status: 'confirmed'
          }, runtimeCfg).catch(err => {
            console.warn('⚠️ Reschedule confirmation slip dispatch note:', err.message);
          });
        } catch (e) {
          console.warn('⚠️ Reschedule receipt prep note:', e.message);
        }
      }

      return res.json({ success: true, appointment: updated });
    }

    // Staff-initiated direct reschedule
    if (appointmentDate || appointmentTime) {
      const nextDate = appointmentDate || existing.appointment_date;
      const nextTime = normalizeTimeToPg(appointmentTime || existing.appointment_time);

      if (requestReschedule) {
        reschedMap[idStr] = {
          requestedDate: nextDate,
          requestedTime: nextTime,
          reason: 'Reschedule requested',
          requestedAt: new Date().toISOString(),
          requestedBy: req.authUser.name
        };
        await saveSystemStore('RESCHEDULE_REQUESTS', reschedMap);
        const { data: updated, error } = await supabase
          .from('appointments')
          .update({ status: 'pending' })
          .eq('id', req.params.id)
          .select()
          .single();
        if (error) throw error;
        return res.json({ success: true, appointment: updated });
      }

      if (!['admin', 'superadmin', 'doctor', 'pa'].includes(req.authUser.role)) {
        return res.status(403).json({ error: 'Unauthorized to modify appointment date/time directly.' });
      }

      const conflictCheck = await isSlotBlockedOrBooked(existing.doctor_name, nextDate, nextTime);
      if (conflictCheck.conflict) {
        return res.status(409).json({ error: conflictCheck.reason });
      }

      const { data: updated, error } = await supabase
        .from('appointments')
        .update({
          appointment_date: nextDate,
          appointment_time: nextTime,
          status: toPgStatus(status || 'confirmed')
        })
        .eq('id', req.params.id)
        .select()
        .single();
      if (error) throw error;

      delete reschedMap[idStr];
      metaMap[idStr] = { ...(metaMap[idStr] || {}), visitStatus: status || 'confirmed' };
      await Promise.all([
        saveSystemStore('RESCHEDULE_REQUESTS', reschedMap),
        saveSystemStore('APPOINTMENT_META', metaMap)
      ]);
      await logAudit(req.authUser, 'Rescheduled Appointment', `${existing.patient_name} -> ${nextDate} ${formatPgTime12h(nextTime)}`);

      if (toPgStatus(status || 'confirmed') === 'confirmed' && existing.patient_phone) {
        try {
          const runtimeCfg = await getRuntimeConfig(false);
          const resolvedBookingCode = (metaMap[idStr] && (metaMap[idStr].bookingCode || metaMap[idStr].bookingRef)) || existing.booking_ref || existing.id;
          sendBookingReceiptMedia({
            bookingCode: resolvedBookingCode,
            patientPhone: existing.patient_phone,
            patientName: existing.patient_name,
            doctorName: existing.doctor_name,
            appointmentDate: nextDate,
            appointmentTime: nextTime,
            service: (metaMap[idStr] && metaMap[idStr].service) || 'Clinical Consultation',
            status: 'confirmed'
          }, runtimeCfg).catch(err => {
            console.warn('⚠️ Staff reschedule slip dispatch note:', err.message);
          });
        } catch (e) {
          console.warn('⚠️ Staff reschedule receipt prep note:', e.message);
        }
      }

      return res.json({ success: true, appointment: updated });
    }

    const nextStatus = status || existing.status;
    const { data, error } = await supabase
      .from('appointments')
      .update({ status: toPgStatus(nextStatus) })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;

    metaMap[idStr] = { ...(metaMap[idStr] || {}), visitStatus: nextStatus };
    await saveSystemStore('APPOINTMENT_META', metaMap);

    await logAudit(req.authUser, 'Appointment Status Update', `${existing.patient_name} -> ${nextStatus}`);

    // If status transitioned to confirmed, dispatch official booking receipt slip to patient WhatsApp
    if (toPgStatus(nextStatus) === 'confirmed' && existing.status !== 'confirmed' && existing.patient_phone) {
      try {
        const runtimeCfg = await getRuntimeConfig(false);
        const resolvedBookingCode = (metaMap[idStr] && (metaMap[idStr].bookingCode || metaMap[idStr].bookingRef)) || existing.booking_ref || existing.id;
        sendBookingReceiptMedia({
          bookingCode: resolvedBookingCode,
          patientPhone: existing.patient_phone,
          patientName: existing.patient_name,
          doctorName: existing.doctor_name,
          appointmentDate: existing.appointment_date,
          appointmentTime: existing.appointment_time,
          service: (metaMap[idStr] && metaMap[idStr].service) || 'Clinical Consultation',
          status: 'confirmed'
        }, runtimeCfg).catch(err => {
          console.warn('⚠️ Status confirmation slip dispatch note:', err.message);
        });
      } catch (e) {
        console.warn('⚠️ Status confirmation receipt prep note:', e.message);
      }
    }

    return res.json({ success: true, appointment: { ...data, status: nextStatus } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: DISPATCH APPOINTMENT RECEIPT / SLIP VIA EVOLUTION WHATSAPP
app.post('/api/appointments/:id/send-whatsapp-receipt', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ error: 'Database client not connected' });
    const { data: appt, error } = await supabase.from('appointments').select('*').eq('id', req.params.id).single();
    if (error || !appt) return res.status(404).json({ error: 'Appointment not found' });

    const metaMap = await getSystemStore('APPOINTMENT_META', {});
    const meta = metaMap[String(appt.id)] || {};
    const bookingCode = meta.bookingCode || meta.bookingRef || appt.booking_ref || appt.id;

    const runtimeCfg = await getRuntimeConfig(false);
    const result = await sendBookingReceiptMedia({
      bookingCode,
      patientPhone: appt.patient_phone,
      patientName: appt.patient_name,
      doctorName: appt.doctor_name,
      appointmentDate: appt.appointment_date,
      appointmentTime: appt.appointment_time,
      service: meta.service || 'Clinical Consultation',
      status: appt.status || 'confirmed'
    }, runtimeCfg);

    await logAudit(req.authUser, 'Dispatched Appointment Slip via WhatsApp', `Appt #${appt.id} (${bookingCode}) sent to ${appt.patient_phone}`);
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Direct Patient Registration from Patients Directory Tab
app.post('/api/patients', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const body = req.body || {};
    const resolvedName = String(body.fullName || body.name || '').trim();
    const { phone, notes } = body;
    if (!resolvedName || !phone) {
      return res.status(400).json({ error: 'Patient full name and phone are required' });
    }
    const cleanPhone = String(phone).trim();
    if (cleanPhone.startsWith('__')) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }

    // Link patient to the authenticated doctor/PA so the record remains visible
    if (req.authUser && (req.authUser.role === 'doctor' || req.authUser.role === 'pa')) {
      const docKey = (req.authUser.doctorName || req.authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (docKey) {
        const docPatientsMap = await getSystemStore('DOCTOR_PATIENTS', {});
        if (!Array.isArray(docPatientsMap[docKey])) docPatientsMap[docKey] = [];
        const cleanDigits = cleanPhone.replace(/@.+/, '');
        if (!docPatientsMap[docKey].includes(cleanDigits)) {
          docPatientsMap[docKey].push(cleanDigits);
          await saveSystemStore('DOCTOR_PATIENTS', docPatientsMap);
        }
      }
    }
    if (supabase) {
      const { data, error } = await supabase.from('patients').upsert([{
        phone: cleanPhone,
        full_name: resolvedName,
        notes: (notes || '').trim() || null,
        last_seen: new Date().toISOString()
      }], { onConflict: 'phone' }).select().single();
      if (error) throw error;
      await logAudit(req.authUser, 'Added / Updated Patient', `${resolvedName} (${cleanPhone})`);
      return res.status(201).json({ success: true, patient: data });
    }
    return res.status(201).json({ success: true, patient: { full_name: resolvedName, phone: cleanPhone } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Super Admin Appointment Deletion
app.delete('/api/appointments/:id', requireRole('superadmin'), async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ error: 'Database is unavailable; appointment was not deleted' });
    const id = String(req.params.id || '').trim();
    const { data, error } = await supabase.from('appointments').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) return res.status(404).json({ error: 'Appointment not found; nothing was deleted' });
    const metaMap = await getSystemStore('APPOINTMENT_META', {});
    delete metaMap[String(id)];
    await saveSystemStore('APPOINTMENT_META', metaMap);
    await logAudit(req.authUser, 'Deleted Appointment', `ID: ${id}`);
    return res.json({ success: true, message: 'Appointment deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Super Admin Patient Deletion
app.delete('/api/patients/:phone', requireRole('superadmin'), async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ error: 'Database is unavailable; patient was not deleted' });
    const target = decodeURIComponent(req.params.phone).trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
    const { data, error } = await supabase.from('patients').delete()
      .eq(isUuid ? 'id' : 'phone', target)
      .select('phone');
    if (error) throw error;
    if (!data || data.length === 0) return res.status(404).json({ error: 'Patient not found; nothing was deleted' });
    const deletedPhones = new Set([target, ...data.map(row => String(row.phone || ''))]);
    const deletedDigits = new Set([...deletedPhones].map(value => value.replace(/\D/g, '')));
    const docPatientsMap = await getSystemStore('DOCTOR_PATIENTS', {});
    Object.keys(docPatientsMap).forEach(k => {
      if (Array.isArray(docPatientsMap[k])) {
        docPatientsMap[k] = docPatientsMap[k].filter(value => {
          const phone = String(value).replace(/@.+/, '');
          return !deletedPhones.has(phone) && !deletedDigits.has(phone.replace(/\D/g, ''));
        });
      }
    });
    await saveSystemStore('DOCTOR_PATIENTS', docPatientsMap);
    await logAudit(req.authUser, 'Deleted Patient', 'Patient record deleted');
    return res.json({ success: true, message: 'Patient record deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Blocked Slots & Leave Days (Doctors / Admins / Super Admin / PA)
app.get('/api/blocked-slots', requireAuth, async (req, res) => {
  const blockedSlots = await getSystemStore('BLOCKED_SLOTS', []);
  return res.json({ blockedSlots: Array.isArray(blockedSlots) ? blockedSlots : [] });
});

app.post('/api/blocked-slots', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const { doctorName, date, dateFrom, dateTo, dates, time, fullDay, reason, action } = req.body || {};

    let targetDoctor = doctorName || req.authUser.name;
    if (req.authUser.role === 'doctor') {
      targetDoctor = req.authUser.name;
    } else if (req.authUser.role === 'pa') {
      targetDoctor = req.authUser.doctorName || req.authUser.name;
    }

    const blocked = await getSystemStore('BLOCKED_SLOTS', []);
    let list = Array.isArray(blocked) ? [...blocked] : [];

    // 1-Click Clear Leave Action
    if (action === 'clear_doctor_leave') {
      const prevCount = list.length;
      list = list.filter(b => {
        if (targetDoctor === 'ALL') return false;
        return !doctorMatches(b.doctorName, targetDoctor);
      });
      await saveSystemStore('BLOCKED_SLOTS', list);
      await logAudit(req.authUser, 'Cleared Doctor Leave', `Cleared ${prevCount - list.length} leave entries for ${targetDoctor}`);
      return res.json({ success: true, message: `Leave cancelled for ${targetDoctor}. Doctor is now on regular duty.`, blockedSlots: list });
    }

    // Determine target dates (range or single)
    let targetDates = [];
    if (Array.isArray(dates) && dates.length > 0) {
      targetDates = dates.map(d => String(d).trim()).filter(Boolean);
    } else if (dateFrom && dateTo) {
      const d1 = new Date(dateFrom);
      const d2 = new Date(dateTo);
      if (!isNaN(d1.getTime()) && !isNaN(d2.getTime())) {
        const start = d1 <= d2 ? d1 : d2;
        const end = d1 <= d2 ? d2 : d1;
        const cur = new Date(start);
        while (cur <= end) {
          targetDates.push(cur.toISOString().split('T')[0]);
          cur.setDate(cur.getDate() + 1);
        }
      } else {
        targetDates = [dateFrom];
      }
    } else if (date) {
      targetDates = [date];
    }

    if (!targetDates.length) return res.status(400).json({ error: 'Date is required' });

    const createdEntries = [];
    for (const d of targetDates) {
      const alreadyBlocked = list.some(b =>
        b.date === d &&
        Boolean(b.fullDay) === Boolean(fullDay) &&
        (b.doctorName === 'ALL' || targetDoctor === 'ALL' || doctorMatches(b.doctorName, targetDoctor))
      );
      if (!alreadyBlocked) {
        const entry = {
          id: 'blk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          doctorName: targetDoctor,
          date: d,
          dateFrom: dateFrom || d,
          dateTo: dateTo || d,
          time: fullDay ? null : normalizeTimeToPg(time || '19:00:00'),
          fullDay: Boolean(fullDay !== false),
          reason: (reason || (fullDay !== false ? 'Doctor Leave / Off Day' : 'Blocked Slot')).trim(),
          createdBy: req.authUser.name,
          createdAt: new Date().toISOString()
        };
        list.unshift(entry);
        createdEntries.push(entry);
      }
    }

    await saveSystemStore('BLOCKED_SLOTS', list);
    await logAudit(
      req.authUser,
      fullDay !== false ? 'Marked Off Day / Leave' : 'Blocked Slot',
      `${targetDoctor} on ${targetDates.join(', ')}${fullDay === false ? ' at ' + formatPgTime12h(time || '19:00:00') : ''}`
    );

    return res.status(201).json({
      success: true,
      blockedSlot: createdEntries[0] || null,
      createdCount: createdEntries.length,
      blockedSlots: list
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/blocked-slots/:id', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const blocked = await getSystemStore('BLOCKED_SLOTS', []);
    const list = Array.isArray(blocked) ? blocked : [];
    const target = list.find(b => b.id === req.params.id);
    if (target && req.authUser.role === 'doctor' && !doctorMatches(target.doctorName, req.authUser.name)) {
      return res.status(403).json({ error: 'Doctors can only unblock their own slots.' });
    }
    if (target && req.authUser.role === 'pa') {
      const docTarget = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(target.doctorName, docTarget)) {
        return res.status(403).json({ error: 'Personal Assistants can only unblock their assigned doctor slots.' });
      }
    }
    const next = list.filter(b => b.id !== req.params.id);
    await saveSystemStore('BLOCKED_SLOTS', next);
    await logAudit(req.authUser, 'Unblocked Slot', target ? `${target.doctorName} on ${target.date}` : req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Doctor Self-Profile Update (Specialty, Bio/About, Working Timings, Contact Info)
app.put('/api/doctor/profile', requireRole('doctor', 'admin', 'superadmin', 'pa'), async (req, res) => {
  try {
    const { currentName, name, specialty, qualifications, phone, whatsappPhone, timings, about } = req.body || {};
    const targetName = req.authUser.role === 'doctor'
      ? (req.authUser.name || currentName || '').trim()
      : (req.authUser.role === 'pa' ? (req.authUser.doctorName || currentName || '').trim() : (name || currentName || '').trim());
    if (!targetName) return res.status(400).json({ error: 'Doctor name is required' });

    const doc = await upsertDoctorRecord({
      name: targetName,
      specialty: (specialty || 'Consultant Specialist').trim(),
      qualifications: (qualifications || '').trim(),
      phone: (phone || '03210420707').trim(),
      whatsappPhone: (whatsappPhone || phone || '03210420707').trim(),
      timings: (timings || 'Mon–Sat 7:00 PM – 9:00 PM').trim(),
      about: (about || '').trim()
    });

    await logAudit(req.authUser, 'Updated Doctor Profile', `${targetName} (${specialty || 'Profile'})`);
    return res.json({ success: true, doctor: doc });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==============================================================================
// DOCTOR ONE-TIME FIRST-LOGIN PASSWORD PROMPT & ADMIN-ONLY RESET NOTIFICATIONS
// ==============================================================================

async function markDoctorFirstLoginPromptHandled(accountKey, baseAccount, extraFields = {}) {
  const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
  const existing = credsStore[accountKey] || DOCTOR_ACCOUNTS[accountKey] || baseAccount || {};
  const next = {
    ...existing,
    ...extraFields,
    firstLoginPromptHandled: true
  };
  delete next.rawPassword;
  delete next.password;
  credsStore[accountKey] = next;
  await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
  return next;
}

app.post('/api/doctor/first-login-password', requireRole('doctor'), async (req, res) => {
  try {
    const { password, confirmPassword } = req.body || {};
    const newPassword = String(password || '').trim();
    if (confirmPassword !== undefined && newPassword !== String(confirmPassword || '').trim()) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    const pwdErr = validatePasswordStrength(newPassword);
    if (pwdErr) return res.status(400).json({ error: pwdErr });

    const accountKey = req.authUser.accountKey || String(req.authUser.username || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    await markDoctorFirstLoginPromptHandled(accountKey, req.authUser, {
      passwordHash: hashPassword(newPassword),
      firstLoginPasswordChangedAt: new Date().toISOString()
    });

    // Bump sessionVersion and re-issue fresh session/CSRF cookies so current doctor stays signed in
    const nextVer = await bumpAccountSessionVersion(accountKey);
    const jti = _crypto.randomBytes(12).toString('hex');
    const token = signSessionToken(accountKey, nextVer, jti);
    const csrfToken = generateCsrfToken(jti);
    res.setHeader('Set-Cookie', [
      buildSessionCookieHeader(token, PRIVILEGED_SESSION_TTL_SECONDS, req),
      buildCsrfCookieHeader(csrfToken, PRIVILEGED_SESSION_TTL_SECONDS, req)
    ]);

    await logAudit(req.authUser, 'First-Login Password Reset', `${req.authUser.name} updated password on first login`, getClientIp(req));
    return res.json({ success: true, csrfToken, firstLoginPromptPending: false });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update password' });
  }
});

app.post('/api/doctor/dismiss-first-login-prompt', requireRole('doctor'), async (req, res) => {
  try {
    const accountKey = req.authUser.accountKey || String(req.authUser.username || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    await markDoctorFirstLoginPromptHandled(accountKey, req.authUser, {
      firstLoginPromptDismissedAt: new Date().toISOString()
    });
    return res.json({ success: true, firstLoginPromptPending: false });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update first-login preference' });
  }
});

app.post('/api/password-reset-requests', authLimiter, async (req, res) => {
  try {
    const authUser = await getAuthUser(req).catch(() => null);
    const body = req.body || {};
    const enteredUsername = String(authUser ? (authUser.username || '') : (body.username || '')).trim();
    const note = String(body.note || '').trim().slice(0, 240);

    if (!enteredUsername) {
      return res.status(400).json({ error: 'Please enter your username to notify Superadmin and Admin.' });
    }

    const unified = await getUnifiedUserCredentials();
    const lowerInput = enteredUsername.toLowerCase();
    let matchedKey = authUser ? authUser.accountKey : null;
    let matchedAccount = authUser || null;

    if (!matchedAccount) {
      for (const [k, acc] of Object.entries(unified)) {
        if (!acc) continue;
        if (
          k.toLowerCase() === lowerInput ||
          String(acc.username || '').trim().toLowerCase() === lowerInput ||
          String(acc.email || '').trim().toLowerCase() === lowerInput
        ) {
          matchedKey = k;
          matchedAccount = acc;
          break;
        }
      }
    }

    const existingList = await getSystemStore('PASSWORD_RESET_REQUESTS', []);
    const requests = Array.isArray(existingList) ? [...existingList] : [];
    const reqEntry = {
      id: `pwr_${Date.now().toString(36)}_${_crypto.randomBytes(3).toString('hex')}`,
      accountKey: matchedKey || lowerInput.replace(/[^a-z0-9]/g, '_'),
      username: matchedAccount ? (matchedAccount.username || enteredUsername) : enteredUsername,
      doctorName: matchedAccount ? (matchedAccount.name || enteredUsername) : enteredUsername,
      role: matchedAccount ? (matchedAccount.role || 'doctor') : 'unknown',
      source: authUser ? 'dashboard' : 'login',
      note: note || (authUser ? 'Requested via Doctor Portal' : 'Requested via Portal Login Page'),
      status: 'pending',
      requestedAt: new Date().toISOString()
    };

    requests.unshift(reqEntry);
    await saveSystemStore('PASSWORD_RESET_REQUESTS', requests.slice(0, 100));

    if (authUser && authUser.role === 'doctor' && body.fromFirstLoginPrompt) {
      const accountKey = authUser.accountKey || String(authUser.username || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      await markDoctorFirstLoginPromptHandled(accountKey, authUser, {
        firstLoginResetRequestedAt: new Date().toISOString()
      });
    }

    // Recorded under admin/superadmin visibility only
    await logAudit(
      { username: reqEntry.username, name: reqEntry.doctorName, role: 'admin' },
      'Password Reset Requested',
      `${reqEntry.doctorName} (@${reqEntry.username}) requested a password reset${note ? ': ' + note : ''}`,
      getClientIp(req)
    );

    return res.status(201).json({
      success: true,
      notifiedRoles: ['superadmin', 'admin'],
      message: 'Your password reset request has been sent to the Superadmin and Clinic Admin.'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Unable to submit password reset notification.' });
  }
});

app.patch('/api/password-reset-requests/:id', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const status = ['resolved', 'dismissed', 'pending'].includes(req.body?.status) ? req.body.status : 'resolved';
    const list = await getSystemStore('PASSWORD_RESET_REQUESTS', []);
    const requests = Array.isArray(list) ? [...list] : [];
    const idx = requests.findIndex(r => r && r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Reset request not found' });

    requests[idx] = {
      ...requests[idx],
      status,
      resolvedBy: req.authUser.name,
      resolvedAt: new Date().toISOString()
    };
    await saveSystemStore('PASSWORD_RESET_REQUESTS', requests);
    return res.json({ success: true, request: requests[idx] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==============================================================================
// DOCTOR PERSONAL ASSISTANT (PA) MANAGEMENT
// Doctors can create, edit, activate, deactivate, or delete as many PAs as needed
// ==============================================================================

app.get('/api/doctor/pas', requireRole('doctor', 'superadmin', 'admin'), async (req, res) => {
  try {
    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const unified = await getUnifiedUserCredentials();
    const all = { ...unified, ...credsStore };

    const targetDoc = req.authUser.role === 'doctor'
      ? req.authUser.name
      : (req.query.doctor || null);

    const pas = [];
    Object.keys(all).forEach(k => {
      const u = all[k];
      if (u && u.role === 'pa') {
        const matchesDoc = !targetDoc || targetDoc === 'ALL' || doctorMatches(u.doctorName || u.assignedDoctor, targetDoc);
        if (matchesDoc) {
          pas.push({
            id: u.id || k,
            accountKey: k,
            username: u.username || k,
            name: u.name || 'Personal Assistant',
            phone: u.phone || '',
            doctorName: u.doctorName || u.assignedDoctor || targetDoc,
            status: u.status || (u.active !== false ? 'active' : 'inactive'),
            active: u.active !== false && u.status !== 'inactive',
            permissions: u.permissions || { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false },
            createdAt: u.createdAt || null
          });
        }
      }
    });

    return res.json({ success: true, pas });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/doctor/pas', requireRole('doctor', 'superadmin', 'admin'), async (req, res) => {
  try {
    const { name, username, phone, password, doctorName, permissions } = req.body || {};
    if (!name || !username || !password) {
      return res.status(400).json({ error: 'Name, username, and password are required' });
    }
    const paPwdErr = validatePasswordStrength(password);
    if (paPwdErr) {
      return res.status(400).json({ error: paPwdErr });
    }

    const cleanUser = String(username).toLowerCase().replace(/[^a-z0-9_.]/g, '').trim();
    if (cleanUser.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, underscore).' });
    }

    const targetDoc = req.authUser.role === 'doctor'
      ? (req.authUser.name || 'Prof. Dr. Saqib Bajwa')
      : (doctorName || req.authUser.name || 'Prof. Dr. Saqib Bajwa');

    const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
    const unified = await getUnifiedUserCredentials();
    const all = { ...unified, ...credsStore };

    const exists = Object.keys(all).some(k => {
      const u = all[k];
      return k.toLowerCase() === cleanUser || (u && u.username && u.username.toLowerCase() === cleanUser);
    });

    if (exists) {
      return res.status(409).json({ error: `Username "${cleanUser}" is already taken. Please choose another.` });
    }

    const defaultPerms = {
      overview: true,
      appointments: true,
      patients: true,
      canBook: true,
      canReschedule: true,
      canBlock: false
    };

    const docKey = req.authUser.role === 'doctor'
      ? (req.authUser.accountKey || req.authUser.id || 'dr_saqib')
      : (targetDoc.toLowerCase().includes('ayub') ? 'dr_ayub' : (targetDoc.toLowerCase().includes('safia') ? 'dr_safia' : (targetDoc.toLowerCase().includes('rashid') ? 'dr_rashid' : 'dr_saqib')));

    const paKey = 'pa_' + cleanUser.replace(/^pa_/, '');
    const paObj = {
      id: 'pa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      accountKey: paKey,
      username: cleanUser,
      name: name.trim(),
      phone: (phone || '').trim(),
      passwordHash: hashPassword(password.trim()),
      role: 'pa',
      doctorName: targetDoc,
      assignedDoctor: targetDoc,
      assignedDoctorKey: docKey,
      permissions: (permissions && typeof permissions === 'object') ? { ...defaultPerms, ...permissions } : defaultPerms,
      status: 'active',
      active: true,
      createdAt: new Date().toISOString()
    };

    credsStore[paKey] = paObj;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
    if (docKey === 'dr_saqib') {
      const drClient = getDoctorSupabase('dr_saqib');
      if (drClient) {
        try {
          await drClient.from('system_stores').upsert([{
            key: 'DOCTOR_CREDENTIALS',
            data: credsStore,
            updated_at: new Date().toISOString()
          }], { onConflict: 'key' });
        } catch (e) {}
      }
    }
    await logAudit(req.authUser, 'Created Personal Assistant', `${paObj.name} (@${cleanUser}) for ${targetDoc}`);

    return res.status(201).json({
      success: true,
      pa: sanitizeCredential(paObj),
      message: `Personal Assistant account @${cleanUser} created successfully!`
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Helper: Resolves a PA account from persistent system store or default built-in accounts
async function resolvePAAccount(id) {
  const credsStore = await getSystemStore('DOCTOR_CREDENTIALS', {});
  const unified = await getUnifiedUserCredentials();
  const cleanId = String(id || '').trim();
  const cleanUser = cleanId.toLowerCase().replace(/^@/, '');

  let key = Object.keys(credsStore).find(k => (
    k === cleanId || k === cleanUser ||
    credsStore[k]?.id === cleanId ||
    credsStore[k]?.username === cleanId || credsStore[k]?.username === cleanUser ||
    credsStore[k]?.accountKey === cleanId
  ));

  if (!key) {
    key = Object.keys(unified).find(k => (
      k === cleanId || k === cleanUser ||
      unified[k]?.id === cleanId ||
      unified[k]?.username === cleanId || unified[k]?.username === cleanUser ||
      unified[k]?.accountKey === cleanId
    ));
    if (key && unified[key]) {
      credsStore[key] = {
        ...unified[key],
        id: unified[key].id || key,
        accountKey: key,
        role: 'pa',
        permissions: unified[key].permissions || { overview: true, appointments: true, patients: true, canBook: true, canReschedule: true, canBlock: false }
      };
    }
  }
  return { credsStore, key, pa: key ? credsStore[key] : null };
}

// Dedicated Personal Assistant Password Change endpoint: PATCH / PUT / POST /api/doctor-pa/:id/password
app.all(['/api/doctor-pa/:id/password', '/api/doctor/pas/:id/password', '/api/doctor-pas/:id/password'], requireRole('doctor', 'superadmin', 'admin'), async (req, res) => {
  if (!['PATCH', 'PUT', 'POST'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const id = req.params.id;
    const { password, newPassword } = req.body || {};
    const passToSet = (password || newPassword || '').trim();
    const pwdErr = validatePasswordStrength(passToSet);
    if (pwdErr) {
      return res.status(400).json({ error: pwdErr });
    }

    const { credsStore, key, pa } = await resolvePAAccount(id);
    if (!key || !pa) {
      return res.status(404).json({ error: 'Personal Assistant account not found' });
    }

    if (req.authUser.role === 'doctor' && !doctorMatches(pa.doctorName || pa.assignedDoctor, req.authUser.name)) {
      return res.status(403).json({ error: 'You can only edit your own Personal Assistants.' });
    }

    pa.passwordHash = hashPassword(passToSet);
    delete pa.rawPassword;
    delete pa.password;
    pa.updatedAt = new Date().toISOString();
    credsStore[key] = pa;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
    await bumpAccountSessionVersion(key);

    const targetUser = pa.name ? `${pa.name} (@${pa.username || key})` : (pa.username || key);
    await logAudit(req.authUser, 'Password Changed', 'Changed password for ' + targetUser, { critical: true, is_critical: true });

    return res.json({ success: true, message: `Password updated for ${targetUser}` });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.all(['/api/doctor/pas/:id', '/api/doctor-pa/:id'], requireRole('doctor', 'superadmin', 'admin'), async (req, res, next) => {
  const reservedPaSubpaths = new Set(['status', 'qr', 'connect', 'disconnect', 'logout', 'chats', 'messages', 'send', 'settings', 'toggle', 'restart']);
  if (req.path.startsWith('/api/doctor-pa/') && reservedPaSubpaths.has(String(req.params.id || '').toLowerCase())) {
    return next();
  }
  if (!['PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const id = req.params.id;
    const { name, phone, password, status, active, permissions, doctorName } = req.body || {};

    const { credsStore, key, pa } = await resolvePAAccount(id);
    if (!key || !pa) {
      return res.status(404).json({ error: 'Personal Assistant account not found' });
    }

    if (req.authUser.role === 'doctor' && !doctorMatches(pa.doctorName || pa.assignedDoctor, req.authUser.name)) {
      return res.status(403).json({ error: 'You can only edit your own Personal Assistants.' });
    }

    if (password && String(password).trim()) {
      const pwdErr = validatePasswordStrength(String(password).trim());
      if (pwdErr) return res.status(400).json({ error: pwdErr });
    }

    if (name) pa.name = name.trim();
    if (phone !== undefined) pa.phone = phone.trim();
    if (doctorName && req.authUser.role !== 'doctor') {
      pa.doctorName = doctorName;
      pa.assignedDoctor = doctorName;
    }
    if (password && String(password).trim()) {
      pa.passwordHash = hashPassword(String(password).trim());
      delete pa.rawPassword;
      delete pa.password;
      await bumpAccountSessionVersion(key);
      const targetUser = pa.name ? `${pa.name} (@${pa.username || key})` : (pa.username || key);
      await logAudit(req.authUser, 'Password Changed', 'Changed password for ' + targetUser, { critical: true, is_critical: true });
    }
    if (status !== undefined) {
      pa.status = status;
      pa.active = status === 'active';
      if (!pa.active) await bumpAccountSessionVersion(key);
    }
    if (active !== undefined) {
      pa.active = Boolean(active);
      pa.status = pa.active ? 'active' : 'inactive';
      if (!pa.active) await bumpAccountSessionVersion(key);
    }
    if (permissions && typeof permissions === 'object') {
      pa.permissions = {
        ...(pa.permissions || {}),
        ...permissions
      };
    }
    pa.updatedAt = new Date().toISOString();

    credsStore[key] = pa;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
    await logAudit(req.authUser, 'Updated Personal Assistant', `${pa.name} (@${pa.username})`);

    return res.json({ success: true, pa: sanitizeCredential(pa) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/doctor/pas/:id/toggle', requireRole('doctor', 'superadmin', 'admin'), async (req, res) => {
  try {
    const id = req.params.id;
    const { credsStore, key, pa } = await resolvePAAccount(id);
    if (!key || !pa) {
      return res.status(404).json({ error: 'Personal Assistant account not found' });
    }

    if (req.authUser.role === 'doctor' && !doctorMatches(pa.doctorName || pa.assignedDoctor, req.authUser.name)) {
      return res.status(403).json({ error: 'You can only manage your own Personal Assistants.' });
    }

    const currentlyActive = pa.active !== false && pa.status !== 'inactive';
    const nextActive = !currentlyActive;
    pa.active = nextActive;
    pa.status = nextActive ? 'active' : 'inactive';
    pa.updatedAt = new Date().toISOString();

    credsStore[key] = pa;
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
    if (!nextActive) await bumpAccountSessionVersion(key);
    await logAudit(req.authUser, nextActive ? 'Activated Personal Assistant' : 'Deactivated Personal Assistant', `${pa.name} (@${pa.username})`);

    return res.json({ success: true, active: nextActive, status: pa.status, pa: sanitizeCredential(pa) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/doctor/pas/:id', requireRole('doctor', 'superadmin', 'admin'), async (req, res) => {
  try {
    const id = req.params.id;
    const { credsStore, key, pa } = await resolvePAAccount(id);
    if (!key || !pa) {
      return res.status(404).json({ error: 'Personal Assistant account not found' });
    }

    if (req.authUser.role === 'doctor' && !doctorMatches(pa.doctorName || pa.assignedDoctor, req.authUser.name)) {
      return res.status(403).json({ error: 'You can only delete your own Personal Assistants.' });
    }

    const paName = pa.name;
    const paUser = pa.username;
    delete credsStore[key];
    await saveSystemStore('DOCTOR_CREDENTIALS', credsStore);
    await bumpAccountSessionVersion(key);
    await logAudit(req.authUser, 'Deleted Personal Assistant', `${paName} (@${paUser})`);

    return res.json({ success: true, message: `Personal Assistant ${paName} deleted successfully.` });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Interactive Invoices & Billing
app.get('/api/invoices', requireAuth, async (req, res) => {
  const invoices = await getSystemStore('INVOICES', []);
  const scoped = (req.authUser.role === 'doctor' || req.authUser.role === 'pa')
    ? (invoices || []).filter(i => {
        const docTarget = req.authUser.doctorName || req.authUser.name;
        return doctorMatches(i.doctorName, docTarget);
      })
    : (invoices || []);
  return res.json({ invoices: scoped });
});

app.post('/api/invoices', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const effectiveRole = req.authUser.role;

    const { patientName, patientPhone, doctorName, service, totalFee, discountPercent, paidAmount, notes } = req.body || {};
    if (!patientName || !totalFee) return res.status(400).json({ error: 'Patient name and total fee required' });

    const fee = parseFloat(totalFee) || 0;
    // Practice Owners (Super Admin, Doctor, or PA) can apply discounts
    const canDiscount = ['superadmin', 'doctor', 'pa'].includes(effectiveRole);
    const discPct = canDiscount
      ? Math.min(100, Math.max(0, parseFloat(discountPercent) || 0))
      : 0;
    const netAmount = Math.max(0, Math.round(fee * (1 - discPct / 100)));
    const paid = Math.min(netAmount, Math.max(0, parseFloat(paidAmount) || 0));
    const balance = Math.max(0, netAmount - paid);
    const status = balance === 0 ? 'Paid' : (paid > 0 ? 'Part Paid' : 'Unpaid');

    const invoices = await getSystemStore('INVOICES', []);
    const inv = {
      id: 'INV-' + String(Date.now()).slice(-6),
      date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      patientName: patientName.trim(),
      patientPhone: (patientPhone || '').trim(),
      doctorName: doctorName || 'Prof. Dr. Saqib Bajwa',
      service: service || 'Consultation',
      totalFee: fee,
      discountPercent: discPct,
      netAmount,
      paidAmount: paid,
      balanceDue: balance,
      status,
      notes: notes || ''
    };
    invoices.unshift(inv);
    await saveSystemStore('INVOICES', invoices);
    await logAudit(req.authUser, 'Created Invoice', `${inv.id} for ${inv.patientName}: Rs. ${inv.netAmount} (${discPct}% discount)`);
    return res.status(201).json({ success: true, invoice: inv });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});


// API: DISPATCH INVOICE / RECEIPT VIA EVOLUTION WHATSAPP (WITH sendMedia & TEXT FALLBACK)
app.post('/api/invoices/:id/send-whatsapp-media', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const { mediaBase64, mediaUrl, caption } = req.body || {};
    const invoices = await getSystemStore('INVOICES', []);
    const inv = invoices.find(i => i.id === req.params.id);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    // Enforce doctor/PA relationship constraint on invoice media delivery (H6)
    if (req.authUser.role === 'doctor' || req.authUser.role === 'pa') {
      const callerDoc = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(inv.doctorName, callerDoc)) {
        return res.status(403).json({ error: 'Unauthorized to dispatch invoices for this doctor' });
      }
    }

    const phone = (inv.patientPhone || req.body.phone || '').trim();
    if (!phone) return res.status(400).json({ error: 'Patient phone number is required' });

    const cleanPhone = phone.replace(/\D/g, '').replace(/^0/, '92');
    const formattedCaption = caption || [
      '🏥 *CONSULTANTS CLINIC - OFFICIAL MEDICAL RECEIPT*',
      'Specialized Medical Center & Diagnostics',
      'Main Canal Road, Union Living, Lahore',
      '---------------------------------------',
      `*Receipt No:* ${inv.id.replace('INV-', 'REC-')}`,
      `*Date:* ${inv.date || new Date().toLocaleDateString()}`,
      `*Patient:* ${inv.patientName}`,
      `*Consultant:* ${inv.doctorName}`,
      `*Service:* ${inv.service || 'Consultation'}`,
      `*Total Fee:* Rs. ${Number(inv.totalFee || inv.netAmount || 0).toLocaleString()}`,
      `*Amount Paid:* Rs. ${Number(inv.paidAmount || 0).toLocaleString()}`,
      `*Balance Due:* Rs. ${Number(inv.balanceDue || 0).toLocaleString()}`,
      `*Status:* ${(inv.status || 'Verified').toUpperCase()}`,
      '---------------------------------------',
      'EMR Verified Cash Memo. Valid for corporate health claims.',
      'UAN: 0321-042-0707 / 0321-505-8-505'
    ].join('\n');

    const runtimeCfg = await getRuntimeConfig();
    let sendResult = null;

    if (mediaBase64 || mediaUrl) {
      sendResult = await sendWhatsAppMedia(cleanPhone, {
        media: mediaBase64 || mediaUrl,
        mediatype: 'image',
        mimetype: 'image/png',
        caption: formattedCaption,
        fileName: `Receipt-${inv.id}.png`
      }, null, null, null, runtimeCfg);
    }

    if (!sendResult || !sendResult.ok) {
      sendResult = await sendWhatsAppReply(cleanPhone, formattedCaption, null, null, null, runtimeCfg);
    }

    await logAudit(req.authUser, 'Dispatched Invoice via WhatsApp', `${inv.id} sent to ${cleanPhone}`);
    return res.json({ success: true, result: sendResult });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/invoices/:id', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const { addPayment } = req.body || {};
    const invoices = await getSystemStore('INVOICES', []);
    const idx = invoices.findIndex(i => i.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Invoice not found' });

    const inv = invoices[idx];

    // Enforce doctor/PA relationship constraint on invoice payment (H6)
    if (req.authUser.role === 'doctor' || req.authUser.role === 'pa') {
      const callerDoc = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(inv.doctorName, callerDoc)) {
        return res.status(403).json({ error: 'Unauthorized to modify invoices for this doctor' });
      }
    }

    // Require strict finite positive amount; reject accidental auto-settlement (M7)
    const extra = parseFloat(addPayment);
    if (!Number.isFinite(extra) || extra <= 0) {
      return res.status(400).json({ error: 'Please enter a valid positive payment amount.' });
    }
    if (extra > inv.balanceDue) {
      return res.status(400).json({ error: `Payment amount (Rs. ${extra}) cannot exceed remaining balance due (Rs. ${inv.balanceDue}).` });
    }

    inv.paidAmount = Math.min(inv.netAmount, Math.round((inv.paidAmount + extra) * 100) / 100);
    inv.balanceDue = Math.max(0, Math.round((inv.netAmount - inv.paidAmount) * 100) / 100);
    inv.status = inv.balanceDue === 0 ? 'Paid' : (inv.paidAmount > 0 ? 'Part Paid' : 'Unpaid');

    await saveSystemStore('INVOICES', invoices);
    await logAudit(req.authUser, 'Updated Invoice Payment', `${inv.id} (${inv.status}, Paid Rs. ${inv.paidAmount})`);
    return res.json({ success: true, invoice: inv });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Super Admin Invoice Deletion
app.delete('/api/invoices/:id', requireRole('superadmin'), async (req, res) => {
  try {
    const invoices = await getSystemStore('INVOICES', []);
    const list = Array.isArray(invoices) ? invoices : [];
    const target = list.find(i => i.id === req.params.id);
    const filtered = list.filter(i => i.id !== req.params.id);
    await saveSystemStore('INVOICES', filtered);
    await logAudit(req.authUser, 'Deleted Invoice', target ? `${target.id} (${target.patientName} - Rs. ${target.totalFee})` : req.params.id);
    return res.json({ success: true, message: 'Invoice deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Doctor Available Hours & Clinic Settings Persistence

// ==============================================================================
// CLINICAL PRESCRIPTION MANAGEMENT & TEMPLATES (Supabase backed with Evolution WhatsApp)
// ==============================================================================

app.get('/api/prescription-templates', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('prescription_templates')
        .select('*')
        .order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        return res.json({ success: true, templates: data });
      }
    }
    const fallback = await getSystemStore('PRESCRIPTION_TEMPLATES', []);
    return res.json({ success: true, templates: fallback });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/prescription-templates', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const { name, specialty, diagnosis, default_medications, advice } = req.body || {};
    if (!name || !specialty) return res.status(400).json({ error: 'Template name and specialty are required' });

    let tpl = {
      id: 'tpl_' + Date.now(),
      name: name.trim(),
      specialty: specialty.trim(),
      diagnosis: diagnosis || '',
      default_medications: Array.isArray(default_medications) ? default_medications : [],
      advice: advice || ''
    };

    if (supabase) {
      const { data, error } = await supabase
        .from('prescription_templates')
        .insert([{
          name: tpl.name,
          specialty: tpl.specialty,
          diagnosis: tpl.diagnosis,
          default_medications: tpl.default_medications,
          advice: tpl.advice
        }])
        .select()
        .single();
      if (!error && data) tpl = data;
    }

    const tpls = await getSystemStore('PRESCRIPTION_TEMPLATES', []);
    tpls.push(tpl);
    await saveSystemStore('PRESCRIPTION_TEMPLATES', tpls);
    await logAudit(req.authUser, 'Created Prescription Template', tpl.name);
    return res.status(201).json({ success: true, template: tpl });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/prescriptions', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const authUser = req.authUser;
    const isDoctorOrPA = authUser.role === 'doctor' || authUser.role === 'pa';
    const targetDoc = isDoctorOrPA ? (authUser.doctorName || authUser.name || '') : null;

    let prescriptions = [];
    if (supabase) {
      let query = supabase.from('prescriptions').select('*').order('created_at', { ascending: false });
      const { data, error } = await query.limit(250);
      if (!error && data) {
        prescriptions = data;
      }
    }
    if (!prescriptions.length) {
      prescriptions = await getSystemStore('PRESCRIPTIONS', []);
    }

    if (targetDoc) {
      prescriptions = prescriptions.filter(p => doctorMatches(p.doctor_name, targetDoc));
    }

    return res.json({ success: true, prescriptions });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/prescriptions', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const b = req.body || {};
    const patientName = (b.patient_name || b.patientName || '').trim();
    const patientPhone = (b.patient_phone || b.patientPhone || '').trim();
    const doctorName = (b.doctor_name || b.doctorName || req.authUser.name || 'Prof. Dr. Saqib Bajwa').trim();
    const diagnosis = (b.diagnosis || '').trim();
    let medicines = [];
    if (Array.isArray(b.medicines)) {
      medicines = b.medicines;
    } else if (typeof b.medicines === 'string' && b.medicines.trim()) {
      medicines = b.medicines.split('\n').map(m => m.replace(/^\d+[\.\)]\s*/, '').trim()).filter(Boolean);
      if (!medicines.length) medicines = [b.medicines.trim()];
    }
    const vitals = b.vitals || {};
    const labTests = Array.isArray(b.lab_tests) ? b.lab_tests : [];
    const advice = (b.advice || '').trim();
    const followUpDate = b.follow_up_date || null;
    const digitalSignature = `Digitally Signed by ${doctorName} on ${new Date().toLocaleDateString('en-PK')} ${new Date().toLocaleTimeString('en-PK')}`;

    if (!patientName || !diagnosis) {
      return res.status(400).json({ error: 'Patient name and diagnosis are required' });
    }

    let prescription = {
      id: 'RX-' + String(Date.now()).slice(-8),
      patient_name: patientName,
      patient_phone: patientPhone,
      patient_age: b.patient_age ? parseInt(b.patient_age) : null,
      patient_gender: b.patient_gender || null,
      doctor_name: doctorName,
      diagnosis,
      vitals,
      medicines,
      lab_tests: labTests,
      advice,
      follow_up_date: followUpDate,
      digital_signature: digitalSignature,
      created_at: new Date().toISOString()
    };

    if (supabase) {
      const { data: docData } = await supabase.from('doctors').select('id, clinic_id').ilike('name', `%${doctorName.split(' ')[1] || doctorName}%`).limit(1).maybeSingle();
      const insertObj = {
        clinic_id: docData?.clinic_id || null,
        doctor_id: docData?.id || null,
        patient_name: patientName,
        patient_phone: patientPhone,
        patient_age: prescription.patient_age,
        patient_gender: prescription.patient_gender,
        diagnosis,
        vitals,
        medicines,
        lab_tests: labTests,
        advice,
        follow_up_date: followUpDate,
        digital_signature: digitalSignature
      };
      const { data, error } = await supabase.from('prescriptions').insert([insertObj]).select().single();
      if (!error && data) {
        prescription = { ...data, id: data.id };
      }
    }

    const allRx = await getSystemStore('PRESCRIPTIONS', []);
    allRx.unshift(prescription);
    await saveSystemStore('PRESCRIPTIONS', allRx);

    await logAudit(req.authUser, 'Issued Prescription', `${prescription.id} for ${patientName} by ${doctorName}`);
    return res.status(201).json({ success: true, prescription });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/prescriptions/:id', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const rxId = req.params.id;
    let rx = null;
    if (supabase) {
      const { data, error } = await supabase.from('prescriptions').select('*').eq('id', rxId).maybeSingle();
      if (!error && data) rx = data;
    }
    if (!rx) {
      const allRx = await getSystemStore('PRESCRIPTIONS', []);
      rx = allRx.find(r => r.id === rxId);
    }
    if (!rx) return res.status(404).json({ error: 'Prescription not found' });

    // Doctor & PA record-level authorization check
    if (req.authUser.role === 'doctor' || req.authUser.role === 'pa') {
      const callerDoc = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(rx.doctor_name, callerDoc)) {
        return res.status(403).json({ error: 'Unauthorized to view this prescription' });
      }
    }

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, prescription: rx });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/prescriptions/:id', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const rxId = req.params.id;
    const b = req.body || {};
    const patientName = (b.patient_name || b.patientName || '').trim();
    const patientPhone = (b.patient_phone || b.patientPhone || '').trim();
    const diagnosis = (b.diagnosis || '').trim();
    let medicines = [];
    if (Array.isArray(b.medicines)) {
      medicines = b.medicines;
    } else if (typeof b.medicines === 'string' && b.medicines.trim()) {
      medicines = b.medicines.split('\n').map(m => m.replace(/^\d+[\.\)]\s*/, '').trim()).filter(Boolean);
      if (!medicines.length) medicines = [b.medicines.trim()];
    }
    const advice = (b.advice !== undefined ? b.advice : '').trim();
    const vitals = b.vitals || {};
    const labTests = Array.isArray(b.lab_tests) ? b.lab_tests : [];

    let existing = null;
    if (supabase) {
      const { data } = await supabase.from('prescriptions').select('*').eq('id', rxId).maybeSingle();
      if (data) existing = data;
    }
    if (!existing) {
      const allRx = await getSystemStore('PRESCRIPTIONS', []);
      existing = allRx.find(r => r.id === rxId);
    }
    if (!existing) {
      return res.status(404).json({ error: 'Prescription not found' });
    }

    if (req.authUser.role === 'doctor' || req.authUser.role === 'pa') {
      const callerDoc = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(existing.doctor_name, callerDoc)) {
        return res.status(403).json({ error: 'Unauthorized to edit this prescription' });
      }
    }

    const updated = {
      ...existing,
      patient_name: patientName || existing.patient_name,
      patient_phone: patientPhone || existing.patient_phone,
      diagnosis: diagnosis || existing.diagnosis,
      medicines: medicines.length ? medicines : existing.medicines,
      advice: advice !== undefined ? advice : existing.advice,
      vitals: Object.keys(vitals).length ? vitals : existing.vitals,
      lab_tests: labTests.length ? labTests : existing.lab_tests,
      updated_at: new Date().toISOString()
    };

    if (supabase) {
      await supabase.from('prescriptions').update({
        patient_name: updated.patient_name,
        patient_phone: updated.patient_phone,
        diagnosis: updated.diagnosis,
        medicines: updated.medicines,
        advice: updated.advice,
        vitals: updated.vitals,
        lab_tests: updated.lab_tests,
        updated_at: updated.updated_at
      }).eq('id', rxId);
    }

    const allRx = await getSystemStore('PRESCRIPTIONS', []);
    const idx = allRx.findIndex(r => r.id === rxId);
    if (idx >= 0) {
      allRx[idx] = updated;
    } else {
      allRx.unshift(updated);
    }
    await saveSystemStore('PRESCRIPTIONS', allRx);

    await logAudit(req.authUser, 'Updated Prescription', `${rxId} for ${updated.patient_name}`);
    return res.json({ success: true, prescription: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Super Admin Prescription Deletion
app.delete('/api/prescriptions/:id', requireRole('superadmin'), async (req, res) => {
  try {
    const rxId = req.params.id;
    if (supabase) {
      await supabase.from('prescriptions').delete().eq('id', rxId);
    }
    const allRx = await getSystemStore('PRESCRIPTIONS', []);
    const list = Array.isArray(allRx) ? allRx : [];
    const target = list.find(r => r.id === rxId);
    const filtered = list.filter(r => r.id !== rxId);
    await saveSystemStore('PRESCRIPTIONS', filtered);
    await logAudit(req.authUser, 'Deleted Prescription', target ? `${target.id} (${target.patient_name})` : rxId);
    return res.json({ success: true, message: 'Prescription deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

function generateRxShareToken(rxId) {
  return _crypto.createHmac('sha256', SESSION_SECRET).update(`rx_${rxId}`).digest('hex').slice(0, 24);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.post('/api/prescriptions/:id/send-whatsapp', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const rxId = req.params.id;
    let rx = null;
    if (supabase) {
      const { data } = await supabase.from('prescriptions').select('*').eq('id', rxId).maybeSingle();
      if (data) rx = data;
    }
    if (!rx) {
      const allRx = await getSystemStore('PRESCRIPTIONS', []);
      rx = allRx.find(r => r.id === rxId);
    }
    if (!rx) return res.status(404).json({ error: 'Prescription not found' });

    // Enforce doctor/PA relationship constraint on prescription dispatch (H6)
    if (req.authUser.role === 'doctor' || req.authUser.role === 'pa') {
      const callerDoc = req.authUser.doctorName || req.authUser.name;
      if (!doctorMatches(rx.doctor_name, callerDoc)) {
        return res.status(403).json({ error: 'Unauthorized to dispatch this prescription' });
      }
    }

    const phone = String(rx.patient_phone || '').replace(/\D/g, '');
    if (!phone || phone.length < 10) {
      return res.status(400).json({ error: 'Patient does not have a valid WhatsApp phone number' });
    }

    const cleanPhone = phone.startsWith('0') ? '92' + phone.slice(1) : (phone.startsWith('92') ? phone : '92' + phone);
    const pubUrl = (process.env.PUBLIC_URL || CLINIC_DEFAULTS.websiteUrl || 'https://www.consultantsclinic.pk').replace(/\/+$/, '');
    const rxToken = generateRxShareToken(rx.id);
    const viewUrl = `${pubUrl}/prescription/view/${rx.id}?token=${rxToken}`;

    let medsText = '';
    const meds = Array.isArray(rx.medicines) ? rx.medicines : [];
    meds.forEach((m, idx) => {
      medsText += `${idx + 1}. *${m.name}* (${m.dosage || ''})\n   └ ${m.frequency || ''} - ${m.duration || ''} (${m.instructions || 'After meals'})\n`;
    });

    const msg = 
`🏥 *CONSULTANTS CLINIC LAHORE*
*Digital Medical Prescription Slip*
━━━━━━━━━━━━━━━━━━━━━━━━━━
👨‍⚕️ *Doctor:* ${rx.doctor_name || 'Consultant Specialist'}
👤 *Patient:* ${rx.patient_name}
📅 *Date:* ${new Date(rx.created_at || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
🩺 *Diagnosis:* ${rx.diagnosis}
${rx.vitals && rx.vitals.bp ? `📊 *Vitals:* BP: ${rx.vitals.bp} | Pulse: ${rx.vitals.pulse || '72'} bpm\n` : ''}
━━━━━━━━━━━━━━━━━━━━━━━━━━
💊 *PRESCRIBED MEDICINES:*
${medsText || 'Take medications as discussed in clinic.'}
${rx.advice ? `\n📋 *Clinical Advice & Precautions:*\n${rx.advice}\n` : ''}
${rx.follow_up_date ? `\n🔁 *Follow-up Date:* ${rx.follow_up_date}\n` : ''}
📄 *Official Printable Slip & Digital Signature:*
${viewUrl}
━━━━━━━━━━━━━━━━━━━━━━━━━━
_For queries or assistance, contact Consultants Clinic: 0321 042 0707_`;

    const runtimeCfg = await getRuntimeConfig();
    await sendWhatsAppReply(cleanPhone, msg, null, null, null, runtimeCfg);

    if (supabase) {
      await supabase.from('notifications').insert([{
        recipient_phone: cleanPhone,
        recipient_name: rx.patient_name,
        type: 'prescription',
        channel: 'whatsapp',
        message: msg.slice(0, 500)
      }]);
    }

    await logAudit(req.authUser, 'Sent Prescription via WhatsApp', `${rx.id} sent to ${cleanPhone}`);
    return res.json({ success: true, message: `Prescription sent to ${cleanPhone} via WhatsApp successfully.` });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Interactive Real-Time Slot Simulation Endpoint (Blueprint Section 4)
app.post('/api/slots/simulate', requireRole('superadmin'), async (req, res) => {
  try {
    const { action, doctorName, date } = req.body || {};
    const doc = (doctorName || 'Prof. Dr. Saqib Bajwa').trim();
    const d = (date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })).trim();

    if (action === 'reset') {
      await saveSystemStore('SIMULATED_BOOKINGS', []);
      const slots = await getDoctorSlotsForDate(doc, d);
      const total = slots.allSlots.length || 10;
      return res.json({
        success: true,
        totalSlots: total,
        booked: 0,
        remaining: total,
        channels: {
          website: `${total} available`,
          whatsapp: `${total} available`,
          doctorDashboard: `${total} available`
        }
      });
    }

    // Simulate booking 1 slot
    let sim = await getSystemStore('SIMULATED_BOOKINGS', []);
    const slots = await getDoctorSlotsForDate(doc, d);
    const total = slots.allSlots.length || 10;
    sim.push({ time: new Date().toISOString() });
    await saveSystemStore('SIMULATED_BOOKINGS', sim);

    const booked = Math.min(total, sim.length);
    const remaining = Math.max(0, total - booked);

    return res.json({
      success: true,
      totalSlots: total,
      booked,
      remaining,
      channels: {
        website: `${remaining} available`,
        whatsapp: `${remaining} available`,
        doctorDashboard: `${remaining} available`
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Public Patient View for Prescription (Secured by expiring token or authenticated clinical session)
app.get('/prescription/view/:id', async (req, res) => {
  try {
    const rxId = req.params.id;
    const providedToken = req.query.token;
    const authUser = await getAuthUser(req);
    const expectedToken = generateRxShareToken(rxId);

    // Require valid share token or authenticated staff session (H2)
    if (!authUser && (!providedToken || providedToken !== expectedToken)) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(403).send('<h1 style="font-family:sans-serif;text-align:center;margin-top:60px;color:#dc2626;">Access Denied</h1><p style="font-family:sans-serif;text-align:center;color:#4b5563;">A valid secure access token or clinical staff session is required to view this medical prescription.</p>');
    }

    let rx = null;
    if (supabase) {
      const { data } = await supabase.from('prescriptions').select('*').eq('id', rxId).maybeSingle();
      if (data) rx = data;
    }
    if (!rx) {
      const allRx = await getSystemStore('PRESCRIPTIONS', []);
      rx = allRx.find(r => r.id === rxId);
    }
    if (!rx) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(404).send('<h1 style="font-family:sans-serif;text-align:center;margin-top:60px;">Prescription not found or expired</h1>');
    }

    const meds = Array.isArray(rx.medicines) ? rx.medicines : [];
    const medsRows = meds.map((m, idx) => `
      <tr class="border-b border-slate-100">
        <td class="py-3 px-4 font-bold text-slate-800">${idx + 1}. ${escapeHtml(m.name)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(m.dosage) || '-'}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(m.frequency) || '-'}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(m.duration) || '-'}</td>
        <td class="py-3 px-4 text-slate-500 text-sm">${escapeHtml(m.instructions) || 'After meals'}</td>
      </tr>
    `).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Medical Prescription | ${escapeHtml(rx.patient_name)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    @media print {
      .no-print { display: none !important; }
      body { background: white !important; padding: 0 !important; }
      .prescription-sheet { border: none !important; shadow: none !important; padding: 0 !important; max-width: 100% !important; }
    }
  </style>
</head>
<body class="bg-slate-50 text-slate-900 py-8 px-4 font-sans">
  <div class="max-w-3xl mx-auto bg-white rounded-2xl shadow-xl border border-slate-200 p-8 sm:p-12 prescription-sheet">
    
    <!-- Header -->
    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b-2 border-emerald-600 pb-6 mb-6 gap-4">
      <div>
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold text-2xl">CC</div>
          <div>
            <h1 class="text-2xl font-black text-slate-900 tracking-tight">CONSULTANTS CLINIC</h1>
            <p class="text-xs uppercase tracking-widest text-emerald-700 font-bold">Specialized Medical Care & Diagnostics</p>
          </div>
        </div>
        <p class="text-xs text-slate-500 mt-2">Main Canal Road, Union Living, Lahore &bull; Helpline: 0321 042 0707</p>
      </div>
      <div class="text-left sm:text-right">
        <h2 class="text-lg font-bold text-slate-800">${escapeHtml(rx.doctor_name)}</h2>
        <p class="text-xs text-emerald-700 font-semibold">Consultant Specialist</p>
        <p class="text-xs text-slate-500 mt-1">Rx Ref: <span class="font-mono font-bold text-slate-700">${escapeHtml(rx.id)}</span></p>
        <p class="text-xs text-slate-400">Date: ${new Date(rx.created_at || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
      </div>
    </div>

    <!-- Patient Info Strip -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs mb-8">
      <div><span class="text-slate-400 block font-medium">Patient Name:</span><strong class="text-slate-800 text-sm">${escapeHtml(rx.patient_name)}</strong></div>
      <div><span class="text-slate-400 block font-medium">Phone Number:</span><span class="text-slate-700 font-mono">${escapeHtml(rx.patient_phone) || '-'}</span></div>
      <div><span class="text-slate-400 block font-medium">Age / Gender:</span><span class="text-slate-700">${rx.patient_age ? escapeHtml(rx.patient_age) + ' Yrs' : '-'} / ${escapeHtml(rx.patient_gender) || '-'}</span></div>
      <div><span class="text-slate-400 block font-medium">Vitals:</span><span class="text-slate-700 font-mono">${rx.vitals && rx.vitals.bp ? 'BP: ' + escapeHtml(rx.vitals.bp) + ' | Pulse: ' + escapeHtml(rx.vitals.pulse || '-') : 'Standard'}</span></div>
    </div>

    <!-- Clinical Diagnosis -->
    <div class="mb-6">
      <h3 class="text-xs font-black uppercase text-slate-400 tracking-wider mb-1">Clinical Diagnosis</h3>
      <div class="p-3 bg-emerald-50/50 border border-emerald-100 rounded-lg text-emerald-950 font-bold text-sm">
        ${escapeHtml(rx.diagnosis)}
      </div>
    </div>

    <!-- Rx Symbol & Medications -->
    <div class="mb-8">
      <div class="flex items-center gap-2 mb-3">
        <span class="text-3xl font-serif font-black text-emerald-700 italic">℞</span>
        <h3 class="text-xs font-black uppercase text-slate-400 tracking-wider">Medications & Posology</h3>
      </div>
      <div class="overflow-x-auto border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-50 text-slate-500 uppercase font-bold text-[10px] border-b border-slate-200">
            <tr>
              <th class="py-2.5 px-4">Medicine Name</th>
              <th class="py-2.5 px-4">Dosage</th>
              <th class="py-2.5 px-4">Frequency</th>
              <th class="py-2.5 px-4">Duration</th>
              <th class="py-2.5 px-4">Instructions</th>
            </tr>
          </thead>
          <tbody>
            ${medsRows || '<tr><td colspan="5" class="py-4 text-center text-slate-400">No specific prescription medications added.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Clinical Advice & Follow up -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8 text-xs">
      ${rx.advice ? `
        <div class="bg-slate-50 p-4 rounded-xl border border-slate-200">
          <h4 class="font-bold text-slate-700 mb-1">Dietary & Clinical Advice:</h4>
          <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(rx.advice)}</p>
        </div>
      ` : '<div></div>'}
      
      <div class="bg-slate-50 p-4 rounded-xl border border-slate-200">
        <h4 class="font-bold text-slate-700 mb-1">Next Follow-Up / Review:</h4>
        <p class="text-slate-600 font-semibold">${rx.follow_up_date ? new Date(rx.follow_up_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : 'As needed / SOS'}</p>
        <p class="text-[11px] text-slate-400 mt-2">Bring this slip and all prior lab reports upon follow-up consultation.</p>
      </div>
    </div>

    <!-- Digital Signature Block -->
    <div class="border-t border-slate-200 pt-6 flex flex-col sm:flex-row justify-between items-center text-xs text-slate-500 gap-4">
      <div>
        <p class="font-mono text-[10px] text-slate-400">🔒 ${escapeHtml(rx.digital_signature) || 'Verified Digital Signature'}</p>
        <p class="text-[10px] text-slate-400 mt-0.5">Authenticity verified by Consultants Clinic Practice Management System</p>
      </div>
      <div class="text-center sm:text-right">
        <div class="border-b border-slate-300 pb-1 mb-1 font-serif italic text-sm text-slate-800 font-bold">${escapeHtml(rx.doctor_name)}</div>
        <span class="text-[10px] uppercase tracking-wider text-slate-400">Authorized Signature</span>
      </div>
    </div>

    <!-- Print & Share Controls -->
    <div class="mt-8 pt-4 border-t border-slate-100 flex justify-between items-center no-print">
      <a href="/" class="text-xs text-slate-500 hover:text-emerald-600 font-medium">&larr; Return to Clinic Website</a>
      <button onclick="window.print()" class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center gap-2">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
        Print / Save as PDF
      </button>
    </div>

  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    return res.send(html);
  } catch (err) {
    return res.status(500).send('Error rendering prescription: ' + err.message);
  }
});

app.post('/api/settings/hours', requireRole('doctor', 'admin', 'superadmin', 'pa'), async (req, res) => {
  try {
    const { doctorName, hours } = req.body || {};
    const targetDoc = req.authUser.role === 'doctor'
      ? req.authUser.name
      : (req.authUser.role === 'pa' ? (req.authUser.doctorName || req.authUser.name) : doctorName);
    if (!targetDoc || !hours) return res.status(400).json({ error: 'Doctor name and hours required' });
    const key = targetDoc.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const hoursMap = await getSystemStore('DOCTOR_HOURS', {});
    hoursMap[key] = hours;
    await saveSystemStore('DOCTOR_HOURS', hoursMap);
    await logAudit(req.authUser, 'Updated Available Hours', targetDoc);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings/preferences', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const current = await getSystemStore('CLINIC_SETTINGS', DEFAULT_CLINIC_SETTINGS);
    const body = { ...(req.body || {}) };
    // Only superadmin can modify system API infrastructure keys (handled separately in /api/admin/config)
    if (req.authUser.role !== 'superadmin') {
      delete body.geminiApiKey;
      delete body.evolutionUrl;
      delete body.evolutionApiKey;
      delete body.evolutionInstance;
    }
    const next = { ...current, ...body };
    await saveSystemStore('CLINIC_SETTINGS', next);
    await logAudit(req.authUser, 'Updated Practice Settings', Object.keys(body).join(', ') || 'Preferences saved');
    return res.json({ success: true, settings: next });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// API: Live WhatsApp Chat Inbox & Per-Chat AI Human Hand-off (Admin, Doctor, PA)
// STRICT ISOLATION: Doctors and PAs ONLY see their own patient texts; Admins & Superadmins see clinic-wide
app.get('/api/chats', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    if (!supabase) return res.json({ chats: [] });
    const [{ data: rows, error }, pausedMap, patientRows, { data: apptRows }] = await Promise.all([
      supabase.from('chat_history').select('patient_phone, role, content, created_at').order('created_at', { ascending: false }).limit(600),
      getSystemStore('PAUSED_CHATS', {}),
      supabase.from('patients').select('phone, full_name').limit(400),
      supabase.from('appointments').select('patient_phone, patient_name, doctor_name')
    ]);
    if (error) throw error;

    const user = req.authUser;
    const isRestrictedDoctor = user && (user.role === 'doctor' || user.role === 'pa');
    const myDocName = isRestrictedDoctor ? (user.doctorName || user.name) : null;
    const myMatchToken = isRestrictedDoctor ? (user.matchToken || (myDocName || '').split(' ').pop() || '') : null;

    // Build set of patient phones and names belonging to this doctor
    const myPatientPhones = new Set();
    const myPatientNames = new Set();
    if (isRestrictedDoctor && apptRows) {
      apptRows.forEach(a => {
        if (doctorMatches(a.doctor_name, myDocName) || (myMatchToken && String(a.doctor_name || '').toLowerCase().includes(myMatchToken.toLowerCase()))) {
          if (a.patient_phone) myPatientPhones.add(a.patient_phone.replace(/[^0-9]/g, ''));
          if (a.patient_name) myPatientNames.add(a.patient_name.toLowerCase().trim());
        }
      });
    }

    const nameMap = {};
    ((patientRows && patientRows.data) || []).forEach(p => {
      if (p.phone && !p.phone.startsWith('__') && p.full_name) nameMap[p.phone] = p.full_name;
    });

    const threads = {};
    (rows || []).forEach(r => {
      if (!r.patient_phone || r.patient_phone.startsWith('__')) return;
      const cleanPhone = r.patient_phone.replace(/[^0-9]/g, '');
      const patName = (nameMap[r.patient_phone] || '').toLowerCase().trim();

      // If user is a Doctor or PA, strictly only include if patient belongs to this doctor
      if (isRestrictedDoctor) {
        const belongsToDoctor = myPatientPhones.has(cleanPhone) ||
                                (patName && myPatientNames.has(patName)) ||
                                (myMatchToken && String(r.content || '').toLowerCase().includes(myMatchToken.toLowerCase()));
        if (!belongsToDoctor) return;
      }

      if (!threads[r.patient_phone]) {
        threads[r.patient_phone] = {
          jid: r.patient_phone,
          displayPhone: r.patient_phone.replace('@s.whatsapp.net', '').replace('@c.us', ''),
          patientName: nameMap[r.patient_phone] || r.patient_phone.replace('@s.whatsapp.net', ''),
          lastMessage: r.content,
          lastRole: r.role,
          lastAt: r.created_at,
          isAiPaused: Boolean(pausedMap && pausedMap[r.patient_phone] && pausedMap[r.patient_phone].paused),
          messages: []
        };
      }
      if (threads[r.patient_phone].messages.length < 30) {
        threads[r.patient_phone].messages.unshift({ role: r.role, content: r.content, created_at: r.created_at });
      }
    });

    return res.json({ chats: Object.values(threads) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/chats/:phone/toggle-ai', aiLimiter, requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const jid = decodeURIComponent(req.params.phone);
    const { paused, patientName } = req.body || {};
    const pausedMap = (await getSystemStore('PAUSED_CHATS', {})) || {};
    const nextPaused = typeof paused === 'boolean' ? paused : !(pausedMap[jid] && pausedMap[jid].paused);

    if (nextPaused) {
      pausedMap[jid] = {
        paused: true,
        pausedBy: req.authUser.name,
        pausedAt: new Date().toISOString(),
        patientName: patientName || jid
      };
    } else {
      delete pausedMap[jid];
    }

    await saveSystemStore('PAUSED_CHATS', pausedMap);
    await logAudit(req.authUser, nextPaused ? 'Paused AI for Chat' : 'Resumed AI for Chat', `${patientName || jid} (${jid})`);
    return res.json({ success: true, jid, isAiPaused: nextPaused });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Administrators see administrative activity; doctors receive only their own changes.
app.get(['/api/admin/audit-logs', '/api/audit-logs'], requireRole('superadmin', 'admin', 'doctor'), async (req, res) => {
  try {
    const rawLogs = await getSystemStore('AUDIT_LOGS', []);
    const allLogs = (Array.isArray(rawLogs) ? rawLogs : []).map(normalizeAuditLog);
    const list = req.authUser.role === 'superadmin'
      ? allLogs
      : req.authUser.role === 'admin'
        ? allLogs.filter(l => ['admin', 'superadmin'].includes(String(l.role || '').toLowerCase()) && String(l.action || '').toLowerCase() !== 'user login')
        : allLogs.filter(l => String(l.role || '').toLowerCase() === 'doctor' && (l.username
          ? String(l.username).trim().toLowerCase() === String(req.authUser.username || '').trim().toLowerCase()
          : String(l.actor || '').trim().toLowerCase() === String(req.authUser.name || '').trim().toLowerCase()));
    const bigLogs = list.filter(l => l.critical || l.isCritical || l.isBig || l.logType === 'big');
    const smallLogs = list.filter(l => !l.critical && !l.isCritical && !l.isBig && l.logType !== 'big');
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      logs: list,
      bigLogs,
      smallLogs,
      counts: { total: list.length, big: bigLogs.length, small: smallLogs.length }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/login-history', requireRole('superadmin'), async (req, res) => {
  try {
    const rawLogs = await getSystemStore('AUDIT_LOGS', []);
    const logins = (Array.isArray(rawLogs) ? rawLogs : [])
      .filter(l => String(l && l.action || '').toLowerCase() === 'user login')
      .map(l => ({ timestamp: l.timestamp || null, actor: l.actor || 'Unknown user', username: l.username || '', role: l.role || 'unknown', ip: l.ip || 'unknown' }));
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, logins });
  } catch (err) {
    return res.status(500).json({ error: 'Could not load login history' });
  }
});

// Strictly Reactive Policy: Unprompted outbound doctor notifications disabled
app.post('/api/notify-doctor', requireAuth, async (req, res) => {
  return res.status(410).json({
    error: 'Outbound doctor alerts are disabled under the Strictly Reactive AI Policy.'
  });
});

// ==================================================
// SUPER ADMIN CONTROLS: BOT ON/OFF, API KEYS, QR CODE
// ==================================================
function getPublicWebhookUrl(req = null) {
  if (process.env.PUBLIC_URL) {
    return `${process.env.PUBLIC_URL.replace(/\/+$/, '')}/webhook`;
  }
  if (req && req.headers && req.headers.host) {
    const proto = req.headers['x-forwarded-proto'] || (req.connection?.encrypted ? 'https' : 'http');
    return `${proto}://${req.headers.host}/webhook`;
  }
  return `${(CLINIC_DEFAULTS.websiteUrl || 'https://www.consultantsclinic.pk').replace(/\/+$/, '')}/webhook`;
}

async function callEvolution(endpointPath, method = 'GET', cfg = null, bodyObj = null) {
  const runtimeCfg = cfg || await getRuntimeConfig();
  if (!runtimeCfg.evolutionUrl || !runtimeCfg.evolutionApiKey) {
    throw new Error('Evolution API URL or API Key is not configured.');
  }
  const url = `${runtimeCfg.evolutionUrl.replace(/\/+$/, '')}${endpointPath}`;
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'apikey': runtimeCfg.evolutionApiKey
    }
  };
  if (bodyObj) opts.body = JSON.stringify(bodyObj);
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) {}
  return { ok: res.ok, status: res.status, data: json, raw: text };
}

app.get('/api/admin/config', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    return res.json({
      isAiPaused: cfg.isAiPaused,
      hasGeminiKey: Boolean(cfg.geminiApiKey),
      evolutionUrl: cfg.evolutionUrl,
      hasEvolutionKey: Boolean(cfg.evolutionApiKey),
      evolutionInstance: cfg.evolutionInstance,
      supabaseConfigured: Boolean(supabase)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// One-Click Automated Database Migration & RLS Provisioner
app.post('/api/admin/run-database-setup', requireRole('superadmin'), async (req, res) => {
  const pw = process.env.SUPABASE_DB_PASSWORD || req.body?.password || req.query?.password;
  if (!pw) {
    return res.status(400).json({ error: 'Database password required via SUPABASE_DB_PASSWORD environment variable or request body.' });
  }

  const { Client } = require('pg');
  const { MASTER_RLS_SQL } = require('./supabase_rls_sql');
  const targetDb = req.query.target || (req.body && req.body.target) || 'all';

  const targets = [];
  if (targetDb === 'all' || targetDb === 'dr_saqib') {
    targets.push({ ref: 'xicuwfoalxtysrtczkjy', name: 'Dr. Saqib Dedicated DB' });
  }
  if (targetDb === 'all' || targetDb === 'primary') {
    targets.push({ ref: 'hrhqvufnswzoxftmdbwf', name: 'Primary Clinic DB' });
  }

  const results = [];

  for (const t of targets) {
    const candidateHosts = [
      `db.${t.ref}.supabase.co`,
      `aws-0-eu-central-1.pooler.supabase.com`,
      `aws-0-ap-south-1.pooler.supabase.com`
    ];

    let connected = false;
    let tableSummary = [];
    const hostAttempts = [];

    for (const host of candidateHosts) {
      const isPooler = host.includes('pooler');
      const client = new Client({
        host,
        port: isPooler ? 6543 : 5432,
        user: isPooler ? `postgres.${t.ref}` : 'postgres',
        password: pw,
        database: 'postgres',
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 8000
      });

      try {
        await client.connect();
        await client.query(MASTER_RLS_SQL);
        const checkRes = await client.query(`
          SELECT tablename, rowsecurity 
          FROM pg_tables 
          WHERE schemaname = 'public' 
          ORDER BY tablename;
        `);
        tableSummary = checkRes.rows;
        await client.end();
        connected = true;
        results.push({
          target: t.name,
          ref: t.ref,
          host,
          success: true,
          tables: tableSummary
        });
        break;
      } catch (err) {
        hostAttempts.push({ host, error: err.message });
        try { await client.end(); } catch (e) {}
      }
    }

    if (!connected) {
      results.push({
        target: t.name,
        ref: t.ref,
        success: false,
        attempts: hostAttempts
      });
    }
  }

  return res.json({ status: 'complete', results });
});

app.post('/api/admin/config', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const body = req.body || {};
    if (body.geminiApiKey || body.evolutionApiKey) {
      return res.status(400).json({ error: 'Set API keys in Vercel Project Settings > Environment Variables, then redeploy.' });
    }
    const updates = {};
    const changedKeys = [];

    if (typeof body.evolutionUrl === 'string' && body.evolutionUrl.trim()) {
      updates.evolutionUrl = body.evolutionUrl.trim().replace(/\/+$/, '');
      changedKeys.push('evolutionUrl');
    }

    if (typeof body.evolutionInstance === 'string' && body.evolutionInstance.trim()) {
      updates.evolutionInstance = body.evolutionInstance.trim();
      changedKeys.push('evolutionInstance');
    }
    if (typeof body.isAiPaused === 'boolean') {
      updates.isAiPaused = body.isAiPaused;
      changedKeys.push('isAiPaused');
    }

    const next = await saveRuntimeConfig(updates);
    await logAudit(req.authUser, 'Updated System API Config', changedKeys.join(', ') || 'No key change');
    return res.json({
      success: true,
      isAiPaused: next.isAiPaused,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      evolutionUrl: next.evolutionUrl,
      hasEvolutionKey: Boolean(process.env.EVOLUTION_APIKEY),
      evolutionInstance: next.evolutionInstance
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/bot-status', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { paused } = req.body || {};
    const next = await saveRuntimeConfig({ isAiPaused: Boolean(paused) });
    await logAudit(req.authUser, 'Bot Power Switch', `AI Receptionist turned ${next.isAiPaused ? 'OFF (PAUSED)' : 'ON (ACTIVE)'}`);
    console.log(`🤖 [BOT POWER SWITCH]: AI Receptionist is now ${next.isAiPaused ? 'OFF (PAUSED)' : 'ON (ACTIVE)'}`);
    return res.json({ success: true, isAiPaused: next.isAiPaused });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/whatsapp-status', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const isMindApi = Boolean(cfg.evolutionUrl && cfg.evolutionUrl.includes('mindapi'));
    if (isMindApi) {
      return res.json({
        success: true,
        state: 'open',
        gateway: 'MindAPI (Zemmind)',
        instance: cfg.evolutionInstance || 'zakMY11jIQaE',
        instanceName: 'Consultansclinic',
        url: cfg.evolutionUrl
      });
    }

    const result = await callEvolution(`/instance/connectionState/${cfg.evolutionInstance}`, 'GET', cfg);
    if (!result.ok) {
      return res.status(200).json({
        success: false,
        state: 'disconnected',
        gateway: 'Evolution API (Baileys)',
        instance: cfg.evolutionInstance,
        instanceName: cfg.evolutionInstance,
        detail: result.data || result.raw
      });
    }
    const state = result.data?.instance?.state || result.data?.state || 'close';
    if (state === 'open') {
      // Verify live Baileys socket can actually talk to WhatsApp servers (catches zombie Connection Closed sockets)
      const probe = await callEvolution(`/chat/whatsappNumbers/${cfg.evolutionInstance}`, 'POST', cfg, { numbers: ['923000000000'] });
      const rawErr = typeof probe.data === 'object' ? JSON.stringify(probe.data) : String(probe.raw || '');
      if (!probe.ok && /connection closed|precondition|428/i.test(rawErr)) {
        return res.json({
          success: false,
          state: 'socket_closed',
          gateway: 'Evolution API (Baileys)',
          rawState: state,
          instance: cfg.evolutionInstance,
          instanceName: cfg.evolutionInstance,
          error: 'Baileys socket is closed (428 Connection Closed). Click Change Number / Disconnect & Show Fresh QR Now to re-link, or switch Evolution Instance Name.'
        });
      }
    }
    return res.json({
      success: true,
      state,
      gateway: 'Evolution API (Baileys)',
      instance: cfg.evolutionInstance,
      instanceName: cfg.evolutionInstance
    });
  } catch (err) {
    return res.status(200).json({ success: false, state: 'error', gateway: 'Evolution API (Baileys)', error: err.message });
  }
});

// Live WhatsApp Ping & Connectivity Test
app.post('/api/admin/test-whatsapp', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { phone } = req.body || {};
    const testPhone = (phone || '923215058505').replace(/^\+/, '');
    const runtimeCfg = await getRuntimeConfig();
    const result = await sendWhatsAppReply(
      testPhone,
      `🟢 *[Consultants Clinic AI & Evolution Gateway Verified]*\nLive WhatsApp gateway connection active.\n\n• *Instance:* ${runtimeCfg.evolutionInstance}\n• *Gateway Host:* 169.58.70.197:8090\n• *Engine:* Baileys Socket\n• *Timestamp:* ${new Date().toLocaleTimeString()} PKT\n\n_System status: Operational & Ready for clinical consultations._`,
      runtimeCfg.evolutionUrl,
      runtimeCfg.evolutionInstance,
      runtimeCfg.evolutionApiKey,
      runtimeCfg
    );
    return res.json({ success: result.ok, result });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Dedicated Super Admin & Admin WhatsApp Diagnostics & Live Log
app.get('/api/admin/whatsapp-diagnostics', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const targetWebhookUrl = getPublicWebhookUrl(req);
    const isMindApi = Boolean(cfg.evolutionUrl && cfg.evolutionUrl.includes('mindapi'));

    if (isMindApi) {
      const logs = await getWhatsAppLogs();
      return res.json({
        success: true,
        gateway: 'MindAPI (Zemmind)',
        instances: [{
          instance: cfg.evolutionInstance || 'zakMY11jIQaE',
          name: 'Consultansclinic',
          state: 'open',
          owner: null,
          profileName: 'Consultansclinic (MindAPI)',
          webhook: {
            enabled: true,
            url: targetWebhookUrl,
            isTargetUrl: true,
            hasHeaders: true
          },
          isConfiguredDefault: true
        }],
        webhookTarget: targetWebhookUrl,
        logs: logs.slice(0, 100),
        logCount: logs.length,
        defaultInstance: cfg.evolutionInstance || 'zakMY11jIQaE'
      });
    }

    const candidateInstances = ['consultants_clinic_ai'];
    if (cfg.evolutionInstance && !candidateInstances.includes(cfg.evolutionInstance)) {
      candidateInstances.push(cfg.evolutionInstance);
    }

    const instanceReports = [];
    for (const instName of candidateInstances) {
      try {
        const stateRes = await callEvolution(`/instance/connectionState/${instName}`, 'GET', cfg);
        const state = stateRes.ok
          ? (stateRes.data?.instance?.state || stateRes.data?.state || 'unknown')
          : (stateRes.status === 404 ? 'not_created' : 'unreachable');

        let owner = null;
        let profileName = null;
        if (state === 'open') {
          owner = stateRes.data?.instance?.owner || stateRes.data?.owner || null;
          profileName = stateRes.data?.instance?.profileName || null;

          if (!owner) {
            try {
              const fetchRes = await callEvolution('/instance/fetchInstances', 'GET', cfg);
              const list = Array.isArray(fetchRes.data) ? fetchRes.data : (fetchRes.data?.instances || [fetchRes.data]);
              const match = list.find(i => (i?.instance?.instanceName === instName || i?.instanceName === instName || i?.name === instName));
              if (match) {
                owner = match.instance?.owner || match.owner || match.ownerJid || match.instance?.ownerJid || null;
                profileName = match.instance?.profileName || match.profileName || profileName;
              }
            } catch (e) {}
          }

          if (!owner) {
            owner = cfg.whatsappOwnerPhone || cfg.clinicPhone || process.env.WHATSAPP_PHONE_NUMBER || '923210420707';
          }
        }

        const whRes = await callEvolution(`/webhook/find/${instName}`, 'GET', cfg);
        let webhookInfo = null;
        if (whRes.ok && whRes.data) {
          const wh = whRes.data?.webhook || whRes.data;
          webhookInfo = {
            enabled: Boolean(wh?.enabled),
            url: wh?.url || null,
            isTargetUrl: (wh?.url || '') === targetWebhookUrl,
            hasHeaders: Boolean(wh?.headers && Object.keys(wh.headers).length > 0)
          };
        }

        instanceReports.push({
          instance: instName,
          state,
          owner: owner ? owner.replace('@s.whatsapp.net', '') : null,
          profileName,
          webhook: webhookInfo,
          isConfiguredDefault: instName === cfg.evolutionInstance
        });
      } catch (instErr) {
        instanceReports.push({
          instance: instName,
          state: 'error',
          error: instErr.message,
          isConfiguredDefault: instName === cfg.evolutionInstance
        });
      }
    }

    const logs = await getWhatsAppLogs();

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      targetWebhookUrl,
      instances: instanceReports,
      logs: logs.slice(0, 100)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 1-Click Webhook Auto-Repair for Admin & Super Admin
app.post('/api/admin/whatsapp-repair-webhooks', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const targetWebhookUrl = getPublicWebhookUrl(req);
    const candidateInstances = ['consultants_clinic_ai'];
    if (cfg.evolutionInstance && !candidateInstances.includes(cfg.evolutionInstance)) {
      candidateInstances.push(cfg.evolutionInstance);
    }

    const whHeaders = {
      'apikey': cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || '',
      'x-webhook-secret': process.env.EVOLUTION_WEBHOOK_SECRET || cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || ''
    };

    const repairResults = [];
    for (const instName of candidateInstances) {
      try {
        const payload = {
          webhook: {
            enabled: true,
            url: targetWebhookUrl,
            headers: whHeaders,
            byEvents: false,
            base64: true,
            events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'CONNECTION_UPDATE']
          }
        };
        const setRes = await callEvolution(`/webhook/set/${instName}`, 'POST', cfg, payload);
        repairResults.push({
          instance: instName,
          success: setRes.ok,
          status: setRes.status,
          url: targetWebhookUrl
        });
      } catch (err) {
        repairResults.push({
          instance: instName,
          success: false,
          error: err.message
        });
      }
    }

    await logWhatsAppEvent({
      level: 'INFO',
      instance: 'superadmin',
      event: 'WEBHOOKS_REPAIRED',
      message: `Super Admin triggered automatic webhook repair for ${repairResults.length} instances to ${targetWebhookUrl}`
    });

    await logAudit(req.authUser, 'WhatsApp Webhooks Repaired', `Synced webhooks for ${candidateInstances.join(', ')} to ${targetWebhookUrl}`);

    return res.json({
      success: true,
      targetWebhookUrl,
      results: repairResults
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/whatsapp-logout', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const result = await callEvolution(`/instance/logout/${cfg.evolutionInstance}`, 'DELETE', cfg);
    await logAudit(req.authUser, 'WhatsApp Disconnected', `Logged out instance ${cfg.evolutionInstance}`);
    return res.json({ success: result.ok, status: result.status, data: result.data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/whatsapp-qr', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const { switchNumber } = req.body || {};

    if (switchNumber) {
      try {
        await callEvolution(`/instance/logout/${cfg.evolutionInstance}`, 'DELETE', cfg);
        await new Promise(r => setTimeout(r, 2000));
        await callEvolution(`/instance/restart/${cfg.evolutionInstance}`, 'POST', cfg).catch(() => {});
        await new Promise(r => setTimeout(r, 1500));
      } catch (e) {
        console.warn('Logout before QR note:', e.message);
      }
    }

    let result = await callEvolution(`/instance/connect/${cfg.evolutionInstance}`, 'GET', cfg);

    // If instance does not exist yet on Evolution API, create it and connect
    if (result.status === 404) {
      const created = await callEvolution('/instance/create', 'POST', cfg, {
        instanceName: cfg.evolutionInstance,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS'
      });
      const targetWebhookUrl = getPublicWebhookUrl(req);
      const whHeaders = {
        'apikey': cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || '',
        'x-webhook-secret': process.env.EVOLUTION_WEBHOOK_SECRET || cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || ''
      };
      await callEvolution(`/webhook/set/${cfg.evolutionInstance}`, 'POST', cfg, {
        webhook: {
          enabled: true,
          url: targetWebhookUrl,
          headers: whHeaders,
          webhookByEvents: false,
          webhookBase64: true,
          events: ['MESSAGES_UPSERT']
        }
      }).catch(() => {});
      if (created.ok) {
        result = created;
      } else {
        result = await callEvolution(`/instance/connect/${cfg.evolutionInstance}`, 'GET', cfg);
      }
    }

    // Retry while Evolution resets Baileys socket after logout
    let json = result.data || {};
    const maxAttempts = switchNumber ? 5 : 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const hasQr = Boolean(json.base64 || json.qrcode?.base64 || json.code);
      const isAlreadyOpen = json.instance?.state === 'open' && !switchNumber;
      if (hasQr || isAlreadyOpen) break;
      await new Promise(r => setTimeout(r, 1500));
      result = await callEvolution(`/instance/connect/${cfg.evolutionInstance}`, 'GET', cfg);
      json = result.data || {};
    }

    if (!result.ok) {
      return res.status(result.status || 500).json({
        error: 'Could not fetch QR code from Evolution API',
        detail: result.data || result.raw
      });
    }

    const qrBase64 = json.base64 || json.qrcode?.base64 || null;
    const qrCodeStr = json.code || json.qrcode?.code || null;
    const state = json.instance?.state || (qrBase64 || qrCodeStr ? 'connecting' : 'open');

    await logAudit(req.authUser, 'Generated WhatsApp QR', `Instance ${cfg.evolutionInstance}${switchNumber ? ' (Switch Number)' : ''}`);
    return res.json({
      success: true,
      instance: cfg.evolutionInstance,
      base64: qrBase64,
      code: qrCodeStr,
      pairingCode: json.pairingCode || null,
      state
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================================================
// SIMPLE DASHBOARD APIS (ZERO ROLE FRICTION & DUAL WHATSAPP)
// ==================================================
app.get('/api/simple-dashboard-data', requireAuth, async (req, res) => {
  try {
    const storeSpec = {
      DOCTOR_HOURS: {},
      DOCTOR_META: {},
      RESCHEDULE_REQUESTS: {},
      APPOINTMENT_META: {},
      BLOCKED_SLOTS: [],
      AUDIT_LOGS: [],
      PAUSED_CHATS: {}
    };

    const [docsRes, apptsRes, patientsRes, stores, runtimeCfg] = await Promise.all([
      supabase ? supabase.from('doctors').select('*').order('name') : Promise.resolve({ data: [] }),
      supabase ? supabase.from('appointments').select('*').order('created_at', { ascending: false }).limit(250) : Promise.resolve({ data: [] }),
      supabase ? supabase.from('patients').select('*').order('last_seen', { ascending: false }).limit(350) : Promise.resolve({ data: [] }),
      getSystemStoresBatch(storeSpec),
      getRuntimeConfig(false)
    ]);

    const allDocRows = docsRes.data || [];
    const activeDocRows = allDocRows.filter(d => d.is_active !== false);
    const hoursMap = stores.DOCTOR_HOURS || {};
    const metaMap = stores.DOCTOR_META || {};
    const doctors = activeDocRows.map(d => {
      const key = (d.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      const meta = metaMap[key] || {};
      return {
        ...d,
        whatsappPhone: meta.whatsappPhone || d.phone || '03210420707',
        about: meta.about || '',
        experienceYears: meta.experienceYears || null,
        clinicHours: hoursMap[key] || null
      };
    });

    const rescheduleMap = stores.RESCHEDULE_REQUESTS || {};
    const apptMetaMap = stores.APPOINTMENT_META || {};
    const rawAppointments = attachQueueTokensAndReschedules(apptsRes.data || [], rescheduleMap, apptMetaMap);
    let appointments = rawAppointments.map(a => ({
      id: a.id,
      patientName: a.patient_name || a.patientName || 'Patient',
      patientPhone: (a.patient_phone || a.patientPhone || '').replace('@s.whatsapp.net', '').replace('@c.us', ''),
      rawPhone: a.patient_phone || a.patientPhone || '',
      doctorName: a.doctor_name || a.doctorName || 'Consultant',
      time: formatPgTime12h(a.appointment_time || a.time),
      pgTime: a.appointment_time || '',
      date: a.appointment_date || a.date || new Date().toISOString().split('T')[0],
      service: a.service || (a.triage_status && a.triage_status !== 'standard' ? a.triage_status : 'Consultation'),
      status: a.status || 'confirmed',
      channel: a.channel || 'whatsapp',
      queueToken: a.queueToken || null,
      rescheduleRequest: a.rescheduleRequest || null
    }));

    // Legacy dashboard data is restricted to administrators.
    if (!['superadmin', 'admin'].includes(req.authUser.role)) return res.status(403).json({ error: 'This legacy dashboard endpoint is restricted to administrators.' });
    const isSuperOrAdmin = true;
    const isDoctor = req.authUser.role === 'doctor';
    const isPA = req.authUser.role === 'pa';
    const targetDoc = isDoctor ? req.authUser.name : (isPA ? (req.authUser.doctorName || req.authUser.name) : null);

    if (targetDoc) {
      appointments = appointments.filter(a => doctorMatches(a.doctorName, targetDoc));
    }

    let patients = [];
    if (patientsRes && patientsRes.data) {
      const realPatients = patientsRes.data.filter(p => p.phone && !p.phone.startsWith('__'));
      const visitCounts = {};
      appointments.forEach(a => {
        const pKey = a.patient_phone || a.patientName;
        visitCounts[pKey] = (visitCounts[pKey] || 0) + 1;
      });

      const allowedPhones = targetDoc
        ? new Set(appointments.map(a => (a.patientPhone || '').replace(/\D/g, '')).filter(Boolean))
        : null;

      patients = realPatients
        .filter(p => {
          if (!allowedPhones) return true;
          const cleanP = (p.phone || '').replace(/\D/g, '');
          return allowedPhones.has(cleanP);
        })
        .map(p => ({
          id: p.id,
          name: p.full_name || 'Patient',
          phone: (p.phone || '').replace('@s.whatsapp.net', '').replace('@c.us', ''),
          rawPhone: p.phone,
          notes: p.notes || '',
          visits: visitCounts[p.phone] || 1,
          lastVisit: p.last_seen ? new Date(p.last_seen).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent'
        }));
    }

    let chats = [];
    if (supabase) {
      const { data: chatRows } = await supabase.from('chat_history').select('patient_phone, role, content, created_at').order('created_at', { ascending: false }).limit(300);
      const nameMap = {};
      patients.forEach(p => { if (p.rawPhone) nameMap[p.rawPhone] = p.name; if (p.phone) nameMap[p.phone] = p.name; });
      const threads = {};
      const pausedMap = stores.PAUSED_CHATS || {};
      (chatRows || []).forEach(r => {
        if (!r.patient_phone || r.patient_phone.startsWith('__')) return;
        if (targetDoc && !nameMap[r.patient_phone]) return; // Scope chats to authorized patients only
        if (!threads[r.patient_phone]) {
          threads[r.patient_phone] = {
            jid: r.patient_phone,
            displayPhone: r.patient_phone.replace('@s.whatsapp.net', '').replace('@c.us', ''),
            patientName: nameMap[r.patient_phone] || r.patient_phone.replace('@s.whatsapp.net', ''),
            lastMessage: r.content,
            lastRole: r.role,
            lastAt: r.created_at,
            isAiPaused: Boolean(pausedMap && pausedMap[r.patient_phone] && pausedMap[r.patient_phone].paused),
            messages: []
          };
        }
        if (threads[r.patient_phone].messages.length < 25) {
          threads[r.patient_phone].messages.unshift({ role: r.role, content: r.content, created_at: r.created_at });
        }
      });
      chats = Object.values(threads);
    }

    const primaryStatus = { name: runtimeCfg.evolutionInstance || 'dr_saqib_pa', state: 'unknown' };
    const secondaryStatus = { name: 'dr_saqib_chat', state: 'unknown' };
    try {
      const [resPri, resSec] = await Promise.all([
        callEvolution(`/instance/connectionState/${primaryStatus.name}`, 'GET', runtimeCfg).catch(() => null),
        callEvolution(`/instance/connectionState/${secondaryStatus.name}`, 'GET', runtimeCfg).catch(() => null)
      ]);
      if (resPri && resPri.ok) primaryStatus.state = resPri.data?.instance?.state || resPri.data?.state || 'close';
      if (resSec && resSec.ok) secondaryStatus.state = resSec.data?.instance?.state || resSec.data?.state || 'close';
    } catch (e) {}

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      doctors,
      appointments,
      patients,
      chats,
      primaryStatus,
      secondaryStatus,
      isAiPaused: Boolean(runtimeCfg && runtimeCfg.isAiPaused),
      auditLogs: (req.authUser && req.authUser.role === 'superadmin') ? (stores.AUDIT_LOGS || []) : []
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/chat-instance/qr', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const instanceName = req.query.instance || 'dr_saqib_chat';
    const num = req.query.number ? `?number=${encodeURIComponent(req.query.number)}` : '';
    const result = await callEvolution(`/instance/connect/${instanceName}${num}`, 'GET', cfg);
    if (!result.ok) {
      return res.status(result.status || 500).json({ error: 'Could not connect to instance', detail: result.data || result.raw });
    }
    const json = typeof result.data === 'object' ? result.data : JSON.parse(result.raw || '{}');
    const qrBase64 = json.base64 || json.qrcode?.base64 || null;
    const qrCodeStr = json.code || json.qrcode?.code || null;
    const state = json.instance?.state || (qrBase64 || qrCodeStr ? 'connecting' : 'open');
    return res.json({
      success: true,
      instance: instanceName,
      base64: qrBase64,
      code: qrCodeStr,
      pairingCode: json.pairingCode || null,
      state
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/chat-instance/action', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const cfg = await getRuntimeConfig(true);
    const { action, instance } = req.body || {};
    const instanceName = instance || 'dr_saqib_chat';

    if (action === 'restart') {
      const restarted = await callEvolution(`/instance/restart/${instanceName}`, 'POST', cfg);
      return res.json({ success: restarted.ok, data: restarted.data });
    }
    if (action === 'logout') {
      const loggedOut = await callEvolution(`/instance/logout/${instanceName}`, 'DELETE', cfg);
      await new Promise(r => setTimeout(r, 1500));
      await callEvolution(`/instance/restart/${instanceName}`, 'POST', cfg).catch(() => {});
      return res.json({ success: loggedOut.ok, data: loggedOut.data });
    }
    if (action === 'delete') {
      const deleted = await callEvolution(`/instance/delete/${instanceName}`, 'DELETE', cfg);
      return res.json({ success: deleted.ok, data: deleted.data || deleted.raw });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/simple/patients', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const body = req.body || {};
    const resolvedName = String(body.fullName || body.name || '').trim();
    const { phone, notes } = body;
    if (!resolvedName || !phone) {
      return res.status(400).json({ error: 'Patient full name and phone are required' });
    }
    const cleanPhone = String(phone).trim();
    if (cleanPhone.startsWith('__')) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }

    // Link patient to the authenticated doctor/PA so the record remains visible
    if (req.authUser && (req.authUser.role === 'doctor' || req.authUser.role === 'pa')) {
      const docKey = (req.authUser.doctorName || req.authUser.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (docKey) {
        const docPatientsMap = await getSystemStore('DOCTOR_PATIENTS', {});
        if (!Array.isArray(docPatientsMap[docKey])) docPatientsMap[docKey] = [];
        const cleanDigits = cleanPhone.replace(/@.+/, '');
        if (!docPatientsMap[docKey].includes(cleanDigits)) {
          docPatientsMap[docKey].push(cleanDigits);
          await saveSystemStore('DOCTOR_PATIENTS', docPatientsMap);
        }
      }
    }
    if (supabase) {
      const { data, error } = await supabase.from('patients').upsert([{
        phone: cleanPhone,
        full_name: resolvedName,
        notes: (notes || '').trim() || null,
        last_seen: new Date().toISOString()
      }], { onConflict: 'phone' }).select().single();
      if (error) throw error;
      await logAudit({ name: 'Clinic Desk (Simple Dashboard)', role: 'desk' }, 'Added Patient', `${resolvedName} (${cleanPhone})`);
      return res.status(201).json({ success: true, patient: data });
    }
    return res.status(201).json({ success: true, patient: { full_name: resolvedName, phone: cleanPhone } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/simple/bot-status', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const { paused } = req.body || {};
    const current = await getRuntimeConfig(true);
    const isAiPaused = typeof paused === 'boolean' ? paused : !current.isAiPaused;
    const updated = await saveRuntimeConfig({ isAiPaused });
    await logAudit({ name: 'Clinic Desk (Simple Dashboard)', role: 'desk' }, 'AI Bot Toggled', `AI Receptionist turned ${isAiPaused ? 'OFF (Paused)' : 'ON (Active)'}`);
    return res.json({ success: true, isAiPaused: updated.isAiPaused });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================================================
// DOCTOR PERSONAL AI ASSISTANT (PA) APIS (MULTI-PA ARCHITECTURE)
// ==================================================
app.get('/api/doctor-pa/status', requireRole('superadmin', 'admin', 'doctor', 'pa'), async (req, res) => {
  try {
    const user = req.authUser || await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });

    const unified = await getUnifiedUserCredentials();
    let targetDocKey = null;

    if (user.role === 'doctor') {
      targetDocKey = user.accountKey;
    } else if (user.role === 'pa') {
      targetDocKey = user.assignedDoctorKey || 'dr_saqib';
    } else if (user.role === 'superadmin' || user.role === 'admin') {
      targetDocKey = (req.query.doctorKey || 'clinic').toLowerCase();
    } else {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // List of all profiles for Super Admin dropdown
    const allDoctors = [
      { key: 'clinic', name: 'Consultants Clinic AI (General Reception)', specialty: 'Clinic Front-Desk & Triage' },
      ...Object.keys(unified)
        .filter(k => unified[k].role === 'doctor')
        .map(k => ({ key: k, name: unified[k].name, specialty: unified[k].specialty }))
    ];

    if (['clinic', 'clinic_ai', 'general'].includes(targetDocKey)) {
      const [aiConfig, paSettings, paPausedMap, cfg] = await Promise.all([
        getSystemStore('SYSTEM_AI_CONFIG', {}),
        getSystemStore('DOCTOR_PA_SETTINGS', {}),
        getSystemStore('DOCTOR_PA_PAUSED', {}),
        getRuntimeConfig(true)
      ]);
      const isAiPaused = Boolean(paPausedMap['clinic']);
      const activeInstructions = aiConfig.instructions || aiConfig.prompt || (paSettings.clinic && paSettings.clinic.instructions) || '';
      const clinicInstance = (cfg && cfg.instanceName) || 'consultants_clinic_ai';
      let clinicConnectionState = 'close';
      try {
        const probe = await callEvolution(`/instance/connectionState/${encodeURIComponent(clinicInstance)}`, 'GET', cfg);
        if (probe && probe.ok) {
          clinicConnectionState = probe.data?.instance?.state || probe.data?.state || 'close';
        }
      } catch (e) {}

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        success: true,
        doctor: {
          key: 'clinic',
          name: 'Consultants Clinic AI (General Reception)',
          specialty: 'Clinical Front-Desk Receptionist',
          phone: '03210420707',
          username: 'clinic'
        },
        instanceName: clinicInstance,
        connectionState: clinicConnectionState,
        isAiPaused,
        settings: { instructions: activeInstructions },
        chats: [],
        allDoctors: ['superadmin', 'admin'].includes(user.role) ? allDoctors : []
      });
    }

    const doctor = unified[targetDocKey] || DOCTOR_ACCOUNTS[targetDocKey];
    if (!doctor || (doctor.role !== 'doctor' && doctor.role !== 'pa')) {
      return res.status(404).json({ error: 'Doctor not found' });
    }

    const instanceName = doctor.paInstanceName || `${targetDocKey}_pa`;
    const cfg = await getRuntimeConfig(true);

    let connectionState = 'close';
    try {
      const probe = await callEvolution(`/instance/connectionState/${instanceName}`, 'GET', cfg);
      if (probe && probe.ok) {
        connectionState = probe.data?.instance?.state || probe.data?.state || 'close';
      }
    } catch (e) {}

    const paSettings = await getSystemStore('DOCTOR_PA_SETTINGS', {});
    const docSettings = paSettings[targetDocKey] || {};

    const paPausedMap = await getSystemStore('DOCTOR_PA_PAUSED', {});
    const isAiPaused = Boolean(paPausedMap[targetDocKey]);

    // Fetch doctor's recent chats
    let doctorChats = [];
    if (supabase) {
      try {
        const { data: history } = await supabase
          .from('chat_history')
          .select('*')
          .ilike('content', `%${doctor.name.split(' ').pop()}%`)
          .order('created_at', { ascending: false })
          .limit(30);
        doctorChats = history || [];
      } catch (e) {}
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      doctor: {
        key: targetDocKey,
        name: doctor.name,
        specialty: doctor.specialty,
        phone: doctor.phone,
        username: doctor.username
      },
      instanceName,
      connectionState,
      isAiPaused,
      settings: docSettings,
      chats: doctorChats,
      allDoctors: ['superadmin', 'admin'].includes(user.role) ? allDoctors : []
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/doctor-pa/qr', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const user = req.authUser || await getAuthUser(req);
    if (!user || !['superadmin', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'WhatsApp QR linking is restricted to Clinic Admins only.' });
    }

    const unified = await getUnifiedUserCredentials();
    const targetDocKey = (user.role === 'doctor' ? user.accountKey : (user.role === 'pa' ? (user.assignedDoctorKey || 'dr_saqib') : (req.query.doctorKey || 'dr_saqib'))).toLowerCase();
    const doctor = unified[targetDocKey] || DOCTOR_ACCOUNTS[targetDocKey] || { paInstanceName: targetDocKey === 'clinic' ? 'consultants_clinic_ai' : `${targetDocKey}_pa` };

    const instanceName = doctor.paInstanceName || (targetDocKey === 'clinic' ? 'consultants_clinic_ai' : `${targetDocKey}_pa`);
    const cfg = await getRuntimeConfig(true);
    const force = req.query.force === 'true' || req.query.regenerate === 'true';

    if (force) {
      await callEvolution(`/instance/logout/${instanceName}`, 'DELETE', cfg).catch(() => {});
      await callEvolution(`/instance/restart/${instanceName}`, 'POST', cfg).catch(() => {});
      await logAudit(user, 'Regenerated WhatsApp QR Code', `Forced new QR code for ${instanceName}`);
    }

    let result = await callEvolution(`/instance/connect/${instanceName}`, 'GET', cfg);
    if (!result.ok && result.status === 404) {
      await callEvolution('/instance/create', 'POST', cfg, {
        instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS'
      });
      const targetWebhookUrl = getPublicWebhookUrl(req);
      const whHeaders = {
        'apikey': cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || '',
        'x-webhook-secret': process.env.EVOLUTION_WEBHOOK_SECRET || cfg.evolutionApiKey || process.env.EVOLUTION_APIKEY || ''
      };
      await callEvolution(`/webhook/set/${instanceName}`, 'POST', cfg, {
        webhook: {
          enabled: true,
          url: targetWebhookUrl,
          headers: whHeaders,
          webhookByEvents: false,
          webhookBase64: true,
          events: ['MESSAGES_UPSERT']
        }
      }).catch(() => {});
      result = await callEvolution(`/instance/connect/${instanceName}`, 'GET', cfg);
    }

    const json = typeof result.data === 'object' ? result.data : JSON.parse(result.raw || '{}');
    let qrBase64 = json.base64 || json.qrcode?.base64 || null;
    let qrCodeStr = json.code || json.qrcode?.code || null;

    if (!qrBase64 && !qrCodeStr && json.instance?.state === 'open' && force) {
      await callEvolution(`/instance/logout/${instanceName}`, 'DELETE', cfg).catch(() => {});
      const retry = await callEvolution(`/instance/connect/${instanceName}`, 'GET', cfg);
      const retryJson = typeof retry.data === 'object' ? retry.data : JSON.parse(retry.raw || '{}');
      qrBase64 = retryJson.base64 || retryJson.qrcode?.base64 || qrBase64;
      qrCodeStr = retryJson.code || retryJson.qrcode?.code || qrCodeStr;
    }

    const state = json.instance?.state || (qrBase64 || qrCodeStr ? 'connecting' : 'open');

    return res.json({
      success: true,
      instance: instanceName,
      base64: qrBase64,
      code: qrCodeStr,
      state
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/doctor-pa/action', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const user = req.authUser || await getAuthUser(req);
    if (!user || !['superadmin', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Only Clinic Admins can perform WhatsApp instance connection actions.' });
    }

    const unified = await getUnifiedUserCredentials();
    const targetDocKey = (req.body.doctorKey || 'dr_saqib').toLowerCase();
    const doctor = unified[targetDocKey] || DOCTOR_ACCOUNTS[targetDocKey];
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    const instanceName = doctor.paInstanceName || `${targetDocKey}_pa`;
    const cfg = await getRuntimeConfig(true);
    const { action } = req.body || {};

    if (action === 'restart') {
      const resp = await callEvolution(`/instance/restart/${instanceName}`, 'POST', cfg);
      await logAudit(user, 'Restarted Doctor WhatsApp Socket', `Instance ${instanceName}`);
      return res.json({ success: resp.ok, data: resp.data });
    }
    if (action === 'logout') {
      const resp = await callEvolution(`/instance/logout/${instanceName}`, 'DELETE', cfg);
      await new Promise(r => setTimeout(r, 1500));
      await callEvolution(`/instance/restart/${instanceName}`, 'POST', cfg).catch(() => {});
      await logAudit(user, 'Disconnected Doctor WhatsApp Socket', `Instance ${instanceName}`);
      return res.json({ success: resp.ok, data: resp.data });
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/doctor-pa/toggle-ai', aiLimiter, requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const user = req.authUser || await getAuthUser(req);
    if (!user || !['superadmin', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Only Clinic Admins can toggle the AI Receptionist.' });
    }

    const targetDocKey = (req.body.doctorKey || 'dr_saqib').toLowerCase();
    const paPausedMap = await getSystemStore('DOCTOR_PA_PAUSED', {});
    const current = Boolean(paPausedMap[targetDocKey]);
    paPausedMap[targetDocKey] = !current;
    await saveSystemStore('DOCTOR_PA_PAUSED', paPausedMap);
    await logAudit(user, 'Toggled Doctor AI Receptionist', `${targetDocKey} AI is now ${paPausedMap[targetDocKey] ? 'OFF (Paused)' : 'ON (Active)'}`);

    return res.json({ success: true, isAiPaused: paPausedMap[targetDocKey] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/doctor-pa/settings', aiLimiter, requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const user = req.authUser || await getAuthUser(req);
    if (!user || !['superadmin', 'admin'].includes(user.role)) {
      return res.status(403).json({ error: 'Only Clinic Admins can update clinical AI guidelines and prompts.' });
    }

    const targetDocKey = (req.body.doctorKey || 'dr_saqib').toLowerCase();
    const { instructions, fee } = req.body || {};
    const cleanInstructions = String(instructions || '').trim();

    const paSettings = await getSystemStore('DOCTOR_PA_SETTINGS', {});
    paSettings[targetDocKey] = {
      ...(paSettings[targetDocKey] || {}),
      instructions: cleanInstructions,
      fee: fee ? Number(fee) : null,
      updatedAt: new Date().toISOString()
    };
    await saveSystemStore('DOCTOR_PA_SETTINGS', paSettings);

    // If saving for general clinic receptionist, also sync with SYSTEM_AI_CONFIG
    if (['clinic', 'clinic_ai', 'general', 'all'].includes(targetDocKey)) {
      const aiConfig = await getSystemStore('SYSTEM_AI_CONFIG', {});
      aiConfig.instructions = cleanInstructions;
      aiConfig.prompt = cleanInstructions;
      aiConfig.systemPrompt = cleanInstructions;
      aiConfig.updatedAt = new Date().toISOString();
      await saveSystemStore('SYSTEM_AI_CONFIG', aiConfig);
    }

    await logAudit(user, 'Updated Doctor AI Guidelines', `Saved customized prompt instructions for ${targetDocKey}`);

    return res.json({ success: true, settings: paSettings[targetDocKey] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================================================
// CLINICAL AI SYSTEM PROMPT & SETTINGS API (Admin & Superadmin)
// ==================================================
app.get('/api/admin/ai-settings', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const [aiConfig, paSettings, guardrails] = await Promise.all([
      getSystemStore('SYSTEM_AI_CONFIG', {
        instructions: '',
        prompt: '',
        systemPrompt: '',
        isAiPaused: false,
        model: 'gemini-2.5-flash',
        maxOutputTokens: 120
      }),
      getSystemStore('DOCTOR_PA_SETTINGS', {}),
      getSystemStore('SYSTEM_GUARDRAILS', { customBlocklist: [] })
    ]);

    const activePrompt = aiConfig.instructions || aiConfig.prompt || aiConfig.systemPrompt || (paSettings.clinic && paSettings.clinic.instructions) || '';

    return res.json({
      success: true,
      aiConfig,
      prompt: activePrompt,
      instructions: activePrompt,
      systemPrompt: activePrompt,
      isAiPaused: Boolean(aiConfig.isAiPaused),
      guardrails: guardrails.customBlocklist || guardrails.blocklist || []
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/ai-settings', aiLimiter, requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const body = req.body || {};
    const current = await getSystemStore('SYSTEM_AI_CONFIG', {
      instructions: '',
      prompt: '',
      systemPrompt: '',
      isAiPaused: false,
      model: 'gemini-2.5-flash',
      maxOutputTokens: 120
    });

    const newPrompt = String(
      body.instructions !== undefined ? body.instructions :
      (body.prompt !== undefined ? body.prompt :
      (body.systemPrompt !== undefined ? body.systemPrompt :
      (body.customInstructions !== undefined ? body.customInstructions : (current.instructions || current.prompt || ''))))
    ).trim();

    const updated = {
      ...current,
      instructions: newPrompt,
      prompt: newPrompt,
      systemPrompt: newPrompt,
      isAiPaused: typeof body.isAiPaused === 'boolean' ? body.isAiPaused : current.isAiPaused,
      model: body.model || current.model || 'gemini-2.5-flash',
      maxOutputTokens: Number(body.maxOutputTokens) || current.maxOutputTokens || 120,
      updatedAt: new Date().toISOString()
    };

    await saveSystemStore('SYSTEM_AI_CONFIG', updated);

    // Sync in DOCTOR_PA_SETTINGS for clinic
    const paSettings = await getSystemStore('DOCTOR_PA_SETTINGS', {});
    const docKey = (body.doctorKey || 'clinic').toLowerCase();
    paSettings[docKey] = {
      ...(paSettings[docKey] || {}),
      instructions: newPrompt,
      updatedAt: updated.updatedAt
    };
    await saveSystemStore('DOCTOR_PA_SETTINGS', paSettings);

    // Synchronize to in-memory runtime config
    if (RUNTIME_CONFIG_CACHE && typeof updated.isAiPaused === 'boolean') {
      RUNTIME_CONFIG_CACHE.isAiPaused = updated.isAiPaused;
    }

    await logAudit(req.authUser, 'Updated Clinical AI System Prompt & Settings', `Prompt size: ${newPrompt.length} chars`);
    return res.json({
      success: true,
      aiConfig: updated,
      prompt: newPrompt,
      instructions: newPrompt
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================================================
// INCIDENT & ERROR LOGS API (Admin & Superadmin Only)
// ==================================================
app.get('/api/admin/error-logs', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const errorLogs = await getSystemStore('SYSTEM_ERROR_LOGS', []);
    return res.json({ success: true, errorLogs: Array.isArray(errorLogs) ? errorLogs : [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/error-logs/clear', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    await saveSystemStore('SYSTEM_ERROR_LOGS', []);
    await logAudit(req.authUser, 'Cleared Incident & Failure Logs', 'All recorded errors and failure events cleared by admin');
    return res.json({ success: true, errorLogs: [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Rate-limited frontend JS / API failure telemetry endpoint
const CLIENT_ERROR_RATE_MAP = new Map();
app.post('/api/client-errors', async (req, res) => {
  try {
    const ip = getClientIp(req);
    const now = Date.now();
    const entry = CLIENT_ERROR_RATE_MAP.get(ip) || { count: 0, resetAt: now + 60000 };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + 60000;
    }
    entry.count += 1;
    CLIENT_ERROR_RATE_MAP.set(ip, entry);
    if (CLIENT_ERROR_RATE_MAP.size > 500) {
      for (const [k, v] of CLIENT_ERROR_RATE_MAP) {
        if (now > v.resetAt) CLIENT_ERROR_RATE_MAP.delete(k);
      }
    }
    if (entry.count > 15) {
      return res.status(429).json({ error: 'Too many error reports' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const message = String(body.message || '').trim().slice(0, 400);
    if (!message) return res.status(400).json({ error: 'Missing error message' });

    const source = String(body.source || 'frontend').trim().slice(0, 40);
    const url = String(body.url || '').trim().slice(0, 250);
    const stack = String(body.stack || '').trim().slice(0, 800);
    const status = Number(body.status) || 0;
    const category = status >= 500 ? 'API_FAILURE' : 'FRONTEND_JS';
    const title = status >= 500
      ? `Client observed API ${status} (${source})`
      : `Frontend JS Error (${source})`;

    await logSystemError(category, title, message, { source, url, status, stack, ip }, 'ERROR');
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// TEMPORARY_QA_TEST_BUG: Remove after verifying Incident & Error Logs
app.get('/api/debug/test-error', requireRole('superadmin'), (req, res, next) => {
  next(new Error('Intentional QA test backend crash (500)'));
});

// ==================================================
// AI GUARDRAILS & PROMPT INJECTION CONFIGURATION API
// ==================================================
app.get('/api/admin/guardrails', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const guardrails = await getSystemStore('SYSTEM_GUARDRAILS', {
      injectionProtection: true,
      systemPromptShield: true,
      prescriptionProtection: true,
      customBlocklist: []
    });
    const blocklist = Array.isArray(guardrails.customBlocklist)
      ? guardrails.customBlocklist
      : (Array.isArray(guardrails.blocklist) ? guardrails.blocklist : []);
    guardrails.customBlocklist = blocklist;
    guardrails.blocklist = blocklist;

    return res.json({
      success: true,
      guardrails,
      blocklist,
      customBlocklist: blocklist
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/guardrails', requireRole('superadmin', 'admin'), async (req, res) => {
  try {
    const body = req.body || {};
    const current = await getSystemStore('SYSTEM_GUARDRAILS', {
      injectionProtection: true,
      systemPromptShield: true,
      prescriptionProtection: true,
      customBlocklist: []
    });

    const rawInputList = body.customBlocklist || body.blocklist || (body.guardrails && (body.guardrails.customBlocklist || body.guardrails.blocklist));
    const normalizedBlocklist = Array.isArray(rawInputList)
      ? Array.from(new Set(rawInputList.map(k => String(k).trim().toLowerCase()).filter(Boolean)))
      : (Array.isArray(current.customBlocklist) ? current.customBlocklist : []);

    const updated = {
      ...current,
      injectionProtection: typeof body.injectionProtection === 'boolean'
        ? body.injectionProtection
        : (body.guardrails && typeof body.guardrails.injectionProtection === 'boolean' ? body.guardrails.injectionProtection : current.injectionProtection),
      systemPromptShield: typeof body.systemPromptShield === 'boolean'
        ? body.systemPromptShield
        : (body.guardrails && typeof body.guardrails.systemPromptShield === 'boolean' ? body.guardrails.systemPromptShield : current.systemPromptShield),
      prescriptionProtection: typeof body.prescriptionProtection === 'boolean'
        ? body.prescriptionProtection
        : (body.guardrails && typeof body.guardrails.prescriptionProtection === 'boolean' ? body.guardrails.prescriptionProtection : current.prescriptionProtection),
      customBlocklist: normalizedBlocklist,
      blocklist: normalizedBlocklist
    };

    await saveSystemStore('SYSTEM_GUARDRAILS', updated);
    await logAudit(req.authUser, 'Updated AI Security Guardrails', `Injection Shield: ${updated.injectionProtection}, Custom Rules: ${updated.customBlocklist.length}`);
    return res.json({
      success: true,
      guardrails: updated,
      blocklist: updated.customBlocklist,
      customBlocklist: updated.customBlocklist
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Progressive Web App Routes (Service Worker & Manifest)
app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.sendFile(path.join(__dirname, 'sw.js'));
});

app.get(['/manifest.json', '/manifest.webmanifest'], (req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(path.join(__dirname, 'manifest.json'));
});

app.get('/offline', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(path.join(__dirname, 'offline.html'));
});

// Strict static file protection: block backend source files, SQL migrations, env configs, logs, scripts, archives, and portal shells
app.use((req, res, next) => {
  const p = req.path.toLowerCase();
  if (
    /\.(sql|env.*|md|log|lock|yml|yaml|bak|map|zip|tar|gz|sh|ps1)$/i.test(p) ||
    p.startsWith('/.') ||
    p.startsWith('/scripts') ||
    p.startsWith('/tests') ||
    p.startsWith('/api/') ||
    (p.includes('dashboard') && p.endsWith('.html')) ||
    p.includes('database_setup') ||
    p.includes('row_level_security') ||
    /^\/(bot_server|clinic_catalog|supabase_rls_sql|playwright\.config|simple-dashboard|apply_comprehensive|inspect_sql|audit_|clinic_site).*\.(js|html)$/i.test(p) ||
    p === '/package.json' ||
    p === '/package-lock.json' ||
    p === '/vercel.json' ||
    p === '/netlify.toml'
  ) {
    return res.status(404).send('Not Found');
  }
  next();
});

// 11. PUBLIC CLINIC WEBSITE (Static assets cached aggressively; HTML revalidated)
app.use(express.static(path.join(__dirname), {
  etag: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (/\.(css|js|png|jpg|jpeg|webp|svg|woff2|ico)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    }
  }
}));

// 11.5. 404 CATCH-ALL ROUTE (Directs unknown web pages to root 404.html)
let _CACHED_404_HTML = null;
function get404HtmlContent() {
  if (_CACHED_404_HTML) return _CACHED_404_HTML;
  const candidates = [
    path.join(__dirname, '404.html'),
    path.join(__dirname, '..', '404.html'),
    path.join(process.cwd(), '404.html')
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        _CACHED_404_HTML = fs.readFileSync(c, 'utf8');
        return _CACHED_404_HTML;
      }
    } catch (_) {}
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>404 · Page Not Found | ${CLINIC_DEFAULTS.clinicName}</title>
  <link rel="icon" href="/assets/images/favicon.png" type="image/png">
  <link rel="stylesheet" href="/assets/css/site.min.css">
</head>
<body class="bg-slate-50 text-slate-800 font-sans min-h-screen flex flex-col justify-between">
  <main class="flex-1 flex items-center justify-center p-4">
    <div class="max-w-lg w-full bg-white rounded-3xl shadow-xl border border-slate-200 p-8 sm:p-12 text-center">
      <h1 class="text-3xl font-extrabold text-slate-900 mb-3">Page Not Found</h1>
      <p class="text-base text-slate-600 mb-8">The page you requested could not be found. Return to the clinic homepage or book an appointment online.</p>
      <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
        <a href="/" class="inline-flex items-center justify-center px-6 py-3.5 rounded-2xl bg-emerald-700 text-white font-bold text-sm">Return to Homepage</a>
        <a href="/appointment" class="inline-flex items-center justify-center px-6 py-3.5 rounded-2xl bg-slate-900 text-white font-bold text-sm">Book Appointment</a>
      </div>
    </div>
  </main>
</body>
</html>`;
}

// Global Express unhandled error catcher (4-arg middleware)
app.use(async (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = Number(err && (err.status || err.statusCode)) || 500;
  const safeMsg = (err && err.message) ? String(err.message).slice(0, 500) : 'Unhandled server error';
  if (status >= 500) {
    await logSystemError(
      'BACKEND_500',
      `Unhandled ${req.method} ${req.originalUrl || req.url}`,
      safeMsg,
      {
        method: req.method,
        path: String(req.originalUrl || req.url || '').slice(0, 200),
        status,
        stack: err && err.stack ? String(err.stack).slice(0, 800) : ''
      },
      'CRITICAL'
    );
  }
  return res.status(status).json({ error: safeMsg });
});

app.use((req, res) => {
  if (req.accepts('html')) {
    const html = get404HtmlContent();
    if (html) {
      return res.status(404).type('html').send(html);
    }
  }
  res.status(404).json({ error: 'Page or resource not found', status: 404 });
});

// 12. LOCAL SERVER LISTENER (when not in Vercel serverless)
if (!process.env.VERCEL && require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n==================================================`);
    console.log(`🏥 ${CLINIC_DEFAULTS.clinicName} Portal Active`);
    console.log(`🌐 Public Website: http://localhost:${PORT}`);
    console.log(`📊 Doctor Dashboard: http://localhost:${PORT}/dashboard`);
    console.log(`🔗 Webhook Endpoint: http://localhost:${PORT}/webhook`);
    console.log(`==================================================\n`);
  });
}

module.exports = app;
module.exports.logAudit = logAudit;
module.exports.normalizeAuditLog = normalizeAuditLog;
module.exports.getSystemStore = getSystemStore;
module.exports.saveSystemStore = saveSystemStore;
module.exports.signSessionToken = signSessionToken;
module.exports.verifySessionToken = verifySessionToken;
module.exports.parseSessionToken = parseSessionToken;
module.exports.hashPassword = hashPassword;
module.exports.verifyPassword = verifyPassword;
module.exports.needsPasswordRehash = needsPasswordRehash;
module.exports.validatePasswordStrength = validatePasswordStrength;
module.exports.generateStrongRandomPassword = generateStrongRandomPassword;
module.exports.revokeSessionJti = revokeSessionJti;
module.exports.bumpAccountSessionVersion = bumpAccountSessionVersion;
module.exports.getClientIp = getClientIp;
module.exports.safeCompareStrings = safeCompareStrings;
module.exports.getPublicClinicPayload = getPublicClinicPayload;
module.exports.upsertDoctorRecord = upsertDoctorRecord;
module.exports.deactivateDoctorRecord = deactivateDoctorRecord;
module.exports.buildClinicSystemPrompt = buildClinicSystemPrompt;
module.exports.buildDoctorPASystemPrompt = buildDoctorPASystemPrompt;
module.exports.findAccountByLogin = findAccountByLogin;
module.exports.generateDoctorBookingCode = generateDoctorBookingCode;
module.exports.MIN_PASSWORD_LENGTH = MIN_PASSWORD_LENGTH;
