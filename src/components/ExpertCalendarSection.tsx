"use client";

import { useMemo, useState } from "react";
import { createAppointment, deleteAppointment } from "@/lib/store";
import { Appointment, Patient } from "@/types";

const MONTH_NAMES_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

const WEEKDAYS_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

interface ExpertCalendarSectionProps {
  doctorId: string;
  todayISO: string;
  patients: Patient[];
  fixedPatientId?: string;
  appointments: Appointment[];
  loadingSessionPrepId: string | null;
  onAppointmentsChanged: () => Promise<void>;
  onOpenSessionPrep: (appointment: Appointment) => void;
}

export function ExpertCalendarSection({
  doctorId,
  todayISO,
  patients,
  fixedPatientId,
  appointments,
  loadingSessionPrepId,
  onAppointmentsChanged,
  onOpenSessionPrep,
}: ExpertCalendarSectionProps) {
  const todayDate = new Date(`${todayISO}T00:00:00`);
  const [viewYear, setViewYear] = useState(todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(todayDate.getMonth());

  const [patientId, setPatientId] = useState(fixedPatientId || patients[0]?.id || "");
  const [apptDate, setApptDate] = useState(todayISO);
  const [apptTime, setApptTime] = useState("10:00");
  const [apptTitle, setApptTitle] = useState("Psikososyal İzlem Görüşmesi");
  const [apptNotes, setApptNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const patientMap = useMemo(() => {
    const m = new Map<string, Patient>();
    patients.forEach((p) => m.set(p.id, p));
    return m;
  }, [patients]);

  const visibleAppointments = useMemo(() => {
    const list = fixedPatientId
      ? appointments.filter((a) => a.patientId === fixedPatientId)
      : appointments;
    return [...list].sort((a, b) =>
      `${a.appointmentDate} ${a.appointmentTime}`.localeCompare(
        `${b.appointmentDate} ${b.appointmentTime}`
      )
    );
  }, [appointments, fixedPatientId]);

  const calendar = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const leadingBlanks = (firstDay.getDay() + 6) % 7; // Pzt = 0

    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(
        day
      ).padStart(2, "0")}`;
      const dayAppts = visibleAppointments.filter((a) => a.appointmentDate === iso);
      return { day, iso, isToday: iso === todayISO, dayAppts };
    });

    return {
      monthLabel: `${MONTH_NAMES_TR[viewMonth]} ${viewYear}`,
      leadingBlanks,
      days,
    };
  }, [viewYear, viewMonth, visibleAppointments, todayISO]);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPatient = fixedPatientId || patientId || patients[0]?.id;
    if (!targetPatient || !apptDate) return;

    setSaving(true);
    setMsg(null);
    try {
      const res = await createAppointment({
        doctorId,
        patientId: targetPatient,
        appointmentDate: apptDate,
        appointmentTime: apptTime,
        title: apptTitle,
        notes: apptNotes,
      });
      if (res.error) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      setApptNotes("");
      setMsg({ ok: true, text: "Görüşme takvime eklendi." });
      await onAppointmentsChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteAppointment(id);
    await onAppointmentsChanged();
  };

  return (
    <div className="bg-white border border-gray-300 rounded-md p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 pb-2">
        <h2 className="text-base font-bold text-[#1E3A4C]">
          Görüşme Takvimi ({visibleAppointments.length})
        </h2>
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={prevMonth}
            className="px-2 py-0.5 border border-gray-300 rounded hover:bg-gray-100"
          >
            ‹
          </button>
          <span className="font-bold text-gray-700 min-w-[92px] text-center">
            {calendar.monthLabel}
          </span>
          <button
            type="button"
            onClick={nextMonth}
            className="px-2 py-0.5 border border-gray-300 rounded hover:bg-gray-100"
          >
            ›
          </button>
        </div>
      </div>

      {/* Aylık Takvim */}
      <div className="space-y-1">
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-gray-600">
          {WEEKDAYS_TR.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {Array.from({ length: calendar.leadingBlanks }).map((_, i) => (
            <div key={`b-${i}`} />
          ))}
          {calendar.days.map((d) => {
            const hasAppt = d.dayAppts.length > 0;
            const title = hasAppt
              ? d.dayAppts
                  .map((a) => {
                    const p = patientMap.get(a.patientId);
                    return `${a.appointmentTime} ${p ? `${p.firstName} ${p.lastName}` : "Danışan"} - ${a.title}`;
                  })
                  .join(" | ")
              : d.iso;

            return (
              <button
                key={d.iso}
                type="button"
                onClick={() => setApptDate(d.iso)}
                title={title}
                className={`py-1.5 rounded text-xs font-bold border transition ${
                  hasAppt
                    ? "bg-indigo-600 text-white border-indigo-700"
                    : apptDate === d.iso
                      ? "bg-[#E6F0EC] text-[#1E3A4C] border-[#3A7D6B]"
                      : "bg-[#F9F8F4] text-gray-700 border-gray-200 hover:bg-gray-100"
                } ${d.isToday ? "ring-2 ring-[#1E3A4C]" : ""}`}
              >
                {d.day}
              </button>
            );
          })}
        </div>
      </div>

      {/* Görüşme Ekle Formu */}
      <form
        onSubmit={handleAdd}
        className="space-y-2.5 pt-3 border-t border-gray-200 text-xs"
      >
        <p className="font-bold text-[#1E3A4C]">Yeni Görüşme Planla</p>

        {msg && (
          <div
            className={`p-2 rounded border ${
              msg.ok
                ? "bg-[#E6F0EC] border-[#3A7D6B]/40 text-[#2E6556]"
                : "bg-red-50 border-red-300 text-red-800"
            }`}
          >
            {msg.text}
          </div>
        )}

        {!fixedPatientId && (
          <select
            required
            value={patientId || patients[0]?.id || ""}
            onChange={(e) => setPatientId(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-gray-400 rounded bg-white text-xs"
          >
            {patients.length === 0 ? (
              <option value="">Önce danışan tanımlayın</option>
            ) : (
              patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName} ({p.patientCode})
                </option>
              ))
            )}
          </select>
        )}

        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            required
            value={apptDate}
            onChange={(e) => setApptDate(e.target.value)}
            className="px-2.5 py-1.5 border border-gray-400 rounded text-xs"
          />
          <input
            type="time"
            required
            value={apptTime}
            onChange={(e) => setApptTime(e.target.value)}
            className="px-2.5 py-1.5 border border-gray-400 rounded text-xs"
          />
        </div>

        <input
          type="text"
          value={apptTitle}
          onChange={(e) => setApptTitle(e.target.value)}
          placeholder="Görüşme başlığı"
          className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-xs"
        />

        <input
          type="text"
          value={apptNotes}
          onChange={(e) => setApptNotes(e.target.value)}
          placeholder="Kısa not (isteğe bağlı)"
          className="w-full px-2.5 py-1.5 border border-gray-400 rounded text-xs"
        />

        <button
          type="submit"
          disabled={saving || patients.length === 0}
          className="w-full py-2 bg-[#1E3A4C] hover:bg-[#162C3A] disabled:opacity-60 text-white font-bold rounded"
        >
          {saving ? "Ekleniyor..." : "+ Görüşme Ekle"}
        </button>
      </form>

      {/* Planlı Görüşmeler Listesi + Görüşme Öncesi Rapor */}
      <div className="pt-3 border-t border-gray-200 space-y-2">
        <p className="text-xs font-bold text-gray-700">
          Planlı Görüşmeler ve Görüşme Öncesi Raporlar
        </p>
        {visibleAppointments.length === 0 ? (
          <p className="text-xs text-gray-500">Henüz planlanmış görüşme yok.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {visibleAppointments.map((a) => {
              const p = patientMap.get(a.patientId);
              const isLoadingPrep = loadingSessionPrepId === a.id;
              return (
                <div
                  key={a.id}
                  className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-[#1E3A4C]">
                      {p ? `${p.firstName} ${p.lastName}` : "Danışan"} — {a.title}
                    </span>
                    <span className="font-mono font-bold text-indigo-800">
                      {a.appointmentDate} {a.appointmentTime}
                    </span>
                  </div>
                  {a.notes && <p className="text-gray-700">{a.notes}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(loadingSessionPrepId)}
                      onClick={() => onOpenSessionPrep(a)}
                      className="px-2.5 py-1 bg-[#3A7D6B] hover:bg-[#2E6556] disabled:opacity-60 text-white font-bold rounded text-[11px]"
                    >
                      {isLoadingPrep
                        ? "Hazırlanıyor..."
                        : "Görüşme Öncesi Rapor"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(a.id)}
                      className="px-2 py-1 border border-gray-300 text-gray-600 hover:bg-red-50 hover:text-red-700 rounded text-[11px]"
                    >
                      Sil
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
