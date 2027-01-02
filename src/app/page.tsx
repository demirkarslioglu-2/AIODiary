import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#F9F8F4] text-[#222222]">
      {/* Basit Üst Menü */}
      <header className="bg-white border-b border-gray-300">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <BrandLogo />
          <div className="flex items-center gap-3 text-sm">
            <Link
              href="/login"
              className="px-3 py-1.5 border border-[#1E3A4C] text-[#1E3A4C] rounded hover:bg-gray-100"
            >
              Giriş Yap
            </Link>
            <Link
              href="/signup"
              className="px-3 py-1.5 bg-[#3A7D6B] text-white rounded hover:bg-[#2E6556]"
            >
              Kayıt Ol
            </Link>
          </div>
        </div>
      </header>

      {/* Ana İçerik */}
      <main className="flex-1 max-w-4xl mx-auto px-4 py-10 space-y-10 w-full">
        {/* Giriş Kutusu */}
        <section className="bg-white border border-gray-300 rounded-md p-6 sm:p-8 space-y-4">
          <p className="text-xs font-bold uppercase text-[#3A7D6B]">
            TÜBİTAK Projesi - Psikolojik Destek PWA
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1E3A4C]">
            Danışanlar İçin Günlük Takip ve Analiz Sistemi
          </h1>
          <p className="text-sm sm:text-base text-gray-700 leading-relaxed">
            Bu uygulama, tedavi sürecindeki danışanların her gün yazdıkları günlükleri
            yapay zekâ yardımıyla analiz ederek uzmanlarına düzenli rapor olarak sunmak
            için hazırlanmıştır. Danışanlar günlüklerini yazabilir, uzmanlarının
            notlarını okuyabilir ve aylık takip çizelgesini görebilir.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/login"
              className="px-5 py-2.5 bg-[#3A7D6B] text-white text-sm font-bold rounded hover:bg-[#2E6556]"
            >
              Giriş Sayfasına Git
            </Link>
            <Link
              href="/signup"
              className="px-5 py-2.5 bg-white border border-gray-400 text-[#1E3A4C] text-sm font-bold rounded hover:bg-gray-100"
            >
              Danışan ID ile Kayıt Ol
            </Link>
          </div>
        </section>

        {/* Nasıl Çalışır */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-[#1E3A4C]">Sistem Nasıl Çalışır?</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="bg-white border border-gray-300 rounded-md p-4 space-y-2">
              <h3 className="font-bold text-[#3A7D6B]">1. Kayıt ve Giriş</h3>
              <p className="text-sm text-gray-700">
                Uzman danışanı sisteme tanımlayıp bir Danışan ID verir. Danışan hesabını
                açıp bu ID ile uzmanına bağlanır.
              </p>
            </div>
            <div className="bg-white border border-gray-300 rounded-md p-4 space-y-2">
              <h3 className="font-bold text-[#3A7D6B]">2. Günlük ve Analiz</h3>
              <p className="text-sm text-gray-700">
                Danışan günlüğünü yazdığında DEF-1 metni analiz eder ve uzman için
                PDF raporu oluşturur.
              </p>
            </div>
            <div className="bg-white border border-gray-300 rounded-md p-4 space-y-2">
              <h3 className="font-bold text-[#3A7D6B]">3. Uzman Geri Bildirimi</h3>
              <p className="text-sm text-gray-700">
                Uzman panelinden raporları okur, kritik durumları görür, görüşme planlar
                ve danışanına günlük geri bildirim yazar.
              </p>
            </div>
          </div>
        </section>

        {/* Kimler Kullanır */}
        <section className="grid sm:grid-cols-2 gap-4">
          <div className="bg-[#E6F0EC] border border-[#3A7D6B]/40 rounded-md p-5 space-y-2">
            <h3 className="font-bold text-[#1E3A4C]">Danışan Ekranında Neler Var?</h3>
            <ul className="list-disc pl-5 text-sm text-gray-800 space-y-1">
              <li>Günlük yazma alanı</li>
              <li>Uzmanın yazdığı geri bildirimleri okuma</li>
              <li>Aylık günlük takip ve görüşme takvimi</li>
            </ul>
          </div>
          <div className="bg-white border border-gray-300 rounded-md p-5 space-y-2">
            <h3 className="font-bold text-[#1E3A4C]">Uzman Ekranında Neler Var?</h3>
            <ul className="list-disc pl-5 text-sm text-gray-800 space-y-1">
              <li>Günlük, haftalık ve görüşme öncesi raporlar</li>
              <li>Yeni danışan tanımlama ve Danışan ID üretme</li>
              <li>Görüşme takvimi, rapor inceleme ve geri bildirim yazma</li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-300 bg-white py-4 text-center text-xs text-gray-600">
        AIODiary - Psikolojik Günlük ve Takip PWA ({new Date().getFullYear()})
      </footer>
    </div>
  );
}
