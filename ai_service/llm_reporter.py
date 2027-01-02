"""
AIODiary LLM Rapor Üretici (Qwen 3 14B Q8_0 — Yerel Ollama Servisi)

M2 4'lü ensemble duygu analiz modelinin ürettiği 8 duygu skorunu ve sliding window
loglarını Ollama üzerinden yerel çalışan Qwen 3 14B (q8_0) modeline göndererek:
- Klinik özet (summary)
- Olumlu / olumsuz ifadeler (positiveExpressions / negativeExpressions)
- Puanı >= 3 olan duygular için Duygu–Olay Eşleşmesi (emotionEventMatches)
- Kırmızı Bayrak değerlendirmesi (isRedFlag / redFlagReason)
- Psikolog görüşmesi önerisi (psychologistNeeded / psychologistRecommendation / psychologistReason)
üretir.

Her çağrıda keep_alive=0 kullanılarak (ayarlanabilir) LLM işi bitince GPU belleğini boşaltır.
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from typing import Any

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen3:14b-q8_0")
OLLAMA_NUM_CTX = int(os.environ.get("OLLAMA_NUM_CTX", "8192"))
OLLAMA_KEEP_ALIVE = os.environ.get("OLLAMA_KEEP_ALIVE", "0")
OLLAMA_THINK = os.environ.get("OLLAMA_THINK", "0").strip().lower() in ("1", "true", "yes")
OLLAMA_TIMEOUT = int(os.environ.get("OLLAMA_TIMEOUT", "180"))

EMOTION_LABELS_TR: dict[str, str] = {
    "anger": "Öfke",
    "stressAnxiety": "Stres ve Kaygı",
    "fearWorry": "Korku ve Endişe",
    "sadness": "Üzüntü",
    "loneliness": "Yalnızlık",
    "deathAnxiety": "Ölüm Anksiyetesi",
    "guilt": "Suçluluk",
    "hope": "Umut",
}

REPORT_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "positiveExpressions": {
            "type": "array",
            "items": {"type": "string"},
        },
        "negativeExpressions": {
            "type": "array",
            "items": {"type": "string"},
        },
        "emotionEventMatches": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "emotionKey": {"type": "string"},
                    "emotionLabel": {"type": "string"},
                    "score": {"type": "number"},
                    "eventSentence": {"type": "string"},
                    "sourceExcerpt": {"type": "string"},
                },
                "required": [
                    "emotionKey",
                    "emotionLabel",
                    "score",
                    "eventSentence",
                    "sourceExcerpt",
                ],
            },
        },
        "isRedFlag": {"type": "boolean"},
        "redFlagReason": {"type": "string"},
        "psychologistNeeded": {"type": "boolean"},
        "psychologistRecommendation": {"type": "string"},
        "psychologistReason": {"type": "string"},
    },
    "required": [
        "summary",
        "positiveExpressions",
        "negativeExpressions",
        "emotionEventMatches",
        "isRedFlag",
        "redFlagReason",
        "psychologistNeeded",
        "psychologistRecommendation",
        "psychologistReason",
    ],
}


def _strip_thinking(raw: str) -> str:
    """Thinking modundan kalabilecek <think>...</think> bloklarını temizler."""
    return re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()


def _extract_json(raw: str) -> dict[str, Any]:
    cleaned = _strip_thinking(raw)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if not match:
            raise ValueError(f"LLM geçerli JSON üretmedi: {cleaned[:300]}")
        return json.loads(match.group(0))


def _build_window_summary(m2_result: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    """
    M2 sonucundan:
    1) Tüm duyguların skor özetini + yüksek puan (>=3.0) alan duyguların en etkili pencerelerini
    metin olarak üretir.
    2) Puanı >= 3.0 olan duyguların listesini döndürür.
    """
    emotions: dict[str, Any] = m2_result.get("emotions", {})
    windows: list[str] = m2_result.get("windows", [])

    lines: list[str] = ["8 DUYGU PUANLAMASI (1-5 arası):"]
    high_emotions: list[dict[str, Any]] = []

    for key, label in EMOTION_LABELS_TR.items():
        em = emotions.get(key)
        if not em:
            continue
        score = float(em.get("score", 1.0))
        probs = em.get("probs", [])
        probs_str = (
            "[" + ", ".join(f"{float(p):.2f}" for p in probs) + "]"
            if isinstance(probs, list) and len(probs) == 5
            else ""
        )
        lines.append(f"- {label} ({key}): {score:.1f}/5 {probs_str}")

        if score >= 3.0:
            w_scores = em.get("window_scores", [])
            w_weights = em.get("window_weights", [])
            w_confs = em.get("window_confidences", [])
            w_probs = em.get("window_probs", [])

            ranked = []
            for idx, w_text in enumerate(windows):
                ws = float(w_scores[idx]) if idx < len(w_scores) else score
                ww = float(w_weights[idx]) if idx < len(w_weights) else 0.0
                wc = float(w_confs[idx]) if idx < len(w_confs) else 0.0
                wp = w_probs[idx] if idx < len(w_probs) else []
                p_ge4 = (float(wp[3]) + float(wp[4])) if len(wp) == 5 else 0.0
                ranked.append((ww, ws, p_ge4, wc, idx + 1, w_text))

            # Önce ağırlığa, sonra pencere skoruna göre en etkili 4 pencereyi seç
            ranked.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)
            top_windows = ranked[:4]
            high_emotions.append(
                {
                    "emotionKey": key,
                    "emotionLabel": label,
                    "score": round(score, 1),
                    "topWindows": top_windows,
                }
            )

    if high_emotions:
        lines.append("")
        lines.append("PUANI >= 3.0 OLAN DUYGULAR İÇİN EN ETKİLİ SLIDING WINDOW LOGLARI:")
        for item in high_emotions:
            lines.append(
                f"\n>> {item['emotionLabel']} ({item['emotionKey']}) = {item['score']:.1f}/5"
            )
            for ww, ws, p_ge4, wc, w_idx, w_text in item["topWindows"]:
                lines.append(
                    f'   - Pencere {w_idx}: skor={ws:.2f}/5 | ağırlık=%{ww * 100:.1f} | güven={wc:.2f} | P(>=4)={p_ge4:.2f} | "{w_text}"'
                )
    else:
        lines.append("")
        lines.append("PUANI >= 3.0 OLAN DUYGU BULUNMUYOR.")

    return "\n".join(lines), high_emotions


def _build_prompts(journal_text: str, m2_result: dict[str, Any]) -> tuple[str, str, list[dict[str, Any]]]:
    log_text, high_emotions = _build_window_summary(m2_result)

    system_prompt = (
        "Sen onkoloji tedavi sürecindeki hastaların günlüklerini hekim için "
        "nesnel, empatik ve bilimsel bir dille özetleyen klinik yapay zekâ asistanısın. "
        "Sadece sana verilen günlük metnine ve M2 duygu analizi modelinin loglarına dayan. "
        "Metinde geçmeyen hiçbir olayı, semptomu veya düşünceyi uydurma (halüsinasyon yapma). "
        "Tüm metinleri akıcı ve profesyonel Türkçe ile, üçüncü tekil şahıs ('Danışan ... belirtti/ifade etti.') "
        "üslubunda yaz. Yanıtın yalnızca geçerli bir JSON nesnesi olmalıdır."
    )

    high_keys_text = (
        ", ".join(
            f"{h['emotionLabel']} ({h['emotionKey']}={h['score']:.1f}/5)"
            for h in high_emotions
        )
        if high_emotions
        else "YOK (emotionEventMatches boş liste [] olmalı)"
    )

    user_prompt = f"""Aşağıdaki danışan günlüğünü ve M2 duygu analiz modelinin pencere loglarını incele.

=== DANIŞAN GÜNLÜK METNİ ===
{journal_text}

=== M2 MODELİ SKOR VE PENCERE LOGLARI ===
{log_text}

=== İSTENEN JSON ALANLARI VE KURALLAR ===
1. "summary": Günün duygusal seyrini ve temel konularını anlatan 2-4 cümlelik klinik Türkçe özet.
2. "positiveExpressions": Günlükte geçen olumlu, umut verici veya koruyucu ifadelerden kısa maddeler (en fazla 5 madde). Yoksa [].
3. "negativeExpressions": Günlükte geçen olumsuz, zorlayıcı veya kaygı/üzüntü belirten ifadelerden kısa maddeler (en fazla 5 madde). Yoksa [].
4. "emotionEventMatches": SADECE puanı >= 3.0 olan şu duygular için üret: [{high_keys_text}].
   - Her madde için loglarda en yüksek ağırlık/skor alan pencereye dayanarak o duygunun hangi olay/cümle nedeniyle verildiğini bul.
   - "sourceExcerpt": Günlükten alınan ilgili kısa alıntı.
   - "eventSentence": Alıntıyı üçüncü tekil şahıs klinik cümleye dönüştür.
     Örnek: Kaynak "Bugün sebepsiz yere çok depresif hissediyorum." ise -> "Danışan çok depresif hissettiğini fakat sebebini bilmediğini belirtti."
   - "score": M2 modelinin verdiği kesin puanı aynen yaz (örn. 3.8).
   - Eğer puanı >= 3.0 olan duygu yoksa [] döndür.
5. "isRedFlag": Kendine zarar verme, yaşamdan vazgeçme, tedaviyi bırakma isteği, ağır umutsuzluk veya akut kriz sinyali varsa true; sadece normal fiziksel tedavi yorgunluğu/bulantısı varsa false.
6. "redFlagReason": isRedFlag true ise kısa ve net gerekçe; false ise "" (boş string).
7. "psychologistNeeded": isRedFlag true ise veya olumsuz duygular belirgin yüksekse true, aksi halde false.
8. "psychologistRecommendation": Hekime yönelik 1-2 cümlelik psikolog görüşmesi önerisi.
9. "psychologistReason": Bu önerinin M2 skorlarına ve günlük içeriğine dayanan 1-2 cümlelik kısa gerekçesi.
"""
    return system_prompt, user_prompt, high_emotions


def _normalize_output(
    parsed: dict[str, Any],
    high_emotions: list[dict[str, Any]],
) -> dict[str, Any]:
    high_map = {h["emotionKey"]: h for h in high_emotions}
    raw_matches = parsed.get("emotionEventMatches") or []
    clean_matches: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    for m in raw_matches:
        if not isinstance(m, dict):
            continue
        key = str(m.get("emotionKey", "")).strip()
        if key not in high_map or key in seen_keys:
            continue
        event_sentence = str(m.get("eventSentence", "")).strip()
        if not event_sentence:
            continue
        seen_keys.add(key)
        clean_matches.append(
            {
                "emotionKey": key,
                "emotionLabel": high_map[key]["emotionLabel"],
                "score": high_map[key]["score"],
                "eventSentence": event_sentence,
                "sourceExcerpt": str(m.get("sourceExcerpt", "")).strip(),
            }
        )

    is_red_flag = bool(parsed.get("isRedFlag", False))
    red_flag_reason = str(parsed.get("redFlagReason", "")).strip() if is_red_flag else ""

    return {
        "model": OLLAMA_MODEL,
        "summary": str(parsed.get("summary", "")).strip(),
        "positiveExpressions": [
            str(x).strip()
            for x in (parsed.get("positiveExpressions") or [])
            if str(x).strip()
        ][:6],
        "negativeExpressions": [
            str(x).strip()
            for x in (parsed.get("negativeExpressions") or [])
            if str(x).strip()
        ][:6],
        "emotionEventMatches": clean_matches,
        "isRedFlag": is_red_flag,
        "redFlagReason": red_flag_reason,
        "psychologistNeeded": bool(parsed.get("psychologistNeeded", is_red_flag)),
        "psychologistRecommendation": str(
            parsed.get("psychologistRecommendation", "")
        ).strip(),
        "psychologistReason": str(parsed.get("psychologistReason", "")).strip(),
    }


def generate_clinical_report(
    journal_text: str,
    m2_result: dict[str, Any],
    model_name: str | None = None,
) -> dict[str, Any]:
    """
    Ollama üzerinde seçili yerel LLM modelini çağırır ve
    yapılandırılmış klinik rapor sözlüğü döndürür.
    """
    active_model = (model_name or OLLAMA_MODEL).strip() or OLLAMA_MODEL
    system_prompt, user_prompt, high_emotions = _build_prompts(journal_text, m2_result)

    keep_alive: int | str = int(OLLAMA_KEEP_ALIVE) if OLLAMA_KEEP_ALIVE.isdigit() else OLLAMA_KEEP_ALIVE

    payload: dict[str, Any] = {
        "model": active_model,
        "stream": False,
        "think": OLLAMA_THINK,
        "keep_alive": keep_alive,
        "format": REPORT_JSON_SCHEMA,
        "options": {
            "temperature": 0.2,
            "num_ctx": OLLAMA_NUM_CTX,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    req = urllib.request.Request(
        url=f"{OLLAMA_URL}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=OLLAMA_TIMEOUT) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_detail = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Ollama HTTP hatası ({e.code}): {err_detail}") from e
    except Exception as e:
        raise RuntimeError(
            f"Ollama servisine bağlanılamadı ({OLLAMA_URL}, model={active_model}): {e}"
        ) from e

    content = body.get("message", {}).get("content", "")
    parsed = _extract_json(content)
    normalized = _normalize_output(parsed, high_emotions)
    normalized["model"] = active_model
    return normalized


WEEKLY_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "overallSummary": {"type": "string"},
        "trendAssessment": {"type": "string"},
        "keyHighlights": {"type": "array", "items": {"type": "string"}},
        "clinicalAttention": {"type": "array", "items": {"type": "string"}},
        "psychologistRecommendation": {"type": "string"},
    },
    "required": [
        "overallSummary",
        "trendAssessment",
        "keyHighlights",
        "clinicalAttention",
        "psychologistRecommendation",
    ],
}


def generate_weekly_report(
    week_label: str,
    days_written: int,
    emotion_stats: list[dict[str, Any]],
    daily_summaries: list[dict[str, Any]],
    model_name: str | None = None,
) -> dict[str, Any]:
    """
    Pazartesi-Pazar haftalık verilerinden DEF-1 haftalık genel klinik değerlendirme üretir.
    """
    active_model = (model_name or OLLAMA_MODEL).strip() or OLLAMA_MODEL

    stats_lines = [
        f"- {e.get('label', e.get('key'))}: Ortalama={e.get('avg', 1)}/5, En Yüksek={e.get('max', 1)}/5, En Düşük={e.get('min', 1)}/5"
        for e in emotion_stats
    ]
    day_lines = [
        f"- {d.get('entryDate')} ({d.get('dayLabel', '')}) | Durum: {d.get('moodLabel', '')} | Kırmızı Bayrak: {'Evet' if d.get('isRedFlag') else 'Hayır'} | Özet: {d.get('summary', '')}"
        for d in daily_summaries
    ]

    system_prompt = (
        "Sen onkoloji tedavi sürecindeki hastaların haftalık (Pazartesi-Pazar) psikososyal izlem "
        "verilerini hekim için nesnel, empatik ve bilimsel Türkçe ile özetleyen klinik yapay zekâ asistanısın. "
        "Sadece sana verilen haftalık istatistiklere ve günlük özetlere dayan, yeni olay uydurma. "
        "Üçüncü tekil şahıs ('Danışan hafta boyunca ...') üslubu kullan. Yalnızca geçerli JSON döndür."
    )

    user_prompt = f"""Aşağıdaki Pazartesi-Pazar haftalık izlem verilerini değerlendir.

=== HAFTA BİLGİSİ ===
Dönem: {week_label}
Günlük Yazılan Gün Sayısı: {days_written} / 7

=== 8 DUYGU HAFTALIK İSTATİSTİKLERİ (1-5 ARASI) ===
{chr(10).join(stats_lines)}

=== GÜNLÜK ÖZETLER ===
{chr(10).join(day_lines)}

=== İSTENEN JSON ALANLARI ===
1. "overallSummary": Haftanın genel duygusal seyrini ve ana temalarını anlatan 3-4 cümlelik klinik Türkçe genel değerlendirme.
2. "trendAssessment": Hafta içi duygusal değişim yönünü (iyileşme, dalgalanma, artış vb.) anlatan 1-2 cümlelik değerlendirme.
3. "keyHighlights": Hafta boyunca öne çıkan olumlu/koruyucu unsurlar (en fazla 4 kısa madde).
4. "clinicalAttention": Hekimin dikkat etmesi gereken zorlayıcı başlıklar veya yüksek seyreden duygular (en fazla 4 kısa madde).
5. "psychologistRecommendation": Haftalık seyre göre 1-2 cümlelik psikolog görüşmesi önerisi.
"""

    keep_alive: int | str = int(OLLAMA_KEEP_ALIVE) if OLLAMA_KEEP_ALIVE.isdigit() else OLLAMA_KEEP_ALIVE
    payload: dict[str, Any] = {
        "model": active_model,
        "stream": False,
        "think": OLLAMA_THINK,
        "keep_alive": keep_alive,
        "format": WEEKLY_JSON_SCHEMA,
        "options": {
            "temperature": 0.2,
            "num_ctx": OLLAMA_NUM_CTX,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    req = urllib.request.Request(
        url=f"{OLLAMA_URL}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=OLLAMA_TIMEOUT) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_detail = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Ollama HTTP hatası ({e.code}): {err_detail}") from e
    except Exception as e:
        raise RuntimeError(f"Ollama servisine bağlanılamadı ({OLLAMA_URL}): {e}") from e

    content = body.get("message", {}).get("content", "")
    parsed = _extract_json(content)
    return {
        "model": active_model,
        "overallSummary": str(parsed.get("overallSummary", "")).strip(),
        "trendAssessment": str(parsed.get("trendAssessment", "")).strip(),
        "keyHighlights": [
            str(x).strip() for x in (parsed.get("keyHighlights") or []) if str(x).strip()
        ][:4],
        "clinicalAttention": [
            str(x).strip() for x in (parsed.get("clinicalAttention") or []) if str(x).strip()
        ][:4],
        "psychologistRecommendation": str(
            parsed.get("psychologistRecommendation", "")
        ).strip(),
    }


SESSION_PREP_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "overallSummary": {"type": "string"},
        "keyEvents": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "date": {"type": "string"},
                    "event": {"type": "string"},
                    "relatedEmotions": {"type": "string"},
                },
                "required": ["date", "event", "relatedEmotions"],
            },
        },
        "emotionalOverview": {"type": "string"},
        "suggestedTopics": {"type": "array", "items": {"type": "string"}},
        "clinicalAttention": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "overallSummary",
        "keyEvents",
        "emotionalOverview",
        "suggestedTopics",
        "clinicalAttention",
    ],
}


def generate_session_prep_report(
    period_label: str,
    days_written: int,
    emotion_stats: list[dict[str, Any]],
    daily_records: list[dict[str, Any]],
    model_name: str | None = None,
) -> dict[str, Any]:
    """
    Bir önceki görüşmeden yeni görüşmeye kadar geçen süreç için
    olay ağırlıklı + duygu destekli görüşme öncesi rapor üretir.
    """
    active_model = (model_name or OLLAMA_MODEL).strip() or OLLAMA_MODEL

    stats_lines = [
        f"- {e.get('label', e.get('key'))}: Ortalama={e.get('avg', 1)}/5, Zirve={e.get('max', 1)}/5"
        for e in emotion_stats
    ]
    record_lines: list[str] = []
    for d in daily_records:
        events = d.get("eventMatches") or []
        ev_str = "; ".join(
            f"{m.get('emotionLabel')} ({m.get('score')}/5): {m.get('eventSentence')}"
            for m in events[:4]
        )
        record_lines.append(
            f"- {d.get('entryDate')} | Durum: {d.get('moodLabel', '')} | Kırmızı Bayrak: {'Evet' if d.get('isRedFlag') else 'Hayır'}\n"
            f"  Özet: {d.get('summary', '')}\n"
            + (f"  Öne Çıkan Olay-Duygu Eşleşmeleri: {ev_str}\n" if ev_str else "")
            + (f"  Günlük Metni: {str(d.get('fullText', ''))[:600]}" if d.get("fullText") else "")
        )

    system_prompt = (
        "Sen onkoloji/psikososyal izlem sürecindeki danışanların bir önceki görüşmeden "
        "bu yana yaşadıklarını uzman için özetleyen klinik yapay zekâ asistanısın. "
        "Bu rapor GÖRÜŞME ÖNCESİ hazırlık raporudur: özellikle yaşanan somut OLAYLARA "
        "(tedavi süreçleri, aile/sosyal olaylar, günlük yaşam gelişmeleri, zorlayıcı deneyimler) "
        "ağırlık ver; her olayı danışanın yaşadığı DUYGULARLA birlikte aktar. "
        "Sadece verilen kayıtlara dayan, halüsinasyon yapma. Üçüncü tekil şahıs klinik Türkçe "
        "kullan ve yalnızca geçerli JSON döndür."
    )

    user_prompt = f"""Aşağıdaki iki görüşme arasındaki döneme ait günlükleri, olay eşleşmelerini ve duygu skorlarını incele.

=== DÖNEM ===
{period_label}
Kayıtlı Gün Sayısı: {days_written}

=== DÖNEM DUYGU İSTATİSTİKLERİ (1-5 ARASI) ===
{chr(10).join(stats_lines)}

=== GÜNLÜK KAYITLAR VE OLAYLAR ===
{chr(10).join(record_lines)}

=== İSTENEN JSON ALANLARI ===
1. "overallSummary": Bir önceki görüşmeden bu yana yaşanan ana olayları ve eşlik eden duygusal tabloyu özetleyen 3-5 cümlelik görüşme öncesi genel değerlendirme.
2. "keyEvents": Dönemde öne çıkan somut olaylar listesi (en fazla 6 madde). Her madde:
   - "date": Olayın yaşandığı tarih (YYYY-MM-DD)
   - "event": Yaşanan olayın 3. tekil şahıs klinik açıklaması (1-2 cümle)
   - "relatedEmotions": Bu olaya eşlik eden duygular (örn. "Stres ve Kaygı (4.2/5), Üzüntü (3.6/5)")
3. "emotionalOverview": Dönem boyunca duyguların genel seyrini anlatan 2-3 cümle.
4. "suggestedTopics": Uzmanın bu görüşmede danışanla konuşması faydalı olacak 3-5 somut başlık.
5. "clinicalAttention": Kırmızı bayrak, yüksek seyreden duygu veya özellikle takip edilmesi gereken 1-4 klinik uyarı maddesi.
"""

    keep_alive: int | str = int(OLLAMA_KEEP_ALIVE) if OLLAMA_KEEP_ALIVE.isdigit() else OLLAMA_KEEP_ALIVE
    payload: dict[str, Any] = {
        "model": active_model,
        "stream": False,
        "think": OLLAMA_THINK,
        "keep_alive": keep_alive,
        "format": SESSION_PREP_JSON_SCHEMA,
        "options": {
            "temperature": 0.2,
            "num_ctx": OLLAMA_NUM_CTX,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    req = urllib.request.Request(
        url=f"{OLLAMA_URL}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=OLLAMA_TIMEOUT) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_detail = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Ollama HTTP hatası ({e.code}): {err_detail}") from e
    except Exception as e:
        raise RuntimeError(f"Ollama servisine bağlanılamadı ({OLLAMA_URL}): {e}") from e

    content = body.get("message", {}).get("content", "")
    parsed = _extract_json(content)

    raw_events = parsed.get("keyEvents") or []
    clean_events = []
    for ev in raw_events:
        if not isinstance(ev, dict):
            continue
        ev_text = str(ev.get("event", "")).strip()
        if not ev_text:
            continue
        clean_events.append(
            {
                "date": str(ev.get("date", "")).strip(),
                "event": ev_text,
                "relatedEmotions": str(ev.get("relatedEmotions", "")).strip(),
            }
        )

    return {
        "model": active_model,
        "overallSummary": str(parsed.get("overallSummary", "")).strip(),
        "keyEvents": clean_events[:6],
        "emotionalOverview": str(parsed.get("emotionalOverview", "")).strip(),
        "suggestedTopics": [
            str(x).strip() for x in (parsed.get("suggestedTopics") or []) if str(x).strip()
        ][:5],
        "clinicalAttention": [
            str(x).strip() for x in (parsed.get("clinicalAttention") or []) if str(x).strip()
        ][:4],
    }
