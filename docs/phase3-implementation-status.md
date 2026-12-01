# Phase 3 — Conversational and Cross-Meeting Intelligence (V2)

Source of truth: `Meeting_Intelligence_Combined_Plan_v3.md`.

Target: 5–7 weeks; 75% cumulative planned Otter.ai feature-scope parity.

## Scope and sequencing

1. Per-meeting Q&A first.
2. Cross-meeting Q&A after retrieval permissions and evaluation are in place.
3. Evidence-linked answers with transcript citations and timestamp navigation.
4. Abstention when evidence is insufficient.
5. Saved answers/notes, reports from selected meetings, semantic search, hybrid lexical + vector retrieval, and multilingual retrieval.
6. Unanswered-question and cross-meeting contradiction detection.
7. Mandatory owner/tenant-scoped retrieval, evaluation harness, prompt versioning/output validation.
8. Interactive scheduler priority and optional opt-in cloud model only under the Phase 0 privacy/model-routing decision.

Real-time Q&A and asking while recording (P3-11/P3-12) remain Future and are not Phase 3 exit requirements.

## Release exit criteria

- Natural-language questions work over one meeting and permitted history.
- Answers cite the exact meeting and transcript/audio evidence.
- Retrieval respects owner, tenant and sharing boundaries; automated cross-user tests pass.
- Unsupported questions produce a clear abstention, not an invented answer.
- Evaluation measures correctness, citation precision, retrieval recall and latency.
- Saved answers/reports are private and deletable with their owning data.
- No production database migration, Edge Function, policy change or deployment is implied by branch commits.

## Web implementation status

- Initial Ask your meetings panel added.
- Supports library-wide questions and current-meeting questions.
- Displays grounded answer, confidence/abstention status and source citations.
- Timestamp citations request a short-lived audio URL and open the source at the cited offset.
- Ask requests now enqueue on the durable local-inference job API and poll for completion; no hosted API-to-PC Ollama connection is assumed.
- Save-answer and saved-answer browse/delete UI are integrated with the owner-scoped API. Selected-meeting report builder now selects up to 20 completed meetings, queues a structured report through the local worker, displays unresolved questions/contradictions and saves the report with its source meeting IDs. Semantic/vector retrieval is provided by the local API worker; browser/API and end-to-end GPU validation remain pending.
- Phase 3 branch-scoped non-secret Vercel preview settings are configured. No web preview deployment exists yet; Vercel currently rejects new deployments because the account has exceeded its 100-deployments-per-day API limit. The API preview also still requires the sensitive `SUPABASE_SERVICE_ROLE_KEY` scoped to this branch.
- CI must pass on the final branch head; browser/API end-to-end testing remains required.
