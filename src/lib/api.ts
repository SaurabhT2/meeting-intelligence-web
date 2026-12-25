export type MeetingDetail = {
  meeting_id: string;
  title: string;
  source: string;
  started_at: string | null;
  ended_at: string | null;
  transcript_id: string | null;
  transcript: string | null;
  language: string | null;
  model: string | null;
  segments: Array<Record<string, unknown>>;
  speakers: Array<Record<string, unknown>>;
  diarization_provider: string | null;
  diarization_model: string | null;
  created_at: string;
};

export type MeetingNotes = {
  title: string;
  executive_summary: string;
  key_points: Array<{ text: string; start_seconds?: number | null }>;
  decisions: Array<{ text: string; rationale?: string | null; start_seconds?: number | null }>;
  action_items: Array<{ text: string; owner?: string | null; due_date?: string | null; status: string; start_seconds?: number | null }>;
  open_questions: Array<{ text: string; start_seconds?: number | null }>;
  themes?: Array<{ text: string; start_seconds?: number | null }>;
  risks?: Array<{ text: string; start_seconds?: number | null }>;
  opportunities?: Array<{ text: string; start_seconds?: number | null }>;
  stakeholder_positions?: Array<{ text: string; start_seconds?: number | null }>;
  sentiment_observations?: Array<{ text: string; start_seconds?: number | null }>;
  recommendations?: Array<{ text: string; start_seconds?: number | null }>;
  suggested_actions?: Array<{ text: string; start_seconds?: number | null }>;
  participants: string[];
  generation_tone?: "professional" | "concise" | "warm" | "executive";
  generation_language?: "auto" | "en" | "hi" | "zh" | "ja" | "ko";
  sections?: Array<{
    key: string;
    heading: string;
    items: Array<{
      text: string;
      start_seconds?: number | null;
      owner?: string | null;
      due_date?: string | null;
      rationale?: string | null;
      status?: string | null;
    }>;
  }>;
};

export type MeetingNotesJob = {
  meeting_id: string;
  job_id: string | null;
  status: "not_started" | "queued" | "processing" | "succeeded" | "failed" | "cancelled";
  artifact_id: string | null;
  generated_by: string | null;
  error_code: string | null;
  template_id?: string | null;
  tone?: "professional" | "concise" | "warm" | "executive";
  output_language?: "auto" | "en" | "hi" | "zh" | "ja" | "ko";
};

export type TranscriptionProgress = {
  stage: "uploading" | "queued" | "processing" | "completed" | "failed" | "cancelled";
  percent: number | null;
  heartbeat_at: string;
  terminal: boolean;
};

export type TranscriptionJob = {
  job_id: string;
  status: "upload_pending" | "queued" | "processing" | "succeeded" | "failed" | "cancelled";
  source: string;
  created_at: string;
  updated_at: string;
  provider: string | null;
  error_code: string | null;
  meeting_id: string | null;
  transcript_id: string | null;
  language: string | null;
  requested_model: string | null;
  progress: TranscriptionProgress;
};

export class ApiRequestError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string | null;
  readonly status: number;

  constructor(message: string, details: {
    code: string;
    retryable: boolean;
    requestId: string | null;
    status: number;
  }) {
    super(message);
    this.name = "ApiRequestError";
    this.code = details.code;
    this.retryable = details.retryable;
    this.requestId = details.requestId;
    this.status = details.status;
  }
}

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");

export async function apiRequest<T>(path: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  if (!apiBase) throw new Error("Set NEXT_PUBLIC_API_BASE_URL before connecting to the backend.");
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const structured = payload?.error;
    const detail = payload?.detail;
    const message = typeof structured?.message === "string"
      ? structured.message
      : typeof detail === "string"
        ? detail
        : detail?.message || detail?.code || `Request failed (${response.status})`;
    throw new ApiRequestError(message, {
      code: typeof structured?.code === "string" ? structured.code : `HTTP_${response.status}`,
      retryable: structured?.retryable === true,
      requestId: typeof payload?.request_id === "string"
        ? payload.request_id
        : response.headers.get("x-request-id"),
      status: response.status,
    });
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const apiConfigured = Boolean(apiBase);

export type MeetingNotesArtifact = {
  meeting_id: string;
  artifact_id: string;
  generated_by: string;
  notes: MeetingNotes;
  template_id?: string | null;
  template_name?: string | null;
};

export type MeetingNotesRequest = {
  model?: string | null;
  template_id?: string | null;
  regenerate?: boolean;
  tone?: "professional" | "concise" | "warm" | "executive";
  output_language?: "auto" | "en" | "hi" | "zh" | "ja" | "ko";
};

export type MeetingNotesProfile = {
  templateId: string;
  tone: "professional" | "concise" | "warm" | "executive";
  outputLanguage: "auto" | "en" | "hi" | "zh" | "ja" | "ko";
};

function meetingNotesQuery(profile: MeetingNotesProfile): string {
  const query = new URLSearchParams({
    template_id: profile.templateId,
    tone: profile.tone,
    output_language: profile.outputLanguage,
  });
  return query.toString();
}

export async function requestMeetingNotes(
  accessToken: string,
  meetingId: string,
  request: MeetingNotesRequest,
): Promise<MeetingNotesJob> {
  return apiRequest<MeetingNotesJob>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/notes`,
    accessToken,
    { method: "POST", body: JSON.stringify(request) },
  );
}

export async function getLatestMeetingNotesStatus(
  accessToken: string,
  meetingId: string,
  profile: MeetingNotesProfile,
): Promise<MeetingNotesJob> {
  return apiRequest<MeetingNotesJob>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/notes/status?${meetingNotesQuery(profile)}`,
    accessToken,
  );
}

export async function getMeetingNotesJob(
  accessToken: string,
  meetingId: string,
  jobId: string,
): Promise<MeetingNotesJob> {
  return apiRequest<MeetingNotesJob>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/notes/jobs/${encodeURIComponent(jobId)}`,
    accessToken,
  );
}

export async function getMeetingNotesArtifact(
  accessToken: string,
  meetingId: string,
  profile: MeetingNotesProfile,
): Promise<MeetingNotesArtifact> {
  return apiRequest<MeetingNotesArtifact>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/notes?${meetingNotesQuery(profile)}`,
    accessToken,
  );
}

export type WorkspaceActionItem = {
  id: string;
  owner_id: string;
  meeting_id: string;
  text: string;
  assignee: string | null;
  due_date: string | null;
  status: "open" | "done" | "dropped";
  evidence_start_seconds: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  due_state?: "overdue" | "due_today" | "due_soon" | "unscheduled";
  meeting?: { id: string; title: string; started_at: string | null } | null;
};

export type WorkflowAction = {
  id: string;
  action_type: string;
  destination: string;
  status: string;
  payload: Record<string, unknown>;
  evidence: Array<Record<string, unknown>>;
  result?: Record<string, unknown> | null;
  failure_code?: string | null;
  created_at: string;
  compensation_action_id?: string | null;
};

export type WorkflowApproval = {
  id: string;
  status: string;
  requested_at: string;
  action: WorkflowAction;
};

export type MyActionsDashboard = {
  items: WorkspaceActionItem[];
  workflow_actions: WorkflowAction[];
  pending_approvals: WorkflowApproval[];
  summary: {
    overdue: number;
    due_today: number;
    due_soon: number;
    due_later: number;
    unscheduled: number;
    open_commitments: number;
    pending_approvals: number;
  };
};

export type WorkspaceNotification = {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  status: "unread" | "read" | "dismissed";
  created_at: string;
};

export type MeetingSearchResult = {
  meeting_id: string;
  title: string;
  snippet: string;
  rank: number;
  created_at: string;
};

export type MeetingFolder = {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
};

export type MeetingTag = {
  id: string;
  owner_id: string;
  name: string;
  color: string | null;
  created_at: string;
};

export type NotesTemplate = {
  id: string;
  owner_id: string | null;
  name: string;
  description: string;
  prompt: string;
  sections: Array<{ key: string; heading: string }>;
  is_builtin: boolean;
  created_at: string;
};

export type WorkspaceHumanNote = {
  id: string;
  owner_id: string;
  meeting_id: string;
  start_seconds: number | null;
  body: string;
  created_at: string;
  updated_at: string;
};

export type MeetingMark = {
  id: string;
  owner_id: string;
  meeting_id: string;
  start_seconds: number;
  kind: "bookmark" | "highlight";
  label: string | null;
  note: string | null;
  created_at: string;
};

export type MeetingIntelligencePreferences = {
  owner_id: string;
  auto_generate_notes: boolean;
  default_template_id: string | null;
  updated_at: string;
};

export type MeetingAudioDownload = {
  url: string;
  expires_in_seconds: number;
};

export type MeetingAudioClip = {
  id: string;
  owner_id: string;
  meeting_id: string;
  label: string;
  start_ms: number;
  end_ms: number;
  content_type: "audio/wav";
  status: "upload_pending" | "ready";
  created_at: string;
  updated_at: string;
  download_url?: string | null;
  expires_in_seconds?: number | null;
};

export type MeetingAudioClipUploadSession = {
  clip: MeetingAudioClip;
  upload_url: string;
  upload_token: string;
  object_path: string;
  method: "PUT";
  expires_in_seconds: number;
};

export type MeetingPhotoAttachment = {
  id: string;
  owner_id: string;
  meeting_id: string;
  filename: string;
  content_type: "image/jpeg" | "image/png" | "image/webp";
  size_bytes: number;
  status: "upload_pending" | "ready";
  created_at: string;
  updated_at: string;
  download_url?: string | null;
  expires_in_seconds?: number | null;
};

export type MeetingPhotoAttachmentUploadSession = {
  photo: MeetingPhotoAttachment;
  upload_url: string;
  upload_token: string;
  object_path: string;
  method: "PUT";
  expires_in_seconds: number;
};


export type LocationPreferences = {
  owner_id: string;
  enabled: boolean;
  allow_exact: boolean;
  consent_version: string;
  updated_at: string;
};

export type MeetingLocationConsent = {
  owner_id: string;
  meeting_id: string;
  enabled: boolean;
  allow_exact: boolean;
  consent_version: string;
  consented_at: string | null;
  revoked_at: string | null;
};

export type LocationSnapshot = {
  id: string;
  owner_id: string;
  meeting_id: string;
  boundary: "start" | "end";
  precision: "approximate" | "exact";
  latitude: number | null;
  longitude: number | null;
  venue_label: string | null;
  captured_at: string;
  source: "device_location" | "manual";
  consent_version: string;
};

export type LocationSearchResult = {
  id: string;
  meeting_id: string;
  boundary: "start" | "end";
  precision_level: "approximate" | "exact";
  latitude: number | null;
  longitude: number | null;
  venue_label: string | null;
  captured_at: string;
  source: "device_location" | "manual";
  meeting_title: string | null;
  meeting_started_at: string | null;
  meeting_ended_at: string | null;
  entity_id: string | null;
  entity_name: string | null;
  association_type: "account" | "project" | null;
  distance_meters: number | null;
};

export type LocationTravelEvent = LocationSnapshot & {
  straight_line_distance_from_previous_meters: number | null;
};

export type LocationMeeting = { id: string; title: string | null; started_at: string | null; ended_at: string | null; source: string };

export type MemoryEntity = { id: string; entity_type: "person" | "account" | "project" | "topic"; canonical_name: string; lifecycle_state: "active" | "archived"; attributes: Record<string, unknown> };

export type LocationVenue = { id: string; owner_id: string; name: string; latitude: number; longitude: number; radius_meters: number; created_at: string };
export type LocationVenueSuggestion = { venue_id: string; name: string; distance_meters: number; within_radius: boolean };
export type LocationMapPoint = {
  boundary: "start" | "end"; latitude: number; longitude: number; precision: "approximate" | "exact";
  venue_label: string | null; captured_at: string | null; x: number; y: number;
  uncertainty_meters: number | null; uncertainty_fraction: number | null;
};
export type LocationMapView = {
  meeting_id: string; status: "ok" | "no_location" | "consent_required"; basemap: "none"; handoff_disclosure: string;
  points: LocationMapPoint[]; labels: { boundary: "start" | "end" | null; venue_label: string | null }[];
  extent_meters: number | null; scale_bar_meters: number | null; scale_bar_fraction: number | null;
  straight_line_distance_meters: number | null;
};
export type LocationEventKind = "conference" | "offsite";
export type LocationEvent = {
  id: string; owner_id: string; name: string; kind: LocationEventKind; starts_on: string; ends_on: string;
  timezone: string; venue_label: string | null; created_at: string; meeting_count: number;
};
export type LocationEventBriefingMeeting = {
  meeting_id: string; title: string | null; started_at: string | null; ended_at: string | null;
  snapshots: { boundary: "start" | "end"; precision: string | null; venue_label: string | null; captured_at: string | null }[];
};
export type LocationEventBriefing = {
  event: LocationEvent; meeting_count: number;
  days: { date: string; outside_event_window: boolean; meetings: LocationEventBriefingMeeting[]; venues: string[] }[];
  undated_meetings: LocationEventBriefingMeeting[]; venues: string[];
  linked_entities: { entity_id: string; name: string | null; association_type: string | null; meeting_count: number }[];
  inference_policy: string;
};


export type FeatureFlags = {
  live_transcription: boolean;
  shared_gpu_transcription: boolean;
  meeting_notes: boolean;
  meeting_assistant: boolean;
  cloud_inference: boolean;
};

export async function getFeatureFlags(accessToken: string): Promise<FeatureFlags> {
  return apiRequest<FeatureFlags>("/api/v1/features", accessToken);
}


export type NotificationPreferences = {
  owner_id: string;
  timezone: string;
  reminders_enabled: boolean;
  push_enabled: boolean;
  reminder_lead_days: number[];
  updated_at?: string;
};

export type NotificationPreferencesUpdate = Pick<
  NotificationPreferences,
  "timezone" | "reminders_enabled" | "push_enabled" | "reminder_lead_days"
>;

export async function getNotificationPreferences(accessToken: string): Promise<NotificationPreferences> {
  return apiRequest<NotificationPreferences>("/api/v1/notifications/preferences", accessToken);
}

export async function saveNotificationPreferences(
  accessToken: string,
  preferences: NotificationPreferencesUpdate,
): Promise<NotificationPreferences> {
  return apiRequest<NotificationPreferences>("/api/v1/notifications/preferences", accessToken, {
    method: "PUT",
    body: JSON.stringify(preferences),
  });
}

export async function updateNotificationStatus(
  accessToken: string,
  notificationId: string,
  status: "read" | "dismissed",
): Promise<WorkspaceNotification> {
  return apiRequest<WorkspaceNotification>(
    `/api/v1/notifications/${encodeURIComponent(notificationId)}`,
    accessToken,
    { method: "PATCH", body: JSON.stringify({ status }) },
  );
}

export type PrivacyRetentionPreferences = {
  audio_retention_days: number;
  transcript_retention_days: number;
  embedding_retention_days: number;
  updated_at: string | null;
  enforcement_enabled?: boolean;
};

export async function getPrivacyRetention(accessToken: string): Promise<PrivacyRetentionPreferences> {
  return apiRequest<PrivacyRetentionPreferences>("/api/v1/privacy/retention", accessToken);
}

export async function savePrivacyRetention(
  accessToken: string,
  preferences: Omit<PrivacyRetentionPreferences, "updated_at" | "enforcement_enabled">,
): Promise<PrivacyRetentionPreferences> {
  return apiRequest<PrivacyRetentionPreferences>("/api/v1/privacy/retention", accessToken, {
    method: "PUT",
    body: JSON.stringify(preferences),
  });
}

export async function exportAccountData(accessToken: string): Promise<Blob> {
  if (!apiBase) throw new Error("Set NEXT_PUBLIC_API_BASE_URL before connecting to the backend.");
  const response = await fetch(`${apiBase}/api/v1/account/export`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.detail?.message || payload?.detail?.code || `Export failed (${response.status})`);
  }
  return response.blob();
}

export async function deleteAccount(accessToken: string): Promise<void> {
  await apiRequest<void>("/api/v1/account/me", accessToken, {
    method: "DELETE",
    body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT" }),
  });
}


export type TranscriptTranslation = {
  translation_id: string;
  meeting_id: string;
  transcript_id: string;
  source_language: string;
  target_language: string;
  status: "queued" | "processing" | "succeeded" | "failed";
  model: string;
  translated_text: string | null;
  translated_segments: Array<Record<string, unknown> & {
    original_text: string;
    translated_text: string;
    start?: number | null;
    end?: number | null;
    speaker_id?: string | null;
  }>;
  error_code: string | null;
  created_at: string;
  updated_at: string;
};

export async function createTranscriptTranslation(
  accessToken: string,
  meetingId: string,
  transcriptId: string,
  targetLanguage: string,
): Promise<TranscriptTranslation> {
  return apiRequest<TranscriptTranslation>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/transcript-translations`,
    accessToken,
    {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ transcript_id: transcriptId, target_language: targetLanguage }),
    },
  );
}

export async function getTranscriptTranslation(
  accessToken: string,
  meetingId: string,
  translationId: string,
): Promise<TranscriptTranslation> {
  return apiRequest<TranscriptTranslation>(
    `/api/v1/meetings/${encodeURIComponent(meetingId)}/transcript-translations/${encodeURIComponent(translationId)}`,
    accessToken,
  );
}
