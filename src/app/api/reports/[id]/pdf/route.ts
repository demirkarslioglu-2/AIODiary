import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import { generateAIODiaryPdf } from "@/lib/pdf-generator";
import { getSupabaseServerClient } from "@/lib/supabase";
import { EmotionMetric } from "@/types";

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

  // Eğer eski bir rapor kaydında 8 duygu JSON'u boşsa, tam metinden anında simüle et
  const fallback = analyzeJournalStub(report.full_text || "");
  const emotions: EmotionMetric[] =
    Array.isArray(report.emotions) && report.emotions.length === 8
      ? (report.emotions as EmotionMetric[])
      : fallback.emotions;

  const protectiveFactors: string[] =
    Array.isArray(report.protective_factors) && report.protective_factors.length > 0
      ? report.protective_factors
      : fallback.protectiveFactors;

  const patientName = patient
    ? `${patient.first_name} ${patient.last_name}`
    : "Danışan";
  const patientCode = patient?.patient_code || "AIO-0000";
  const doctorName = doctor
    ? `Dr. ${doctor.first_name} ${doctor.last_name}`
    : "Sorumlu Hekim";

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
          fullText: report.full_text || "",
          emotions,
          summary: report.summary || fallback.summary,
          protectiveFactors,
          positiveExpressions: Array.isArray(report.positive_expressions)
            ? report.positive_expressions
            : protectiveFactors,
          negativeExpressions: Array.isArray(report.negative_expressions)
            ? report.negative_expressions
            : [],
          emotionEventMatches: Array.isArray(report.emotion_event_matches)
            ? report.emotion_event_matches
            : [],
          psychologistNeeded:
            typeof report.psychologist_needed === "boolean"
              ? report.psychologist_needed
              : fallback.psychologistNeeded,
          psychologistRecommendation:
            report.psychologist_recommendation || fallback.psychologistRecommendation,
          psychologistReason:
            report.psychologist_reason || fallback.psychologistReason,
          isRedFlag: Boolean(report.is_red_flag),
          redFlagReason: report.red_flag_reason || undefined,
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
