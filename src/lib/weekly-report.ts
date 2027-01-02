import { AIReport, EmotionKey } from "@/types";

export const WEEKDAY_SHORT_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

const MONTHS_SHORT_TR = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];

export const WEEKLY_EMOTION_META: {
  key: EmotionKey;
  label: string;
  isPositive?: boolean;
}[] = [
  { key: "anger", label: "Öfke" },
  { key: "stressAnxiety", label: "Stres ve Kaygı" },
  { key: "fearWorry", label: "Korku ve Endişe" },
  { key: "sadness", label: "Üzüntü" },
  { key: "loneliness", label: "Yalnızlık" },
  { key: "deathAnxiety", label: "Ölüm Anksiyetesi" },
  { key: "guilt", label: "Suçluluk" },
  { key: "hope", label: "Umut", isPositive: true },
];

export interface WeeklyEmotionStat {
  key: EmotionKey;
  label: string;
  isPositive?: boolean;
  avg: number;
  max: number;
  min: number;
  delta: number; // Son yazılan gün - İlk yazılan gün
}

export interface WeeklyDayPoint {
  dayIndex: number; // 0=Pzt .. 6=Paz
  dayLabel: string; // Pzt .. Paz
  entryDate: string; // YYYY-MM-DD
  hasEntry: boolean;
  moodLabel?: string;
  isRedFlag?: boolean;
  psychologistNeeded?: boolean;
  summary?: string;
  scores: Partial<Record<EmotionKey, number>>;
}

export interface WeeklyReportData {
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorName: string;
  weekStart: string; // Pazartesi YYYY-MM-DD
  weekEnd: string; // Pazar YYYY-MM-DD
  weekLabel: string; // Örn: "28 Ara 2026 – 3 Oca 2027 (Pzt–Pzr)"
  daysWritten: number;
  redFlagCount: number;
  psychologistDaysCount: number;
  emotionStats: WeeklyEmotionStat[];
  dailyPoints: WeeklyDayPoint[];
  overallSummary: string;
  trendAssessment: string;
  keyHighlights: string[];
  clinicalAttention: string[];
  psychologistRecommendation: string;
  generatedByAI: boolean;
}

function parseISODateUTC(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatDateUTC(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTurkishShort(iso: string): string {
  const dt = parseISODateUTC(iso);
  return `${dt.getUTCDate()} ${MONTHS_SHORT_TR[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

/**
 * Verilen herhangi bir tarihin (YYYY-MM-DD) içinde bulunduğu Pazartesi–Pazar aralığını döndürür.
 */
export function getMondaySundayRange(referenceISO: string): {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  dates: string[];
} {
  const dt = parseISODateUTC(referenceISO);
  const utcDay = dt.getUTCDay(); // 0=Paz, 1=Pzt .. 6=Cmt
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;

  const monday = new Date(dt.getTime());
  monday.setUTCDate(monday.getUTCDate() + diffToMonday);

  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday.getTime());
    cur.setUTCDate(monday.getUTCDate() + i);
    dates.push(formatDateUTC(cur));
  }

  const weekStart = dates[0];
  const weekEnd = dates[6];
  const weekLabel = `${formatTurkishShort(weekStart)} – ${formatTurkishShort(weekEnd)} (Pzt–Pzr)`;

  return { weekStart, weekEnd, weekLabel, dates };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function buildWeeklyAnalytics(params: {
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorName: string;
  weekStartISO: string;
  reports: AIReport[];
}): WeeklyReportData {
  const range = getMondaySundayRange(params.weekStartISO);
  const reportByDate = new Map<string, AIReport>();

  for (const r of params.reports) {
    if (r.entryDate >= range.weekStart && r.entryDate <= range.weekEnd) {
      reportByDate.set(r.entryDate, r);
    }
  }

  const dailyPoints: WeeklyDayPoint[] = range.dates.map((iso, idx) => {
    const rep = reportByDate.get(iso);
    if (!rep) {
      return {
        dayIndex: idx,
        dayLabel: WEEKDAY_SHORT_TR[idx],
        entryDate: iso,
        hasEntry: false,
        scores: {},
      };
    }

    const scores: Partial<Record<EmotionKey, number>> = {};
    for (const emo of rep.emotions || []) {
      const val =
        emo.score > 5
          ? round1(Math.max(1, Math.min(5, emo.score / 2)))
          : round1(Math.max(1, Math.min(5, emo.score)));
      scores[emo.key] = val;
    }

    return {
      dayIndex: idx,
      dayLabel: WEEKDAY_SHORT_TR[idx],
      entryDate: iso,
      hasEntry: true,
      moodLabel: rep.moodLabel,
      isRedFlag: rep.isRedFlag,
      psychologistNeeded: rep.psychologistNeeded,
      summary: rep.summary,
      scores,
    };
  });

  const writtenDays = dailyPoints.filter((d) => d.hasEntry);
  const daysWritten = writtenDays.length;
  const redFlagCount = writtenDays.filter((d) => d.isRedFlag).length;
  const psychologistDaysCount = writtenDays.filter((d) => d.psychologistNeeded).length;

  const emotionStats: WeeklyEmotionStat[] = WEEKLY_EMOTION_META.map((meta) => {
    const vals = writtenDays
      .map((d) => d.scores[meta.key])
      .filter((v): v is number => typeof v === "number");

    if (vals.length === 0) {
      return {
        key: meta.key,
        label: meta.label,
        isPositive: meta.isPositive,
        avg: 1,
        max: 1,
        min: 1,
        delta: 0,
      };
    }

    const sum = vals.reduce((a, b) => a + b, 0);
    const avg = round1(sum / vals.length);
    const max = round1(Math.max(...vals));
    const min = round1(Math.min(...vals));
    const delta = vals.length >= 2 ? round1(vals[vals.length - 1] - vals[0]) : 0;

    return {
      key: meta.key,
      label: meta.label,
      isPositive: meta.isPositive,
      avg,
      max,
      min,
      delta,
    };
  });

  // Fallback (istatistiksel) haftalık klinik değerlendirme
  const negatives = emotionStats
    .filter((e) => !e.isPositive)
    .sort((a, b) => b.avg - a.avg);
  const topNeg = negatives.slice(0, 2);
  const hopeStat = emotionStats.find((e) => e.key === "hope");

  const overallSummary =
    daysWritten === 0
      ? "Bu Pazartesi–Pazar döneminde analiz edilmiş günlük kaydı bulunmamaktadır."
      : `Danışan ${range.weekLabel} döneminde toplam ${daysWritten}/7 gün günlük yazmıştır. ` +
        `Hafta genelinde en yüksek seyreden olumsuz duygular ${topNeg
          .map((e) => `${e.label} (ort. ${e.avg}/5, zirve ${e.max}/5)`)
          .join(" ve ")} olmuştur. ` +
        `Umut düzeyi hafta ortalamasında ${hopeStat?.avg ?? 1}/5 olarak ölçülmüştür.` +
        (redFlagCount > 0
          ? ` Hafta içinde ${redFlagCount} günde Kırmızı Bayrak uyarısı saptanmıştır.`
          : " Hafta boyunca acil Kırmızı Bayrak sinyali saptanmamıştır.");

  const trendAssessment =
    daysWritten < 2
      ? "Hafta içi değişim yönünü değerlendirebilmek için en az 2 günlük kayıt gereklidir."
      : (() => {
          const avgNegDelta =
            negatives.reduce((acc, e) => acc + e.delta, 0) / Math.max(1, negatives.length);
          if (avgNegDelta >= 0.4) {
            return "Hafta başına kıyasla hafta sonuna doğru olumsuz duygu yükünde artış eğilimi gözlenmiştir.";
          }
          if (avgNegDelta <= -0.4) {
            return "Hafta başına kıyasla hafta sonuna doğru olumsuz duygularda belirgin bir rahatlama gözlenmiştir.";
          }
          return "Hafta boyunca duygusal seyir genel olarak dengeli/benzer düzeyde devam etmiştir.";
        })();

  const keyHighlights: string[] = [];
  if (daysWritten >= 4) {
    keyHighlights.push(`Düzenli günlük tutma katılımı (${daysWritten}/7 gün).`);
  }
  if ((hopeStat?.avg ?? 1) >= 3) {
    keyHighlights.push(`Umut düzeyinin olumlu seyretmesi (ort. ${hopeStat?.avg}/5).`);
  }
  if (redFlagCount === 0 && daysWritten > 0) {
    keyHighlights.push("Hafta boyunca akut kriz / Kırmızı Bayrak sinyali görülmemesi.");
  }
  if (keyHighlights.length === 0 && daysWritten > 0) {
    keyHighlights.push("Danışanın duygu paylaşımını sürdürmesi takip açısından koruyucu bir unsurdur.");
  }

  const clinicalAttention: string[] = [];
  if (redFlagCount > 0) {
    clinicalAttention.push(`${redFlagCount} günde Kırmızı Bayrak uyarısı tespit edildi; öncelikli değerlendirme önerilir.`);
  }
  for (const e of negatives.filter((x) => x.avg >= 3 || x.max >= 4).slice(0, 3)) {
    clinicalAttention.push(`${e.label}: hafta ortalaması ${e.avg}/5 (zirve ${e.max}/5).`);
  }
  if (clinicalAttention.length === 0 && daysWritten > 0) {
    clinicalAttention.push("Belirgin klinik risk artışı saptanmadı; rutin izlem yeterlidir.");
  }

  const psychologistRecommendation =
    redFlagCount > 0 || psychologistDaysCount >= 3
      ? "Hafta içindeki yüksek duygusal zorlanma ve öncelikli uyarılar nedeniyle gecikmeden psikolog destek görüşmesi planlanması önerilir."
      : psychologistDaysCount >= 1
        ? "Haftanın belirli günlerinde gözlenen duygusal zorlanma nedeniyle önümüzdeki süreçte destekleyici psikolog görüşmesi değerlendirilebilir."
        : "Haftalık seyir dengelidir; mevcut hekim geri bildirimleri ve rutin günlük izlem ile devam edilmesi yeterlidir.";

  return {
    patientId: params.patientId,
    patientName: params.patientName,
    patientCode: params.patientCode,
    doctorName: params.doctorName,
    weekStart: range.weekStart,
    weekEnd: range.weekEnd,
    weekLabel: range.weekLabel,
    daysWritten,
    redFlagCount,
    psychologistDaysCount,
    emotionStats,
    dailyPoints,
    overallSummary,
    trendAssessment,
    keyHighlights,
    clinicalAttention,
    psychologistRecommendation,
    generatedByAI: false,
  };
}
