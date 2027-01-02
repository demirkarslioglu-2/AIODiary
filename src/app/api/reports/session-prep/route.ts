import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  decryptNullableText,
  decryptStringArray,
  decryptText,
} from "@/lib/crypto";
import {
  SessionPrepEmotionStat,
  SessionPrepEventItem,
  SessionPrepReportData,
} from "@/lib/session-prep";
import { getSupabaseServerClient } from "@/lib/supabase";
import { WEEKLY_EMOTION_META } from "@/lib/weekly-report";
import { AIReport, EmotionEventMatch, EmotionMetric } from "@/types";

const AI_INFERENCE_URL = (
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const AIODIARY_API_KEY = process.env.AIODIARY_API_KEY?.trim() || "";

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export async function POST(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, message: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const appointmentId =
    typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";

  if (!appointmentId) {
    return NextResponse.json(
      { ok: false, message: "appointmentId zorunludur." },
      { status: 400 }
    );
  }

  const { data: appt, error: apptErr } = await sb
    .from("appointments")
    .select("*")
    .eq("id", appointmentId)
    .maybeSingle();

  if (apptErr || !appt) {
    return NextResponse.json(
      { ok: false, message: "Görüşme kaydı bulunamadı." },
      { status: 404 }
    );
  }

  // Bir önceki görüşmeyi bul (aynı danışan + daha eski tarih)
  const { data: prevAppt } = await sb
    .from("appointments")
    .select("appointment_date")
    .eq("patient_id", appt.patient_id)
    .lt("appointment_date", appt.appointment_date)
    .order("appointment_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  const previousAppointmentDate: string | undefined =
    prevAppt?.appointment_date || undefined;

  const [{ data: patient }, { data: expert }] = await Promise.all([
    sb
      .from("patients")
      .select("first_name, last_name, patient_code")
      .eq("id", appt.patient_id)
      .maybeSingle(),
    sb
      .from("profiles")
      .select("first_name, last_name")
      .eq("id", appt.doctor_id)
      .maybeSingle(),
  ]);

  let repQuery = sb
    .from("reports")
    .select("*")
    .eq("patient_id", appt.patient_id)
    .lte("entry_date", appt.appointment_date)
    .order("entry_date", { ascending: true });

  if (previousAppointmentDate) {
    repQuery = repQuery.gt("entry_date", previousAppointmentDate);
  }

  const { data: rawReports, error: repErr } = await repQuery;
  if (repErr) {
    return NextResponse.json(
      { ok: false, message: repErr.message },
      { status: 500 }
    );
  }

  const reports: AIReport[] = (rawReports || []).map((r) => {
    const fullText = decryptText(r.full_text || "");
    const fallback = analyzeJournalStub(fullText);
    const rawEmotions = decryptJsonValue<EmotionMetric[]>(r.emotions, []);
    const emotions =
      Array.isArray(rawEmotions) && rawEmotions.length === 8
        ? rawEmotions
        : fallback.emotions;

    return {
      id: r.id,
      journalId: r.journal_id,
      patientId: r.patient_id,
      doctorId: r.doctor_id,
      entryDate: r.entry_date,
      fullText,
      moodLabel: r.mood_label,
      stressScore: r.stress_score,
      anxietyScore: r.anxiety_score,
      hopeScore: r.hope_score,
      emotions,
      protectiveFactors: decryptStringArray(r.protective_factors),
      positiveExpressions: decryptStringArray(r.positive_expressions),
      negativeExpressions: decryptStringArray(r.negative_expressions),
      emotionEventMatches: decryptJsonValue<EmotionEventMatch[]>(
        r.emotion_event_matches,
        []
      ),
      psychologistNeeded: Boolean(r.psychologist_needed),
      psychologistRecommendation:
        decryptNullableText(r.psychologist_recommendation) || "",
      psychologistReason: decryptNullableText(r.psychologist_reason) || "",
      riskLevel: r.risk_level,
      isRedFlag: Boolean(r.is_red_flag),
      redFlagReason: decryptNullableText(r.red_flag_reason),
      themes: r.themes || [],
      summary: decryptText(r.summary || ""),
      pdfUrl: `/api/reports/${r.id}/pdf`,
      isReviewed: Boolean(r.is_reviewed),
      createdAt: r.created_at,
    };
  });

  const periodStart =
    previousAppointmentDate ||
    (reports.length > 0 ? reports[0].entryDate : appt.appointment_date);
  const periodEnd = appt.appointment_date;
  const periodLabel = previousAppointmentDate
    ? `Önceki Görüşmeden Beri (${previousAppointmentDate} → ${periodEnd})`
    : `İlk Kayıttan Görüşmeye Kadar (${periodStart} → ${periodEnd})`;

  const emotionStats: SessionPrepEmotionStat[] = WEEKLY_EMOTION_META.map((meta) => {
    const vals = reports
      .map((r) => r.emotions.find((e) => e.key === meta.key)?.score)
      .filter((v): v is number => typeof v === "number")
      .map((v) => (v > 5 ? round1(v / 2) : round1(v)));

    if (vals.length === 0) {
      return { key: meta.key, label: meta.label, isPositive: meta.isPositive, avg: 1, max: 1 };
    }
    return {
      key: meta.key,
      label: meta.label,
      isPositive: meta.isPositive,
      avg: round1(vals.reduce((a, b) => a + b, 0) / vals.length),
      max: round1(Math.max(...vals)),
    };
  });

  const redFlagCount = reports.filter((r) => r.isRedFlag).length;

  // Fallback (olay ağırlıklı + duygu destekli) veri çıkarımı
  const fallbackEvents: SessionPrepEventItem[] = [];
  for (const r of reports) {
    const matches = (r.emotionEventMatches || []).filter((m) => m.score >= 3);
    if (matches.length > 0) {
      const top = matches[0];
      const rel = matches
        .slice(0, 3)
        .map((m) => `${m.emotionLabel} (${m.score}/5)`)
        .join(", ");
      fallbackEvents.push({
        date: r.entryDate,
        event: top.eventSentence,
        relatedEmotions: rel,
      });
    } else if (r.summary) {
      const topE = [...r.emotions]
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((e) => `${e.label} (${e.score}/5)`)
        .join(", ");
      fallbackEvents.push({
        date: r.entryDate,
        event: r.summary,
        relatedEmotions: topE,
      });
    }
  }

  const topNeg = emotionStats
    .filter((e) => !e.isPositive)
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 2);
  const hopeAvg = emotionStats.find((e) => e.key === "hope")?.avg ?? 1;

  const sessionReport: SessionPrepReportData = {
    appointmentId: appt.id,
    appointmentDate: appt.appointment_date,
    appointmentTime: appt.appointment_time || "10:00",
    appointmentTitle: appt.title || "Psikososyal İzlem Görüşmesi",
    previousAppointmentDate,
    periodStart,
    periodEnd,
    periodLabel,
    patientId: appt.patient_id,
    patientName: patient
      ? `${patient.first_name} ${patient.last_name}`
      : "Danışan",
    patientCode: patient?.patient_code || "AIO-0000",
    expertName: expert
      ? `Uzm. ${expert.first_name} ${expert.last_name}`
      : "Sorumlu Uzman",
    daysWritten: reports.length,
    redFlagCount,
    emotionStats,
    overallSummary:
      reports.length === 0
        ? "Önceki görüşmeden bu görüşme tarihine kadar analiz edilmiş günlük kaydı bulunmamaktadır."
        : `Önceki görüşmeden bu yana toplam ${reports.length} günlük kayıt incelenmiştir. ` +
          `Dönem içinde öne çıkan duygusal başlıklar ${topNeg
            .map((e) => `${e.label} (ort. ${e.avg}/5)`)
            .join(" ve ")} olup umut ortalaması ${hopeAvg}/5 düzeyindedir.`,
    keyEvents: fallbackEvents.slice(0, 6),
    emotionalOverview:
      reports.length === 0
        ? "Döneme ait duygu verisi bulunmuyor."
        : `Dönem boyunca en yüksek duygusal yoğunluk ${topNeg[0]?.label || "Stres ve Kaygı"} (${topNeg[0]?.max ?? 1}/5) alanında gözlenmiştir.`,
    suggestedTopics:
      reports.length === 0
        ? ["Günlük yazma alışkanlığı ve genel iyilik hali değerlendirmesi"]
        : [
            ...(redFlagCount > 0
              ? ["Kırmızı Bayrak uyarısı veren günlerde yaşanan olayların ele alınması"]
              : []),
            ...topNeg
              .filter((e) => e.avg >= 2.5)
              .map((e) => `${e.label} düzeyini artıran olaylar ve başa çıkma stratejileri`),
            "Destek kaynakları ve umut düzeyini koruyan günlük deneyimlerin güçlendirilmesi",
          ],
    clinicalAttention:
      redFlagCount > 0
        ? [`Bu dönemde ${redFlagCount} günde Kırmızı Bayrak uyarısı saptanmıştır.`]
        : topNeg.some((e) => e.max >= 4)
          ? [
              ...topNeg
                .filter((e) => e.max >= 4)
                .map((e) => `${e.label} zirve skoru ${e.max}/5 seviyesine ulaşmıştır.`),
            ]
          : ["Dönem boyunca acil klinik uyarı saptanmamıştır."],
    generatedByAI: false,
  };

  // En az 1 kayıt varsa DEF-1 LLM ile olay ağırlıklı görüşme öncesi rapor üret
  if (reports.length > 0) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 50000);
      const aiRes = await fetch(`${AI_INFERENCE_URL}/session-prep-summary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : {}),
        },
        body: JSON.stringify({
          period_label: periodLabel,
          days_written: reports.length,
          emotion_stats: emotionStats,
          daily_records: reports.slice(-14).map((r) => ({
            entryDate: r.entryDate,
            moodLabel: r.moodLabel,
            isRedFlag: r.isRedFlag,
            summary: r.summary,
            eventMatches: r.emotionEventMatches || [],
            fullText: r.fullText,
          })),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (aiRes.ok) {
        const aiJson = await aiRes.json();
        const sp = aiJson?.session_prep_report;
        if (sp && typeof sp === "object") {
          if (sp.overallSummary) sessionReport.overallSummary = sp.overallSummary;
          if (Array.isArray(sp.keyEvents) && sp.keyEvents.length > 0) {
            sessionReport.keyEvents = sp.keyEvents;
          }
          if (sp.emotionalOverview) sessionReport.emotionalOverview = sp.emotionalOverview;
          if (Array.isArray(sp.suggestedTopics) && sp.suggestedTopics.length > 0) {
            sessionReport.suggestedTopics = sp.suggestedTopics;
          }
          if (Array.isArray(sp.clinicalAttention) && sp.clinicalAttention.length > 0) {
            sessionReport.clinicalAttention = sp.clinicalAttention;
          }
          sessionReport.generatedByAI = true;
        }
      }
    } catch {
      // AI sunucusu meşgulse fallback olay-duygu raporu kullanılır
    }
  }

  return NextResponse.json({ ok: true, sessionReport });
}
