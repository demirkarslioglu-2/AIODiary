import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  decryptNullableText,
  decryptStringArray,
  decryptText,
} from "@/lib/crypto";
import { getSupabaseServerClient } from "@/lib/supabase";
import {
  buildWeeklyAnalytics,
  getMondaySundayRange,
} from "@/lib/weekly-report";
import { AIReport, EmotionEventMatch, EmotionMetric } from "@/types";

const AI_INFERENCE_URL = (
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const AIODIARY_API_KEY = process.env.AIODIARY_API_KEY?.trim() || "";

export async function POST(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, message: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const doctorId = typeof body.doctorId === "string" ? body.doctorId.trim() : "";
  const patientId = typeof body.patientId === "string" ? body.patientId.trim() : "";
  const requestedWeekStart =
    typeof body.weekStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.weekStart)
      ? body.weekStart
      : undefined;
  const useAI = body.useAI !== false;

  if (!doctorId || !patientId) {
    return NextResponse.json(
      { ok: false, message: "doctorId ve patientId zorunludur." },
      { status: 400 }
    );
  }

  const [{ data: patient }, { data: doctor }, { data: rawReports, error: repErr }] =
    await Promise.all([
      sb
        .from("patients")
        .select("id, first_name, last_name, patient_code")
        .eq("id", patientId)
        .maybeSingle(),
      sb
        .from("profiles")
        .select("first_name, last_name")
        .eq("id", doctorId)
        .maybeSingle(),
      sb
        .from("reports")
        .select("*")
        .eq("doctor_id", doctorId)
        .eq("patient_id", patientId)
        .order("entry_date", { ascending: false }),
    ]);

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

  // Mevcut raporların kapsadığı Pazartesi–Pazar haftalarını çıkar
  const weekMap = new Map<string, { weekStart: string; weekLabel: string; count: number }>();
  for (const r of reports) {
    const rng = getMondaySundayRange(r.entryDate);
    const prev = weekMap.get(rng.weekStart);
    if (prev) {
      prev.count += 1;
    } else {
      weekMap.set(rng.weekStart, {
        weekStart: rng.weekStart,
        weekLabel: rng.weekLabel,
        count: 1,
      });
    }
  }
  const availableWeeks = Array.from(weekMap.values()).sort((a, b) =>
    b.weekStart.localeCompare(a.weekStart)
  );

  const referenceDate =
    requestedWeekStart ||
    (reports.length > 0 ? reports[0].entryDate : new Date().toISOString().slice(0, 10));

  const patientName = patient
    ? `${patient.first_name} ${patient.last_name}`
    : "Danışan";
  const patientCode = patient?.patient_code || "AIO-0000";
  const doctorName = doctor
    ? `Uzm. ${doctor.first_name} ${doctor.last_name}`
    : "Sorumlu Uzman";

  const weeklyReport = buildWeeklyAnalytics({
    patientId,
    patientName,
    patientCode,
    doctorName,
    weekStartISO: referenceDate,
    reports,
  });

  // En az 1 gün varsa DEF-1 haftalık özet değerlendirmesi için AI sunucusunu dene
  if (useAI && weeklyReport.daysWritten > 0) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      const aiRes = await fetch(`${AI_INFERENCE_URL}/weekly-summary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : {}),
        },
        body: JSON.stringify({
          week_label: weeklyReport.weekLabel,
          days_written: weeklyReport.daysWritten,
          emotion_stats: weeklyReport.emotionStats,
          daily_summaries: weeklyReport.dailyPoints
            .filter((d) => d.hasEntry)
            .map((d) => ({
              entryDate: d.entryDate,
              dayLabel: d.dayLabel,
              moodLabel: d.moodLabel || "",
              isRedFlag: Boolean(d.isRedFlag),
              summary: d.summary || "",
            })),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (aiRes.ok) {
        const aiJson = await aiRes.json();
        const wr = aiJson?.weekly_report;
        if (wr && typeof wr === "object") {
          if (wr.overallSummary) weeklyReport.overallSummary = wr.overallSummary;
          if (wr.trendAssessment) weeklyReport.trendAssessment = wr.trendAssessment;
          if (Array.isArray(wr.keyHighlights) && wr.keyHighlights.length > 0) {
            weeklyReport.keyHighlights = wr.keyHighlights;
          }
          if (Array.isArray(wr.clinicalAttention) && wr.clinicalAttention.length > 0) {
            weeklyReport.clinicalAttention = wr.clinicalAttention;
          }
          if (wr.psychologistRecommendation) {
            weeklyReport.psychologistRecommendation = wr.psychologistRecommendation;
          }
          weeklyReport.generatedByAI = true;
        }
      }
    } catch {
      // AI sunucusu henüz güncellenmediyse veya meşgulse istatistiksel özet ile devam et
    }
  }

  return NextResponse.json({
    ok: true,
    weeklyReport,
    availableWeeks,
  });
}
