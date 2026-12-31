# Karnataka Child Nutrition Intelligence & Tracking System (CNIT Portal)

Production-hardened public health surveillance, WHO clinical risk triage, welfare scheme management, and intervention simulation web platform built for the **Karnataka Women & Child Development (WCD) Department**.

- **Live Portal:** `https://smart-child-nutrition-deficiency-tr.vercel.app`
- **ML API Service:** [cnit-ml-backend](https://github.com/aakash1552005/cnit-ml-backend) (`https://cnit-ml-backend.onrender.com`)
- **Stack:** Next.js 14 (App Router, TypeScript) · Tailwind CSS · TanStack Query v5 · Recharts · Supabase (Auth, PostgreSQL RPCs, District RLS, Deno Edge Functions) · Field PWA + IndexedDB Offline Queue · Playwright E2E · Zod

---

## Architecture Overview

```mermaid
flowchart TB
  User["ICDS Officer / State Admin"] --> MW["Next.js SSR Middleware\n(@supabase/ssr session gate)"]
  MW --> App["App Router Dashboard (/dashboard/*)"]
  App --> Supa[("Supabase PostgreSQL\n5,002+ child_records")]
  Supa --> RLS["District-Scoped RLS Policies\n(state_admin vs app_metadata.district)"]
  Supa --> RPCs["SECURITY INVOKER RPCs\nget_overview_metrics, get_deficiency_matrix, get_scheme_coverage"]
  App -->|Edge Invoke| EF1["Edge Function: admin-users\n(Invite, Role/District, Activate/Ban)"]
  App -->|Edge Invoke| EF2["Edge Function: high-risk-alert\n(Resend Email + Audit Trail)"]
  App -->|HTTPS JSON| ML["FastAPI WHO-LMS ML Engine\n(/predict/full, /forecast/simulate, /insights)"]
  Supa -.->|system_settings thresholds| ML
```

---

## Core Modules (`/dashboard/*`)

| Route | Module | Key Capabilities |
|---|---|---|
| `/auth` | Authentication & Password Reset | Sign In, Create Account, SSR cookie handoff via `middleware.ts`, and `resetPasswordForEmail` Forgot Password flow. |
| `/dashboard` | Executive Overview | Actionable KPIs (`Registered Cohort`, `High Risk Triage` with MoM delta, `High-Risk Intervened`, `Vaccination Follow-Up Gap`), District Matrix (`%` or Count sort), horizontal 10-district Risk Chart (`% At-Risk` / `Total Count`), clickable true-scale Malnutrition Indicators, and dynamic 6-month CI forecast. |
| `/dashboard/records` | Child Health Records | Paginated server-filtered clinical registry with URL filter deep-linking (`?risk=High`, `?deficiency=...`, `?vaccination=incomplete`), MUAC monitoring, and longitudinal **Child 360° Drawer**. |
| `/dashboard/risk` | Clinical Risk Assessment | Computes live WHO Z-scores (`HAZ`, `WAZ`, `WHZ`), **MUAC (<11.5cm SAM / <12.5cm MAM)** & **Hemoglobin (g/dL)** flags, ensemble risk probabilities, TreeSHAP feature drivers, `system_settings` threshold overrides, and 7 deficiency screeners with resilient offline fallback. |
| `/dashboard/deficiency` | Deficiency Matrix | Powered by `get_deficiency_matrix` RPC showing comorbidity breakdown (`0`, `1`, `2`, `3+` deficiencies) and top hotspot districts per deficiency. |
| `/dashboard/schemes` | Welfare Schemes | Powered by `get_scheme_coverage` RPC tracking **POSHAN Abhiyaan**, **ICDS**, and **Mid-Day Meal** gaps with district enrollment targeting. |
| `/dashboard/insights` | AI Insights & XAI | Live metrics from `/insights` displaying holdout accuracy, ROC-AUC, detector operating thresholds, and global TreeSHAP rankings. |
| `/dashboard/forecast` | Forecast & Simulator | Interactive intervention policy simulator (`POSHAN Boost %`, `Iron Supplementation Boost %`) projecting 6-month High/Medium risk avoidance with confidence bands. |
| `/dashboard/admin` | Admin & Operations Panel | 7-tab command center: Infrastructure Overview, Batch ML Sync Audit, Filtered CSV Export, **RBAC Staff Management** (`admin-users` Edge Function), Persisted Audit Log, Auto-Scored **Add Child** (with auto high-risk alerts), and **System Settings** (with live Test Alert trigger). |

---

## Security, Database & Edge Functions

### 1. Server-Side Session Gate (`middleware.ts`)
Refreshes Supabase auth cookies on every request across `/dashboard/:path*` and `/auth`, redirecting unauthenticated sessions away from `/dashboard/*` on the server before rendering.

### 2. District-Scoped Row-Level Security (`supabase/migrations/`)
- `20260610000000_enable_rls.sql`: Enforces row-level isolation on `public.child_records` using JWT claims (`app_metadata.role = 'state_admin'` sees all districts; `district_officer` sees only `app_metadata.district`).
- `20261231000000_startup_rpcs_and_ops.sql`: Adds indexed operational tables (`profiles`, `interventions`, `audit_logs`, `system_settings`) and `SECURITY INVOKER` analytical RPCs (`get_districts`, `get_overview_metrics`, `get_deficiency_matrix`, `get_scheme_coverage`) so RLS applies automatically inside server aggregations.
- `20270101000000_longitudinal_visits_muac_and_ops.sql`: Extends `child_records` with `muac_cm`, `hemoglobin_g_dl`, `lab_confirmed`, `maternal_anemia`, and `sanitation_access`; adds the district-RLS-protected `public.growth_visits` longitudinal tracking table; adds `get_monthly_risk_series` RPC; and upgrades `get_overview_metrics` with intervention & longitudinal metrics.

### 3. Supabase Edge Functions (`supabase/functions/`) & Offline PWA
- **`admin-users`**: Verifies caller JWT (`state_admin` required) and holds `SUPABASE_SERVICE_ROLE_KEY` strictly server-side to execute `"invite"`, `"update_role"`, and `"toggle_active"`, syncing `auth.users.app_metadata`, `public.profiles`, and `public.audit_logs`.
- **`high-risk-alert`**: Handles both authenticated portal calls and **Supabase Database Webhooks** (`INSERT`/`UPDATE` on `child_records` or `growth_visits`), dispatches Resend alert emails when `RESEND_API_KEY` is configured, and logs every trigger in `public.audit_logs`.
- **Offline-First Anganwadi PWA (`app/manifest.ts`, `public/sw.js`, `lib/offline-queue.ts`)**: Caches core app shell assets cleanly and queues new registrations / follow-up growth visits into browser IndexedDB when offline, auto-syncing once connectivity returns.

---

## Project Structure

```text
Smart-Child-Nutrition-Deficiency-Tracking-System/
├── middleware.ts                         # @supabase/ssr route protection (/dashboard/* & /auth)
├── app/
│   ├── icon.svg                          # Portal favicon / brand mark
│   ├── manifest.ts                       # Field PWA web app manifest
│   ├── layout.tsx & globals.css          # Root metadata, viewport & dark clinical theme
│   ├── auth/page.tsx                     # Sign In, Sign Up & Forgot Password UI
│   └── dashboard/
│       ├── layout.tsx                    # Sidebar nav, global District/Age filter, Cmd+K palette
│       ├── page.tsx                      # Executive Overview
│       ├── records/page.tsx              # Child Health Records & filterable registry
│       ├── risk/page.tsx                 # WHO LMS Risk & TreeSHAP Clinical Assessment
│       ├── deficiency/page.tsx           # Comorbidity & Hotspot Matrix
│       ├── schemes/page.tsx              # Welfare Scheme Gap Analysis
│       ├── insights/page.tsx             # ML Benchmarks & Global SHAP Importance
│       ├── forecast/page.tsx             # 6-Month Cohort Trajectory & Intervention Simulator
│       └── admin/page.tsx                # Overview, Sync, Export, RBAC, Audit, Add Child, Settings
├── components/dashboard/
│   ├── Child360Drawer.tsx                # Longitudinal child detail, interventions & scheme enrollment
│   ├── CommandPalette.tsx                # Ctrl+K quick child search & page navigation
│   ├── DashboardContext.tsx              # Shared district & age-band filter state
│   └── Skeletons.tsx                     # Accessible loading placeholders
├── lib/
│   ├── supabase.ts                       # Browser @supabase/ssr client
│   ├── supabase-data.ts                  # Typed RPC queries, longitudinal visits, interventions, settings & Edge invokes
│   ├── offline-queue.ts                  # IndexedDB offline field capture & sync queue
│   ├── ml-api.ts                         # Typed FastAPI client with 65s timeout & dynamic local preview
│   └── constants.ts                      # Karnataka district catalog & shared constants
├── public/
│   └── sw.js                             # Lightweight static shell service worker
├── supabase/
│   ├── migrations/
│   │   ├── 20260610000000_enable_rls.sql
│   │   ├── 20261231000000_startup_rpcs_and_ops.sql
│   │   └── 20270101000000_longitudinal_visits_muac_and_ops.sql
│   └── functions/
│       ├── admin-users/index.ts
│       └── high-risk-alert/index.ts
├── playwright.config.ts
├── tests/e2e/smoke.spec.ts               # Playwright SSR guard, auth, accessibility & PWA tests
└── .github/workflows/ci-cd.yml           # ESLint, tsc --noEmit, Next build & Playwright E2E CI
```

---

## Local Development & Deployment

### 1. Configure Environment Variables
Copy `.env.local.example` to `.env.local`:
```bash
cp .env.local.example .env.local
```
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
NEXT_PUBLIC_ML_API_URL=https://cnit-ml-backend.onrender.com
```

### 2. Install & Run Locally
```bash
npm ci
npm run dev
```

### 3. Verify Quality Checks & E2E Tests
```bash
npm run lint
npx tsc --noEmit
npm run build
npm run test:e2e
```

### 4. Apply Database Migrations & Deploy Edge Functions
Run the migrations in order (`20260610000000_enable_rls.sql`, `20261231000000_startup_rpcs_and_ops.sql`, `20270101000000_longitudinal_visits_muac_and_ops.sql`) in your Supabase SQL Editor, then deploy both Edge Functions via the Supabase CLI:
```bash
npx supabase functions deploy admin-users high-risk-alert
# Optional: enable live Resend alert emails
npx supabase secrets set RESEND_API_KEY=re_your_api_key
```

---

## CI/CD

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) runs `npm ci`, `npm run lint`, `npx tsc --noEmit`, and `npm run build` on every push or pull request targeting `master` or `main`.
