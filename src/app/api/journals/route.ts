import { NextRequest, NextResponse } from "next/server";
import { analyzeJournalStub } from "@/lib/ai-stub";
import { decryptText, encryptText } from "@/lib/crypto";
import { getSupabaseServerClient } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const patientId = req.nextUrl.searchParams.get("patientId")?.trim() || "";
  if (!patientId) {
    return NextResponse.json(
      { ok: false, error: "patientId zorunludur." },
      { status: 400 }
    );
  }

  const { data, error } = await sb
    .from("journals")
    .select("*")
    .eq("patient_id", patientId)
    .order("entry_date", { ascending: false });

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  try {
    const journals = (data || []).map((j) => ({
      id: j.id,
      patientId: j.patient_id,
      doctorId: j.doctor_id,
      content: decryptText(j.content || ""),
      entryDate: j.entry_date,
      isLocked: false,
      reportGenerated: j.report_generated,
      createdAt: j.created_at,
      updatedAt: j.updated_at || undefined,
    }));
    return NextResponse.json({ ok: true, journals });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Günlükler çözülemedi.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const patientId = typeof body.patientId === "string" ? body.patientId.trim() : "";
  const doctorId = typeof body.doctorId === "string" ? body.doctorId.trim() : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const entryDate =
    typeof body.entryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.entryDate)
      ? body.entryDate
      : new Date().toISOString().slice(0, 10);

  if (!patientId || !doctorId || !content) {
    return NextResponse.json(
      { ok: false, error: "patientId, doctorId ve content zorunludur." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const signalCheck = analyzeJournalStub(content);
  const encryptedContent = encryptText(content);

  const { data: existing } = await sb
    .from("journals")
    .select("id")
    .eq("patient_id", patientId)
    .eq("entry_date", entryDate)
    .maybeSingle();

  if (existing) {
    const { data: updated, error } = await sb
      .from("journals")
      .update({ content: encryptedContent, updated_at: now })
      .eq("id", existing.id)
      .select()
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { ok: false, error: error?.message || "Günlük güncellenemedi." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      isRedFlagSignal: signalCheck.isRedFlag,
      journal: {
        id: updated.id,
        patientId: updated.patient_id,
        doctorId: updated.doctor_id,
        content,
        entryDate: updated.entry_date,
        isLocked: updated.is_locked,
        reportGenerated: updated.report_generated,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      },
    });
  }

  const { data: inserted, error } = await sb
    .from("journals")
    .insert({
      patient_id: patientId,
      doctor_id: doctorId,
      content: encryptedContent,
      entry_date: entryDate,
      is_locked: false,
      report_generated: false,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Günlük kaydedilemedi." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    isRedFlagSignal: signalCheck.isRedFlag,
    journal: {
      id: inserted.id,
      patientId: inserted.patient_id,
      doctorId: inserted.doctor_id,
      content,
      entryDate: inserted.entry_date,
      isLocked: inserted.is_locked,
      reportGenerated: inserted.report_generated,
      createdAt: inserted.created_at,
      updatedAt: inserted.updated_at,
    },
  });
}
