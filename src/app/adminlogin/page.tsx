"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import { loginWithEmail } from "@/lib/store";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await loginWithEmail(email, password, "ADMIN");
      if (res.error) {
        setError(res.error);
      } else {
        router.push("/admin");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#E8DFD5]/40 flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white border border-gray-400 rounded-md p-6 space-y-4">
        <div className="border-b border-gray-200 pb-3 space-y-1">
          <BrandLogo size="sm" />
          <h1 className="text-lg font-bold text-[#1E3A4C] pt-1">Admin Girişi</h1>
          <p className="text-xs text-gray-600">
            Supabase Auth yönetici e-posta ve şifrenizle giriş yapın.
          </p>
        </div>

        {error && (
          <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 text-xs rounded">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-sm font-bold text-gray-800 mb-1">
              Yönetici E-posta
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@aiodiary.com"
              className="w-full px-3 py-2 border border-gray-400 rounded text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-800 mb-1">
              Şifre
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 border border-gray-400 rounded text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-[#1E3A4C] hover:bg-[#162C3A] text-white text-sm font-bold rounded disabled:opacity-60"
          >
            {loading ? "Giriş yapılıyor..." : "Giriş Yap"}
          </button>
        </form>
      </div>
    </div>
  );
}
