-- ==============================================================================
-- PROF. DR. SAQIB BAJWA - CLINICAL DATABASE SETUP
-- Compatible with any PostgreSQL / Supabase project (Free Tier or Paid)
-- ==============================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. DOCTORS DIRECTORY TABLE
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

-- 3. PATIENTS TABLE
CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone TEXT UNIQUE NOT NULL,
    full_name TEXT,
    preferred_language TEXT DEFAULT 'english',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW()
);

-- 4. APPOINTMENTS TABLE
CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    doctor_id UUID REFERENCES doctors(id),
    doctor_name TEXT NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
  booking_ref TEXT UNIQUE,
    triage_status TEXT DEFAULT 'standard' CHECK (triage_status IN ('standard', 'urgent_review')),
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'attended', 'cancelled')),
    channel TEXT DEFAULT 'whatsapp',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. CHAT HISTORY (WhatsApp AI Multi-Turn Memory)
CREATE TABLE IF NOT EXISTS public.chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. EMERGENCY & TRIAGE ALERTS TABLE
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT,
    message_snippet TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT DEFAULT 'active_alert' CHECK (status IN ('active_alert', 'attended_by_staff')),
    staff_notes TEXT,
    doctor_id UUID REFERENCES doctors(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    attended_at TIMESTAMPTZ
);

-- 7. DOCTOR ONBOARDING APPLICATIONS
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

-- 8. BILLING & INVOICES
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

-- 9. BLOCKED TIME SLOTS
CREATE TABLE IF NOT EXISTS public.blocked_slots (
    id TEXT PRIMARY KEY,
    doctor_name TEXT NOT NULL,
    blocked_date DATE NOT NULL,
    blocked_time TEXT DEFAULT 'FULL_DAY',
    reason TEXT DEFAULT 'Unavailable',
    created_by TEXT DEFAULT 'admin',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. AUDIT LOGS (Security & Compliance)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    actor_username TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. PAUSED CHATS (Staff Manual Takeover)
CREATE TABLE IF NOT EXISTS public.paused_chats (
    patient_phone TEXT PRIMARY KEY,
    paused_by TEXT DEFAULT 'admin',
    paused_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- PERFORMANCE INDEXES (Optimized for 30k+ patients/month)
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_appointments_date ON public.appointments(appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON public.appointments(doctor_name);
CREATE INDEX IF NOT EXISTS idx_appointments_phone ON public.appointments(patient_phone);
CREATE INDEX IF NOT EXISTS idx_chat_phone ON public.chat_history(patient_phone);
CREATE INDEX IF NOT EXISTS idx_chat_created ON public.chat_history(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON public.patients(phone);

-- ==============================================================================
-- REALTIME SUBSCRIPTIONS
-- ==============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_alerts;

-- ==============================================================================
-- SEED INITIAL DOCTOR DIRECTORY
-- ==============================================================================
INSERT INTO public.doctors (name, specialty, department, hospital, qualifications, phone, timings)
VALUES
('Prof. Dr. Saqib Bajwa', 'Psychiatry & Mental Health', 'Psychiatry', 'Professor & Head of Unit C, PIMH Lahore', 'MBBS, FCPS (Psychiatry), Fellow JSPN (Japan)', '03215058505', '7:00 PM – 9:00 PM Daily'),
('Dr. M. Ayub Naich', 'Gastroenterology & Hepatology', 'Gastroenterology', 'Head of Dept, FJMU / Sir Ganga Ram Hospital Lahore', 'MBBS, MD Gastroenterology', '03338688824', '7:00 PM – 9:00 PM Daily'),
('Dr. Safia Ashraf', 'Diagnostic Radiology & Ultrasounds', 'Radiology', 'Assistant Professor, LGH / PGMI / AMC Lahore', 'MBBS, FCPS, CHPE', '03078757137', '7:00 PM – 9:00 PM Daily'),
('Dr. Rashid Mehmood', 'General & Laparoscopic Surgery', 'Surgery', 'Associate Professor / Senior Surgeon Lahore (14+ Years Experience)', 'MBBS, FCPS (Surgery)', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Amina Inayat', 'Gynaecology & Gynae Oncology', 'Gynaecology', 'King Edward Medical University (KEMU) Lahore', 'MBBS, MS (Obstetrics & Gynaecology), Fellow Gynae Oncology', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Suleman Amin', 'Cardiology & Diabetes', 'Cardiology', 'Punjab Institute of Cardiology (PIC) Lahore', 'MBBS, Dipcard MPH', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Arooj Anam', 'Gynaecology & Diagnostic Ultrasounds', 'Gynaecology', 'Assistant Professor, LGH / PGMI Lahore', 'MBBS, FCPS', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Iqra Shakoor', 'Psychiatry & Psychological Counseling', 'Psychiatry', 'Senior Registrar, Punjab Institute of Mental Health (PIMH) Lahore', 'MBBS, FCPS (Psychiatry)', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Ahmed', 'Skin / Dermatology & Aesthetic Medicine', 'Dermatology', 'Haroon Clinic Lahore', 'MBBS, Dip Dermatology', '03269956659', '7:00 PM – 9:00 PM Daily')
ON CONFLICT DO NOTHING;

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) - HIPAA & CLINICAL DATA PROTECTION
-- ==============================================================================
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paused_chats ENABLE ROW LEVEL SECURITY;

-- 1. Service Role full access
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

-- 2. Authenticated Staff full practice management access
CREATE POLICY "authenticated_all_doctors" ON public.doctors FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_patients" ON public.patients FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_appointments" ON public.appointments FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_chat_history" ON public.chat_history FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_emergency_alerts" ON public.emergency_alerts FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_doctor_applications" ON public.doctor_applications FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_invoices" ON public.invoices FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_all_blocked_slots" ON public.blocked_slots FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_select_audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "authenticated_insert_audit_logs" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "authenticated_all_paused_chats" ON public.paused_chats FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 3. Anonymous Public Access (Strict Least Privilege - Read-Only for Public Doctor Profiles & Blocked Times)
CREATE POLICY "anon_select_active_doctors" ON public.doctors FOR SELECT TO anon USING (is_active = true);
CREATE POLICY "anon_select_blocked_slots" ON public.blocked_slots FOR SELECT TO anon USING (true);

-- Anonymous users CANNOT directly INSERT into appointments, patients, chat_history, emergency_alerts, or doctor_applications.
-- All client inserts must route through backend Vercel API (/api/*) authenticated via service role to enforce rate limiting, verification, and slot locks.
DROP POLICY IF EXISTS "anon_insert_appointments" ON public.appointments;
DROP POLICY IF EXISTS "anon_insert_patients" ON public.patients;
DROP POLICY IF EXISTS "anon_insert_chat_message" ON public.chat_history;
DROP POLICY IF EXISTS "anon_insert_emergency_alerts" ON public.emergency_alerts;
DROP POLICY IF EXISTS "anon_insert_doctor_applications" ON public.doctor_applications;

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_appointment_slot ON public.appointments (appointment_date, appointment_time, COALESCE(doctor_name, 'Prof. Dr. Saqib Bajwa')) WHERE status != 'cancelled';

-- Column-Level Security (CLS) for Public / Anonymous Reads
REVOKE ALL ON public.blocked_slots FROM anon;
GRANT SELECT (id, doctor_name, blocked_date, blocked_time) ON public.blocked_slots TO anon;

REVOKE ALL ON public.doctors FROM anon;
GRANT SELECT (id, name, specialty, is_active) ON public.doctors TO anon;

-- 8. SYSTEM STORES TABLE (AI Guardrails, System AI Prompts, System Configurations)
CREATE TABLE IF NOT EXISTS public.system_stores (
    key TEXT PRIMARY KEY,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.system_stores ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_all_system_stores" ON public.system_stores FOR ALL TO service_role USING (true) WITH CHECK (true);

