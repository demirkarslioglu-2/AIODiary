# Öneriler ve Netleştirilmesi Gereken Sorular

Projenin hem teknik açıdan sağlam hem de gerçek hastalar ve doktorlar için güvenli/kullanışlı olması adına aşağıdaki soruları netleştirmemiz ve önerileri değerlendirmemiz faydalı olacaktır.

---

## 1. Kritik Sorular (Cevaplarsan Planı Kesinleştirebiliriz)

1. **Yapay Zeka Modeli Hangisi Olacak?**
   - Kendi eğittiğiniz özel bir model (ör. HuggingFace / FastAPI / Python üzerinde çalışan bir NLP/LLM modeli) mi var, yoksa **Gemini / OpenAI** gibi hazır bir API mi kullanacağız?
   - Günlükler Türkçe mi yazılacak, yoksa çok dilli destek gerekecek mi?

2. **Danışan (Hasta) Kayıt ve Doktor Eşleşme Akışı Nasıl Olacak?**
   - Şu an iki durum var:
     - `/signup` sayfasında "Danışan" kendi başına kayıt olabiliyor.
     - Doktor panelinde ise "Hasta Tanımla" bölümü var.
   - **Soru:** Hasta `/signup` üzerinden kendi kayıt olduğunda hangi doktora bağlanacak?
     - *Öneri:* Doktor hastayı tanımladığında hastaya otomatik bir **Davet Kodu** (veya kayıt linki) üretilsin. Hasta `/signup` ekranında bu kodu girerek kendi şifresini oluştursun ve doğrudan doğru doktorla eşleşsin. Böylece rastgele kişilerin sisteme girip doktorlara bağlanması engellenir.

3. **Sabit PDF Şablonunun İçeriğinde Neler Olmalı?**
   - PDF raporunda tam olarak hangi başlıklar bulunacak?
   - Örnek sabit bölümler:
     - Hasta Adı-Soyadı, Tarih, Doktor Adı
     - Duygu Durumu Özeti & Stres/Kaygı Skoru
     - Anahtar Kelimeler / Öne Çıkan Şikayetler (uykusuzluk, ağrı, nefes darlığı, umutsuzluk vb.)
     - Yapay Zeka Klinik Özeti
     - Hastanın Orijinal Günlük Metni (tamamı mı yoksa sadece analiz özeti mi?)

4. **Veri Gizliliği ve KVKK / Sağlık Verisi Konusu:**
   - Kanser hastalarının psikolojik günlükleri **"Özel Nitelikli Kişisel Sağlık Verisi"** kapsamına girer.
   - Uygulama şu aşamada bir prototip/bitirme projesi mi, yoksa gerçek klinik/hastane ortamında kullanılacak bir ürün mü olacak? (Gerçek kullanım ise KVKK açık rıza metni, veri şifreleme ve sunucu lokasyonu kritik hale gelir.)

---

## 2. Ürünü Güçlendirecek Öneriler

### A. Kriz / Kırmızı Bayrak (Red Flag) Algılama
- Hasta günlüğünde kendine zarar verme, ağır umutsuzluk veya akut tıbbi kriz (örn. şiddetli nefes darlığı) ifadeleri yazarsa, yapay zeka bunu **"Yüksek Öncelik"** olarak işaretlemeli ve doktor dashboard'unda **Bugünün Raporları** listesinin en üstünde kırmızı/mercan bir uyarı etiketiyle göstermelidir.
- *Not:* Hastanın ekranında ise korkutucu bir uyarı yerine, gerektiğinde ulaşabileceği destek/acil hat bilgisi nazikçe sunulabilir.

### B. Tracksheet Tasarımında "Baskısız" Yaklaşım
- Kanser hastaları kemoterapi veya ağır tedavi günlerinde günlük yazamayabilirler. Klasik uygulamalardaki "Serin bozuldu!" (streak lost) mesajları hastada suçluluk yaratabilir.
- Bunun yerine **"Bu ay 12 gün kendine zaman ayırdın"** gibi pozitif odaklı bir tracksheet (takvim/ısı haritası) ve doktorun boş günleri de görebileceği sade bir çizelge kullanmak psikolojik açıdan çok daha sağlıklıdır.

### C. Hızlı Duygu Etiketi (Opsiyonel Kolaylık)
- Hastanın çok yorgun olduğu ve uzun yazı yazamadığı günlerde, günlüğün üstüne 5 adet yumuşak emoji/durum seçici ("Huzurlu", "Yorgun", "Kaygılı", "Umutlu", "Ağrılı") eklenebilir. Hasta hiç yazamasa bile tek dokunuşla durumunu kaydedebilir.

### D. Doktor Dashboard'unda Okundu / İncelendi İşareti
- Doktor bir hastanın PDF raporunu açıp incelediğinde raporun durumu `"İncelendi"` olarak güncellenirse, doktor hangi raporlara baktığını ve hangilerinin kaldığını kolayca takip edebilir.

### E. Güvenlik İyileştirmesi (`/adminlogin`)
- Varsayılan `admin:admin` bilgisi yalnızca ilk geliştirme/kurulum için aktif olmalı; admin ilk kez giriş yaptığında sistemin şifre değiştirmesini istemesi güvenlik açısından çok önemlidir.
