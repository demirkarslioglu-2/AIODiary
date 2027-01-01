import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  decryptNullableText,
  decryptStringArray,
  decryptText,
} from "@/lib/crypto";
import { getSupabaseServerClient } from "@/lib/supabase";
import { EmotionEventMatch, EmotionMetric, ReviewStatus } from "@/types";

export async function GET(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const doctorId = req.nextUrl.searchParams.get("doctorId")?.trim() || "";
  if (!doctorId) {
    return NextResponse.json(
      { ok: false, error: "doctorId zorunludur." },
      { status: 400 }
    );
  }

  const { data, error } = await sb
    .from("reports")
    .select("*")
    .eq("doctor_id", doctorId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  try {
    const reports = (data || []).map((r) => {
      const fullText = decryptText(r.full_text || "");
      const fallback = analyzeJournalStub(fullText);
      const rawEmotions = decryptJsonValue<EmotionMetric[]>(r.emotions, []);
      const emotions =
        Array.isArray(rawEmotions) && rawEmotions.length === 8
          ? rawEmotions
          : fallback.emotions;

      const protectiveFactors = decryptStringArray(r.protective_factors);
      const positiveExpressions = decryptStringArray(r.positive_expressions);
      const negativeExpressions = decryptStringArray(r.negative_expressions);
      const emotionEventMatches = decryptJsonValue<EmotionEventMatch[]>(
        r.emotion_event_matches,
        []
      );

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
        protectiveFactors:
          protectiveFactors.length > 0
            ? protectiveFactors
            : fallback.protectiveFactors,
        positiveExpressions,
        negativeExpressions,
        emotionEventMatches: Array.isArray(emotionEventMatches)
          ? emotionEventMatches
          : [],
        psychologistNeeded:
          typeof r.psychologist_needed === "boolean"
            ? r.psychologist_needed
            : fallback.psychologistNeeded,
        psychologistRecommendation:
          decryptNullableText(r.psychologist_recommendation) ||
          fallback.psychologistRecommendation,
        psychologistReason:
          decryptNullableText(r.psychologist_reason) ||
          fallback.psychologistReason,
        riskLevel: r.risk_level,
        isRedFlag: r.is_red_flag,
        redFlagReason: decryptNullableText(r.red_flag_reason),
        themes: r.themes || [],
        summary: decryptText(r.summary || ""),
        pdfUrl: `/api/reports/${r.id}/pdf`,
        isReviewed: Boolean(
          r.review_status ? r.review_status === "READ" : r.is_reviewed
        ),
        reviewStatus: (
          r.review_status === "PENDING" ||
          r.review_status === "OPENED" ||
          r.review_status === "READ"
            ? r.review_status
            : r.is_reviewed
              ? "READ"
              : r.reviewed_at
                ? "OPENED"
                : "PENDING"
        ) as ReviewStatus,
        reviewedAt: r.reviewed_at || undefined,
        createdAt: r.created_at,
      };
    });

    return NextResponse.json({ ok: true, reports });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Raporlar çözülemedi.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
