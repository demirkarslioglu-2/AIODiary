-- Uzman - Danışan Görüşmeleri Tablosu (Mevcut verilere dokunmadan sadece yeni tablo ekler)
-- Supabase Dashboard -> SQL Editor kısmında bir kez çalıştırın.

CREATE TABLE IF NOT EXISTS public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  appointment_date DATE NOT NULL,
  appointment_time TEXT DEFAULT '10:00',
  title TEXT DEFAULT 'Psikososyal İzlem Görüşmesi',
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
  ON public.appointments(doctor_id, appointment_date ASC);

CREATE INDEX IF NOT EXISTS idx_appointments_patient_date
  ON public.appointments(patient_id, appointment_date ASC);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_all_appointments" ON public.appointments;
CREATE POLICY "authenticated_all_appointments" ON public.appointments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

GRANT ALL ON public.appointments TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
