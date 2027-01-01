-- İsteğe bağlı SQL migrasyonu: reports tablosuna 3 aşamalı okuma durumu sütunu ekler.
-- (Uygulama bu sütun olmadan da is_reviewed + reviewed_at ile 3 durumu destekler.)

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (review_status IN ('PENDING', 'OPENED', 'READ'));

UPDATE public.reports
SET review_status = CASE
  WHEN is_reviewed = TRUE THEN 'READ'
  WHEN reviewed_at IS NOT NULL THEN 'OPENED'
  ELSE 'PENDING'
END;
