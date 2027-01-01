import { NextRequest, NextResponse } from "next/server";

const AI_INFERENCE_URL = (
  process.env.AI_INFERENCE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const AIODIARY_API_KEY = process.env.AIODIARY_API_KEY?.trim() || "";

const DEFAULT_OPTIONS = [
  { id: "qwen3:14b-q8_0", label: "Qwen 3 14B (qwen3:14b-q8_0)" },
  { id: "gemma4:26b-a4b", label: "Gemma 4 26B-A4B (gemma4:26b-a4b)" },
];

export async function GET() {
  try {
    const res = await fetch(`${AI_INFERENCE_URL}/llm-model`, {
      method: "GET",
      headers: AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : undefined,
      cache: "no-store",
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        {
          ok: false,
          model: "qwen3:14b-q8_0",
          options: DEFAULT_OPTIONS,
          message: `AI sunucusundan LLM bilgisi alınamadı (${res.status}): ${errText}`,
        },
        { status: 502 }
      );
    }

    const data = await res.json();
    return NextResponse.json({
      ok: true,
      model: data.model || "qwen3:14b-q8_0",
      options: Array.isArray(data.options) ? data.options : DEFAULT_OPTIONS,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bağlantı hatası";
    return NextResponse.json(
      {
        ok: false,
        model: "qwen3:14b-q8_0",
        options: DEFAULT_OPTIONS,
        message: `AI sunucusuna bağlanılamadı: ${msg}`,
      },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const model = typeof body.model === "string" ? body.model.trim() : "";

  if (!model) {
    return NextResponse.json(
      { ok: false, message: "model alanı zorunludur." },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(`${AI_INFERENCE_URL}/llm-model`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(AIODIARY_API_KEY ? { "X-API-Key": AIODIARY_API_KEY } : {}),
      },
      body: JSON.stringify({ model }),
      cache: "no-store",
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return NextResponse.json(
        {
          ok: false,
          message: data.detail || `LLM modeli güncellenemedi (${res.status}).`,
        },
        { status: res.status === 400 ? 400 : 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      model: data.model,
      options: Array.isArray(data.options) ? data.options : DEFAULT_OPTIONS,
      message: `Aktif LLM modeli güncellendi: ${data.model}`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bağlantı hatası";
    return NextResponse.json(
      { ok: false, message: `AI sunucusuna bağlanılamadı: ${msg}` },
      { status: 502 }
    );
  }
}
