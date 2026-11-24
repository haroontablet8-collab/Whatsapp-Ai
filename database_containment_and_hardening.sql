-- ==============================================================================
-- CONSULTANTS CLINIC - MASTER DATABASE CONTAINMENT & HARDENING MIGRATION
-- Applies strict Row Level Security (RLS) and revokes unauthenticated/client access
-- ==============================================================================

BEGIN;

-- 1. Ensure Row Level Security (RLS) is enabled on every public table
ALTER TABLE IF EXISTS public.system_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.prescription_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.slot_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.doctor_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 2. Drop all insecure, permissive anonymous policies created across setup iterations
DROP POLICY IF EXISTS "Anon read own appointment by ref" ON public.appointments;
DROP POLICY IF EXISTS "Anon insert appointments" ON public.appointments;
DROP POLICY IF EXISTS "Anon slot holds access" ON public.slot_holds;
DROP POLICY IF EXISTS "Anon chat history access" ON public.chat_history;
DROP POLICY IF EXISTS "Anon patient insert" ON public.patients;
DROP POLICY IF EXISTS "Anon emergency alert insert" ON public.emergency_alerts;
DROP POLICY IF EXISTS "Anon doctor application insert" ON public.doctor_applications;
DROP POLICY IF EXISTS "allow_anon_read_appointments" ON public.appointments;
DROP POLICY IF EXISTS "allow_anon_write_appointments" ON public.appointments;
DROP POLICY IF EXISTS "allow_anon_read_patients" ON public.patients;
DROP POLICY IF EXISTS "allow_anon_write_patients" ON public.patients;
DROP POLICY IF EXISTS "allow_anon_chats" ON public.chat_history;
DROP POLICY IF EXISTS "allow_anon_slot_holds" ON public.slot_holds;
DROP POLICY IF EXISTS "allow_anon_read_prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "allow_anon_insert_prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "allow_anon_update_prescriptions" ON public.prescriptions;

-- Prescription policy helper policies (C4)
DROP POLICY IF EXISTS "Public read prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Public read prescription templates" ON public.prescription_templates;
DROP POLICY IF EXISTS "Auth insert prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Auth update prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Auth insert prescription templates" ON public.prescription_templates;

-- CLINIC_DATABASE_SETUP.sql broad authenticated policies (H1)
DROP POLICY IF EXISTS "authenticated_all_patients" ON public.patients;
DROP POLICY IF EXISTS "authenticated_all_appointments" ON public.appointments;
DROP POLICY IF EXISTS "authenticated_all_invoices" ON public.invoices;
DROP POLICY IF EXISTS "authenticated_all_chats" ON public.chat_history;
DROP POLICY IF EXISTS "authenticated_all_doctors" ON public.doctors;
DROP POLICY IF EXISTS "authenticated_all_chat_history" ON public.chat_history;
DROP POLICY IF EXISTS "authenticated_all_emergency_alerts" ON public.emergency_alerts;
DROP POLICY IF EXISTS "authenticated_all_doctor_applications" ON public.doctor_applications;
-- These legacy tables exist only in some deployments. PostgreSQL errors when
-- DROP POLICY targets a missing relation, even with IF EXISTS, so guard them.
DO $$
BEGIN
  IF to_regclass('public.blocked_slots') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "authenticated_all_blocked_slots" ON public.blocked_slots';
  END IF;
  IF to_regclass('public.paused_chats') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "authenticated_all_paused_chats" ON public.paused_chats';
  END IF;
END
$$;

-- 3. Revoke all privileges from client-facing roles (PUBLIC, anon, authenticated)
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- 4. Set future default privileges to prevent accidental leaks on table creation
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- 5. Grant explicit privileges strictly to service_role / postgres backend roles
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role, postgres;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role, postgres;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role, postgres;

-- Legacy synthetic patient rows require a separate verified migration and backup.

COMMIT;
