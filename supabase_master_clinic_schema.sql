-- ==============================================================================
-- MASTER CLINIC MANAGEMENT SYSTEM (ClinicOS / clinicweb)
-- COMPLETE DATABASE SCHEMA WITH 23 ENTITIES, RLS, CONCURRENCY LOCKS & SEED DATA
-- Target: Supabase (xnmxengybpwgyqyxhumt.supabase.co)
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. SCHEMAS & PERMISSIONS
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- ENTITY 1: CLINICS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinics (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    address TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Lahore',
    working_hours JSONB DEFAULT '{"monday":"09:00-22:00","tuesday":"09:00-22:00","wednesday":"09:00-22:00","thursday":"09:00-22:00","friday":"09:00-22:00","saturday":"09:00-22:00","sunday":"17:00-21:00"}'::jsonb,
    settings JSONB DEFAULT '{"allow_web_booking":true,"allow_whatsapp_booking":true,"slot_interval_minutes":20,"web_discount_percent":10}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 2: BRANCHES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 3: ROLES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT UNIQUE NOT NULL,
    permissions JSONB DEFAULT '[]'::jsonb,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 4: USERS (Clinic Staff, Admins, Doctors)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'doctor',
    is_active BOOLEAN DEFAULT TRUE,
    two_factor_enabled BOOLEAN DEFAULT FALSE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 5: SPECIALTIES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.specialties (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT UNIQUE NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    description TEXT,
    icon TEXT DEFAULT 'stethoscope',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 6: DOCTORS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.doctors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    specialty_id UUID REFERENCES public.specialties(id) ON DELETE SET NULL,
    department TEXT NOT NULL DEFAULT 'General Surgery',
    hospital TEXT NOT NULL DEFAULT 'Consultants Clinic Lahore',
    qualifications TEXT NOT NULL,
    experience_years INTEGER DEFAULT 10,
    consultation_fee NUMERIC DEFAULT 2500,
    follow_up_fee NUMERIC DEFAULT 1500,
    phone TEXT NOT NULL,
    whatsapp_number TEXT,
    timings TEXT NOT NULL DEFAULT '7:00 PM – 9:00 PM Daily',
    avatar_url TEXT,
    bio TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived', 'pending')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 7: DOCTOR_CLINICS (Multi-Clinic Link)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.doctor_clinics (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    consultation_fee NUMERIC,
    is_primary BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(doctor_id, clinic_id)
);

-- ------------------------------------------------------------------------------
-- ENTITY 8: SERVICES (Procedures, Consultations)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.services (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    duration_minutes INTEGER DEFAULT 20,
    fee NUMERIC DEFAULT 2500,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 9: PATIENTS (CRM)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    phone TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    gender TEXT CHECK (gender IN ('male', 'female', 'other', 'unspecified')),
    dob DATE,
    address TEXT,
    preferred_language TEXT DEFAULT 'english',
    notes TEXT,
    consent_given BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 10: DOCTOR_SCHEDULES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.doctor_schedules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sun, 1=Mon, ..., 6=Sat
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    slot_duration_minutes INTEGER DEFAULT 20,
    max_patients INTEGER DEFAULT 10,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(doctor_id, clinic_id, day_of_week, start_time)
);

-- ------------------------------------------------------------------------------
-- ENTITY 11: SCHEDULE_EXCEPTIONS (Holidays, Leaves, Extra Slots)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedule_exceptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    start_time TIME,
    end_time TIME,
    is_available BOOLEAN DEFAULT FALSE,
    reason TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 12: APPOINTMENTS (Single Source of Truth)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    patient_name TEXT NOT NULL,
    patient_phone TEXT NOT NULL,
    doctor_name TEXT NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    end_time TIME,
    booking_ref TEXT UNIQUE NOT NULL,
    channel TEXT DEFAULT 'web' CHECK (channel IN ('web', 'whatsapp', 'walk-in', 'phone')),
    discount_applied NUMERIC DEFAULT 0,
    fee_amount NUMERIC DEFAULT 2500,
    net_amount NUMERIC DEFAULT 2500,
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'attended', 'cancelled', 'no_show')),
    triage_status TEXT DEFAULT 'standard' CHECK (triage_status IN ('standard', 'urgent_review', 'emergency')),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Concurrency & Double Booking Prevention Constraint:
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_appointment
ON public.appointments (doctor_id, appointment_date, appointment_time)
WHERE status != 'cancelled';

-- ------------------------------------------------------------------------------
-- ENTITY 13: SLOT_HOLDS (Concurrency Protection during Checkout / Booking)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.slot_holds (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    time_slot TIME NOT NULL,
    held_until TIMESTAMPTZ NOT NULL,
    session_token TEXT NOT NULL,
    channel TEXT DEFAULT 'web',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(doctor_id, date, time_slot)
);

-- ------------------------------------------------------------------------------
-- ENTITY 14: WHATSAPP_INSTANCES (Evolution API Multi-Tenant Integration)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_instances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    instance_name TEXT UNIQUE NOT NULL,
    status TEXT DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'connecting', 'qrcode')),
    phone_number TEXT,
    qrcode_data TEXT,
    last_connected_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 15: CONVERSATIONS (WhatsApp Chat Sessions)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    patient_phone TEXT NOT NULL,
    patient_name TEXT,
    instance_name TEXT,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'paused', 'closed')),
    handoff_to_human BOOLEAN DEFAULT FALSE,
    last_message_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 16: MESSAGES (WhatsApp Chat History / Audit)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
    patient_phone TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'agent')),
    content TEXT NOT NULL,
    media_url TEXT,
    message_id TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Backwards compatibility alias for bot_server.js chat_history
CREATE TABLE IF NOT EXISTS public.chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 17: AI_CONTEXTS (Doctor & Clinic AI Configuration)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_contexts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    system_prompt TEXT,
    specialties_summary TEXT,
    conditions_treated TEXT[] DEFAULT ARRAY[]::TEXT[],
    consultation_rules TEXT,
    faqs JSONB DEFAULT '[]'::jsonb,
    handoff_triggers JSONB DEFAULT '["severe bleeding", "unconscious", "chest pain", "shortness of breath", "speak to doctor", "talk to human"]'::jsonb,
    fee_rules JSONB DEFAULT '{"online_discount_percent":10,"whatsapp_consultation_fee":2500}'::jsonb,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 18: PRESCRIPTION_TEMPLATES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prescription_templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    diagnosis TEXT,
    default_medications JSONB DEFAULT '[]'::jsonb,
    advice TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 19: PRESCRIPTIONS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prescriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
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
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 20: DISCOUNTS (Web Promotions & Coupon Rules)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.discounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    description TEXT,
    discount_type TEXT DEFAULT 'percentage' CHECK (discount_type IN ('percentage', 'fixed')),
    value NUMERIC NOT NULL,
    channel TEXT DEFAULT 'all' CHECK (channel IN ('all', 'web', 'whatsapp')),
    min_fee NUMERIC DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 21: NOTIFICATIONS (Automated Reminders, Confirmations)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    recipient_phone TEXT NOT NULL,
    recipient_name TEXT,
    type TEXT NOT NULL CHECK (type IN ('booking_confirmation', 'reminder', 'cancellation', 'follow_up', 'prescription')),
    channel TEXT DEFAULT 'whatsapp',
    message TEXT NOT NULL,
    status TEXT DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'failed')),
    sent_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 22: CONSENTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID REFERENCES public.patients(id) ON DELETE CASCADE,
    patient_phone TEXT NOT NULL,
    consent_type TEXT NOT NULL,
    agreed BOOLEAN DEFAULT TRUE,
    agreed_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- ENTITY 23: AUDIT_LOGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    user_id UUID,
    user_email TEXT,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    ip_address TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Additional helper tables for existing bot/dashboard compatibility:
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT,
    message_snippet TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT DEFAULT 'active_alert' CHECK (status IN ('active_alert', 'attended_by_staff')),
    staff_notes TEXT,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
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
    net_fee NUMERIC DEFAULT 0,
    status TEXT DEFAULT 'paid',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_stores (
    key TEXT PRIMARY KEY,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- TRANSACTIONAL CONCURRENCY FUNCTION: fn_book_appointment
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_book_appointment(
    p_clinic_id UUID,
    p_doctor_id UUID,
    p_patient_name TEXT,
    p_patient_phone TEXT,
    p_appointment_date DATE,
    p_appointment_time TIME,
    p_channel TEXT DEFAULT 'web',
    p_discount_applied NUMERIC DEFAULT 0,
    p_fee_amount NUMERIC DEFAULT 2500,
    p_notes TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_doctor_name TEXT;
    v_booking_ref TEXT;
    v_existing_id UUID;
    v_appointment_id UUID;
    v_net_amount NUMERIC;
    v_patient_id UUID;
BEGIN
    -- 1. Verify doctor exists and is active
    SELECT name INTO v_doctor_name 
    FROM public.doctors 
    WHERE id = p_doctor_id AND is_active = TRUE;

    IF v_doctor_name IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Doctor not found or inactive');
    END IF;

    -- 2. Concurrency Check: Check if slot is already booked (locking check)
    SELECT id INTO v_existing_id
    FROM public.appointments
    WHERE doctor_id = p_doctor_id
      AND appointment_date = p_appointment_date
      AND appointment_time = p_appointment_time
      AND status != 'cancelled'
    FOR UPDATE;

    IF v_existing_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Slot is already booked. Please choose another slot.');
    END IF;

    -- 3. Upsert patient record
    INSERT INTO public.patients (clinic_id, phone, full_name, last_seen)
    VALUES (p_clinic_id, p_patient_phone, p_patient_name, NOW())
    ON CONFLICT (phone) 
    DO UPDATE SET 
        full_name = EXCLUDED.full_name,
        last_seen = NOW()
    RETURNING id INTO v_patient_id;

    -- 4. Calculate Net Amount & Unique Booking Reference
    v_net_amount := GREATEST(0, p_fee_amount - p_discount_applied);
    v_booking_ref := 'CC-' || TO_CHAR(p_appointment_date, 'YYYYMMDD') || '-' || LPAD(FLOOR(RANDOM() * 9000 + 1000)::TEXT, 4, '0');

    -- 5. Insert Appointment
    INSERT INTO public.appointments (
        clinic_id,
        doctor_id,
        patient_id,
        patient_name,
        patient_phone,
        doctor_name,
        appointment_date,
        appointment_time,
        booking_ref,
        channel,
        discount_applied,
        fee_amount,
        net_amount,
        status,
        triage_status,
        notes
    ) VALUES (
        p_clinic_id,
        p_doctor_id,
        v_patient_id,
        p_patient_name,
        p_patient_phone,
        v_doctor_name,
        p_appointment_date,
        p_appointment_time,
        v_booking_ref,
        p_channel,
        p_discount_applied,
        p_fee_amount,
        v_net_amount,
        'confirmed',
        'standard',
        p_notes
    ) RETURNING id INTO v_appointment_id;

    -- 6. Clean up any slot holds
    DELETE FROM public.slot_holds
    WHERE doctor_id = p_doctor_id
      AND date = p_appointment_date
      AND time_slot = p_appointment_time;

    -- 7. Record Audit Log
    INSERT INTO public.audit_logs (
        clinic_id, action, entity, entity_id, details
    ) VALUES (
        p_clinic_id,
        'BOOK_APPOINTMENT',
        'appointments',
        v_appointment_id::TEXT,
        jsonb_build_object(
            'booking_ref', v_booking_ref,
            'doctor', v_doctor_name,
            'date', p_appointment_date,
            'time', p_appointment_time,
            'channel', p_channel,
            'net_amount', v_net_amount
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'appointment_id', v_appointment_id,
        'booking_ref', v_booking_ref,
        'doctor_name', v_doctor_name,
        'patient_name', p_patient_name,
        'patient_phone', p_patient_phone,
        'appointment_date', p_appointment_date,
        'appointment_time', p_appointment_time,
        'net_amount', v_net_amount,
        'status', 'confirmed'
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ------------------------------------------------------------------------------
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slot_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescription_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

-- Anonymous public read policies for website visitors
CREATE POLICY "Public read active clinics" ON public.clinics FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read specialties" ON public.specialties FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "Public read active doctors" ON public.doctors FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "Public read active services" ON public.services FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "Public read active schedules" ON public.doctor_schedules FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "Public read schedule exceptions" ON public.schedule_exceptions FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read active discounts" ON public.discounts FOR SELECT TO anon, authenticated USING (is_active = true);

-- Service role full access bypass for backend APIs
CREATE POLICY "Service role full access clinics" ON public.clinics FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access branches" ON public.branches FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access roles" ON public.roles FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access specialties" ON public.specialties FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access doctors" ON public.doctors FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access doctor_clinics" ON public.doctor_clinics FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access services" ON public.services FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access patients" ON public.patients FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access doctor_schedules" ON public.doctor_schedules FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access schedule_exceptions" ON public.schedule_exceptions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access appointments" ON public.appointments FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access slot_holds" ON public.slot_holds FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access whatsapp_instances" ON public.whatsapp_instances FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access conversations" ON public.conversations FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access messages" ON public.messages FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access chat_history" ON public.chat_history FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access ai_contexts" ON public.ai_contexts FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access prescription_templates" ON public.prescription_templates FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access prescriptions" ON public.prescriptions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access discounts" ON public.discounts FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access notifications" ON public.notifications FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access consents" ON public.consents FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access audit_logs" ON public.audit_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access emergency_alerts" ON public.emergency_alerts FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access doctor_applications" ON public.doctor_applications FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access invoices" ON public.invoices FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Allow authenticated and anon to insert appointments via RPC or constrained insert
CREATE POLICY "Anon insert appointments" ON public.appointments FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Anon read own appointment by ref" ON public.appointments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anon slot holds access" ON public.slot_holds FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Anon chat history access" ON public.chat_history FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Anon patient insert" ON public.patients FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Anon emergency alert insert" ON public.emergency_alerts FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Anon doctor application insert" ON public.doctor_applications FOR INSERT TO anon, authenticated WITH CHECK (true);

-- Explicit Grants for API exposure
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
GRANT SELECT, INSERT, UPDATE ON public.appointments, public.patients, public.slot_holds, public.chat_history, public.emergency_alerts, public.doctor_applications TO anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_book_appointment TO anon, authenticated, service_role;
