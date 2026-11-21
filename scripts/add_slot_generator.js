const { Client } = require('pg');

async function addSlotGenerator() {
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
    CREATE OR REPLACE FUNCTION public.fn_get_doctor_available_slots(
        p_doctor_id UUID,
        p_date DATE
    ) RETURNS JSONB
    LANGUAGE plpgsql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
        v_day_of_week INTEGER;
        v_schedule RECORD;
        v_exception RECORD;
        v_curr_time TIME;
        v_end_time TIME;
        v_interval_mins INTEGER;
        v_slot_str TEXT;
        v_all_slots JSONB := '[]'::jsonb;
        v_booked_slots TEXT[] := ARRAY[]::TEXT[];
        v_held_slots TEXT[] := ARRAY[]::TEXT[];
        v_available_slots JSONB := '[]'::jsonb;
        v_total_slots INTEGER := 0;
        v_booked_count INTEGER := 0;
    BEGIN
        -- Day of week: 0=Sun, 1=Mon, ..., 6=Sat
        v_day_of_week := EXTRACT(DOW FROM p_date)::INTEGER;

        -- Check if doctor has an exception on this date
        SELECT * INTO v_exception 
        FROM public.schedule_exceptions 
        WHERE doctor_id = p_doctor_id AND date = p_date
        LIMIT 1;

        IF v_exception.id IS NOT NULL AND v_exception.is_available = FALSE THEN
            RETURN jsonb_build_object(
                'doctor_id', p_doctor_id,
                'date', p_date,
                'is_available', false,
                'reason', COALESCE(v_exception.reason, 'Doctor is on leave'),
                'total_slots', 0,
                'booked_count', 0,
                'available_count', 0,
                'slots', '[]'::jsonb
            );
        END IF;

        -- Find schedule
        SELECT * INTO v_schedule 
        FROM public.doctor_schedules 
        WHERE doctor_id = p_doctor_id 
          AND day_of_week = v_day_of_week 
          AND is_active = TRUE
        LIMIT 1;

        IF v_schedule.id IS NULL AND (v_exception.id IS NULL OR v_exception.is_available = FALSE) THEN
            RETURN jsonb_build_object(
                'doctor_id', p_doctor_id,
                'date', p_date,
                'is_available', false,
                'reason', 'Doctor does not practice on this day',
                'total_slots', 0,
                'booked_count', 0,
                'available_count', 0,
                'slots', '[]'::jsonb
            );
        END IF;

        v_curr_time := COALESCE(v_exception.start_time, v_schedule.start_time);
        v_end_time := COALESCE(v_exception.end_time, v_schedule.end_time);
        v_interval_mins := COALESCE(v_schedule.slot_duration_minutes, 20);

        -- Fetch existing booked appointments
        SELECT COALESCE(ARRAY_AGG(TO_CHAR(appointment_time, 'HH24:MI:SS')), ARRAY[]::TEXT[])
        INTO v_booked_slots
        FROM public.appointments
        WHERE doctor_id = p_doctor_id
          AND appointment_date = p_date
          AND status != 'cancelled';

        -- Fetch unexpired holds
        SELECT COALESCE(ARRAY_AGG(TO_CHAR(time_slot, 'HH24:MI:SS')), ARRAY[]::TEXT[])
        INTO v_held_slots
        FROM public.slot_holds
        WHERE doctor_id = p_doctor_id
          AND date = p_date
          AND held_until > NOW();

        -- Generate slots
        WHILE (v_curr_time + (v_interval_mins || ' minutes')::INTERVAL) <= v_end_time LOOP
            v_slot_str := TO_CHAR(v_curr_time, 'HH24:MI:SS');
            v_total_slots := v_total_slots + 1;

            IF v_slot_str = ANY(v_booked_slots) THEN
                v_booked_count := v_booked_count + 1;
            ELSIF v_slot_str = ANY(v_held_slots) THEN
                -- slot is held
                v_booked_count := v_booked_count + 1;
            ELSE
                -- slot is free! Check if today and past time
                IF p_date > CURRENT_DATE OR (p_date = CURRENT_DATE AND v_curr_time > CURRENT_TIME) THEN
                    v_available_slots := v_available_slots || jsonb_build_array(
                        jsonb_build_object(
                            'time', v_slot_str,
                            'time_display', TO_CHAR(v_curr_time, 'HH12:MI AM')
                        )
                    );
                END IF;
            END IF;

            v_curr_time := (v_curr_time + (v_interval_mins || ' minutes')::INTERVAL)::TIME;
        END LOOP;

        RETURN jsonb_build_object(
            'doctor_id', p_doctor_id,
            'date', p_date,
            'is_available', true,
            'total_slots', v_total_slots,
            'booked_count', v_booked_count,
            'available_count', jsonb_array_length(v_available_slots),
            'slots', v_available_slots
        );
    END;
    $$;

    GRANT EXECUTE ON FUNCTION public.fn_get_doctor_available_slots TO anon, authenticated, service_role;
  `);

  console.log('fn_get_doctor_available_slots created successfully!');
  await client.end();
}

addSlotGenerator().catch(console.error);
