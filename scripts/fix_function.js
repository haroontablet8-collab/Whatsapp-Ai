const { Client } = require('pg');

async function fixFunction() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString && !process.env.PGPASSWORD) {
    console.error('DATABASE_URL or PGPASSWORD environment variable required.');
    process.exit(1);
  }

  const client = new Client({
    connectionString: connectionString || undefined,
    host: process.env.PGHOST || 'aws-1-eu-central-1.pooler.supabase.com',
    port: parseInt(process.env.PGPORT || '5432', 10),
    user: process.env.PGUSER || 'postgres.xnmxengybpwgyqyxhumt',
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE || 'postgres',
    ssl: { rejectUnauthorized: process.env.NODE_ENV === 'production' }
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
        p_service TEXT DEFAULT 'Consultation'
    )
    RETURNS JSONB
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
        v_slot_exists BOOLEAN;
        v_slot_blocked BOOLEAN;
        v_patient_id UUID;
        v_fee NUMERIC;
        v_net_amount NUMERIC;
        v_appointment_id UUID;
        v_booking_ref TEXT;
        v_doctor_name TEXT;
    BEGIN
        SELECT name INTO v_doctor_name FROM public.doctors WHERE id = p_doctor_id;

        SELECT EXISTS (
            SELECT 1 FROM public.appointments
            WHERE doctor_id = p_doctor_id
              AND appointment_date = p_appointment_date
              AND appointment_time = p_appointment_time
              AND status IN ('confirmed', 'pending', 'checked-in')
        ) INTO v_slot_exists;

        IF v_slot_exists THEN
            RETURN jsonb_build_object('success', false, 'error', 'This slot is already booked');
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.slot_holds
            WHERE doctor_id = p_doctor_id
              AND appointment_date = p_appointment_date
              AND appointment_time = p_appointment_time
              AND (is_blocked = true OR expires_at > now())
        ) INTO v_slot_blocked;

        IF v_slot_blocked THEN
            RETURN jsonb_build_object('success', false, 'error', 'This slot is currently blocked or on hold');
        END IF;

        SELECT id INTO v_patient_id FROM public.patients WHERE phone = p_patient_phone;
        IF v_patient_id IS NULL THEN
            INSERT INTO public.patients (clinic_id, full_name, phone, created_at, updated_at)
            VALUES (p_clinic_id, p_patient_name, p_patient_phone, now(), now())
            RETURNING id INTO v_patient_id;
        END IF;

        SELECT consultation_fee INTO v_fee FROM public.doctors WHERE id = p_doctor_id;
        IF v_fee IS NULL THEN
            v_fee := 2500;
        END IF;

        v_net_amount := GREATEST(0, v_fee - COALESCE(p_discount_applied, 0));
        v_booking_ref := 'CC-' || to_char(now(), 'YYMMDD') || '-' || upper(substring(md5(random()::text) from 1 for 4));

        INSERT INTO public.appointments (
            clinic_id,
            doctor_id,
            patient_id,
            appointment_date,
            appointment_time,
            fee_amount,
            discount_applied,
            net_amount,
            booking_ref,
            service,
            status,
            channel,
            created_at,
            updated_at
        )
        VALUES (
            p_clinic_id,
            p_doctor_id,
            v_patient_id,
            p_appointment_date,
            p_appointment_time,
            v_fee,
            COALESCE(p_discount_applied, 0),
            v_net_amount,
            v_booking_ref,
            COALESCE(p_service, 'Consultation'),
            'confirmed',
            COALESCE(p_channel, 'web'),
            now(),
            now()
        )
        RETURNING id INTO v_appointment_id;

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

    -- Strictly restrict execution to backend service_role; revoke from anon and authenticated
    REVOKE EXECUTE ON FUNCTION public.fn_book_appointment FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.fn_book_appointment TO service_role, postgres;
  `);

  console.log('fn_book_appointment updated to SECURITY DEFINER and revoked from client roles.');
  await client.end();
}

if (require.main === module) {
  fixFunction().catch(console.error);
}

module.exports = { fixFunction };
