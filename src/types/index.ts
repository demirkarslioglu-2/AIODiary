export type Role = "ADMIN" | "DOCTOR" | "PATIENT";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export interface Doctor {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  specialty: string;
  isActive: boolean;
  createdAt: string;
}

export interface Patient {
  id: string;
  patientCode: string; // Doktorun verdiği kayıt/eşleşme ID'si (örn: NFS-4821)
  doctorId: string;
  authUserId?: string;
  firstName: string;
  lastName: string;
  email?: string;
  isRegistered: boolean;
  createdAt: string;
}

export interface JournalEntry {
  id: string;
  patientId: string;
  doctorId: string;
  content: string;
  entryDate: string; // YYYY-MM-DD
  isLocked: boolean;
  reportGenerated: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface AIReport {
  id: string;
  journalId: string;
  patientId: string;
  doctorId: string;
  entryDate: string; // YYYY-MM-DD
  fullText: string;
  moodLabel: string;
  stressScore: number; // 1-10
  anxietyScore: number; // 1-10
  hopeScore: number; // 1-10
  riskLevel: RiskLevel;
  isRedFlag: boolean;
  redFlagReason?: string;
  themes: string[];
  summary: string;
  pdfUrl: string;
  isReviewed: boolean;
  reviewedAt?: string;
  createdAt: string;
}

export interface DoctorFeedback {
  id: string;
  doctorId: string;
  patientId: string;
  targetDate: string; // YYYY-MM-DD
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface SessionUser {
  id: string; // Supabase auth.users.id
  role: Role;
  firstName: string;
  lastName: string;
  email: string;
  doctorId?: string; // Hasta doktorla eşleştiğinde dolu olur
  patientRecordId?: string; // public.patients.id (eşleşme yapıldıysa dolu olur)
  patientCode?: string;
}
