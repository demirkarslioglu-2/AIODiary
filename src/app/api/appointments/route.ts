import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const doctorId = req.nextUrl.searchParams.get("doctorId")?.trim() || "";
  const patientId = req.nextUrl.searchParams.get("patientId")?.trim() || "";

  if (!doctorId && !patientId) {
    return NextResponse.json(
      { ok: false, error: "doctorId veya patientId zorunludur." },
      { status: 400 }
    );
  }

  let query = sb
    .from("appointments")
    .select("*")
    .order("appointment_date", { ascending: true })
    .order("appointment_time", { ascending: true });

  if (doctorId) query = query.eq("doctor_id", doctorId);
  if (patientId) query = query.eq("patient_id", patientId);

  const { data, error } = await query;
  if (error) {
    // Tablo henüz oluşturulmadıysa arayüzü kırmadan boş liste + uyarı dön
    if (/appointments/i.test(error.message) && /does not exist|schema cache/i.test(error.message)) {
      return NextResponse.json({
        ok: true,
        appointments: [],
        migrationNeeded: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  const appointments = (data || []).map((a) => ({
    id: a.id,
    doctorId: a.doctor_id,
    patientId: a.patient_id,
    appointmentDate: a.appointment_date,
    appointmentTime: a.appointment_time || "10:00",
    title: a.title || "Psikososyal İzlem Görüşmesi",
    notes: a.notes || undefined,
    createdAt: a.created_at,
  }));

  return NextResponse.json({ ok: true, appointments });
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
  const doctorId = typeof body.doctorId === "string" ? body.doctorId.trim() : "";
  const patientId = typeof body.patientId === "string" ? body.patientId.trim() : "";
  const appointmentDate =
    typeof body.appointmentDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.appointmentDate)
      ? body.appointmentDate
      : "";
  const appointmentTime =
    typeof body.appointmentTime === "string" && body.appointmentTime.trim()
      ? body.appointmentTime.trim()
      : "10:00";
  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim()
      : "Psikososyal İzlem Görüşmesi";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";

  if (!doctorId || !patientId || !appointmentDate) {
    return NextResponse.json(
      { ok: false, error: "Uzman, danışan ve görüşme tarihi zorunludur." },
      { status: 400 }
    );
  }

  const { data, error } = await sb
    .from("appointments")
    .insert({
      doctor_id: doctorId,
      patient_id: patientId,
      appointment_date: appointmentDate,
      appointment_time: appointmentTime,
      title,
      notes: notes || null,
    })
    .select()
    .single();

  if (error || !data) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Görüşme kaydedilemedi." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    appointment: {
      id: data.id,
      doctorId: data.doctor_id,
      patientId: data.patient_id,
      appointmentDate: data.appointment_date,
      appointmentTime: data.appointment_time || "10:00",
      title: data.title || "Psikososyal İzlem Görüşmesi",
      notes: data.notes || undefined,
      createdAt: data.created_at,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "Supabase yapılandırması eksik." },
      { status: 500 }
    );
  }

  const id = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "id zorunludur." },
      { status: 400 }
    );
  }

  const { error } = await sb.from("appointments").delete().eq("id", id);
  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
