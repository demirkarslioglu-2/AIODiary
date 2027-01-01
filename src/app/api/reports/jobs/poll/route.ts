import { NextRequest, NextResponse } from "next/server";
import { AIPredictResponse, saveReportFromAIResult } from "@/lib/report-saver";
import { getSupabaseServerClient } from "@/lib/supabase";

const AI_INFERENCE_URL = (
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const AIODIARY_API_KEY = process.env.AIODIARY_API_KEY?.trim() || "";

export async function POST(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, message: "Supabase ortam değişkenleri tanımlı değil." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const jobId = typeof body.jobId === "string" ? body.jobId : "";
  const journalId = typeof body.journalId === "string" ? body.journalId : "";

  if (!jobId || !journalId) {
    return NextResponse.json(
      { ok: false, message: "jobId ve journalId zorunludur." },
      { status: 400 }
    );
  }

  let data: {
    ok?: boolean;
    status?: "queued" | "running" | "done" | "error";
    stage?: string;
    error?: string | null;
    result?: AIPredictResponse | null;
  };

  try {
    const res = await fetch(`${AI_INFERENCE_URL}/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      headers: AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : undefined,
      cache: "no-store",
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        {
          ok: false,
          status: "error",
          message: `İş durumu alınamadı (${res.status}): ${errText}`,
        },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    data = await res.json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bağlantı hatası";
    return NextResponse.json(
      {
        ok: false,
        status: "running",
        stage: `Sunucu yanıtı bekleniyor (${msg})...`,
      },
      { status: 200 }
    );
  }

  if (data.status === "error") {
    return NextResponse.json({
      ok: false,
      status: "error",
      stage: data.stage || "Hata oluştu.",
      message: data.error || "Analiz sırasında hata oluştu.",
    });
  }

  if (data.status !== "done" || !data.result) {
    return NextResponse.json({
      ok: true,
      status: data.status || "running",
      stage: data.stage || "Analiz sürüyor...",
    });
  }

  const { data: journal, error: jErr } = await sb
    .from("journals")
    .select("id, patient_id, doctor_id, entry_date, content")
    .eq("id", journalId)
    .maybeSingle();

  if (jErr || !journal) {
    return NextResponse.json(
      {
        ok: false,
        status: "error",
        message: "Günlük kaydı Supabase'de bulunamadı.",
      },
      { status: 404 }
    );
  }

  const saved = await saveReportFromAIResult(sb, journal, data.result);
  if (!saved.ok) {
    return NextResponse.json(
      {
        ok: false,
        status: "error",
        message: saved.error || "Rapor kaydedilemedi.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    status: "done",
    reportId: saved.reportId,
    llmWarning: saved.llmWarning,
    stage: "Tamamlandı.",
  });
}
