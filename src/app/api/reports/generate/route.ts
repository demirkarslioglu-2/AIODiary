import { NextRequest, NextResponse } from "next/server";
import { AIEmotionDetails, buildAnalysisWithAIScores } from "@/lib/ai-stub";
import { getSupabaseServerClient } from "@/lib/supabase";
import { EmotionKey, EmotionMetric } from "@/types";

const AI_INFERENCE_URL =
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000";

interface AIPredictResponse {
  ok: boolean;
  emotions: Record<
    EmotionKey,
    {
      score: number;
      opt_thresh_score?: number;
      expected: number;
      probs: number[];
      tau?: number;
      window_weights?: number[];
      window_scores?: number[];
      window_confidences?: number[];
      window_probs?: number[][];
    }
  >;
  windows_count: number;
  windows?: string[];
}

async function callAIModel(text: string): Promise<{
  scores: Partial<Record<EmotionKey, number>>;
  details: Partial<Record<EmotionKey, AIEmotionDetails>>;
}> {
  const res = await fetch(`${AI_INFERENCE_URL}/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Yapay zekâ servisi hata döndürdü (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as AIPredictResponse;
  if (!data.ok || !data.emotions) {
    throw new Error("Yapay zekâ servisi geçersiz yanıt döndürdü.");
  }

  const windows = data.windows || [];
  const scores: Partial<Record<EmotionKey, number>> = {};
  const details: Partial<Record<EmotionKey, AIEmotionDetails>> = {};

  (Object.keys(data.emotions) as EmotionKey[]).forEach((key) => {
    const em = data.emotions[key];
    scores[key] = em.score;
    const wScores = em.window_scores || [];
    const wConfs = em.window_confidences || [];
    const wWeights = em.window_weights || [];
    const wProbs = em.window_probs || [];

    details[key] = {
      tau: em.tau,
      expected: em.expected,
      optThreshScore: em.opt_thresh_score,
      probs: em.probs,
      windowLogs: windows.map((wText, idx) => ({
        windowIndex: idx + 1,
        text: wText,
        score: wScores[idx] ?? em.score,
        confidence: wConfs[idx] ?? 1,
        weight: wWeights[idx] ?? 1,
        probs: wProbs[idx],
      })),
    };
  });
  return { scores, details };
}

export async function POST(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, message: "Supabase ortam değişkenleri tanımlı değil." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const doctorId = typeof body.doctorId === "string" ? body.doctorId : "";
  const patientId = typeof body.patientId === "string" ? body.patientId : undefined;
  const journalId = typeof body.journalId === "string" ? body.journalId : undefined;
  const force = Boolean(body.force);
  const latestOnly = Boolean(body.latestOnly);

  if (!doctorId) {
    return NextResponse.json(
      { ok: false, message: "doctorId zorunludur." },
      { status: 400 }
    );
  }

  let query = sb
    .from("journals")
    .select("*")
    .eq("doctor_id", doctorId);

  if (journalId) {
    query = query.eq("id", journalId);
  } else {
    if (patientId) {
      query = query.eq("patient_id", patientId);
    }
    if (!force) {
      query = query.eq("report_generated", false);
    }
  }

  query = query.order("entry_date", { ascending: force ? false : true });
  if (force && latestOnly && !journalId) {
    query = query.limit(patientId ? 1 : 10);
  }

  const { data: pendingJournals, error } = await query;
  if (error) {
    return NextResponse.json(
      { ok: false, message: error.message },
      { status: 500 }
    );
  }

  if (!pendingJournals || pendingJournals.length === 0) {
    return NextResponse.json({
      ok: true,
      processed: 0,
      message: force
        ? "Yeniden özetlenecek mevcut günlük bulunamadı."
        : "Özet oluşturulacak bekleyen günlük bulunmuyor.",
    });
  }

  let processed = 0;

  for (const j of pendingJournals) {
    let aiResult: {
      scores: Partial<Record<EmotionKey, number>>;
      details: Partial<Record<EmotionKey, AIEmotionDetails>>;
    };
    try {
      aiResult = await callAIModel(j.content);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Yapay zekâ servisine bağlanılamadı.";
      return NextResponse.json(
        {
          ok: false,
          processed,
          message: `Yapay zekâ modeline bağlanılamadı (${AI_INFERENCE_URL}). Lütfen Python AI servisini başlatın. Detay: ${msg}`,
        },
        { status: 502 }
      );
    }

    // Trend okları için danışanın bir önceki raporundaki duyguları al
    const { data: prevReport } = await sb
      .from("reports")
      .select("emotions")
      .eq("patient_id", j.patient_id)
      .lt("entry_date", j.entry_date)
      .order("entry_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    const prevEmotions = Array.isArray(prevReport?.emotions)
      ? (prevReport.emotions as EmotionMetric[])
      : undefined;

    const analysis = buildAnalysisWithAIScores(
      j.content,
      aiResult.scores,
      prevEmotions,
      aiResult.details
    );

    const payload = {
      journal_id: j.id,
      patient_id: j.patient_id,
      doctor_id: j.doctor_id,
      entry_date: j.entry_date,
      full_text: j.content,
      mood_label: analysis.moodLabel,
      stress_score: analysis.stressScore,
      anxiety_score: analysis.anxietyScore,
      hope_score: analysis.hopeScore,
      emotions: analysis.emotions,
      protective_factors: analysis.protectiveFactors,
      psychologist_needed: analysis.psychologistNeeded,
      psychologist_recommendation: analysis.psychologistRecommendation,
      psychologist_reason: analysis.psychologistReason,
      risk_level: analysis.riskLevel,
      is_red_flag: analysis.isRedFlag,
      red_flag_reason: analysis.redFlagReason || null,
      themes: analysis.themes,
      summary: analysis.summary,
      pdf_url: "dynamic",
      is_reviewed: false,
    };

    let { data: insertedRep, error: repErr } = await sb
      .from("reports")
      .upsert(payload, { onConflict: "journal_id" })
      .select("id")
      .single();

    // Eğer Supabase'de stress_score/anxiety_score/hope_score hala INTEGER ise
    // özet sütunlarını tam sayıya yuvarlayıp emotions JSONB'de ondalıklı skoru koru
    if (repErr && /integer/i.test(repErr.message)) {
      const fallbackRes = await sb
        .from("reports")
        .upsert(
          {
            ...payload,
            stress_score: Math.round(analysis.stressScore),
            anxiety_score: Math.round(analysis.anxietyScore),
            hope_score: Math.round(analysis.hopeScore),
          },
          { onConflict: "journal_id" }
        )
        .select("id")
        .single();
      insertedRep = fallbackRes.data;
      repErr = fallbackRes.error;
    }

    if (!repErr && insertedRep) {
      await sb
        .from("reports")
        .update({ pdf_url: `/api/reports/${insertedRep.id}/pdf` })
        .eq("id", insertedRep.id);

      await sb
        .from("journals")
        .update({
          is_locked: false,
          report_generated: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", j.id);

      processed++;
    }
  }

  return NextResponse.json({
    ok: true,
    processed,
    message: `${processed} adet günlük için yapay zekâ duygu analizi ve özet raporu oluşturuldu.`,
  });
}
