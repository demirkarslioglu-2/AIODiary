import { NextResponse } from "next/server";

/**
 * Otomatik gece 00:00 rapor oluşturma devre dışı bırakılmıştır.
 * Raporlar artık Doktor Panelindeki "Özet Oluştur" butonu üzerinden (/api/reports/generate) üretilmektedir.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: false,
      disabled: true,
      message:
        "Otomatik gece 00:00 rapor oluşturma devre dışı bırakıldı. Lütfen doktor panelindeki 'Özet Oluştur' butonunu kullanın.",
    },
    { status: 410 }
  );
}

export async function POST() {
  return GET();
}
