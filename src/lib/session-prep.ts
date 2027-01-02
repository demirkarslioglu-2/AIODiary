import { EmotionKey } from "@/types";

export interface SessionPrepEventItem {
  date: string;
  event: string;
  relatedEmotions: string;
}

export interface SessionPrepEmotionStat {
  key: EmotionKey;
  label: string;
  isPositive?: boolean;
  avg: number;
  max: number;
}

export interface SessionPrepReportData {
  appointmentId: string;
  appointmentDate: string;
  appointmentTime: string;
  appointmentTitle: string;
  previousAppointmentDate?: string;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  expertName: string;
  daysWritten: number;
  redFlagCount: number;
  emotionStats: SessionPrepEmotionStat[];
  overallSummary: string;
  keyEvents: SessionPrepEventItem[];
  emotionalOverview: string;
  suggestedTopics: string[];
  clinicalAttention: string[];
  generatedByAI: boolean;
}
