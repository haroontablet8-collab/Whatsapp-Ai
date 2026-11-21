const { Client } = require('pg');

async function fixFunction() {
  const client = new Client({
    host: 'aws-1-eu-central-1.pooler.supabase.com',
    port: 5432,
    user: 'postgres.xnmxengybpwgyqyxhumt',
    password: '8AVQqDXm0lmROKAv',
    database: 'postgres',
    ssl: { rejectUnauthorized: false }
  });

  await client.connect();

  await client.query(`
    -- Update fn_book_appointment to SECURITY DEFINER with fixed search_path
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
    SECURITY DEFINER
    SET search_path = public, pg_temp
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

    GRANT EXECUTE ON FUNCTION public.fn_book_appointment TO anon, authenticated, service_role;
  `);

  console.log('fn_book_appointment updated to SECURITY DEFINER with safe search_path.');
  await client.end();
}

fixFunction().catch(console.error);
