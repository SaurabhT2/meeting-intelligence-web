# Meeting Workspace Web

Private Next.js web client for the Meeting Intelligence workspace.

## Product capabilities

- Shared Supabase email magic-link authentication and owner-scoped meeting history.
- Meeting library search, filters, folders, tags, transcript and audio playback.
- Evidence-grounded Ask and analysis, including citations, unanswered questions and potential contradictions.
- Selected-meeting reports with source citations and save/share workflows.
- My Actions dashboard, approvals, notifications and governed workflow actions.
- Executive memory, meeting preparation, integrations and location intelligence where enabled by the API.

## Architecture

The Web client calls the versioned FastAPI backend. The API owns authorization, persistence, durable assistant jobs, workflow approvals and orchestration. Model inference is designed to use the owner's local OpenAI-compatible Ollama endpoint through the API worker; the browser does not connect directly to Ollama or hold server credentials.

Supabase client configuration is public/publishable-key based. Do not put a Supabase service-role key, Local Agent token, worker secret or model endpoint secret in browser code.

## Local development

1. Install Node.js 22 or the version specified by the repository CI workflow.
2. Install dependencies with `npm install`.
3. Configure the documented public Supabase and API environment variables in a local ignored env file. Use an explicitly approved local/test API URL; do not assume a hosted preview is available.
4. Run `npm run dev`.
5. Run the production build and browser tests using the scripts declared in `package.json`.

## Validation

GitHub Actions runs the project checks and Playwright Chromium browser acceptance. CI validates browser behavior against its configured test environment; it does not prove production deployment, real-user data correctness or physical-device acceptance.

For exact API contracts, use the API repository's generated OpenAPI document and schemas. The central Meeting Intelligence repository owns cross-platform architecture and feature governance.
