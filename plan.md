# Proje Geliştirme Planı: Onkoloji Psikolojik Destek ve Günlük Analiz PWA

Bu belge, kanser hastalarının günlük yazılarını yapay zeka ile analiz ederek doktorlara yapılandırılmış PDF raporları sunan **Progressive Web App (PWA)** uygulamasının teknik mimarisini, sayfa akışlarını ve adım adım geliştirme planını içerir.

---

## 1. Önerilen Teknoloji Yığını (Tech Stack)

| Katman | Teknoloji | Neden Tercih Edilmeli? |
| :--- | :--- | :--- |
| **Frontend & PWA** | **Next.js (App Router) + TypeScript** | SSR/CSR esnekliği, API Route desteği, SEO dostu landing page. |
| **PWA Altyapısı** | `@ducanh2912/next-pwa` veya **Serwist** | Service Worker, offline çalışma, ana ekrana ekleme (`manifest.json`), push bildirim altyapısı. |
| **Stil & UI** | **Tailwind CSS + shadcn/ui** | Hızlı, erişilebilir, yumuşak ve modern tıbbi/psikolojik arayüz bileşenleri. |
| **Backend, DB, Auth & Storage** | **Supabase (PostgreSQL, Supabase Auth, Storage)** | Tek çatı altında kimlik doğrulama, veritabanı (RLS destekli), ve PDF/dosya depolama. |
| **Yapay Zeka Analizi** | *Şimdilik Mock / Stub Servis* | İleride kendi modeliniz + eğitilmiş Gemma modeli bağlanacak şekilde arayüzü hazır bırakılacak. |
| **PDF Oluşturma** | *Şimdilik Örnek/Sabit PDF Ataması* | İleride mevcut PDF şablonu bağlanacak; şimdilik tam metin + skorları temsil eden rastgele/örnek bir PDF atanacak. |

---

## 2. Kullanıcı Rolleri ve Erişim Mimarisi

Sistemde **3 rol** bulunur:

1. **Admin (`/adminlogin`):**
   - Ana giriş ekranında görünmez; yalnızca `/adminlogin` URL'si üzerinden erişilir.
   - İlk kurulumda varsayılan giriş bilgisi `admin` / `admin` olarak seed edilir (ilk giriş sonrası şifre değiştirme önerilir).
   - **Yetkiler:** Doktor tanımlama (Ad, Soyad, E-posta, Şifre), tanımlı doktorları listeleme, bilgilerini düzenleme, pasife alma/silme.
2. **Doktor (`/login` -> "Doktor" sekmesi):**
   - Yalnızca Admin tarafından tanımlanan e-posta ve şifre ile giriş yapabilir (Kayıt Ol seçeneği doktorlar için kapalıdır).
   - **Yetkiler:** Kendi hastalarını tanımlama, hastaların günlüklerinden üretilen PDF raporlarını görüntüleme, hastaya günlük geri bildirim yazma.
3. **Danışan / Hasta (`/login` -> "Danışan" sekmesi):**
   - Giriş yapabilir veya kayıt olabilir.
   - **Kayıt Kuralı:** Kayıt olurken **doktorun verdiği Hasta ID'yi (Davet/Eşleşme ID'si)** girmek zorundadır. Geçerli ID girilmeden kayıt tamamlanamaz ve hasta otomatik olarak ilgili doktora bağlanır.
   - **Yetkiler:** Günlük yazma, doktorun yazdığı geri bildirimleri okuma, günlük yazma düzenini (tracksheet) takip etme.

---

## 3. Veritabanı Şeması (Özet Taslak)

```text
User
 ├── id, role (ADMIN | DOCTOR | PATIENT)
 ├── firstName, lastName, email (veya username), passwordHash
 ├── createdAt, updatedAt
 └── doctorId (Hasta ise bağlı olduğu doktorun ID'si)

JournalEntry (Günlük)
 ├── id, patientId, content (metin), moodScore (opsiyonel)
 ├── entryDate (gün bazlı tekillik için), createdAt
 └── status (PENDING | ANALYZED | FAILED)

AIReport (Yapay Zeka Raporu & PDF)
 ├── id, journalEntryId, patientId, doctorId
 ├── structuredAnalysis (JSON: duygu durumu, risk skoru, ana temalar, öneriler)
 ├── pdfUrl (Sabit şablona göre üretilmiş PDF yolu)
 └── isReviewedByDoctor (boolean), createdAt

DoctorFeedback (Doktor Geri Bildirimi)
 ├── id, doctorId, patientId, targetDate
 ├── message, isReadByPatient (boolean)
 └── createdAt
```

---

## 4. Sayfa ve Ekran Akışları

### A. Landing Page (`/`)
- Uygulamanın amacını anlatan güven verici giriş bölümü (Hero).
- Nasıl Çalışır? (3 adım: Günlük Yaz -> Yapay Zeka Analiz Etsin -> Doktorunla Bağlantıda Kal).
- KVKK / Gizlilik vurgusu ve "Giriş Yap / Başla" butonları.
- PWA kurulum yönlendirmesi ("Uygulamayı Cihazına Yükle").

### B. Giriş ve Kayıt Sayfası (`/login` ve `/signup`)
- Kartın üst kısmında **2 görünür rol seçici sekme**: `Danışan` | `Doktor`.
- **Danışan seçiliyse:** Giriş Yap ve Kayıt Ol seçenekleri aktif.
- **Doktor seçiliyse:** Yalnızca Giriş Yap formu (Admin tarafından verilen e-posta ve şifre ile).
- Admin rolü burada yer almaz.

### C. Gizli Admin Girişi ve Paneli (`/adminlogin` & `/admin`)
- `/adminlogin`: Sade kullanıcı adı (`admin`) ve şifre (`admin`) formu.
- `/admin` (Korunmuş rota):
  - **Doktor Ekle Formu:** Ad, Soyad, E-posta, Geçici/Başlangıç Şifresi.
  - **Doktor Listesi Tablosu:** Arama, düzenleme modalı (ad, soyad, e-posta, şifre sıfırlama, aktif/pasif durumu).

### D. Doktor Paneli (`/doctor`)
- **Üst Bar (Header):**
  - **Sol Üst:** Doktorun küçük profil kartı (Ad Soyad, baş harfli avatar, çıkış butonu).
  - **Sağ Üst:** Hasta seçimi için **Dropdown Menü** (Arama özellikli hasta seçici).
- **Ana Görünüm (Dashboard - İlk Açılış):**
  - **Bugün Yazılan Raporlar:** Bugün günlük yazmış hastaların özet kartları, duygu/risk durumu rozeti ve tek tıkla PDF raporu açma butonu.
  - **Kriz / Kırmızı Bayrak (Red Flag) Önceliklendirmesi:** Yüksek risk/kriz sinyali taşıyan raporlar mercan kırmızısı (`#C85A53`) uyarı etiketiyle listenin en üstünde sıralanır.
  - **İncelendi Takibi:** Doktor bir raporu/PDF'i açtığında rapor `"İncelendi"` olarak işaretlenir; bekleyen ve incelenen raporlar net biçimde ayrılır.
  - **Hasta Tanımla Alanı:** Yeni hasta ekleme formu/modalı (Ad, Soyad ve otomatik üretilen benzersiz **Hasta ID**'si; hasta `/signup` ekranında bu ID ile kayıt olur).
- **Hasta Seçildiğinde Açılan Görünüm:**
  - Seçili hastaya özel çalışma alanı:
    1. **Bugün İçin Geri Bildirim Yaz:** Hastanın ekranında görünecek destekleyici doktor notu alanı.
    2. **Hasta Raporları Menüsü:** Hastanın geçmişten bugüne tüm günlük analiz raporlarını tarih sırasıyla listeleme, önizleme ve PDF indirme.

### E. Danışan (Hasta) Ekranı (`/patient`)
- **Günlük Yazma Alanı:** Göz yormayan, dikkat dağıtmayan, kaydettiğinde otomatik AI analizini tetikleyen editör ("Bugün nasıl hissediyorsun?"). Kriz/yoğun zorlanma durumunda hastaya korkutucu bir uyarı yerine nazik bir destek/acil hat bilgisi gösterilir.
- **Doktorun Notu (Geri Bildirim) Alanı:** Doktorun o gün (veya geçmiş günlerde) yazdığı mesajları okuma kartı.
- **Baskısız Tracksheet (Günlük Takip Çizelgesi):** Suçluluk yaratan "serin bozuldu" uyarıları yerine *"Bu ay X gün kendine zaman ayırdın"* gibi şefkatli bir özet ve aylık yumuşak takvim görünümü.

---

## 5. Yapay Zeka Analizi ve PDF Akışı (TÜBİTAK Prototip Fazı)

1. Hasta günlüğü kaydeder (`journals` tablosuna yazılır).
2. **Geçici (Mock) Analiz & PDF Ataması:**
   - Kendi modeliniz + eğitilmiş Gemma modeli henüz bağlanmayacağı için, arka planda modüler bir `analyzeJournalStub()` fonksiyonu örnek duygu/stres skorları üretir.
   - Rapor kaydına Supabase Storage'daki örnek/rastgele bir PDF dosyası (`pdf_url`) atanır. (Gerçek entegrasyonda bu PDF hem hastanın tam metnini hem de model skorlarını içerecek şekilde şablonunuza bağlanacaktır.)
3. Doktor dashboard'unda rapor anında görüntülenebilir ve örnek PDF indirilebilir/açılabilir hale gelir.

---

## 6. Adım Adım Geliştirme Fazları

### Faz 1: Kurulum ve Altyapı (1. Hafta)
- Next.js + TypeScript + Tailwind + shadcn/ui kurulumu.
- PWA yapılandırması (`manifest.json`, ikonlar, Service Worker).
- Veritabanı (Prisma + PostgreSQL) kurulumu ve `admin:admin` seed scripti.
- Rol bazlı Auth (Middleware ile `/admin`, `/doctor`, `/patient` koruması).

### Faz 2: Landing Page, Auth ve Admin Paneli (2. Hafta)
- `marka.md` renk ve tipografi kurallarına göre Landing Page tasarımı.
- `/login` (Danışan / Doktor sekmeli) ve `/adminlogin` sayfaları.
- Admin panelinde doktor ekleme, listeleme ve düzenleme CRUD işlemleri.

### Faz 3: Doktor ve Danışan Ekranları (3. Hafta)
- Doktor Dashboard: Sol üst profil, sağ üst hasta dropdown'ı, bugünün raporları, hasta tanımlama.
- Hasta seçimi sonrası geri bildirim yazma ve rapor geçmişi menüsü.
- Danışan ekranı: Günlük editörü, doktor geri bildirim kutusu ve Tracksheet bileşeni.

### Faz 4: Yapay Zeka & Sabit PDF Şablonu Entegrasyonu (4. Hafta)
- AI prompt mühendisliği ve yapılandırılmış JSON çıktı doğrulaması.
- Sabit PDF şablonunun kodlanması (Türkçe karakter desteği testleri ile).
- Günlük kaydı -> AI Analizi -> PDF Üretimi uçtan uca entegrasyonu.

### Faz 5: Test, Güvenlik ve PWA İyileştirmeleri (5. Hafta)
- Rol yetki sınırlarının testi (hasta doktor sayfasına girememeli, doktor başka doktorun hastasını görememeli).
- Mobil uyumluluk ve PWA "Ana Ekrana Ekle" testleri.
- Performans, hata yönetimi ve canlıya alma (Vercel / Docker).
