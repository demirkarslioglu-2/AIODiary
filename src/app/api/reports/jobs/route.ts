import { NextRequest, NextResponse } from "next/server";
import { decryptText } from "@/lib/crypto";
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
    .select("id, patient_id, doctor_id, entry_date, content")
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
      jobs: [],
      message: force
        ? "Yeniden özetlenecek mevcut günlük bulunamadı."
        : "Özet oluşturulacak bekleyen günlük bulunmuyor.",
    });
  }

  const jobs: { jobId: string; journalId: string; entryDate: string; stage: string }[] = [];

  for (const j of pendingJournals) {
    try {
      const plainContent = decryptText(j.content || "");
      const res = await fetch(`${AI_INFERENCE_URL}/analyze-async`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : {}),
        },
        body: JSON.stringify({ text: plainContent, use_llm: true }),
        cache: "no-store",
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return NextResponse.json(
          {
            ok: false,
            message: `Yapay zekâ servisi async işi başlatamadı (${res.status}) [${AI_INFERENCE_URL}/analyze-async]: ${errText}`,
          },
          { status: 502 }
        );
      }

      const data = await res.json();
      if (!data.ok || !data.job_id) {
        return NextResponse.json(
          {
            ok: false,
            message: "Yapay zekâ servisi geçersiz job yanıtı döndürdü.",
          },
          { status: 502 }
        );
      }

      jobs.push({
        jobId: data.job_id,
        journalId: j.id,
        entryDate: j.entry_date,
        stage: data.stage || "İş kuyruğa alındı...",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bilinmeyen bağlantı hatası";
      return NextResponse.json(
        {
          ok: false,
          message: `Yapay zekâ modeline bağlanılamadı (${AI_INFERENCE_URL}). Detay: ${msg}`,
        },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    jobs,
    message: `${jobs.length} adet günlük arka planda analiz edilmek üzere kuyruğa alındı.`,
  });
}
