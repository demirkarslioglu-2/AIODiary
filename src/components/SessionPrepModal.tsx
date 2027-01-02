"use client";

import { useState } from "react";
import { SessionPrepReportData } from "@/lib/session-prep";

interface SessionPrepModalProps {
  report: SessionPrepReportData;
  onClose: () => void;
}

export function SessionPrepModal({ report, onClose }: SessionPrepModalProps) {
  const [pdfLoading, setPdfLoading] = useState(false);

  const handleOpenPdf = async () => {
    setPdfLoading(true);
    try {
      const res = await fetch("/api/reports/session-prep/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionReport: report }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-white border border-gray-400 rounded-md p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-300 pb-3">
          <div>
            <h3 className="text-lg font-bold text-[#1E3A4C]">
              Görüşme Öncesi Hazırlık Raporu (Olay &amp; Duygu)
            </h3>
            <p className="text-xs text-gray-600 mt-0.5">
              Danışan: <b>{report.patientName}</b> ({report.patientCode}) | Görüşme:{" "}
              <span className="font-mono font-bold">
                {report.appointmentDate} {report.appointmentTime}
              </span>
            </p>
            <p className="text-[11px] text-[#2E6556] font-medium mt-0.5">
              {report.periodLabel} • {report.daysWritten} günlük kayıt incelendi
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-sm font-bold text-gray-700 hover:text-black"
          >
            Kapat [X]
          </button>
        </div>

        {/* Genel Değerlendirme */}
        <div className="space-y-1">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Görüşme Öncesi Genel Değerlendirme (DEF-1):
          </p>
          <p className="p-3.5 border border-gray-300 rounded bg-[#F9F8F4] text-sm text-gray-800">
            {report.overallSummary}
          </p>
        </div>

        {/* Önceki Görüşmeden Beri Yaşanan Öne Çıkan Olaylar */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Önceki Görüşmeden Beri Yaşanan Öne Çıkan Olaylar:
          </p>
          {report.keyEvents.length === 0 ? (
            <p className="text-xs text-gray-500 p-3 bg-[#F9F8F4] border border-gray-200 rounded">
              Bu dönemde analiz edilmiş olay kaydı bulunmuyor.
            </p>
          ) : (
            <div className="space-y-2">
              {report.keyEvents.map((ev, i) => (
                <div
                  key={`${ev.date}-${i}`}
                  className="p-3 border border-[#1E3A4C]/30 rounded bg-[#F9F8F4] space-y-1 text-xs"
                >
                  <span className="font-mono font-bold text-[#2E6556]">
                    {ev.date || "Dönem İçi"}
                  </span>
                  <p className="text-sm text-gray-800">{ev.event}</p>
                  {ev.relatedEmotions && (
                    <p className="text-[11px] font-bold text-[#C85A53]">
                      Eşlik Eden Duygular: {ev.relatedEmotions}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Dönem Duygu Profili */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Dönem Duygu Profili (1–5 Ortalama / Zirve):
          </p>
          <p className="text-xs text-gray-700">{report.emotionalOverview}</p>
          <div className="space-y-1.5 bg-[#F9F8F4] border border-gray-300 rounded p-3">
            {report.emotionStats.map((emo) => {
              const pct = ((Math.max(1, Math.min(5, emo.avg)) - 1) / 4) * 100;
              const col = emo.isPositive
                ? "bg-[#3A7D6B]"
                : emo.avg >= 4
                  ? "bg-[#C85A53]"
                  : emo.avg >= 3
                    ? "bg-amber-500"
                    : "bg-[#1E3A4C]";
              return (
                <div
                  key={emo.key}
                  className="grid grid-cols-12 items-center gap-2 text-xs"
                >
                  <span className="col-span-4 font-bold text-gray-800">
                    {emo.label}
                  </span>
                  <div className="col-span-5 h-3 bg-[#DCE6E2] rounded overflow-hidden">
                    {pct > 0 && (
                      <div
                        className={`h-full ${col}`}
                        style={{ width: `${pct}%` }}
                      />
                    )}
                  </div>
                  <span className="col-span-3 text-right font-mono text-[11px] font-bold text-[#1E3A4C]">
                    Ort {emo.avg} / Max {emo.max}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Önerilen Konular & Klinik Dikkat */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="p-3 border border-[#3A7D6B]/40 rounded bg-[#E6F0EC]">
            <p className="text-xs font-bold text-[#2E6556] mb-1">
              Görüşmede Ele Alınması Önerilen Konular
            </p>
            <ul className="list-disc pl-4 text-xs text-gray-800 space-y-1">
              {report.suggestedTopics.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
          <div className="p-3 border border-[#C85A53]/40 rounded bg-red-50/70">
            <p className="text-xs font-bold text-[#9E3E38] mb-1">
              Klinik Dikkat Başlıkları
            </p>
            <ul className="list-disc pl-4 text-xs text-gray-800 space-y-1">
              {report.clinicalAttention.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200">
          <span className="text-xs text-gray-600">
            AIODiary DEF-1 görüşme öncesi hazırlık raporu
          </span>
          <button
            onClick={handleOpenPdf}
            disabled={pdfLoading}
            className="px-4 py-2 bg-[#3A7D6B] hover:bg-[#2E6556] disabled:opacity-60 text-white text-xs font-bold rounded"
          >
            {pdfLoading
              ? "PDF Hazırlanıyor..."
              : "Görüşme Öncesi PDF Aç / İndir"}
          </button>
        </div>
      </div>
    </div>
  );
}
