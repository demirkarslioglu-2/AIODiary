import { NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import { getSupabaseServerClient } from "@/lib/supabase";

function getTodayISOUtcPlus3(): string {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

/**
 * Gece 00:00 (Türkiye saati) zamanlanmış görev (Cron) rotası.
 * Tarihi bugünden önce olan ve henüz raporu üretilmemiş tüm günlükleri kilitler
 * ve yapay zeka analiz raporunu oluşturur.
 */
async function runMidnightJob() {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, message: "Supabase ortam değişkenleri tanımlı değil." },
      { status: 500 }
    );
  }

  const today = getTodayISOUtcPlus3();

  const { data: pendingJournals, error } = await sb
    .from("journals")
    .select("*")
    .lt("entry_date", today)
    .eq("report_generated", false);

  if (error) {
    return NextResponse.json(
      { ok: false, message: error.message },
      { status: 500 }
    );
  }

  let processed = 0;

  for (const j of pendingJournals || []) {
    const analysis = analyzeJournalStub(j.content);

    const { error: repErr } = await sb.from("reports").upsert(
      {
        journal_id: j.id,
        patient_id: j.patient_id,
        doctor_id: j.doctor_id,
        entry_date: j.entry_date,
        full_text: j.content,
        mood_label: analysis.moodLabel,
        stress_score: analysis.stressScore,
        anxiety_score: analysis.anxietyScore,
        hope_score: analysis.hopeScore,
        risk_level: analysis.riskLevel,
        is_red_flag: analysis.isRedFlag,
        red_flag_reason: analysis.redFlagReason || null,
        themes: analysis.themes,
        summary: analysis.summary,
        pdf_url: analysis.pdfUrl,
        is_reviewed: false,
      },
      { onConflict: "journal_id" }
    );

    if (!repErr) {
      await sb
        .from("journals")
        .update({
          is_locked: true,
          report_generated: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", j.id);
      processed++;
    }
  }

  return NextResponse.json({
    ok: true,
    today,
    processed,
    message: `${processed} adet günlük kilitlendi ve raporu oluşturuldu.`,
  });
}

export async function GET() {
  return runMidnightJob();
}

export async function POST() {
  return runMidnightJob();
}
