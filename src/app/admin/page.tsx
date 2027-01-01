"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/BrandLogo";
import {
  createDoctor,
  getCurrentSession,
  listDoctors,
  signOutUser,
  updateDoctor,
} from "@/lib/store";
import { Doctor, SessionUser } from "@/types";

export default function AdminDashboardPage() {
  const router = useRouter();
  const [session, setSessionState] = useState<SessionUser | null>(null);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [search, setSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Yeni doktor formu
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [specialty, setSpecialty] = useState("Tıbbi Onkoloji");
  const [formMsg, setFormMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // LLM Model seçimi
  const [llmOptions, setLlmOptions] = useState<{ id: string; label: string }[]>([
    { id: "qwen3:14b-q8_0", label: "Qwen 3 14B (qwen3:14b-q8_0)" },
    { id: "gemma4:26b-a4b", label: "Gemma 4 26B-A4B (gemma4:26b-a4b)" },
  ]);
  const [selectedLlm, setSelectedLlm] = useState("qwen3:14b-q8_0");
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmMsg, setLlmMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // Düzenleme penceresi
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [editFirst, setEditFirst] = useState("");
  const [editLast, setEditLast] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPass, setEditPass] = useState("");
  const [editSpec, setEditSpec] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editErr, setEditErr] = useState<string | null>(null);

  const loadDoctors = async () => {
    const list = await listDoctors();
    setDoctors(list);
  };

  const loadLlmModel = async () => {
    try {
      const res = await fetch("/api/admin/llm-model", { cache: "no-store" });
      const data = await res.json();
      if (Array.isArray(data.options) && data.options.length > 0) {
        setLlmOptions(data.options);
      }
      if (typeof data.model === "string" && data.model) {
        setSelectedLlm(data.model);
      }
    } catch {
      // Varsayılan liste gösterilir
    }
  };

  const handleSaveLlmModel = async () => {
    setLlmMsg(null);
    setLlmSaving(true);
    try {
      const res = await fetch("/api/admin/llm-model", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selectedLlm }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLlmMsg({
          type: "err",
          text: data.message || "LLM modeli güncellenemedi.",
        });
        return;
      }
      setSelectedLlm(data.model);
      setLlmMsg({
        type: "ok",
        text: data.message || `Aktif LLM modeli güncellendi: ${data.model}`,
      });
    } catch {
      setLlmMsg({ type: "err", text: "Sunucuya bağlanılamadı." });
    } finally {
      setLlmSaving(false);
    }
  };

  useEffect(() => {
    getCurrentSession().then((s) => {
      if (!s || s.role !== "ADMIN") {
        router.replace("/adminlogin");
        return;
      }
      setSessionState(s);
      loadDoctors();
      loadLlmModel();
    });
  }, [router]);

  const handleLogout = async () => {
    await signOutUser();
    router.push("/adminlogin");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    setSubmitting(true);
    try {
      const res = await createDoctor({
        firstName,
        lastName,
        email,
        password,
        specialty,
      });
      if (res.error) {
        setFormMsg({ type: "err", text: res.error });
        return;
      }
      setFirstName("");
      setLastName("");
      setEmail("");
      setPassword("");
      setSpecialty("Tıbbi Onkoloji");
      setFormMsg({
        type: "ok",
        text: `Dr. ${res.doctor?.firstName} ${res.doctor?.lastName} için Supabase Auth hesabı oluşturuldu.`,
      });
      await loadDoctors();
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (doc: Doctor) => {
    setEditing(doc);
    setEditFirst(doc.firstName);
    setEditLast(doc.lastName);
    setEditEmail(doc.email);
    setEditPass("");
    setEditSpec(doc.specialty);
    setEditActive(doc.isActive);
    setEditErr(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditErr(null);
    const res = await updateDoctor(editing.id, {
      firstName: editFirst,
      lastName: editLast,
      email: editEmail,
      password: editPass || undefined,
      specialty: editSpec,
      isActive: editActive,
    });
    if (res.error) {
      setEditErr(res.error);
      return;
    }
    setEditing(null);
    await loadDoctors();
  };

  const filtered = doctors.filter((d) => {
    const q = search.toLocaleLowerCase("tr-TR");
    return (
      `${d.firstName} ${d.lastName}`.toLocaleLowerCase("tr-TR").includes(q) ||
      d.email.toLocaleLowerCase("tr-TR").includes(q)
    );
  });

  if (!session) return null;

  return (
    <div className="min-h-screen bg-[#F9F8F4] text-[#222222]">
      <header className="bg-white border-b border-gray-300">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" href="/admin" />
            <span className="text-xs font-bold bg-[#1E3A4C] text-white px-2 py-0.5 rounded">
              Admin Paneli
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="px-3 py-1.5 border border-gray-400 rounded text-xs font-bold text-gray-700 hover:bg-gray-100"
          >
            Çıkış Yap
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* LLM Model Seçimi */}
        <section className="bg-white border border-gray-300 rounded-md p-5 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#1E3A4C]">
              Aktif LLM Modeli (Rapor &amp; Özet Üretici)
            </h2>
            <p className="text-xs text-gray-600 mt-0.5">
              Seçilen model sonraki tüm rapor oluşturma işlemlerinde kullanılır.
            </p>
          </div>

          {llmMsg && (
            <div
              className={`p-2.5 rounded text-xs border ${
                llmMsg.type === "ok"
                  ? "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]"
                  : "bg-red-50 border-red-300 text-red-800"
              }`}
            >
              {llmMsg.text}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <select
              value={selectedLlm}
              onChange={(e) => setSelectedLlm(e.target.value)}
              className="px-3 py-2 border border-gray-400 rounded text-sm bg-white sm:w-80"
            >
              {llmOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSaveLlmModel}
              disabled={llmSaving}
              className="py-2 px-4 bg-[#1E3A4C] hover:bg-[#162C3A] text-white text-sm font-bold rounded disabled:opacity-60"
            >
              {llmSaving ? "Kaydediliyor..." : "Modeli Kaydet"}
            </button>
          </div>
        </section>

        {/* Yeni Doktor Ekleme Kutusu */}
        <section className="bg-white border border-gray-300 rounded-md p-5 space-y-4">
          <div>
            <h1 className="text-lg font-bold text-[#1E3A4C]">
              Yeni Doktor Hesabı Aç (Supabase Auth)
            </h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Oluşturulan doktor bu e-posta ve şifre ile doğrudan giriş yapabilir.
            </p>
          </div>

          {formMsg && (
            <div
              className={`p-2.5 rounded text-xs border ${
                formMsg.type === "ok"
                  ? "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]"
                  : "bg-red-50 border-red-300 text-red-800"
              }`}
            >
              {formMsg.text}
            </div>
          )}

          <form onSubmit={handleCreate} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Ad"
              className="px-3 py-2 border border-gray-400 rounded text-sm"
            />
            <input
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Soyad"
              className="px-3 py-2 border border-gray-400 rounded text-sm"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-posta"
              className="px-3 py-2 border border-gray-400 rounded text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Şifre (min 6)"
              className="px-3 py-2 border border-gray-400 rounded text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="py-2 px-4 bg-[#3A7D6B] hover:bg-[#2E6556] text-white text-sm font-bold rounded disabled:opacity-60"
            >
              {submitting ? "Açılıyor..." : "+ Doktor Ekle"}
            </button>
          </form>
        </section>

        {/* Doktor Listesi Tablosu */}
        <section className="bg-white border border-gray-300 rounded-md p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[#1E3A4C]">
              Tanımlı Doktorlar ({doctors.length})
            </h2>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ad veya e-posta ile ara..."
              className="px-3 py-1.5 border border-gray-400 rounded text-sm sm:w-64"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-gray-300 text-sm text-left">
              <thead>
                <tr className="bg-gray-100 text-[#1E3A4C]">
                  <th className="border border-gray-300 px-3 py-2">Ad Soyad</th>
                  <th className="border border-gray-300 px-3 py-2">E-posta</th>
                  <th className="border border-gray-300 px-3 py-2">Uzmanlık</th>
                  <th className="border border-gray-300 px-3 py-2">Durum</th>
                  <th className="border border-gray-300 px-3 py-2">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                    >
                      Henüz doktor tanımlanmamış.
                    </td>
                  </tr>
                ) : (
                  filtered.map((doc) => (
                    <tr key={doc.id} className="hover:bg-gray-50">
                      <td className="border border-gray-300 px-3 py-2 font-bold">
                        Dr. {doc.firstName} {doc.lastName}
                      </td>
                      <td className="border border-gray-300 px-3 py-2">{doc.email}</td>
                      <td className="border border-gray-300 px-3 py-2">{doc.specialty}</td>
                      <td className="border border-gray-300 px-3 py-2">
                        {doc.isActive ? (
                          <span className="text-[#2E6556] font-bold text-xs">Aktif</span>
                        ) : (
                          <span className="text-gray-500 text-xs">Pasif</span>
                        )}
                      </td>
                      <td className="border border-gray-300 px-3 py-2">
                        <button
                          onClick={() => openEdit(doc)}
                          className="px-2.5 py-1 border border-[#1E3A4C] text-[#1E3A4C] text-xs font-bold rounded hover:bg-gray-100"
                        >
                          Düzenle
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Basit Düzenleme Penceresi */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-gray-400 rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 pb-2">
              <h3 className="font-bold text-[#1E3A4C]">Doktor Düzenle</h3>
              <button
                onClick={() => setEditing(null)}
                className="text-sm text-gray-600 font-bold"
              >
                Kapat [X]
              </button>
            </div>

            {editErr && (
              <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 text-xs rounded">
                {editErr}
              </div>
            )}

            <form onSubmit={handleUpdate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Ad</label>
                  <input
                    required
                    value={editFirst}
                    onChange={(e) => setEditFirst(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Soyad</label>
                  <input
                    required
                    value={editLast}
                    onChange={(e) => setEditLast(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">E-posta</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  Yeni Şifre (Opsiyonel)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={editPass}
                  onChange={(e) => setEditPass(e.target.value)}
                  placeholder="Değiştirmek istemiyorsanız boş bırakın"
                  className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Uzmanlık</label>
                <input
                  value={editSpec}
                  onChange={(e) => setEditSpec(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                Hesap Aktif
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-3 py-1.5 border border-gray-400 rounded text-xs"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#1E3A4C] text-white rounded text-xs font-bold"
                >
                  Kaydet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
