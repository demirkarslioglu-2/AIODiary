import {
  AIReport,
  Doctor,
  DoctorFeedback,
  JournalEntry,
  Patient,
  Role,
  SessionUser,
} from "@/types";
import { analyzeJournalStub } from "@/lib/ai-stub";
import { getSupabaseClient } from "@/lib/supabase";

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function generatePatientCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `AIO-${num}`;
}

function requireSupabase() {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error(
      "Supabase bağlı değil. Lütfen .env.local dosyasına NEXT_PUBLIC_SUPABASE_URL ve NEXT_PUBLIC_SUPABASE_ANON_KEY ekleyin."
    );
  }
  return sb;
}

// ============================================================
// SUPABASE AUTH SESSION YÖNETİMİ
// ============================================================
export async function getCurrentSession(): Promise<SessionUser | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;

  const {
    data: { session },
  } = await sb.auth.getSession();

  if (!session?.user) return null;

  const { data: profile } = await sb
    .from("profiles")
    .select("*")
    .eq("id", session.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) return null;

  const user: SessionUser = {
    id: profile.id,
    role: profile.role as Role,
    firstName: profile.first_name,
    lastName: profile.last_name,
    email: profile.email,
  };

  if (profile.role === "PATIENT") {
    const { data: pat } = await sb
      .from("patients")
      .select("*")
      .eq("auth_user_id", profile.id)
      .maybeSingle();

    if (pat) {
      user.patientRecordId = pat.id;
      user.doctorId = pat.doctor_id;
      user.patientCode = pat.patient_code;
    }
  }

  return user;
}

export async function signOutUser(): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut();
}

// ============================================================
// SUPABASE AUTH GİRİŞ & KAYIT
// ============================================================
export async function loginWithEmail(
  email: string,
  password: string,
  expectedRole: Role
): Promise<{ user?: SessionUser; error?: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    return {
      error:
        "Supabase bağlantısı yapılandırılmamış (.env.local dosyasında anahtarlar eksik).",
    };
  }

  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await sb.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (error || !data.user) {
    return { error: "E-posta veya şifre hatalı (veya e-posta henüz onaylanmamış)." };
  }

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profErr) {
    await sb.auth.signOut();
    return { error: `Profil okuma hatası: ${profErr.message}` };
  }

  if (!profile) {
    await sb.auth.signOut();
    return { error: "Bu hesap için sistem profili bulunamadı." };
  }

  if (profile.role !== expectedRole) {
    await sb.auth.signOut();
    return {
      error:
        expectedRole === "ADMIN"
          ? "Bu hesabın Admin yetkisi bulunmuyor."
          : expectedRole === "DOCTOR"
            ? "Bu hesap Doktor rolüne sahip değil."
            : "Bu hesap Danışan rolüne sahip değil.",
    };
  }

  if (!profile.is_active) {
    await sb.auth.signOut();
    return { error: "Bu hesap yönetici tarafından pasife alınmış." };
  }

  const sessionUser = await getCurrentSession();
  return { user: sessionUser || undefined };
}

/**
 * Adım 1 (Danışan Kayıt): E-posta ve şifre ile Supabase Auth hesabı açar.
 * Ardından Adım 2'de doktorun verdiği Hasta ID istenerek doktor-danışan bağlantısı yapılır.
 */
export async function signUpPatientAccount(params: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}): Promise<{ user?: SessionUser; needsEmailConfirm?: boolean; error?: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    return { error: "Supabase bağlantısı yapılandırılmamış (.env.local eksik)." };
  }

  const cleanEmail = params.email.trim().toLowerCase();
  const firstName = params.firstName.trim();
  const lastName = params.lastName.trim();

  if (!firstName || !lastName || !cleanEmail || params.password.length < 6) {
    return { error: "Ad, soyad, e-posta ve en az 6 karakterli şifre zorunludur." };
  }

  const { data, error } = await sb.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: { role: "PATIENT", first_name: firstName, last_name: lastName },
    },
  });

  if (error || !data.user) {
    return { error: error?.message || "Kayıt oluşturulamadı." };
  }

  // Eğer Supabase projesinde "Confirm email" açıksa session hemen gelmeyebilir
  if (!data.session) {
    return {
      needsEmailConfirm: true,
      error:
        "Hesabınız oluşturuldu. Lütfen e-postanıza gelen doğrulama bağlantısına tıkladıktan sonra giriş yapıp doktorunuzun verdiği Danışan ID'yi girin.",
    };
  }

  const { error: profErr } = await sb.from("profiles").upsert({
    id: data.user.id,
    role: "PATIENT",
    first_name: firstName,
    last_name: lastName,
    email: cleanEmail,
    is_active: true,
  });

  if (profErr) {
    return { error: "Profil kaydı oluşturulamadı: " + profErr.message };
  }

  const sessionUser = await getCurrentSession();
  return { user: sessionUser || undefined };
}

/**
 * Adım 2 (Danışan - Doktor Eşleşmesi):
 * Giriş yapmış danışan doktorun verdiği Hasta ID'yi girer ve doktora bağlanır.
 */
export async function linkPatientToDoctor(
  patientCode: string
): Promise<{ user?: SessionUser; error?: string }> {
  const sb = requireSupabase();
  const code = patientCode.trim().toUpperCase();
  if (!code) {
    return { error: "Lütfen doktorunuzun verdiği Danışan ID'yi girin." };
  }

  const {
    data: { session },
  } = await sb.auth.getSession();
  if (!session?.user) {
    return { error: "Oturum bulunamadı. Lütfen tekrar giriş yapın." };
  }

  const { data: existing, error: findErr } = await sb
    .from("patients")
    .select("*")
    .eq("patient_code", code)
    .maybeSingle();

  if (findErr || !existing) {
    return {
      error: "Bu Danışan ID bulunamadı. Lütfen doktorunuzun verdiği ID'yi kontrol edin.",
    };
  }

  if (existing.is_registered && existing.auth_user_id !== session.user.id) {
    return { error: "Bu Danışan ID başka bir danışan hesabına bağlanmış." };
  }

  const { error: updErr } = await sb
    .from("patients")
    .update({
      auth_user_id: session.user.id,
      email: session.user.email,
      is_registered: true,
    })
    .eq("id", existing.id);

  if (updErr) {
    return { error: "Doktor bağlantısı yapılamadı: " + updErr.message };
  }

  const updatedSession = await getCurrentSession();
  return { user: updatedSession || undefined };
}

// ============================================================
// GECE 00:00 RAPORLAMA & KİLİTLEME (Otomatik Yakalama)
// ============================================================
export async function finalizePastDayJournals(): Promise<number> {
  const sb = getSupabaseClient();
  if (!sb) return 0;

  const today = getTodayISO();
  const { data: pending } = await sb
    .from("journals")
    .select("*")
    .lt("entry_date", today)
    .eq("report_generated", false);

  if (!pending || pending.length === 0) return 0;

  let count = 0;
  for (const j of pending) {
    const analysis = analyzeJournalStub(j.content);
    const { data: insertedRep, error: repErr } = await sb
      .from("reports")
      .upsert(
        {
          journal_id: j.id,
          patient_id: j.patient_id,
          doctor_id: j.doctor_id,
          entry_date: j.entry_date,
          full_text: j.content,
          mood_label: analysis.moodLabel,
          stress_score: analysis.stressScore,
          anxiety_score: analysis.anxietyScore,
          hope_score: analysis.hopeScore,
          emotions: analysis.emotions,
          protective_factors: analysis.protectiveFactors,
          psychologist_needed: analysis.psychologistNeeded,
          psychologist_recommendation: analysis.psychologistRecommendation,
          psychologist_reason: analysis.psychologistReason,
          risk_level: analysis.riskLevel,
          is_red_flag: analysis.isRedFlag,
          red_flag_reason: analysis.redFlagReason || null,
          themes: analysis.themes,
          summary: analysis.summary,
          pdf_url: "dynamic",
          is_reviewed: false,
        },
        { onConflict: "journal_id" }
      )
      .select("id")
      .single();

    if (!repErr && insertedRep) {
      await sb
        .from("reports")
        .update({ pdf_url: `/api/reports/${insertedRep.id}/pdf` })
        .eq("id", insertedRep.id);

      await sb
        .from("journals")
        .update({
          is_locked: true,
          report_generated: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", j.id);
      count++;
    }
  }
  return count;
}

// ============================================================
// ADMIN — DOKTOR HESABI AÇMA, LİSTELEME VE DÜZENLEME
// ============================================================
export async function listDoctors(): Promise<Doctor[]> {
  const sb = requireSupabase();
  const { data } = await sb
    .from("profiles")
    .select("*")
    .eq("role", "DOCTOR")
    .order("created_at", { ascending: false });

  return (data || []).map((d) => ({
    id: d.id,
    firstName: d.first_name,
    lastName: d.last_name,
    email: d.email,
    specialty: d.specialty || "Tıbbi Onkoloji",
    isActive: d.is_active,
    createdAt: d.created_at,
  }));
}

export async function createDoctor(input: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  specialty?: string;
}): Promise<{ doctor?: Doctor; error?: string }> {
  const sb = requireSupabase();
  const {
    data: { session },
  } = await sb.auth.getSession();

  if (!session?.access_token) {
    return { error: "Admin oturumu bulunamadı." };
  }

  const res = await fetch("/api/admin/doctors", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(input),
  });

  const json = await res.json();
  if (!res.ok) {
    return { error: json.error || "Doktor oluşturulamadı." };
  }
  return { doctor: json.doctor };
}

export async function updateDoctor(
  id: string,
  updates: {
    firstName?: string;
    lastName?: string;
    email?: string;
    password?: string;
    specialty?: string;
    isActive?: boolean;
  }
): Promise<{ doctor?: Doctor; error?: string }> {
  const sb = requireSupabase();
  const {
    data: { session },
  } = await sb.auth.getSession();

  if (!session?.access_token) {
    return { error: "Admin oturumu bulunamadı." };
  }

  const res = await fetch("/api/admin/doctors", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ id, ...updates }),
  });

  const json = await res.json();
  if (!res.ok) {
    return { error: json.error || "Doktor güncellenemedi." };
  }
  return { doctor: json.doctor };
}

// ============================================================
// DOCTOR — PATIENTS, REPORTS & FEEDBACK
// ============================================================
export async function listDoctorPatients(doctorId: string): Promise<Patient[]> {
  const sb = requireSupabase();
  const { data } = await sb
    .from("patients")
    .select("*")
    .eq("doctor_id", doctorId)
    .order("created_at", { ascending: false });

  return (data || []).map((p) => ({
    id: p.id,
    patientCode: p.patient_code,
    doctorId: p.doctor_id,
    authUserId: p.auth_user_id || undefined,
    firstName: p.first_name,
    lastName: p.last_name,
    email: p.email || undefined,
    isRegistered: p.is_registered,
    createdAt: p.created_at,
  }));
}

export async function createPatientForDoctor(params: {
  doctorId: string;
  firstName: string;
  lastName: string;
}): Promise<{ patient?: Patient; error?: string }> {
  const sb = requireSupabase();
  const code = generatePatientCode();

  const { data, error } = await sb
    .from("patients")
    .insert({
      patient_code: code,
      doctor_id: params.doctorId,
      first_name: params.firstName.trim(),
      last_name: params.lastName.trim(),
      is_registered: false,
    })
    .select()
    .single();

  if (error || !data) {
    return { error: error?.message || "Danışan tanımlanamadı." };
  }
  return {
    patient: {
      id: data.id,
      patientCode: data.patient_code,
      doctorId: data.doctor_id,
      firstName: data.first_name,
      lastName: data.last_name,
      isRegistered: data.is_registered,
      createdAt: data.created_at,
    },
  };
}

export async function listDoctorReports(doctorId: string): Promise<AIReport[]> {
  const sb = requireSupabase();
  const { data } = await sb
    .from("reports")
    .select("*")
    .eq("doctor_id", doctorId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false });

  return (data || []).map((r) => {
    const fallback = analyzeJournalStub(r.full_text || "");
    const emotions =
      Array.isArray(r.emotions) && r.emotions.length === 8
        ? r.emotions
        : fallback.emotions;
    return {
      id: r.id,
      journalId: r.journal_id,
      patientId: r.patient_id,
      doctorId: r.doctor_id,
      entryDate: r.entry_date,
      fullText: r.full_text,
      moodLabel: r.mood_label,
      stressScore: r.stress_score,
      anxietyScore: r.anxiety_score,
      hopeScore: r.hope_score,
      emotions,
      protectiveFactors:
        Array.isArray(r.protective_factors) && r.protective_factors.length > 0
          ? r.protective_factors
          : fallback.protectiveFactors,
      positiveExpressions: Array.isArray(r.positive_expressions)
        ? r.positive_expressions
        : [],
      negativeExpressions: Array.isArray(r.negative_expressions)
        ? r.negative_expressions
        : [],
      emotionEventMatches: Array.isArray(r.emotion_event_matches)
        ? r.emotion_event_matches
        : [],
      psychologistNeeded:
        typeof r.psychologist_needed === "boolean"
          ? r.psychologist_needed
          : fallback.psychologistNeeded,
      psychologistRecommendation:
        r.psychologist_recommendation || fallback.psychologistRecommendation,
      psychologistReason: r.psychologist_reason || fallback.psychologistReason,
      riskLevel: r.risk_level,
      isRedFlag: r.is_red_flag,
      redFlagReason: r.red_flag_reason || undefined,
      themes: r.themes || [],
      summary: r.summary,
      pdfUrl: `/api/reports/${r.id}/pdf`,
      isReviewed: r.is_reviewed,
      reviewedAt: r.reviewed_at || undefined,
      createdAt: r.created_at,
    };
  });
}

export async function countDoctorTodayDrafts(doctorId: string): Promise<number> {
  const sb = requireSupabase();
  const today = getTodayISO();
  const { count } = await sb
    .from("journals")
    .select("*", { count: "exact", head: true })
    .eq("doctor_id", doctorId)
    .eq("entry_date", today)
    .eq("report_generated", false);
  return count || 0;
}

export async function markReportReviewed(reportId: string): Promise<void> {
  const sb = requireSupabase();
  await sb
    .from("reports")
    .update({ is_reviewed: true, reviewed_at: new Date().toISOString() })
    .eq("id", reportId);
}

export async function sendDoctorFeedback(params: {
  doctorId: string;
  patientId: string;
  message: string;
  targetDate?: string;
}): Promise<DoctorFeedback | null> {
  const sb = requireSupabase();
  const targetDate = params.targetDate || getTodayISO();

  const { data, error } = await sb
    .from("feedbacks")
    .insert({
      doctor_id: params.doctorId,
      patient_id: params.patientId,
      target_date: targetDate,
      message: params.message.trim(),
    })
    .select()
    .single();

  if (error || !data) return null;
  return {
    id: data.id,
    doctorId: data.doctor_id,
    patientId: data.patient_id,
    targetDate: data.target_date,
    message: data.message,
    isRead: data.is_read,
    createdAt: data.created_at,
  };
}

export async function listPatientFeedbacks(
  patientId: string
): Promise<DoctorFeedback[]> {
  const sb = requireSupabase();
  const { data } = await sb
    .from("feedbacks")
    .select("*")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });

  return (data || []).map((f) => ({
    id: f.id,
    doctorId: f.doctor_id,
    patientId: f.patient_id,
    targetDate: f.target_date,
    message: f.message,
    isRead: f.is_read,
    createdAt: f.created_at,
  }));
}

// ============================================================
// PATIENT — JOURNALS (Gün içi düzenlenebilir, 00:00'da kilitlenir)
// ============================================================
export async function listPatientJournals(
  patientId: string
): Promise<JournalEntry[]> {
  const sb = requireSupabase();
  const today = getTodayISO();

  const { data } = await sb
    .from("journals")
    .select("*")
    .eq("patient_id", patientId)
    .order("entry_date", { ascending: false });

  return (data || []).map((j) => ({
    id: j.id,
    patientId: j.patient_id,
    doctorId: j.doctor_id,
    content: j.content,
    entryDate: j.entry_date,
    isLocked: false,
    reportGenerated: j.report_generated,
    createdAt: j.created_at,
    updatedAt: j.updated_at || undefined,
  }));
}

export async function saveTodayJournal(params: {
  patientId: string;
  doctorId: string;
  content: string;
}): Promise<{ journal?: JournalEntry; isRedFlagSignal: boolean; error?: string }> {
  const sb = requireSupabase();
  const today = getTodayISO();
  const trimmed = params.content.trim();
  const now = new Date().toISOString();
  const signalCheck = analyzeJournalStub(trimmed);

  const { data: existing } = await sb
    .from("journals")
    .select("*")
    .eq("patient_id", params.patientId)
    .eq("entry_date", today)
    .maybeSingle();

  if (existing) {
    const { data: updated, error } = await sb
      .from("journals")
      .update({ content: trimmed, updated_at: now })
      .eq("id", existing.id)
      .select()
      .single();

    if (error || !updated) {
      return { isRedFlagSignal: false, error: "Günlük güncellenemedi." };
    }
    return {
      isRedFlagSignal: signalCheck.isRedFlag,
      journal: {
        id: updated.id,
        patientId: updated.patient_id,
        doctorId: updated.doctor_id,
        content: updated.content,
        entryDate: updated.entry_date,
        isLocked: updated.is_locked,
        reportGenerated: updated.report_generated,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      },
    };
  }

  const { data: inserted, error } = await sb
    .from("journals")
    .insert({
      patient_id: params.patientId,
      doctor_id: params.doctorId,
      content: trimmed,
      entry_date: today,
      is_locked: false,
      report_generated: false,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    return { isRedFlagSignal: false, error: "Günlük kaydedilemedi." };
  }
  return {
    isRedFlagSignal: signalCheck.isRedFlag,
    journal: {
      id: inserted.id,
      patientId: inserted.patient_id,
      doctorId: inserted.doctor_id,
      content: inserted.content,
      entryDate: inserted.entry_date,
      isLocked: inserted.is_locked,
      reportGenerated: inserted.report_generated,
      createdAt: inserted.created_at,
      updatedAt: inserted.updated_at,
    },
  };
}

export async function getDoctorById(doctorId: string): Promise<Doctor | null> {
  const sb = requireSupabase();
  const { data } = await sb
    .from("profiles")
    .select("*")
    .eq("id", doctorId)
    .eq("role", "DOCTOR")
    .maybeSingle();

  if (!data) return null;
  return {
    id: data.id,
    firstName: data.first_name,
    lastName: data.last_name,
    email: data.email,
    specialty: data.specialty || "Tıbbi Onkoloji",
    isActive: data.is_active,
    createdAt: data.created_at,
  };
}
