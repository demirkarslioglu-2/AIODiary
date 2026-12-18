# Marka Kimliği Kılavuzu

Bu doküman, kanser hastalarının psikolojik süreçlerini destekleyen uygulamanın görsel kimliğini, renk psikolojisini, tipografisini ve iletişim dilini tanımlar.

---

## 1. Marka Konumlandırması ve İsim Önerileri

Kanser (özellikle akciğer/onkoloji) sürecindeki hastalar için dijital ortam **soğuk bir hastane koridoru gibi hissettirmemeli**, aksine **nefes aldıran, güvenli, sıcak ve yargılamayan** bir alan sunmalıdır.

**İsim Önerileri:**
1. **Nefes** *(Kısa, akılda kalıcı; özellikle akciğer/solunum odaklı süreçler için çok anlamlı, sakinleştirici)*
2. **Sığınak** *(Güvenli liman hissi, içini dökme alanı)*
3. **İçSes** *(Günlük yazma ve psikolojik farkındalık odaklı)*
4. **Huzurİzi** *(Doktor ve hasta arasındaki takip ve iyileşme izini vurgular)*
5. **Lumina Care** *(Daha uluslararası/modern bir tıp teknolojisi tınısı istenirse)*

---

## 2. Renk Paleti

Onkoloji hastalarında yüksek kontrastlı saf beyaz (`#FFFFFF`) ve keskin siyah (`#000000`) göz yorar ve klinik bir soğukluk yaratır. Bunun yerine **sıcak krem zeminler, adaçayı yeşili (umut/nefes) ve derin petrol mavisi (tıbbi güven)** tercih edilmelidir.

### Ana Renkler (Primary)
- **Adaçayı Yeşili (Nefes / Umut):** `#3A7D6B`
  - *Kullanım:* Ana butonlar (CTA), aktif sekmeler, Tracksheet tamamlanan günler.
- **Derin Petrol Mavisi (Tıbbi Güven):** `#1E3A4C`
  - *Kullanım:* Ana başlıklar, doktor paneli vurgu alanları, PDF rapor başlıkları.

### İkincil ve Destekleyici Renkler (Secondary & Surface)
- **Sıcak Fildişi / Kağıt Zemini (Background):** `#F9F8F4`
  - *Kullanım:* Sayfa arka planları, günlük yazma alanı (göz yormayan defter hissi).
- **Yumuşak Kart Zemini (Surface):** `#FFFFFF` (ince `#E6E4DD` kenarlık ile)
- **Pastel Okaliptüs (Soft Accent):** `#E6F0EC`
  - *Kullanım:* Doktor geri bildirim kutuları, bilgi rozetleri, seçili öğe arka planları.
- **Sıcak Toprak / Kum (Warm Neutral):** `#E8DFD5`
  - *Kullanım:* Pasif alanlar, ikincil kartlar.

### Metin ve Durum Renkleri (Typography & Semantic)
- **Ana Metin (Kömür):** `#242F36` *(Saf siyah yerine yumuşak koyu ton)*
- **İkincil Metin (Kül Grisi):** `#637077`
- **Başarı / Düzenli Takip:** `#2E8B57`
- **Dikkat / Orta Seviye Hassasiyet (Yumuşak Kehribar):** `#D99B26` *(Panik yaratan parlak sarı yerine)*
- **Yüksek Öncelik / Risk Uyarısı (Yumuşak Mercan Kırmızısı):** `#C85A53` *(Hasta ekranında kesinlikle gösterilmez; yalnızca doktor raporunda dikkat çekmek için kullanılır)*

---

## 3. Tipografi

Okunabilirliği yüksek, yumuşak hatlı modern font çifti:

- **Başlıklar (Headings):** `Plus Jakarta Sans` veya `Nunito` (Sıcak, insancıl ve modern)
- **Gövde Metni & Günlük Editörü (Body):** `Inter` veya `Source Sans 3` (Uzun metin okumada ve yazmada yüksek netlik, Türkçe karakterlerde kusursuz destek)
- **PDF Raporları:** `Inter` veya `DejaVu Sans` (Resmi, temiz ve okunaklı klinik rapor görünümü)

**Boyut Ölçeği Önerisi:**
- Günlük yazma alanı metni: en az `16px–18px`, satır aralığı `1.65` (kemoterapi/yorgunluk yaşayan kullanıcıların rahat okuyabilmesi için büyük ve ferah).

---

## 4. Logo ve İkonografi Dili

- **Logo Konsepti:** Birbirine sarılan iki yaprak veya bir kalp/akciğer formunu andıran yumuşak tek çizgi (continuous line) dalga/nefes motifi.
- **İkon Seti:** `Lucide Icons` (1.5px veya 1.75px ince çizgi kalınlığı, yuvarlatılmış köşeler — `stroke-linecap: round`).
- **Köşe Yuvarlaklıkları (Border Radius):** Keskin köşeler yerine `12px` – `16px` (`rounded-xl` / `rounded-2xl`) yumuşak kartlar.

---

## 5. İletişim Dili (Tone of Voice)

- **Danışan (Hasta) Ekranında:** Şefkatli, sabırlı, baskı kurmayan.
  - *Yanlış:* "Bugün günlüğünü yazmadın! Serin bozuldu."
  - *Doğru:* "Bugün hissettiklerini paylaşmak istersen buradayım. Kısa bir cümle bile yeterli."
- **Doktor Ekranında:** Net, klinik açıdan özlü, zaman kazandıran.
  - *Örnek:* "Bugün 4 yeni rapor analiz edildi. 1 hastada yüksek stres sinyali tespit edildi."

---

## 6. PWA İkon ve Tema Ayarları (`manifest.json` Taslağı)

- `theme_color`: `#3A7D6B`
- `background_color`: `#F9F8F4`
- `display`: `standalone` (Tarayıcı çubuğu olmadan tam uygulama hissi)
