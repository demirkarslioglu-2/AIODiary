-- ============================================================
-- İlk Admin Kullanıcısını Yetkilendirme (Opsiyonel Yardımcı SQL)
--
-- 1) Önce Supabase Dashboard -> Authentication -> Users -> "Add user"
--    kısmından admin e-posta ve şifrenizi oluşturun (Auto Confirm User işaretli).
-- 2) Ardından aşağıdaki e-posta adresini kendi admin e-postanızla değiştirip
--    bu sorguyu çalıştırın:
-- ============================================================

INSERT INTO public.profiles (id, role, first_name, last_name, email, is_active)
SELECT id, 'ADMIN', 'Sistem', 'Yöneticisi', email, true
FROM auth.users
WHERE email = 'admin@nefes.org'
ON CONFLICT (id) DO UPDATE SET role = 'ADMIN', is_active = true;
