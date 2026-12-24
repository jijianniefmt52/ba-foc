# MyFOC – BA Monthly FOC Portal
## Architecture & Feasibility Assessment (Phase 0)

> **Update, 24 Dec 2026: the hosting decision has changed.** Cloudflare is not used. The site is
> hosted free on **GitHub Pages** and calls one Power Automate flow, which runs the Office Script
> "MyFOC" in the workbook. There is no admin web portal; MIS works directly in Excel. The current
> design is in `README.md` and `POWER-AUTOMATE-SETUP.md`. The sections below about Workers, KV
> and Cloudflare Access are kept for history only.

Status: Draft for decision · Prepared 24 Dec 2026
Source workbook reviewed: `MT Data/BA FOC/BA FOC Request.xlsx` (OneDrive for Business)

> Confidentiality note: this document refers to the internal tolerance as **T** and the
> internal maximum as **Allowance + T**. The real value lives only in the `FOC_Settings`
> table and in server-side configuration. Do not commit the real value to GitHub.

---

## 1. Technical feasibility assessment

### 1.1 What exists today

| Sheet | Excel table | Columns | Rows | Findings |
|---|---|---|---|---|
| Product Master | `ProductMaster` | SKU Code, Product Name, Brand, RRP, Active | 1,898 | SKUs unique. RRP 5–300, all numeric. All `Active = Yes`. Brands: Forever52 (1,094), Character (804). **No Barcode column.** |
| FOCRequest | `tblRequests` | Request ID, Submitted At, Request Month, Mobile Number, BA Name, Store, Type, SKU Code, Product Name, Brand, Retailer, RRP | 0 | One row per product line, no header row per request, no Quantity column. |
| BAs | `Table2` | Mobile Number, PIN, BA Name, Store, Active, Retailer | 0 | **PIN stored in plain text.** No BA ID, no individual allowance. |

### 1.2 Verdict

**Feasible at near-zero running cost, with one change to the original brief.**

The brief proposes Power Automate as the API layer between the web app and Excel.
That path has two problems:

1. **Licensing.** The *"When an HTTP request is received"* trigger is a **Premium**
   connector. Microsoft 365 business plans include only Standard connectors.
   A web app calling flows over HTTP needs at least one Power Automate Premium licence
   (about USD 15 per user per month) for the flow owner. Microsoft's licence terms also
   discourage using one licensed account to serve many unlicensed users. Check the current
   price and terms with the Microsoft licensing partner before buying.
2. **Speed and reliability.** Each flow run takes about 2–10 seconds, runs count against
   daily Power Platform request limits, and gives poor control over concurrency. That
   suits back-office jobs. It does not suit basket validation every time a BA taps "+".

**Recommended:** the secure backend (a Cloudflare Worker) reads and writes the Excel
tables directly through the **Microsoft Graph Excel API**. This is included in Microsoft 365
at no extra cost. It needs one free Entra ID (Azure AD) app registration, approved by
the tenant administrator.

**Power Automate stays in the design** for the scheduled back-office flows. These use the
Standard *Excel Online (Business)* connector, which needs no Premium licence:
- reminders for pending submissions
- data-integrity checks
- consolidation and reporting snapshots

### 1.3 Pre-implementation checks (owner: IT / M365 admin)

| # | Check | Why |
|---|---|---|
| 1 | Tenant admin can register an Entra ID app and grant **`Sites.Selected`** (application) consent | Least-privilege Graph access to only the FOC site. Without consent, fall back to the Power Automate Premium option below. |
| 2 | Move the workbook from a personal OneDrive into a **SharePoint team site** (for example *MIS-FOC*) | A personal OneDrive is deleted when its owner leaves the company. It is also harder to permission. |
| 3 | Confirm which M365 plan is used (Business Basic / Standard / E3) | Confirms that Standard Excel connectors are available to Power Automate. |
| 4 | Decide admin sign-in: Microsoft account through Cloudflare Access (free up to 50 users) or a separate admin PIN | See §7. |

---

## 2. System architecture

```
 BA smartphone / MIS laptop
        │  HTTPS (single origin: myfoc.<company-domain>)
        ▼
┌──────────────────────────────────────────────────────────────┐
│ Cloudflare Worker  "myfoc"  (free plan)                      │
│  • Serves the React SPA (static assets)                      │
│  • /api/*  → secure API (auth, catalogue, validate, submit)  │
│  • Holds secrets: Graph client secret, PIN pepper,           │
│    session key (Worker Secrets, never in Git)                │
│                                                              │
│  ┌───────────────────────┐   ┌──────────────────────────────┐│
│  │ Durable Object        │   │ KV / Cache API               ││
│  │ "SubmissionCoordinator"│  │  • product catalogue cache   ││
│  │  • serialises writes  │   │    (10 min TTL + admin purge)││
│  │  • request-ID sequence│   │  • settings cache            ││
│  │  • idempotency journal│   └──────────────────────────────┘│
│  │  • login rate limits  │                                   │
│  │  • session revocation │                                   │
│  └───────────────────────┘                                   │
└──────────────┬───────────────────────────────────────────────┘
               │ Microsoft Graph (app-only OAuth, Sites.Selected)
               ▼
┌──────────────────────────────────────────────────────────────┐
│ SharePoint site "MIS-FOC" → BA FOC Request.xlsx               │
│  ProductMaster · BA_Master · FOC_Requests · tblRequests       │
│  FOC_Settings · Submission_Periods · Audit_Log · Admin_Users  │
└──────────────▲───────────────────────────────────────────────┘
               │ Excel Online (Business) – Standard connector
┌──────────────┴───────────────────────────────────────────────┐
│ Power Automate (scheduled, no Premium)                        │
│  F07 Pending reminders · F08 Report snapshots ·               │
│  F09 Integrity monitor · F10 Period open/close helper         │
└──────────────────────────────────────────────────────────────┘
               │
               ▼  Power Query / Power BI (read-only on the same tables)
```

Key principles:
- **The browser is never trusted.** Prices, allowance, BA identity and validation status
  are always computed server-side from Excel data.
- **The tolerance never leaves the Worker.** API responses carry only a status code and a
  BA-facing message.
- **Excel is the system of record.** The Durable Object holds only operational state:
  sequences, idempotency keys and rate-limit counters.

---

## 3. Technology choices

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite | As specified. Small bundle, fast on mobile data. |
| Styling / icons | Tailwind CSS, Lucide | As specified |
| Client state | Zustand (basket), TanStack Query (server data) | Basket survives navigation. Caching and retries are built in. |
| Lists | `@tanstack/react-virtual` | Smooth scrolling through 2,000+ SKUs |
| Barcode scan | Native `BarcodeDetector`, with `@zxing/browser` fallback (lazy-loaded) | Optional. Loaded only when the scanner is opened. |
| Backend | Cloudflare Worker (TypeScript) with the Hono router | Free tier: 100k requests/day. Serves the SPA and API from one origin, so no CORS or third-party cookie problems. |
| Coordination | Durable Object (SQLite storage, free tier) | A single writer, so Excel is never written concurrently |
| Validation | Zod schemas shared by web and worker | One definition of every payload |
| Money | Integer **fils** (AED × 100) everywhere | No floating-point errors: 149.99 → 14999 |
| Tests | Vitest (rules, API), Playwright (critical BA flows) | Run in GitHub Actions |
| CI/CD | GitHub Actions → `wrangler deploy` (dev and prod environments) | Free for private repositories within monthly minutes |

Prerequisites on the developer PC: **Node.js 20 LTS** and **Git**. Neither is installed
on this machine today.
Keep the repository **outside OneDrive** (for example `C:\dev\myfoc`). Syncing
`node_modules` through OneDrive is slow and causes file-lock errors.

---

## 4. Excel database design (based on the existing workbook)

The existing tables are kept and extended. Column order does not matter because the
Worker maps columns **by header name**. Renaming a header, however, breaks the mapping.

### 4.1 `ProductMaster` (existing, extended)

| Column | Type | Change |
|---|---|---|
| SKU Code | Text, unique | existing |
| Product Name | Text | existing |
| Brand | Text | existing |
| RRP | Decimal (AED) | existing |
| Active | Yes/No | existing |
| **Barcode** | Text (preserve leading zeros) | **new, optional**. Fill it from the EAN in *Product Master.xlsx → SKU Master*. Barcode search activates automatically when filled. |

### 4.2 `BA_Master` (rename of `Table2`)

| Column | Type | Change |
|---|---|---|
| **BA ID** | Text, unique (BA0001…) | new |
| Mobile Number | Text, normalised `9715XXXXXXXX` | existing. Normalised on import. |
| ~~PIN~~ → **PIN Hash** | Text `pbkdf2$100000$<salt>$<hash>` | **replaced**. See the migration in §7.3. |
| BA Name | Text | existing |
| Retailer | Text | existing |
| Store | Text | existing |
| Active | Yes/No | existing |
| **Monthly Allowance** | Decimal, blank = default | new, optional |
| **Failed Logins** / **Locked Until** | Number / DateTime | new. Mirrored from the Durable Object for admin visibility. |

### 4.3 `FOC_Requests` (new header table, one row per request)

Columns as specified in the brief: Request ID, Reporting Month, Reporting Year,
Submission Date, Submission Time, BA ID, BA Name, Mobile Number, Retailer, Store,
Official FOC Allowance, Total Selected Quantity, Total RRP, Unused Allowance,
Excess Amount, Verification Status, Request Status, BA Remarks, MIS Remarks,
Verified By, Verified Date, Last Updated. Also **Commit State** (Pending / Committed / Failed)
and **Line Count**, which support reconciliation.

### 4.4 `tblRequests` (existing, kept as the detail-line table)

All 12 existing columns are kept so that current reports keep working:
- **Submitted At**, **Request Month** and **RRP** keep their meaning (RRP = unit RRP).
- **Type** = `FOC`.

New columns are appended: **Line ID**, **BA ID**, **Barcode**, **Quantity**,
**Line Total RRP**, **Reporting Year**.
The rule `Line Total RRP = RRP × Quantity` is enforced by the Worker. A calculated column
in Excel shows the same value for a visual check.

### 4.5 `FOC_Settings` (new, admin-only, key/value)

| Setting | Example | Notes |
|---|---|---|
| Official Monthly Allowance | 150 | Shown to BAs |
| Internal Tolerance | *T* | **Never sent to the browser** |
| Currency | AED | |
| Allow Duplicate Monthly Requests | No | |
| Allow Multiple Units Per SKU | Yes | |
| Max Units Per SKU | 3 | |
| Verification Mode | Manual / ReportingOnly | Controls whether "Requires Verification" requests need approval before fulfilment |
| Carry Forward Unused Allowance | No | |
| Display Internal Tolerance | No | Locked to No in code. Kept only for documentation. |

The maximum internal limit is **not stored**. It is always computed as
`Allowance + Internal Tolerance`, so the stored values can never conflict.

### 4.6 `Submission_Periods`, `Audit_Log`, `Admin_Users` (new)

Columns as specified in the brief.
`Admin_Users` columns: Email, Name, Role (MIS Admin / MIS Viewer), Active.

### 4.7 Relationships

```
BA_Master.BA ID ──1───*── FOC_Requests.BA ID
FOC_Requests.Request ID ──1───*── tblRequests.Request ID
ProductMaster.SKU Code ──1───*── tblRequests.SKU Code   (values snapshotted at submission)
Submission_Periods.(Month,Year) ──1───*── FOC_Requests.(Reporting Month, Reporting Year)
```

These keys load directly into a Power Query / Power BI star schema.
Fact table: `tblRequests`. Dimensions: products, BAs and periods.

---

## 5. Power Automate workflow architecture

| Flow | Brief's role | Implementation in recommended design |
|---|---|---|
| 01 BA Master sync | Auth data | **Worker** reads `BA_Master` via Graph (5-minute cache). No flow needed. |
| 02 Product retrieval | Catalogue | **Worker** reads `ProductMaster` (10-minute cache, purged on admin save). |
| 03 Basket validation | Validation | **Worker**, in memory. Zero Excel calls per basket change. |
| 04 Final submission | Write | **Worker + Durable Object**: serialised, idempotent, with a pending/committed protocol (§10). |
| 05 History | Read | **Worker**, filtered by the session's BA ID only |
| 06 MIS verification | Admin action | **Worker** admin API. Every action is written to `Audit_Log`. |
| 07 Monthly monitoring | Reminders | **Power Automate** (scheduled, Standard). Lists active BAs with no request. Sends the summary to MIS through Outlook or Teams. |
| 08 Reporting | Consolidation | Excel PivotTables and Power Query on the tables, plus Worker CSV/XLSX exports. Optional flow emails a monthly snapshot. |
| 09 Integrity monitor | Checks | **Power Automate** daily, plus a Worker cron every 15 minutes. Checks duplicate IDs, duplicate monthly requests, header ≠ sum of lines, stuck `Pending` rows and invalid SKUs. Alerts MIS. |

**Fallback if Graph consent is refused:** flows 01–06 become HTTP-triggered flows, called
only by the Worker with a shared-secret header. This needs one Power Automate Premium
licence for the flow owner. The tolerance logic still stays in the Worker. Expect
2–10 second submissions.

---

## 6. API specification (summary)

All routes are under `/api`, return JSON, and validate request bodies with Zod.
Authentication uses an `HttpOnly; Secure; SameSite=Strict` session cookie.
Every state-changing call must send the header `X-MyFOC: 1` and come from a same-site `Origin`.

| Method | Route | Role | Purpose / notes |
|---|---|---|---|
| POST | `/auth/login` | public | `{mobile, pin}` → sets cookie, returns `{ba:{name,retailer,store}}`. Rate-limited per mobile number and per IP. |
| POST | `/auth/logout` | BA/Admin | Revokes the session server-side |
| GET | `/me` | BA | Profile, current period, official allowance, deadline, this month's request (if any) |
| GET | `/products?v=` | BA | Full active catalogue, compact (≈90 KB gzip for 2k SKUs). Searched on the device, so there is no Excel call per keystroke. |
| POST | `/basket/validate` | BA | `{lines:[{sku,qty}]}` → `{status, message, totals:{qty, rrp, remaining}, lineErrors[]}`. Debounced 400 ms. |
| POST | `/requests` | BA | `{lines, remarks, idempotencyKey}` → `{requestId, status, totals}`. Revalidates everything. |
| GET | `/requests` | BA | The caller's own history only |
| GET | `/requests/:id` | BA | Returns 404 unless the request belongs to the caller's BA ID. This prevents access by changing the request ID. |
| GET | `/admin/dashboard?month&year&retailer&store&brand&status` | Admin | KPIs and the submission-status grid |
| GET | `/admin/requests?…` | Admin | Filterable list |
| POST | `/admin/requests/:id/verify` | Admin | `{action: approve\|reject\|return, remarks}` |
| POST | `/admin/requests/:id/reopen` | Admin | Allows the BA to resubmit |
| CRUD | `/admin/bas`, `/admin/bas/:id/reset-pin` | Admin | Shows the new PIN once, then stores the hash |
| CRUD | `/admin/products`, `/admin/products/sync` | Admin | |
| GET/PUT | `/admin/settings`, `/admin/periods` | Admin | |
| GET | `/admin/reports/:type.xlsx` | Admin | `ba`, `pending`, `sku`, `retailer`, `store`, `brand`, `verification` |
| GET | `/admin/audit` | Admin | |

**BA-facing validation statuses.** These are the only values the browser ever sees:

| status | Submit | Message |
|---|---|---|
| `EMPTY` | disabled | "Please select at least one product." |
| `BELOW` | enabled | "You have AED {remaining} of unused FOC allowance. You may continue or submit your request." |
| `READY` | enabled | "Your FOC request is ready to submit." |
| `OVER_REVIEW` | enabled | "Your selected products exceed your monthly FOC allowance. Please review your selection before submitting." |
| `OVER_BLOCK` | disabled | "Your FOC allowance has been exceeded. Please remove one or more products to continue." |
| `UNAVAILABLE` | disabled | Period closed, already submitted, inactive product, or service unavailable |

Internal statuses written to Excel: Empty Request, Below Allowance, Accepted,
Requires Verification, Exceeds Limit (logged only, never saved as a request).

---

## 7. Authentication & security design

### 7.1 BA authentication
- **Mobile number normalisation.** `050 123 4567`, `+971501234567`, `00971…` and
  `501234567` all become `971501234567`. Only UAE mobile prefixes (50/52/54/55/56/58) are accepted.
- **PIN hashing.** PBKDF2-SHA256, 100,000 iterations (the WebCrypto maximum on Workers),
  16-byte random salt per BA, plus a **server-side pepper**: the PIN is HMAC'd with a secret
  stored only as a Worker Secret.
  - Why the pepper matters: a 4–6 digit PIN can be brute-forced from a hash alone.
    If the workbook leaks, the pepper keeps the hashes useless.
  - Recommend **6-digit PINs**.
- **Lockout.** 5 failures → 15-minute lock per mobile number. 20 failures per IP per hour → IP
  block. Both are tracked in the Durable Object.
- **Generic error.** "Mobile number or PIN is incorrect." The same message appears for an
  unknown number, an inactive account or a wrong PIN.
- **Sessions.** Random 256-bit ID in the cookie, stored server-side. 8-hour absolute and
  2-hour idle expiry. Logout and admin deactivation revoke it.

### 7.2 Admin authentication (decided: login ID + password in Excel)
- Admins sign in on a separate `/admin/login` page with a **Login ID and password**.
- Credentials are kept in the Excel table `Admin_Users`:
  Login ID, Password Hash, Name, Role (MIS Admin / MIS Viewer), Active.
- Passwords use the same peppered PBKDF2 hashing as BA PINs. Minimum length: 10 characters.
- Lockout: 5 failures → 15 minutes.
- Admin sessions are shorter: 2 hours absolute, 30 minutes idle.
- The first admin is created with a one-time setup command. Admins can then add or reset other admins in the portal.
- No paid service and no Cloudflare Access is used.

### 7.3 PIN migration (existing `PIN` column)
A one-time admin tool (`/admin/bas/migrate-pins`, or a local script) does the following:
1. Reads each plain PIN.
2. Writes the `PIN Hash`.
3. Clears the `PIN` cell.
4. Logs the count, never the values, to `Audit_Log`.

After migration, delete the `PIN` column and the old file versions in SharePoint version
history. Version history still holds the plain PINs.

### 7.4 Protecting the confidential tolerance
- The value exists only in `FOC_Settings` (Excel, admin-restricted) and in Worker memory.
- It is never written to JS bundles, Vite env variables, the Git repository, local storage
  or API payloads. The validation response contains no limit fields.
- **Honest limitation.** A BA who adds and removes items repeatedly can still infer roughly
  where the block starts. Mitigations:
  - rate-limit `/basket/validate` to 60 calls per 10 minutes per BA
  - log unusual probing in `Audit_Log`
  - accept the residual risk, because the tolerance is small

### 7.5 Other controls
- HTTPS only, with HSTS.
- Strict CSP (`script-src 'self'`).
- Same origin, so no CORS is enabled.
- CSRF protection from the SameSite=Strict cookie, the custom header and the Origin check.
- Remarks are trimmed to 300 characters and control characters are stripped.
- **Spreadsheet formula injection is neutralised.** A value starting with `= + - @ \t \r`
  gets a leading `'` before it is written to Excel.
- Graph credentials use a client certificate or secret stored in Worker Secrets, rotated every 12 months.
- The workbook is shared only with MIS staff. The Entra ID app has write access to that one site only.
- **Excel lock-down.** Protect the `FOC_Settings` sheet. Restrict editing of the `PIN Hash`
  and request tables to MIS.
- `Audit_Log` never stores PINs, hashes or session IDs.

---

## 8. UI/UX wireframes (mobile, 390 px)

```
 LOGIN                         DASHBOARD                      PRODUCTS
┌─────────────────────┐       ┌─────────────────────┐        ┌─────────────────────┐
│      [ LOGO ]        │       │ Good morning, Aisha │        │ 🔍 Search SKU, name… │
│   MyFOC              │       │ Retailer · Store     │        │ [All brands ▾] [📷]  │
│   BA Monthly FOC     │       │┌───────────────────┐│        │─────────────────────│
│                      │       ││ January 2027       ││        │ Bronzer - BNZ001     │
│ Mobile number        │       ││ Allowance AED 150  ││        │ BNZ001 · Character   │
│ [ 05X XXX XXXX     ] │       ││ Deadline 10 Jan    ││        │ AED 55.00     [ + ]  │
│ PIN                  │       ││ Status: Not started││        │─────────────────────│
│ [ ••••••       👁 ]  │       │└───────────────────┘│        │ Two Way Cake - A001  │
│ [      Log in      ] │       │ [Select My FOC Products]      │ A001 · Forever52     │
│                      │       │ Previous submissions ›│       │ AED 55.00   [−] 1 [+]│
│ Need help? Contact   │       │                      │        │ … virtualised list … │
│ MIS administrator    │       │                      │        │▓▓ AED 110 / 150 ▓▓▓  │
└─────────────────────┘       │ 🏠  🛍  🧺  🕘  👤   │        │ 2 items  [View basket]│
                               └─────────────────────┘        └─────────────────────┘
 BASKET (My FOC)               REVIEW                         CONFIRMATION
┌─────────────────────┐       ┌─────────────────────┐        ┌─────────────────────┐
│ My FOC basket        │       │ Review request       │        │        ✓            │
│ BNZ001  Bronzer      │       │ Aisha · Retailer     │        │ Request submitted    │
│ AED 55 × [−]1[+] 55  │ 🗑    │ Store · Jan 2027     │        │ FOC-202701-000123    │
│ A001  Two Way Cake   │       │ 2 products  AED 110  │        │ 24 Dec 2026, 10:42   │
│ AED 55 × [−]1[+] 55  │ 🗑    │ Allowance   AED 150  │        │ 2 items · AED 110.00 │
│─────────────────────│       │ ℹ AED 40 unused…     │        │ Status: Submitted    │
│ Progress ▓▓▓▓▓░ 73% │       │ Remarks (optional)   │        │ [View request]       │
│ ℹ AED 40 unused —    │       │ [                  ] │        │ [Back to dashboard]  │
│ you may continue.    │       │ [Edit] [Submit FOC]  │        │                      │
│▬ AED 110.00 [Review]▬│       │  → confirm dialog    │        │                      │
└─────────────────────┘       └─────────────────────┘        └─────────────────────┘
```

**Admin (desktop).** A sidebar with Dashboard · Submissions · Verification · BAs · Products ·
Periods · Settings · Reports · Audit.
The dashboard shows the KPI cards from the brief and a status grid per BA. Status colours:
green Accepted, amber Verification, blue Below, grey Not submitted, red Rejected.

**Design tokens.** Primary #881337 · Secondary #BE6478 · Background #FAF7F8 ·
Surface #FFFFFF · Text #1F2937.
- Minimum touch target 44 px.
- Base font 16 px.
- Animations respect `prefers-reduced-motion`.
- The progress bar is capped visually at 100% of the official allowance and never shows
  the hidden zone.

---

## 9. Hosting & licensing cost assessment

| Item | Recommended design | Cost |
|---|---|---|
| Cloudflare Workers (SPA and API), Durable Object, KV | Free plan: 100k requests/day, which is far above need (≈300 BAs × ~50 calls/month) | **USD 0** |
| Microsoft Graph and Entra ID app registration | Included in M365 | **USD 0** |
| SharePoint / OneDrive / Excel Online | Existing M365 | **USD 0** (existing) |
| Power Automate scheduled flows (Standard connectors) | Included in M365 | **USD 0** |
| GitHub private repository and Actions | Free tier | **USD 0** |
| Custom domain (optional, for example `myfoc.<company>.com`) | Use the existing company domain, or a new one | USD 0–15/year |
| Power BI (optional) | Pro is only needed to *share* dashboards | ≈ USD 14/user/month if used |
| **Fallback:** Power Automate Premium (only if Graph consent is refused) | One licence for the flow owner | ≈ USD 15/month |
| Cloudflare Workers Paid (only if limits are ever exceeded) | | USD 5/month |

**Expected running cost: USD 0/month.** Optional: a domain or Power BI Pro.

---

## 10. Excel concurrency & scalability assessment

**Volume.** About 300 BAs × 1 request × ~4 lines × 12 months ≈ 15k detail rows per year.
That is well within Excel limits (performance degrades past ~100k rows in a table).
Archive each year into `BA FOC Request – Archive 2027.xlsx`.

**Risks with Excel as a database, and how each is handled:**

| Risk | Mitigation |
|---|---|
| Concurrent writes corrupt order or collide | All writes go through **one Durable Object**, a single-threaded queue. 300 BAs submitting in the same minute takes about 1–2 s each, which is acceptable. |
| No transactions | **Pending/committed protocol:** (1) journal the request in the DO with an idempotency key; (2) append the header with `Commit State = Pending`; (3) append **all** detail lines in one Graph `rows/add` call; (4) update the header to `Committed`. Retries with the same key resume from the last completed step. A cron job reconciles `Pending` rows older than 10 minutes: it completes or marks `Failed`, then alerts MIS. Success is shown to the BA **only after step 4**. |
| Graph throttling (429) or workbook busy (409/503) | Exponential backoff with `Retry-After`. Persistent workbook session. Reads are served from cache, so typical Excel calls are about 3 per submission and 0 per basket change. |
| Humans editing the workbook during writes | Column mapping by header name. A "Do not sort or insert columns in the request tables" banner row in Excel. Admins use the portal for edits. |
| Product price changed after a BA added a product | The final submission re-prices from fresh data. If a price changed, the BA sees "Prices updated — please review" and must confirm again. |
| Duplicate monthly request | Checked inside the DO (serialised) against the journal and Excel, so two simultaneous taps cannot both succeed |
| Outgrowing Excel later | The data access sits behind a `Repository` interface. Moving to Cloudflare D1 or Dataverse later replaces one module, and Excel can stay as the reporting export. |

---

## 11. Development phases

| Phase | Scope | Exit criteria |
|---|---|---|
| **0. Setup** (this doc) | Decisions. Install Node and Git. Create the GitHub repository. Register the Entra ID app. Move the workbook to SharePoint. Add the new tables. | Worker can read `ProductMaster` via Graph in dev |
| **1. Foundation** | Excel templates (sample data), PIN migration tool, login/logout/sessions, product catalogue API with cache, BA dashboard | A BA can log in and see the dashboard and catalogue |
| **2. FOC selection** | Search, filters, scanner, basket, quantity rules, confidential validation, review, idempotent submission, confirmation, history | All 9 validation examples pass end-to-end. No final submission above Allowance + T, even when frontend checks are bypassed with direct API calls. |
| **3. MIS management** | Admin dashboard, verification workflow, periods, BA and product management, 7 reports with XLSX export, audit log, PA flows 07/09 | MIS can run a full month cycle in the dev environment |
| **4. Production readiness** | Security hardening, CSP, load test (300 concurrent submissions), Playwright suite, error recovery drills, user guides, prod deploy | Test report signed off |

---

## 12. Risks & recommendations

| # | Risk | Impact | Recommendation |
|---|---|---|---|
| 1 | IT will not grant Graph `Sites.Selected` consent | Blocks the recommended design | Raise early. Fallback: Power Automate Premium (≈ USD 15/month). |
| 2 | Workbook in a personal OneDrive | Data loss when the owner leaves | Move it to a SharePoint team site before go-live |
| 3 | Plain PINs in `Table2` and in version history | Credential exposure | Migrate to hashes (§7.3). Purge old versions. Issue new 6-digit PINs at launch. |
| 4 | No Barcode in `ProductMaster` | Scanner and barcode search unusable | Add a `Barcode` column filled by XLOOKUP from the SKU Master EAN |
| 5 | Manual edits break table structure | API errors | Header-name mapping, sheet protection, integrity monitor |
| 6 | Tolerance inferred by probing | Rule becomes known | Rate limiting and audit logging. Accept the small residual risk. |
| 7 | BA shares a PIN with a colleague | Wrong submissions | Lockout, audit trail with IP and device, admin PIN reset |
| 8 | Poor mobile network in malls | Failed submissions | Basket kept in session storage (product codes only, no personal data). Idempotent retry. Clear "not submitted" messaging. |
| 9 | Node and Git missing on the developer PC | Cannot build | Install Node 20 LTS and Git. Keep the repository outside OneDrive. |
| 10 | Excel performance as rows grow | Slow admin reports | Yearly archive. Admin reports built from cached snapshots. |

---

### Decisions taken (24 Dec 2026)
1. **Backend:** Power Automate Premium HTTP-triggered flows, called only by the Worker
   (§5 fallback). The company **already holds a Power Automate Premium licence**, so there
   is no new cost. Cloudflare stays on the **free plan only (USD 0)**.
   **Total additional running cost: USD 0/month.**
2. **Admin sign-in:** login ID + password in the Excel `Admin_Users` table (§7.2).
   No Cloudflare Access.
3. **Tables:** existing tables extended as in §4, PINs migrated to hashes.
   The live workbook stays untouched until go-live.
4. **Code location:** the `MT Data/BA FOC` OneDrive folder. Exclude `node_modules` from sync if it causes slowness.

Still open: the expected number of BAs, retailers and stores, and the monthly submission
window (for example the 1st–10th).
