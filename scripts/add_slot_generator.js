const { Client } = require('pg');

async function addSlotGenerator() {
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
        v_available_slots JSONB := '[]'::JSONB;
        v_slot_exists BOOLEAN;
        v_slot_blocked BOOLEAN;
        v_total_slots INTEGER := 0;
        v_booked_count INTEGER := 0;
    BEGIN
        v_day_of_week := EXTRACT(DOW FROM p_date)::INTEGER;

        SELECT * INTO v_exception 
        FROM public.schedule_exceptions
        WHERE doctor_id = p_doctor_id 
          AND exception_date = p_date;

        IF FOUND AND v_exception.is_off THEN
            RETURN jsonb_build_object(
                'doctor_id', p_doctor_id,
                'date', p_date,
                'is_available', false,
                'reason', COALESCE(v_exception.reason, 'Doctor is on leave')
            );
        END IF;

        SELECT * INTO v_schedule
        FROM public.doctor_schedules
        WHERE doctor_id = p_doctor_id
          AND day_of_week = v_day_of_week
          AND is_active = true;

        IF NOT FOUND THEN
            RETURN jsonb_build_object(
                'doctor_id', p_doctor_id,
                'date', p_date,
                'is_available', false,
                'reason', 'No clinic hours scheduled for this day'
            );
        END IF;

        IF FOUND AND v_exception.start_time IS NOT NULL THEN
            v_curr_time := v_exception.start_time;
            v_end_time := v_exception.end_time;
        ELSE
            v_curr_time := v_schedule.start_time;
            v_end_time := v_schedule.end_time;
        END IF;

        v_interval_mins := COALESCE(v_schedule.slot_duration_mins, 15);

        WHILE v_curr_time + (v_interval_mins || ' minutes')::INTERVAL <= v_end_time LOOP
            v_total_slots := v_total_slots + 1;

            SELECT EXISTS (
                SELECT 1 FROM public.appointments
                WHERE doctor_id = p_doctor_id
                  AND appointment_date = p_date
                  AND appointment_time = v_curr_time
                  AND status IN ('confirmed', 'pending', 'checked-in')
            ) INTO v_slot_exists;

            IF v_slot_exists THEN
                v_booked_count := v_booked_count + 1;
            ELSE
                SELECT EXISTS (
                    SELECT 1 FROM public.slot_holds
                    WHERE doctor_id = p_doctor_id
                      AND appointment_date = p_date
                      AND appointment_time = v_curr_time
                      AND (is_blocked = true OR expires_at > now())
                ) INTO v_slot_blocked;

                IF NOT v_slot_blocked THEN
                    v_available_slots := v_available_slots || jsonb_build_object(
                        'time', to_char(v_curr_time, 'HH12:MI AM'),
                        'time_24', to_char(v_curr_time, 'HH24:MI'),
                        'end_time', to_char(v_curr_time + (v_interval_mins || ' minutes')::INTERVAL, 'HH12:MI AM')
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

    REVOKE EXECUTE ON FUNCTION public.fn_get_doctor_available_slots FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.fn_get_doctor_available_slots TO service_role, postgres;
  `);

  console.log('fn_get_doctor_available_slots created and secured successfully!');
  await client.end();
}

if (require.main === module) {
  addSlotGenerator().catch(console.error);
}

module.exports = { addSlotGenerator };
