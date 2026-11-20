-- ==============================================================================
-- CONSULTANTS CLINIC LAHORE - SUPABASE DATABASE SCHEMA
-- Specialized Medical Center • Main Canal Road, Lahore
-- ==============================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. DOCTORS DIRECTORY TABLE
CREATE TABLE IF NOT EXISTS doctors (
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
CREATE TABLE IF NOT EXISTS patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone TEXT UNIQUE NOT NULL,
    full_name TEXT,
    preferred_language TEXT DEFAULT 'english',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW()
);

-- 4. APPOINTMENTS TABLE
CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    doctor_id UUID REFERENCES doctors(id),
    doctor_name TEXT NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    triage_status TEXT DEFAULT 'standard' CHECK (triage_status IN ('standard', 'urgent_review')),
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'attended', 'cancelled')),
    channel TEXT DEFAULT 'whatsapp',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. EMERGENCY & CLINICAL TRIAGE ALERTS TABLE
CREATE TABLE IF NOT EXISTS emergency_alerts (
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

-- 6. CHAT HISTORY (MULTI-TURN AI CONVERSATION MEMORY)
CREATE TABLE IF NOT EXISTS chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. ENABLE REALTIME ON SENSITIVE TABLES FOR CLINIC DASHBOARD
ALTER PUBLICATION supabase_realtime ADD TABLE appointments;
ALTER PUBLICATION supabase_realtime ADD TABLE emergency_alerts;

-- 8. PRE-POPULATE (SEED) CONSULTANTS CLINIC LAHORE DOCTORS
INSERT INTO doctors (name, specialty, department, hospital, qualifications, phone, timings)
VALUES
('Dr. M. Ayub Naich', 'Gastroenterology & Hepatology', 'Gastroenterology', 'Head of Dept, FJMU / Sir Ganga Ram Hospital Lahore', 'MBBS, MD Gastroenterology', '03338688824', '7:00 PM – 9:00 PM Daily'),
('Prof. Dr. Saqib Bajwa', 'Psychiatry & Mental Health', 'Psychiatry', 'Professor & Head of Unit C, PIMH Lahore', 'MBBS, FCPS (Psychiatry), Fellow JSPN (Japan)', '03215058505', '7:00 PM – 9:00 PM Daily'),
('Dr. Safia Ashraf', 'Diagnostic Radiology & Ultrasounds', 'Radiology', 'Assistant Professor, LGH / PGMI / AMC Lahore', 'MBBS, FCPS, CHPE', '03078757137', '7:00 PM – 9:00 PM Daily'),
('Dr. Rashid Mehmood', 'General & Laparoscopic Surgery', 'Surgery', 'Consultants Clinic Lahore (14+ Years Experience)', 'MBBS, FCPS (Surgery)', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Amina Inayat', 'Gynaecology & Gynae Oncology', 'Gynaecology', 'King Edward Medical University (KEMU) Lahore', 'MBBS, MS (Obstetrics & Gynaecology), Fellow Gynae Oncology', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Suleman Amin', 'Cardiology & Diabetes', 'Cardiology', 'Punjab Institute of Cardiology (PIC) Lahore', 'MBBS, Dipcard MPH', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Arooj Anam', 'Gynaecology & Diagnostic Ultrasounds', 'Gynaecology', 'Assistant Professor, LGH / PGMI Lahore', 'MBBS, FCPS', '03210420707', '7:00 PM – 9:00 PM Daily'),
('Dr. Iqra Shakoor', 'Psychiatry & Psychological Counseling', 'Psychiatry', 'Senior Registrar, Punjab Institute of Mental Health (PIMH) Lahore', 'MBBS, FCPS (Psychiatry)', '03210420707', '7:00 PM – 9:00 PM Daily')
ON CONFLICT DO NOTHING;
