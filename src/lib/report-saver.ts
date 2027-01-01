import { AIEmotionDetails, buildAnalysisWithAIScores } from "@/lib/ai-stub";
import {
  decryptJsonValue,
  encryptJsonValue,
  encryptNullableText,
  encryptStringArray,
  encryptText,
} from "@/lib/crypto";
import { SupabaseClient } from "@supabase/supabase-js";
import { EmotionEventMatch, EmotionKey, EmotionMetric } from "@/types";

export interface LLMClinicalReport {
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

export interface AIPredictResponse {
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

export function parseAIResponse(data: AIPredictResponse): {
  scores: Partial<Record<EmotionKey, number>>;
  details: Partial<Record<EmotionKey, AIEmotionDetails>>;
  llmReport: LLMClinicalReport | null;
  llmError: string | null;
} {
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

export async function saveReportFromAIResult(
  sb: SupabaseClient,
  journal: {
    id: string;
    patient_id: string;
    doctor_id: string;
    entry_date: string;
    content: string;
  },
  aiData: AIPredictResponse
): Promise<{ ok: boolean; reportId?: string; llmWarning: string | null; error?: string }> {
  const aiResult = parseAIResponse(aiData);

  const { data: prevReport } = await sb
    .from("reports")
    .select("emotions")
    .eq("patient_id", journal.patient_id)
    .lt("entry_date", journal.entry_date)
    .order("entry_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  const rawPrevEmotions = decryptJsonValue<EmotionMetric[]>(prevReport?.emotions, []);
  const prevEmotions = Array.isArray(rawPrevEmotions) && rawPrevEmotions.length > 0
    ? rawPrevEmotions
    : undefined;

  const analysis = buildAnalysisWithAIScores(
    journal.content,
    aiResult.scores,
    prevEmotions,
    aiResult.details
  );

  const llm = aiResult.llmReport;
  const finalSummary = llm?.summary?.trim() || analysis.summary;
  const finalPositive = Array.isArray(llm?.positiveExpressions)
    ? llm.positiveExpressions
    : analysis.positiveExpressions;
  const finalNegative = Array.isArray(llm?.negativeExpressions)
    ? llm.negativeExpressions
    : analysis.negativeExpressions;
  const finalMatches = Array.isArray(llm?.emotionEventMatches)
    ? llm.emotionEventMatches
    : analysis.emotionEventMatches;
  const finalIsRedFlag =
    typeof llm?.isRedFlag === "boolean" ? llm.isRedFlag : analysis.isRedFlag;
  const finalRedFlagReason = finalIsRedFlag
    ? llm?.redFlagReason?.trim() ||
      analysis.redFlagReason ||
      "LLM tarafından kriz sinyali saptandı."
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
    journal_id: journal.id,
    patient_id: journal.patient_id,
    doctor_id: journal.doctor_id,
    entry_date: journal.entry_date,
    full_text: encryptText(journal.content),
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

  if (repErr || !insertedRep) {
    return {
      ok: false,
      llmWarning: aiResult.llmError,
      error: repErr?.message || "Rapor veritabanına kaydedilemedi.",
    };
  }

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
    .eq("id", journal.id);

  return {
    ok: true,
    reportId: insertedRep.id,
    llmWarning: aiResult.llmError,
  };
}
