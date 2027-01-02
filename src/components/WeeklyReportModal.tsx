"use client";

import { useState } from "react";
import { WeeklyReportData } from "@/lib/weekly-report";
import { EmotionKey } from "@/types";

interface WeekOption {
  weekStart: string;
  weekLabel: string;
  count: number;
}

interface WeeklyReportModalProps {
  report: WeeklyReportData;
  availableWeeks: WeekOption[];
  loadingWeek: boolean;
  onSelectWeek: (weekStart: string) => void;
  onClose: () => void;
}

const LINE_SERIES: { key: EmotionKey; label: string; color: string }[] = [
  { key: "stressAnxiety", label: "Stres ve Kaygı", color: "#C85A53" },
  { key: "sadness", label: "Üzüntü", color: "#2E6DA4" },
  { key: "fearWorry", label: "Korku ve Endişe", color: "#D98A3A" },
  { key: "hope", label: "Umut", color: "#3A7D6B" },
];

export function WeeklyReportModal({
  report,
  availableWeeks,
  loadingWeek,
  onSelectWeek,
  onClose,
}: WeeklyReportModalProps) {
  const [pdfLoading, setPdfLoading] = useState(false);

  const hopeAvg =
    report.emotionStats.find((e) => e.key === "hope")?.avg ?? 1;

  const handleOpenPdf = async () => {
    setPdfLoading(true);
    try {
      const res = await fetch("/api/reports/weekly/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weeklyReport: report }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
    } finally {
      setPdfLoading(false);
    }
  };

  // SVG Çizgi Grafiği boyutları
  const svgW = 580;
  const svgH = 210;
  const padL = 36;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const stepX = plotW / 6;

  const getY = (score: number) =>
    padT + plotH - ((Math.max(1, Math.min(5, score)) - 1) / 4) * plotH;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-white border border-gray-400 rounded-md p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Başlık */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-300 pb-3">
          <div>
            <h3 className="text-lg font-bold text-[#1E3A4C]">
              Haftalık Psikososyal İzlem Raporu (Pazartesi–Pazar)
            </h3>
            <p className="text-xs text-gray-600 mt-0.5">
              Danışan: <b>{report.patientName}</b> ({report.patientCode}) |{" "}
              <span className="font-mono">{report.weekLabel}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {availableWeeks.length > 1 && (
              <select
                value={report.weekStart}
                disabled={loadingWeek}
                onChange={(e) => onSelectWeek(e.target.value)}
                className="px-2 py-1 border border-gray-400 rounded text-xs bg-white text-[#1E3A4C] font-bold"
              >
                {availableWeeks.map((w) => (
                  <option key={w.weekStart} value={w.weekStart}>
                    {w.weekLabel} ({w.count} gün)
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={onClose}
              className="text-sm font-bold text-gray-700 hover:text-black"
            >
              Kapat [X]
            </button>
          </div>
        </div>

        {loadingWeek && (
          <div className="p-2.5 bg-[#E6F0EC] border border-[#3A7D6B]/40 rounded text-xs text-[#2E6556] font-medium">
            Seçilen hafta için DEF-1 haftalık raporu hazırlanıyor...
          </div>
        )}

        {/* 3 Özet Kartı */}
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded border border-gray-300 bg-[#F9F8F4]">
            <p className="text-[11px] font-bold text-gray-500">KATILIM</p>
            <p className="text-lg font-bold text-[#1E3A4C] mt-0.5">
              {report.daysWritten} / 7 Gün
            </p>
          </div>
          <div
            className={`p-3 rounded border ${
              report.redFlagCount > 0
                ? "bg-red-50 border-[#C85A53]"
                : "bg-[#E6F0EC] border-[#3A7D6B]/40"
            }`}
          >
            <p className="text-[11px] font-bold text-gray-500">KIRMIZI BAYRAK</p>
            <p
              className={`text-lg font-bold mt-0.5 ${
                report.redFlagCount > 0 ? "text-[#C85A53]" : "text-[#2E6556]"
              }`}
            >
              {report.redFlagCount > 0
                ? `${report.redFlagCount} Gün`
                : "Saptanmadı"}
            </p>
          </div>
          <div className="p-3 rounded border border-[#3A7D6B]/40 bg-[#E6F0EC]">
            <p className="text-[11px] font-bold text-gray-500">HAFTALIK UMUT ORT.</p>
            <p className="text-lg font-bold text-[#2E6556] mt-0.5">
              {hopeAvg} / 5
            </p>
          </div>
        </div>

        {/* Genel Değerlendirme */}
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Haftalık Genel Değerlendirme (DEF-1):
          </p>
          <div className="p-3.5 border border-gray-300 rounded bg-[#F9F8F4] space-y-2 text-sm text-gray-800">
            <p>{report.overallSummary}</p>
            <p className="text-xs font-bold text-[#1E3A4C] pt-1 border-t border-gray-200">
              Değişim Eğilimi: <span className="font-normal text-gray-800">{report.trendAssessment}</span>
            </p>
          </div>
        </div>

        {/* Grafik 1: 8 Duygu Haftalık Ortalama & Zirve Bar Grafiği */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#1E3A4C]">
              Grafik 1 — 8 Duygu Haftalık Ortalama ve Zirve Puanları (1–5):
            </p>
            <span className="text-[11px] text-gray-500">
              Çubuk: Haftalık Ort. | Kırmızı Çizgi: Zirve (Max)
            </span>
          </div>
          <div className="space-y-2 bg-[#F9F8F4] border border-gray-300 rounded p-3.5">
            {report.emotionStats.map((emo) => {
              const avgPct = ((Math.max(1, Math.min(5, emo.avg)) - 1) / 4) * 100;
              const maxPct = ((Math.max(1, Math.min(5, emo.max)) - 1) / 4) * 100;
              const barColor = emo.isPositive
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
                  <span className="col-span-3 font-bold text-gray-800 truncate">
                    {emo.label}
                  </span>
                  <div className="col-span-6 h-3.5 bg-[#DCE6E2] rounded relative overflow-hidden">
                    {avgPct > 0 && (
                      <div
                        className={`h-full ${barColor} rounded`}
                        style={{ width: `${avgPct}%` }}
                      />
                    )}
                    {emo.max > emo.avg && (
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[#C85A53]"
                        style={{ left: `${Math.min(99, maxPct)}%` }}
                        title={`Zirve: ${emo.max}/5`}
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

        {/* Grafik 2: Pazartesi–Pazar Çoklu Çizgi Grafiği */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Grafik 2 — Günlük Duygu Seyri (Pazartesi–Pazar):
          </p>
          <div className="bg-[#F9F8F4] border border-gray-300 rounded p-3">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto"
              role="img"
              aria-label="Haftalık günlük duygu seyri grafiği"
            >
              {/* Yatay ızgara çizgileri 1..5 */}
              {[1, 2, 3, 4, 5].map((val) => {
                const yPos = getY(val);
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      y1={yPos}
                      x2={svgW - padR}
                      y2={yPos}
                      stroke="#D7E0DD"
                      strokeWidth={1}
                    />
                    <text
                      x={padL - 8}
                      y={yPos + 3.5}
                      textAnchor="end"
                      fontSize={10}
                      fill="#5A676E"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* X ekseni gün etiketleri */}
              {report.dailyPoints.map((pt, idx) => {
                const xPos = padL + idx * stepX;
                return (
                  <text
                    key={pt.entryDate}
                    x={xPos}
                    y={svgH - 10}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={pt.hasEntry ? "bold" : "normal"}
                    fill={pt.hasEntry ? "#1E3A4C" : "#9AA5A9"}
                  >
                    {pt.dayLabel}
                  </text>
                );
              })}

              {/* Çizgiler ve noktalar */}
              {LINE_SERIES.map((series) => {
                const pts = report.dailyPoints
                  .map((pt, idx) => {
                    const v = pt.scores[series.key];
                    if (!pt.hasEntry || typeof v !== "number") return null;
                    return { x: padL + idx * stepX, y: getY(v), v, day: pt.dayLabel };
                  })
                  .filter(
                    (p): p is { x: number; y: number; v: number; day: string } =>
                      p !== null
                  );

                const pathD = pts
                  .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
                  .join(" ");

                return (
                  <g key={series.key}>
                    {pts.length >= 2 && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={series.color}
                        strokeWidth={2.2}
                      />
                    )}
                    {pts.map((p, i) => (
                      <circle
                        key={i}
                        cx={p.x}
                        cy={p.y}
                        r={3.8}
                        fill={series.color}
                      >
                        <title>
                          {series.label} ({p.day}): {p.v}/5
                        </title>
                      </circle>
                    ))}
                  </g>
                );
              })}
            </svg>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2 border-t border-gray-200 text-xs">
              {LINE_SERIES.map((s) => (
                <div key={s.key} className="flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-2 rounded-sm"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="font-bold text-gray-700">{s.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Koruyucu Unsurlar & Klinik Dikkat */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="p-3 border border-[#3A7D6B]/40 rounded bg-[#E6F0EC]">
            <p className="text-xs font-bold text-[#2E6556] mb-1">
              Öne Çıkan Koruyucu Unsurlar
            </p>
            <ul className="list-disc pl-4 text-xs text-gray-800 space-y-1">
              {report.keyHighlights.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="p-3 border border-[#C85A53]/40 rounded bg-red-50/70">
            <p className="text-xs font-bold text-[#9E3E38] mb-1">
              Klinik Dikkat Başlıkları
            </p>
            <ul className="list-disc pl-4 text-xs text-gray-800 space-y-1">
              {report.clinicalAttention.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Psikolog Önerisi */}
        <div className="p-3 border border-[#3A7D6B]/40 rounded bg-[#E6F0EC] text-xs space-y-1">
          <p className="font-bold text-[#1E3A4C]">
            Haftalık Psikolog Desteği Değerlendirmesi:
          </p>
          <p className="text-gray-800">{report.psychologistRecommendation}</p>
        </div>

        {/* Gün Bazlı Özet */}
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-[#1E3A4C]">
            Gün Bazlı İzlem (Pazartesi–Pazar):
          </p>
          <div className="border border-gray-300 rounded divide-y divide-gray-200 text-xs">
            {report.dailyPoints.map((pt) => (
              <div
                key={pt.entryDate}
                className={`p-2.5 flex flex-col sm:flex-row sm:items-start gap-1.5 ${
                  pt.isRedFlag
                    ? "bg-red-50/70"
                    : pt.hasEntry
                      ? "bg-white"
                      : "bg-[#F9F8F4] text-gray-500"
                }`}
              >
                <span className="font-mono font-bold text-[#1E3A4C] sm:w-28 shrink-0">
                  {pt.dayLabel} ({pt.entryDate.slice(5)})
                </span>
                {pt.hasEntry ? (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-gray-800">{pt.moodLabel}</span>
                      {pt.isRedFlag && (
                        <span className="px-1.5 py-0.5 bg-[#C85A53] text-white text-[10px] font-bold rounded">
                          KIRMIZI BAYRAK
                        </span>
                      )}
                    </div>
                    <p className="text-gray-700">{pt.summary}</p>
                  </div>
                ) : (
                  <span className="italic">Günlük kaydı yok.</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Alt Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200">
          <span className="text-xs text-gray-600">
            AIODiary DEF-1 haftalık psikososyal izlem raporu
          </span>
          <div className="flex gap-2">
            <button
              onClick={handleOpenPdf}
              disabled={pdfLoading}
              className="px-4 py-2 bg-[#3A7D6B] hover:bg-[#2E6556] disabled:opacity-60 text-white text-xs font-bold rounded"
            >
              {pdfLoading ? "PDF Hazırlanıyor..." : "Haftalık PDF Aç / İndir"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
