-- ==============================================================================
-- CONSULTANTS CLINIC LAHORE - AUTHORITATIVE IDEMPOTENT DATABASE MIGRATION & RLS
-- Single authoritative migration covering schema, canonical faculty sync,
-- shared rate limiting, strict Row-Level Security, and least-privilege grants.
-- Safe to run repeatedly in any order without conflicting policies.
-- ==============================================================================

BEGIN;

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Core Clinical & Operational Tables (Idempotent)
CREATE TABLE IF NOT EXISTS public.doctors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    canonical_id TEXT UNIQUE,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT 'General Medicine',
    hospital TEXT NOT NULL DEFAULT 'Consultants Clinic Lahore',
    qualifications TEXT NOT NULL DEFAULT '',
    designation TEXT DEFAULT '',
    phone TEXT NOT NULL DEFAULT '03210420707',
    timings TEXT NOT NULL DEFAULT 'Mon–Sat 7:00 PM – 9:00 PM',
    fee NUMERIC NOT NULL DEFAULT 3000,
    card_image TEXT DEFAULT '',
    poster_image TEXT DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS canonical_id TEXT;
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT 'General Medicine';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS hospital TEXT NOT NULL DEFAULT 'Consultants Clinic Lahore';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS qualifications TEXT NOT NULL DEFAULT '';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS designation TEXT DEFAULT '';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '03210420707';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS timings TEXT NOT NULL DEFAULT 'Mon–Sat 7:00 PM – 9:00 PM';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS fee NUMERIC NOT NULL DEFAULT 3000;
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS card_image TEXT DEFAULT '';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS poster_image TEXT DEFAULT '';
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.doctors ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
DROP INDEX IF EXISTS public.uq_doctors_canonical_id;
CREATE UNIQUE INDEX IF NOT EXISTS uq_doctors_canonical_id ON public.doctors (canonical_id);

CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone TEXT UNIQUE NOT NULL,
    full_name TEXT,
    preferred_language TEXT DEFAULT 'english',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    doctor_name TEXT NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    booking_ref TEXT UNIQUE,
    triage_status TEXT NOT NULL DEFAULT 'standard' CHECK (triage_status IN ('standard', 'urgent_review')),
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'attended', 'cancelled')),
    channel TEXT DEFAULT 'whatsapp',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS booking_ref TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_appointment_slot
  ON public.appointments (appointment_date, appointment_time, COALESCE(doctor_name, 'Prof. Dr. Saqib Bajwa'))
  WHERE status != 'cancelled';

CREATE TABLE IF NOT EXISTS public.chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.emergency_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT,
    message_snippet TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active_alert' CHECK (status IN ('active_alert', 'attended_by_staff')),
    staff_notes TEXT,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attended_at TIMESTAMPTZ
);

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
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.blocked_slots (
    id TEXT PRIMARY KEY,
    doctor_name TEXT NOT NULL,
    blocked_date DATE NOT NULL,
    blocked_time TEXT DEFAULT 'FULL_DAY',
    reason TEXT DEFAULT 'Unavailable',
    created_by TEXT DEFAULT 'admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    actor_username TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.paused_chats (
    patient_phone TEXT PRIMARY KEY,
    paused_by TEXT DEFAULT 'admin',
    paused_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_stores (
    key TEXT PRIMARY KEY,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescription_templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL DEFAULT 'General Medicine',
    diagnosis TEXT,
    default_medications JSONB DEFAULT '[]'::jsonb,
    advice TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
    patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    patient_name TEXT NOT NULL,
    patient_phone TEXT NOT NULL,
    patient_age INTEGER,
    patient_gender TEXT,
    diagnosis TEXT NOT NULL,
    vitals JSONB DEFAULT '{"bp":"120/80","pulse":"75","temp":"98.6","weight":"70kg"}'::jsonb,
    medicines JSONB DEFAULT '[]'::jsonb,
    lab_tests JSONB DEFAULT '[]'::jsonb,
    advice TEXT,
    follow_up_date DATE,
    digital_signature TEXT,
    pdf_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID,
    recipient_phone TEXT NOT NULL,
    recipient_name TEXT,
    type TEXT NOT NULL CHECK (type IN ('booking_confirmation', 'reminder', 'cancellation', 'follow_up', 'prescription')),
    channel TEXT DEFAULT 'whatsapp',
    message TEXT NOT NULL,
    status TEXT DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'failed')),
    sent_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Shared serverless rate-limiter table
CREATE TABLE IF NOT EXISTS public.rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 1,
    reset_at BIGINT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Canonical Faculty Seed & Backfill (Normalized Names & Stable canonical_id, Idempotent)
WITH canonical_faculty(canonical_id, name, specialty, department, hospital, qualifications, designation, phone, timings, fee, card_image, poster_image, match_token) AS (
  VALUES
    ('doc_ayub_naich', 'Dr. Malik Muhammad Ayub Naich', 'Gastroenterology & Hepatology', 'Gastroenterology & Hepatology', 'FJMU / Sir Ganga Ram Hospital Lahore', 'MBBS, FCPS (Medicine), MD Gastroenterology', 'Head of Gastroenterology Dept.', '03338688824', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, 'assets/images/ayub_card.jpg', 'assets/images/ayub_clinic_poster.jpg', '%ayub%'),
    ('doc_saqib_saeed_bajwa', 'Prof. Dr. Saqib Bajwa', 'Psychiatry & Behavioral Sciences', 'Psychiatry & Mental Wellness', 'Punjab Institute of Mental Health (PIMH) Lahore', 'MBBS, FCPS (Psychiatry), Fellow JSPN (Japan)', 'Professor & Head of Psychiatry Unit C', '03215058505', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, 'assets/images/saqib_card.jpg', 'assets/images/saqib_clinic_poster.jpg', '%saqib%'),
    ('doc_safia_ashraf', 'Dr. Safia Ashraf', 'Diagnostic Radiology & Ultrasounds', 'Diagnostic Radiology & Ultrasounds', 'LGH / PGMI / AMC Lahore', 'MBBS, FCPS (Diagnostic Radiology), CHPE', 'Assistant Professor of Diagnostic Radiology', '03078757137', '4:00 PM – 7:00 PM Daily', 3000::NUMERIC, 'assets/images/safia_card.jpg', 'assets/images/safia_clinic_poster.jpg', '%safia%'),
    ('doc_rashid_mehmood', 'Dr. Rashid Mehmood', 'General & Laparoscopic Surgery', 'General & Laparoscopic Surgery', 'Consultants Clinic Lahore', 'MBBS, FCPS (General Surgery)', 'Consultant General & Laparoscopic Surgeon', '03210420707', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, 'assets/images/rashid_card.jpg', 'assets/images/rashid_clinic_poster.jpg', '%rashid%'),
    ('doc_amina_inayat', 'Dr. Amina Inayat', 'Gynaecology & Gynae Oncology', 'Gynaecology & Obstetrics', 'King Edward Medical University (KEMU) Lahore', 'MBBS, MS (Obstetrics & Gynaecology), Fellow Gynae Oncology', 'Consultant Gynaecologist & Gynae Oncologist', '03210420707', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, '', '', '%amina%'),
    ('doc_suleman_amin', 'Dr. Suleman Amin', 'Cardiology & Diabetology', 'Cardiology & Diabetology', 'Punjab Institute of Cardiology (PIC) Lahore', 'MBBS, Dipcard, MPH', 'Cardiologist & Diabetologist', '03210420707', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, '', '', '%suleman%'),
    ('doc_iqra_shakoor', 'Dr. Iqra Shakoor', 'Psychiatry & Mental Wellness', 'Psychiatry & Mental Wellness', 'Punjab Institute of Mental Health (PIMH) Lahore', 'MBBS, FCPS (Psychiatry)', 'Senior Registrar Psychiatry', '03084708946', 'Mon–Sat 7:00 PM – 9:00 PM', 3000::NUMERIC, 'assets/images/iqra_card.jpg', '', '%iqra%')
)
INSERT INTO public.doctors (canonical_id, name, specialty, department, hospital, qualifications, designation, phone, timings, fee, card_image, poster_image, is_active)
SELECT cf.canonical_id, cf.name, cf.specialty, cf.department, cf.hospital, cf.qualifications, cf.designation, cf.phone, cf.timings, cf.fee, cf.card_image, cf.poster_image, TRUE
FROM canonical_faculty cf
WHERE NOT EXISTS (
  SELECT 1 FROM public.doctors d
  WHERE d.canonical_id = cf.canonical_id
     OR d.name ILIKE cf.match_token
);

-- 4. Dynamic Idempotent Policy & RLS Reset Across ALL public Tables
-- Drops every conflicting or legacy policy regardless of prior migration order.
DO $$
DECLARE
  tbl RECORD;
  pol RECORD;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl.tablename);
    END LOOP;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'service_role_all_' || tbl.tablename, tbl.tablename);
  END LOOP;
END
$$;

-- 5. Strict Least-Privilege Public Read Policies (Approved Non-PII Catalog Tables Only)
CREATE POLICY "public_read_active_doctors" ON public.doctors
  FOR SELECT TO anon, authenticated
  USING (is_active = TRUE);

DO $$
BEGIN
  IF to_regclass('public.specialties') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "public_read_specialties" ON public.specialties FOR SELECT TO anon, authenticated USING (is_active = true)';
  END IF;
  IF to_regclass('public.services') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "public_read_services" ON public.services FOR SELECT TO anon, authenticated USING (is_active = true)';
  END IF;
  IF to_regclass('public.discounts') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "public_read_discounts" ON public.discounts FOR SELECT TO anon, authenticated USING (is_active = true)';
  END IF;
  IF to_regclass('public.doctor_schedules') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "public_read_schedules" ON public.doctor_schedules FOR SELECT TO anon, authenticated USING (is_active = true)';
  END IF;
END
$$;

-- 6. Revoke Direct Client Access to Clinical/PII/Auth/Operational Tables & RPC Functions
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- Backend service_role / postgres retains complete access
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role, postgres;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role, postgres;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role, postgres;

-- Column-restricted SELECT on approved public catalog tables ONLY (no private phone numbers, emails, or PII)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT (id, canonical_id, name, specialty, department, hospital, qualifications, designation, timings, fee, card_image, poster_image, is_active)
  ON public.doctors TO anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.specialties') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.specialties TO anon, authenticated';
  END IF;
  IF to_regclass('public.services') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.services TO anon, authenticated';
  END IF;
  IF to_regclass('public.discounts') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.discounts TO anon, authenticated';
  END IF;
  IF to_regclass('public.doctor_schedules') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON public.doctor_schedules TO anon, authenticated';
  END IF;
END
$$;

COMMIT;
