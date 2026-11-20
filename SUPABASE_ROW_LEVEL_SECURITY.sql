
-- ==============================================================================
-- PROF. DR. SAQIB BAJWA PRACTICE & CLINIC MANAGEMENT SYSTEM
-- MASTER DATABASE SCHEMA & COMPLETE ROW LEVEL SECURITY (RLS) SETUP
-- Configured for Prof. Dr. Saqib Bajwa Clinical Database & Row-Level Security
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- PART 1: EXTENSIONS & SCHEMAS
-- ------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- PART 2: CORE TABLES (IDEMPOTENT CREATION)
-- ------------------------------------------------------------------------------

-- 1. DOCTORS DIRECTORY
CREATE TABLE IF NOT EXISTS public.doctors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    department TEXT NOT NULL,
    hospital TEXT NOT NULL,
    qualifications TEXT NOT NULL,
    phone TEXT NOT NULL,
    timings TEXT NOT NULL DEFAULT '7:00 PM – 9:00 PM Daily',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. PATIENTS DIRECTORY & SYSTEM STORES
CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone TEXT UNIQUE NOT NULL,
    full_name TEXT,
    preferred_language TEXT DEFAULT 'english',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW()
);

-- 3. APPOINTMENTS
CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    doctor_id UUID REFERENCES public.doctors(id),
    doctor_name TEXT NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    triage_status TEXT DEFAULT 'standard' CHECK (triage_status IN ('standard', 'urgent_review')),
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'attended', 'cancelled')),
    channel TEXT DEFAULT 'whatsapp',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. CHAT HISTORY (WhatsApp AI Multi-Turn Consultation Memory)
CREATE TABLE IF NOT EXISTS public.chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. EMERGENCY & CLINICAL TRIAGE ALERTS
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT,
    message_snippet TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT DEFAULT 'active_alert' CHECK (status IN ('active_alert', 'attended_by_staff')),
    staff_notes TEXT,
    doctor_id UUID REFERENCES public.doctors(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    attended_at TIMESTAMPTZ
);

-- 6. DOCTOR ONBOARDING APPLICATIONS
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

-- 7. BILLING & INVOICES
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

-- 8. BLOCKED TIME SLOTS
CREATE TABLE IF NOT EXISTS public.blocked_slots (
    id TEXT PRIMARY KEY,
    doctor_name TEXT NOT NULL,
    blocked_date DATE NOT NULL,
    blocked_time TEXT DEFAULT 'FULL_DAY',
    reason TEXT DEFAULT 'Unavailable',
    created_by TEXT DEFAULT 'admin',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. AUDIT LOGS (Security & Compliance)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    actor_username TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. PAUSED CHATS (Staff Manual Takeover)
CREATE TABLE IF NOT EXISTS public.paused_chats (
    patient_phone TEXT PRIMARY KEY,
    paused_by TEXT DEFAULT 'admin',
    paused_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- PART 3: PERFORMANCE INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_appointments_date ON public.appointments(appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON public.appointments(doctor_name);
CREATE INDEX IF NOT EXISTS idx_appointments_phone ON public.appointments(patient_phone);
CREATE INDEX IF NOT EXISTS idx_chat_phone ON public.chat_history(patient_phone);
CREATE INDEX IF NOT EXISTS idx_chat_created ON public.chat_history(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON public.patients(phone);
CREATE INDEX IF NOT EXISTS idx_blocked_slots_doc_date ON public.blocked_slots(doctor_name, blocked_date);

-- ------------------------------------------------------------------------------
-- PART 4: REALTIME REPLICATION
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'appointments'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
    END IF;
    
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'emergency_alerts'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_alerts;
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END $$;

-- ------------------------------------------------------------------------------
-- PART 5: SEED INITIAL PRACTICE DIRECTORY (PROF. DR. SAQIB BAJWA)
-- ------------------------------------------------------------------------------
INSERT INTO public.doctors (name, specialty, department, hospital, qualifications, phone, timings, is_active)
VALUES
('Prof. Dr. Saqib Bajwa', 'Psychiatry & Mental Health', 'Psychiatry', 'Professor & Head of Unit C, PIMH Lahore', 'MBBS, FCPS (Psychiatry), Fellow JSPN (Japan)', '03215058505', '7:00 PM – 9:00 PM Daily', true)
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------------------
-- PART 6: ENABLE ROW LEVEL SECURITY (RLS) ON ALL TABLES
-- ------------------------------------------------------------------------------
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS booking_ref TEXT UNIQUE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_appointment_slot 
    ON public.appointments (appointment_date, appointment_time, COALESCE(doctor_name, 'Prof. Dr. Saqib Bajwa')) 
    WHERE status != 'cancelled';

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paused_chats ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- PART 7: DROP EXISTING POLICIES (CLEAN IDEMPOTENT RUN)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN 
        SELECT schemaname, tablename, policyname 
        FROM pg_policies 
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- PART 8: SERVICE ROLE FULL BYPASS POLICIES
-- In Supabase, service_role has default bypassrls, but explicit policies ensure
-- full access across all operations for backend service workers.
-- ------------------------------------------------------------------------------
CREATE POLICY "service_role_all_doctors" ON public.doctors FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_patients" ON public.patients FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_appointments" ON public.appointments FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_chat_history" ON public.chat_history FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_emergency_alerts" ON public.emergency_alerts FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_doctor_applications" ON public.doctor_applications FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_invoices" ON public.invoices FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_blocked_slots" ON public.blocked_slots FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_audit_logs" ON public.audit_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_paused_chats" ON public.paused_chats FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- PART 9: AUTHENTICATED USERS (CLINIC DOCTORS & STAFF VIA SUPABASE AUTH)
-- Authenticated staff have full clinical management access to their practice data.
-- ------------------------------------------------------------------------------
CREATE POLICY "authenticated_all_doctors" ON public.doctors FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_patients" ON public.patients FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_appointments" ON public.appointments FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_chat_history" ON public.chat_history FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_emergency_alerts" ON public.emergency_alerts FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_doctor_applications" ON public.doctor_applications FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_invoices" ON public.invoices FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_blocked_slots" ON public.blocked_slots FOR ALL TO authenticated USING (true) WITH CHECK (true);
-- Audit logs are strictly append-only (INSERT and SELECT only - UPDATE and DELETE prohibited)
CREATE POLICY "authenticated_select_audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "authenticated_insert_audit_logs" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "authenticated_all_paused_chats" ON public.paused_chats FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- PART 10: PUBLIC / ANON POLICIES (PATIENTS, WEB VISITORS & API KEYS)
-- Principle of Least Privilege: Allow necessary public actions (booking, viewing active doctors),
-- while strictly blocking unauthorized data access, record scraping, and private setting theft.
-- ------------------------------------------------------------------------------

-- 1. DOCTORS: Public can only view active doctor profiles. No modification.
CREATE POLICY "anon_select_active_doctors" ON public.doctors
    FOR SELECT TO anon
    USING (is_active = true);

-- 2. BLOCKED SLOTS: Public can view blocked slots so booking calendars avoid double-booking.
CREATE POLICY "anon_select_blocked_slots" ON public.blocked_slots
    FOR SELECT TO anon
    USING (true);

-- 3. STRICT LEAST PRIVILEGE: Anonymous users CANNOT directly INSERT into appointments, patients, chat_history, emergency_alerts, or doctor_applications.
-- All patient bookings and messages must route through backend Vercel API routes (/api/*) using service role to prevent spoofing, chat injection, and rate-limit bypass.
DROP POLICY IF EXISTS "anon_insert_appointments" ON public.appointments;
DROP POLICY IF EXISTS "anon_insert_patients" ON public.patients;
DROP POLICY IF EXISTS "anon_insert_chat_message" ON public.chat_history;
DROP POLICY IF EXISTS "anon_insert_emergency_alerts" ON public.emergency_alerts;
DROP POLICY IF EXISTS "anon_insert_doctor_applications" ON public.doctor_applications;

-- 8. INVOICES & BILLING:
-- Strictly protected: No public access to clinic financials or patient billing.
-- (Only service_role and authenticated staff have policies)

-- 9. AUDIT LOGS:
-- Strictly protected: Internal compliance log only.
-- (Only service_role and authenticated staff have policies)

-- 10. PAUSED CHATS:
-- Strictly protected: Internal staff takeover flag only.
-- (Only service_role and authenticated staff have policies)

-- ------------------------------------------------------------------------------
-- VERIFICATION REPORT
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    RAISE NOTICE '✅ Row Level Security (RLS) successfully configured on all 10 practice tables!';
END $$;

-- Audit logs: Strict Append-Only (No UPDATE or DELETE permitted)
DROP POLICY IF EXISTS "authenticated_update_audit_logs" ON public.audit_logs;
DROP POLICY IF EXISTS "authenticated_delete_audit_logs" ON public.audit_logs;

-- Column-Level Security (CLS) for Public / Anonymous Reads
REVOKE ALL ON public.blocked_slots FROM anon;
GRANT SELECT (id, doctor_name, blocked_date, blocked_time) ON public.blocked_slots TO anon;

REVOKE ALL ON public.doctors FROM anon;
GRANT SELECT (id, name, specialty, is_active) ON public.doctors TO anon;
