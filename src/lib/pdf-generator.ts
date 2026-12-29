import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { EmotionMetric, EmotionTrend } from "@/types";

export interface PdfReportDayData {
  dayIndex: number;
  entryDate: string;
  fullText: string;
  emotions: EmotionMetric[];
  summary: string;
  protectiveFactors: string[];
  psychologistNeeded: boolean;
  psychologistRecommendation: string;
  psychologistReason: string;
  isRedFlag: boolean;
  redFlagReason?: string;
}

export interface PdfReportInput {
  patientName: string;
  patientCode: string;
  doctorName: string;
  analysisDate: string;
  periodLabel: string;
  days: PdfReportDayData[];
}

const COLORS = {
  sage: "#3A7D6B",
  sageDark: "#2E6556",
  petrol: "#1E3A4C",
  ivory: "#F9F8F4",
  eucalyptus: "#E6F0EC",
  charcoal: "#222222",
  muted: "#5A676E",
  coral: "#C85A53",
  trackBg: "#DCE6E2",
};

function drawFooter(doc: PDFKit.PDFDocument) {
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  const y = doc.page.height - 30;
  doc
    .font("DejaVu")
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text("© AIODIARY – TÜM HAKLARI SAKLIDIR", 40, y, {
      width: doc.page.width - 80,
      align: "center",
      lineBreak: false,
    });
  doc.page.margins.bottom = prevBottom;
}

function drawTopBanner(doc: PDFKit.PDFDocument) {
  doc
    .font("DejaVuBold")
    .fontSize(8.5)
    .fillColor(COLORS.petrol)
    .text(
      "AIODIARY  |  PSİKOSOSYAL İZLEM RAPORU  |  KLİNİK KULLANIM İÇİNDİR",
      40,
      18,
      { width: doc.page.width - 80, align: "center", lineBreak: false }
    );
}

function drawCenteredAccentHeading(
  doc: PDFKit.PDFDocument,
  symbol: string,
  title: string,
  symbolColor: string,
  y: number
) {
  doc.font("DejaVuBold").fontSize(13.5);
  const leftPart = `${symbol}  `;
  const rightPart = `  ${symbol}`;
  const leftW = doc.widthOfString(leftPart);
  const titleW = doc.widthOfString(title);
  const rightW = doc.widthOfString(rightPart);
  const totalW = leftW + titleW + rightW;
  const startX = (doc.page.width - totalW) / 2;

  doc.fillColor(symbolColor).text(leftPart, startX, y, { lineBreak: false });
  doc
    .fillColor(COLORS.petrol)
    .text(title, startX + leftW, y, { lineBreak: false });
  doc
    .fillColor(symbolColor)
    .text(rightPart, startX + leftW + titleW, y, { lineBreak: false });
}

function drawTrendIcon(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  trend: EmotionTrend,
  isPositive?: boolean
) {
  doc.save();
  if (trend === "same") {
    doc.fillColor(COLORS.petrol);
    doc.rect(x, y + 4, 12, 2.5).fill();
    doc.rect(x, y + 9, 12, 2.5).fill();
  } else if (trend === "up") {
    const color = isPositive ? COLORS.sage : COLORS.coral;
    doc.fillColor(color);
    doc
      .moveTo(x + 6, y + 1)
      .lineTo(x + 12, y + 8)
      .lineTo(x + 8.5, y + 8)
      .lineTo(x + 8.5, y + 14)
      .lineTo(x + 3.5, y + 14)
      .lineTo(x + 3.5, y + 8)
      .lineTo(x, y + 8)
      .closePath()
      .fill();
  } else {
    const color = isPositive ? COLORS.coral : COLORS.sage;
    doc.fillColor(color);
    doc
      .moveTo(x + 3.5, y + 1)
      .lineTo(x + 8.5, y + 1)
      .lineTo(x + 8.5, y + 7)
      .lineTo(x + 12, y + 7)
      .lineTo(x + 6, y + 14)
      .lineTo(x, y + 7)
      .lineTo(x + 3.5, y + 7)
      .closePath()
      .fill();
  }
  doc.restore();
}

function drawDashedBox(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeColor = COLORS.petrol,
  fillColor = COLORS.ivory
) {
  doc.save();
  doc.roundedRect(x, y, w, h, 14).fillColor(fillColor).fill();
  doc
    .roundedRect(x, y, w, h, 14)
    .lineWidth(1.5)
    .dash(6, { space: 4 })
    .strokeColor(strokeColor)
    .stroke();
  doc.undash();
  doc.restore();
}

function normalizeScore1to5(score: number): number {
  if (score > 5) {
    return Math.round(Math.max(1, Math.min(5, score / 2)) * 10) / 10;
  }
  return Math.round(Math.max(1, Math.min(5, score)) * 10) / 10;
}

export async function generateAIODiaryPdf(input: PdfReportInput): Promise<Buffer> {
  const fontRegular = path.join(process.cwd(), "public", "fonts", "DejaVuSans.ttf");
  const fontBold = path.join(process.cwd(), "public", "fonts", "DejaVuSans-Bold.ttf");
  const logoPath = path.join(process.cwd(), "public", "logo.png");
  const hasLogo = fs.existsSync(logoPath);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 40, bottom: 20, left: 40, right: 40 },
      info: {
        Title: `AIODiary Psikososyal İzlem Raporu - ${input.patientName}`,
        Author: "AIODiary",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.registerFont("DejaVu", fontRegular);
    doc.registerFont("DejaVuBold", fontBold);

    const pageW = doc.page.width;
    const contentW = pageW - 80;

    // ============================================================
    // SAYFA 1: KAPAK VE BİLGİLENDİRME
    // ============================================================
    doc.rect(0, 0, pageW, 220).fillColor(COLORS.eucalyptus).fill();
    doc.rect(0, 217, pageW, 3).fillColor(COLORS.sage).fill();

    drawTopBanner(doc);

    if (hasLogo) {
      doc.image(logoPath, pageW - 134, 30, { width: 92 });
    }

    doc
      .font("DejaVuBold")
      .fontSize(22)
      .fillColor(COLORS.petrol)
      .text(input.patientName.toLocaleUpperCase("tr-TR"), 40, 46, {
        width: contentW - 115,
      });

    doc
      .font("DejaVu")
      .fontSize(11)
      .fillColor(COLORS.sageDark)
      .text("Onkoloji Süreci Psikososyal İzlem Danışanı", 40, 76);

    const metaY1 = 110;
    const metaY2 = 162;
    const col2X = 285;

    doc.font("DejaVuBold").fontSize(9).fillColor(COLORS.sage);
    doc.text("DANIŞAN ID:", 40, metaY1);
    doc.text("ANALİZİN YAPILDIĞI TARİH:", col2X, metaY1);
    doc.text("SORUMLU HEKİM:", 40, metaY2);
    doc.text("RAPORLANAN DÖNEM:", col2X, metaY2);

    doc.font("DejaVu").fontSize(10.5).fillColor(COLORS.charcoal);
    doc.text(input.patientCode, 40, metaY1 + 14);
    doc.text(input.analysisDate, col2X, metaY1 + 14);
    doc.text(input.doctorName, 40, metaY2 + 14);
    doc.text(input.periodLabel, col2X, metaY2 + 14);

    // Bölüm 1: Önemli Bilgiler (Tam ortalanmış başlık)
    let curY = 262;
    drawCenteredAccentHeading(
      doc,
      "!",
      "RAPOR HAKKINDA ÖNEMLİ BİLGİLER",
      COLORS.coral,
      curY
    );

    curY += 36;
    const infoParas = [
      "Bu rapor, onkoloji tedavi sürecinde olan danışanın günlük olarak yazdığı öznel anlatıların yapay zekâ destekli analizi yoluyla psikososyal durumunun izlenmesini amaçlamaktadır.",
      "Rapor kapsamında; danışanın Öfke, Stres ve Kaygı, Korku ve Endişe, Üzüntü, Yalnızlık, Ölüm Anksiyetesi, Suçluluk ve Umut olmak üzere 8 temel duygu alanındaki seyri değerlendirilmiştir.",
      "Sunulan bulgular klinik kararın yerine geçmez; hekim ve psikolog ekibine destekleyici bir izlem aracı olarak tasarlanmıştır.",
    ];

    doc.font("DejaVu").fontSize(10.5).fillColor(COLORS.charcoal);
    for (const p of infoParas) {
      doc.text(p, 52, curY, {
        width: contentW - 24,
        align: "center",
        lineGap: 4,
      });
      curY = doc.y + 18;
    }

    // Bölüm 2: Nasıl Okunmalı (Tam ortalanmış başlık)
    curY += 20;
    drawCenteredAccentHeading(
      doc,
      "?",
      "BU RAPOR NASIL OKUNMALI",
      COLORS.sage,
      curY
    );

    curY += 36;
    const guideParas = [
      "Takip eden sayfalarda danışanın kendi ifadeleriyle yazdığı günlük metni, 8 temel duygu başlığı altında 5 üzerinden skorlar, değişim yönünü gösteren oklar, yapay zekâ yorumları ve koruyucu ifadeler sunulmuştur.",
      "Özellikle belirgin artış gösteren olumsuz duygusal alanlar (kırmızı ok ile işaretlenenler) veya azalan umut düzeyi klinik değerlendirme açısından öncelikli olarak ele alınmalıdır.",
      "Raporun son sayfasında yer alan psikolog görüşmesi gereklilik değerlendirmesinin ve gerekçelerinin de dikkatlice incelenmesi önerilir.",
    ];

    doc.font("DejaVu").fontSize(10.5).fillColor(COLORS.charcoal);
    for (const p of guideParas) {
      doc.text(p, 52, curY, {
        width: contentW - 24,
        align: "center",
        lineGap: 4,
      });
      curY = doc.y + 18;
    }

    drawFooter(doc);

    // ============================================================
    // SAYFA 2+: GÜNLÜK ANALİZ SAYFALARI (8 DUYGU, 1-5 DERECE)
    // ============================================================
    for (const day of input.days) {
      doc.addPage();
      drawTopBanner(doc);

      if (hasLogo) {
        doc.image(logoPath, pageW - 122, 28, { width: 80 });
      }

      doc
        .font("DejaVuBold")
        .fontSize(18)
        .fillColor(COLORS.petrol)
        .text(input.patientName.toLocaleUpperCase("tr-TR"), 40, 40, {
          width: contentW - 100,
        });

      doc
        .font("DejaVuBold")
        .fontSize(11)
        .fillColor(COLORS.sage)
        .text(`GÜN ${day.dayIndex}  (${day.entryDate})`, 40, 66);

      let y = 96;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("DANIŞANIN YAZDIĞI GÜNLÜK (KENDİ İFADELERİYLE):", 40, y);

      y += 18;
      const journalBoxH = 112;
      drawDashedBox(doc, 40, y, contentW, journalBoxH, COLORS.petrol, COLORS.ivory);

      doc
        .font("DejaVu")
        .fontSize(9.5)
        .fillColor(COLORS.charcoal)
        .text(day.fullText, 54, y + 12, {
          width: contentW - 28,
          height: journalBoxH - 22,
          ellipsis: true,
          lineGap: 3,
        });

      // 8 Duygu Çubukları (1-5 arası; 1 olduğunda bar hiç ilerlemez!)
      y += journalBoxH + 18;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("DANIŞANIN DUYGUSAL DURUMUNDAKİ DEĞİŞİMLER (8 DUYGU):", 40, y);

      y += 22;
      const labelW = 148;
      const barX = 40 + labelW;
      const barW = contentW - labelW - 62;
      const barH = 15;
      const rowStep = 31;

      for (const emo of day.emotions) {
        const s = normalizeScore1to5(emo.score);

        doc
          .font("DejaVuBold")
          .fontSize(9.5)
          .fillColor(COLORS.charcoal)
          .text(`${emo.label.toLocaleUpperCase("tr-TR")}:`, 40, y + 2, {
            width: labelW - 6,
          });

        // Arka iz
        doc
          .roundedRect(barX, y, barW, barH, 7.5)
          .fillColor(COLORS.trackBg)
          .fill();

        // Skor 1 ise bar hiç ilerlemez (fillRatio = 0); 2..5 arası %25, %50, %75, %100
        if (s > 1) {
          const fillRatio = (s - 1) / 4;
          const fillW = barW * fillRatio;
          const barColor = emo.isPositive
            ? COLORS.sage
            : s >= 4
              ? COLORS.coral
              : COLORS.petrol;

          doc.roundedRect(barX, y, fillW, barH, 7.5).fillColor(barColor).fill();
        }

        // Skor etiketi (X/5)
        doc
          .font("DejaVuBold")
          .fontSize(9)
          .fillColor(COLORS.petrol)
          .text(`${s}/5`, barX + barW + 10, y + 2.5, { width: 28 });

        // Trend oku
        drawTrendIcon(doc, barX + barW + 44, y, emo.trend, emo.isPositive);

        y += rowStep;
      }

      // Yapay Zekanın Yorumu
      y += 8;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("YAPAY ZEKANIN YORUMU:", 40, y);

      y += 16;
      const summaryBoxH = 88;
      drawDashedBox(
        doc,
        40,
        y,
        contentW,
        summaryBoxH,
        day.isRedFlag ? COLORS.coral : COLORS.sage,
        COLORS.ivory
      );

      doc
        .font("DejaVu")
        .fontSize(9.5)
        .fillColor(COLORS.charcoal)
        .text(day.summary, 54, y + 12, {
          width: contentW - 28,
          height: summaryBoxH - 20,
          ellipsis: true,
          lineGap: 3,
        });

      // Koruyucu İfadeler
      y += summaryBoxH + 16;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("KORUYUCU İFADELER:", 40, y);

      y += 16;
      doc.font("DejaVu").fontSize(9).fillColor(COLORS.charcoal);
      for (const factor of day.protectiveFactors.slice(0, 4)) {
        doc.text(`•  ${factor}`, 46, y, { width: contentW - 12 });
        y = doc.y + 4;
      }

      drawFooter(doc);
    }

    // ============================================================
    // SON SAYFA: PSİKOLOG GÖRÜŞMESİ ANALİZİ VE TABLO
    // ============================================================
    doc.addPage();
    drawTopBanner(doc);

    if (hasLogo) {
      doc.image(logoPath, pageW - 118, 22, { width: 76 });
    }

    doc
      .font("DejaVuBold")
      .fontSize(12.5)
      .fillColor(COLORS.petrol)
      .text(
        "PSİKOLOG GÖRÜŞMESİNİN GEREKİP GEREKMEDİĞİ (AI ANALİZİ):",
        40,
        46,
        { width: contentW - 96 }
      );

    const latestDay = input.days[input.days.length - 1];
    const recBoxY = 102;
    const recBoxH = 74;
    drawDashedBox(
      doc,
      40,
      recBoxY,
      contentW,
      recBoxH,
      latestDay?.psychologistNeeded ? COLORS.coral : COLORS.sage,
      COLORS.eucalyptus
    );

    doc
      .font("DejaVuBold")
      .fontSize(10)
      .fillColor(COLORS.petrol)
      .text(
        latestDay?.psychologistRecommendation ||
          "Rutin izlem önerilmektedir.",
        56,
        recBoxY + 18,
        { width: contentW - 32, align: "center", lineGap: 3 }
      );

    // Nedenler Tablosu
    let tblY = recBoxY + recBoxH + 28;
    const col1W = 115;
    const col2W = contentW - col1W;
    const headerH = 30;

    doc
      .rect(40, tblY, col1W, headerH)
      .fillColor(COLORS.petrol)
      .fill();
    doc
      .rect(40 + col1W, tblY, col2W, headerH)
      .fillColor(COLORS.petrol)
      .fill();

    doc.font("DejaVuBold").fontSize(9.5).fillColor("#FFFFFF");
    doc.text("Gün / Tarih", 40, tblY + 9, { width: col1W, align: "center" });
    doc.text(
      "Psikolog Değerlendirmesi İçin Öne Çıkan Nedenler",
      40 + col1W + 8,
      tblY + 9,
      { width: col2W - 16, align: "center" }
    );

    tblY += headerH;
    const rowH = 54;

    for (const d of input.days.slice(0, 8)) {
      doc
        .rect(40, tblY, col1W, rowH)
        .fillColor(COLORS.ivory)
        .fill()
        .strokeColor(COLORS.sage)
        .lineWidth(0.8)
        .stroke();

      doc
        .rect(40 + col1W, tblY, col2W, rowH)
        .fillColor("#FFFFFF")
        .fill()
        .strokeColor(COLORS.sage)
        .lineWidth(0.8)
        .stroke();

      doc
        .font("DejaVuBold")
        .fontSize(9)
        .fillColor(COLORS.petrol)
        .text(`Gün ${d.dayIndex}\n${d.entryDate}`, 46, tblY + 13, {
          width: col1W - 12,
          align: "center",
        });

      doc
        .font("DejaVu")
        .fontSize(9)
        .fillColor(COLORS.charcoal)
        .text(d.psychologistReason, 40 + col1W + 12, tblY + 15, {
          width: col2W - 24,
          height: rowH - 20,
          ellipsis: true,
        });

      tblY += rowH;
    }

    drawFooter(doc);
    doc.end();
  });
}
