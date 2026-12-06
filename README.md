# POEAGE GROUPS — Business Operating System

Multi-company CRM platform for the Poeage group: website and social-media enquiries become scored, auto-assigned leads that move through a sales pipeline, with role-based panels, tenant isolation and a full audit trail.

> **Status: CRM (phases 1–3), public lead capture, the ERP core (phase 6), plus calendar, notes, idea boards, notifications and lead-platform integrations (JustDial, IndiaMART, custom webhook) are built and tested.** See [Status](#status) for exactly what is built and what is not.

## What works today

| Area | Details |
| --- | --- |
| Auth | Email/password login, short-lived JWT access token, rotating httpOnly refresh cookie with reuse detection, lockout after 5 failures, password reset tokens, password policy |
| Multi-company | 5 Poeage companies seeded; company switcher; every query is scoped to the selected company; org-wide roles (Super Admin, Group Admin) see all |
| RBAC | 11 roles × permissions (`resource:action`) enforced by a global API guard (fails closed). Role grants cannot exceed the granter's own permissions |
| Leads | CRUD, scoring (0–100, rule based), duplicate detection (email / phone), CSV import (5,000 rows) and export (formula-injection safe), assignment, opt-out, convert to customer (+ optional deal), activity timeline and follow-up reminders |
| Public enquiries | Hosted form at `/enquiry/<company key>?source=instagram` for website buttons and social bio links; consent required; honeypot; rate limited; auto-assigned to the least-loaded Sales Executive; repeat enquiries append to the existing lead |
| Customers | CRUD, contacts, deal history, activities, CSV export |
| Pipeline | Kanban with drag and drop, custom stages, lost reasons, Decimal money, multiple pipelines |
| Targets & dashboards | Revenue / deals-won targets with progress computed from won deals; company dashboard and consolidated group dashboard, all from real records |
| Admin | Companies (create / suspend), team and roles, audit log |
| Products & inventory | Catalogue (products/services, categories, HSN, per-product GST rate), stock movements ledger, manual adjustments with reasons, low-stock alerts, stock value at cost |
| Purchasing | Suppliers; purchase orders: draft → approve & order → receive (adds stock, updates cost price) → cancel |
| Quotations | Line items with discount and GST, approval workflow (draft → pending approval → approved → sent → accepted), reject / edit / resubmit, convert to invoice (once) |
| GST invoices | Gapless numbers per company and year (`INV-2026-0001`, assigned on issue), CGST+SGST vs IGST from configured state codes (never assumed), stock deducted on issue and restored on void, print / save as PDF from the browser |
| Payments & finance | Partial and full payments with overpayment protection, payment reversal, overdue flags, receivables ageing, expenses (paid / unpaid), cash-flow by month, GST collected, CSV exports |
| Integrations | Plug-and-play lead sources: connect JustDial, IndiaMART or a custom webhook, copy the generated URL/key once, and leads flow into the CRM (scored, deduplicated, auto-assigned). Test-lead button, pause/resume, key regeneration, per-source activity log |
| Notifications | In-app bell (refreshes every 30 s) and inbox for every role: new/assigned leads, repeat enquiries, quotation approvals, payments, low stock, won deals, calendar invites, reminders, overdue invoices, failed imports. Each person only sees their own |
| Calendar | Month view of company events (private, invite-only or company-shared) merged with your CRM follow-ups and, for finance roles, invoice due dates; invitations and 15-minute reminders |
| Notes | Colour-coded private notes with tags, pinning and search; optionally shared with the company |
| Idea boards | Empty kanban boards (Ideas → Exploring → In progress → Done, columns editable) with cards, drag and drop and votes |
| UI | React 19 + Tailwind, navy/blue theme, responsive, dark mode, global search, breadcrumbs |

## Status

Phases from the project brief:

| # | Phase | State |
| --- | --- | --- |
| 1 | Architecture, database, authentication | ✅ Done |
| 2 | Companies, users, RBAC | ✅ Done |
| 3 | CRM, leads, customers, pipeline | ✅ Done |
| 4 | AI assistant and lead generation | ⚠️ Lead capture, scoring and auto-assignment done. **AI assistant (Ollama) not started** |
| 5 | Marketing, social integrations, email | ⏳ Not started |
| 6 | ERP: finance, quotations, invoices, inventory | ✅ Core done (no bank reconciliation, credit notes, multi-warehouse or server-side PDF yet) |
| 7 | HR, payroll, attendance, projects | ⏳ Not started |
| 8 | Support, notifications, automation engine (BullMQ) | ⏳ Not started |
| 9 | Analytics, reports, PDF export | ⏳ Partial (dashboards + CSV only) |
| 10 | Security audit, production hardening | ⏳ Not started |

Not built yet, so not present in the UI: AI assistant, Ollama model management, social publishing / WhatsApp / Gmail integrations, email and SMS notifications (in-app only), HR and payroll, projects and tasks, support desk, automation builder, notifications, subscriptions, Redis/BullMQ. Password-reset emails are not sent (no SMTP yet): outside production the reset token is written to the API log.

### Decisions where the brief conflicted

- The brief lists both **Firebase** and **PostgreSQL + Prisma**. Prisma does not support Firebase, and the data model is relational, so **PostgreSQL** is used.
- "Fully free" applies to the software and open-source models. Hosting, WhatsApp Business API messaging and some social APIs have their own costs and approval processes.
- The "50,000" sales goal is modelled as a configurable **target** (revenue in ₹ or deals won) per company and period. Create it under *Sales targets*.

## Local development

Requirements: Node 22+ (tested on 26). No Docker needed for development: a bundled PostgreSQL starts via `npm run db:dev`.

```bash
# 1. database (leave running)
cd backend && npm install && cp .env.example .env
npm run db:dev                      # PostgreSQL on localhost:5433

# 2. schema + seed (second terminal, in backend/)
npm run db:deploy                   # applies prisma/migrations
npm run db:seed                     # roles, 5 companies and the first Super Admin (no sample data)

# 3. API (http://localhost:4000/api, Swagger at /api/docs)
npm run dev

# 4. web app (third terminal)
cd ../frontend && npm install && npm run dev   # http://localhost:5173
```

Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `backend/.env` (default `admin@poeage.example` / `ChangeMe#12345`; change it after first sign-in). The database starts empty: create users under *Team & roles* and leads via the enquiry links, manual entry or CSV import.

Try the public form: *Company settings → Enquiry links*, open the Instagram link in a private window and submit. The lead appears under *Leads* with source `instagram`, a score and an owner.

## Lead platform integrations (JustDial and others)

Open **Integrations**, choose a platform and press *Connect*. You get a unique **Webhook URL** and **secret key**, shown once (only a hash is stored; *New key* replaces it). Give the URL to the platform:

- **JustDial** pushes leads to a URL you give them (ask your JustDial account manager / support to enable lead push; availability depends on your plan). Fields understood: `leadid, prefix, name, mobile, phone, email, city, area, brancharea, pincode, category, company, date, time, leadtype, dncmobile`. GET and POST are both accepted and the reply is `RECEIVED`.
- **IndiaMART** push payloads (`UNIQUE_QUERY_ID, SENDER_NAME, SENDER_MOBILE, QUERY_PRODUCT_NAME…`) are understood. If your account has no push/webhook setting, relay leads with Zapier or Make into a *Custom webhook*.
- **Custom webhook**: POST JSON or form fields such as `{"name","phone","email","city","message"}`; arrays of leads are accepted.

Behaviour: each lead needs a phone or an email; the same platform lead id is ignored if replayed; the same phone/email is merged into the existing lead as a timeline note; new leads get the platform as source, a score, the least-loaded Sales Executive as owner, and notify the owner and every user with *view all leads*. Failures are logged under *Activity* and notify administrators. Leads are never created across companies: the URL identifies exactly one company.

I could not test against a live JustDial or IndiaMART account (no credentials or access), so the field mapping follows their documented push formats; use **Send test lead** and the Activity log to verify with your real account. For outside platforms to reach the CRM it must be deployed on a public HTTPS address; set `PUBLIC_API_URL` on the API so the screen shows the full public URL.

## GST and finance notes

- Set the **GST state code** under *Company settings* and on each customer (or enter the customer's GSTIN; its first two digits are used). With both known, same state → CGST + SGST, different state → IGST. If either is missing the invoice shows a single GST amount and a reminder; the split is never guessed.
- GST rates are set per product and can be overridden per line. Nothing defaults to a tax rate other than 0%.
- Invoice numbers are assigned when an invoice is **issued**, so discarded drafts leave no gaps. Issued invoices cannot be edited; void them (only when unpaid) or remove the payments first.
- "Print / PDF" uses the browser's print dialog (*Save as PDF*). Server-side PDF generation is not built.
- Roles: **Finance Manager** runs invoices, payments, expenses, purchasing and the catalogue; **Sales Manager** approves quotations and converts them; **Sales Executive** drafts quotations (own only) and reads products and invoices.

## Firebase

The web app initialises the Firebase JS SDK (project `marketos-c0177`) from `VITE_FIREBASE_*` variables in `frontend/.env` (template: `frontend/.env.example`; leave them empty to disable Firebase). Currently it is used for **Google Analytics only**: anonymised page views and an `enquiry_submitted` event (source channel only; record ids, enquiry keys and personal data are never sent). Firebase is **not** the database or login system: data stays in PostgreSQL, and authentication is the app's own. Firestore, Firebase Auth or Cloud Messaging would be separate additions.

## Tests

```bash
cd backend && npm test      # 88 API/integration tests on a throwaway PostgreSQL
cd frontend && npm test     # 16 component and unit tests
```

Backend tests cover the ERP (GST maths and CGST/SGST/IGST split, decimal rounding, gapless numbering, stock deduction and rollback on shortage, payments and overpayment, quotation approval and one-time conversion, purchase receiving, finance figures, cross-company isolation) as well as authentication (rotation, reuse detection, lockout, suspension), permission enforcement, tenant isolation (cross-company reads, writes and references), lead rules (duplicates, import/export, conversion), public enquiries, decimal-safe deal totals and dashboard figures.

## Architecture

```
backend/   NestJS 11 · Prisma 6 · PostgreSQL
  prisma/schema.prisma     data model + migrations/
  src/common/              access guard (auth + company + permissions), audit, env, permission matrix
  src/<module>/            auth, companies, users, leads, customers, pipelines, deals, activities, targets, dashboard, audit, public
frontend/  React 19 · Vite · Tailwind 4 · TanStack Query · React Hook Form + Zod · Recharts
```

How access control works: every request carries a bearer token and an `X-Company-Id` header. `AccessGuard` verifies the token, confirms the user is active, loads the user's roles for that company (plus org-wide roles), and checks the route's `@Perms(...)`. A route without an access policy is rejected. Services additionally filter every query by `companyId`, and validate that referenced records (assignee, customer, stage) belong to the same company.

Money is stored as `Decimal(14,2)` and returned as strings; nothing uses floating-point arithmetic for amounts.

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (Docker Compose, HTTPS, backups, restore).
