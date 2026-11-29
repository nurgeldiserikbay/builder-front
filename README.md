# BuildPath Web

Mobile-first Next.js web application and Telegram Mini App.

## Current scope

### App frame and design system

Every signed-in screen uses one frame (`app-header.tsx`): a light sidebar with the workspace, «Поиск и переход» (⌘K / Ctrl+K: jump to a project or section), sections grouped as Работа / Инструменты / Настройки with a count of waiting decisions, plan usage and the account; on phones the sections become a bottom tab bar. Styles live in `globals.css` (tokens) and `projects/journey.module.css` (shared classes): neutral surfaces, 1 px lines, 8–10 px radii, one font (Onest), an ink primary button, brand blue only for links, focus, selection and progress. Text stays 15 px on desktop and 16 px on phones. See `builder-docs/docs/UX_ENTERPRISE_AUDIT.md`.

### Inbox and project log

`/inbox` («Входящие») lists what waits for the signed-in person across projects — stage acceptance, returned stages, change notices, proposals, specialists' hours, disputes and mentions — computed by the API from the current state (`GET /me/inbox`), overdue first; each row opens the place to act. The «Обновления» tab shows what other people did in the last 14 days and marks new items as seen (`POST /me/inbox/seen`). The sidebar shows the count; the `/projects` summary lists the first five. The project screen has a «Журнал» tab (`activity.tsx`, `GET /projects/{id}/activity`) with filters by kind and stage and «Показать раньше» paging. Texts for items and events live in `src/lib/inbox.ts`.

### Specialist workspace and costs

`/work` («Моя работа», `GET /me/work`) is the specialist's own workspace: stages they work on (role, stage status, terms, time, what the approved time is worth), money by state (waiting for the owner, held by BuildPath after the fee, paid out), hours by day for the last week, payments, reviews, payout account (`PayoutAccount` from the timesheet) and whether their catalog profile is published. The sidebar shows it to people with assignments.

Costs are shown before work starts: step 4 of the «Новый проект» wizard asks `GET /journey/estimate` for the AI requests and tenge of the chosen route from the chosen start, next to what is left on the plan this month; the stage screen has «Стоимость этапа» (`stage-cost.tsx`: AI estimate and spend, specialists' terms, due and paid for those who decide); the «Деньги» tab has «План и факт по этапам».

### Stage requests

An owner or manager can post a request from the stage screen («Найти исполнителя», `stage-requests.tsx`): what needs to be done, lead or consultant, how to pay, an optional budget and a term. Specialists see open requests at `/specialists/requests` (project type, stage and the owner's text — never the project's name or data) and respond with a price or an hourly rate with an hour limit, a term and a message; only a published catalog card can respond. The owner compares responses beside the stage and chooses one: that specialist joins the stage at once on the offered terms, the others are told. New responses appear in «Входящие»; the specialist's responses and their outcome are in «Моя работа».

### Step-by-step builder (`/projects`)

After login the owner lands on `/projects`: a summary (projects in progress, decisions waiting for the owner, published, AI requests this month), a «Требует решения» list and a projects table (current stage and its status, stage progress, waiting decisions, people, last change) built from the `overview` the API returns with each project. «Новый проект» (or `/projects?new=1`, also reachable from ⌘K search) opens a three-step wizard (site type → project name → where to start: from scratch or from ready material) creates a project with its stage route. `/projects/[projectId]` shows progress, the next action, every stage with a plain-language status, and a result package that can be downloaded at any stage (`project.md`, `project.json`, and `site.html` after the build is accepted).

`/projects/[projectId]/stages/[stageKey]` is one template for every stage: why the stage exists, what it takes from earlier stages, the editor (form for the project brief and services, block editor for texts, style presets, build with checks), AI instructions (whole stage, one block, or saved as a stage/project rule), protection of manually edited parts from AI rewrites, pasting ready material, version history with provenance and restore, and a sticky bar that explains why the stage can or cannot be accepted yet. Previews render the backend's script-free HTML in a sandboxed iframe. Error codes from the API are translated into Russian explanations in `src/lib/journey.ts`.

The «Бизнес-процесс» stage (`process-editor.tsx`) is edited as participants, scenarios with ordered steps (who, what, which capability), rules and data with «one / many» links; it starts from AI, a template or blank. `diagrams.tsx` draws plain SVG diagrams that scroll sideways on a phone: a swimlane diagram per scenario (one lane per participant), a data diagram (one column of cards, links as arrows in the left gutter and listed in each card) and step-by-step sequence diagrams. The «Архитектура» stage (`techplan-view.tsx`) shows what the site does from the owner's process (built / manual / not built), components with developer notes, the data diagram, sequences, pages and the API contract when there is one.

The new-project wizard asks for the **site language** (Russian or English, defaults to the interface language): it is the language of the published site, booking pages, e-mails to clients, templates and AI drafts, while the BuildPath interface stays in the owner's language. It cannot be changed after the project is created yet.

Interface languages: Russian, English, Kazakh and the world's most spoken languages (Chinese, Hindi, Spanish, French, Arabic, Bengali, Portuguese, Urdu); Arabic and Urdu switch the page to right-to-left. Texts are written in Russian and wrapped in `t()`; `src/i18n/<locale>.json` maps them to translations. Only the chosen language reaches the browser (`/i18n/<locale>`, loaded before the app code). A missing translation falls back to English (Kazakh to Russian). `npm run i18n:check` fails on missing English and reports the other languages' coverage; `GEMINI_API_KEY=… npm run i18n:translate [-- kk es]` fills the gaps with AI translations and can be stopped and rerun; the same runs in GitHub Actions (**Translate interface**, by hand, repository secret `GEMINI_API_KEY`) and commits the dictionaries.

Multi-page sites: the «Карта сайта» stage (`sitemap-editor.tsx`) edits the pages — menu name, address, purpose, blocks — with a site diagram (home page on top, the others below with their blocks); it starts from AI, a standard set or the home page only. The text editor then shows page tabs with block counts, adds blocks to the chosen page and edits each page's search title and description. The preview switches pages with buttons, because the menu inside the sandboxed preview does not navigate.

Stores: the «Каталог товаров» stage (`catalog-editor.tsx`) edits products (name, price, unit, description, in stock, photo from the project library), delivery options and how clients pay, with a note that there is no online payment yet. `/projects/[projectId]/orders` lists orders in progress and completed ones with a call button and confirm / done / cancel actions; the project page links to it for store projects.

If the backend has no AI provider configured, the UI says so and offers manual editing and template drafts.

The project page has a publication card: choose a site address (suggested from the business name and checked for availability), confirm that the site may become public, publish, update to a newer accepted build, or take it offline. The same card sets where leads from the site form go: Telegram (connected through a one-time link to the BuildPath bot) and/or email. `/projects/[projectId]/leads` lists leads with one-tap call/write buttons, delivery status and deletion. Owners invite a specialist to a stage from the stage page (lead or consultant, optional AI request limit, a plain list of what the specialist can and cannot do) and get a link to send. `/invite/[token]` explains the invitation before sign-in and accepts it after sign-in (`/login?next=` returns there). Specialists see only their stages under «Вы помогаете в проектах» on `/projects`; leads direct the AI and send the stage for acceptance, consultants suggest changes that the lead or owner applies or dismisses; owners accept or return the stage with a comment. When the app is opened from the BuildPath bot as a Telegram Mini App (links carry `?tg=1`), `TelegramBridge` in the root layout loads Telegram's WebApp script and signs in with the signed initData if the Telegram account is linked, then returns to the opened page. Outside Telegram nothing is loaded. Pages that need a session redirect to `/login?next=…`.

### Plan (`/account/plan`)

Shows the current plan, usage bars for projects, AI requests this month and live sites, the plan catalog with configured prices, and how to upgrade (offline payment, contact link from the API). Plan-limit errors anywhere in the builder show a link to this page. Owners can archive a project from its page and restore it later.

### Site review (`/review`)

The app includes a product landing page, account registration/login/email verification, and a connected review workspace at `/review`. The review workspace creates projects and review runs through the backend API, displays discovered pages and worker status, uploads PNG/JPEG page designs to private object storage after checksum/signature/malware checks, and supports page-by-page comparison with the live site or a stored Chromium capture in side-by-side, overlay, and wipe modes.

The review screen can export a JSON report and print a PDF summary. Figma OAuth and page-by-page frame import are available; OAuth requires the backend Figma app configuration described in `builder-back`. For captured pages, the comparison workspace supports synchronized zoom and scroll as well as side-by-side, overlay, and wipe modes. It includes a per-page manual requirements checklist, annotated findings, a browser-local GET/HEAD API probe with expected status and optional JSON-path checks, report signals, and a bounded DOM quality audit from fresh captures. API probe results can be downloaded as sanitized JSON metadata; credentials and response bodies are not persisted. Requirement status is recorded by a reviewer and is not automatically inferred.

On-demand AI visual analysis is available when the backend is configured with `AI_REVIEW_OPENAI_API_KEY` and `AI_REVIEW_OPENAI_MODEL`. The reviewer explicitly starts it for a captured page with a verified mapped design; the private screenshot and design are sent to OpenAI, and one result is saved per capture. The interface shows confidence and evidence and labels findings as suggestions. It does not mark requirements passed or verify backend/API behavior. Pixel differences and DOM audit signals remain deterministic evidence aids; checks without evidence stay unverified.

## Local development

Requires Node.js 22.11+.

```sh
cp .env.example .env.local
npm install
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` to the BuildPath API. In `builder-back`, copy `.env.example`, run `docker compose up -d` to start PostgreSQL, MinIO, and ClamAV, then start the API and review worker. To enable captures, install Chromium, set `CAPTURE_CHROMIUM_EXECUTABLE_PATH` in the backend environment, and run the worker as a non-root user with restricted egress. Configure the email provider for account registration. The local MinIO credentials are for development only.

The product/API requirements live in [builder-docs](https://github.com/nurgeldiserikbay/builder-docs). The backend API contract is maintained in [builder-back](https://github.com/nurgeldiserikbay/builder-back/blob/main/apps/api/openapi.yaml).

## Production

`Dockerfile` builds a standalone Next.js server (`output: "standalone"`). The image calls the API on its own origin (`NEXT_PUBLIC_API_BASE_URL=/api/v1` by default); the reverse proxy routes `/api/*` to the API. On hosts without such a proxy (the Render test environment) set `API_INTERNAL_URL` (e.g. `buildpath-api:4000`) and the app forwards `/api/*` to the API itself (`src/app/api/[...path]/route.ts`). Deployment for all services: `builder-back/deploy/README.md`; Render test environment: `builder-back/deploy/RENDER.md`.

Optional browser error reporting: set `NEXT_PUBLIC_SENTRY_DSN` at build time (Sentry or self-hosted GlitchTip). Events carry no cookies, headers, query strings or user data; invite tokens are removed from URLs.

## Legal documents and account

- `/legal/terms` and `/legal/privacy` render the documents served by the API (`GET /legal/{key}`), so the published text and its version come from one place.
- Registration has a required consent checkbox. When the documents are updated, a dialog asks signed-in users to accept the new version before they continue (`consent-gate.tsx`).
- `/account` lets the owner delete the account after seeing what happens immediately and how long data is kept.
