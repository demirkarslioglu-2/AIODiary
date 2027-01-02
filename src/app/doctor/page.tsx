"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ExpertCalendarSection } from "@/components/ExpertCalendarSection";
import { SessionPrepModal } from "@/components/SessionPrepModal";
import { WeeklyReportModal } from "@/components/WeeklyReportModal";
import {
  countDoctorTodayDrafts,
  createPatientForDoctor,
  getCurrentSession,
  getTodayISO,
  listAppointments,
  listDoctorPatients,
  listDoctorReports,
  listPatientFeedbacks,
  sendDoctorFeedback,
  signOutUser,
  updateReportReviewStatus,
} from "@/lib/store";
import { SessionPrepReportData } from "@/lib/session-prep";
import { WeeklyReportData } from "@/lib/weekly-report";
import {
  AIReport,
  Appointment,
  DoctorFeedback,
  Patient,
  ReviewStatus,
  SessionUser,
} from "@/types";

function getReviewStatus(rep: AIReport): ReviewStatus {
  if (
    rep.reviewStatus === "PENDING" ||
    rep.reviewStatus === "OPENED" ||
    rep.reviewStatus === "READ"
  ) {
    return rep.reviewStatus;
  }
  if (rep.isReviewed) return "READ";
  if (rep.reviewedAt) return "OPENED";
  return "PENDING";
}

function getReviewStatusMeta(status: ReviewStatus): {
  label: string;
  badgeClass: string;
} {
  if (status === "READ") {
    return {
      label: "Okundu",
      badgeClass: "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]",
    };
  }
  if (status === "OPENED") {
    return {
      label: "Açıldı",
      badgeClass: "bg-blue-50 border-blue-300 text-blue-800",
    };
  }
  return {
    label: "Bekliyor",
    badgeClass: "bg-yellow-50 border-yellow-400 text-yellow-800",
  };
}

export default function DoctorDashboardPage() {
  const router = useRouter();
  const [session, setSessionState] = useState<SessionUser | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [reports, setReports] = useState<AIReport[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [todayDraftCount, setTodayDraftCount] = useState(0);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [patientFeedbacks, setPatientFeedbacks] = useState<DoctorFeedback[]>([]);

  // Yeni hasta tanımla
  const [newPatFirst, setNewPatFirst] = useState("");
  const [newPatLast, setNewPatLast] = useState("");
  const [createdPatient, setCreatedPatient] = useState<Patient | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Geri bildirim yazma
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);

  // Rapor inceleme penceresi
  const [activeReport, setActiveReport] = useState<AIReport | null>(null);

  // Haftalık rapor modalı (Pazartesi–Pazar)
  const [activeWeeklyReport, setActiveWeeklyReport] =
    useState<WeeklyReportData | null>(null);
  const [weeklyAvailableWeeks, setWeeklyAvailableWeeks] = useState<
    { weekStart: string; weekLabel: string; count: number }[]
  >([]);
  const [isGeneratingWeekly, setIsGeneratingWeekly] = useState(false);

  // Görüşme öncesi rapor modalı
  const [activeSessionPrep, setActiveSessionPrep] =
    useState<SessionPrepReportData | null>(null);
  const [loadingSessionPrepId, setLoadingSessionPrepId] = useState<string | null>(
    null
  );

  // Manuel Özet Oluştur (Yapay Zekâ Analizi)
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateStatus, setGenerateStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const today = getTodayISO();

  const refreshData = async (doctorId: string) => {
    const [pList, rList, drafts, apptList] = await Promise.all([
      listDoctorPatients(doctorId),
      listDoctorReports(doctorId),
      countDoctorTodayDrafts(doctorId),
      listAppointments({ doctorId }),
    ]);
    setPatients(pList);
    setReports(rList);
    setTodayDraftCount(drafts);
    setAppointments(apptList);
  };

  useEffect(() => {
    getCurrentSession().then((s) => {
      if (!s || s.role !== "DOCTOR") {
        router.replace("/login");
        return;
      }
      setSessionState(s);
      refreshData(s.id);
    });
  }, [router]);

  useEffect(() => {
    if (!selectedPatientId) {
      setPatientFeedbacks([]);
      return;
    }
    listPatientFeedbacks(selectedPatientId).then(setPatientFeedbacks);
  }, [selectedPatientId]);

  const patientMap = useMemo(() => {
    const m = new Map<string, Patient>();
    patients.forEach((p) => m.set(p.id, p));
    return m;
  }, [patients]);

  // 2.A: Kırmızı bayrak (Red Flag) öncelikli son raporlar
  // (Bugünkü günlükler gece 00:00'da rapora dönüştüğü için en güncel oluşan raporları öncelikli listeler)
  const latestReports = useMemo(() => {
    if (reports.length === 0) return [];
    const latestDate = reports[0].entryDate;
    return reports
      .filter((r) => r.entryDate === latestDate || getReviewStatus(r) !== "READ")
      .sort((a, b) => {
        if (a.isRedFlag !== b.isRedFlag) return a.isRedFlag ? -1 : 1;
        const sa = getReviewStatus(a) === "READ" ? 1 : 0;
        const sb = getReviewStatus(b) === "READ" ? 1 : 0;
        if (sa !== sb) return sa - sb;
        return b.entryDate.localeCompare(a.entryDate);
      });
  }, [reports]);

  const selectedPatient = selectedPatientId
    ? patientMap.get(selectedPatientId) || null
    : null;

  const selectedPatientReports = useMemo(() => {
    if (!selectedPatientId) return [];
    return reports
      .filter((r) => r.patientId === selectedPatientId)
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
  }, [reports, selectedPatientId]);

  const handleLogout = async () => {
    await signOutUser();
    router.push("/login");
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    const res = await createPatientForDoctor({
      doctorId: session.id,
      firstName: newPatFirst,
      lastName: newPatLast,
    });
    if (res.patient) {
      setCreatedPatient(res.patient);
      setNewPatFirst("");
      setNewPatLast("");
      await refreshData(session.id);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  // Rapor açıldığında sadece "Bekliyor" ise "Açıldı" yap; otomatik "Okundu" olmasın
  const handleOpenReport = async (report: AIReport) => {
    const currentStatus = getReviewStatus(report);
    if (currentStatus === "PENDING" && session) {
      const nextStatus: ReviewStatus = "OPENED";
      const updated = {
        ...report,
        reviewStatus: nextStatus,
        isReviewed: false,
        reviewedAt: new Date().toISOString(),
      };
      setActiveReport(updated);
      setReports((prev) =>
        prev.map((r) => (r.id === report.id ? updated : r))
      );
      await updateReportReviewStatus(report.id, nextStatus);
      await refreshData(session.id);
    } else {
      setActiveReport(report);
    }
  };

  // Doktor küçük kutucuğu tikleyerek "Okundu" durumunu manuel belirler
  const handleToggleReadStatus = async (report: AIReport, checked: boolean) => {
    if (!session) return;
    const nextStatus: ReviewStatus = checked ? "READ" : "OPENED";
    const updated: AIReport = {
      ...report,
      reviewStatus: nextStatus,
      isReviewed: nextStatus === "READ",
      reviewedAt: new Date().toISOString(),
    };
    setReports((prev) => prev.map((r) => (r.id === report.id ? updated : r)));
    setActiveReport((prev) => (prev && prev.id === report.id ? updated : prev));
    await updateReportReviewStatus(report.id, nextStatus);
    await refreshData(session.id);
  };

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !selectedPatient || !feedbackText.trim()) return;
    await sendDoctorFeedback({
      doctorId: session.id,
      patientId: selectedPatient.id,
      message: feedbackText,
      targetDate: today,
    });
    setFeedbackText("");
    setFeedbackSent(true);
    setTimeout(() => setFeedbackSent(false), 3000);
    const updated = await listPatientFeedbacks(selectedPatient.id);
    setPatientFeedbacks(updated);
  };

  const handleGenerateSummaries = async (
    targetPatientId?: string,
    options?: { force?: boolean; latestOnly?: boolean; journalId?: string }
  ) => {
    if (!session || isGenerating) return;
    setIsGenerating(true);
    setGenerateStatus({
      ok: true,
      message: "Analiz işi başlatılıyor...",
    });
    try {
      const startRes = await fetch("/api/reports/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: session.id,
          patientId: targetPatientId,
          force: options?.force ?? false,
          latestOnly: options?.latestOnly ?? false,
          journalId: options?.journalId,
        }),
      });
      const startJson = await startRes.json();

      if (!startRes.ok || !startJson.ok) {
        setGenerateStatus({
          ok: false,
          message: startJson.message || "Analiz işi başlatılamadı.",
        });
        return;
      }

      const jobs: { jobId: string; journalId: string; entryDate: string; stage: string }[] =
        Array.isArray(startJson.jobs) ? startJson.jobs : [];

      if (jobs.length === 0) {
        setGenerateStatus({
          ok: true,
          message: startJson.message || "Özet oluşturulacak günlük bulunmuyor.",
        });
        return;
      }

      let doneCount = 0;
      let lastLlmWarning: string | null = null;
      const errors: string[] = [];

      for (let idx = 0; idx < jobs.length; idx++) {
        const job = jobs[idx];
        const prefix =
          jobs.length > 1 ? `[${idx + 1}/${jobs.length} - ${job.entryDate}] ` : "";

        setGenerateStatus({
          ok: true,
          message: `${prefix}${job.stage || "Analiz kuyruğa alındı..."}`,
        });

        let finished = false;
        while (!finished) {
          await new Promise((resolve) => setTimeout(resolve, 3000));

          const pollRes = await fetch("/api/reports/jobs/poll", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jobId: job.jobId,
              journalId: job.journalId,
            }),
          });
          const pollJson = await pollRes.json().catch(() => null);

          if (!pollJson) {
            setGenerateStatus({
              ok: true,
              message: `${prefix}Sunucu durumu kontrol ediliyor...`,
            });
            continue;
          }

          if (pollJson.status === "done") {
            doneCount++;
            if (pollJson.llmWarning) {
              lastLlmWarning = pollJson.llmWarning;
            }
            finished = true;
          } else if (pollJson.status === "error") {
            errors.push(
              `${prefix}${pollJson.message || "Analiz sırasında hata oluştu."}`
            );
            finished = true;
          } else {
            setGenerateStatus({
              ok: true,
              message: `${prefix}${pollJson.stage || "Analiz sürüyor..."}`,
            });
          }
        }
      }

      await refreshData(session.id);
      if (options?.journalId) {
        const updatedReports = await listDoctorReports(session.id);
        const refreshed = updatedReports.find(
          (r) => r.journalId === options.journalId
        );
        if (refreshed) {
          setActiveReport(refreshed);
        }
      }

      if (errors.length > 0 && doneCount === 0) {
        setGenerateStatus({
          ok: false,
          message: errors[0],
        });
      } else if (lastLlmWarning) {
        setGenerateStatus({
          ok: true,
          message: `${doneCount} adet günlük DEF-1 ile analiz edildi (özet oluşturulurken geçici bir aksaklık yaşandı).`,
        });
      } else if (errors.length > 0) {
        setGenerateStatus({
          ok: true,
          message: `${doneCount} rapor oluşturuldu, ${errors.length} hata oluştu: ${errors[0]}`,
        });
      } else {
        setGenerateStatus({
          ok: true,
          message: `${doneCount} adet günlük için DEF-1 duygu analizi ve özet raporu oluşturuldu.`,
        });
      }
    } catch {
      setGenerateStatus({
        ok: false,
        message: "Sunucuya bağlanılırken bir hata oluştu.",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateWeeklyReport = async (
    targetPatientId: string,
    weekStart?: string
  ) => {
    if (!session || isGeneratingWeekly) return;
    setIsGeneratingWeekly(true);
    setGenerateStatus({
      ok: true,
      message: "Pazartesi–Pazar haftalık raporu ve grafikleri hazırlanıyor...",
    });
    try {
      const res = await fetch("/api/reports/weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: session.id,
          patientId: targetPatientId,
          weekStart,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.weeklyReport) {
        setGenerateStatus({
          ok: false,
          message: json.message || "Haftalık rapor oluşturulamadı.",
        });
        return;
      }
      setActiveWeeklyReport(json.weeklyReport as WeeklyReportData);
      setWeeklyAvailableWeeks(
        Array.isArray(json.availableWeeks) ? json.availableWeeks : []
      );
      setGenerateStatus(null);
    } catch {
      setGenerateStatus({
        ok: false,
        message: "Haftalık rapor oluşturulurken bağlantı hatası oluştu.",
      });
    } finally {
      setIsGeneratingWeekly(false);
    }
  };

  const handleOpenSessionPrep = async (appointment: Appointment) => {
    if (!session || loadingSessionPrepId) return;
    setLoadingSessionPrepId(appointment.id);
    setGenerateStatus({
      ok: true,
      message: "Önceki görüşmeden beri yaşananlar için görüşme öncesi rapor hazırlanıyor...",
    });
    try {
      const res = await fetch("/api/reports/session-prep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: appointment.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.sessionReport) {
        setGenerateStatus({
          ok: false,
          message: json.message || "Görüşme öncesi rapor oluşturulamadı.",
        });
        return;
      }
      setActiveSessionPrep(json.sessionReport as SessionPrepReportData);
      setGenerateStatus(null);
    } catch {
      setGenerateStatus({
        ok: false,
        message: "Görüşme öncesi rapor oluşturulurken bağlantı hatası oluştu.",
      });
    } finally {
      setLoadingSessionPrepId(null);
    }
  };

  if (!session) return null;

  return (
    <div className="min-h-screen bg-[#F9F8F4] text-[#222222]">
      {/* Üst Bar: Sol üst küçük doktor profili, sağ üst hasta dropdown */}
      <header className="bg-white border-b border-gray-300">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Sol Üst: Küçük Doktor Profili */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSelectedPatientId("")}
              className="w-9 h-9 rounded bg-[#1E3A4C] text-white font-bold text-xs flex items-center justify-center"
              title="Dashboard'a Dön"
            >
              {session.firstName[0]}
              {session.lastName[0]}
            </button>
            <div className="leading-tight">
              <p className="text-sm font-bold text-[#1E3A4C]">
                Uzm. {session.firstName} {session.lastName}
              </p>
              <p className="text-xs text-gray-600">{session.email}</p>
            </div>
          </div>

          {/* Sağ Üst: Danışan Seç Dropdown + Çıkış */}
          <div className="flex items-center gap-2">
            <select
              aria-label="Danışan Seçiniz"
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="px-2.5 py-1.5 border border-gray-400 rounded text-sm bg-white text-[#1E3A4C] font-bold"
            >
              <option value="">-- Genel Dashboard (Danışan Seç) --</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName} ({p.patientCode})
                </option>
              ))}
            </select>

            <button
              onClick={handleLogout}
              className="px-3 py-1.5 border border-gray-400 rounded text-xs font-bold text-gray-700 hover:bg-gray-100"
            >
              Çıkış
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6">
        {!selectedPatient ? (
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Sol: Güncel Raporlar */}
            <section className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-300 pb-2">
                <h1 className="text-lg font-bold text-[#1E3A4C]">
                  Güncel Raporlar ({latestReports.length})
                </h1>
                <span className="text-xs font-mono text-gray-600">{today}</span>
              </div>

              <div className="p-3 bg-[#E6F0EC] border border-[#3A7D6B]/30 rounded flex flex-wrap items-center justify-between gap-3 text-xs text-gray-800">
                <div>
                  Bugün bekleyen <b>{todayDraftCount}</b> taslak günlük var. Bekleyen
                  günlükleri yapay zekâ modeliyle analiz edip rapor oluşturabilirsiniz.
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleGenerateSummaries()}
                    disabled={isGenerating}
                    className="px-3.5 py-1.5 bg-[#1E3A4C] hover:bg-[#162C3A] disabled:opacity-60 text-white font-bold rounded whitespace-nowrap"
                  >
                    {isGenerating ? "Özetler Oluşturuluyor..." : "Özet Oluştur"}
                  </button>
                  <button
                    onClick={() =>
                      handleGenerateSummaries(undefined, {
                        force: true,
                        latestOnly: true,
                      })
                    }
                    disabled={isGenerating}
                    className="px-3.5 py-1.5 bg-[#3A7D6B] hover:bg-[#2E6556] disabled:opacity-60 text-white font-bold rounded whitespace-nowrap"
                  >
                    {isGenerating ? "Oluşturuluyor..." : "Bir Daha Özet Oluştur"}
                  </button>
                  <button
                    onClick={() => {
                      const targetId =
                        latestReports[0]?.patientId || patients[0]?.id;
                      if (targetId) handleGenerateWeeklyReport(targetId);
                    }}
                    disabled={
                      isGeneratingWeekly ||
                      (latestReports.length === 0 && patients.length === 0)
                    }
                    className="px-3.5 py-1.5 border border-[#1E3A4C] bg-white hover:bg-gray-100 disabled:opacity-60 text-[#1E3A4C] font-bold rounded whitespace-nowrap"
                  >
                    {isGeneratingWeekly
                      ? "Haftalık Hazırlanıyor..."
                      : "Haftalık Rapor Oluştur"}
                  </button>
                </div>
              </div>

              {generateStatus && (
                <div
                  className={`p-3 rounded border text-xs font-medium ${
                    generateStatus.ok
                      ? "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]"
                      : "bg-red-50 border-[#C85A53] text-[#9E3E38]"
                  }`}
                >
                  {generateStatus.message}
                </div>
              )}

              {latestReports.length === 0 ? (
                <div className="bg-white border border-gray-300 rounded-md p-6 text-sm text-gray-600">
                  Henüz oluşturulmuş rapor bulunmuyor.
                </div>
              ) : (
                <div className="space-y-3">
                  {latestReports.map((rep) => {
                    const pat = patientMap.get(rep.patientId);
                    return (
                      <div
                        key={rep.id}
                        className={`border rounded-md p-4 space-y-2 ${
                          rep.isRedFlag
                            ? "bg-red-50/70 border-[#C85A53]"
                            : "bg-white border-gray-300"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setSelectedPatientId(rep.patientId)}
                              className="font-bold text-[#1E3A4C] underline"
                            >
                              {pat ? `${pat.firstName} ${pat.lastName}` : "Danışan"}
                            </button>
                            {rep.isRedFlag && (
                              <span className="px-2 py-0.5 bg-[#C85A53] text-white text-xs font-bold rounded">
                                YÜKSEK ÖNCELİK
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <label
                              className="inline-flex items-center gap-1.5 text-xs text-gray-700 cursor-pointer select-none"
                              title="Okundu olarak işaretle"
                            >
                              <input
                                type="checkbox"
                                checked={getReviewStatus(rep) === "READ"}
                                onChange={(e) =>
                                  handleToggleReadStatus(rep, e.target.checked)
                                }
                                className="w-3.5 h-3.5 accent-[#3A7D6B] cursor-pointer"
                              />
                              <span>Okundu</span>
                            </label>
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded border ${
                                getReviewStatusMeta(getReviewStatus(rep)).badgeClass
                              }`}
                            >
                              {getReviewStatusMeta(getReviewStatus(rep)).label}
                            </span>
                          </div>
                        </div>

                        {rep.isRedFlag && rep.redFlagReason && (
                          <p className="text-xs font-bold text-[#9E3E38]">
                            Uyarı: {rep.redFlagReason}
                          </p>
                        )}

                        <p className="text-sm text-gray-800">{rep.summary}</p>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-200 text-xs">

                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() =>
                                handleGenerateWeeklyReport(rep.patientId)
                              }
                              disabled={isGeneratingWeekly}
                              className="px-2.5 py-1 border border-[#1E3A4C] rounded text-[#1E3A4C] font-bold hover:bg-gray-100 disabled:opacity-60"
                            >
                              Haftalık Rapor
                            </button>
                            <button
                              onClick={() => setSelectedPatientId(rep.patientId)}
                              className="px-2.5 py-1 border border-gray-400 rounded text-gray-800 hover:bg-gray-100"
                            >
                              Geri Bildirim Yaz
                            </button>
                            <button
                              onClick={() => handleOpenReport(rep)}
                              className="px-3 py-1 bg-[#3A7D6B] hover:bg-[#2E6556] text-white font-bold rounded"
                            >
                              Raporu / PDF Aç
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Sağ: Görüşme Takvimi + Danışan Tanımla */}
            <section className="lg:col-span-5 space-y-4">
              <ExpertCalendarSection
                doctorId={session.id}
                todayISO={today}
                patients={patients}
                appointments={appointments}
                loadingSessionPrepId={loadingSessionPrepId}
                onAppointmentsChanged={() => refreshData(session.id)}
                onOpenSessionPrep={handleOpenSessionPrep}
              />

              <div className="bg-white border border-gray-300 rounded-md p-5 space-y-4">
                <h2 className="text-lg font-bold text-[#1E3A4C]">Danışan Tanımla</h2>
                <p className="text-xs text-gray-600">
                  Yeni danışan eklediğinizde otomatik bir Danışan ID üretilir. Danışan bu
                  ID ile hesabını uzmanına bağlar.
                </p>

                <form onSubmit={handleCreatePatient} className="space-y-3">
                  <input
                    required
                    value={newPatFirst}
                    onChange={(e) => setNewPatFirst(e.target.value)}
                    placeholder="Danışan Adı"
                    className="w-full px-3 py-2 border border-gray-400 rounded text-sm"
                  />
                  <input
                    required
                    value={newPatLast}
                    onChange={(e) => setNewPatLast(e.target.value)}
                    placeholder="Danışan Soyadı"
                    className="w-full px-3 py-2 border border-gray-400 rounded text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 bg-[#1E3A4C] hover:bg-[#162C3A] text-white text-sm font-bold rounded"
                  >
                    Danışan Tanımla ve ID Üret
                  </button>
                </form>

                {createdPatient && (
                  <div className="p-3 bg-[#E6F0EC] border border-[#3A7D6B]/40 rounded text-xs space-y-1">
                    <p className="font-bold text-[#1E3A4C]">
                      Oluşturulan Danışan: {createdPatient.firstName}{" "}
                      {createdPatient.lastName}
                    </p>
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sm">
                        ID: {createdPatient.patientCode}
                      </span>
                      <button
                        onClick={() => handleCopyCode(createdPatient.patientCode)}
                        className="underline font-bold text-[#3A7D6B]"
                      >
                        {copiedCode === createdPatient.patientCode
                          ? "Kopyalandı"
                          : "Kopyala"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-gray-200 space-y-2">
                  <p className="text-xs font-bold text-gray-700">
                    Danışanlarınız ({patients.length})
                  </p>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {patients.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-2 border border-gray-200 rounded text-xs bg-[#F9F8F4]"
                      >
                        <div>
                          <button
                            onClick={() => setSelectedPatientId(p.id)}
                            className="font-bold text-[#1E3A4C] underline block text-left"
                          >
                            {p.firstName} {p.lastName}
                          </button>
                          <span className="font-mono text-gray-600">{p.patientCode}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-gray-600">
                            {p.isRegistered ? "Kayıtlı" : "Bekliyor"}
                          </span>
                          <button
                            onClick={() => handleCopyCode(p.patientCode)}
                            className="px-2 py-0.5 border border-gray-400 rounded bg-white"
                          >
                            {copiedCode === p.patientCode ? "OK" : "ID"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>
        ) : (
          /* DANIŞAN SEÇİLDİĞİNDE AÇILAN EKRAN */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-3">
              <div>
                <h1 className="text-xl font-bold text-[#1E3A4C]">
                  Danışan: {selectedPatient.firstName} {selectedPatient.lastName}
                </h1>
                <p className="text-xs text-gray-600">
                  Danışan ID: <span className="font-mono">{selectedPatient.patientCode}</span>{" "}
                  | {selectedPatient.isRegistered ? selectedPatient.email : "Henüz kayıt olmadı"}
                </p>
              </div>
              <button
                onClick={() => setSelectedPatientId("")}
                className="px-3 py-1.5 border border-gray-400 rounded text-xs font-bold bg-white hover:bg-gray-100"
              >
                ← Dashboard&apos;a Dön
              </button>
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              {/* Bugün İçin Geri Bildirim Yaz */}
              <section className="lg:col-span-5 bg-white border border-gray-300 rounded-md p-5 space-y-4">
                <h2 className="text-base font-bold text-[#1E3A4C]">
                  Bugün İçin Geri Bildirim Yaz
                </h2>

                {feedbackSent && (
                  <div className="p-2.5 bg-[#E6F0EC] border border-[#3A7D6B]/40 text-xs text-[#2E6556] rounded">
                    Geri bildirim danışana gönderildi.
                  </div>
                )}

                <form onSubmit={handleSendFeedback} className="space-y-3">
                  <textarea
                    required
                    rows={5}
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    placeholder="Danışan için bugünkü notunuzu yazın..."
                    className="w-full p-2.5 border border-gray-400 rounded text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 bg-[#3A7D6B] hover:bg-[#2E6556] text-white text-sm font-bold rounded"
                  >
                    Geri Bildirimi Gönder
                  </button>
                </form>

                <div className="pt-3 border-t border-gray-200 space-y-2">
                  <p className="text-xs font-bold text-gray-700">
                    Gönderilen Önceki Notlar ({patientFeedbacks.length})
                  </p>
                  {patientFeedbacks.length === 0 ? (
                    <p className="text-xs text-gray-500">Henüz not yazılmamış.</p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {patientFeedbacks.map((fb) => (
                        <div
                          key={fb.id}
                          className="p-2.5 bg-[#E6F0EC] border border-[#3A7D6B]/30 rounded text-xs space-y-1"
                        >
                          <p className="font-mono text-[11px] text-gray-600">
                            {fb.targetDate}
                          </p>
                          <p>{fb.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-gray-200">
                  <ExpertCalendarSection
                    doctorId={session.id}
                    todayISO={today}
                    patients={patients}
                    fixedPatientId={selectedPatient.id}
                    appointments={appointments}
                    loadingSessionPrepId={loadingSessionPrepId}
                    onAppointmentsChanged={() => refreshData(session.id)}
                    onOpenSessionPrep={handleOpenSessionPrep}
                  />
                </div>
              </section>

              {/* Danışan Raporları Menüsü */}
              <section className="lg:col-span-7 bg-white border border-gray-300 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[#1E3A4C]">
                    Danışan Raporları ({selectedPatientReports.length})
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleGenerateSummaries(selectedPatient.id)}
                      disabled={isGenerating}
                      className="px-3 py-1.5 bg-[#1E3A4C] hover:bg-[#162C3A] disabled:opacity-60 text-white text-xs font-bold rounded"
                    >
                      {isGenerating ? "Oluşturuluyor..." : "Özet Oluştur"}
                    </button>
                    <button
                      onClick={() =>
                        handleGenerateSummaries(selectedPatient.id, {
                          force: true,
                          latestOnly: true,
                        })
                      }
                      disabled={isGenerating}
                      className="px-3 py-1.5 bg-[#3A7D6B] hover:bg-[#2E6556] disabled:opacity-60 text-white text-xs font-bold rounded"
                    >
                      {isGenerating ? "Oluşturuluyor..." : "Bir Daha Özet Oluştur"}
                    </button>
                    <button
                      onClick={() =>
                        handleGenerateWeeklyReport(selectedPatient.id)
                      }
                      disabled={isGeneratingWeekly}
                      className="px-3 py-1.5 border border-[#1E3A4C] bg-white hover:bg-gray-100 disabled:opacity-60 text-[#1E3A4C] text-xs font-bold rounded"
                    >
                      {isGeneratingWeekly
                        ? "Hazırlanıyor..."
                        : "Haftalık Rapor Oluştur"}
                    </button>
                  </div>
                </div>

                {generateStatus && (
                  <div
                    className={`p-2.5 rounded border text-xs font-medium ${
                      generateStatus.ok
                        ? "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]"
                        : "bg-red-50 border-[#C85A53] text-[#9E3E38]"
                    }`}
                  >
                    {generateStatus.message}
                  </div>
                )}

                {selectedPatientReports.length === 0 ? (
                  <p className="text-sm text-gray-600">Bu danışana ait rapor yok.</p>
                ) : (
                  <div className="space-y-3">
                    {selectedPatientReports.map((rep) => (
                      <div
                        key={rep.id}
                        className={`p-3.5 border rounded space-y-2 ${
                          rep.isRedFlag
                            ? "bg-red-50/70 border-[#C85A53]"
                            : "bg-[#F9F8F4] border-gray-300"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold">{rep.entryDate}</span>
                            <span>- {rep.moodLabel}</span>
                            {rep.isRedFlag && (
                              <span className="px-1.5 py-0.5 bg-[#C85A53] text-white font-bold rounded text-[10px]">
                                KIRMIZI BAYRAK
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <label
                              className="inline-flex items-center gap-1 text-[11px] text-gray-700 cursor-pointer select-none"
                              title="Okundu olarak işaretle"
                            >
                              <input
                                type="checkbox"
                                checked={getReviewStatus(rep) === "READ"}
                                onChange={(e) =>
                                  handleToggleReadStatus(rep, e.target.checked)
                                }
                                className="w-3.5 h-3.5 accent-[#3A7D6B] cursor-pointer"
                              />
                              <span>Okundu</span>
                            </label>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                                getReviewStatusMeta(getReviewStatus(rep)).badgeClass
                              }`}
                            >
                              {getReviewStatusMeta(getReviewStatus(rep)).label}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-gray-800">{rep.summary}</p>

                        <div className="flex items-center justify-end text-xs pt-1">
                          <button
                            onClick={() => handleOpenReport(rep)}
                            className="px-3 py-1 bg-[#1E3A4C] text-white font-bold rounded"
                          >
                            Raporu Oku / PDF
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Rapor Detay & PDF Penceresi */}
      {activeReport && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white border border-gray-400 rounded-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-300 pb-2">
              <div>
                <h3 className="text-lg font-bold text-[#1E3A4C]">
                  Analiz Raporu ({activeReport.entryDate})
                </h3>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-gray-600">
                  <span>Duygu Durumu: {activeReport.moodLabel}</span>
                  <span>|</span>
                  <span
                    className={`font-bold px-2 py-0.5 rounded border ${
                      getReviewStatusMeta(getReviewStatus(activeReport)).badgeClass
                    }`}
                  >
                    {getReviewStatusMeta(getReviewStatus(activeReport)).label}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-gray-800 cursor-pointer select-none ml-1">
                    <input
                      type="checkbox"
                      checked={getReviewStatus(activeReport) === "READ"}
                      onChange={(e) =>
                        handleToggleReadStatus(activeReport, e.target.checked)
                      }
                      className="w-3.5 h-3.5 accent-[#3A7D6B] cursor-pointer"
                    />
                    <span className="font-medium">Okundu olarak işaretle</span>
                  </label>
                </div>
              </div>
              <button
                onClick={() => setActiveReport(null)}
                className="text-sm font-bold text-gray-700"
              >
                Kapat [X]
              </button>
            </div>

            {activeReport.isRedFlag ? (
              <div className="p-3 bg-red-50 border border-[#C85A53] rounded text-xs text-[#9E3E38]">
                <b>Kırmızı Bayrak Uyarısı:</b> {activeReport.redFlagReason}
              </div>
            ) : (
              <div className="p-2.5 bg-[#E6F0EC] border border-[#3A7D6B]/40 rounded text-xs text-[#2E6556]">
                <b>Kırmızı Bayrak Durumu:</b> Acil klinik uyarı saptanmadı.
              </div>
            )}

            <div>
              <p className="text-xs font-bold text-gray-700 mb-1">
                Klinik Özet (DEF-1):
              </p>
              <p className="p-3 border border-gray-300 rounded bg-[#F9F8F4] text-sm">
                {activeReport.summary}
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="p-3 border border-[#3A7D6B]/40 rounded bg-[#E6F0EC]">
                <p className="text-xs font-bold text-[#2E6556] mb-1">
                  Olumlu / Koruyucu İfadeler
                </p>
                <ul className="list-disc pl-4 text-xs text-gray-800 space-y-0.5">
                  {(activeReport.positiveExpressions &&
                  activeReport.positiveExpressions.length > 0
                    ? activeReport.positiveExpressions
                    : activeReport.protectiveFactors
                  ).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 border border-[#C85A53]/40 rounded bg-red-50/70">
                <p className="text-xs font-bold text-[#9E3E38] mb-1">
                  Olumsuz / Zorlayıcı İfadeler
                </p>
                {activeReport.negativeExpressions &&
                activeReport.negativeExpressions.length > 0 ? (
                  <ul className="list-disc pl-4 text-xs text-gray-800 space-y-0.5">
                    {activeReport.negativeExpressions.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-gray-600">
                    Belirgin olumsuz ifade saptanmadı.
                  </p>
                )}
              </div>
            </div>

            {/* 8 Duygu Profili (1-5 arası; 1 ise bar ilerlemez) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-gray-700">
                8 Duygu Puanlaması (DEF-1 — 5 Üzerinden):
              </p>
              <div className="space-y-1.5 bg-[#F9F8F4] border border-gray-300 rounded p-3">
                {activeReport.emotions.map((emo) => {
                  const s =
                    emo.score > 5
                      ? Math.round(Math.max(1, Math.min(5, emo.score / 2)) * 10) / 10
                      : Math.round(Math.max(1, Math.min(5, emo.score)) * 10) / 10;
                  const widthPct = ((s - 1) / 4) * 100;
                  const barColor = emo.isPositive
                    ? "bg-[#3A7D6B]"
                    : s >= 4
                      ? "bg-[#C85A53]"
                      : s >= 3
                        ? "bg-amber-500"
                        : "bg-[#1E3A4C]";
                  const arrow =
                    emo.trend === "up" ? "↑" : emo.trend === "down" ? "↓" : "=";
                  const arrowColor =
                    emo.trend === "same"
                      ? "text-[#1E3A4C]"
                      : (emo.trend === "up" && !emo.isPositive) ||
                          (emo.trend === "down" && emo.isPositive)
                        ? "text-[#C85A53]"
                        : "text-[#3A7D6B]";

                  return (
                    <div
                      key={emo.key}
                      className="grid grid-cols-12 items-center gap-2 text-xs"
                    >
                      <span className="col-span-4 font-bold text-gray-800">
                        {emo.label}
                      </span>
                      <div className="col-span-6 h-3 bg-[#DCE6E2] rounded overflow-hidden">
                        {widthPct > 0 && (
                          <div
                            className={`h-full ${barColor}`}
                            style={{ width: `${widthPct}%` }}
                          />
                        )}
                      </div>
                      <span className="col-span-2 text-right font-mono font-bold">
                        {s}/5 <span className={arrowColor}>{arrow}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Duygu–Olay Eşleşmesi (Puan >= 3.0) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-gray-700">
                Duygu–Olay Eşleşmesi (Puan ≥ 3.0):
              </p>
              {activeReport.emotionEventMatches &&
              activeReport.emotionEventMatches.length > 0 ? (
                <div className="space-y-2">
                  {activeReport.emotionEventMatches.map((m, i) => (
                    <div
                      key={`${m.emotionKey}-${i}`}
                      className={`p-2.5 border rounded text-xs space-y-1 ${
                        m.score >= 4 && m.emotionKey !== "hope"
                          ? "bg-red-50/70 border-[#C85A53]/50"
                          : "bg-[#F9F8F4] border-gray-300"
                      }`}
                    >
                      <p className="font-bold text-[#1E3A4C]">
                        {m.emotionLabel} ({m.score}/5)
                      </p>
                      <p className="text-gray-800">{m.eventSentence}</p>
                      {m.sourceExcerpt && (
                        <p className="text-[11px] text-gray-500 italic">
                          Kaynak: &ldquo;{m.sourceExcerpt}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">
                  Puanı 3.0 veya üzerinde olan bir duygu için eşleşme kaydı bulunmuyor.
                </p>
              )}
            </div>

            <div className="p-3 border border-[#3A7D6B]/40 rounded bg-[#E6F0EC] text-xs space-y-1">
              <p className="font-bold text-[#1E3A4C]">
                Psikolog Görüşmesi Değerlendirmesi:
              </p>
              <p className="text-gray-800">{activeReport.psychologistRecommendation}</p>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-700 mb-1">
                Danışanın Yazdığı Tam Metin:
              </p>
              <p className="p-3 border border-gray-300 rounded bg-white text-sm whitespace-pre-wrap">
                {activeReport.fullText}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200">
              <span className="text-xs text-gray-600">
                AIODiary DEF-1 klinik izlem raporu
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    handleGenerateSummaries(activeReport.patientId, {
                      force: true,
                      journalId: activeReport.journalId,
                    })
                  }
                  disabled={isGenerating}
                  className="px-3.5 py-2 border border-[#1E3A4C] text-[#1E3A4C] hover:bg-gray-100 disabled:opacity-60 text-xs font-bold rounded"
                >
                  {isGenerating ? "Oluşturuluyor..." : "Bir Daha Özet Oluştur"}
                </button>
                <a
                  href={`/api/reports/${activeReport.id}/log`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 bg-[#1E3A4C] hover:bg-[#162C3A] text-white text-xs font-bold rounded"
                >
                  Sliding Window Log (.txt)
                </a>
                <a
                  href={activeReport.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 bg-[#3A7D6B] hover:bg-[#2E6556] text-white text-xs font-bold rounded"
                >
                  PDF Raporunu Aç / İndir
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Haftalık Rapor Modalı (Pazartesi–Pazar) */}
      {activeWeeklyReport && (
        <WeeklyReportModal
          report={activeWeeklyReport}
          availableWeeks={weeklyAvailableWeeks}
          loadingWeek={isGeneratingWeekly}
          onSelectWeek={(weekStart) =>
            handleGenerateWeeklyReport(activeWeeklyReport.patientId, weekStart)
          }
          onClose={() => setActiveWeeklyReport(null)}
        />
      )}
      {/* Görüşme Öncesi Hazırlık Raporu Modalı */}
      {activeSessionPrep && (
        <SessionPrepModal
          report={activeSessionPrep}
          onClose={() => setActiveSessionPrep(null)}
        />
      )}
    </div>
  );
}
