import { NextRequest, NextResponse } from "next/server";
import { SessionPrepReportData } from "@/lib/session-prep";
import { generateSessionPrepPdf } from "@/lib/session-prep-pdf";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const sessionReport = body?.sessionReport as SessionPrepReportData | undefined;
    if (!sessionReport || !sessionReport.appointmentDate) {
      return NextResponse.json(
        { error: "Geçersiz görüşme öncesi rapor verisi." },
        { status: 400 }
      );
    }

    const pdfBuffer = await generateSessionPrepPdf(sessionReport);
    const safeName = `AIODiary-Gorusme-Oncesi-${sessionReport.patientCode || "Danisan"}-${sessionReport.appointmentDate}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Session-prep PDF error:", err);
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Görüşme öncesi PDF oluşturulamadı.", detail },
      { status: 500 }
    );
  }
}
