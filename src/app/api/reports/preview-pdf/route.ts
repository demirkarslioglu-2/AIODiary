import { NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import { generateAIODiaryPdf } from "@/lib/pdf-generator";

export const runtime = "nodejs";

/**
 * Simüle edilmiş 8 duygulu AIODiary PDF şablonunu anında önizlemek için test rotası.
 * URL: /api/reports/preview-pdf
 */
export async function GET() {
  const sampleText =
    "Bugün tedaviden sonra ilk günüm. Sabah uyandığımda midem çok kötüydü ve başım dönüyordu. Annem kahvaltı hazırlamış ama kokusu bile beni zorladı, ona bir şey diyemedim. Gün boyunca yataktan çıkmak istemedim. En çok da düşüncelerim yoruyor beni; bu kadar yan etki yaşarken gerçekten iyileşiyor muyum bilmiyorum ama ailemin desteği bana güç veriyor.";

  const analysis = analyzeJournalStub(sampleText);

  const pdfBuffer = await generateAIODiaryPdf({
    patientName: "Örnek Danışan",
    patientCode: "AIO-1042",
    doctorName: "Dr. Elif Yılmaz",
    analysisDate: new Date().toISOString().slice(0, 10),
    periodLabel: "1 Günlük Psikososyal İzlem (Önizleme)",
    days: [
      {
        dayIndex: 1,
        entryDate: new Date().toISOString().slice(0, 10),
        fullText: sampleText,
        emotions: analysis.emotions,
        summary: analysis.summary,
        protectiveFactors: analysis.protectiveFactors,
        positiveExpressions: analysis.positiveExpressions,
        negativeExpressions: analysis.negativeExpressions,
        emotionEventMatches: analysis.emotionEventMatches,
        psychologistNeeded: analysis.psychologistNeeded,
        psychologistRecommendation: analysis.psychologistRecommendation,
        psychologistReason: analysis.psychologistReason,
        isRedFlag: analysis.isRedFlag,
        redFlagReason: analysis.redFlagReason,
      },
    ],
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="AIODiary-Ornek-Rapor.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
