-- Consultants Clinic Lahore - Optional Dedicated Tables for Scale (20k+ users/month)
-- Run this in Supabase SQL Editor if you want dedicated indexed tables instead of system store JSON rows.

CREATE TABLE IF NOT EXISTS public.doctor_applications (
  id TEXT PRIMARY KEY,
  role TEXT DEFAULT 'Doctor',
  name TEXT NOT NULL,
  email TEXT DEFAULT '',
  direct_phone TEXT DEFAULT '',
  whatsapp_phone TEXT DEFAULT '',
  specialization TEXT DEFAULT '',
  experience_years INTEGER DEFAULT 1,
  about TEXT DEFAULT '',
  clinic_hours JSONB DEFAULT '{}'::jsonb,
  hours_summary TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  patient_name TEXT NOT NULL,
  patient_phone TEXT DEFAULT '',
  doctor_name TEXT NOT NULL,
  service TEXT DEFAULT 'Consultation',
  total_fee NUMERIC DEFAULT 0,
  discount_percent NUMERIC DEFAULT 0,
  net_amount NUMERIC DEFAULT 0,
  paid_amount NUMERIC DEFAULT 0,
  balance_due NUMERIC DEFAULT 0,
  status TEXT DEFAULT 'Unpaid',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.blocked_slots (
  id TEXT PRIMARY KEY,
  doctor_name TEXT NOT NULL,
  blocked_date DATE NOT NULL,
  blocked_time TEXT DEFAULT 'FULL_DAY',
  reason TEXT DEFAULT 'Unavailable',
  created_by TEXT DEFAULT 'admin',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  actor_username TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.paused_chats (
  patient_phone TEXT PRIMARY KEY,
  paused_by TEXT DEFAULT 'admin',
  paused_at TIMESTAMPTZ DEFAULT NOW()
);

-- Note: Enable RLS policies appropriately before exposing anon keys directly to browsers.
