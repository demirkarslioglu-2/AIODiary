import { NextRequest, NextResponse } from "next/server";
import { generateWeeklyPdf } from "@/lib/weekly-pdf-generator";
import { WeeklyReportData } from "@/lib/weekly-report";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const weeklyReport = body?.weeklyReport as WeeklyReportData | undefined;

    if (!weeklyReport || !weeklyReport.weekStart || !Array.isArray(weeklyReport.emotionStats)) {
      return NextResponse.json(
        { error: "Geçersiz haftalık rapor verisi." },
        { status: 400 }
      );
    }

    const pdfBuffer = await generateWeeklyPdf(weeklyReport);
    const safeName = `AIODiary-Haftalik-${weeklyReport.patientCode || "Rapor"}-${weeklyReport.weekStart}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Weekly PDF error:", err);
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Haftalık PDF oluşturulamadı.", detail },
      { status: 500 }
    );
  }
}
