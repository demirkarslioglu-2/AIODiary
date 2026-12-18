import { RiskLevel } from "@/types";

export interface StubAnalysisResult {
  moodLabel: string;
  stressScore: number;
  anxietyScore: number;
  hopeScore: number;
  riskLevel: RiskLevel;
  isRedFlag: boolean;
  redFlagReason?: string;
  themes: string[];
  summary: string;
  pdfUrl: string;
}

const SAMPLE_PDFS = [
  "/sample-reports/ornek-rapor-1.pdf",
  "/sample-reports/ornek-rapor-2.pdf",
  "/sample-reports/ornek-rapor-3.pdf",
];

const RED_FLAG_KEYWORDS = [
  "intihar",
  "kendime zarar",
  "yaşamak istemiyorum",
  "dayanamıyorum",
  "nefes alamıyorum",
  "boğuluyorum",
  "son vermek",
  "vazgeçtim",
  "çaresizim",
];

const ANXIETY_KEYWORDS = [
  "korku",
  "endişe",
  "kaygı",
  "uyuyamadım",
  "uykusuz",
  "ağrı",
  "bulantı",
  "yoruldum",
  "kemoterapi",
  "nefes darlığı",
];

const HOPE_KEYWORDS = [
  "umut",
  "iyi hissediyorum",
  "huzur",
  "ailem",
  "yürüyüş",
  "şükür",
  "mutlu",
  "güçlü",
  "rahat",
];

/**
 * Geçici (Stub) Yapay Zeka Analiz Servisi.
 * İleride kendi modeliniz + eğitilmiş Gemma modeli bu fonksiyonun içine bağlanacaktır.
 */
export function analyzeJournalStub(content: string): StubAnalysisResult {
  const lower = content.toLocaleLowerCase("tr-TR");

  const matchedRedFlag = RED_FLAG_KEYWORDS.find((kw) => lower.includes(kw));
  const anxietyHits = ANXIETY_KEYWORDS.filter((kw) => lower.includes(kw)).length;
  const hopeHits = HOPE_KEYWORDS.filter((kw) => lower.includes(kw)).length;

  const isRedFlag = Boolean(matchedRedFlag);

  let riskLevel: RiskLevel = "LOW";
  if (isRedFlag || anxietyHits >= 4) {
    riskLevel = "HIGH";
  } else if (anxietyHits >= 2) {
    riskLevel = "MEDIUM";
  }

  const stressScore = isRedFlag
    ? 9
    : Math.min(10, Math.max(2, 4 + anxietyHits * 2 - hopeHits));
  const anxietyScore = isRedFlag
    ? 9
    : Math.min(10, Math.max(2, 3 + anxietyHits * 2 - hopeHits));
  const hopeScore = isRedFlag
    ? 2
    : Math.min(10, Math.max(2, 6 + hopeHits * 2 - anxietyHits));

  const moodLabel = isRedFlag
    ? "Yüksek Zorlanma / Kriz Sinyali"
    : riskLevel === "MEDIUM"
      ? "Kaygılı / Yorgun"
      : hopeHits > 0
        ? "Umutlu / Dengeli"
        : "Sakin / Stabil";

  const themes: string[] = [];
  if (lower.includes("uyku")) themes.push("Uyku Düzeni");
  if (lower.includes("ağrı") || lower.includes("bulantı") || lower.includes("kemoterapi"))
    themes.push("Tedavi Yan Etkileri");
  if (lower.includes("nefes")) themes.push("Solunum / Nefes");
  if (lower.includes("aile") || lower.includes("arkadaş") || lower.includes("destek"))
    themes.push("Sosyal Destek");
  if (themes.length === 0) themes.push("Günlük Duygu Durumu");

  const summary = isRedFlag
    ? `Danışanın günlüğünde yüksek öncelikli klinik dikkat gerektiren ifade ("${matchedRedFlag}") tespit edildi. Psikolojik zorlanma ve stres düzeyi yüksek seyrediyor; doktor değerlendirmesi ve doğrudan iletişim önerilir.`
    : riskLevel === "MEDIUM"
      ? `Danışan tedavi sürecine bağlı yorgunluk ve orta düzeyde kaygı belirtileri bildiriyor. Temalar: ${themes.join(", ")}. Destekleyici geri bildirim faydalı olacaktır.`
      : `Danışanın duygu durumu genel olarak dengeli ve stabil görünüyor. Öne çıkan başlıklar: ${themes.join(", ")}. Düzenli günlük takibi olumlu ilerliyor.`;

  const randomPdf = SAMPLE_PDFS[Math.floor(Math.random() * SAMPLE_PDFS.length)];

  return {
    moodLabel,
    stressScore,
    anxietyScore,
    hopeScore,
    riskLevel,
    isRedFlag,
    redFlagReason: matchedRedFlag
      ? `Yüksek öncelikli ifade tespit edildi: "${matchedRedFlag}"`
      : undefined,
    themes,
    summary,
    pdfUrl: randomPdf,
  };
}
