-- ============================================================
-- AIODiary — Supabase Auth Tabanlı Güvenli Veritabanı Şeması
-- NOT: Mevcut verileri korumak için DROP TABLE kaldırılmıştır.
-- ============================================================

-- 1. Kullanıcı Profilleri (auth.users ile 1-1 bağlı: ADMIN, DOCTOR, PATIENT)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'DOCTOR', 'PATIENT')),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  specialty TEXT DEFAULT 'Tıbbi Onkoloji',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Danışan - Doktor Eşleşme Tablosu
-- Doktor panelden "Hasta Tanımla" dediğinde patient_code üretilir.
-- Danışan Supabase Auth ile e-posta/şifre kaydı yaptıktan sonra bu patient_code'u girer
-- ve auth_user_id alanıyla ilgili doktora bağlanır.
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code TEXT UNIQUE NOT NULL,
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  is_registered BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Hasta Günlükleri Tablosu (Gün içi düzenlenebilir, gece 00:00'da kilitlenir)
CREATE TABLE IF NOT EXISTS public.journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_locked BOOLEAN DEFAULT FALSE,
  report_generated BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (patient_id, entry_date)
);

-- 4. Yapay Zeka Analiz Raporları & PDF Tablosu
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID UNIQUE NOT NULL REFERENCES public.journals(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  full_text TEXT NOT NULL,
  mood_label TEXT NOT NULL,
  stress_score NUMERIC(3,1) NOT NULL CHECK (stress_score BETWEEN 1 AND 10),
  anxiety_score NUMERIC(3,1) NOT NULL CHECK (anxiety_score BETWEEN 1 AND 10),
  hope_score NUMERIC(3,1) NOT NULL CHECK (hope_score BETWEEN 1 AND 10),
  emotions JSONB DEFAULT '[]'::jsonb,
  protective_factors TEXT[] DEFAULT '{}',
  positive_expressions TEXT[] DEFAULT '{}',
  negative_expressions TEXT[] DEFAULT '{}',
  emotion_event_matches JSONB DEFAULT '[]'::jsonb,
  psychologist_needed BOOLEAN DEFAULT FALSE,
  psychologist_recommendation TEXT,
  psychologist_reason TEXT,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  is_red_flag BOOLEAN DEFAULT FALSE,
  red_flag_reason TEXT,
  themes TEXT[] DEFAULT '{}',
  summary TEXT NOT NULL,
  pdf_url TEXT NOT NULL,
  is_reviewed BOOLEAN DEFAULT FALSE,
  review_status TEXT DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'OPENED', 'READ')),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Doktor Geri Bildirimleri Tablosu
CREATE TABLE IF NOT EXISTS public.feedbacks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  target_date DATE NOT NULL DEFAULT CURRENT_DATE,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Uzman - Danışan Görüşmeleri Tablosu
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

-- İndeksler
CREATE INDEX idx_profiles_role ON public.profiles(role);
CREATE INDEX idx_patients_doctor ON public.patients(doctor_id);
CREATE INDEX idx_patients_code ON public.patients(patient_code);
CREATE INDEX idx_patients_auth_user ON public.patients(auth_user_id);
CREATE INDEX idx_journals_patient_date ON public.journals(patient_id, entry_date DESC);
CREATE INDEX idx_journals_pending_report ON public.journals(entry_date, report_generated);
CREATE INDEX idx_reports_doctor_date ON public.reports(doctor_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_feedbacks_patient_date ON public.feedbacks(patient_id, target_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date ON public.appointments(doctor_id, appointment_date ASC);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_date ON public.appointments(patient_id, appointment_date ASC);

-- ============================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_all_profiles" ON public.profiles
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_all_patients" ON public.patients
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_all_journals" ON public.journals
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_all_reports" ON public.reports
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_all_feedbacks" ON public.feedbacks
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "authenticated_all_appointments" ON public.appointments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Tablo yetkilerini garantiye al ve PostgREST şema önbelleğini yenile
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- SUPABASE STORAGE BUCKET (PDF Raporları)
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('reports', 'reports', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "public_read_reports" ON storage.objects;
CREATE POLICY "public_read_reports" ON storage.objects
  FOR SELECT USING (bucket_id = 'reports');

DROP POLICY IF EXISTS "authenticated_insert_reports" ON storage.objects;
CREATE POLICY "authenticated_insert_reports" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'reports');
