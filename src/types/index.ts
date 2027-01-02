export type Role = "ADMIN" | "DOCTOR" | "PATIENT";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export type EmotionTrend = "up" | "down" | "same";

export type ReviewStatus = "PENDING" | "OPENED" | "READ";

export type EmotionKey =
  | "anger"
  | "stressAnxiety"
  | "fearWorry"
  | "sadness"
  | "loneliness"
  | "deathAnxiety"
  | "guilt"
  | "hope";

export interface WindowScoreLog {
  windowIndex: number;
  text: string;
  score: number;
  confidence: number;
  weight: number;
  probs?: number[]; // [p1, p2, p3, p4, p5]
}

export interface EmotionMetric {
  key: EmotionKey;
  label: string;
  score: number; // 1-5 (1 ondalık)
  trend: EmotionTrend;
  isPositive?: boolean;
  tau?: number;
  expected?: number;
  optThreshScore?: number;
  probs?: number[]; // Final pooled [p1, p2, p3, p4, p5]
  windowLogs?: WindowScoreLog[];
}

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
  patientCode: string; // Doktorun verdiği kayıt/eşleşme ID'si (örn: AIO-4821)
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

export interface EmotionEventMatch {
  emotionKey: EmotionKey;
  emotionLabel: string;
  score: number; // 1-5 (1 ondalık)
  eventSentence: string; // Örn: "Danışan çok depresif hissettiğini fakat sebebini bilmediğini belirtti."
  sourceExcerpt?: string;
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
  emotions: EmotionMetric[]; // 8 temel duygu
  protectiveFactors: string[]; // Koruyucu ifadeler
  positiveExpressions?: string[]; // LLM olumlu ifadeler
  negativeExpressions?: string[]; // LLM olumsuz ifadeler
  emotionEventMatches?: EmotionEventMatch[]; // Puanı >= 3 duygular için olay eşleşmeleri
  psychologistNeeded: boolean;
  psychologistRecommendation: string;
  psychologistReason: string;
  riskLevel: RiskLevel;
  isRedFlag: boolean;
  redFlagReason?: string;
  themes: string[];
  summary: string;
  pdfUrl: string;
  isReviewed: boolean;
  reviewStatus?: ReviewStatus;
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

export interface Appointment {
  id: string;
  doctorId: string;
  patientId: string;
  appointmentDate: string; // YYYY-MM-DD
  appointmentTime: string; // HH:MM
  title: string;
  notes?: string;
  createdAt: string;
}

export interface SessionUser {
  id: string; // Supabase auth.users.id
  role: Role;
  firstName: string;
  lastName: string;
  email: string;
  doctorId?: string;
  patientRecordId?: string;
  patientCode?: string;
}
