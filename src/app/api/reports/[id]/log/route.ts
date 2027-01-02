import { NextRequest, NextResponse } from "next/server";
import { decryptJsonValue, decryptText } from "@/lib/crypto";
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

  const patientName = patient
    ? `${patient.first_name} ${patient.last_name}`
    : "Danışan";
  const patientCode = patient?.patient_code || "AIO-0000";
  const doctorName = doctor
    ? `Uzm. ${doctor.first_name} ${doctor.last_name}`
    : "Sorumlu Uzman";

  const fullText = decryptText(report.full_text || "");
  const rawEmotions = decryptJsonValue<EmotionMetric[]>(report.emotions, []);
  const emotions: EmotionMetric[] = Array.isArray(rawEmotions)
    ? rawEmotions
    : [];

  const firstWithWindows = emotions.find(
    (e) => Array.isArray(e.windowLogs) && e.windowLogs.length > 0
  );

  const lines: string[] = [];
  lines.push("========================================================================");
  lines.push("AIODiary - Sliding Window Duygu Puanlama Log Dosyası");
  lines.push("========================================================================");
  lines.push(`Danışan      : ${patientName} (${patientCode})`);
  lines.push(`Sorumlu Hekim: ${doctorName}`);
  lines.push(`Tarih        : ${report.entry_date}`);
  lines.push(`Rapor ID     : ${report.id}`);
  lines.push("Model        : AIODiary M2 - 4'lü Ensemble (mE5-large & XLM-R-large, 5-Fold, ev_opt_cuts)");
  lines.push("Yöntem       : 2-Cümlelik Örtüşmeli Sliding Window + Güven Destekli Pik (1 - NormEntropi)");
  lines.push("");
  lines.push("--- DANIŞAN TAM METNİ ---");
  lines.push(fullText);
  lines.push("");

  if (firstWithWindows && firstWithWindows.windowLogs) {
    lines.push(`--- OLUŞTURULAN SLIDING WINDOW PENCERELERİ (${firstWithWindows.windowLogs.length} Adet) ---`);
    for (const w of firstWithWindows.windowLogs) {
      lines.push(`[Pencere ${w.windowIndex}] ${w.text}`);
    }
    lines.push("");
    lines.push("--- DUYGU BAZLI PENCERE PUANLAMASI VE AĞIRLIKLAR ---");

    for (const emo of emotions) {
      const tauStr = emo.tau !== undefined ? `tau=${emo.tau}` : "";
      const expStr = emo.expected !== undefined ? ` | Ham Ağırlıklı Beklenen=${emo.expected}` : "";
      const classScore = emo.optThreshScore ?? Math.round(emo.score);
      const finalProbsStr =
        Array.isArray(emo.probs) && emo.probs.length === 5
          ? ` | Final Probs=[${emo.probs.map((p) => p.toFixed(3)).join(", ")}]`
          : "";
      lines.push("");
      lines.push(
        `>> ${emo.label} | FİNAL SKOR: ${emo.score}/5 | YZ 1-5 Sınıf Puanı: ${classScore}/5 (${tauStr}${expStr}${finalProbsStr})`
      );
      if (emo.windowLogs && emo.windowLogs.length > 0) {
        for (const w of emo.windowLogs) {
          const weightPct = (w.weight * 100).toFixed(1);
          const winDiscrete = Math.max(1, Math.min(5, Math.round(w.score)));
          const probsPart =
            Array.isArray(w.probs) && w.probs.length === 5
              ? ` | Probs=[${w.probs.map((p) => p.toFixed(3)).join(", ")}] | P(>=4)=${(
                  w.probs[3] + w.probs[4]
                ).toFixed(3)}`
              : "";
          lines.push(
            `   - Pencere ${w.windowIndex}: Skor=${w.score}/5 (1-5 Puan=${winDiscrete}/5) | Güven=${w.confidence.toFixed(3)} | Ağırlık=%${weightPct}${probsPart} | "${w.text}"`
          );
        }
      } else {
        lines.push("   (Pencere detayı bulunamadı)");
      }
    }
  } else {
    lines.push("--- PENCERE DETAYI BULUNAMADI ---");
    lines.push("Not: Bu rapor eski sürüm veya simüle servis ile oluşturulduğu için sliding window logu içermiyor.");
    lines.push("");
    for (const emo of emotions) {
      lines.push(`- ${emo.label}: ${emo.score}/5`);
    }
  }

  lines.push("");
  lines.push("========================================================================");

  const safeFileName = `AIODiary-WindowLog-${patientCode}-${report.entry_date}.txt`;
  const content = lines.join("\n");

  return new NextResponse(content, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
