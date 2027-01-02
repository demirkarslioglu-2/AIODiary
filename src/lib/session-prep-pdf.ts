import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { SessionPrepReportData } from "@/lib/session-prep";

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
  amber: "#D98A3A",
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
    .text("© AIODIARY – GÖRÜŞME ÖNCESİ HAZIRLIK RAPORU (DEF-1)", 40, y, {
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
    .text("AIODIARY  |  GÖRÜŞME ÖNCESİ HAZIRLIK RAPORU  |  DEF-1", 40, 16, {
      width: doc.page.width - 80,
      align: "center",
      lineBreak: false,
    });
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
  doc.roundedRect(x, y, w, h, 9).fillColor(fillColor).fill();
  doc
    .roundedRect(x, y, w, h, 9)
    .lineWidth(1.1)
    .dash(5, { space: 3 })
    .strokeColor(strokeColor)
    .stroke();
  doc.undash();
  doc.restore();
}

export async function generateSessionPrepPdf(
  report: SessionPrepReportData
): Promise<Buffer> {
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
        Title: `AIODiary Görüşme Öncesi Rapor - ${report.patientName}`,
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

    // Başlık Bloğu
    doc.rect(0, 0, pageW, 172).fillColor(COLORS.eucalyptus).fill();
    doc.rect(0, 169, pageW, 3).fillColor(COLORS.sage).fill();
    drawTopBanner(doc);

    if (hasLogo) {
      doc.image(logoPath, pageW - 124, 28, { width: 82 });
    }

    doc
      .font("DejaVuBold")
      .fontSize(18.5)
      .fillColor(COLORS.petrol)
      .text(report.patientName.toLocaleUpperCase("tr-TR"), 40, 40, {
        width: contentW - 104,
      });
    doc
      .font("DejaVu")
      .fontSize(10)
      .fillColor(COLORS.sageDark)
      .text(`Görüşme Öncesi Hazırlık Raporu — ${report.appointmentTitle}`, 40, 64);

    const col2X = 270;
    doc.font("DejaVuBold").fontSize(8.4).fillColor(COLORS.sage);
    doc.text("DANIŞAN ID:", 40, 94);
    doc.text("GÖRÜŞME TARİHİ:", col2X, 94);
    doc.text("SORUMLU UZMAN:", 40, 128);
    doc.text("KAPSANAN DÖNEM:", col2X, 128);

    doc.font("DejaVu").fontSize(9.5).fillColor(COLORS.charcoal);
    doc.text(report.patientCode, 40, 106);
    doc.text(`${report.appointmentDate}  ${report.appointmentTime}`, col2X, 106);
    doc.text(report.expertName, 40, 140);
    doc.text(report.periodLabel, col2X, 140, { width: contentW - col2X + 40 });

    let y = 188;
    const ensureSpace = (needed: number) => {
      if (y + needed > doc.page.height - 46) {
        drawFooter(doc);
        doc.addPage();
        drawTopBanner(doc);
        y = 44;
      }
    };

    // Genel Değerlendirme
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("GÖRÜŞME ÖNCESİ GENEL DEĞERLENDİRME (OLAY & DUYGU):", 40, y);
    y += 16;

    doc.font("DejaVu").fontSize(9.4);
    const sumH = doc.heightOfString(report.overallSummary, {
      width: contentW - 28,
      lineGap: 3,
    });
    const sumBoxH = 24 + sumH;
    drawDashedBox(
      doc,
      40,
      y,
      contentW,
      sumBoxH,
      report.redFlagCount > 0 ? COLORS.coral : COLORS.sage,
      COLORS.ivory
    );
    doc
      .font("DejaVu")
      .fontSize(9.4)
      .fillColor(COLORS.charcoal)
      .text(report.overallSummary, 54, y + 12, { width: contentW - 28, lineGap: 3 });
    y += sumBoxH + 16;

    // Önceki Görüşmeden Beri Yaşanan Olaylar (Ağırlıklı Bölüm)
    ensureSpace(60);
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("ÖNCEKİ GÖRÜŞMEDEN BERİ YAŞANAN ÖNE ÇIKAN OLAYLAR:", 40, y);
    y += 18;

    if (report.keyEvents.length === 0) {
      drawDashedBox(doc, 40, y, contentW, 42, COLORS.sage, COLORS.ivory);
      doc
        .font("DejaVu")
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text("Bu dönemde kayıtlı olay bulunmamaktadır.", 54, y + 14);
      y += 54;
    } else {
      for (const ev of report.keyEvents) {
        const innerW = contentW - 24;
        doc.font("DejaVu").fontSize(9);
        const evH = doc.heightOfString(ev.event, { width: innerW, lineGap: 1.8 });
        doc.font("DejaVuBold").fontSize(8.2);
        const emLine = ev.relatedEmotions ? `Eşlik Eden Duygular: ${ev.relatedEmotions}` : "";
        const emH = emLine ? doc.heightOfString(emLine, { width: innerW }) : 0;
        const cardH = 22 + evH + (emH ? 4 + emH : 0) + 8;

        ensureSpace(cardH + 8);
        doc
          .roundedRect(40, y, contentW, cardH, 7)
          .lineWidth(0.8)
          .fillAndStroke(COLORS.ivory, COLORS.petrol);

        doc
          .font("DejaVuBold")
          .fontSize(8.5)
          .fillColor(COLORS.sageDark)
          .text(ev.date || "Dönem İçi", 52, y + 8, { width: innerW });
        doc
          .font("DejaVu")
          .fontSize(9)
          .fillColor(COLORS.charcoal)
          .text(ev.event, 52, y + 21, { width: innerW, lineGap: 1.8 });
        if (emLine) {
          doc
            .font("DejaVuBold")
            .fontSize(8.1)
            .fillColor(COLORS.coral)
            .text(emLine, 52, y + 21 + evH + 4, { width: innerW });
        }
        y += cardH + 8;
      }
    }

    // Dönem Duygu Özeti ve Çubuklar
    ensureSpace(190);
    y += 6;
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("DÖNEM BOYUNCA DUYGU PROFİLİ (1–5 ORTALAMA / ZİRVE):", 40, y);
    y += 16;

    doc.font("DejaVu").fontSize(9).fillColor(COLORS.charcoal);
    const emoOverH = doc.heightOfString(report.emotionalOverview, {
      width: contentW,
      lineGap: 2,
    });
    doc.text(report.emotionalOverview, 40, y, { width: contentW, lineGap: 2 });
    y += emoOverH + 10;

    const labelW = 132;
    const barX = 40 + labelW;
    const barW = contentW - labelW - 102;
    for (const emo of report.emotionStats) {
      ensureSpace(24);
      doc
        .font("DejaVuBold")
        .fontSize(8.5)
        .fillColor(COLORS.charcoal)
        .text(emo.label, 40, y + 2, { width: labelW - 6 });
      doc.roundedRect(barX, y, barW, 12, 5).fillColor(COLORS.trackBg).fill();
      if (emo.avg > 1) {
        const col = emo.isPositive
          ? COLORS.sage
          : emo.avg >= 4
            ? COLORS.coral
            : emo.avg >= 3
              ? COLORS.amber
              : COLORS.petrol;
        doc
          .roundedRect(barX, y, barW * ((emo.avg - 1) / 4), 12, 5)
          .fillColor(col)
          .fill();
      }
      doc
        .font("DejaVuBold")
        .fontSize(8.2)
        .fillColor(COLORS.petrol)
        .text(`Ort ${emo.avg} | Max ${emo.max}`, barX + barW + 8, y + 1.5, {
          width: 96,
        });
      y += 22;
    }

    // Görüşmede Ele Alınabilecek Konular & Dikkat Başlıkları
    y += 10;
    const listText = [
      ...report.suggestedTopics.map((t) => `•  ${t}`),
    ].join("\n");
    doc.font("DejaVu").fontSize(8.8);
    const listH = doc.heightOfString(listText || "•  Genel değerlendirme", {
      width: contentW - 28,
      lineGap: 2.5,
    });
    const topicBoxH = 34 + listH + 10;
    ensureSpace(topicBoxH + 12);

    drawDashedBox(doc, 40, y, contentW, topicBoxH, COLORS.sage, COLORS.eucalyptus);
    doc
      .font("DejaVuBold")
      .fontSize(9.5)
      .fillColor(COLORS.petrol)
      .text("GÖRÜŞMEDE ELE ALINMASI ÖNERİLEN KONULAR:", 54, y + 11);
    doc
      .font("DejaVu")
      .fontSize(8.8)
      .fillColor(COLORS.charcoal)
      .text(listText || "•  Genel değerlendirme", 54, y + 28, {
        width: contentW - 28,
        lineGap: 2.5,
      });

    drawFooter(doc);
    doc.end();
  });
}
