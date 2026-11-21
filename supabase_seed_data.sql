-- ==============================================================================
-- MASTER CLINIC SEED DATA
-- Default Clinic, Roles, Users, Specialties, Doctors, Schedules, Discounts & AI Context
-- ==============================================================================

DO $$
DECLARE
    v_clinic_id UUID;
    v_surgery_spec_id UUID;
    v_gastro_spec_id UUID;
    v_cardio_spec_id UUID;
    v_gynae_spec_id UUID;
    v_peds_spec_id UUID;
    
    v_dr_saqib_id UUID;
    v_dr_ayesha_id UUID;
    v_dr_tariq_id UUID;
    v_dr_usman_id UUID;
    v_dr_fatima_id UUID;

    v_admin_user_id UUID;
    v_dr_user_id UUID;
BEGIN
    -- 1. SEED CLINIC
    INSERT INTO public.clinics (
        name, slug, phone, email, address, city, working_hours, settings
    ) VALUES (
        'Consultants Clinic Lahore',
        'consultants-clinic',
        '0321 042 0707',
        'consultantsclinicinfo@gmail.com',
        'Main Canal Road, Union Living, Lahore',
        'Lahore',
        '{"monday":"09:00-22:00","tuesday":"09:00-22:00","wednesday":"09:00-22:00","thursday":"09:00-22:00","friday":"09:00-22:00","saturday":"09:00-22:00","sunday":"17:00-21:00"}'::jsonb,
        '{"allow_web_booking":true,"allow_whatsapp_booking":true,"slot_interval_minutes":20,"web_discount_percent":10}'::jsonb
    ) ON CONFLICT (slug) DO UPDATE SET 
        name = EXCLUDED.name,
        phone = EXCLUDED.phone
    RETURNING id INTO v_clinic_id;

    -- 2. SEED ROLES
    INSERT INTO public.roles (name, permissions, description)
    VALUES 
    ('superadmin', '["*"]'::jsonb, 'Super Administrator with full multi-clinic access'),
    ('clinic_admin', '["manage_appointments","manage_schedules","manage_staff","view_reports"]'::jsonb, 'Clinic Administrator'),
    ('doctor', '["view_schedule","manage_own_patients","create_prescriptions","connect_whatsapp","edit_ai_context"]'::jsonb, 'Licensed Consultant Doctor'),
    ('receptionist', '["create_appointments","checkin_patients","view_schedules"]'::jsonb, 'Front-Desk Clinic Receptionist'),
    ('patient', '["view_own_appointments","book_online"]'::jsonb, 'Clinic Patient')
    ON CONFLICT (name) DO NOTHING;

    -- 3. SEED DEFAULT USERS (Superadmin & Doctors)
    -- Default password hash corresponds to 'ClinicAdmin2026!' or bcrypt hash
    INSERT INTO public.users (clinic_id, email, password_hash, full_name, phone, role)
    VALUES (
        v_clinic_id,
        'admin@consultantsclinic.pk',
        '$2b$10$w9fQW3k5eXoQvYnZ3G2C7eG7qM7uP8K.9oGz7m.2Lh9s6aJ3wE9.a',
        'Clinic Super Admin',
        '03210420707',
        'superadmin'
    ) ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
    RETURNING id INTO v_admin_user_id;

    -- 4. SEED SPECIALTIES
    INSERT INTO public.specialties (name, slug, description, icon)
    VALUES 
    ('General & Laparoscopic Surgery', 'general-surgery', 'Minimally invasive laparoscopic, gallbladder, hernia & abdominal surgery', 'scissors')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_surgery_spec_id;

    INSERT INTO public.specialties (name, slug, description, icon)
    VALUES 
    ('Gastroenterology & Hepatology', 'gastroenterology', 'Digestive health, liver disorders, endoscopy & colonoscopy', 'activity')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_gastro_spec_id;

    INSERT INTO public.specialties (name, slug, description, icon)
    VALUES 
    ('Cardiology', 'cardiology', 'Heart health, ECG, hypertension, arrhythmias & coronary care', 'heart')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_cardio_spec_id;

    INSERT INTO public.specialties (name, slug, description, icon)
    VALUES 
    ('Obstetrics & Gynaecology', 'gynaecology', 'Maternal care, antenatal screening, women health & reproductive medicine', 'user-check')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_gynae_spec_id;

    INSERT INTO public.specialties (name, slug, description, icon)
    VALUES 
    ('Pediatrics & Child Health', 'pediatrics', 'Newborn care, vaccinations, pediatric infectious diseases & growth', 'smile')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_peds_spec_id;

    -- 5. SEED DOCTORS
    INSERT INTO public.doctors (
        clinic_id, name, specialty, specialty_id, department, hospital, qualifications, experience_years, consultation_fee, follow_up_fee, phone, whatsapp_number, timings, status, bio
    ) VALUES (
        v_clinic_id,
        'Prof. Dr. Saqib Bajwa',
        'General & Laparoscopic Surgery',
        v_surgery_spec_id,
        'Surgery & Minimally Invasive Procedures',
        'Consultants Clinic Lahore',
        'MBBS, FCPS (Surgery), FACS, Senior Professor of Surgery',
        25,
        3000,
        2000,
        '0321 042 0707',
        '923210420707',
        '7:00 PM – 9:00 PM (Mon – Sat)',
        'active',
        'Renowned Professor and Senior Consultant Laparoscopic & General Surgeon with over 25 years of surgical excellence in complex abdominal, laparoscopic, and hernia procedures.'
    ) RETURNING id INTO v_dr_saqib_id;

    INSERT INTO public.doctors (
        clinic_id, name, specialty, specialty_id, department, hospital, qualifications, experience_years, consultation_fee, follow_up_fee, phone, whatsapp_number, timings, status, bio
    ) VALUES (
        v_clinic_id,
        'Dr. Ayesha Khan',
        'Obstetrics & Gynaecology',
        v_gynae_spec_id,
        'Women Health & Maternity',
        'Consultants Clinic Lahore',
        'MBBS, FCPS (Gynae/Obs), MRCOG (UK)',
        14,
        2500,
        1500,
        '0321 042 0707',
        '923210420707',
        '5:00 PM – 7:00 PM (Mon – Fri)',
        'active',
        'Senior Consultant Gynaecologist specialized in high-risk pregnancy care, infertility assessments, and minimally invasive gynecological care.'
    ) RETURNING id INTO v_dr_ayesha_id;

    INSERT INTO public.doctors (
        clinic_id, name, specialty, specialty_id, department, hospital, qualifications, experience_years, consultation_fee, follow_up_fee, phone, whatsapp_number, timings, status, bio
    ) VALUES (
        v_clinic_id,
        'Dr. Tariq Mahmood',
        'Cardiology',
        v_cardio_spec_id,
        'Cardiovascular Medicine',
        'Consultants Clinic Lahore',
        'MBBS, FCPS (Cardiology), Dip. Card',
        18,
        3000,
        2000,
        '0321 042 0707',
        '923210420707',
        '6:00 PM – 8:30 PM (Mon – Sat)',
        'active',
        'Senior Cardiologist providing advanced cardiovascular risk evaluation, echocardiography, and hypertension management.'
    ) RETURNING id INTO v_dr_tariq_id;

    INSERT INTO public.doctors (
        clinic_id, name, specialty, specialty_id, department, hospital, qualifications, experience_years, consultation_fee, follow_up_fee, phone, whatsapp_number, timings, status, bio
    ) VALUES (
        v_clinic_id,
        'Dr. Usman Ali',
        'Gastroenterology & Hepatology',
        v_gastro_spec_id,
        'Digestive Diseases',
        'Consultants Clinic Lahore',
        'MBBS, FCPS (Gastroenterology)',
        12,
        2500,
        1500,
        '0321 042 0707',
        '923210420707',
        '4:00 PM – 6:30 PM (Mon – Fri)',
        'active',
        'Specialist in endoscopy, colonoscopy, GERD, hepatitis, and functional gastrointestinal disorders.'
    ) RETURNING id INTO v_dr_usman_id;

    INSERT INTO public.doctors (
        clinic_id, name, specialty, specialty_id, department, hospital, qualifications, experience_years, consultation_fee, follow_up_fee, phone, whatsapp_number, timings, status, bio
    ) VALUES (
        v_clinic_id,
        'Dr. Fatima Zahra',
        'Pediatrics & Child Health',
        v_peds_spec_id,
        'Pediatric Care',
        'Consultants Clinic Lahore',
        'MBBS, MCPS (Pediatrics), DCH',
        10,
        2000,
        1200,
        '0321 042 0707',
        '923210420707',
        '3:00 PM – 5:30 PM (Daily)',
        'active',
        'Dedicated Pediatrician caring for neonatal health, childhood development, childhood nutrition, and routine immunizations.'
    ) RETURNING id INTO v_dr_fatima_id;

    -- 6. SEED DOCTOR SCHEDULES (Days 1 to 6 = Mon to Sat)
    -- Prof. Dr. Saqib Bajwa: Mon-Sat 19:00 to 21:00
    FOR d IN 1..6 LOOP
        INSERT INTO public.doctor_schedules (
            doctor_id, clinic_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active
        ) VALUES (
            v_dr_saqib_id, v_clinic_id, d, '19:00:00', '21:00:00', 20, 6, TRUE
        ) ON CONFLICT (doctor_id, clinic_id, day_of_week, start_time) DO NOTHING;

        INSERT INTO public.doctor_schedules (
            doctor_id, clinic_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active
        ) VALUES (
            v_dr_ayesha_id, v_clinic_id, d, '17:00:00', '19:00:00', 20, 6, TRUE
        ) ON CONFLICT (doctor_id, clinic_id, day_of_week, start_time) DO NOTHING;

        INSERT INTO public.doctor_schedules (
            doctor_id, clinic_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active
        ) VALUES (
            v_dr_tariq_id, v_clinic_id, d, '18:00:00', '20:30:00', 25, 6, TRUE
        ) ON CONFLICT (doctor_id, clinic_id, day_of_week, start_time) DO NOTHING;
    END LOOP;

    -- 7. SEED ACTIVE DISCOUNTS
    INSERT INTO public.discounts (
        clinic_id, code, description, discount_type, value, channel, min_fee, is_active
    ) VALUES (
        v_clinic_id,
        'WEB10',
        '10% Instant Online Booking Discount',
        'percentage',
        10,
        'web',
        1000,
        TRUE
    );

    INSERT INTO public.discounts (
        clinic_id, code, description, discount_type, value, channel, min_fee, is_active
    ) VALUES (
        v_clinic_id,
        'FIRSTCARE',
        'Rs. 500 Welcome Discount for First-Time Consultations',
        'fixed',
        500,
        'all',
        2000,
        TRUE
    );

    -- 8. SEED AI CONTEXT FOR WHATSAPP AI RECEPTIONIST
    INSERT INTO public.ai_contexts (
        clinic_id, doctor_id, system_prompt, specialties_summary, conditions_treated, consultation_rules, faqs, handoff_triggers, fee_rules, is_active
    ) VALUES (
        v_clinic_id,
        v_dr_saqib_id,
        'You are the Official AI Medical Receptionist for Consultants Clinic Lahore and Prof. Dr. Saqib Bajwa. Your role is to provide clinic information, answer patient inquiries warmly and politely, assist with appointment scheduling, and transfer emergency or critical cases to human staff immediately. You MUST NEVER give prescriptions or diagnose illnesses. You must always use the Central Booking API to query available slots.',
        'General and Laparoscopic Surgery, Gallstones, Hernia Repair, Appendix, Gastrointestinal & Abdominal procedures',
        ARRAY['Gallstones', 'Inguinal Hernia', 'Umbilical Hernia', 'Appendicitis', 'Hemorrhoids / Piles', 'Anal Fissure & Fistula', 'Abdominal Pain', 'Thyroid Surgery', 'Lipoma / Sebaceous Cyst'],
        'Consultation fee is Rs. 3,000. Clinic OPD hours: Mon-Sat 7:00 PM to 9:00 PM. Prior appointment is recommended.',
        '[{"question":"Where is the clinic located?","answer":"Consultants Clinic is located on Main Canal Road, Union Living, Lahore."},{"question":"What are Prof. Dr. Saqib Bajwa clinic hours?","answer":"Prof. Dr. Saqib Bajwa is available Monday through Saturday from 7:00 PM to 9:00 PM."},{"question":"Is emergency care available?","answer":"For critical medical emergencies, severe chest pain, or trauma, please visit the nearest hospital emergency department immediately or call 0321 042 0707."}]'::jsonb,
        '["severe bleeding", "chest pain", "loss of consciousness", "difficulty breathing", "speak to human", "receptionist", "emergency", "pregnant labor"]'::jsonb,
        '{"online_discount_percent":10,"whatsapp_consultation_fee":3000,"follow_up_discount_percent":33}'::jsonb,
        TRUE
    );

    -- 9. SEED PRESCRIPTION TEMPLATES
    INSERT INTO public.prescription_templates (
        doctor_id, name, specialty, diagnosis, default_medications, advice
    ) VALUES (
        v_dr_saqib_id,
        'Post-Op Laparoscopic Cholecystectomy',
        'General & Laparoscopic Surgery',
        'Post-Op Status: Day 3 Laparoscopic Cholecystectomy (Recovery Phase)',
        '[{"name":"Tab. Augmentin 625mg","dosage":"1 tab","frequency":"TDS (Every 8 hours)","duration":"5 days","instructions":"After meals"},{"name":"Tab. Paracetamol 500mg","dosage":"2 tabs","frequency":"SOS / TDS (as needed for pain)","duration":"5 days","instructions":"After meals"},{"name":"Cap. Omeprazole 40mg","dosage":"1 cap","frequency":"OD (Once daily)","duration":"14 days","instructions":"Before breakfast"}]'::jsonb,
        'Keep umbilical port dry and clean. Avoid lifting weights exceeding 5kg for 3 weeks. Take light, low-fat soft diet. Follow up in clinic on Day 7 for suture inspection.'
    );

    INSERT INTO public.prescription_templates (
        doctor_id, name, specialty, diagnosis, default_medications, advice
    ) VALUES (
        v_dr_saqib_id,
        'GERD & Acid Peptic Disease',
        'Gastroenterology',
        'Gastroesophageal Reflux Disease (GERD) with Dyspepsia',
        '[{"name":"Cap. Dexlansoprazole 60mg","dosage":"1 cap","frequency":"OD","duration":"30 days","instructions":"Before breakfast"},{"name":"Syp. Gaviscon Double Action","dosage":"2 tsp","frequency":"TDS","duration":"14 days","instructions":"After meals and before bedtime"}]'::jsonb,
        'Elevate head of bed by 6 inches. Avoid spicy, citrus, coffee, and late night meals. Avoid lying down for 2 hours post meals.'
    );

END $$;
