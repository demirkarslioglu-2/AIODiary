import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { EmotionEventMatch, EmotionMetric, EmotionTrend } from "@/types";

export interface PdfReportDayData {
  dayIndex: number;
  entryDate: string;
  fullText: string;
  emotions: EmotionMetric[];
  summary: string;
  protectiveFactors: string[];
  positiveExpressions?: string[];
  negativeExpressions?: string[];
  emotionEventMatches?: EmotionEventMatch[];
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
  coralBg: "#FDECEC",
  trackBg: "#DCE6E2",
};

function drawFooter(doc: PDFKit.PDFDocument) {
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  const y = doc.page.height - 28;
  doc
    .font("DejaVu")
    .fontSize(8.2)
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
      16,
      { width: doc.page.width - 80, align: "center", lineBreak: false }
    );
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
    doc.rect(x, y + 4, 12, 2.4).fill();
    doc.rect(x, y + 9, 12, 2.4).fill();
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
  doc.roundedRect(x, y, w, h, 10).fillColor(fillColor).fill();
  doc
    .roundedRect(x, y, w, h, 10)
    .lineWidth(1.2)
    .dash(5, { space: 3 })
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
      font: fontRegular,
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
    const primaryDay = input.days[input.days.length - 1] || input.days[0];

    // ============================================================
    // SAYFA 1: KİMLİK & MARKA, KIRMIZI BAYRAK, NASIL OKUNMALI,
    //          KLİNİK ÖZET, OLUMLU/OLUMSUZ VE KORUYUCU İFADELER
    // ============================================================
    doc.rect(0, 0, pageW, 182).fillColor(COLORS.eucalyptus).fill();
    doc.rect(0, 179, pageW, 3).fillColor(COLORS.sage).fill();

    drawTopBanner(doc);

    if (hasLogo) {
      doc.image(logoPath, pageW - 128, 28, { width: 86 });
    }

    doc
      .font("DejaVuBold")
      .fontSize(20)
      .fillColor(COLORS.petrol)
      .text(input.patientName.toLocaleUpperCase("tr-TR"), 40, 42, {
        width: contentW - 108,
      });

    doc
      .font("DejaVu")
      .fontSize(10.5)
      .fillColor(COLORS.sageDark)
      .text("Onkoloji Süreci Psikososyal İzlem Danışanı", 40, 68);

    const metaY1 = 100;
    const metaY2 = 138;
    const col2X = 285;

    doc.font("DejaVuBold").fontSize(8.5).fillColor(COLORS.sage);
    doc.text("DANIŞAN ID:", 40, metaY1);
    doc.text("ANALİZ TARİHİ:", col2X, metaY1);
    doc.text("SORUMLU HEKİM:", 40, metaY2);
    doc.text("RAPORLANAN DÖNEM:", col2X, metaY2);

    doc.font("DejaVu").fontSize(10).fillColor(COLORS.charcoal);
    doc.text(input.patientCode, 40, metaY1 + 12);
    doc.text(input.analysisDate, col2X, metaY1 + 12);
    doc.text(input.doctorName, 40, metaY2 + 12);
    doc.text(input.periodLabel, col2X, metaY2 + 12);

    let y = 198;

    // Kırmızı Bayrak Şeridi (Triyaj)
    const isRed = Boolean(primaryDay?.isRedFlag);
    const alertH = isRed ? 62 : 34;
    doc
      .roundedRect(40, y, contentW, alertH, 8)
      .lineWidth(isRed ? 1.4 : 0.9)
      .fillAndStroke(
        isRed ? COLORS.coralBg : COLORS.eucalyptus,
        isRed ? COLORS.coral : COLORS.sage
      );

    if (isRed) {
      doc
        .font("DejaVuBold")
        .fontSize(10)
        .fillColor(COLORS.coral)
        .text("KIRMIZI BAYRAK UYARISI — ÖNCELİKLİ KLİNİK DİKKAT", 54, y + 10, {
          width: contentW - 28,
        });
      doc
        .font("DejaVu")
        .fontSize(9.2)
        .fillColor(COLORS.charcoal)
        .text(
          primaryDay?.redFlagReason ||
            "Yüksek risk / kriz sinyali saptandı. Öncelikli hekim ve psikolog değerlendirmesi önerilir.",
          54,
          y + 27,
          { width: contentW - 28, height: 28, ellipsis: true }
        );
    } else {
      doc
        .font("DejaVuBold")
        .fontSize(9.2)
        .fillColor(COLORS.sageDark)
        .text("Kırmızı Bayrak Durumu: Acil klinik uyarı saptanmadı.", 54, y + 11, {
          width: contentW - 28,
        });
    }

    y += alertH + 18;

    // Nasıl Okunmalı (Kompakt kutu)
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("BU RAPOR NASIL OKUNMALI?", 40, y);
    y += 16;

    const guideH = 74;
    drawDashedBox(doc, 40, y, contentW, guideH, COLORS.petrol, COLORS.ivory);
    doc
      .font("DejaVu")
      .fontSize(8.9)
      .fillColor(COLORS.charcoal)
      .text(
        "• Bu sayfa, günlüğün LLM (Qwen 3 14B) ile üretilmiş klinik özetini ile olumlu/olumsuz ifadelerini sunar.\n" +
          "• 2. sayfada M2 4'lü ensemble duygu analizi modelinin 8 başlıkta verdiği 1–5 arası skorlar (1 en düşük, 5 en yoğun) ve puanı ≥ 3.0 olan duygular için olay eşleşmeleri yer alır.\n" +
          "• 3. sayfada doğrulama ve arşiv amaçlı olarak danışanın yazdığı ham günlük metni bulunur.",
        52,
        y + 10,
        { width: contentW - 24, lineGap: 3.5 }
      );

    y += guideH + 20;

    // Klinik Özet (LLM)
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("KLİNİK ÖZET:", 40, y);
    y += 16;

    const summaryText = primaryDay?.summary || "Özet henüz oluşturulmadı.";
    const summaryBoxH = 104;
    drawDashedBox(
      doc,
      40,
      y,
      contentW,
      summaryBoxH,
      isRed ? COLORS.coral : COLORS.sage,
      COLORS.ivory
    );
    doc
      .font("DejaVu")
      .fontSize(9.6)
      .fillColor(COLORS.charcoal)
      .text(summaryText, 54, y + 12, {
        width: contentW - 28,
        height: summaryBoxH - 22,
        ellipsis: true,
        lineGap: 3.5,
      });

    y += summaryBoxH + 20;

    // Olumlu ve Olumsuz İfadeler (İki Sütun)
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("OLUMLU VE OLUMSUZ İFADELER:", 40, y);
    y += 16;

    const gap = 14;
    const halfW = (contentW - gap) / 2;
    const exprBoxH = 146;

    const posList =
      primaryDay?.positiveExpressions && primaryDay.positiveExpressions.length > 0
        ? primaryDay.positiveExpressions
        : primaryDay?.protectiveFactors || [];
    const negList = primaryDay?.negativeExpressions || [];

    // Sol Kutu: Olumlu İfadeler
    doc
      .roundedRect(40, y, halfW, exprBoxH, 8)
      .lineWidth(0.9)
      .fillAndStroke(COLORS.eucalyptus, COLORS.sage);
    doc
      .font("DejaVuBold")
      .fontSize(9.2)
      .fillColor(COLORS.sageDark)
      .text("OLUMLU / KORUYUCU İFADELER", 52, y + 10, { width: halfW - 24 });

    let posY = y + 28;
    doc.font("DejaVu").fontSize(8.8).fillColor(COLORS.charcoal);
    if (posList.length === 0) {
      doc.text("Belirgin olumlu ifade saptanmadı.", 52, posY, { width: halfW - 24 });
    } else {
      for (const item of posList.slice(0, 5)) {
        if (posY > y + exprBoxH - 18) break;
        doc.text(`•  ${item}`, 52, posY, { width: halfW - 24, lineGap: 1.5 });
        posY = doc.y + 4;
      }
    }

    // Sağ Kutu: Olumsuz İfadeler
    const rightX = 40 + halfW + gap;
    doc
      .roundedRect(rightX, y, halfW, exprBoxH, 8)
      .lineWidth(0.9)
      .fillAndStroke(COLORS.coralBg, COLORS.coral);
    doc
      .font("DejaVuBold")
      .fontSize(9.2)
      .fillColor(COLORS.coral)
      .text("OLUMSUZ / ZORLAYICI İFADELER", rightX + 12, y + 10, {
        width: halfW - 24,
      });

    let negY = y + 28;
    doc.font("DejaVu").fontSize(8.8).fillColor(COLORS.charcoal);
    if (negList.length === 0) {
      doc.text("Belirgin olumsuz ifade saptanmadı.", rightX + 12, negY, {
        width: halfW - 24,
      });
    } else {
      for (const item of negList.slice(0, 5)) {
        if (negY > y + exprBoxH - 18) break;
        doc.text(`•  ${item}`, rightX + 12, negY, { width: halfW - 24, lineGap: 1.5 });
        negY = doc.y + 4;
      }
    }

    drawFooter(doc);

    // ============================================================
    // SAYFA 2: DUYGU PUANLAMASI (M2) & DUYGU–OLAY EŞLEŞMESİ (LLM)
    // ============================================================
    for (const day of input.days) {
      doc.addPage();
      drawTopBanner(doc);

      if (hasLogo) {
        doc.image(logoPath, pageW - 118, 26, { width: 76 });
      }

      doc
        .font("DejaVuBold")
        .fontSize(17)
        .fillColor(COLORS.petrol)
        .text("DUYGU PUANLAMASI VE OLAY EŞLEŞMESİ", 40, 38, {
          width: contentW - 96,
        });

      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.sage)
        .text(`GÜN ${day.dayIndex}  (${day.entryDate})`, 40, 62);

      // 8 Duygu Çubukları (M2 Modeli)
      let p2y = 92;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("8 TEMEL DUYGU PUANLAMASI (1–5 ARASI):", 40, p2y);
      p2y += 22;

      const labelW = 148;
      const barX = 40 + labelW;
      const barW = contentW - labelW - 68;
      const barH = 15;
      const rowStep = 29;

      for (const emo of day.emotions) {
        const s = normalizeScore1to5(emo.score);

        doc
          .font("DejaVuBold")
          .fontSize(9.2)
          .fillColor(COLORS.charcoal)
          .text(`${emo.label.toLocaleUpperCase("tr-TR")}:`, 40, p2y + 2, {
            width: labelW - 6,
          });

        doc
          .roundedRect(barX, p2y, barW, barH, 7.5)
          .fillColor(COLORS.trackBg)
          .fill();

        if (s > 1) {
          const fillRatio = (s - 1) / 4;
          const fillW = barW * fillRatio;
          const barColor = emo.isPositive
            ? COLORS.sage
            : s >= 4
              ? COLORS.coral
              : s >= 3
                ? "#D98A3A"
                : COLORS.petrol;
          doc.roundedRect(barX, p2y, fillW, barH, 7.5).fillColor(barColor).fill();
        }

        doc
          .font("DejaVuBold")
          .fontSize(9)
          .fillColor(COLORS.petrol)
          .text(`${s}/5`, barX + barW + 10, p2y + 2.5, { width: 34 });

        drawTrendIcon(doc, barX + barW + 48, p2y, emo.trend, emo.isPositive);

        p2y += rowStep;
      }

      // Duygu–Olay Eşleşmesi (Puan >= 3.0)
      p2y += 14;
      doc
        .font("DejaVuBold")
        .fontSize(10.5)
        .fillColor(COLORS.petrol)
        .text("DUYGU–OLAY EŞLEŞMESİ (PUAN ≥ 3.0):", 40, p2y);
      p2y += 18;

      const matches = (day.emotionEventMatches || []).filter(
        (m) => m && Number(m.score) >= 3 && m.eventSentence
      );

      if (matches.length === 0) {
        drawDashedBox(doc, 40, p2y, contentW, 46, COLORS.sage, COLORS.ivory);
        doc
          .font("DejaVu")
          .fontSize(9.2)
          .fillColor(COLORS.muted)
          .text(
            "Bu günlükte puanı 3.0 veya üzerinde olan bir duygu başlığı bulunmamaktadır.",
            54,
            p2y + 16,
            { width: contentW - 28 }
          );
        p2y += 60;
      } else {
        const innerW = contentW - 24;
        const bottomLimit = doc.page.height - 46;

        for (const m of matches) {
          const titleText = `${String(m.emotionLabel || m.emotionKey || "")} (${normalizeScore1to5(Number(m.score))}/5)`;
          const eventText = String(m.eventSentence || "");
          const sourceText = m.sourceExcerpt ? `Kaynak: "${String(m.sourceExcerpt)}"` : "";

          doc.font("DejaVuBold").fontSize(9.2);
          const titleH = doc.heightOfString(titleText, { width: innerW });

          doc.font("DejaVu").fontSize(8.9);
          const eventH = doc.heightOfString(eventText, {
            width: innerW,
            lineGap: 1.8,
          });

          let sourceH = 0;
          if (sourceText) {
            doc.font("DejaVu").fontSize(7.9);
            sourceH = doc.heightOfString(sourceText, {
              width: innerW,
              lineGap: 1.5,
            });
          }

          const cardH = 8 + titleH + 4 + eventH + (sourceText ? 4 + sourceH : 0) + 10;

          if (p2y + cardH > bottomLimit) {
            drawFooter(doc);
            doc.addPage();
            drawTopBanner(doc);
            p2y = 42;
            doc
              .font("DejaVuBold")
              .fontSize(10.5)
              .fillColor(COLORS.petrol)
              .text("DUYGU–OLAY EŞLEŞMESİ (DEVAM):", 40, p2y);
            p2y += 18;
          }

          const isHigh = Number(m.score) >= 4 && m.emotionKey !== "hope";

          doc
            .roundedRect(40, p2y, contentW, cardH, 7)
            .lineWidth(0.9)
            .fillAndStroke(
              isHigh ? COLORS.coralBg : COLORS.ivory,
              isHigh ? COLORS.coral : COLORS.sage
            );

          let textY = p2y + 8;
          doc
            .font("DejaVuBold")
            .fontSize(9.2)
            .fillColor(isHigh ? COLORS.coral : COLORS.petrol)
            .text(titleText, 52, textY, { width: innerW });
          textY += titleH + 4;

          doc
            .font("DejaVu")
            .fontSize(8.9)
            .fillColor(COLORS.charcoal)
            .text(eventText, 52, textY, { width: innerW, lineGap: 1.8 });
          textY += eventH + 4;

          if (sourceText) {
            doc
              .font("DejaVu")
              .fontSize(7.9)
              .fillColor(COLORS.muted)
              .text(sourceText, 52, textY, { width: innerW, lineGap: 1.5 });
          }

          p2y += cardH + 8;
        }
      }

      // Alt Psikolog Değerlendirmesi Kutusu (dinamik yükseklik, kesme yok)
      const recInnerW = contentW - 28;
      const recTitle = "PSİKOLOG GÖRÜŞMESİ DEĞERLENDİRMESİ:";
      const recBody = String(day.psychologistRecommendation || "");
      const recReason = `Gerekçe: ${String(day.psychologistReason || "")}`;

      doc.font("DejaVuBold").fontSize(9.5);
      const recTitleH = doc.heightOfString(recTitle, { width: recInnerW });
      doc.font("DejaVu").fontSize(8.9);
      const recBodyH = doc.heightOfString(recBody, { width: recInnerW, lineGap: 1.8 });
      doc.font("DejaVu").fontSize(8.3);
      const recReasonH = doc.heightOfString(recReason, { width: recInnerW, lineGap: 1.5 });
      const recH = 11 + recTitleH + 5 + recBodyH + 5 + recReasonH + 12;

      let recY = p2y + 10;
      if (recY + recH > doc.page.height - 44) {
        drawFooter(doc);
        doc.addPage();
        drawTopBanner(doc);
        recY = 46;
      }

      drawDashedBox(
        doc,
        40,
        recY,
        contentW,
        recH,
        day.psychologistNeeded ? COLORS.coral : COLORS.sage,
        COLORS.eucalyptus
      );
      let ry = recY + 11;
      doc
        .font("DejaVuBold")
        .fontSize(9.5)
        .fillColor(COLORS.petrol)
        .text(recTitle, 54, ry, { width: recInnerW });
      ry += recTitleH + 5;
      doc
        .font("DejaVu")
        .fontSize(8.9)
        .fillColor(COLORS.charcoal)
        .text(recBody, 54, ry, { width: recInnerW, lineGap: 1.8 });
      ry += recBodyH + 5;
      doc
        .font("DejaVu")
        .fontSize(8.3)
        .fillColor(COLORS.muted)
        .text(recReason, 54, ry, { width: recInnerW, lineGap: 1.5 });

      drawFooter(doc);

      // ============================================================
      // SAYFA 3: DANIŞANIN GÜNLÜK METNİ (HAM KAYIT / DOĞRULAMA)
      // ============================================================
      doc.addPage();
      drawTopBanner(doc);

      if (hasLogo) {
        doc.image(logoPath, pageW - 118, 26, { width: 76 });
      }

      doc
        .font("DejaVuBold")
        .fontSize(17)
        .fillColor(COLORS.petrol)
        .text("DANIŞANIN GÜNLÜK METNİ", 40, 38, {
          width: contentW - 96,
        });

      doc
        .font("DejaVu")
        .fontSize(10)
        .fillColor(COLORS.sageDark)
        .text(
          `${input.patientName} (${input.patientCode})  •  ${day.entryDate}`,
          40,
          62
        );

      const textBoxY = 92;
      const textBoxH = doc.page.height - textBoxY - 56;
      drawDashedBox(
        doc,
        40,
        textBoxY,
        contentW,
        textBoxH,
        COLORS.petrol,
        COLORS.ivory
      );

      doc
        .font("DejaVu")
        .fontSize(10)
        .fillColor(COLORS.charcoal)
        .text(day.fullText || "(Günlük metni bulunamadı.)", 56, textBoxY + 18, {
          width: contentW - 32,
          height: textBoxH - 36,
          lineGap: 4.5,
          ellipsis: true,
        });

      drawFooter(doc);
    }

    doc.end();
  });
}
