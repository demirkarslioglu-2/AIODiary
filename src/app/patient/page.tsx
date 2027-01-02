"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { getDailyMotivation } from "@/lib/motivations";
import {
  getCurrentSession,
  getDoctorById,
  getTodayISO,
  linkPatientToDoctor,
  listAppointments,
  listPatientFeedbacks,
  listPatientJournals,
  saveTodayJournal,
  signOutUser,
} from "@/lib/store";
import { Appointment, Doctor, DoctorFeedback, JournalEntry, SessionUser } from "@/types";

const MONTH_NAMES_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

const WEEKDAYS_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export default function PatientDashboardPage() {
  const router = useRouter();
  const [session, setSessionState] = useState<SessionUser | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [feedbacks, setFeedbacks] = useState<DoctorFeedback[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  // Adım 2: Doktorun verdiği Hasta ID ile eşleşme
  const [linkCode, setLinkCode] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  // Günlük editörü (bugün + geçmiş günler seçilebilir)
  const today = getTodayISO();
  const [selectedDate, setSelectedDate] = useState(today);
  const [content, setContent] = useState("");
  const [hasSelectedEntry, setHasSelectedEntry] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [showGentleSupport, setShowGentleSupport] = useState(false);

  const dailyMotivation = useMemo(() => getDailyMotivation(today), [today]);

  const syncEditorForDate = (list: JournalEntry[], targetISO: string) => {
    const found = list.find((j) => j.entryDate === targetISO);
    if (found) {
      setHasSelectedEntry(true);
      setContent(found.content);
    } else {
      setHasSelectedEntry(false);
      setContent("");
    }
  };

  const loadPatientData = async (
    s: SessionUser,
    syncEditor = false,
    dateToSync = selectedDate
  ) => {
    if (!s.patientRecordId || !s.doctorId) return;
    const [jList, fList, doc, apptList] = await Promise.all([
      listPatientJournals(s.patientRecordId),
      listPatientFeedbacks(s.patientRecordId),
      getDoctorById(s.doctorId),
      listAppointments({ patientId: s.patientRecordId }),
    ]);
    setJournals(jList);
    setFeedbacks(fList);
    setDoctor(doc);
    setAppointments(apptList);

    const found = jList.find((j) => j.entryDate === dateToSync);
    setHasSelectedEntry(Boolean(found));
    if (syncEditor) {
      setContent(found ? found.content : "");
    }
  };

  const handleDateChange = (nextISO: string) => {
    if (!nextISO || nextISO > today) return;
    setSelectedDate(nextISO);
    setSavedBanner(null);
    setErrorBanner(null);
    syncEditorForDate(journals, nextISO);
  };

  useEffect(() => {
    getCurrentSession().then((s) => {
      if (!s || s.role !== "PATIENT") {
        router.replace("/login");
        return;
      }
      setSessionState(s);
      if (s.patientRecordId && s.doctorId) {
        loadPatientData(s, true);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const handleLogout = async () => {
    await signOutUser();
    router.push("/login");
  };

  const handleLinkDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError(null);
    setLinking(true);
    try {
      const res = await linkPatientToDoctor(linkCode);
      if (res.error || !res.user) {
        setLinkError(res.error || "Eşleşme yapılamadı.");
        return;
      }
      setSessionState(res.user);
      await loadPatientData(res.user, true);
    } finally {
      setLinking(false);
    }
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !session ||
      !session.patientRecordId ||
      !session.doctorId ||
      !content.trim()
    ) {
      return;
    }
    setSubmitting(true);
    setSavedBanner(null);
    setErrorBanner(null);
    setShowGentleSupport(false);

    try {
      const res = await saveTodayJournal({
        patientId: session.patientRecordId,
        doctorId: session.doctorId,
        content,
        entryDate: selectedDate,
      });
      if (res.error) {
        setErrorBanner(res.error);
        return;
      }
      setSavedBanner(
        hasSelectedEntry
          ? `${selectedDate} tarihli günlük güncellendi.`
          : `${selectedDate} tarihli günlük kaydedildi.`
      );
      if (res.isRedFlagSignal) {
        setShowGentleSupport(true);
      }
      await loadPatientData(session, false, selectedDate);
    } finally {
      setSubmitting(false);
    }
  };

  const pastJournals = useMemo(
    () => journals.filter((j) => j.entryDate !== selectedDate),
    [journals, selectedDate]
  );

  const tracksheet = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDayJS = new Date(year, month, 1).getDay();
    const leadingBlanks = (firstDayJS + 6) % 7;

    const writtenDates = new Set(journals.map((j) => j.entryDate));
    const days: { day: number; iso: string; written: boolean; isToday: boolean }[] =
      [];

    let writtenThisMonth = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const written = writtenDates.has(iso);
      if (written) writtenThisMonth++;
      days.push({
        day: d,
        iso,
        written,
        isToday: iso === today,
      });
    }

    return {
      monthLabel: `${MONTH_NAMES_TR[month]} ${year}`,
      leadingBlanks,
      days,
      writtenThisMonth,
    };
  }, [journals, today]);

  if (!session) return null;

  // ADIM 2: Danışan hesabını oluşturdu ancak henüz doktorun verdiği Hasta ID'yi girmediyse
  if (!session.patientRecordId || !session.doctorId) {
    return (
      <div className="min-h-screen bg-[#F9F8F4] text-[#222222] flex flex-col">
        <header className="bg-white border-b border-gray-300">
          <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
            <BrandLogo size="sm" href="/patient" />
            <button
              onClick={handleLogout}
              className="px-3 py-1.5 border border-gray-400 rounded text-xs font-bold text-gray-700 hover:bg-gray-100"
            >
              Çıkış Yap
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md bg-white border border-gray-300 rounded-md p-6 space-y-4">
            <h1 className="text-lg font-bold text-[#1E3A4C]">
              Uzman Bağlantısını Tamamla
            </h1>
            <p className="text-sm text-gray-700">
              Hoş geldin <b>{session.firstName}</b>. Hesabın oluşturuldu. Günlüklerine
              başlamak için uzmanının sana verdiği <b>Danışan ID</b>&apos;yi aşağıya gir.
            </p>

            {linkError && (
              <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 text-xs rounded">
                {linkError}
              </div>
            )}

            <form onSubmit={handleLinkDoctor} className="space-y-3">
              <div>
                <label className="block text-sm font-bold text-gray-800 mb-1">
                  Uzmanın Verdiği Danışan ID
                </label>
                <input
                  type="text"
                  required
                  value={linkCode}
                  onChange={(e) => setLinkCode(e.target.value.toUpperCase())}
                  placeholder="Örn: AIO-4821"
                  className="w-full px-3 py-2 border border-gray-400 rounded text-sm font-mono uppercase"
                />
              </div>

              <button
                type="submit"
                disabled={linking}
                className="w-full py-2.5 bg-[#3A7D6B] hover:bg-[#2E6556] text-white text-sm font-bold rounded disabled:opacity-60"
              >
                {linking ? "Bağlanıyor..." : "Uzmanımla Eşleştir"}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F9F8F4] text-[#222222]">
      <header className="bg-white border-b border-gray-300">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <BrandLogo size="sm" href="/patient" />
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline text-gray-700">
              <b>
                {session.firstName} {session.lastName}
              </b>
              {doctor && ` (Uzm. ${doctor.firstName} ${doctor.lastName})`}
            </span>
            <button
              onClick={handleLogout}
              className="px-3 py-1.5 border border-gray-400 rounded text-xs font-bold text-gray-700 hover:bg-gray-100"
            >
              Çıkış Yap
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold text-[#1E3A4C]">
            Merhaba {session.firstName}
          </h1>
          <p className="text-sm text-gray-700 mt-0.5">{dailyMotivation}</p>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Sol: Bugünün Günlüğü (Gün içi düzenlenebilir) + Kilitli Geçmiş Günlükler */}
          <section className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-gray-300 rounded-md p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1E3A4C]">
                  {selectedDate === today
                    ? hasSelectedEntry
                      ? "Bugünün Günlüğü (Düzenlenebilir)"
                      : "Bugünün Günlüğü"
                    : `${selectedDate} Tarihli Günlük`}
                </h2>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-gray-600 font-bold">
                    Tarih:
                  </label>
                  <input
                    type="date"
                    max={today}
                    value={selectedDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="px-2 py-1 border border-gray-400 rounded text-xs font-mono bg-white"
                  />
                </div>
              </div>

              <p className="text-xs text-gray-600 bg-[#F9F8F4] border border-gray-200 px-3 py-2 rounded">
                Bugün veya geçmiş günler için tarih seçerek günlük yazabilir ya da
                mevcut günlüğünü düzenleyebilirsin.
              </p>

              {savedBanner && (
                <div className="p-3 bg-[#E6F0EC] border border-[#3A7D6B]/40 text-xs text-[#2E6556] rounded">
                  {savedBanner}
                </div>
              )}

              {errorBanner && (
                <div className="p-3 bg-red-50 border border-red-300 text-xs text-red-800 rounded">
                  {errorBanner}
                </div>
              )}

              {showGentleSupport && (
                <div className="p-3 bg-[#F9F8F4] border border-[#3A7D6B] text-xs text-gray-800 rounded space-y-1">
                  <p className="font-bold text-[#1E3A4C]">Yalnız değilsin.</p>
                  <p>
                    Bugün zorlandığını fark ettik. Acil bir destek ihtiyacında{" "}
                    <b>112</b> veya uzmanınla doğrudan iletişime geçebilirsin.
                  </p>
                </div>
              )}

              <form onSubmit={handleSaveJournal} className="space-y-3">
                <textarea
                  required
                  rows={7}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Nasıl hissediyorsun? Bugün neler yaşadın?"
                  className="w-full p-3 border border-gray-400 rounded text-base leading-relaxed bg-[#F9F8F4]"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting || !content.trim()}
                    className="px-5 py-2 bg-[#3A7D6B] hover:bg-[#2E6556] text-white text-sm font-bold rounded disabled:opacity-60"
                  >
                    {submitting
                      ? "Kaydediliyor..."
                      : hasSelectedEntry
                        ? "Günlüğü Güncelle"
                        : "Günlüğü Kaydet"}
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white border border-gray-300 rounded-md p-5 space-y-3">
              <h3 className="text-base font-bold text-[#1E3A4C]">
                Önceki Günlüklerim ({pastJournals.length})
              </h3>
              {pastJournals.length === 0 ? (
                <p className="text-xs text-gray-600">
                  Geçmiş günlere ait kilitli günlük bulunmuyor.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto">
                  {pastJournals.map((j) => (
                    <div
                      key={j.id}
                      className="p-3 bg-[#F9F8F4] border border-gray-200 rounded text-sm space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[#3A7D6B]">
                          {j.entryDate}
                        </span>
                        <span className="text-[11px] text-gray-500 font-bold">
                          Kilitli • Rapor Oluşturuldu
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-gray-800">{j.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Sağ: Uzman Notları + Planlı Görüşmeler + Tracksheet */}
          <section className="lg:col-span-5 space-y-6">
            <div className="bg-[#E6F0EC] border border-[#3A7D6B]/40 rounded-md p-5 space-y-3">
              <h2 className="text-base font-bold text-[#1E3A4C]">
                Uzmanın Yazdıkları
              </h2>
              {feedbacks.length === 0 ? (
                <p className="text-xs text-gray-700">
                  Uzmanınız henüz yeni bir geri bildirim yazmadı.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {feedbacks.map((fb) => (
                    <div
                      key={fb.id}
                      className="p-3 bg-white border border-gray-300 rounded text-sm space-y-1"
                    >
                      <p className="font-mono text-xs text-[#3A7D6B] font-bold">
                        {fb.targetDate}
                      </p>
                      <p>{fb.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-gray-300 rounded-md p-5 space-y-3">
              <h2 className="text-base font-bold text-[#1E3A4C]">
                Planlı Görüşmelerim ({appointments.length})
              </h2>
              {appointments.length === 0 ? (
                <p className="text-xs text-gray-600">
                  Uzmanınız tarafından planlanmış yaklaşan bir görüşme bulunmuyor.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {appointments.map((a) => (
                    <div
                      key={a.id}
                      className="p-2.5 bg-indigo-50/70 border border-indigo-300 rounded text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#1E3A4C]">{a.title}</span>
                        <span className="font-mono font-bold text-indigo-800">
                          {a.appointmentDate} • {a.appointmentTime}
                        </span>
                      </div>
                      {a.notes && <p className="text-gray-700">{a.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-gray-300 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#1E3A4C]">
                  Günlük Takip ve Görüşme Takvimi
                </h2>
                <span className="text-xs font-bold text-gray-600">
                  {tracksheet.monthLabel}
                </span>
              </div>

              <div className="text-xs bg-[#F9F8F4] border border-gray-200 p-3 rounded space-y-1">
                <p>
                  Bu ay{" "}
                  <b className="text-[#3A7D6B]">{tracksheet.writtenThisMonth} gün</b>{" "}
                  kendine zaman ayırdın.
                </p>
                <p className="text-gray-700 italic">{dailyMotivation}</p>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-gray-600">
                {WEEKDAYS_TR.map((day) => (
                  <div key={day}>{day}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {Array.from({ length: tracksheet.leadingBlanks }).map((_, i) => (
                  <div key={`blank-${i}`} />
                ))}
                {tracksheet.days.map((d) => {
                  const dayAppts = appointments.filter(
                    (a) => a.appointmentDate === d.iso
                  );
                  const hasAppt = dayAppts.length > 0;
                  const titleText = [
                    d.written ? `${d.iso} - Günlük Yazıldı` : d.iso,
                    ...dayAppts.map((a) => `Görüşme: ${a.appointmentTime} (${a.title})`),
                  ].join(" | ");

                  return (
                    <button
                      key={d.iso}
                      type="button"
                      disabled={d.iso > today}
                      onClick={() => handleDateChange(d.iso)}
                      title={titleText}
                      className={`py-2 rounded text-xs font-bold border relative disabled:opacity-50 ${
                        d.written
                          ? "bg-[#3A7D6B] text-white border-[#3A7D6B]"
                          : hasAppt
                            ? "bg-indigo-50 text-indigo-900 border-indigo-400"
                            : "bg-[#F9F8F4] text-gray-600 border-gray-300 hover:bg-gray-100"
                      } ${
                        d.iso === selectedDate
                          ? "ring-2 ring-[#1E3A4C]"
                          : d.isToday
                            ? "outline-2 outline-[#1E3A4C]"
                            : ""
                      }`}
                    >
                      {d.day}
                      {hasAppt && (
                        <span
                          className={`block mx-auto mt-0.5 w-1.5 h-1.5 rounded-full ${
                            d.written ? "bg-amber-300" : "bg-indigo-600"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap justify-end gap-3 text-[11px] text-gray-600 pt-1">
                <span>■ Yeşil: Günlük Yazıldı</span>
                <span className="text-indigo-700 font-bold">● Mor Nokta: Uzman Görüşmesi</span>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
