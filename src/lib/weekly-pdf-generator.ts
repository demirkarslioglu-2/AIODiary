import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { WeeklyReportData } from "@/lib/weekly-report";
import { EmotionKey } from "@/types";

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
  blue: "#2E6DA4",
  purple: "#7C5295",
  trackBg: "#DCE6E2",
  grid: "#D7E0DD",
};

function drawFooter(doc: PDFKit.PDFDocument) {
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  const y = doc.page.height - 28;
  doc
    .font("DejaVu")
    .fontSize(8.2)
    .fillColor(COLORS.muted)
    .text("© AIODIARY – HAFTALIK PSİKOSOSYAL İZLEM RAPORU (DEF-1)", 40, y, {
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
      "AIODIARY  |  HAFTALIK PSİKOSOSYAL İZLEM RAPORU (PAZARTESİ–PAZAR)  |  DEF-1",
      40,
      16,
      { width: doc.page.width - 80, align: "center", lineBreak: false }
    );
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
    .lineWidth(1.1)
    .dash(5, { space: 3 })
    .strokeColor(strokeColor)
    .stroke();
  doc.undash();
  doc.restore();
}

export async function generateWeeklyPdf(report: WeeklyReportData): Promise<Buffer> {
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
        Title: `AIODiary Haftalık Rapor - ${report.patientName} (${report.weekStart})`,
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
    // SAYFA 1: KİMLİK, ÖZET METRİKLER, HAFTALIK GENEL DEĞERLENDİRME
    // ============================================================
    doc.rect(0, 0, pageW, 170).fillColor(COLORS.eucalyptus).fill();
    doc.rect(0, 167, pageW, 3).fillColor(COLORS.sage).fill();
    drawTopBanner(doc);

    if (hasLogo) {
      doc.image(logoPath, pageW - 126, 28, { width: 84 });
    }

    doc
      .font("DejaVuBold")
      .fontSize(19)
      .fillColor(COLORS.petrol)
      .text(report.patientName.toLocaleUpperCase("tr-TR"), 40, 40, {
        width: contentW - 108,
      });

    doc
      .font("DejaVu")
      .fontSize(10.5)
      .fillColor(COLORS.sageDark)
      .text("Haftalık Psikososyal İzlem Özeti (DEF-1)", 40, 65);

    const metaY1 = 96;
    const metaY2 = 130;
    const col2X = 270;

    doc.font("DejaVuBold").fontSize(8.5).fillColor(COLORS.sage);
    doc.text("DANIŞAN ID:", 40, metaY1);
    doc.text("HAFTA ARALIĞI:", col2X, metaY1);
    doc.text("SORUMLU HEKİM:", 40, metaY2);
    doc.text("KATILIM:", col2X, metaY2);

    doc.font("DejaVu").fontSize(9.8).fillColor(COLORS.charcoal);
    doc.text(report.patientCode, 40, metaY1 + 12);
    doc.text(report.weekLabel, col2X, metaY1 + 12);
    doc.text(report.doctorName, 40, metaY2 + 12);
    doc.text(`${report.daysWritten} / 7 gün günlük yazıldı`, col2X, metaY2 + 12);

    let y = 186;

    // 3 Özet Kartı
    const cardGap = 12;
    const kpiW = (contentW - cardGap * 2) / 3;
    const kpiH = 54;
    const hopeAvg = report.emotionStats.find((e) => e.key === "hope")?.avg ?? 1;

    const kpis = [
      {
        title: "KATILIM",
        value: `${report.daysWritten} / 7 Gün`,
        bg: COLORS.ivory,
        stroke: COLORS.petrol,
        valColor: COLORS.petrol,
      },
      {
        title: "KIRMIZI BAYRAK",
        value: report.redFlagCount > 0 ? `${report.redFlagCount} Gün Uyarı` : "Saptanmadı",
        bg: report.redFlagCount > 0 ? COLORS.coralBg : COLORS.eucalyptus,
        stroke: report.redFlagCount > 0 ? COLORS.coral : COLORS.sage,
        valColor: report.redFlagCount > 0 ? COLORS.coral : COLORS.sageDark,
      },
      {
        title: "HAFTALIK UMUT ORT.",
        value: `${hopeAvg} / 5`,
        bg: COLORS.eucalyptus,
        stroke: COLORS.sage,
        valColor: COLORS.sageDark,
      },
    ];

    kpis.forEach((k, idx) => {
      const kx = 40 + idx * (kpiW + cardGap);
      doc
        .roundedRect(kx, y, kpiW, kpiH, 8)
        .lineWidth(1)
        .fillAndStroke(k.bg, k.stroke);
      doc
        .font("DejaVuBold")
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(k.title, kx + 10, y + 10, { width: kpiW - 20, align: "center" });
      doc
        .font("DejaVuBold")
        .fontSize(12.5)
        .fillColor(k.valColor)
        .text(k.value, kx + 10, y + 26, { width: kpiW - 20, align: "center" });
    });

    y += kpiH + 18;

    // Haftalık Genel Değerlendirme (DEF-1)
    doc
      .font("DejaVuBold")
      .fontSize(10.5)
      .fillColor(COLORS.petrol)
      .text("HAFTALIK GENEL DEĞERLENDİRME (DEF-1):", 40, y);
    y += 16;

    const sumW = contentW - 28;
    doc.font("DejaVu").fontSize(9.4);
    const sumH = doc.heightOfString(report.overallSummary, { width: sumW, lineGap: 3 });
    const trendLabel = `Değişim Eğilimi: ${report.trendAssessment}`;
    doc.font("DejaVuBold").fontSize(8.8);
    const trendH = doc.heightOfString(trendLabel, { width: sumW, lineGap: 2 });
    const sumBoxH = 12 + sumH + 8 + trendH + 12;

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
      .text(report.overallSummary, 54, y + 12, { width: sumW, lineGap: 3 });
    doc
      .font("DejaVuBold")
      .fontSize(8.8)
      .fillColor(COLORS.petrol)
      .text(trendLabel, 54, y + 12 + sumH + 8, { width: sumW, lineGap: 2 });

    y += sumBoxH + 16;

    // Öne Çıkan Olumlu Unsurlar & Klinik Dikkat Alanları (2 Sütun)
    const gap = 14;
    const halfW = (contentW - gap) / 2;
    const colInnerW = halfW - 24;

    doc.font("DejaVu").fontSize(8.8);
    const measureList = (items: string[]) => {
      if (items.length === 0) return 14;
      let total = 0;
      items.forEach((it, i) => {
        total += doc.heightOfString(`•  ${it}`, { width: colInnerW, lineGap: 1.5 });
        if (i < items.length - 1) total += 4;
      });
      return total;
    };

    const boxH = Math.max(
      70,
      28 + Math.max(measureList(report.keyHighlights), measureList(report.clinicalAttention)) + 12
    );

    if (y + boxH > doc.page.height - 130) {
      drawFooter(doc);
      doc.addPage();
      drawTopBanner(doc);
      y = 42;
    }

    // Sol: Olumlu / Koruyucu Gelişmeler
    doc
      .roundedRect(40, y, halfW, boxH, 8)
      .lineWidth(0.9)
      .fillAndStroke(COLORS.eucalyptus, COLORS.sage);
    doc
      .font("DejaVuBold")
      .fontSize(9)
      .fillColor(COLORS.sageDark)
      .text("ÖNE ÇIKAN KORUYUCU UNSURLAR", 52, y + 10, { width: colInnerW });
    let ly = y + 28;
    doc.font("DejaVu").fontSize(8.8).fillColor(COLORS.charcoal);
    for (const item of report.keyHighlights) {
      doc.text(`•  ${item}`, 52, ly, { width: colInnerW, lineGap: 1.5 });
      ly = doc.y + 4;
    }

    // Sağ: Klinik Dikkat Alanları
    const rx = 40 + halfW + gap;
    doc
      .roundedRect(rx, y, halfW, boxH, 8)
      .lineWidth(0.9)
      .fillAndStroke(COLORS.coralBg, COLORS.coral);
    doc
      .font("DejaVuBold")
      .fontSize(9)
      .fillColor(COLORS.coral)
      .text("KLİNİK DİKKAT BAŞLIKLARI", rx + 12, y + 10, { width: colInnerW });
    let ry = y + 28;
    doc.font("DejaVu").fontSize(8.8).fillColor(COLORS.charcoal);
    for (const item of report.clinicalAttention) {
      doc.text(`•  ${item}`, rx + 12, ry, { width: colInnerW, lineGap: 1.5 });
      ry = doc.y + 4;
    }

    y += boxH + 16;

    // Psikolog Önerisi
    doc.font("DejaVu").fontSize(9);
    const recTextH = doc.heightOfString(report.psychologistRecommendation, {
      width: contentW - 28,
      lineGap: 2,
    });
    const recBoxH = 34 + recTextH + 10;
    if (y + recBoxH > doc.page.height - 44) {
      drawFooter(doc);
      doc.addPage();
      drawTopBanner(doc);
      y = 42;
    }
    drawDashedBox(
      doc,
      40,
      y,
      contentW,
      recBoxH,
      report.redFlagCount > 0 ? COLORS.coral : COLORS.sage,
      COLORS.eucalyptus
    );
    doc
      .font("DejaVuBold")
      .fontSize(9.2)
      .fillColor(COLORS.petrol)
      .text("HAFTALIK PSİKOLOG DESTEĞİ DEĞERLENDİRMESİ:", 54, y + 11, {
        width: contentW - 28,
      });
    doc
      .font("DejaVu")
      .fontSize(9)
      .fillColor(COLORS.charcoal)
      .text(report.psychologistRecommendation, 54, y + 28, {
        width: contentW - 28,
        lineGap: 2,
      });

    drawFooter(doc);

    // ============================================================
    // SAYFA 2: GRAFİKLER (BAR GRAFİĞİ + PZT-PZR ÇİZGİ GRAFİĞİ)
    // ============================================================
    doc.addPage();
    drawTopBanner(doc);

    doc
      .font("DejaVuBold")
      .fontSize(15.5)
      .fillColor(COLORS.petrol)
      .text("HAFTALIK DUYGU GRAFİKLERİ (PAZARTESİ–PAZAR)", 40, 38, {
        width: contentW,
      });
    doc
      .font("DejaVu")
      .fontSize(9.5)
      .fillColor(COLORS.sageDark)
      .text(report.weekLabel, 40, 60);

    // GRAFİK 1: 8 Duygu Haftalık Ortalama & Zirve Bar Grafiği
    let p2y = 88;
    doc
      .font("DejaVuBold")
      .fontSize(10)
      .fillColor(COLORS.petrol)
      .text("1. 8 DUYGU HAFTALIK ORTALAMA VE ZİRVE PUANLARI (1–5):", 40, p2y);
    p2y += 20;

    const labelW = 132;
    const barX = 40 + labelW;
    const barW = contentW - labelW - 102;
    const barH = 14;
    const rowStep = 26;

    for (const emo of report.emotionStats) {
      doc
        .font("DejaVuBold")
        .fontSize(8.8)
        .fillColor(COLORS.charcoal)
        .text(emo.label, 40, p2y + 2, { width: labelW - 6 });

      // Arka iz
      doc.roundedRect(barX, p2y, barW, barH, 6).fillColor(COLORS.trackBg).fill();

      // Ortalama çubuk
      if (emo.avg > 1) {
        const ratio = (emo.avg - 1) / 4;
        const barColor = emo.isPositive
          ? COLORS.sage
          : emo.avg >= 4
            ? COLORS.coral
            : emo.avg >= 3
              ? COLORS.amber
              : COLORS.petrol;
        doc.roundedRect(barX, p2y, barW * ratio, barH, 6).fillColor(barColor).fill();
      }

      // Zirve (Max) işaret çizgisi
      if (emo.max > emo.avg) {
        const maxX = barX + barW * ((emo.max - 1) / 4);
        doc
          .save()
          .moveTo(maxX, p2y - 2)
          .lineTo(maxX, p2y + barH + 2)
          .lineWidth(2)
          .strokeColor(COLORS.coral)
          .stroke()
          .restore();
      }

      doc
        .font("DejaVuBold")
        .fontSize(8.3)
        .fillColor(COLORS.petrol)
        .text(`Ort ${emo.avg} | Max ${emo.max}`, barX + barW + 8, p2y + 2.5, {
          width: 96,
        });

      p2y += rowStep;
    }

    // GRAFİK 2: Pazartesi–Pazar Günlük Seyir Çizgi Grafiği
    p2y += 18;
    doc
      .font("DejaVuBold")
      .fontSize(10)
      .fillColor(COLORS.petrol)
      .text("2. GÜNLÜK DUYGU SEYRİ (PAZARTESİ–PAZAR ÇİZGİ GRAFİĞİ):", 40, p2y);
    p2y += 18;

    const chartX = 72;
    const chartY = p2y + 10;
    const chartW = contentW - 44;
    const chartH = 165;

    // Arka plan ve yatay ızgara (1..5)
    doc
      .roundedRect(40, p2y, contentW, chartH + 54, 8)
      .lineWidth(0.8)
      .fillAndStroke(COLORS.ivory, COLORS.grid);

    for (let score = 1; score <= 5; score++) {
      const gy = chartY + chartH - ((score - 1) / 4) * chartH;
      doc
        .save()
        .moveTo(chartX, gy)
        .lineTo(chartX + chartW, gy)
        .lineWidth(0.6)
        .strokeColor(COLORS.grid)
        .stroke()
        .restore();

      doc
        .font("DejaVu")
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(String(score), 48, gy - 4, { width: 18, align: "right" });
    }

    // X ekseni gün etiketleri (Pzt..Paz)
    const stepX = chartW / 6;
    report.dailyPoints.forEach((pt, idx) => {
      const px = chartX + idx * stepX;
      doc
        .font(pt.hasEntry ? "DejaVuBold" : "DejaVu")
        .fontSize(8.2)
        .fillColor(pt.hasEntry ? COLORS.petrol : COLORS.muted)
        .text(pt.dayLabel, px - 14, chartY + chartH + 8, {
          width: 28,
          align: "center",
        });
    });

    const series: { key: EmotionKey; label: string; color: string }[] = [
      { key: "stressAnxiety", label: "Stres ve Kaygı", color: COLORS.coral },
      { key: "sadness", label: "Üzüntü", color: COLORS.blue },
      { key: "fearWorry", label: "Korku ve Endişe", color: COLORS.amber },
      { key: "hope", label: "Umut", color: COLORS.sage },
    ];

    for (const s of series) {
      const pts: { x: number; y: number }[] = [];
      report.dailyPoints.forEach((pt, idx) => {
        const v = pt.scores[s.key];
        if (pt.hasEntry && typeof v === "number") {
          pts.push({
            x: chartX + idx * stepX,
            y: chartY + chartH - ((v - 1) / 4) * chartH,
          });
        }
      });

      if (pts.length >= 2) {
        doc.save().lineWidth(2).strokeColor(s.color);
        doc.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          doc.lineTo(pts[i].x, pts[i].y);
        }
        doc.stroke().restore();
      }
      for (const p of pts) {
        doc.circle(p.x, p.y, 3.2).fillColor(s.color).fill();
      }
    }

    // Legend
    let legX = 56;
    const legY = chartY + chartH + 28;
    for (const s of series) {
      doc.rect(legX, legY + 2, 10, 6).fillColor(s.color).fill();
      doc
        .font("DejaVuBold")
        .fontSize(8)
        .fillColor(COLORS.charcoal)
        .text(s.label, legX + 14, legY, { lineBreak: false });
      legX += 116;
    }

    // Günlük Özet Tablosu (Hafta İçi Katılım)
    let tblY = p2y + chartH + 68;
    if (tblY + 90 > doc.page.height - 40) {
      drawFooter(doc);
      doc.addPage();
      drawTopBanner(doc);
      tblY = 46;
    }

    doc
      .font("DejaVuBold")
      .fontSize(10)
      .fillColor(COLORS.petrol)
      .text("GÜN BAZLI ÖZET (PAZARTESİ–PAZAR):", 40, tblY);
    tblY += 16;

    for (const pt of report.dailyPoints) {
      const rowText = pt.hasEntry
        ? `${pt.moodLabel || ""}${pt.isRedFlag ? " [KIRMIZI BAYRAK]" : ""} — ${pt.summary || ""}`
        : "Günlük kaydı yok.";
      doc.font("DejaVu").fontSize(8.2);
      const rh = Math.max(
        20,
        doc.heightOfString(rowText, { width: contentW - 108, lineGap: 1.5 }) + 8
      );
      if (tblY + rh > doc.page.height - 42) {
        drawFooter(doc);
        doc.addPage();
        drawTopBanner(doc);
        tblY = 46;
      }
      doc
        .rect(40, tblY, contentW, rh)
        .lineWidth(0.5)
        .fillAndStroke(pt.isRedFlag ? COLORS.coralBg : pt.hasEntry ? "#FFFFFF" : COLORS.ivory, COLORS.grid);
      doc
        .font("DejaVuBold")
        .fontSize(8.2)
        .fillColor(COLORS.petrol)
        .text(`${pt.dayLabel} (${pt.entryDate.slice(5)})`, 46, tblY + 5, { width: 88 });
      doc
        .font("DejaVu")
        .fontSize(8.2)
        .fillColor(pt.hasEntry ? COLORS.charcoal : COLORS.muted)
        .text(rowText, 138, tblY + 5, { width: contentW - 108, lineGap: 1.5 });
      tblY += rh;
    }

    drawFooter(doc);
    doc.end();
  });
}
