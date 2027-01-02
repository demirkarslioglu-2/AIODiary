import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  decryptNullableText,
  decryptStringArray,
  decryptText,
} from "@/lib/crypto";
import { generateAIODiaryPdf } from "@/lib/pdf-generator";
import { getSupabaseServerClient } from "@/lib/supabase";
import { EmotionEventMatch, EmotionMetric } from "@/types";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const sb = getSupabaseServerClient();

  if (!sb) {
    return NextResponse.json(
      { error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const { data: report, error: repErr } = await sb
    .from("reports")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (repErr || !report) {
    return NextResponse.json({ error: "Rapor bulunamadı." }, { status: 404 });
  }

  const [{ data: patient }, { data: doctor }] = await Promise.all([
    sb
      .from("patients")
      .select("first_name, last_name, patient_code")
      .eq("id", report.patient_id)
      .maybeSingle(),
    sb
      .from("profiles")
      .select("first_name, last_name")
      .eq("id", report.doctor_id)
      .maybeSingle(),
  ]);

  const fullText = decryptText(report.full_text || "");
  // Eğer eski bir rapor kaydında 8 duygu JSON'u boşsa, tam metinden anında simüle et
  const fallback = analyzeJournalStub(fullText);
  const rawEmotions = decryptJsonValue<EmotionMetric[]>(report.emotions, []);
  const emotions: EmotionMetric[] =
    Array.isArray(rawEmotions) && rawEmotions.length === 8
      ? rawEmotions
      : fallback.emotions;

  const rawProtective = decryptStringArray(report.protective_factors);
  const protectiveFactors: string[] =
    rawProtective.length > 0 ? rawProtective : fallback.protectiveFactors;
  const positiveExpressions = decryptStringArray(report.positive_expressions);
  const negativeExpressions = decryptStringArray(report.negative_expressions);
  const rawMatches = decryptJsonValue<EmotionEventMatch[]>(
    report.emotion_event_matches,
    []
  );
  const emotionEventMatches = Array.isArray(rawMatches) ? rawMatches : [];

  const patientName = patient
    ? `${patient.first_name} ${patient.last_name}`
    : "Danışan";
  const patientCode = patient?.patient_code || "AIO-0000";
  const doctorName = doctor
    ? `Uzm. ${doctor.first_name} ${doctor.last_name}`
    : "Sorumlu Uzman";

  try {
    const pdfBuffer = await generateAIODiaryPdf({
      patientName,
      patientCode,
      doctorName,
      analysisDate: report.entry_date,
      periodLabel: `Günlük Psikososyal Analiz (${report.entry_date})`,
      days: [
        {
          dayIndex: 1,
          entryDate: report.entry_date,
          fullText,
          emotions,
          summary: decryptText(report.summary || "") || fallback.summary,
          protectiveFactors,
          positiveExpressions:
            positiveExpressions.length > 0
              ? positiveExpressions
              : protectiveFactors,
          negativeExpressions,
          emotionEventMatches,
          psychologistNeeded:
            typeof report.psychologist_needed === "boolean"
              ? report.psychologist_needed
              : fallback.psychologistNeeded,
          psychologistRecommendation:
            decryptNullableText(report.psychologist_recommendation) ||
            fallback.psychologistRecommendation,
          psychologistReason:
            decryptNullableText(report.psychologist_reason) ||
            fallback.psychologistReason,
          isRedFlag: Boolean(report.is_red_flag),
          redFlagReason: decryptNullableText(report.red_flag_reason),
        },
      ],
    });

    const safeFileName = `AIODiary-Rapor-${patientCode}-${report.entry_date}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("PDF generation error:", err);
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "PDF oluşturulamadı.", detail },
      { status: 500 }
    );
  }
}
