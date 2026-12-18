"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { loginWithEmail, signUpPatientAccount } from "@/lib/store";

interface AuthCardProps {
  initialMode?: "login" | "signup";
}

export function AuthCard({ initialMode = "login" }: AuthCardProps) {
  const router = useRouter();
  const [role, setRole] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [mode, setMode] = useState<"login" | "signup">(initialMode);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRoleSwitch = (nextRole: "PATIENT" | "DOCTOR") => {
    setRole(nextRole);
    setError(null);
    setInfo(null);
    if (nextRole === "DOCTOR") {
      setMode("login");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (role === "DOCTOR") {
        const res = await loginWithEmail(email, password, "DOCTOR");
        if (res.error) {
          setError(res.error);
        } else {
          router.push("/doctor");
        }
      } else if (mode === "login") {
        const res = await loginWithEmail(email, password, "PATIENT");
        if (res.error) {
          setError(res.error);
        } else {
          router.push("/patient");
        }
      } else {
        // Adım 1: Danışan önce e-posta ve şifresiyle Supabase Auth hesabı açar.
        // Adım 2: /patient ekranında doktorun verdiği Hasta ID istenir ve bağlantı yapılır.
        const res = await signUpPatientAccount({
          firstName,
          lastName,
          email,
          password,
        });
        if (res.needsEmailConfirm) {
          setInfo(res.error || "E-posta doğrulama bağlantısı gönderildi.");
        } else if (res.error) {
          setError(res.error);
        } else {
          router.push("/patient");
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F9F8F4] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <BrandLogo size="sm" />
          <Link href="/" className="text-sm text-[#1E3A4C] underline">
            Ana Sayfaya Dön
          </Link>
        </div>

        <div className="bg-white border border-gray-300 rounded-md p-6 space-y-5">
          {/* Rol Seçimi */}
          <div>
            <p className="text-xs font-bold text-gray-600 mb-2">Giriş Rolü Seçin:</p>
            <div className="grid grid-cols-2 border border-gray-300 rounded overflow-hidden">
              <button
                type="button"
                onClick={() => handleRoleSwitch("PATIENT")}
                className={`py-2 text-sm font-bold ${
                  role === "PATIENT"
                    ? "bg-[#3A7D6B] text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Danışan
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch("DOCTOR")}
                className={`py-2 text-sm font-bold border-l border-gray-300 ${
                  role === "DOCTOR"
                    ? "bg-[#1E3A4C] text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Doktor
              </button>
            </div>
          </div>

          <div className="border-b border-gray-200 pb-3">
            <h1 className="text-xl font-bold text-[#1E3A4C]">
              {role === "DOCTOR"
                ? "Doktor Girişi"
                : mode === "login"
                  ? "Danışan Girişi"
                  : "Danışan Hesabı Oluştur"}
            </h1>
            {role === "PATIENT" && (
              <div className="flex gap-4 mt-2 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                    setInfo(null);
                  }}
                  className={
                    mode === "login"
                      ? "font-bold text-[#3A7D6B] underline"
                      : "text-gray-600 hover:underline"
                  }
                >
                  Giriş Yap
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                    setInfo(null);
                  }}
                  className={
                    mode === "signup"
                      ? "font-bold text-[#3A7D6B] underline"
                      : "text-gray-600 hover:underline"
                  }
                >
                  Kayıt Ol
                </button>
              </div>
            )}
          </div>

          {role === "PATIENT" && mode === "signup" && (
            <p className="text-xs text-gray-600 bg-[#F9F8F4] border border-gray-200 p-2.5 rounded">
              Önce e-posta ve şifrenizle hesabınızı oluşturun. Bir sonraki adımda
              doktorunuzun verdiği Danışan ID&apos;yi girerek doktorunuzla eşleşeceksiniz.
            </p>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-300 text-red-800 text-xs rounded">
              {error}
            </div>
          )}

          {info && (
            <div className="p-3 bg-[#E6F0EC] border border-[#3A7D6B]/40 text-[#2E6556] text-xs rounded">
              {info}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {role === "PATIENT" && mode === "signup" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-gray-800 mb-1">
                    Ad
                  </label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Adınız"
                    className="w-full px-3 py-2 border border-gray-400 rounded text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-800 mb-1">
                    Soyad
                  </label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Soyadınız"
                    className="w-full px-3 py-2 border border-gray-400 rounded text-sm bg-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-bold text-gray-800 mb-1">
                E-posta
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ornek@eposta.com"
                className="w-full px-3 py-2 border border-gray-400 rounded text-sm bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-800 mb-1">
                Şifre
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="En az 6 karakter"
                className="w-full px-3 py-2 border border-gray-400 rounded text-sm bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`w-full py-2.5 rounded text-sm font-bold text-white disabled:opacity-60 ${
                role === "DOCTOR"
                  ? "bg-[#1E3A4C] hover:bg-[#162C3A]"
                  : "bg-[#3A7D6B] hover:bg-[#2E6556]"
              }`}
            >
              {loading
                ? "Bekleyiniz..."
                : role === "DOCTOR"
                  ? "Doktor Girişi Yap"
                  : mode === "login"
                    ? "Giriş Yap"
                    : "Hesap Oluştur ve Devam Et"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
