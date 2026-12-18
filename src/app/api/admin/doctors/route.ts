import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function verifyAdminCaller(req: NextRequest) {
  const sb = getAdminClient();
  if (!sb) {
    return {
      error: NextResponse.json(
        {
          error:
            "Sunucu yapılandırması eksik: .env.local içinde SUPABASE_SERVICE_ROLE_KEY tanımlı olmalıdır.",
        },
        { status: 500 }
      ),
    };
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return {
      error: NextResponse.json({ error: "Yetkisiz istek." }, { status: 401 }),
    };
  }

  const { data: userData, error: userErr } = await sb.auth.getUser(token);
  if (userErr || !userData?.user) {
    return {
      error: NextResponse.json({ error: "Geçersiz oturum." }, { status: 401 }),
    };
  }

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .select("role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profErr) {
    return {
      error: NextResponse.json(
        { error: `Sunucu profil okuma hatası: ${profErr.message}` },
        { status: 500 }
      ),
    };
  }

  if (!profile) {
    return {
      error: NextResponse.json(
        {
          error:
            "Sunucu admin profilini okuyamadı. .env.local içindeki SUPABASE_SERVICE_ROLE_KEY değerinin 'service_role' (secret) anahtarı olduğundan ve service_role GRANT yetkisinin verildiğinden emin olun.",
        },
        { status: 403 }
      ),
    };
  }

  if (profile.role !== "ADMIN" || !profile.is_active) {
    return {
      error: NextResponse.json(
        { error: "Bu işlem için Admin yetkisi gereklidir." },
        { status: 403 }
      ),
    };
  }

  return { sb };
}

/**
 * POST /api/admin/doctors
 * Admin panelinden yeni doktora Supabase Auth hesabı + profiles kaydı açar.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdminCaller(req);
  if ("error" in auth) return auth.error;
  const { sb } = auth;

  const body = await req.json();
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const specialty = String(body.specialty || "Tıbbi Onkoloji").trim();

  if (!firstName || !lastName || !email || password.length < 6) {
    return NextResponse.json(
      { error: "Ad, soyad, e-posta ve en az 6 karakterli şifre zorunludur." },
      { status: 400 }
    );
  }

  const { data: createdAuth, error: authErr } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "DOCTOR", first_name: firstName, last_name: lastName },
  });

  if (authErr || !createdAuth.user) {
    return NextResponse.json(
      { error: authErr?.message || "Supabase Auth doktor hesabı oluşturulamadı." },
      { status: 400 }
    );
  }

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .insert({
      id: createdAuth.user.id,
      role: "DOCTOR",
      first_name: firstName,
      last_name: lastName,
      email,
      specialty,
      is_active: true,
    })
    .select()
    .single();

  if (profErr || !profile) {
    await sb.auth.admin.deleteUser(createdAuth.user.id);
    return NextResponse.json(
      { error: profErr?.message || "Doktor profili kaydedilemedi." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    doctor: {
      id: profile.id,
      firstName: profile.first_name,
      lastName: profile.last_name,
      email: profile.email,
      specialty: profile.specialty,
      isActive: profile.is_active,
      createdAt: profile.created_at,
    },
  });
}

/**
 * PATCH /api/admin/doctors
 * Admin panelinden mevcut doktorun profilini ve (girildiyse) Supabase Auth e-posta/şifresini günceller.
 */
export async function PATCH(req: NextRequest) {
  const auth = await verifyAdminCaller(req);
  if ("error" in auth) return auth.error;
  const { sb } = auth;

  const body = await req.json();
  const id = String(body.id || "").trim();
  if (!id) {
    return NextResponse.json({ error: "Doktor ID zorunludur." }, { status: 400 });
  }

  const authUpdates: { email?: string; password?: string; email_confirm?: boolean } = {};
  if (body.email) {
    authUpdates.email = String(body.email).trim().toLowerCase();
    authUpdates.email_confirm = true;
  }
  if (body.password && String(body.password).trim().length >= 6) {
    authUpdates.password = String(body.password).trim();
  }

  if (Object.keys(authUpdates).length > 0) {
    const { error: updAuthErr } = await sb.auth.admin.updateUserById(id, authUpdates);
    if (updAuthErr) {
      return NextResponse.json(
        { error: updAuthErr.message || "Auth bilgileri güncellenemedi." },
        { status: 400 }
      );
    }
  }

  const profileUpdates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (body.firstName !== undefined) profileUpdates.first_name = String(body.firstName).trim();
  if (body.lastName !== undefined) profileUpdates.last_name = String(body.lastName).trim();
  if (body.email !== undefined)
    profileUpdates.email = String(body.email).trim().toLowerCase();
  if (body.specialty !== undefined) profileUpdates.specialty = String(body.specialty).trim();
  if (body.isActive !== undefined) profileUpdates.is_active = Boolean(body.isActive);

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .update(profileUpdates)
    .eq("id", id)
    .eq("role", "DOCTOR")
    .select()
    .single();

  if (profErr || !profile) {
    return NextResponse.json(
      { error: profErr?.message || "Doktor profili güncellenemedi." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    doctor: {
      id: profile.id,
      firstName: profile.first_name,
      lastName: profile.last_name,
      email: profile.email,
      specialty: profile.specialty,
      isActive: profile.is_active,
      createdAt: profile.created_at,
    },
  });
}
