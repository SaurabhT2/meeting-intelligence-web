"use client";

import Link from "next/link";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, BrainCircuit, Check, ChevronRight, CircleAlert, Clock3, FileAudio, FileText, Headphones, ListMusic, LoaderCircle, LogOut, MapPin, Mic2, RefreshCw, Search, ShieldCheck, Sparkles, Trash2, UploadCloud, Users } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import {
  apiConfigured,
  apiRequest,
  getFeatureFlags,
  type FeatureFlags,
  type MeetingDetail,
  type MeetingNotes,
  type MeetingNotesJob,
  type TranscriptionJob,
  type TranscriptionProgress,
  type WorkspaceActionItem,
  type MeetingSearchResult,
  type MeetingFolder,
  type MeetingTag,
  type NotesTemplate,
  type WorkspaceHumanNote,
  type MeetingMark,
  type MeetingIntelligencePreferences,
  type MeetingAudioDownload,
  type MeetingAudioClip,
  type MeetingAudioClipUploadSession,
  type MyActionsDashboard,
  type WorkflowAction,
  type WorkflowApproval,
  type WorkspaceNotification,
} from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import NotificationPreferencesPanel from "@/app/notifications/NotificationPreferencesPanel";

type NotesResponse = { meeting_id: string; generated_by: string; notes: MeetingNotes; template_id?: string | null; template_name?: string | null };
type SavedMeetingAnswer = {
  id: string;
  title: string;
  question: string;
  answer: string;
  confidence: "high" | "medium" | "low";
  created_at: string;
};

const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";
const EMAIL_OTP_ENABLED = process.env.NEXT_PUBLIC_EMAIL_OTP_ENABLED === "true";

type RecordingEntry = {
  id: string;
  filename: string;
  status: "upload_pending" | "queued" | "processing" | "succeeded" | "failed" | "cancelled";
  source: string;
  created_at: string;
  uploaded_at: string | null;
  updated_at: string;
  progress: TranscriptionProgress;
  meeting_id: string | null;
  transcript_id: string | null;
  language: string | null;
  requested_model: string | null;
  error_code: string | null;
  kind: "job" | "meeting";
};

function progressFor(status: RecordingEntry["status"], heartbeatAt: string): TranscriptionProgress {
  const stage: TranscriptionProgress["stage"] = status === "upload_pending" ? "uploading" :
    status === "succeeded" ? "completed" : status;
  return {
    stage,
    percent: status === "succeeded" ? 100 : status === "queued" ? 0 : null,
    heartbeat_at: heartbeatAt,
    terminal: status === "succeeded" || status === "failed" || status === "cancelled",
  };
}

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = new Set([
  "audio/mpeg", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/wav",
  "audio/x-wav", "video/mp4",
]);
const AUDIO_TYPES_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg", mp4: "audio/mp4", m4a: "audio/m4a", wav: "audio/wav",
};

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function resolveAudioContentType(file: File): string | null {
  const reportedType = file.type.trim().toLowerCase();
  if (ALLOWED_AUDIO_TYPES.has(reportedType)) return reportedType;
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  return AUDIO_TYPES_BY_EXTENSION[extension] || null;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [featureFlagsState, setFeatureFlagsState] = useState<{ token: string; flags: FeatureFlags | null } | null>(null);
  const [email, setEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [browserRecording, setBrowserRecording] = useState(false);
  const [browserPaused, setBrowserPaused] = useState(false);
  const [browserElapsedSeconds, setBrowserElapsedSeconds] = useState(0);
  const [browserNotes, setBrowserNotes] = useState<Array<{ id: string; start_seconds: number; body: string }>>([]);
  const [browserNoteDraft, setBrowserNoteDraft] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const browserStreamRef = useRef<MediaStream | null>(null);
  const browserChunksRef = useRef<Blob[]>([]);
  const browserAccumulatedMsRef = useRef(0);
  const browserResumedAtRef = useRef<number | null>(null);
  const pendingBrowserNoteSyncRef = useRef<Set<string>>(new Set());
  const [uploadConsent, setUploadConsent] = useState(false);
  const [language, setLanguage] = useState("");
  const [selectedAsrModel, setSelectedAsrModel] = useState("medium");
  const [customVocabulary, setCustomVocabulary] = useState("");
  const [job, setJob] = useState<TranscriptionJob | null>(null);
  const [meetingId, setMeetingId] = useState("");
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [speakerLabelDrafts, setSpeakerLabelDrafts] = useState<Record<string, string>>({});
  const [speakerLabelBusy, setSpeakerLabelBusy] = useState<string | null>(null);

  const [audioClips, setAudioClips] = useState<MeetingAudioClip[]>([]);
  const [meetingMarks, setMeetingMarks] = useState<MeetingMark[]>([]);
  const [markBusy, setMarkBusy] = useState(false);
  const [audioPlayerUrl, setAudioPlayerUrl] = useState<string | null>(null);
  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const [pendingNoteSeek, setPendingNoteSeek] = useState<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement>(null);
  const [clipStatus, setClipStatus] = useState("");

  useEffect(() => {
    if (pendingNoteSeek === null || !audioPlayerUrl) return;
    const audio = audioPlayerRef.current;
    if (!audio) return;
    audio.currentTime = pendingNoteSeek;
    setPlaybackSeconds(pendingNoteSeek);
    setPendingNoteSeek(null);
    void audio.play().catch(() => setClipStatus("Press Play on the audio player to continue."));
  }, [audioPlayerUrl, pendingNoteSeek]);
  const [clipLabel, setClipLabel] = useState("");
  const [clipStartSeconds, setClipStartSeconds] = useState("0");
  const [clipEndSeconds, setClipEndSeconds] = useState("30");
  const [clipBusy, setClipBusy] = useState(false);
  const [notes, setNotes] = useState<MeetingNotes | null>(null);
  const [notesTemplates, setNotesTemplates] = useState<NotesTemplate[]>([]);
  const [selectedNotesTemplateId, setSelectedNotesTemplateId] = useState("00000000-0000-0000-0000-000000000001");
  const [notesTone, setNotesTone] = useState<"professional" | "concise" | "warm" | "executive">("professional");
  const [notesOutputLanguage, setNotesOutputLanguage] = useState<"auto" | "en" | "hi" | "zh" | "ja" | "ko">("auto");
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplatePrompt, setNewTemplatePrompt] = useState("");
  const [newTemplateSections, setNewTemplateSections] = useState("Key points, Decisions, Action items, Risks");
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templatePendingDelete, setTemplatePendingDelete] = useState<NotesTemplate | null>(null);
  const [notesJob, setNotesJob] = useState<MeetingNotesJob | null>(null);
  const [notesConsentRequest, setNotesConsentRequest] = useState<boolean | null>(null);
  const [notesStatus, setNotesStatus] = useState("");
  const [error, setError] = useState("");
  const [recordings, setRecordings] = useState<RecordingEntry[]>([]);
  const [recordingsLoading, setRecordingsLoading] = useState(false);
  const [recordingsError, setRecordingsError] = useState("");
  const [recordingFilter, setRecordingFilter] = useState<"all" | "active" | "completed" | "attention">("all");
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [searchFromDate, setSearchFromDate] = useState("");
  const [searchToDate, setSearchToDate] = useState("");
  const [searchMeetingId, setSearchMeetingId] = useState("");
  const [searchSpeaker, setSearchSpeaker] = useState("");
  const [searchParticipant, setSearchParticipant] = useState("");
  const [searchCustomer, setSearchCustomer] = useState("");
  const [searchProject, setSearchProject] = useState("");
  const [searchTopic, setSearchTopic] = useState("");
  const [searchFromError, setSearchFromError] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState<MeetingSearchResult[]>([]);
  const [globalSearchBusy, setGlobalSearchBusy] = useState(false);
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantScope, setAssistantScope] = useState<"library" | "meeting" | "selected">("library");
  const [selectedReportMeetingIds, setSelectedReportMeetingIds] = useState<string[]>([]);
  const [assistantResultQuestion, setAssistantResultQuestion] = useState("");
  const [assistantResultTitle, setAssistantResultTitle] = useState("Saved meeting answer");
  const [assistantResultMeetingIds, setAssistantResultMeetingIds] = useState<string[]>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState("");
  const [assistantSaveBusy, setAssistantSaveBusy] = useState(false);
  const [assistantSaved, setAssistantSaved] = useState(false);
  const [savedAnswers, setSavedAnswers] = useState<SavedMeetingAnswer[]>([]);
  const [savedAnswersLoading, setSavedAnswersLoading] = useState(false);
  const [savedAnswersError, setSavedAnswersError] = useState("");
  const [assistantResult, setAssistantResult] = useState<{
    answer: string;
    citations: Array<{ evidence_id: string; meeting_id: string; title: string; start_seconds: number | null; end_seconds: number | null; quote: string }>;
    confidence: "high" | "medium" | "low";
    abstained: boolean;
    prompt_version?: string;
    unanswered_questions?: string[];
    contradictions?: string[];
    retrieval_mode?: string;
  } | null>(null);
  const [actions, setActions] = useState<WorkspaceActionItem[]>([]);
  const [workflowActions, setWorkflowActions] = useState<WorkflowAction[]>([]);
  const [workflowApprovals, setWorkflowApprovals] = useState<WorkflowApproval[]>([]);
  const [myActionsSummary, setMyActionsSummary] = useState<MyActionsDashboard["summary"] | null>(null);
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>([]);
  const [actionsLoading, setActionsLoading] = useState(false);
  const [actionsError, setActionsError] = useState("");
  const [actionText, setActionText] = useState("");
  const [actionAssignee, setActionAssignee] = useState("");
  const [actionDueDate, setActionDueDate] = useState("");
  const [actionMeetingId, setActionMeetingId] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [rollbackReasons, setRollbackReasons] = useState<Record<string, string>>({});
  const [rollbackBusy, setRollbackBusy] = useState<string | null>(null);
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [folders, setFolders] = useState<MeetingFolder[]>([]);
  const [tags, setTags] = useState<MeetingTag[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [meetingTags, setMeetingTags] = useState<MeetingTag[]>([]);
  const [humanNotes, setHumanNotes] = useState<WorkspaceHumanNote[]>([]);
  const [humanNoteDraft, setHumanNoteDraft] = useState("");
  const [humanNotesBusy, setHumanNotesBusy] = useState(false);
  const [autoGenerateNotes, setAutoGenerateNotes] = useState(false);
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [showFollowUpDraft, setShowFollowUpDraft] = useState(false);
  const [followUpTone, setFollowUpTone] = useState<"Professional" | "Warm" | "Concise">("Professional");
  const [followUpSubject, setFollowUpSubject] = useState("");
  const [followUpBody, setFollowUpBody] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [organizationBusy, setOrganizationBusy] = useState(false);
  const [meetingDeleteBusy, setMeetingDeleteBusy] = useState(false);

  useEffect(() => {
    const accessToken = session?.access_token;
    const activeMeetingId = meeting?.meeting_id;
    if (!accessToken || !activeMeetingId) return;
    let active = true;
    apiRequest<MeetingAudioClip[]>(
      `/api/v1/library/meetings/${encodeURIComponent(activeMeetingId)}/clips`,
      accessToken,
    ).then((clips) => {
      if (active) setAudioClips(clips);
    }).catch((loadError) => {
      if (active) setClipStatus(loadError instanceof Error ? loadError.message : "Saved highlights could not be loaded.");
    });
    return () => { active = false; };
  }, [session?.access_token, meeting?.meeting_id]);

  useEffect(() => {
    const accessToken = session?.access_token;
    const activeMeetingId = meeting?.meeting_id;
    if (!accessToken || !activeMeetingId) return;
    let active = true;
    apiRequest<MeetingMark[]>(
      `/api/v1/library/meetings/${encodeURIComponent(activeMeetingId)}/marks`,
      accessToken,
    ).then((marks) => {
      if (active) setMeetingMarks(marks);
    }).catch((loadError) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Bookmarks could not be loaded.");
    });
    return () => { active = false; };
  }, [session?.access_token, meeting?.meeting_id]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  // The Supabase email can contain both a six-digit OTP and a token-hash sign-in link.
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const url = new URL(window.location.href);
    const tokenHash = url.searchParams.get("token_hash");
    const tokenType = url.searchParams.get("type");
    if (!tokenHash || tokenType !== "email") return;

    url.searchParams.delete("token_hash");
    url.searchParams.delete("type");
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);

    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setBusy(true);
      try {
        const { error: verificationError } = await client.auth.verifyOtp({
          token_hash: tokenHash,
          type: "email",
        });
        if (!active) return;
        if (verificationError) setError(verificationError.message);
        else setAuthMessage("Your email sign-in link has been confirmed.");
      } catch (verificationError) {
        if (active) {
          setError(verificationError instanceof Error
            ? verificationError.message
            : "Email sign-in link verification failed.");
        }
      } finally {
        if (active) setBusy(false);
      }
    });
    return () => { active = false; };
  }, []);

  const token = session?.access_token;
  const sessionId = session?.user.id;

  const featureFlags = token && featureFlagsState?.token === token ? featureFlagsState.flags : null;

  useEffect(() => {
    let active = true;
    if (!token) return;
    void getFeatureFlags(token)
      .then((flags) => { if (active) setFeatureFlagsState({ token, flags }); })
      .catch(() => { if (active) setFeatureFlagsState({ token, flags: null }); });
    return () => { active = false; };
  }, [token]);

  const loadSavedAnswers = useCallback(async () => {
    if (!token) {
      setSavedAnswers([]);
      return;
    }
    setSavedAnswersLoading(true);
    setSavedAnswersError("");
    try {
      const items = await apiRequest<SavedMeetingAnswer[]>("/api/v1/assistant/answers", token);
      setSavedAnswers(items);
    } catch (e) {
      setSavedAnswersError(e instanceof Error ? e.message : "Unable to load saved answers.");
    } finally {
      setSavedAnswersLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSavedAnswers(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSavedAnswers]);

  const loadRecordings = useCallback(async () => {
    if (!supabase || !sessionId) return;
    setRecordingsLoading(true);
    setRecordingsError("");
    try {
      const [jobsResult, meetingsResult] = await Promise.all([
        supabase.from("transcription_jobs")
          .select("id,status,source,filename,created_at,updated_at,uploaded_at,meeting_id,transcript_id,language,requested_model,error_code")
          .eq("owner_id", sessionId)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.from("meetings")
          .select("id,owner_id,title,source,created_at")
          .eq("owner_id", sessionId)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      if (jobsResult.error) throw jobsResult.error;
      if (meetingsResult.error) throw meetingsResult.error;

      const meetingRows = meetingsResult.data ?? [];
      const meetingsById = new Map(meetingRows.map((meeting) => [meeting.id, meeting]));
      const linkedMeetingIds = new Set<string>();
      const jobEntries: RecordingEntry[] = (jobsResult.data ?? []).map((job) => {
        if (job.meeting_id) linkedMeetingIds.add(job.meeting_id);
        const meeting = job.meeting_id ? meetingsById.get(job.meeting_id) : undefined;
        return {
          id: job.id,
          filename: meeting?.title || job.filename,
          status: job.status as RecordingEntry["status"],
          source: job.source,
          created_at: job.created_at,
          updated_at: job.updated_at,
          progress: progressFor(job.status as RecordingEntry["status"], job.updated_at),
          uploaded_at: job.uploaded_at,
          meeting_id: job.meeting_id,
          transcript_id: job.transcript_id,
          language: job.language,
          requested_model: job.requested_model,
          error_code: job.error_code,
          kind: "job",
        };
      });
      const standaloneMeetings: RecordingEntry[] = meetingRows
        .filter((meeting) => !linkedMeetingIds.has(meeting.id))
        .map((meeting) => ({
          id: `meeting:${meeting.id}`,
          filename: meeting.title,
          status: "succeeded",
          source: meeting.source,
          created_at: meeting.created_at,
          updated_at: meeting.created_at,
          progress: progressFor("succeeded", meeting.created_at),
          uploaded_at: meeting.created_at,
          meeting_id: meeting.id,
          transcript_id: null,
          language: null,
          requested_model: null,
          error_code: null,
          kind: "meeting",
        }));
      setRecordings([...jobEntries, ...standaloneMeetings]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    } catch (e) {
      setRecordingsError(e instanceof Error ? e.message : "Unable to load your recordings.");
    } finally {
      setRecordingsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const timer = window.setTimeout(() => void loadRecordings(), 0);
    return () => window.clearTimeout(timer);
  }, [sessionId, loadRecordings]);

  const loadActions = useCallback(async () => {
    if (!token) return;
    setActionsLoading(true);
    setActionsError("");
    try {
      const [dashboard, unread] = await Promise.all([
        apiRequest<MyActionsDashboard>("/api/v1/workflows/my-actions", token),
        apiRequest<WorkspaceNotification[]>("/api/v1/notifications?status=unread", token),
      ]);
      setActions(dashboard.items);
      setWorkflowActions(dashboard.workflow_actions);
      setWorkflowApprovals(dashboard.pending_approvals);
      setMyActionsSummary(dashboard.summary);
      setNotifications(unread);
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to load My Actions.");
    } finally {
      setActionsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => void loadActions(), 0);
    return () => window.clearTimeout(timer);
  }, [token, loadActions]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void Promise.all([
        apiRequest<MeetingFolder[]>("/api/v1/library/folders", token),
        apiRequest<MeetingTag[]>("/api/v1/library/tags", token),
      ]).then(([folderRows, tagRows]) => {
        setFolders(folderRows);
        setTags(tagRows);
      }).catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void apiRequest<NotesTemplate[]>("/api/v1/notes/templates", token)
        .then((rows) => {
          setNotesTemplates(rows);
          if (rows.length > 0) {
            setSelectedNotesTemplateId((current) =>
              rows.some((item) => item.id === current)
                ? current
                : rows.find((item) => item.name === "General meeting")?.id || rows[0].id
            );
          }
        })
        .catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void apiRequest<MeetingIntelligencePreferences>("/api/v1/library/preferences", token)
        .then((preferences) => setAutoGenerateNotes(preferences.auto_generate_notes))
        .catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [token]);

  useEffect(() => {
    if (!browserRecording || browserPaused || browserResumedAtRef.current === null) return;
    const timer = window.setInterval(() => {
      setBrowserElapsedSeconds(
        (browserAccumulatedMsRef.current + Date.now() - (browserResumedAtRef.current || Date.now())) / 1000,
      );
    }, 250);
    return () => window.clearInterval(timer);
  }, [browserRecording, browserPaused]);

  const hasActiveRecordings = recordings.some((recording) =>
    recording.status === "queued" || recording.status === "processing"
  );

  useEffect(() => {
    if (!token || !hasActiveRecordings) return;
    const timer = window.setInterval(() => void loadRecordings(), 6000);
    return () => window.clearInterval(timer);
  }, [token, hasActiveRecordings, loadRecordings]);

  const completedCount = recordings.filter((recording) => recording.status === "succeeded").length;
  const activeCount = recordings.filter((recording) =>
    recording.status === "queued" || recording.status === "processing"
  ).length;
  const attentionCount = recordings.filter((recording) =>
    recording.status === "upload_pending" || recording.status === "failed" || recording.status === "cancelled"
  ).length;
  const filteredRecordings = recordings.filter((recording) => {
    if (recordingFilter === "active") return recording.status === "queued" || recording.status === "processing";
    if (recordingFilter === "completed") return recording.status === "succeeded";
    if (recordingFilter === "attention") return recording.status === "upload_pending" || recording.status === "failed" || recording.status === "cancelled";
    return true;
  });

  const askMeetings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || assistantQuestion.trim().length < 3) return;
    if (assistantScope === "meeting" && !meeting) {
      setAssistantError("Open a meeting first to ask about that meeting.");
      return;
    }
    if (assistantScope === "selected" && selectedReportMeetingIds.length === 0) {
      setAssistantError("Select at least one meeting for the report.");
      return;
    }
    if (assistantScope === "selected" && selectedReportMeetingIds.length > 20) {
      setAssistantError("A report can include at most 20 meetings.");
      return;
    }
    const userQuestion = assistantQuestion.trim();
    const jobQuestion = assistantScope === "selected"
      ? `Create a structured, evidence-grounded report across the selected meetings. User focus: ${userQuestion}. Include an executive summary, confirmed decisions, action items and owners/dates, unresolved questions, contradictions or changes in position, and cross-meeting themes. Distinguish proposals from decisions, cite each factual finding, and explicitly state when evidence is missing.`
      : userQuestion;
    setAssistantBusy(true);
    setAssistantError("");
    setAssistantResult(null);
    setAssistantSaved(false);
    try {
      const created = await apiRequest<{ job_id: string }>("/api/v1/assistant/jobs", token, {
        method: "POST",
        body: JSON.stringify({
          question: jobQuestion,
          ...(assistantScope === "meeting" && meeting
            ? { meeting_id: meeting.meeting_id }
            : assistantScope === "selected"
              ? { meeting_ids: selectedReportMeetingIds }
              : {}),
        }),
      });
      let completed = false;
      for (let attempt = 0; attempt < 180; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
        const state = await apiRequest<{
          status: string;
          result?: NonNullable<typeof assistantResult>;
          error_code?: string | null;
        }>(`/api/v1/assistant/jobs/${encodeURIComponent(created.job_id)}`, token);
        if (state.status === "succeeded" && state.result) {
          setAssistantResult(state.result);
          setAssistantResultQuestion(userQuestion);
          setAssistantResultTitle(assistantScope === "selected" ? "Selected-meeting report" : "Saved meeting answer");
          setAssistantResultMeetingIds(assistantScope === "selected" ? [...selectedReportMeetingIds] : []);
          completed = true;
          break;
        }
        if (state.status === "failed" || state.status === "cancelled") {
          throw new Error(state.error_code || "The local assistant worker could not complete this question.");
        }
      }
      if (!completed) throw new Error("The assistant is still processing. Please retry shortly.");
    } catch (e) {
      setAssistantError(e instanceof Error ? e.message : "Meeting assistant request failed.");
    } finally {
      setAssistantBusy(false);
    }
  };

  const saveAssistantAnswer = async () => {
    if (!token || !assistantResult || assistantResult.abstained || assistantResult.citations.length === 0) return;
    setAssistantSaveBusy(true);
    setAssistantError("");
    try {
      const meetingIds = assistantResultMeetingIds.length > 0
        ? assistantResultMeetingIds
        : Array.from(new Set(assistantResult.citations.map((citation) => citation.meeting_id)));
      await apiRequest("/api/v1/assistant/answers", token, {
        method: "POST",
        body: JSON.stringify({
          title: assistantResultTitle,
          question: assistantResultQuestion || assistantQuestion.trim(),
          answer: assistantResult.answer,
          citations: assistantResult.citations,
          meeting_ids: meetingIds,
          confidence: assistantResult.confidence,
          prompt_version: assistantResultTitle === "Selected-meeting report"
            ? "phase3-selected-meeting-report-v1"
            : assistantResult.prompt_version,
        }),
      });
      setAssistantSaved(true);
      await loadSavedAnswers();
    } catch (e) {
      setAssistantError(e instanceof Error ? e.message : "Unable to save this answer.");
    } finally {
      setAssistantSaveBusy(false);
    }
  };

  const deleteSavedAnswer = async (answerId: string) => {
    if (!token) return;
    try {
      await apiRequest<void>(
        `/api/v1/assistant/answers/${encodeURIComponent(answerId)}`,
        token,
        { method: "DELETE" },
      );
      setSavedAnswers((current) => current.filter((item) => item.id !== answerId));
    } catch (e) {
      setSavedAnswersError(e instanceof Error ? e.message : "Unable to delete saved answer.");
    }
  };

  const openAssistantCitation = async (citation: NonNullable<typeof assistantResult>["citations"][number]) => {
    if (!token) return;
    if (citation.start_seconds === null) {
      await viewTranscript(citation.meeting_id);
      return;
    }
    try {
      const audio = await apiRequest<MeetingAudioDownload>(
        `/api/v1/library/meetings/${encodeURIComponent(citation.meeting_id)}/audio`,
        token,
      );
      window.open(`${audio.url}#t=${Math.max(0, Math.floor(citation.start_seconds))}`, "_blank", "noopener,noreferrer");
    } catch (e) {
      setAssistantError(e instanceof Error ? e.message : "Unable to open source audio.");
    }
  };

  const saveSpeakerLabel = async (speakerId: string) => {
    if (!token || !meeting || !speakerId) return;
    const displayName = (speakerLabelDrafts[speakerId] || "").trim();
    if (!displayName || displayName.length > 60) {
      setError("Speaker names must contain 1–60 characters.");
      return;
    }
    setSpeakerLabelBusy(speakerId);
    setError("");
    try {
      const saved = await apiRequest<{ speaker_id: string; display_name: string }>(
        `/api/v1/meetings/${encodeURIComponent(meeting.meeting_id)}/speakers/labels/${encodeURIComponent(speakerId)}`,
        token,
        { method: "PUT", body: JSON.stringify({ display_name: displayName }) },
      );
      setMeeting((current) => current ? {
        ...current,
        speakers: current.speakers.map((speaker) => String(speaker.speaker_id || "") === speakerId
          ? { ...speaker, display_name: saved.display_name }
          : speaker),
      } : current);
      setSpeakerLabelDrafts((current) => ({ ...current, [speakerId]: saved.display_name }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Speaker label could not be saved.");
    } finally {
      setSpeakerLabelBusy(null);
    }
  };

  const resetSpeakerLabel = async (speakerId: string) => {
    if (!token || !meeting || !speakerId) return;
    setSpeakerLabelBusy(speakerId);
    setError("");
    try {
      await apiRequest<void>(
        `/api/v1/meetings/${encodeURIComponent(meeting.meeting_id)}/speakers/labels/${encodeURIComponent(speakerId)}`,
        token,
        { method: "DELETE" },
      );
      setMeeting((current) => current ? {
        ...current,
        speakers: current.speakers.map((speaker) => {
          if (String(speaker.speaker_id || "") !== speakerId) return speaker;
          const restored = { ...speaker };
          delete restored.display_name;
          return restored;
        }),
      } : current);
      const original = meeting.speakers.find((speaker) => String(speaker.speaker_id || "") === speakerId);
      setSpeakerLabelDrafts((current) => ({ ...current, [speakerId]: String(original?.label || speakerId) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Speaker label could not be reset.");
    } finally {
      setSpeakerLabelBusy(null);
    }
  };

  const viewTranscript = async (id: string) => {
    await loadMeeting(id);
    window.setTimeout(() => {
      document.getElementById("transcript-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 150);
  };

  const sendMagicLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(""); setAuthMessage("");
    const { error: authError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (authError) setError(authError.message);
    else setAuthMessage("Check your inbox for a secure sign-in link.");
  };

  const sendEmailCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    setBusy(true); setError(""); setAuthMessage(""); setVerificationCode("");
    const { error: authError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (authError) setError(authError.message);
    else {
      setOtpSent(true);
      setAuthMessage("We sent a six-digit code and a secure sign-in link to your email.");
    }
  };

  const verifyEmailCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    const code = verificationCode.replace(/[^0-9]/g, "").slice(0, 6);
    if (code.length !== 6) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setBusy(true); setError(""); setAuthMessage("");
    const { error: authError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code,
      type: "email",
    });
    setBusy(false);
    if (authError) setError(authError.message);
    else setAuthMessage("Email verified. Signing you in…");
  };

  const signInWithGoogle = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setAuthMessage("");
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin,
        queryParams: { prompt: "select_account" },
      },
    });
    if (authError) {
      setBusy(false);
      setError(authError.message);
    }
  };

  const loadMeeting = useCallback(async (id: string) => {
    if (!token || !id.trim()) return;
    setBusy(true); setError(""); setNotes(null); setNotesJob(null); setNotesStatus(""); setAudioPlayerUrl(null); setPlaybackSeconds(0); setMeetingMarks([]);
    try {
      const result = await apiRequest<MeetingDetail>(`/api/v1/meetings/${encodeURIComponent(id.trim())}`, token);
      setMeeting(result);
      setSpeakerLabelDrafts(Object.fromEntries(result.speakers.map((speaker) => {
        const id = String(speaker.speaker_id || "");
        return [id, String(speaker.display_name || speaker.label || id)];
      }).filter(([id]) => Boolean(id))));
      setTranscriptDraft(result.transcript || "");
      setEditingTranscript(false);
      setMeetingId(result.meeting_id);
      const [folderInfo, assignedTags] = await Promise.all([
        apiRequest<{ folder_id: string | null }>(`/api/v1/library/meetings/${result.meeting_id}/folder`, token)
          .catch(() => ({ folder_id: null })),
        apiRequest<MeetingTag[]>(`/api/v1/library/meetings/${result.meeting_id}/tags`, token)
          .catch(() => []),
      ]);
      setSelectedFolderId(folderInfo.folder_id);
      setMeetingTags(assignedTags);
      const savedHumanNotes = await apiRequest<WorkspaceHumanNote[]>(
        `/api/v1/library/meetings/${result.meeting_id}/human-notes`,
        token,
      ).catch(() => []);
      setHumanNotes(savedHumanNotes);
      try {
        const saved = await apiRequest<NotesResponse>(`/api/v1/meetings/${result.meeting_id}/notes?template_id=${encodeURIComponent(selectedNotesTemplateId)}&tone=${notesTone}&output_language=${notesOutputLanguage}`, token);
        setNotes(saved.notes);
        setNotesStatus("Saved notes are available across your devices.");
      } catch {
        const status = await apiRequest<MeetingNotesJob>(`/api/v1/meetings/${result.meeting_id}/notes/status?template_id=${encodeURIComponent(selectedNotesTemplateId)}&tone=${notesTone}&output_language=${notesOutputLanguage}`, token);
        if (status.status !== "not_started") {
          setNotesJob(status);
          if (status.status === "queued" || status.status === "processing") {
            setNotesStatus("Meeting notes are being generated by your local PC agent.");
          }
        }
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load meeting."); }
    finally { setBusy(false); }
  }, [token, selectedNotesTemplateId, notesTone, notesOutputLanguage]);

  const openMeetingNotes = async (id: string) => {
    await loadMeeting(id);
    window.setTimeout(() => {
      document.getElementById("notes-actions")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 180);
  };

  const cancelTranscription = async (jobId: string) => {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const updated = await apiRequest<TranscriptionJob>(
        `/api/v1/transcriptions/${encodeURIComponent(jobId)}/cancel`,
        token,
        { method: "POST" },
      );
      setJob(updated);
      await loadRecordings();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to cancel transcription.");
    } finally {
      setBusy(false);
    }
  };

  const startBrowserRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("This browser does not support microphone recording. Use a supported browser or upload an audio file.");
      }
      setFile(null);
      setUploadConsent(false);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
      const recorder = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : undefined);
      browserStreamRef.current = stream;
      browserChunksRef.current = [];
      browserAccumulatedMsRef.current = 0;
      browserResumedAtRef.current = Date.now();
      setBrowserElapsedSeconds(0);
      setBrowserNotes([]);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) browserChunksRef.current.push(event.data);
      };
      recorder.onerror = () => setError("The browser microphone recording failed. Check microphone permission and try again.");
      recorder.onstop = async () => {
        try {
          const captured = new Blob(browserChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          if (captured.size === 0) throw new Error("The browser did not capture any audio.");
          const context = new AudioContext();
          try {
            const decoded = await context.decodeAudioData(await captured.arrayBuffer());
            const mono = new Float32Array(decoded.length);
            for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
              const samples = decoded.getChannelData(channel);
              for (let index = 0; index < samples.length; index += 1) mono[index] += samples[index] / decoded.numberOfChannels;
            }
            const wav = encodeMonoWav(mono, decoded.sampleRate);
            if (wav.size > MAX_AUDIO_BYTES) throw new Error("This browser recording exceeds the 50 MiB upload limit. Record a shorter meeting.");
            setFile(new File([wav], `browser-recording-${Date.now()}.wav`, { type: "audio/wav" }));
            setUploadConsent(false);
            setNotesStatus("Recording saved as a WAV file. Review your notes, confirm upload consent, then transcribe.");
          } finally {
            await context.close();
          }
        } catch (captureError) {
          setError(captureError instanceof Error ? captureError.message : "The browser recording could not be prepared.");
        } finally {
          browserStreamRef.current?.getTracks().forEach((track) => track.stop());
          browserStreamRef.current = null;
          mediaRecorderRef.current = null;
          setBrowserRecording(false);
          setBrowserPaused(false);
          browserResumedAtRef.current = null;
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setBrowserRecording(true);
      setBrowserPaused(false);
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : "Microphone access could not be started.");
    }
  };

  const pauseResumeBrowserRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      browserAccumulatedMsRef.current += Date.now() - (browserResumedAtRef.current || Date.now());
      browserResumedAtRef.current = null;
      setBrowserPaused(true);
    } else if (recorder.state === "paused") {
      recorder.resume();
      browserResumedAtRef.current = Date.now();
      setBrowserPaused(false);
    }
  };

  const addBrowserRecordingNote = () => {
    const body = browserNoteDraft.trim();
    if (!body || !browserRecording) return;
    const elapsed = (browserAccumulatedMsRef.current +
      (browserResumedAtRef.current === null ? 0 : Date.now() - browserResumedAtRef.current)) / 1000;
    setBrowserNotes((current) => [...current, { id: crypto.randomUUID(), start_seconds: elapsed, body }]);
    setBrowserNoteDraft("");
  };

  const stopBrowserRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    if (recorder.state === "recording" && browserResumedAtRef.current !== null) {
      browserAccumulatedMsRef.current += Date.now() - browserResumedAtRef.current;
      browserResumedAtRef.current = null;
    }
    setBrowserElapsedSeconds(browserAccumulatedMsRef.current / 1000);
    recorder.stop();
  };

  const syncPendingBrowserNotes = useCallback(async (jobId: string, meetingID: string, accessToken: string) => {
    const key = `meeting-intelligence:pending-recording-notes:${jobId}`;
    const raw = localStorage.getItem(key);
    if (!raw || pendingBrowserNoteSyncRef.current.has(jobId)) return;
    pendingBrowserNoteSyncRef.current.add(jobId);
    try {
      let pending = JSON.parse(raw) as Array<{ id: string; start_seconds: number; body: string }>;
      while (pending.length > 0) {
        const note = pending[0];
        await apiRequest<WorkspaceHumanNote>(
          `/api/v1/library/meetings/${encodeURIComponent(meetingID)}/human-notes`,
          accessToken,
          { method: "POST", body: JSON.stringify({ body: note.body, start_seconds: note.start_seconds }) },
        );
        pending = pending.slice(1);
        if (pending.length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(pending));
      }
    } finally {
      pendingBrowserNoteSyncRef.current.delete(jobId);
    }
  }, []);

  const syncSavedBrowserNoteJobs = useCallback(async (accessToken: string) => {
    const indexKey = "meeting-intelligence:pending-recording-job-ids";
    const jobIDs = JSON.parse(localStorage.getItem(indexKey) || "[]") as string[];
    const remaining: string[] = [];
    for (const jobID of jobIDs) {
      const job = await apiRequest<TranscriptionJob>(`/api/v1/transcriptions/${encodeURIComponent(jobID)}`, accessToken);
      if (job.status === "succeeded" && job.meeting_id) {
        await syncPendingBrowserNotes(jobID, job.meeting_id, accessToken);
      }
      if (localStorage.getItem(`meeting-intelligence:pending-recording-notes:${jobID}`)) remaining.push(jobID);
    }
    if (remaining.length > 0) localStorage.setItem(indexKey, JSON.stringify(remaining));
    else localStorage.removeItem(indexKey);
  }, [syncPendingBrowserNotes]);

  useEffect(() => {
    if (!token) return;
    void syncSavedBrowserNoteJobs(token).catch((syncError) => {
      setError(syncError instanceof Error ? syncError.message : "Saved recording notes could not be synced.");
    });
  }, [token, syncSavedBrowserNoteJobs]);

  useEffect(() => {
    if (!token) return;
    recordings.forEach((recording) => {
      if (recording.kind === "job" && recording.status === "succeeded" && recording.meeting_id) {
        void syncPendingBrowserNotes(recording.id, recording.meeting_id, token).catch((syncError) => {
          setError(syncError instanceof Error ? syncError.message : "Saved recording notes could not be synced.");
        });
      }
    });
  }, [token, recordings, syncPendingBrowserNotes]);

  const uploadAudio = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !supabase || !file) return;
    if (featureFlags?.shared_gpu_transcription !== true) {
      setError("Shared GPU transcription is disabled by the current workspace release configuration.");
      return;
    }
    if (!uploadConsent) {
      setError("Confirm that the original audio will be uploaded from this device to your private workspace for GPU processing.");
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setError("This Supabase Free workspace accepts audio files up to 50 MiB. Choose a smaller file.");
      return;
    }
    const contentType = resolveAudioContentType(file);
    if (!contentType) {
      setError("This audio format is not supported by the current worker. Use MP3, WAV, M4A or MP4.");
      return;
    }
    const bucket = process.env.NEXT_PUBLIC_AUDIO_BUCKET;
    if (!bucket) { setError("Set NEXT_PUBLIC_AUDIO_BUCKET to the private audio bucket configured in the backend."); return; }
    setBusy(true); setError(""); setJob(null); setMeeting(null); setNotes(null);
    try {
      const upload = await apiRequest<{ job: TranscriptionJob; upload_token: string; object_path: string }>(
        "/api/v1/transcriptions/upload", token,
        { method: "POST", body: JSON.stringify({
          filename: file.name,
          content_type: contentType,
          source: "web_upload",
          language: language || null,
          model: selectedAsrModel,
          initial_prompt: customVocabulary.trim() || null,
        }) },
      );
      if (browserNotes.length > 0) {
        localStorage.setItem(
          `meeting-intelligence:pending-recording-notes:${upload.job.job_id}`,
          JSON.stringify(browserNotes),
        );
        const indexKey = "meeting-intelligence:pending-recording-job-ids";
        const pendingIDs = JSON.parse(localStorage.getItem(indexKey) || "[]") as string[];
        if (!pendingIDs.includes(upload.job.job_id)) {
          localStorage.setItem(indexKey, JSON.stringify([...pendingIDs, upload.job.job_id]));
        }
      }
      setJob(upload.job);
      try {
        const { error: storageError } = await supabase.storage.from(bucket)
          .uploadToSignedUrl(upload.object_path, upload.upload_token, file, {
            contentType,
            cacheControl: "3600",
          });
        if (storageError) throw storageError;
      } catch (e) {
        if (e instanceof TypeError && /fetch/i.test(e.message)) {
          throw new Error(
            `Browser could not complete the transfer to Supabase Storage. Job ${upload.job.job_id} remains upload_pending. Check the browser network/CORS connection and retry.`,
          );
        }
        throw new Error(
          `Supabase Storage upload failed: ${e instanceof Error ? e.message : "Unknown storage error"}`,
        );
      }
      const completed = await apiRequest<TranscriptionJob>(
        `/api/v1/transcriptions/${encodeURIComponent(upload.job.job_id)}/complete-upload`, token,
        { method: "POST" },
      );
      setJob(completed);
      await loadRecordings();
    } catch (e) { setError(e instanceof Error ? e.message : "Audio upload failed."); void loadRecordings(); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!token || !job || !["queued", "processing", "upload_pending"].includes(job.status)) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const updated = await apiRequest<TranscriptionJob>(`/api/v1/transcriptions/${encodeURIComponent(job.job_id)}`, token);
        if (!active) return;
        setJob(updated);
        if (updated.status === "succeeded" && updated.meeting_id) {
          await syncPendingBrowserNotes(updated.job_id, updated.meeting_id, token);
          const [detail, savedNotes] = await Promise.all([
            apiRequest<MeetingDetail>(`/api/v1/meetings/${updated.meeting_id}`, token),
            apiRequest<WorkspaceHumanNote[]>(`/api/v1/library/meetings/${updated.meeting_id}/human-notes`, token),
          ]);
          if (active) {
            setMeeting(detail);
            setMeetingId(detail.meeting_id);
            setHumanNotes(savedNotes);
            void loadRecordings();
          }
        }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Unable to refresh job."); }
    }, 4000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, job, loadRecordings, syncPendingBrowserNotes]);

  const submitNotesGeneration = async (regenerate = false) => {
    if (!token || !meeting) return;
    setBusy(true); setError(""); setNotesStatus("Submitting notes request to the local PC agent…");
    try {
      const result = await apiRequest<MeetingNotesJob>(`/api/v1/meetings/${activeMeetingId}/notes`, token, {
        method: "POST", body: JSON.stringify({
          regenerate,
          template_id: selectedNotesTemplateId,
          tone: notesTone,
          output_language: notesOutputLanguage,
        }),
      });
      setNotesJob(result);
      if (result.status === "succeeded") {
        const saved = await apiRequest<NotesResponse>(`/api/v1/meetings/${activeMeetingId}/notes?template_id=${encodeURIComponent(selectedNotesTemplateId)}&tone=${notesTone}&output_language=${notesOutputLanguage}`, token);
        setNotes(saved.notes);
        setNotesStatus("Notes saved to your shared workspace.");
      } else if (result.status === "queued" || result.status === "processing") {
        setNotesStatus("Queued on your PC. This page will update when notes are ready.");
      } else if (result.status === "failed") {
        setNotesStatus("Notes generation failed. " + (result.error_code || ""));
      }
    } catch (e) {
      setNotesStatus("");
      setError(e instanceof Error ? e.message : "Notes generation could not be queued.");
    } finally { setBusy(false); }
  };

  const generateNotes = (regenerate = false) => {
    setNotesConsentRequest(regenerate);
  };

  const confirmNotesGeneration = () => {
    if (notesConsentRequest === null) return;
    const regenerate = notesConsentRequest;
    setNotesConsentRequest(null);
    void submitNotesGeneration(regenerate);
  };

  const getNotes = async () => {
    if (!token || !meeting) return;
    setBusy(true); setError("");
    try {
      const result = await apiRequest<NotesResponse>(`/api/v1/meetings/${activeMeetingId}/notes?template_id=${encodeURIComponent(selectedNotesTemplateId)}&tone=${notesTone}&output_language=${notesOutputLanguage}`, token);
      setNotes(result.notes);
      setNotesStatus("Saved notes are available across your devices.");
    } catch (e) { setError(e instanceof Error ? e.message : "No saved notes found."); }
    finally { setBusy(false); }
  };

  const activeMeetingId = meeting?.meeting_id;

  useEffect(() => {
    if (!token || !activeMeetingId || !notesJob?.job_id ||
        (notesJob.status !== "queued" && notesJob.status !== "processing")) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const updated = await apiRequest<MeetingNotesJob>(
          `/api/v1/meetings/${activeMeetingId}/notes/jobs/${notesJob.job_id}`, token,
        );
        if (!active) return;
        setNotesJob(updated);
        if (updated.status === "succeeded") {
          const completedTemplateId = updated.template_id ?? selectedNotesTemplateId;
          const completedTone = updated.tone ?? notesTone;
          const completedLanguage = updated.output_language ?? notesOutputLanguage;
          const saved = await apiRequest<NotesResponse>(
            `/api/v1/meetings/${activeMeetingId}/notes?template_id=${encodeURIComponent(completedTemplateId)}&tone=${completedTone}&output_language=${completedLanguage}`,
            token,
          );
          if (active) {
            const profileStillSelected =
              selectedNotesTemplateId === completedTemplateId &&
              notesTone === completedTone &&
              notesOutputLanguage === completedLanguage;
            if (profileStillSelected) {
              setNotes(saved.notes);
              setNotesStatus("Notes saved to your shared workspace. They are now available on Android and web.");
            } else {
              setNotes(null);
              setNotesStatus("Notes were generated for the previous profile. Select that profile to view them.");
            }
          }
        } else if (updated.status === "failed") {
          setNotesStatus("Notes generation failed. " + (updated.error_code || "Review the local PC agent."));
        } else {
          setNotesStatus("Your PC is generating meeting notes…");
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Unable to refresh meeting-notes status.");
      }
    }, 2500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, activeMeetingId, notesJob, selectedNotesTemplateId, notesTone, notesOutputLanguage]);

  const selectNotesTemplate = async (templateId: string) => {
    setSelectedNotesTemplateId(templateId);
    setNotes(null);
    setNotesJob(null);
    if (!token || !activeMeetingId) return;
    setBusy(true);
    try {
      const saved = await apiRequest<NotesResponse>(
        `/api/v1/meetings/${activeMeetingId}/notes?template_id=${encodeURIComponent(templateId)}&tone=${notesTone}&output_language=${notesOutputLanguage}`,
        token,
      );
      setNotes(saved.notes);
      setNotesStatus("Saved notes are available for this template.");
    } catch {
      setNotesStatus("No saved notes for this template yet. Generate a summary to create one.");
    } finally {
      setBusy(false);
    }
  };

  const createNotesTemplate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !newTemplateName.trim() || !newTemplatePrompt.trim()) return;
    const sections = newTemplateSections.split(",").map((heading, index) => {
      const clean = heading.trim();
      return {
        key: clean.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || `section_${index + 1}`,
        heading: clean,
      };
    }).filter((section) => section.heading);
    if (sections.length === 0) return;
    setBusy(true);
    try {
      const payload = {
        name: newTemplateName.trim(),
        description: editingTemplateId
          ? notesTemplates.find((item) => item.id === editingTemplateId)?.description || ""
          : "Custom meeting summary template",
        prompt: newTemplatePrompt.trim(),
        sections,
      };
      if (editingTemplateId) {
        const updated = await apiRequest<NotesTemplate>(
          `/api/v1/notes/templates/${encodeURIComponent(editingTemplateId)}`,
          token,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        setNotesTemplates((current) => current.map((item) => item.id === updated.id ? updated : item)
          .sort((a, b) => a.name.localeCompare(b.name)));
        setEditingTemplateId(null);
        setNewTemplateName("");
        setNewTemplatePrompt("");
        setNewTemplateSections("Key points, Decisions, Action items, Risks");
      } else {
        const created = await apiRequest<NotesTemplate>("/api/v1/notes/templates", token, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setNotesTemplates((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
        setNewTemplateName("");
        setNewTemplatePrompt("");
        await selectNotesTemplate(created.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create summary template.");
    } finally {
      setBusy(false);
    }
  };

  const beginEditNotesTemplate = (template: NotesTemplate) => {
    if (template.is_builtin || !template.owner_id) return;
    setEditingTemplateId(template.id);
    setNewTemplateName(template.name);
    setNewTemplatePrompt(template.prompt);
    setNewTemplateSections(template.sections.map((section) => section.heading).join(", "));
  };

  const cancelEditNotesTemplate = () => {
    setEditingTemplateId(null);
    setNewTemplateName("");
    setNewTemplatePrompt("");
    setNewTemplateSections("Key points, Decisions, Action items, Risks");
  };

  const deleteNotesTemplate = async (template: NotesTemplate) => {
    if (!token || template.is_builtin || !template.owner_id) return;
    setTemplatePendingDelete(null);
    setBusy(true);
    try {
      await apiRequest<void>(`/api/v1/notes/templates/${encodeURIComponent(template.id)}`, token, { method: "DELETE" });
      setNotesTemplates((current) => current.filter((item) => item.id !== template.id));
      if (selectedNotesTemplateId === template.id) {
        const fallback = notesTemplates.find((item) => item.id !== template.id);
        if (fallback) await selectNotesTemplate(fallback.id);
        else setSelectedNotesTemplateId("");
      }
      if (editingTemplateId === template.id) cancelEditNotesTemplate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to delete summary template.");
    } finally {
      setBusy(false);
    }
  };

  const searchMeetings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || globalSearchQuery.trim().length < 2) return;
    if (searchFromDate && searchToDate && searchFromDate > searchToDate) {
      setSearchFromError("Start date must be on or before end date.");
      return;
    }
    setSearchFromError("");
    setGlobalSearchBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ query: globalSearchQuery.trim(), limit: "50" });
      if (searchFromDate) query.set("from_date", searchFromDate);
      if (searchToDate) query.set("to_date", searchToDate);
      if (searchMeetingId) query.set("meeting_id", searchMeetingId);
      if (searchSpeaker.trim()) query.set("speaker_id", searchSpeaker.trim());
      if (searchParticipant.trim()) query.set("participant", searchParticipant.trim());
      if (searchCustomer.trim()) query.set("customer", searchCustomer.trim());
      if (searchProject.trim()) query.set("project", searchProject.trim());
      if (searchTopic.trim()) query.set("topic", searchTopic.trim());
      const results = await apiRequest<MeetingSearchResult[]>(`/api/v1/library/search?${query.toString()}`, token);
      setGlobalSearchResults(results);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Meeting search failed.");
    } finally {
      setGlobalSearchBusy(false);
    }
  };

  const createFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !newFolderName.trim()) return;
    setOrganizationBusy(true);
    try {
      const folder = await apiRequest<MeetingFolder>("/api/v1/library/folders", token, {
        method: "POST",
        body: JSON.stringify({ name: newFolderName.trim() }),
      });
      setFolders((current) => [...current, folder].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedFolderId(folder.id);
      if (meeting) {
        await apiRequest(`/api/v1/library/meetings/${meeting.meeting_id}/folder`, token, {
          method: "PUT",
          body: JSON.stringify({ folder_id: folder.id }),
        });
      }
      setNewFolderName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create folder.");
    } finally {
      setOrganizationBusy(false);
    }
  };

  const assignFolder = async (folderId: string) => {
    if (!token || !meeting) return;
    const nextId = folderId || null;
    setOrganizationBusy(true);
    try {
      await apiRequest(`/api/v1/library/meetings/${meeting.meeting_id}/folder`, token, {
        method: "PUT",
        body: JSON.stringify({ folder_id: nextId }),
      });
      setSelectedFolderId(nextId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update meeting folder.");
    } finally {
      setOrganizationBusy(false);
    }
  };

  const createTag = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !newTagName.trim()) return;
    setOrganizationBusy(true);
    try {
      const tag = await apiRequest<MeetingTag>("/api/v1/library/tags", token, {
        method: "POST",
        body: JSON.stringify({ name: newTagName.trim(), color: null }),
      });
      setTags((current) => [...current, tag].sort((a, b) => a.name.localeCompare(b.name)));
      if (meeting) {
        await apiRequest(`/api/v1/library/meetings/${meeting.meeting_id}/tags/${tag.id}`, token, { method: "POST" });
        setMeetingTags((current) => [...current, tag]);
      }
      setNewTagName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create tag.");
    } finally {
      setOrganizationBusy(false);
    }
  };

  const toggleTag = async (tag: MeetingTag) => {
    if (!token || !meeting) return;
    const assigned = meetingTags.some((item) => item.id === tag.id);
    setOrganizationBusy(true);
    try {
      await apiRequest(
        `/api/v1/library/meetings/${meeting.meeting_id}/tags/${tag.id}`,
        token,
        { method: assigned ? "DELETE" : "POST" },
      );
      setMeetingTags((current) => assigned
        ? current.filter((item) => item.id !== tag.id)
        : [...current, tag]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update meeting tags.");
    } finally {
      setOrganizationBusy(false);
    }
  };

  const createAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !actionMeetingId || !actionText.trim()) return;
    setActionBusy(true);
    setActionsError("");
    try {
      const created = await apiRequest<WorkspaceActionItem>("/api/v1/library/actions", token, {
        method: "POST",
        body: JSON.stringify({
          meeting_id: actionMeetingId,
          text: actionText.trim(),
          assignee: actionAssignee.trim() || null,
          due_date: actionDueDate || null,
          evidence_start_seconds: null,
        }),
      });
      setActions((current) => [created, ...current]);
      setActionText("");
      setActionAssignee("");
      setActionDueDate("");
      await loadActions();
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to save this action.");
    } finally {
      setActionBusy(false);
    }
  };

  const changeActionStatus = async (item: WorkspaceActionItem, status: "open" | "done" | "dropped") => {
    if (!token) return;
    setActionBusy(true);
    setActionsError("");
    try {
      const updated = await apiRequest<WorkspaceActionItem>(`/api/v1/library/actions/${encodeURIComponent(item.id)}`, token, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setActions((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
      await loadActions();
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to update this action.");
    } finally {
      setActionBusy(false);
    }
  };

  const deleteCurrentMeeting = async () => {
    if (!token || !meeting) return;
    const confirmed = window.confirm(
      "Delete this meeting, its transcript, original audio and derived meeting data? This cannot be undone.",
    );
    if (!confirmed) return;
    setMeetingDeleteBusy(true);
    setError("");
    try {
      await apiRequest(
        `/api/v1/library/meetings/${encodeURIComponent(meeting.meeting_id)}`,
        token,
        { method: "DELETE" },
      );
      setMeeting(null);
      setMeetingId("");
      setNotes(null);
      setAudioClips([]);
      setMeetingMarks([]);
      setAudioPlayerUrl(null);
      await Promise.all([loadRecordings(), loadActions()]);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to delete this meeting.");
    } finally {
      setMeetingDeleteBusy(false);
    }
  };

  const deleteAction = async (item: WorkspaceActionItem) => {
    if (!token) return;
    setActionBusy(true);
    setActionsError("");
    try {
      await apiRequest<void>(`/api/v1/library/actions/${encodeURIComponent(item.id)}`, token, { method: "DELETE" });
      setActions((current) => current.filter((entry) => entry.id !== item.id));
      await loadActions();
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to delete this action.");
    } finally {
      setActionBusy(false);
    }
  };

  const decideWorkflowApproval = async (
    approvalId: string,
    decision: "approved" | "rejected",
  ) => {
    if (!token) return;
    setActionBusy(true);
    setActionsError("");
    try {
      await apiRequest(
        `/api/v1/workflows/approvals/${encodeURIComponent(approvalId)}/decision`,
        token,
        {
          method: "POST",
          body: JSON.stringify({ decision, reason: "Reviewed in My Actions" }),
        },
      );
      await loadActions();
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to update approval.");
    } finally {
      setActionBusy(false);
    }
  };

  const updateNotificationStatus = async (notificationId: string, status: "read" | "dismissed") => {
    if (!token) return;
    try {
      await apiRequest(
        `/api/v1/notifications/${encodeURIComponent(notificationId)}`,
        token,
        { method: "PATCH", body: JSON.stringify({ status }) },
      );
      setNotifications((current) => current.filter((item) => item.id !== notificationId));
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Unable to update notification.");
    }
  };

  const markNotificationRead = (notificationId: string) => updateNotificationStatus(notificationId, "read");
  const dismissNotification = (notificationId: string) => updateNotificationStatus(notificationId, "dismissed");

  const proposeDraftRollback = async (actionId: string) => {
    if (!token) return;
    const reason = rollbackReasons[actionId]?.trim() || "";
    if (reason.length < 3) {
      setActionsError("Enter a reason of at least 3 characters before proposing rollback.");
      return;
    }
    setRollbackBusy(actionId);
    setActionsError("");
    try {
      await apiRequest(
        `/api/v1/workflows/actions/${encodeURIComponent(actionId)}/rollback`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            reason,
            payload: {},
            idempotency_key: `web-rollback-${crypto.randomUUID()}`,
          }),
        },
      );
      setRollbackReasons((current) => ({ ...current, [actionId]: "" }));
      await loadActions();
    } catch (e) {
      setActionsError(e instanceof Error ? e.message : "Rollback proposal could not be created.");
    } finally {
      setRollbackBusy(null);
    }
  };

  const updateAutoGenerateNotes = async (enabled: boolean) => {
    if (!token) return;
    const previous = autoGenerateNotes;
    setAutoGenerateNotes(enabled);
    setPreferencesBusy(true);
    try {
      await apiRequest<MeetingIntelligencePreferences>("/api/v1/library/preferences", token, {
        method: "PATCH",
        body: JSON.stringify({ auto_generate_notes: enabled }),
      });
    } catch (e) {
      setAutoGenerateNotes(previous);
      setError(e instanceof Error ? e.message : "Unable to update automatic summary preference.");
    } finally {
      setPreferencesBusy(false);
    }
  };

  const buildFollowUpDraft = (tone: "Professional" | "Warm" | "Concise") => {
    if (!notes || !meeting) return;
    const actions = (notes.sections || [])
      .filter((section) => /action|next|follow/i.test(section.key + " " + section.heading))
      .flatMap((section) => section.items.map((item) =>
        `• ${item.text}${item.owner ? ` — Owner: ${item.owner}` : ""}${item.due_date ? ` — Due: ${item.due_date}` : ""}`
      ));
    if (actions.length === 0) {
      actions.push(...notes.action_items.map((item) =>
        `• ${item.text}${item.owner ? ` — Owner: ${item.owner}` : ""}${item.due_date ? ` — Due: ${item.due_date}` : ""}`
      ));
    }
    const decisions = (notes.sections || [])
      .filter((section) => /decision/i.test(section.key + " " + section.heading))
      .flatMap((section) => section.items.map((item) => `• ${item.text}`));
    const greeting = tone === "Warm"
      ? "Hi everyone,\n\nThanks for the thoughtful discussion."
      : tone === "Concise"
        ? "Hello,\n\nQuick recap from our meeting."
        : "Hello,\n\nThank you for the discussion.";
    const parts = [greeting, `Meeting: ${meeting.title}`];
    if (notes.executive_summary) parts.push(`Summary\n${notes.executive_summary}`);
    if (decisions.length) parts.push(`Decisions\n${decisions.join("\n")}`);
    if (actions.length) parts.push(`Actions and follow-ups\n${actions.join("\n")}`);
    parts.push("Please reply if anything needs correction or clarification.\n\nRegards");
    setFollowUpSubject(`Follow-up: ${meeting.title}`);
    setFollowUpBody(parts.join("\n\n"));
    setShowFollowUpDraft(true);
  };

  const shareFollowUpDraft = async () => {
    const text = `${followUpSubject}\n\n${followUpBody}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: followUpSubject, text: followUpBody });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setNotesStatus("Draft copied. Review it before sending.");
      } else {
        setNotesStatus("Sharing is unavailable in this browser; copy the draft manually.");
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setError(e.message);
    }
  };

  const createAudioClip = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !meeting || !clipLabel.trim()) return;
    const startSeconds = Number(clipStartSeconds);
    const endSeconds = Number(clipEndSeconds);
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds) {
      setClipStatus("Enter a valid range: end time must be after start time.");
      return;
    }
    setClipBusy(true);
    setClipStatus("Preparing a non-destructive WAV highlight…");
    let createdClipId: string | null = null;
    let audioContext: AudioContext | null = null;
    try {
      const source = await apiRequest<MeetingAudioDownload>(
        `/api/v1/library/meetings/${meeting.meeting_id}/audio`, token,
      );
      const response = await fetch(source.url);
      if (!response.ok) throw new Error("The original recording could not be read for clipping.");
      audioContext = new AudioContext();
      const decoded = await audioContext.decodeAudioData(await response.arrayBuffer());
      const from = Math.floor(startSeconds * decoded.sampleRate);
      const to = Math.floor(endSeconds * decoded.sampleRate);
      if (from < 0 || to > decoded.length || to <= from) {
        throw new Error(`The selected range must be within this recording (0–${decoded.duration.toFixed(1)} seconds).`);
      }
      const samples = new Float32Array(to - from);
      for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
        const sourceChannel = decoded.getChannelData(channel);
        for (let index = from; index < to; index += 1) samples[index - from] += sourceChannel[index] / decoded.numberOfChannels;
      }
      const wav = encodeMonoWav(samples, decoded.sampleRate);
      if (wav.size > MAX_AUDIO_BYTES) throw new Error("This WAV highlight exceeds the 50 MiB private storage limit. Choose a shorter range.");
      const bucket = process.env.NEXT_PUBLIC_AUDIO_BUCKET;
      if (!bucket || !supabase) throw new Error("Private Supabase Storage is not configured for clip uploads.");
      const upload = await apiRequest<MeetingAudioClipUploadSession>(
        `/api/v1/library/meetings/${meeting.meeting_id}/clips`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            id: crypto.randomUUID(),
            label: clipLabel.trim(),
            start_ms: Math.round(startSeconds * 1000),
            end_ms: Math.round(endSeconds * 1000),
            content_type: "audio/wav",
          }),
        },
      );
      createdClipId = upload.clip.id;
      const { error: storageError } = await supabase.storage.from(bucket).uploadToSignedUrl(
        upload.object_path,
        upload.upload_token,
        wav,
        { contentType: "audio/wav", cacheControl: "3600" },
      );
      if (storageError) throw storageError;
      await apiRequest<MeetingAudioClip>(
        `/api/v1/library/meetings/${meeting.meeting_id}/clips/${upload.clip.id}/complete`,
        token,
        { method: "POST" },
      );
      const clips = await apiRequest<MeetingAudioClip[]>(
        `/api/v1/library/meetings/${meeting.meeting_id}/clips`, token,
      );
      setAudioClips(clips);
      setClipLabel("");
      setClipStatus("Highlight saved to private storage. Its share link expires after 15 minutes.");
    } catch (clipError) {
      if (createdClipId) {
        await apiRequest(
          `/api/v1/library/meetings/${meeting.meeting_id}/clips/${createdClipId}`,
          token,
          { method: "DELETE" },
        ).catch(() => undefined);
      }
      setClipStatus(clipError instanceof Error ? clipError.message : "The audio highlight could not be saved.");
    } finally {
      await audioContext?.close().catch(() => undefined);
      setClipBusy(false);
    }
  };

  const deleteAudioClip = async (clipId: string) => {
    if (!token || !meeting) return;
    setClipBusy(true);
    try {
      await apiRequest(
        `/api/v1/library/meetings/${meeting.meeting_id}/clips/${clipId}`,
        token,
        { method: "DELETE" },
      );
      setAudioClips((current) => current.filter((clip) => clip.id !== clipId));
      setClipStatus("Highlight deleted from private storage.");
    } catch (clipError) {
      setClipStatus(clipError instanceof Error ? clipError.message : "The highlight could not be deleted.");
    } finally {
      setClipBusy(false);
    }
  };

  const shareAudioClip = async (clipId: string) => {
    if (!token || !meeting) return;
    try {
      const clips = await apiRequest<MeetingAudioClip[]>(
        `/api/v1/library/meetings/${meeting.meeting_id}/clips`, token,
      );
      setAudioClips(clips);
      const url = clips.find((clip) => clip.id === clipId)?.download_url;
      if (!url) throw new Error("This highlight is not ready for sharing yet.");
      if (navigator.share) await navigator.share({ title: "Meeting audio highlight", url });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setClipStatus("15-minute share link copied.");
      } else setClipStatus(url);
    } catch (clipError) {
      if (clipError instanceof Error && clipError.name !== "AbortError") setClipStatus(clipError.message);
    }
  };

  const downloadMeetingAudio = async () => {
    if (!token || !meeting) return;
    setBusy(true);
    try {
      const result = await apiRequest<MeetingAudioDownload>(
        `/api/v1/library/meetings/${meeting.meeting_id}/audio`,
        token,
      );
      setAudioPlayerUrl(result.url);
      setNotesStatus(`Audio ready. The private link expires in ${Math.round(result.expires_in_seconds / 60)} minutes.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Original audio is not available for download.");
    } finally {
      setBusy(false);
    }
  };

  const addBookmark = async () => {
    if (!token || !meeting) return;
    setMarkBusy(true);
    try {
      const saved = await apiRequest<MeetingMark>(
        `/api/v1/library/meetings/${encodeURIComponent(meeting.meeting_id)}/marks`,
        token,
        { method: "POST", body: JSON.stringify({ start_seconds: playbackSeconds, kind: "bookmark", label: "Bookmark" }) },
      );
      setMeetingMarks((current) => [...current, saved].sort((a, b) => a.start_seconds - b.start_seconds));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bookmark could not be saved.");
    } finally {
      setMarkBusy(false);
    }
  };

  const deleteBookmark = async (markId: string) => {
    if (!token || !meeting) return;
    setMarkBusy(true);
    try {
      await apiRequest<void>(
        `/api/v1/library/meetings/${encodeURIComponent(meeting.meeting_id)}/marks/${encodeURIComponent(markId)}`,
        token,
        { method: "DELETE" },
      );
      setMeetingMarks((current) => current.filter((mark) => mark.id !== markId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bookmark could not be deleted.");
    } finally {
      setMarkBusy(false);
    }
  };

  const jumpToBookmark = (seconds: number) => {
    const audio = audioPlayerRef.current;
    if (!audioPlayerUrl || !audio) {
      setPendingNoteSeek(seconds);
      if (!audioPlayerUrl) void downloadMeetingAudio();
      return;
    }
    audio.currentTime = seconds;
    setPlaybackSeconds(seconds);
    void audio.play().catch(() => setClipStatus("Press Play on the audio player to continue."));
  };

  const timestampedNoteText = (item: { text: string; start_seconds?: number | null }) =>
    item.start_seconds == null
      ? item.text
      : <button
          type="button"
          className="timestamp-note-link"
          aria-label={`Play note at ${item.start_seconds.toFixed(1)} seconds: ${item.text}`}
          onClick={() => jumpToBookmark(item.start_seconds!)}
        >
          {item.text} <span>{item.start_seconds.toFixed(1)}s</span>
        </button>;

  const saveHumanNote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !meeting || !humanNoteDraft.trim()) return;
    setHumanNotesBusy(true);
    try {
      const saved = await apiRequest<WorkspaceHumanNote>(
        `/api/v1/library/meetings/${meeting.meeting_id}/human-notes`,
        token,
        {
          method: "POST",
          body: JSON.stringify({ body: humanNoteDraft.trim(), start_seconds: audioPlayerUrl ? playbackSeconds : null }),
        },
      );
      setHumanNotes((current) => [...current, saved]);
      setHumanNoteDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save meeting note.");
    } finally {
      setHumanNotesBusy(false);
    }
  };

  const saveTranscript = async () => {
    if (!token || !meeting || !transcriptDraft.trim()) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(`/api/v1/library/meetings/${encodeURIComponent(meeting.meeting_id)}/transcript`, token, {
        method: "PATCH",
        body: JSON.stringify({ content: transcriptDraft }),
      });
      setMeeting({ ...meeting, transcript: transcriptDraft });
      setEditingTranscript(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save transcript corrections.");
    } finally {
      setBusy(false);
    }
  };

  if (!session) return (
    <main className="auth-shell">
      <div className="auth-card">
        <div className="brand-mark"><FileAudio size={23} /></div>
        <p className="eyebrow">PRIVATE MEETING WORKSPACE</p>
        <h1>Every conversation,<br /><span>made useful.</span></h1>
        <p className="muted auth-copy">Transcribe, understand and follow through — with your own meeting intelligence workspace.</p>
        {!isSupabaseConfigured ? <div className="notice"><CircleAlert size={17} /> Add your Supabase URL and anon key to the web environment to enable sign-in.</div> : (
          <>
            {GOOGLE_AUTH_ENABLED && (
            <>
              <button type="button" className="secondary full google-button" onClick={() => void signInWithGoogle()} disabled={busy}>
                <span className="google-mark" aria-hidden="true">G</span>
                Continue with Google
              </button>
              <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
            </>
          )}
          <form onSubmit={EMAIL_OTP_ENABLED ? sendEmailCode : sendMagicLink} className="auth-form">
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" />
            <button className="primary full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : EMAIL_OTP_ENABLED ? "Email me a verification code" : "Email me a sign-in link"} <ChevronRight size={17} /></button>
          </form>
          {EMAIL_OTP_ENABLED && otpSent && (
            <form onSubmit={verifyEmailCode} className="otp-form">
              <label htmlFor="verification-code">Six-digit email code</label>
              <input
                id="verification-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={verificationCode}
                onChange={e => setVerificationCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                placeholder="123456"
              />
              <button className="primary full" disabled={busy || verificationCode.length !== 6}>
                {busy ? <LoaderCircle className="spin" size={17} /> : "Verify and sign in"}
                <ChevronRight size={17} />
              </button>
              <button type="button" className="auth-text-button" onClick={() => { setOtpSent(false); setVerificationCode(""); setAuthMessage(""); }}>
                Use a different email
              </button>
              <p className="auth-hint">The same email also includes a secure sign-in link if you prefer one tap.</p>
            </form>
          )}
          </>
        )}
        {authMessage && <p className="success-text">{authMessage}</p>}
        {error && <p className="error-text">{error}</p>}
        <div className="auth-foot"><ShieldCheck size={15} /> Authenticated access · Private storage · Owner-scoped data</div>
      </div>
      <div className="auth-aside"><div className="orb orb-one" /><div className="orb orb-two" /><div className="aside-content"><span className="aside-kicker">FROM AUDIO TO ACTION</span><h2>Listen less.<br />Understand more.</h2><div className="feature-line"><Mic2 /> Accurate transcription</div><div className="feature-line"><Users /> Speaker-aware context</div><div className="feature-line"><Sparkles /> Decisions and action items</div></div></div>
    </main>
  );

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="side-brand"><div className="brand-mark small"><FileAudio size={19} /></div><span>Meeting workspace</span></div>
        <div className="workspace-label">WORKSPACE</div>
        <a className="nav-item active" href="#top"><Activity size={17} /> Overview</a>
        <a className="nav-item" href="#recordings"><ListMusic size={17} /> My recordings</a>
        <a className="nav-item" href="#upload"><Headphones size={17} /> Transcribe</a>
        <a className="nav-item" href="#ask"><Sparkles size={17} /> Ask meetings</a>
        <a className="nav-item" href="/commitments"><Check size={17} /> Commitment ledger</a>
        <a className="nav-item" href="/memory"><BrainCircuit size={17} /> Executive memory</a>
        <a className="nav-item" href="/delivery"><Clock3 size={17} /> Promise to delivery</a>
        <Link className="nav-item" href="/locations"><MapPin size={17} /> Location intelligence</Link>
        <Link className="nav-item" href="/privacy"><ShieldCheck size={17} /> Privacy centre</Link>
        <div className="sidebar-bottom"><div className="secure-label"><ShieldCheck size={15} /> Private workspace</div><div className="user-row"><div className="avatar">{session.user.email?.[0]?.toUpperCase() || "U"}</div><div className="user-meta"><strong>{session.user.email}</strong><span>Personal account</span></div><button className="icon-button" aria-label="Sign out" onClick={() => supabase?.auth.signOut()}><LogOut size={16} /></button></div></div>
      </aside>
      <section className="main-panel" id="top">
        <header className="topbar"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Meeting intelligence</h1></div><div className="topbar-right"><span className="status-pill"><span /> Backend {apiConfigured ? "configured" : "not configured"}</span><div className="avatar">{session.user.email?.[0]?.toUpperCase() || "U"}</div></div></header>
        {!apiConfigured && <div className="notice wide"><CircleAlert size={17} /> Add NEXT_PUBLIC_API_BASE_URL to connect this workspace to your shared backend.</div>}
        {error && <div className="error-banner"><CircleAlert size={17} /> {error}<button onClick={() => setError("")}>Dismiss</button></div>}
        <div className="welcome-row"><div><h2>Good to see you.</h2><p className="muted">Bring a recording or open a meeting already synced from your Android device.</p></div><div className="date-chip"><Clock3 size={15} /> Your private workspace</div></div>
        <section className="panel automation-panel" id="ask">
          <div className="panel-heading"><div><span className="panel-icon violet"><Sparkles /></span><div><h3>Ask your meetings</h3><p>Grounded answers with links back to the source transcript and audio.</p></div></div><span className="step-label">PHASE 3 / ASK</span></div>
          <form onSubmit={askMeetings}>
            <div className="form-row">
              <div className="field"><label htmlFor="assistant-scope">Search scope</label><select id="assistant-scope" value={assistantScope} onChange={e => setAssistantScope(e.target.value as "library" | "meeting" | "selected")}><option value="library">Meeting library (up to 20 candidates)</option><option value="meeting" disabled={!meeting}>Current meeting</option><option value="selected">Selected meetings — report</option></select></div>
            </div>
            {assistantScope === "selected" && <div className="meeting-preview">
              <div className="meeting-title"><Check size={16} /> Select meetings <span className="meeting-meta">· {selectedReportMeetingIds.length}/20</span></div>
              <p className="muted">Choose completed meetings to include in the report. Only meetings in your account are available.</p>
              <div className="recording-list">
                {recordings.filter(item => item.meeting_id && item.status === "succeeded").map(item => (
                  <label className="recording-row" key={item.meeting_id}>
                    <input
                      type="checkbox"
                      checked={selectedReportMeetingIds.includes(item.meeting_id!)}
                      disabled={!selectedReportMeetingIds.includes(item.meeting_id!) && selectedReportMeetingIds.length >= 20}
                      onChange={event => setSelectedReportMeetingIds(current => event.target.checked
                        ? [...current, item.meeting_id!]
                        : current.filter(id => id !== item.meeting_id))}
                    />
                    <div className="recording-details"><strong>{item.filename}</strong><small>{new Date(item.created_at).toLocaleDateString()}</small></div>
                  </label>
                ))}
                {recordings.filter(item => item.meeting_id && item.status === "succeeded").length === 0 && <p className="muted">No completed meetings are available yet. Sync or open meetings first.</p>}
              </div>
            </div>}
            <div className="field"><label htmlFor="assistant-question">{assistantScope === "selected" ? "What should the report focus on?" : "What would you like to know?"}</label><textarea id="assistant-question" rows={3} maxLength={3500} value={assistantQuestion} onChange={e => setAssistantQuestion(e.target.value)} placeholder={assistantScope === "selected" ? "Prepare an executive update for the product launch…" : "What decisions did we make about the launch? Who owns the next steps?"} /></div>
            <button className="primary" type="submit" disabled={!apiConfigured || featureFlags?.meeting_assistant !== true || assistantBusy || assistantQuestion.trim().length < 3 || (assistantScope === "selected" && selectedReportMeetingIds.length === 0)}>{assistantBusy ? <><LoaderCircle className="spin" size={17} /> {assistantScope === "selected" ? "Preparing report…" : "Searching your meetings…"}</> : <><Sparkles size={17} /> {assistantScope === "selected" ? "Generate report" : "Ask meetings"}</>}</button>
          </form>
          {assistantError && <div className="notice recording-notice"><CircleAlert size={16} /> {assistantError}</div>}
          <div className="meeting-preview">
            <div className="meeting-title"><Check size={16} /> Saved answers <span className="meeting-meta">· {savedAnswers.length}</span></div>
            {savedAnswersLoading && <p className="muted">Loading saved answers…</p>}
            {savedAnswersError && <div className="notice recording-notice"><CircleAlert size={16} /> {savedAnswersError}</div>}
            {!savedAnswersLoading && savedAnswers.length === 0 && <p className="muted">Saved answers will appear here for quick reference.</p>}
            {savedAnswers.map((item) => (
              <div className="saved-answer-row" key={item.id}>
                <div className="saved-answer-main">
                  <strong>{item.title}</strong>
                  <p className="muted">{item.question}</p>
                  <p>{item.answer}</p>
                  <span className="meeting-meta">{item.confidence} confidence · {new Date(item.created_at).toLocaleDateString()}</span>
                </div>
                <button className="secondary compact" type="button" onClick={() => void deleteSavedAnswer(item.id)}>Delete</button>
              </div>
            ))}
          </div>
          {assistantResult && <div className="meeting-preview">
            <div className="meeting-title"><Sparkles size={16} /> {assistantResultTitle === "Selected-meeting report" ? "Meeting report" : "Answer"} <span className="meeting-meta">· {assistantResult.confidence} confidence{assistantResult.abstained ? " · insufficient evidence" : ""}{assistantResult.retrieval_mode ? ` · ${assistantResult.retrieval_mode} retrieval` : ""}</span></div>
            <p>{assistantResult.answer}</p>
            {assistantResult.unanswered_questions && assistantResult.unanswered_questions.length > 0 && <div className="notice recording-notice"><strong>Unresolved questions</strong><ul>{assistantResult.unanswered_questions.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
            {assistantResult.contradictions && assistantResult.contradictions.length > 0 && <div className="notice recording-notice"><strong>Potential contradictions</strong><ul>{assistantResult.contradictions.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
            {assistantResult.citations.length > 0 && <div className="action-row">
              <button className="secondary compact" type="button" onClick={() => void saveAssistantAnswer()} disabled={assistantSaveBusy || assistantSaved}>
                {assistantSaveBusy ? "Saving…" : assistantSaved ? "Saved to workspace" : assistantResultTitle === "Selected-meeting report" ? "Save report" : "Save answer"}
              </button>
            </div>}
            {assistantResult.citations.length > 0 && <div className="recording-list">{assistantResult.citations.map((citation, index) => <article className="recording-row" key={citation.evidence_id + index}>
              <div className="recording-file-icon"><FileText size={17} /></div>
              <div className="recording-details"><strong>{citation.title}</strong><p>“{citation.quote}”</p><small>{citation.start_seconds === null ? "Transcript evidence" : `Source at ${Math.floor(citation.start_seconds)}s`}</small></div>
              <div className="recording-actions"><button className="secondary compact" type="button" onClick={() => void openAssistantCitation(citation)}>{citation.start_seconds === null ? "Open transcript" : "Play evidence"}</button></div>
            </article>)}</div>}
          </div>}
        </section>
        <div className="stats-grid"><div className="stat-card"><div className="stat-icon"><FileAudio /></div><span>Audio workflow</span><strong>GPU-ready</strong><small>Private backend processing</small></div><div className="stat-card"><div className="stat-icon"><Users /></div><span>Speaker intelligence</span><strong>Enabled by config</strong><small>Anonymous speaker labels</small></div><div className="stat-card"><div className="stat-icon"><Sparkles /></div><span>Meeting notes</span><strong>On demand</strong><small>Summary, decisions, actions</small></div></div>
        <div className="content-grid">
          <section className="panel upload-panel" id="upload"><div className="panel-heading"><div><span className="panel-icon"><UploadCloud /></span><div><h3>Transcribe a recording</h3><p>Original audio is uploaded from this device to your private workspace for GPU processing; transcript and meeting metadata are stored there too.</p></div></div><span className="step-label">01 / AUDIO</span></div>
            <div className="clip-panel" aria-label="Browser recording">
            <h4>Record with live notes</h4>
            <p className="muted">Record from this browser, add timestamped notes while speaking, then upload the recording for transcription.</p>
            {browserRecording ? (
              <>
                <p className="recording-title"><strong>{browserPaused ? "Recording paused" : "Recording in progress"}</strong> · {browserElapsedSeconds.toFixed(1)}s</p>
                <div className="field"><label htmlFor="browser-live-note">Quick note</label><textarea id="browser-live-note" rows={2} value={browserNoteDraft} onChange={(event) => setBrowserNoteDraft(event.target.value)} placeholder="Decision, question, follow-up…" /></div>
                <div className="action-row">
                  <button className="secondary compact" type="button" onClick={addBrowserRecordingNote} disabled={!browserNoteDraft.trim()}>Add note at {browserElapsedSeconds.toFixed(1)}s</button>
                  <button className="secondary compact" type="button" onClick={pauseResumeBrowserRecording}>{browserPaused ? "Resume" : "Pause"}</button>
                  <button className="secondary compact" type="button" onClick={stopBrowserRecording}>Stop recording</button>
                </div>
              </>
            ) : (
              <button className="secondary compact" type="button" onClick={() => void startBrowserRecording()} disabled={busy}>Start browser recording</button>
            )}
            {browserNotes.map((note) => <p className="notes-summary" key={note.id}>{note.start_seconds.toFixed(1)}s · {note.body}</p>)}
          </div>
          <form onSubmit={uploadAudio}><label className="dropzone"><input type="file" accept="audio/mpeg,audio/mp4,audio/m4a,audio/wav,video/mp4,.mp3,.wav,.m4a,.mp4" disabled={browserRecording || busy} onChange={e => { setFile(e.target.files?.[0] || null); setUploadConsent(false); setBrowserNotes([]); setBrowserNoteDraft(""); }} /><UploadCloud size={25} /><strong>{file ? file.name : "Choose an audio file"}</strong><span>{file ? `${(file.size / 1024 / 1024).toFixed(1)} MiB · Ready to upload` : "Supported: MP3, WAV, M4A and MP4 · 50 MiB maximum"}</span></label>
              <div className="form-row"><div className="field"><label htmlFor="language">Language</label><select id="language" value={language} onChange={e => setLanguage(e.target.value)}><option value="">Auto detect</option><option value="en">English</option><option value="hi">Hindi</option><option value="zh">Chinese</option><option value="ja">Japanese</option><option value="ko">Korean</option></select></div><div className="field"><label htmlFor="asr-model">Whisper model</label><select id="asr-model" value={selectedAsrModel} onChange={e => setSelectedAsrModel(e.target.value)}><option value="small">Small</option><option value="medium">Medium (default)</option><option value="large-v3-turbo">Large v3 Turbo</option><option value="large-v3">Large v3</option></select></div><div className="field"><label>Processing</label><div className="readonly-field"><Activity size={15} /> Shared GPU worker</div></div></div><div className="field"><label htmlFor="custom-vocabulary">Custom vocabulary (optional)</label><input id="custom-vocabulary" maxLength={2000} value={customVocabulary} onChange={e => setCustomVocabulary(e.target.value)} placeholder="Names, acronyms, product terms, technical vocabulary…" /><small>Passed as a transcription prompt to improve recognition of domain-specific terms.</small></div>
              <label className="field"><input type="checkbox" checked={uploadConsent} onChange={e => setUploadConsent(e.target.checked)} /> I agree to upload the original audio from this device to my private Meeting Intelligence workspace for processing by my configured GPU worker. Transcript and meeting metadata will also be stored in the workspace.</label>
              <button className="primary" disabled={!file || !uploadConsent || busy || !apiConfigured || featureFlags?.shared_gpu_transcription !== true}>{busy ? <><LoaderCircle className="spin" size={17} /> Working…</> : <><UploadCloud size={17} /> Upload and transcribe</>}</button>
            </form>
            {job && <div className="job-status"><div className="job-status-head"><span>Transcription job</span><span className={`job-state ${job.status}`}>{job.status.replace("_", " ")}</span></div><code>{job.job_id}</code>{job.error_code && <p className="error-text">{job.error_code}</p>}{(job.status === "upload_pending" || job.status === "queued") && <button className="secondary compact" onClick={() => void cancelTranscription(job.job_id)} disabled={busy}>Cancel job</button>}</div>}
          </section>
          <section className="panel lookup-panel"><div className="panel-heading"><div><span className="panel-icon violet"><Search /></span><div><h3>Open a meeting</h3><p>Retrieve a meeting synced from Android or a completed job.</p></div></div><span className="step-label">02 / REVIEW</span></div>
            <form onSubmit={e => { e.preventDefault(); void loadMeeting(meetingId); }}><div className="field"><label htmlFor="meeting-id">Meeting ID</label><input id="meeting-id" value={meetingId} onChange={e => setMeetingId(e.target.value)} placeholder="Paste meeting UUID" /></div><button className="secondary" disabled={!meetingId.trim() || busy || !apiConfigured}><Search size={16} /> Find meeting</button></form>
            {meeting && <div className="meeting-preview"><div className="meeting-title"><Check size={16} /> {meeting.title}</div><p>{meeting.transcript?.slice(0, 180) || "No transcript text returned."}{(meeting.transcript?.length || 0) > 180 ? "…" : ""}</p><div className="meeting-meta">{meeting.source} · {meeting.segments.length} segments · {meeting.speakers.length} speakers</div>
              {meeting.speakers.length > 0 && <div className="speaker-label-editor" aria-label="Correct speaker labels">
                <strong>Speaker labels</strong>
                {meeting.speakers.map((speaker) => {
                  const id = String(speaker.speaker_id || "");
                  if (!id) return null;
                  return <div className="action-row" key={id}>
                    <label className="field" htmlFor={`speaker-label-${id}`}>
                      <span>{String(speaker.label || id)}</span>
                      <input id={`speaker-label-${id}`} maxLength={60} value={speakerLabelDrafts[id] || ""} onChange={(event) => setSpeakerLabelDrafts((current) => ({ ...current, [id]: event.target.value }))} />
                    </label>
                    <button className="secondary compact" onClick={() => void saveSpeakerLabel(id)} disabled={speakerLabelBusy !== null || !speakerLabelDrafts[id]?.trim()}> {speakerLabelBusy === id ? "Saving…" : "Save name"} </button>
                    <button className="secondary compact" onClick={() => void resetSpeakerLabel(id)} disabled={speakerLabelBusy !== null}>Reset</button>
                  </div>;
                })}
                <small>Corrections are saved to this meeting and shared across your devices. Original transcript and diarization data remain unchanged.</small>
              </div>}
              <div className="action-row"><button className="secondary compact" onClick={getNotes} disabled={busy}><FileText size={15} /> Load saved notes</button><button className="primary compact" onClick={() => void generateNotes(Boolean(notes))} disabled={busy || featureFlags?.meeting_notes !== true}><Sparkles size={15} /> {notes ? "Regenerate notes" : "Generate notes"}</button></div></div>}
          </section>
        </div>
        <section className="panel automation-panel">
          <div className="panel-heading"><div><span className="panel-icon violet"><Sparkles /></span><div><h3>Automatic meeting summaries</h3><p>Optional, opt-in workflow</p></div></div></div>
          <label className="toggle-row">
            <span><strong>Generate a summary after transcription</strong><small>Generating notes sends transcript text to your configured notes inference endpoint. Its location and retention are controlled by your workspace configuration.</small></span>
            <input type="checkbox" checked={autoGenerateNotes} disabled={preferencesBusy || featureFlags?.meeting_notes !== true} onChange={(e) => void updateAutoGenerateNotes(e.target.checked)} />
          </label>
        </section>
        <section className="panel recordings-panel" id="recordings">
          <div className="panel-heading">
            <div><span className="panel-icon violet"><ListMusic /></span><div><h3>My recordings</h3><p>Track every upload and open its transcript when processing is complete.</p></div></div>
            <button className="secondary compact refresh-button" onClick={() => void loadRecordings()} disabled={recordingsLoading}>
              <RefreshCw size={14} className={recordingsLoading ? "spin" : ""} /> Refresh
            </button>
          </div>
          <div className="recording-overview">
            <div><strong>{recordings.length}</strong><span>Recordings</span></div>
            <div><strong>{completedCount}</strong><span>Transcripts ready</span></div>
            <div><strong>{activeCount}</strong><span>Processing</span></div>
            <div><strong>{attentionCount}</strong><span>Needs attention</span></div>
          </div>
          <form className="action-row" onSubmit={searchMeetings}>
            <div className="field">
              <label htmlFor="global-meeting-search">Search all meetings</label>
              <input
                id="global-meeting-search"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                placeholder="Search titles and transcript content"
              />
            </div>
            <div className="form-row">
              <div className="field"><label htmlFor="search-from-date">From</label><input id="search-from-date" type="date" value={searchFromDate} onChange={(e) => setSearchFromDate(e.target.value)} /></div>
              <div className="field"><label htmlFor="search-to-date">To</label><input id="search-to-date" type="date" value={searchToDate} onChange={(e) => setSearchToDate(e.target.value)} /></div>
              <div className="field"><label htmlFor="search-meeting-id">Meeting</label><select id="search-meeting-id" value={searchMeetingId} onChange={(e) => setSearchMeetingId(e.target.value)}><option value="">All meetings</option>{recordings.filter((item) => item.meeting_id).map((item) => <option key={item.meeting_id} value={item.meeting_id as string}>{item.filename}</option>)}</select></div>
              <div className="field"><label htmlFor="search-speaker-id">Speaker</label><input id="search-speaker-id" value={searchSpeaker} onChange={(e) => setSearchSpeaker(e.target.value)} placeholder="Name or speaker ID" /></div>
            </div>
            <div className="form-row">
              <div className="field"><label htmlFor="search-participant">Participant</label><input id="search-participant" value={searchParticipant} onChange={(e) => setSearchParticipant(e.target.value)} placeholder="Exact name or alias" /></div>
              <div className="field"><label htmlFor="search-customer">Customer</label><input id="search-customer" value={searchCustomer} onChange={(e) => setSearchCustomer(e.target.value)} placeholder="Exact name or alias" /></div>
              <div className="field"><label htmlFor="search-project">Project</label><input id="search-project" value={searchProject} onChange={(e) => setSearchProject(e.target.value)} placeholder="Exact name or alias" /></div>
              <div className="field"><label htmlFor="search-topic">Topic</label><input id="search-topic" value={searchTopic} onChange={(e) => setSearchTopic(e.target.value)} placeholder="Exact name or alias" /></div>
            </div>
            {searchFromError && <p className="form-error" role="alert">{searchFromError}</p>}
            <button className="secondary compact" type="submit" disabled={globalSearchBusy || globalSearchQuery.trim().length < 2 || Boolean(searchFromDate && searchToDate && searchFromDate > searchToDate)}>
              {globalSearchBusy ? <LoaderCircle className="spin" size={15} /> : <Search size={15} />} Search
            </button>
          </form>
          {globalSearchResults.length > 0 && (
            <div className="recording-list">
              {globalSearchResults.map((result) => (
                <article className="recording-row" key={result.meeting_id}>
                  <div className="recording-file-icon"><Search size={17} /></div>
                  <div className="recording-details">
                    <strong>{result.title}</strong>
                    <p>{result.snippet.replace(/<\/?mark>/g, "")}</p>
                  </div>
                  <div className="recording-actions">
                    <button className="secondary compact" onClick={() => void viewTranscript(result.meeting_id)}>Open meeting</button>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="recording-filters" role="group" aria-label="Filter recordings">
            <button className={recordingFilter === "all" ? "selected" : ""} onClick={() => setRecordingFilter("all")}>All</button>
            <button className={recordingFilter === "active" ? "selected" : ""} onClick={() => setRecordingFilter("active")}>Processing</button>
            <button className={recordingFilter === "completed" ? "selected" : ""} onClick={() => setRecordingFilter("completed")}>Completed</button>
            <button className={recordingFilter === "attention" ? "selected" : ""} onClick={() => setRecordingFilter("attention")}>Needs attention</button>
          </div>
          {recordingsError && <div className="notice recording-notice"><CircleAlert size={16} /> {recordingsError}</div>}
          {recordingsLoading && recordings.length === 0 ? (
            <div className="recordings-empty"><LoaderCircle className="spin" size={19} /> Loading your recordings…</div>
          ) : filteredRecordings.length === 0 ? (
            <div className="recordings-empty">
              <FileAudio size={22} />
              <strong>{recordings.length === 0 ? "No recordings yet" : "No recordings in this view"}</strong>
              <span>{recordings.length === 0 ? "Upload an audio file above. It will appear here with its processing status and transcript." : "Try another filter to see your recordings."}</span>
            </div>
          ) : (
            <div className="recording-list">
              {filteredRecordings.map((recording) => {
                const statusLabel = recording.kind === "meeting" ? "Synced" :
                  recording.status === "upload_pending" ? "Upload incomplete" :
                  recording.status === "queued" ? "Queued" :
                  recording.status === "processing" ? "Processing" :
                  recording.status === "succeeded" ? "Completed" :
                  recording.status === "failed" ? "Failed" : "Cancelled";
                const sourceLabel = recording.source === "web_upload" || recording.source === "web" ? "Web" :
                  recording.source === "android_upload" || recording.source === "android" ? "Android" : "External device";
                const canOpen = recording.status === "succeeded" && Boolean(recording.meeting_id);
                return (
                  <article className="recording-row" key={recording.id}>
                    <div className="recording-file-icon"><FileAudio size={18} /></div>
                    <div className="recording-details">
                      <div className="recording-title">
                        <strong>{recording.filename}</strong>
                        <span className={`job-state ${recording.status}`}>{statusLabel}</span>
                      </div>
                      <p>{sourceLabel} · Added {new Date(recording.created_at).toLocaleString()}</p>
                      {recording.kind === "job" && !recording.progress.terminal && <small>{recording.progress.stage === "processing" ? "Processing · waiting for worker update" : recording.progress.stage === "queued" ? "Queued for processing" : "Upload pending"}{recording.progress.percent !== null ? ` · ${recording.progress.percent}%` : ""} · Updated {new Date(recording.progress.heartbeat_at).toLocaleTimeString()}</small>}
                      {recording.status === "upload_pending" && <small>The upload did not complete. Choose the file above and upload it again.</small>}
                      {recording.status === "failed" && <small>{recording.error_code || "Transcription failed. Review the upload and try again."}</small>}
                      {recording.status === "succeeded" && <small>{recording.language ? `Language: ${recording.language}` : "Transcript available"}{recording.requested_model ? ` · Model: ${recording.requested_model}` : ""}</small>}
                    </div>
                    <div className="recording-actions">
                      {canOpen && recording.meeting_id && <><button className="secondary compact" onClick={() => void viewTranscript(recording.meeting_id as string)}><FileText size={14} /> View transcript <ChevronRight size={14} /></button><button className="secondary compact" onClick={() => void openMeetingNotes(recording.meeting_id as string)}><Sparkles size={14} /> Meeting notes <ChevronRight size={14} /></button></>}
                      {!canOpen && (recording.status === "queued" || recording.status === "processing") && <span className="recording-wait"><LoaderCircle size={14} className="spin" /> In progress</span>}{recording.kind === "job" && (recording.status === "upload_pending" || recording.status === "queued") && <button className="secondary compact" onClick={() => void cancelTranscription(recording.id)} disabled={busy}>Cancel</button>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        <section className="panel recordings-panel" id="my-actions">
          <div className="panel-heading">
            <div><span className="panel-icon violet"><Check /></span><div><h3>My Actions</h3><p>Track commitments and follow-ups across your meetings.</p></div></div>
            <div className="recording-actions">
              <a className="secondary compact" href="/agents">Agents</a>
              <a className="secondary compact" href="/integrations">Integrations</a>
              <button className="secondary compact refresh-button" onClick={() => void loadActions()} disabled={actionsLoading}>
                <RefreshCw size={14} className={actionsLoading ? "spin" : ""} /> Refresh
              </button>
            </div>
          </div>
          {myActionsSummary && (
            <div className="notes-columns">
              <div><strong>{myActionsSummary.open_commitments}</strong><span>Open commitments</span></div>
              <div><strong>{myActionsSummary.overdue}</strong><span>Overdue</span></div>
              <div><strong>{myActionsSummary.due_today}</strong><span>Due today</span></div>
              <div><strong>{myActionsSummary.due_soon}</strong><span>Due within 7 days</span></div>
              <div><strong>{myActionsSummary.due_later}</strong><span>Due later</span></div>
              <div><strong>{myActionsSummary.pending_approvals}</strong><span>Awaiting approval</span></div>
            </div>
          )}
          {actionsError && <div className="notice recording-notice"><CircleAlert size={16} /> {actionsError}</div>}
          {workflowApprovals.length > 0 && (
            <div className="recording-list">
              {workflowApprovals.map((approval) => (
                <article className="saved-answer-row" key={approval.id}>
                  <div className="recording-file-icon"><ShieldCheck size={18} /></div>
                  <div className="recording-details">
                    <div className="recording-title">
                      <strong>{approval.action?.action_type || "Agent proposal"}</strong>
                      <span className="job-state queued">Approval required</span>
                    </div>
                    <p>
                      {typeof approval.action?.payload?.draft === "string"
                        ? approval.action.payload.draft
                        : `Destination: ${approval.action?.destination || "internal"}`}
                    </p>
                    <small>{approval.action?.evidence?.length || 0} evidence references</small>
                  </div>
                  <div className="recording-actions">
                    <button className="primary compact" disabled={actionBusy} onClick={() => void decideWorkflowApproval(approval.id, "approved")}>Approve</button>
                    <button className="secondary compact" disabled={actionBusy} onClick={() => void decideWorkflowApproval(approval.id, "rejected")}>Reject</button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {workflowActions.some((item) => item.status === "approved") && (
            <div className="notice">
              <Clock3 size={16} />
              {workflowActions.filter((item) => item.status === "approved").length}
              approved workflow action(s) are waiting for the local workflow worker.
            </div>
          )}
          {workflowActions.filter((item) => (
            item.status === "succeeded" && typeof item.result?.draft === "string"
          )).length > 0 && (
            <div className="recording-list">
              {workflowActions.filter((item) => (
                item.status === "succeeded" && typeof item.result?.draft === "string"
              )).map((item) => (
                <article className="saved-answer-row" key={item.id}>
                  <div className="recording-file-icon"><Sparkles size={18} /></div>
                  <div className="recording-details">
                    <div className="recording-title">
                      <strong>Agent draft ready for review</strong>
                      <span className="job-state succeeded">Prepared</span>
                    </div>
                    <p>{String(item.result?.draft || "")}</p>
                    <small>{item.action_type} · No external message was sent</small>
                    {item.action_type === "prepare_follow_up_draft"
                      && item.destination === "internal"
                      && !item.compensation_action_id && (
                      <div className="field">
                        <label htmlFor={`rollback-reason-${item.id}`}>Reason to revoke this draft</label>
                        <input
                          id={`rollback-reason-${item.id}`}
                          value={rollbackReasons[item.id] || ""}
                          onChange={(event) => setRollbackReasons((current) => ({
                            ...current,
                            [item.id]: event.target.value,
                          }))}
                          placeholder="Explain why this draft should be revoked"
                          maxLength={2000}
                        />
                        <button
                          className="secondary compact"
                          type="button"
                          disabled={rollbackBusy === item.id || (rollbackReasons[item.id] || "").trim().length < 3}
                          onClick={() => void proposeDraftRollback(item.id)}
                        >
                          {rollbackBusy === item.id ? "Submitting…" : "Propose rollback"}
                        </button>
                        <small>Creates an approval request; it does not send or delete any external message.</small>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          {workflowActions.filter((item) => item.status === "rolled_back").length > 0 && (
            <div className="recording-list">
              {workflowActions.filter((item) => item.status === "rolled_back").map((item) => {
                const rollback = item.result?.rollback;
                const reason = rollback && typeof rollback === "object" && "reason" in rollback
                  ? String(rollback.reason)
                  : "No reason recorded";
                return (
                  <article className="saved-answer-row" key={item.id}>
                    <div className="recording-file-icon"><ShieldCheck size={18} /></div>
                    <div className="recording-details">
                      <div className="recording-title">
                        <strong>Follow-up draft revoked</strong>
                        <span className="job-state failed">Rolled back</span>
                      </div>
                      <p>{reason}</p>
                      <small>Internal draft retained in the audit history; no external message was sent</small>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {notifications.length > 0 && (
            <>
            <div className="recording-list">
              {notifications.map((notification) => (
                <article className="saved-answer-row" key={notification.id}>
                  <div className="recording-file-icon"><Clock3 size={18} /></div>
                  <div className="recording-details">
                    <strong>{notification.title}</strong>
                    <p>{notification.body}</p>
                  </div>
                  <div className="recording-actions">
                    <button className="secondary compact" onClick={() => void markNotificationRead(notification.id)}>Mark read</button>
                    <button className="secondary compact" onClick={() => void dismissNotification(notification.id)}>Dismiss</button>
                  </div>
                </article>
              ))}
            </div>
            </>
          )}
          {token && <NotificationPreferencesPanel key={token} accessToken={token} />}
          <form className="action-row" onSubmit={createAction}>
            <div className="field">
              <label htmlFor="action-source">Source meeting</label>
              <select id="action-source" required value={actionMeetingId} onChange={(e) => setActionMeetingId(e.target.value)}>
                <option value="">Choose a completed meeting</option>
                {recordings.filter((entry) => entry.status === "succeeded" && entry.meeting_id).map((entry) => (
                  <option key={entry.meeting_id} value={entry.meeting_id as string}>{entry.filename}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="action-text">Action</label>
              <input id="action-text" required value={actionText} onChange={(e) => setActionText(e.target.value)} placeholder="What needs to happen?" />
            </div>
            <div className="field">
              <label htmlFor="action-owner">Owner</label>
              <input id="action-owner" value={actionAssignee} onChange={(e) => setActionAssignee(e.target.value)} placeholder="Optional" />
            </div>
            <div className="field">
              <label htmlFor="action-due">Due date</label>
              <input id="action-due" type="date" value={actionDueDate} onChange={(e) => setActionDueDate(e.target.value)} />
            </div>
            <button className="primary compact" type="submit" disabled={actionBusy || !actionMeetingId || !actionText.trim()}>
              {actionBusy ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Add action
            </button>
          </form>
          {actionsLoading && actions.length === 0 ? (
            <div className="recordings-empty"><LoaderCircle className="spin" size={18} /> Loading actions…</div>
          ) : actions.length === 0 ? (
            <div className="recordings-empty"><Check size={22} /><strong>No actions yet</strong><span>Add a follow-up linked to a completed meeting.</span></div>
          ) : (
            <div className="recording-list">
              {actions.map((item) => (
                <article className="saved-answer-row" key={item.id}>
                  <div className="recording-file-icon"><Check size={18} /></div>
                  <div className="recording-details">
                    <div className="recording-title"><strong>{item.text}</strong><span className={`job-state ${item.status}`}>{item.status}</span></div>
                    <p>{item.assignee ? `Owner: ${item.assignee} · ` : ""}{item.due_date ? `Due: ${item.due_date}` : "No due date"}</p>
                  </div>
                  <div className="recording-actions">
                    <button className="secondary compact" disabled={actionBusy} onClick={() => void changeActionStatus(item, item.status === "done" ? "open" : "done")}>{item.status === "done" ? "Reopen" : "Complete"}</button>
                    <button className="secondary compact" disabled={actionBusy} onClick={() => void deleteAction(item)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        {meeting && <section className="panel transcript-panel" id="transcript-detail"><div className="action-row"><button className="secondary compact" type="button" onClick={() => void downloadMeetingAudio()} disabled={busy}>Load original audio</button></div>{audioPlayerUrl && <div className="clip-panel"><audio ref={audioPlayerRef} controls preload="metadata" aria-label="Original meeting audio player" src={audioPlayerUrl} onTimeUpdate={(event) => setPlaybackSeconds(event.currentTarget.currentTime)} onError={() => setClipStatus("The secure audio link may have expired. Load original audio again to refresh it.")} /><p className="muted">Playback position: {playbackSeconds.toFixed(1)} seconds</p></div>}<div className="panel-heading"><div><span className="panel-icon"><FileText /></span><div><h3>{meeting.title}</h3><p>Transcript and generated intelligence</p></div></div><div className="recording-actions"><span className="step-label">MEETING DETAIL</span><button className="secondary compact" type="button" onClick={() => void deleteCurrentMeeting()} disabled={meetingDeleteBusy}>{meetingDeleteBusy ? <LoaderCircle className="spin" size={15} /> : <Trash2 size={15} />} Delete meeting</button></div></div>
          <section className="clip-panel" aria-labelledby="meeting-bookmarks-heading">
            <div className="panel-heading"><div><span className="panel-icon"><Clock3 /></span><div><h3 id="meeting-bookmarks-heading">Bookmarks</h3><p>Save the current playback position and jump back to it later.</p></div></div></div>
            <div className="action-row">
              <button className="secondary compact" type="button" onClick={() => void addBookmark()} disabled={markBusy || !audioPlayerUrl}>Bookmark current position · {playbackSeconds.toFixed(1)}s</button>
            </div>
            {meetingMarks.length === 0 ? <p className="muted">No bookmarks saved for this meeting.</p> : meetingMarks.map((mark) => <div className="action-row" key={mark.id}>
              <button className="secondary compact" type="button" onClick={() => jumpToBookmark(mark.start_seconds)}>{mark.label || "Bookmark"} · {mark.start_seconds.toFixed(1)}s</button>
              <button className="secondary compact" type="button" onClick={() => void deleteBookmark(mark.id)} disabled={markBusy}>Delete</button>
            </div>)}
          </section>
          <section className="clip-panel" aria-labelledby="audio-clips-heading">
            <div className="panel-heading">
              <div><span className="panel-icon"><Headphones /></span><div><h3 id="audio-clips-heading">Audio highlights</h3><p>Create and share a non-destructive clip from this recording.</p></div></div>
            </div>
            <form className="clip-create-form" onSubmit={createAudioClip}>
              <div className="field"><label htmlFor="clip-label">Highlight name</label><input id="clip-label" value={clipLabel} onChange={(event) => setClipLabel(event.target.value)} maxLength={160} required placeholder="e.g. Product decision" /></div>
              <div className="form-row">
                <div className="field"><label htmlFor="clip-start">Start (seconds)</label><input id="clip-start" type="number" min="0" step="0.1" value={clipStartSeconds} onChange={(event) => setClipStartSeconds(event.target.value)} required /></div>
                <div className="field"><label htmlFor="clip-end">End (seconds)</label><input id="clip-end" type="number" min="0.1" step="0.1" value={clipEndSeconds} onChange={(event) => setClipEndSeconds(event.target.value)} required /></div>
              </div>
              <button className="primary compact" type="submit" disabled={clipBusy || !clipLabel.trim()}>Create WAV highlight</button>
            </form>
            {clipStatus && <p role="status" className="clip-status">{clipStatus}</p>}
            {audioClips.length > 0 ? (
              <div className="clip-list">
                {audioClips.map((clip) => (
                  <div className="clip-row" key={clip.id}>
                    <div><strong>{clip.label}</strong><small>{(clip.start_ms / 1000).toFixed(1)}s–{(clip.end_ms / 1000).toFixed(1)}s · {clip.status}</small></div>
                    <div className="action-row">
                      {clip.status === "ready" && <button className="secondary compact" type="button" onClick={() => void shareAudioClip(clip.id)}>Share link</button>}
                      {clip.download_url && <a className="secondary compact" href={clip.download_url} target="_blank" rel="noreferrer">Download</a>}
                      <button className="secondary compact" type="button" onClick={() => void deleteAudioClip(clip.id)} disabled={clipBusy}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="clip-empty">No named highlights saved for this meeting yet.</p>}
          </section>
          {meeting.segments.length > 0 && meeting.speakers.length === 0 && (
            <p role="status" aria-live="polite">Speaker labels are unavailable for this recording. The transcript is still available.</p>
          )}
          {editingTranscript ? (
            <div className="field"><label htmlFor="transcript-edit">Edit transcript</label><textarea id="transcript-edit" value={transcriptDraft} onChange={(e) => setTranscriptDraft(e.target.value)} rows={12} /><div className="action-row"><button className="primary compact" onClick={() => void saveTranscript()} disabled={busy || !transcriptDraft.trim()}>Save transcript</button><button className="secondary compact" onClick={() => { setTranscriptDraft(meeting.transcript || ""); setEditingTranscript(false); }}>Cancel</button></div></div>
          ) : (
            <><div className="transcript-text">{meeting.transcript || "Transcript unavailable."}</div><div className="action-row"><button className="secondary compact" onClick={() => setEditingTranscript(true)} disabled={!meeting.transcript}>Edit transcript</button></div></>
          )}
          <div className="action-row">
            <div className="field">
              <label htmlFor="meeting-folder">Folder</label>
              <select
                id="meeting-folder"
                value={selectedFolderId || ""}
                onChange={(e) => void assignFolder(e.target.value)}
                disabled={organizationBusy}
              >
                <option value="">Unfiled</option>
                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
              </select>
            </div>
            <form className="field" onSubmit={createFolder}>
              <label htmlFor="new-folder">New folder</label>
              <div className="action-row">
                <input id="new-folder" value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} placeholder="Folder name" />
                <button className="secondary compact" type="submit" disabled={organizationBusy || !newFolderName.trim()}>Create</button>
              </div>
            </form>
          </div>
          <div className="action-row">
            {tags.map((tag) => {
              const selected = meetingTags.some((item) => item.id === tag.id);
              return <button key={tag.id} className={selected ? "primary compact" : "secondary compact"} onClick={() => void toggleTag(tag)} disabled={organizationBusy}>{selected ? "✓ " : ""}{tag.name}</button>;
            })}
          </div>
          <form className="action-row" onSubmit={createTag}>
            <div className="field"><label htmlFor="new-tag">Create tag</label><input id="new-tag" value={newTagName} onChange={(e) => setNewTagName(e.target.value)} placeholder="Tag name" /></div>
            <button className="secondary compact" type="submit" disabled={organizationBusy || !newTagName.trim()}>Add tag</button>
          </form>
          <div className="action-row">
            <div className="field">
              <label htmlFor="notes-template">Summary template</label>
              <select id="notes-template" value={selectedNotesTemplateId} onChange={(e) => void selectNotesTemplate(e.target.value)} disabled={busy}>
                {notesTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
            </div>
          </div>
          <div className="action-row">
            <div className="field">
              <label htmlFor="notes-tone">Notes tone</label>
              <select id="notes-tone" value={notesTone} onChange={(event) => setNotesTone(event.target.value as typeof notesTone)} disabled={busy}>
                <option value="professional">Professional</option>
                <option value="concise">Concise</option>
                <option value="warm">Warm</option>
                <option value="executive">Executive</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="notes-output-language">Output language</label>
              <select id="notes-output-language" value={notesOutputLanguage} onChange={(event) => setNotesOutputLanguage(event.target.value as typeof notesOutputLanguage)} disabled={busy}>
                <option value="auto">Same as transcript</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="zh">Chinese</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
              </select>
            </div>
          </div>
          <div className="notes-columns">
            {notesTemplates.filter((template) => !template.is_builtin && template.owner_id).map((template) => (
              <div key={template.id} className="notes-summary">
                <strong>{template.name}</strong>
                <div className="action-row">
                  <button className="secondary compact" type="button" onClick={() => beginEditNotesTemplate(template)} disabled={busy}>Edit</button>
                  <button className="secondary compact" type="button" onClick={() => setTemplatePendingDelete(template)} disabled={busy}>Delete</button>
                </div>
              </div>
            ))}
          </div>
          {templatePendingDelete && (
            <div className="panel" role="alertdialog" aria-labelledby="delete-template-title" aria-describedby="delete-template-description">
              <h4 id="delete-template-title">Delete custom template?</h4>
              <p id="delete-template-description">Delete this custom template? This cannot be undone. Built-in templates cannot be deleted.</p>
              <div className="action-row">
                <button className="secondary compact" type="button" onClick={() => setTemplatePendingDelete(null)} disabled={busy}>Cancel delete</button>
                <button className="primary compact" type="button" onClick={() => void deleteNotesTemplate(templatePendingDelete)} disabled={busy}>Confirm delete</button>
              </div>
            </div>
          )}
          <form className="action-row" onSubmit={createNotesTemplate}>
            <div className="field"><label htmlFor="new-template-name">{editingTemplateId ? "Edit custom template" : "Create custom template"}</label><input id="new-template-name" value={newTemplateName} onChange={(e) => setNewTemplateName(e.target.value)} placeholder="Template name" /></div>
            <div className="field"><label htmlFor="new-template-prompt">AI instructions</label><textarea id="new-template-prompt" rows={3} value={newTemplatePrompt} onChange={(e) => setNewTemplatePrompt(e.target.value)} placeholder="What should the summary focus on?" /></div>
            <div className="field"><label htmlFor="new-template-sections">Sections</label><input id="new-template-sections" value={newTemplateSections} onChange={(e) => setNewTemplateSections(e.target.value)} placeholder="Key points, Decisions, Risks" /></div>
            <button className="secondary compact" type="submit" disabled={busy || !newTemplateName.trim() || !newTemplatePrompt.trim()}>{editingTemplateId ? "Save changes" : "Create template"}</button>
            {editingTemplateId && <button className="secondary compact" type="button" onClick={cancelEditNotesTemplate} disabled={busy}>Cancel</button>}
          </form>
          <section className="notes-panel">
            <h4>My notes</h4>
            <form className="action-row" onSubmit={saveHumanNote}>
              <div className="field"><label htmlFor="human-note">Personal meeting note</label><textarea id="human-note" value={humanNoteDraft} onChange={(e) => setHumanNoteDraft(e.target.value)} rows={3} placeholder="Capture your own observations or follow-ups." /></div>
              <button className="secondary compact" type="submit" disabled={humanNotesBusy || !humanNoteDraft.trim()}>{humanNotesBusy ? "Saving…" : "Save note"}</button>
            </form>
            {humanNotes.map((note) => <p key={note.id} className="notes-summary">{note.start_seconds !== null ? `${note.start_seconds.toFixed(1)}s · ` : ""}{note.body}</p>)}
          </section>
          <div className="action-row" id="notes-actions"><button className="secondary compact" onClick={getNotes} disabled={busy}><FileText size={15} /> View saved notes</button><button className="primary compact" onClick={() => void generateNotes(Boolean(notes))} disabled={busy || featureFlags?.meeting_notes !== true}><Sparkles size={15} /> {notes ? "Regenerate notes" : "Generate meeting notes"}</button></div>{notesStatus && <p className="muted">{notesStatus}</p>}{notesJob && (notesJob.status === "queued" || notesJob.status === "processing") && <div className="job-status"><div className="job-status-head"><span>Meeting notes job</span><span className={`job-state ${notesJob.status}`}>{notesJob.status === "queued" ? "Queued" : "Generating"}</span></div><p className="muted">Your configured notes worker is processing this request. You can continue using Android or web.</p></div>}</section>}
        {notes && <section className="panel notes-panel"><div className="panel-heading"><div><span className="panel-icon violet"><Sparkles /></span><div><h3>{notes.title || "Meeting notes"}</h3><p>{notesTemplates.find((item) => item.id === selectedNotesTemplateId)?.name || "AI-generated meeting intelligence"}</p></div></div><span className="step-label">MEETING NOTES</span></div><h4>Executive summary</h4><p className="notes-summary">{notes.executive_summary}</p>
          {notes.sections && notes.sections.length > 0 ? (
            <div className="notes-columns">
              {notes.sections.map((section) => <div key={section.key}><h4>{section.heading}</h4><ul>{section.items.map((item, index) => <li key={index}>{timestampedNoteText(item)}{item.owner ? ` — ${item.owner}` : ""}{item.due_date ? ` · Due ${item.due_date}` : ""}</li>)}</ul></div>)}
            </div>
          ) : (
            <div className="notes-columns"><div><h4>Key points</h4><ul>{notes.key_points.map((item, i) => <li key={i}>{timestampedNoteText(item)}</li>)}</ul></div><div><h4>Decisions</h4><ul>{notes.decisions.map((item, i) => <li key={i}>{timestampedNoteText(item)}</li>)}</ul></div><div><h4>Action items</h4><ul>{notes.action_items.map((item, i) => <li key={i}>{timestampedNoteText(item)}{item.owner ? ` — ${item.owner}` : ""}{item.due_date ? ` · Due ${item.due_date}` : ""}</li>)}</ul></div><div><h4>Open questions</h4><ul>{notes.open_questions.map((item, i) => <li key={i}>{timestampedNoteText(item)}</li>)}</ul></div></div>
          )}
          <div className="action-row">
            <button className="secondary compact" onClick={() => buildFollowUpDraft("Professional")}>Draft follow-up email or message</button>
          </div>
          {showFollowUpDraft && (
            <div className="follow-up-draft">
              <div className="field">
                <label htmlFor="follow-up-tone">Tone</label>
                <select id="follow-up-tone" value={followUpTone} onChange={(e) => {
                  const tone = e.target.value as "Professional" | "Warm" | "Concise";
                  setFollowUpTone(tone);
                  buildFollowUpDraft(tone);
                }}>
                  <option>Professional</option><option>Warm</option><option>Concise</option>
                </select>
              </div>
              <div className="field"><label htmlFor="follow-up-subject">Subject</label><input id="follow-up-subject" value={followUpSubject} onChange={(e) => setFollowUpSubject(e.target.value)} /></div>
              <div className="field"><label htmlFor="follow-up-body">Draft — review before sending</label><textarea id="follow-up-body" rows={9} value={followUpBody} onChange={(e) => setFollowUpBody(e.target.value)} /></div>
              <div className="action-row"><button className="primary compact" onClick={() => void shareFollowUpDraft()}>Share or copy draft</button><button className="secondary compact" onClick={() => setShowFollowUpDraft(false)}>Close</button></div>
            </div>
          )}
        </section>}
        {notesConsentRequest !== null && (
          <div className="notice recording-notice" role="dialog" aria-modal="true" aria-labelledby="notes-consent-title">
            <strong id="notes-consent-title">Confirm transcript processing for meeting notes</strong>
            <p>
              Generating or regenerating notes sends the meeting transcript text and the selected
              notes template to your configured notes inference endpoint. The endpoint location and
              retention depend on your workspace configuration. This is separate from the original
              audio upload consent.
            </p>
            <div className="action-row">
              <button className="primary compact" type="button" onClick={confirmNotesGeneration}>
                I agree — generate notes
              </button>
              <button className="secondary compact" type="button" onClick={() => setNotesConsentRequest(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <footer className="footer"><span>MEETING INTELLIGENCE WORKSPACE</span><span>Private by design · Your data stays in your workspace</span></footer>
      </section>
    </main>
  );
}
