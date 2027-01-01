import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase";
import { ReviewStatus } from "@/types";

const ALLOWED_STATUSES: ReviewStatus[] = ["PENDING", "OPENED", "READ"];

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const sb = getSupabaseServerClient();

  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const status = String(body.status || "").toUpperCase() as ReviewStatus;

  if (!ALLOWED_STATUSES.includes(status)) {
    return NextResponse.json(
      { ok: false, error: "Geçersiz durum. Beklenen: PENDING | OPENED | READ" },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const baseUpdate = {
    is_reviewed: status === "READ",
    reviewed_at: status === "PENDING" ? null : now,
  };

  // Önce review_status sütunu varsa birlikte güncelle
  let { error } = await sb
    .from("reports")
    .update({ ...baseUpdate, review_status: status })
    .eq("id", id);

  // Eğer Supabase'de review_status sütunu henüz eklenmediyse
  // is_reviewed + reviewed_at ile 3 durumu güvenli şekilde sakla
  if (error && /review_status/i.test(error.message)) {
    const fallbackRes = await sb
      .from("reports")
      .update(baseUpdate)
      .eq("id", id);
    error = fallbackRes.error;
  }

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    status,
    isReviewed: status === "READ",
    reviewedAt: baseUpdate.reviewed_at,
  });
}
