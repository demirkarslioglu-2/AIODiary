-- Mevcut AIODiary veritabanında veri kaybı olmadan yeni LLM rapor alanlarını ekler.
-- Supabase Dashboard -> SQL Editor kısmında bir kez çalıştırmanız yeterlidir.

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS positive_expressions TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS negative_expressions TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS emotion_event_matches JSONB DEFAULT '[]'::jsonb;
