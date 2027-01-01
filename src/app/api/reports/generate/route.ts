import { NextRequest, NextResponse } from "next/server";
import { AIEmotionDetails, buildAnalysisWithAIScores } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  decryptText,
  encryptJsonValue,
  encryptNullableText,
  encryptStringArray,
  encryptText,
} from "@/lib/crypto";
import { getSupabaseServerClient } from "@/lib/supabase";
import { EmotionEventMatch, EmotionKey, EmotionMetric } from "@/types";

const AI_INFERENCE_URL = (
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const AIODIARY_API_KEY = process.env.AIODIARY_API_KEY?.trim() || "";

function buildAIHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    ...(AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : {}),
  };
}

interface LLMClinicalReport {
  model?: string;
  summary?: string;
  positiveExpressions?: string[];
  negativeExpressions?: string[];
  emotionEventMatches?: EmotionEventMatch[];
  isRedFlag?: boolean;
  redFlagReason?: string;
  psychologistNeeded?: boolean;
  psychologistRecommendation?: string;
  psychologistReason?: string;
}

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
  llm_report?: LLMClinicalReport | null;
  llm_error?: string | null;
}

async function callAIModel(text: string): Promise<{
  scores: Partial<Record<EmotionKey, number>>;
  details: Partial<Record<EmotionKey, AIEmotionDetails>>;
  llmReport: LLMClinicalReport | null;
  llmError: string | null;
}> {
  let res = await fetch(`${AI_INFERENCE_URL}/analyze`, {
    method: "POST",
    headers: buildAIHeaders(),
    body: JSON.stringify({ text, use_llm: true }),
    cache: "no-store",
  });

  // Eski sunucu sürümünde /analyze yoksa /predict uç noktasına düş
  if (res.status === 404) {
    res = await fetch(`${AI_INFERENCE_URL}/predict`, {
      method: "POST",
      headers: buildAIHeaders(),
      body: JSON.stringify({ text }),
      cache: "no-store",
    });
  }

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
  return {
    scores,
    details,
    llmReport: data.llm_report ?? null,
    llmError: data.llm_error ?? null,
  };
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
  let lastLlmWarning: string | null = null;

  for (const j of pendingJournals) {
    const plainContent = decryptText(j.content || "");
    let aiResult: {
      scores: Partial<Record<EmotionKey, number>>;
      details: Partial<Record<EmotionKey, AIEmotionDetails>>;
      llmReport: LLMClinicalReport | null;
      llmError: string | null;
    };
    try {
      aiResult = await callAIModel(plainContent);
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

    if (aiResult.llmError) {
      lastLlmWarning = aiResult.llmError;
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

    const rawPrevEmotions = decryptJsonValue<EmotionMetric[]>(prevReport?.emotions, []);
    const prevEmotions = Array.isArray(rawPrevEmotions) && rawPrevEmotions.length > 0
      ? rawPrevEmotions
      : undefined;

    const analysis = buildAnalysisWithAIScores(
      plainContent,
      aiResult.scores,
      prevEmotions,
      aiResult.details
    );

    const llm = aiResult.llmReport;
    const finalSummary = llm?.summary?.trim() || analysis.summary;
    const finalPositive =
      Array.isArray(llm?.positiveExpressions)
        ? llm.positiveExpressions
        : analysis.positiveExpressions;
    const finalNegative =
      Array.isArray(llm?.negativeExpressions)
        ? llm.negativeExpressions
        : analysis.negativeExpressions;
    const finalMatches =
      Array.isArray(llm?.emotionEventMatches)
        ? llm.emotionEventMatches
        : analysis.emotionEventMatches;
    const finalIsRedFlag =
      typeof llm?.isRedFlag === "boolean" ? llm.isRedFlag : analysis.isRedFlag;
    const finalRedFlagReason = finalIsRedFlag
      ? llm?.redFlagReason?.trim() || analysis.redFlagReason || "LLM tarafından kriz sinyali saptandı."
      : null;
    const finalPsychNeeded =
      typeof llm?.psychologistNeeded === "boolean"
        ? llm.psychologistNeeded
        : analysis.psychologistNeeded;
    const finalPsychRec =
      llm?.psychologistRecommendation?.trim() || analysis.psychologistRecommendation;
    const finalPsychReason =
      llm?.psychologistReason?.trim() || analysis.psychologistReason;

    const payload = {
      journal_id: j.id,
      patient_id: j.patient_id,
      doctor_id: j.doctor_id,
      entry_date: j.entry_date,
      full_text: encryptText(plainContent),
      mood_label: analysis.moodLabel,
      stress_score: analysis.stressScore,
      anxiety_score: analysis.anxietyScore,
      hope_score: analysis.hopeScore,
      emotions: encryptJsonValue(analysis.emotions),
      protective_factors: encryptStringArray(
        finalPositive.length > 0 ? finalPositive : analysis.protectiveFactors
      ),
      positive_expressions: encryptStringArray(finalPositive),
      negative_expressions: encryptStringArray(finalNegative),
      emotion_event_matches: encryptJsonValue(finalMatches),
      psychologist_needed: finalPsychNeeded,
      psychologist_recommendation: encryptText(finalPsychRec),
      psychologist_reason: encryptText(finalPsychReason),
      risk_level: finalIsRedFlag ? "HIGH" : analysis.riskLevel,
      is_red_flag: finalIsRedFlag,
      red_flag_reason: encryptNullableText(finalRedFlagReason),
      themes: analysis.themes,
      summary: encryptText(finalSummary),
      pdf_url: "dynamic",
      is_reviewed: false,
    };

    let { data: insertedRep, error: repErr } = await sb
      .from("reports")
      .upsert(payload, { onConflict: "journal_id" })
      .select("id")
      .single();

    // Eğer Supabase'de yeni LLM sütunları henüz eklenmemişse (ALTER TABLE çalıştırılmadıysa)
    // eski sütunlarla güvenli şekilde kaydet
    if (
      repErr &&
      /(positive_expressions|negative_expressions|emotion_event_matches)/i.test(
        repErr.message
      )
    ) {
      const legacyPayload = {
        journal_id: payload.journal_id,
        patient_id: payload.patient_id,
        doctor_id: payload.doctor_id,
        entry_date: payload.entry_date,
        full_text: payload.full_text,
        mood_label: payload.mood_label,
        stress_score: payload.stress_score,
        anxiety_score: payload.anxiety_score,
        hope_score: payload.hope_score,
        emotions: payload.emotions,
        protective_factors: payload.protective_factors,
        psychologist_needed: payload.psychologist_needed,
        psychologist_recommendation: payload.psychologist_recommendation,
        psychologist_reason: payload.psychologist_reason,
        risk_level: payload.risk_level,
        is_red_flag: payload.is_red_flag,
        red_flag_reason: payload.red_flag_reason,
        themes: payload.themes,
        summary: payload.summary,
        pdf_url: payload.pdf_url,
        is_reviewed: payload.is_reviewed,
      };
      const fallbackRes = await sb
        .from("reports")
        .upsert(legacyPayload, { onConflict: "journal_id" })
        .select("id")
        .single();
      insertedRep = fallbackRes.data;
      repErr = fallbackRes.error;
    }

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
    llmWarning: lastLlmWarning,
    message: lastLlmWarning
      ? `${processed} adet günlük DEF-1 ile analiz edildi (özet oluşturulurken geçici bir aksaklık yaşandı).`
      : `${processed} adet günlük için DEF-1 duygu analizi ve özet raporu oluşturuldu.`,
  });
}
