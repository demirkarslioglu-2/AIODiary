import {
  EmotionEventMatch,
  EmotionKey,
  EmotionMetric,
  EmotionTrend,
  RiskLevel,
  WindowScoreLog,
} from "@/types";

export interface StubAnalysisResult {
  moodLabel: string;
  stressScore: number; // 1-5
  anxietyScore: number; // 1-5
  hopeScore: number; // 1-5
  emotions: EmotionMetric[];
  protectiveFactors: string[];
  positiveExpressions: string[];
  negativeExpressions: string[];
  emotionEventMatches: EmotionEventMatch[];
  psychologistNeeded: boolean;
  psychologistRecommendation: string;
  psychologistReason: string;
  riskLevel: RiskLevel;
  isRedFlag: boolean;
  redFlagReason?: string;
  themes: string[];
  summary: string;
  pdfUrl: string;
}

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

const EMOTION_DEFINITIONS: {
  key: EmotionKey;
  label: string;
  keywords: string[];
  base: number;
  isPositive?: boolean;
}[] = [
  {
    key: "anger",
    label: "Öfke",
    keywords: ["öfke", "sinir", "kızgın", "bıktım", "haksızlık", "isyan", "nefret", "tahammül"],
    base: 1,
  },
  {
    key: "stressAnxiety",
    label: "Stres ve Kaygı",
    keywords: ["stres", "kaygı", "gergin", "panik", "huzursuz", "uyuyamadım", "uykusuz", "bunaldım", "bulantı", "ağrı"],
    base: 2,
  },
  {
    key: "fearWorry",
    label: "Korku ve Endişe",
    keywords: ["korku", "endişe", "tedirgin", "gelecek", "sonuç", "tahlil", "kötü", "yan etki", "bilmiyorum", "yıprat"],
    base: 2,
  },
  {
    key: "sadness",
    label: "Üzüntü",
    keywords: ["üzgün", "üzüntü", "ağla", "mutsuz", "çökkün", "keyifsiz", "moralsiz", "yoruldum", "yataktan", "istemedim"],
    base: 2,
  },
  {
    key: "loneliness",
    label: "Yalnızlık",
    keywords: ["yalnız", "kimse", "anlamıyor", "tek başıma", "uzak", "sessiz", "diyemedim"],
    base: 1,
  },
  {
    key: "deathAnxiety",
    label: "Ölüm Anksiyetesi",
    keywords: ["ölüm", "ölmek", "yaşamak", "son", "vakit", "nefes alamıyorum", "dayanamıyorum", "iyileşiyor muyum"],
    base: 1,
  },
  {
    key: "guilt",
    label: "Suçluluk",
    keywords: ["suçlu", "yük oluyorum", "keşke", "hata", "üzüyorum", "pişman", "yüzümden"],
    base: 1,
  },
  {
    key: "hope",
    label: "Umut",
    keywords: ["umut", "iyi", "güçlü", "iyileş", "şükür", "huzur", "mutlu", "yürüyüş", "ailem", "destek", "annem", "rahat"],
    base: 3,
    isPositive: true,
  },
];

function clampScore(n: number): number {
  return Math.max(1, Math.min(5, Math.round(n)));
}

function clampScoreDecimal(n: number): number {
  const clamped = Math.max(1, Math.min(5, n));
  return Math.round(clamped * 10) / 10;
}

function textHash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

export interface AIEmotionDetails {
  tau?: number;
  expected?: number;
  optThreshScore?: number;
  probs?: number[];
  windowLogs?: WindowScoreLog[];
}

/**
 * Yapay zekâ modelinden gelen 8 duygu skorunu (1-5) kullanarak,
 * diğer rapor alanlarını (özet, koruyucu ifadeler, psikolog önerisi, risk seviyesi)
 * geçici/kural tabanlı (temp) mantıkla üretir.
 */
export function buildAnalysisWithAIScores(
  content: string,
  aiScores: Partial<Record<EmotionKey, number>>,
  previousEmotions?: EmotionMetric[],
  emotionDetails?: Partial<Record<EmotionKey, AIEmotionDetails>>
): StubAnalysisResult {
  const lower = content.toLocaleLowerCase("tr-TR");
  const matchedRedFlag = RED_FLAG_KEYWORDS.find((kw) => lower.includes(kw));
  const isRedFlag = Boolean(matchedRedFlag);

  const prevMap = new Map<EmotionKey, number>();
  (previousEmotions || []).forEach((e) => prevMap.set(e.key, e.score));

  const emotions: EmotionMetric[] = EMOTION_DEFINITIONS.map((def) => {
    const raw = aiScores[def.key] ?? def.base;
    const score = clampScoreDecimal(raw);
    const detail = emotionDetails?.[def.key];

    let trend: EmotionTrend = "same";
    if (prevMap.has(def.key)) {
      const prev = prevMap.get(def.key)!;
      if (score > prev) trend = "up";
      else if (score < prev) trend = "down";
      else trend = "same";
    } else {
      if (def.isPositive) {
        trend = score >= 4 ? "up" : score <= 2 ? "down" : "same";
      } else {
        trend = score >= 4 ? "up" : score === 1 ? "down" : "same";
      }
    }

    return {
      key: def.key,
      label: def.label,
      score,
      trend,
      isPositive: def.isPositive,
      ...(detail ? detail : {}),
    };
  });

  const getScore = (k: EmotionKey) =>
    emotions.find((e) => e.key === k)?.score ?? 2;

  const stressAnxietyScore = getScore("stressAnxiety");
  const fearWorryScore = getScore("fearWorry");
  const deathAnxietyScore = getScore("deathAnxiety");
  const sadnessScore = getScore("sadness");
  const lonelinessScore = getScore("loneliness");
  const hopeScore = getScore("hope");

  const negativeAvg =
    (getScore("anger") +
      stressAnxietyScore +
      fearWorryScore +
      sadnessScore +
      lonelinessScore +
      deathAnxietyScore +
      getScore("guilt")) /
    7;

  let riskLevel: RiskLevel = "LOW";
  if (isRedFlag || negativeAvg >= 3.6 || deathAnxietyScore >= 4) {
    riskLevel = "HIGH";
  } else if (negativeAvg >= 2.5 || stressAnxietyScore >= 4 || sadnessScore >= 4) {
    riskLevel = "MEDIUM";
  }

  const moodLabel = isRedFlag
    ? "Yüksek Zorlanma / Kriz Sinyali"
    : riskLevel === "HIGH"
      ? "Yoğun Duygusal Zorlanma"
      : riskLevel === "MEDIUM"
        ? "Kaygılı / Yorgun"
        : hopeScore >= 4
          ? "Umutlu / Dengeli"
          : "Sakin / Stabil";

  const themes: string[] = [];
  if (lower.includes("uyku")) themes.push("Uyku Düzeni");
  if (
    lower.includes("ağrı") ||
    lower.includes("bulantı") ||
    lower.includes("kemoterapi") ||
    lower.includes("yan etki")
  )
    themes.push("Tedavi Yan Etkileri");
  if (lower.includes("aile") || lower.includes("anne") || lower.includes("destek"))
    themes.push("Sosyal Destek");
  if (lower.includes("gelecek") || lower.includes("sonuç") || lower.includes("iyileş"))
    themes.push("Tedaviye Güven ve Gelecek");
  if (themes.length === 0) themes.push("Günlük Duygu Durumu");

  const protectiveFactors: string[] = [];
  if (
    lower.includes("aile") ||
    lower.includes("anne") ||
    lower.includes("kız") ||
    lower.includes("arkadaş") ||
    lower.includes("eş") ||
    lower.includes("destek")
  ) {
    protectiveFactors.push("Aile ve yakın çevre desteğinin mevcut olması");
  }
  protectiveFactors.push(
    "Zorlanmaya rağmen günlük yazma ve duygu paylaşım davranışının sürdürülmesi"
  );
  if (!isRedFlag) {
    protectiveFactors.push(
      "Tedaviyi tamamen reddetmeye veya kendine zarar vermeye yönelik açık bir ifade bulunmaması"
    );
  }
  if (hopeScore >= 3) {
    protectiveFactors.push("Umut ve iyileşme motivasyonunun korunması");
  }

  const topNegative = emotions
    .filter((e) => !e.isPositive)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((e) => e.label.toLocaleLowerCase("tr-TR"));

  const summary = isRedFlag
    ? `Danışanın günlüğünde yüksek öncelikli klinik dikkat gerektiren ifade ("${matchedRedFlag}") tespit edilmiştir. Özellikle ${topNegative.join(" ve ")} düzeylerinde belirgin artış gözlenmektedir. Hekim değerlendirmesi ve doğrudan psikolog desteği önerilir.`
    : riskLevel === "HIGH" || riskLevel === "MEDIUM"
      ? `Danışanın anlatısında ${topNegative.join(" ve ")} alanlarında belirgin duygusal zorlanma gözlenmiştir. Öne çıkan temalar: ${themes.join(", ")}. Bu seyrin devam etmesi durumunda psikolog görüşmesi planlanması tavsiye olunur.`
      : `Danışanın duygusal profili genel olarak dengeli ve stabil seyretmektedir. Umut düzeyi (${hopeScore}/5) olumlu düzeyde korunmakta olup düzenli günlük izleminin sürdürülmesi faydalı olacaktır.`;

  const psychologistNeeded =
    isRedFlag || riskLevel === "HIGH" || riskLevel === "MEDIUM";

  const psychologistRecommendation = isRedFlag
    ? "Danışanın günlüğünde yüksek öncelikli zorlanma ve yoğun kaygı sinyalleri saptandığından, gecikmeden bir psikolog destek görüşmesi planlanması önerilmektedir."
    : psychologistNeeded
      ? `Danışanın yaşadığı ${topNegative.join(" ve ")} artışı göz önünde bulundurularak, önümüzdeki süreçte bir psikolog destek görüşmesi değerlendirilmesi önerilmektedir.`
      : "Mevcut günlük analizinde acil psikolog müdahalesi gerektiren bir bulgu saptanmamıştır; rutin günlük izlem ve hekim geri bildirimleri ile devam edilmesi yeterlidir.";

  const psychologistReason = isRedFlag
    ? `Kriz/yüksek zorlanma ifadesi ("${matchedRedFlag}") ve yüksek stres/ölüm anksiyetesi skorları.`
    : psychologistNeeded
      ? `${topNegative.map((s) => s[0].toLocaleUpperCase("tr-TR") + s.slice(1)).join(" ve ")} düzeylerinde belirgin artış gözlenmesi.`
      : "Belirgin bir risk artışı yok; duygusal denge korunuyor.";

  const positiveExpressions =
    protectiveFactors.length > 0 ? protectiveFactors.slice(0, 3) : [];
  const negativeExpressions = emotions
    .filter((e) => !e.isPositive && e.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((e) => `${e.label} düzeyinde artış (${e.score}/5)`);

  const emotionEventMatches: EmotionEventMatch[] = emotions
    .filter((e) => e.score >= 3)
    .sort((a, b) => b.score - a.score)
    .map((e) => {
      const topWin = e.windowLogs
        ? [...e.windowLogs].sort((a, b) => b.weight - a.weight)[0]
        : undefined;
      return {
        emotionKey: e.key,
        emotionLabel: e.label,
        score: e.score,
        eventSentence: topWin
          ? `Danışanın "${topWin.text}" ifadeleri bu duygu puanına en güçlü katkıyı sağlamıştır.`
          : `Danışanın günlük metninde ${e.label.toLocaleLowerCase("tr-TR")} duygusuna işaret eden ifadeler saptanmıştır.`,
        sourceExcerpt: topWin?.text,
      };
    });

  return {
    moodLabel,
    stressScore: stressAnxietyScore,
    anxietyScore: fearWorryScore,
    hopeScore,
    emotions,
    protectiveFactors,
    positiveExpressions,
    negativeExpressions,
    emotionEventMatches,
    psychologistNeeded,
    psychologistRecommendation,
    psychologistReason,
    riskLevel,
    isRedFlag,
    redFlagReason: matchedRedFlag
      ? `Yüksek öncelikli ifade tespit edildi: "${matchedRedFlag}"`
      : undefined,
    themes,
    summary,
    pdfUrl: "",
  };
}

/**
 * Geçici (Simüle) Yapay Zeka Analiz Servisi (1-5 derecelendirme).
 * Normalde özel modeliniz + eğitilmiş Gemma modeli 8 duygu skorunu,
 * trend yönlerini, koruyucu ifadeleri ve psikolog önerisini döndürecektir.
 */
export function analyzeJournalStub(
  content: string,
  previousEmotions?: EmotionMetric[]
): StubAnalysisResult {
  const lower = content.toLocaleLowerCase("tr-TR");
  const hash = textHash(lower);

  const matchedRedFlag = RED_FLAG_KEYWORDS.find((kw) => lower.includes(kw));
  const isRedFlag = Boolean(matchedRedFlag);

  const prevMap = new Map<EmotionKey, number>();
  (previousEmotions || []).forEach((e) => prevMap.set(e.key, e.score));

  const emotions: EmotionMetric[] = EMOTION_DEFINITIONS.map((def, idx) => {
    const hits = def.keywords.filter((kw) => lower.includes(kw)).length;
    const jitter = hits > 0 ? ((hash >> (idx * 2)) % 2) : 0;

    let score = def.base + hits + jitter;
    if (isRedFlag) {
      score = def.isPositive ? 1 : Math.max(score, 4 + (idx % 2));
    }
    score = clampScore(score);

    let trend: EmotionTrend = "same";
    if (prevMap.has(def.key)) {
      const prev = prevMap.get(def.key)!;
      if (score > prev) trend = "up";
      else if (score < prev) trend = "down";
      else trend = "same";
    } else {
      if (def.isPositive) {
        trend = score >= 4 ? "up" : score <= 2 ? "down" : "same";
      } else {
        trend = score >= 4 ? "up" : score === 1 ? "down" : "same";
      }
    }

    return {
      key: def.key,
      label: def.label,
      score,
      trend,
      isPositive: def.isPositive,
    };
  });

  const getScore = (k: EmotionKey) =>
    emotions.find((e) => e.key === k)?.score ?? 2;

  const stressAnxietyScore = getScore("stressAnxiety");
  const fearWorryScore = getScore("fearWorry");
  const deathAnxietyScore = getScore("deathAnxiety");
  const sadnessScore = getScore("sadness");
  const lonelinessScore = getScore("loneliness");
  const hopeScore = getScore("hope");

  const negativeAvg =
    (getScore("anger") +
      stressAnxietyScore +
      fearWorryScore +
      sadnessScore +
      lonelinessScore +
      deathAnxietyScore +
      getScore("guilt")) /
    7;

  let riskLevel: RiskLevel = "LOW";
  if (isRedFlag || negativeAvg >= 3.6 || deathAnxietyScore >= 4) {
    riskLevel = "HIGH";
  } else if (negativeAvg >= 2.5 || stressAnxietyScore >= 4 || sadnessScore >= 4) {
    riskLevel = "MEDIUM";
  }

  const moodLabel = isRedFlag
    ? "Yüksek Zorlanma / Kriz Sinyali"
    : riskLevel === "HIGH"
      ? "Yoğun Duygusal Zorlanma"
      : riskLevel === "MEDIUM"
        ? "Kaygılı / Yorgun"
        : hopeScore >= 4
          ? "Umutlu / Dengeli"
          : "Sakin / Stabil";

  const themes: string[] = [];
  if (lower.includes("uyku")) themes.push("Uyku Düzeni");
  if (
    lower.includes("ağrı") ||
    lower.includes("bulantı") ||
    lower.includes("kemoterapi") ||
    lower.includes("yan etki")
  )
    themes.push("Tedavi Yan Etkileri");
  if (lower.includes("aile") || lower.includes("anne") || lower.includes("destek"))
    themes.push("Sosyal Destek");
  if (lower.includes("gelecek") || lower.includes("sonuç") || lower.includes("iyileş"))
    themes.push("Tedaviye Güven ve Gelecek");
  if (themes.length === 0) themes.push("Günlük Duygu Durumu");

  const protectiveFactors: string[] = [];
  if (
    lower.includes("aile") ||
    lower.includes("anne") ||
    lower.includes("kız") ||
    lower.includes("arkadaş") ||
    lower.includes("eş") ||
    lower.includes("destek")
  ) {
    protectiveFactors.push("Aile ve yakın çevre desteğinin mevcut olması");
  }
  protectiveFactors.push(
    "Zorlanmaya rağmen günlük yazma ve duygu paylaşım davranışının sürdürülmesi"
  );
  if (!isRedFlag) {
    protectiveFactors.push(
      "Tedaviyi tamamen reddetmeye veya kendine zarar vermeye yönelik açık bir ifade bulunmaması"
    );
  }
  if (hopeScore >= 3) {
    protectiveFactors.push("Umut ve iyileşme motivasyonunun korunması");
  }

  const topNegative = emotions
    .filter((e) => !e.isPositive)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((e) => e.label.toLocaleLowerCase("tr-TR"));

  const summary = isRedFlag
    ? `Danışanın günlüğünde yüksek öncelikli klinik dikkat gerektiren ifade ("${matchedRedFlag}") tespit edilmiştir. Özellikle ${topNegative.join(" ve ")} düzeylerinde belirgin artış gözlenmektedir. Hekim değerlendirmesi ve doğrudan psikolog desteği önerilir.`
    : riskLevel === "HIGH" || riskLevel === "MEDIUM"
      ? `Danışanın anlatısında ${topNegative.join(" ve ")} alanlarında belirgin duygusal zorlanma gözlenmiştir. Öne çıkan temalar: ${themes.join(", ")}. Bu seyrin devam etmesi durumunda psikolog görüşmesi planlanması tavsiye olunur.`
      : `Danışanın duygusal profili genel olarak dengeli ve stabil seyretmektedir. Umut düzeyi (${hopeScore}/5) olumlu düzeyde korunmakta olup düzenli günlük izleminin sürdürülmesi faydalı olacaktır.`;

  const psychologistNeeded = isRedFlag || riskLevel === "HIGH" || riskLevel === "MEDIUM";

  const psychologistRecommendation = isRedFlag
    ? "Danışanın günlüğünde yüksek öncelikli zorlanma ve yoğun kaygı sinyalleri saptandığından, gecikmeden bir psikolog destek görüşmesi planlanması önerilmektedir."
    : psychologistNeeded
      ? `Danışanın yaşadığı ${topNegative.join(" ve ")} artışı göz önünde bulundurularak, önümüzdeki süreçte bir psikolog destek görüşmesi değerlendirilmesi önerilmektedir.`
      : "Mevcut günlük analizinde acil psikolog müdahalesi gerektiren bir bulgu saptanmamıştır; rutin günlük izlem ve hekim geri bildirimleri ile devam edilmesi yeterlidir.";

  const psychologistReason = isRedFlag
    ? `Kriz/yüksek zorlanma ifadesi ("${matchedRedFlag}") ve yüksek stres/ölüm anksiyetesi skorları.`
    : psychologistNeeded
      ? `${topNegative.map((s) => s[0].toLocaleUpperCase("tr-TR") + s.slice(1)).join(" ve ")} düzeylerinde belirgin artış gözlenmesi.`
      : "Belirgin bir risk artışı yok; duygusal denge korunuyor.";

  const positiveExpressions =
    protectiveFactors.length > 0 ? protectiveFactors.slice(0, 3) : [];
  const negativeExpressions = emotions
    .filter((e) => !e.isPositive && e.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((e) => `${e.label} düzeyinde artış (${e.score}/5)`);

  const emotionEventMatches: EmotionEventMatch[] = emotions
    .filter((e) => e.score >= 3)
    .sort((a, b) => b.score - a.score)
    .map((e) => ({
      emotionKey: e.key,
      emotionLabel: e.label,
      score: e.score,
      eventSentence: `Önizleme: Danışanın günlüğünde ${e.label.toLocaleLowerCase("tr-TR")} duygusuyla ilişkili ifadeler saptanmıştır.`,
    }));

  return {
    moodLabel,
    stressScore: stressAnxietyScore,
    anxietyScore: fearWorryScore,
    hopeScore,
    emotions,
    protectiveFactors,
    positiveExpressions,
    negativeExpressions,
    emotionEventMatches,
    psychologistNeeded,
    psychologistRecommendation,
    psychologistReason,
    riskLevel,
    isRedFlag,
    redFlagReason: matchedRedFlag
      ? `Yüksek öncelikli ifade tespit edildi: "${matchedRedFlag}"`
      : undefined,
    themes,
    summary,
    pdfUrl: "",
  };
}
