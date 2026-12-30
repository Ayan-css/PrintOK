# PrintOk

Hardware-free printing for stationery shops. A customer scans the shop's QR code,
uploads a document on their phone, pays, and the shop's existing Windows PC prints
it automatically through a background agent. No new hardware, no counter queue.

**Status:** core pipeline built and deployed; not yet launched.

> **A document has now physically printed through this system**, on real
> hardware. That retires the project's largest unknown. The agent path is no
> longer unverified — but it is verified on *two* printers, not a fleet: duplex,
> paper trays and finishing are still untested anywhere, and there is no printer
> compatibility matrix.

---

## Live surfaces

| Surface | URL | Purpose |
|---|---|---|
| Landing | `/` | Public marketing site and shop signup |
| Customer | `/print?printer=<id>` | What a QR scan opens |
| Merchant | `/dashboard` | Live queue, rate card, agent pairing, payouts |
| Admin | `/admin` | Platform operator console |
| API | `api.printok.store` | Backend |

The site answers on `printok.vercel.app` and, because printed QR posters encode
it, also on the older `print-ok-customer-web.vercel.app`. Both are live; new QR
posters use whichever `PUBLIC_WEB_URL` names.

Existing QR posters encode `/?printer=<id>`; the root forwards those to `/print`
before rendering, so printed posters keep working.

---

## Repository layout

| Path | Contents |
|---|---|
| `apps/customer-web` | Static frontend: landing, customer flow, merchant dashboard, admin console |
| `services/api` | Express + Prisma API: jobs, payments, agent protocol, admin |
| `agent/windows-print-agent` | C# .NET 8 agent that runs on the shop PC |
| `packages/shared-types` | Shared TypeScript contracts and state enums |
| `services/realtime` | Deploy config for the API's Durable Objects |
| `services/migrate-to-d1` | One-off Supabase to D1 copy; delete after the cutover |
| `docs` | Deployment guide and PRD status |

---

## How it fits together

```
Customer phone  ──upload & pay──▶  PrintOk API  ──job pushed──▶  Shop PC agent
                              (Cloudflare Worker)                (Windows)
                                       │                              │
                                    D1 + R2                    existing printer
```

Only the agent runs inside the shop, and it makes outbound connections only —
nothing is exposed on the shop's network.

---

## Architecture

### System topology

Everything runs on Cloudflare, except a shop PC that only ever dials out.

```mermaid
flowchart TD
    CUST["Customer phone"]
    OWNER["Shop owner"]
    RZP["Razorpay"]

    subgraph PAGES["Cloudflare Pages — static multi-page site"]
        PRINT["/p/:printerId — upload and pay"]
        DASH["/dashboard — merchant console"]
        NF["404.html — real 404, no SPA fallback"]
    end

    subgraph WORKER["Cloudflare Worker — Express and TypeScript API"]
        API["REST API"]
        WS["PrinterHub Durable Object — /ws/agent"]
        HOOK["POST /api/payments/webhook"]
    end

    subgraph DATA["Cloudflare storage"]
        PG[("D1 via Prisma")]
        S3[("R2 — documents")]
    end

    subgraph SHOP["Shop PC — .NET 8 agent, outbound only"]
        AGENT["Print agent"]
        SPOOL{"Host OS"}
        WINS["WindowsPrinterSpooler"]
        CUPS["CupsPrinterSpooler"]
        PRINTER["Physical printer"]
    end

    CUST -->|"scan QR poster"| PRINT
    OWNER --> DASH

    PRINT -->|"create job"| API
    PRINT -->|"checkout"| RZP
    RZP -->|"payment.captured"| HOOK
    DASH -->|"queue, rates, pairing"| API

    API --> PG
    API --> S3
    HOOK --> PG

    AGENT -->|"poll: 60s, or 3s if push is down"| API
    WS -.->|"JOB_QUEUED push"| AGENT
    AGENT -->|"download by 5-minute link"| API
    AGENT -->|"status and heartbeat"| API

    AGENT --> SPOOL
    SPOOL -->|"Windows"| WINS
    SPOOL -->|"Linux or macOS"| CUPS
    WINS --> PRINTER
    CUPS --> PRINTER
```

### Order lifecycle

Payment state and print state are separate columns with their own guarded
transition tables — a paid job is not a printed job, and neither is ever derived
from the other. Every transition is appended to `JobEvent`.

```mermaid
flowchart TD
    A["Customer uploads document"] --> B["Server extracts page count"]
    B --> C["Price computed from the shop rate card"]
    C --> D["Job created — price and config frozen"]
    D --> E{"Payment route"}

    E -->|"online"| F["Razorpay order created"]
    E -->|"cash at counter"| G["PaymentState PendingCash"]

    F --> H{"Webhook event"}
    H -->|"payment.captured or order.paid"| I["PaymentState Paid"]
    H -->|"payment.failed"| J["PaymentState Failed — never printed"]

    I --> K["PrintState Queued"]
    G -->|"merchant confirms"| K

    K --> L["Agent claims the job"]
    L --> M["PrintState Assigned then Downloading"]
    M --> N{"Spool to printer"}

    N -->|"success"| O["PrintState Printed then Completed"]
    N -->|"hard failure"| P["PrintState Failed"]
    N -->|"ambiguous"| Q["RequiresShopAction — never auto-reprint"]

    O --> R["Document purged, deletion recorded"]
    P --> S{"Merchant decision"}
    Q --> S
    S -->|"decline"| T["Razorpay refund issued"]
    T --> R

    I --> U["Route transfer — the shop share, after fees"]
```

### Agent credential lifecycle

The shop PC never holds the printer shared key. It earns its own revocable,
device-scoped token, and the server stores only that token's SHA-256.

```mermaid
flowchart TD
    A["Merchant signs in to the dashboard"] --> B{"Authorised for this printer?"}
    B -->|"no — another shop printer"| C["404, so ids cannot be probed"]
    B -->|"yes"| D["POST /printers/:id/pairing-code"]

    D --> E["Code: 8 characters, single use, 15 minute TTL"]
    E --> F["Owner types the code into the agent"]
    F --> G["POST /api/agent/pair"]

    G --> H{"Redeem the code"}
    H -->|"unknown, expired or used"| I["401 and a PAIRING_REJECTED audit event"]
    H -->|"valid"| J["Server derives printer and shop from the code"]

    J --> K["Device token issued"]
    K --> L[("Server stores the SHA-256 only")]
    K --> M["Agent stores it — DPAPI on Windows, 0600 file elsewhere"]

    M --> N["Authenticated calls use the x-agent-device-token header"]
    N --> O{"Device still active?"}
    O -->|"revoked or expired"| P["401 immediately"]
    O -->|"active"| Q["Poll jobs, report status, heartbeat"]

    Q --> R{"Does the job belong to this printer?"}
    R -->|"no"| S["404 — cross-shop access blocked"]
    R -->|"yes"| T["Job proceeds"]
```

### Agent config download

The config file carries the printer agent API key, and printer ids are public —
they are on the QR poster. So the download is authorised per click, never by a
standing URL.

```mermaid
flowchart TD
    A["Merchant clicks Download appsettings.json"] --> B["POST /printers/:id/agent-config-token"]
    B --> C{"Merchant session valid?"}
    C -->|"no"| D["401"]
    C -->|"yes"| E{"Printer belongs to this shop?"}
    E -->|"no"| F["404 — no enumeration oracle"]
    E -->|"yes"| G["Mint token: HMAC-SHA256, 2 minute TTL, printer-bound"]

    G --> H["Browser navigates to the download URL"]
    H --> I{"Signature valid?"}
    I -->|"no"| J["401"]
    I -->|"yes"| K{"Expired?"}
    K -->|"yes"| J
    K -->|"no"| L{"Token printer matches the URL?"}
    L -->|"no"| J
    L -->|"yes"| M{"Already used once?"}
    M -->|"yes"| N["401 — replay refused"]
    M -->|"no"| O["Burn the token, audit the download"]
    O --> P["appsettings.json returned"]
```

### Request routing

The frontend is a **multi-page static site**, not an SPA. There is no
client-side router, so there must be no catch-all rewrite to `index.html`: an
unmatched path has to reach `404.html` with a real 404 status.

```mermaid
flowchart TD
    A["Incoming request"] --> B{"Path"}
    B -->|"/ or /dashboard or /print or /privacy"| C["Its own .html file — 200"]
    B -->|"/styles.css, /app.js, images"| D["Static asset — 200"]
    B -->|"/api/*"| E["Separate origin: the API Worker"]
    B -->|"anything else"| F["404.html — status 404"]

    E --> G{"Known API route?"}
    G -->|"yes"| H["JSON response"]
    G -->|"no"| I["Real API 404 as JSON, never HTML"]
```

**Rules for the two `vercel.json` files.** `vercel.json` at the repo root applies
when the Vercel project Root Directory is the repository root;
`apps/customer-web/vercel.json` applies when it is that folder. Only one is ever
live — currently the second, since the build runs `@printok/customer-web` — so
**keep them in step**.

- **No `_comment` or any other invented key.** Vercel validates `vercel.json`
  against a strict schema and fails the deploy with *"should NOT have additional
  property"*. Only real properties are allowed, which is why this note lives here
  and not in the file.
- **`routes` may not be combined with `cleanUrls`, `trailingSlash` or
  `rewrites`.** Mixing them returned 403 on every path in production once.
- **A `rewrite` cannot set a status code.** Only `routes` can, via
  `{ "status": 404 }` — which is the only way to serve a real 404 here.
- **Never add a catch-all rewrite to `index.html`.** If production serves the
  landing page for an unknown URL, the catch-all is a project-level rewrite in
  the Vercel dashboard, not in this repo.

Check it with:

```bash
curl -o /dev/null -w "%{http_code}\n" https://printok.vercel.app/nope   # expect 404
```

---

## Key design rules

These are load-bearing. Breaking one has caused a production bug before.

- **Payment state and print state are independent.** A paid job is not a printed
  job. Never derive one from the other.
- **Ambiguity goes to a human.** If a job may or may not have physically printed,
  it escalates to `RequiresShopAction` rather than reprinting. Reprinting
  double-charges and wastes paper.
- **Prices are frozen at quote time.** Each job stores the rate card it was priced
  with, so later rate changes cannot restate a past quote.
- **Money is integer paise.** Never floats. Commission is basis points.
- **Documents are deleted once a job reaches a terminal state**, and the deletion
  is recorded — including failures.
- **Each shop PC holds its own revocable credential.** Never the printer's shared
  key.

---

## Development

### Prerequisites

Node 22+, and .NET 8 SDK if working on the agent. No Docker: D1, R2 and Durable
Objects all run locally inside `wrangler dev`.

### Setup

```bash
npm install
echo 'JWT_SECRET=any-local-string-of-16-or-more' > .dev.vars
echo 'API_BASE_URL=http://localhost:8787' >> .dev.vars
```

### Running

```bash
npm run dev                               # the real Worker on :8787, with local D1 and R2
node apps/customer-web/server.js          # frontend on :3000
```

`npm start --workspace=@printok/api` still runs the plain Node server on :4000,
with in-memory storage, for quick work that needs no database.

### Tests

```bash
npm test                                  # everything
cd services/api
npm run test                              # API behaviour, in-memory storage
npm run test:db                           # the Prisma storage layer against a real local D1
npm run test:worker                       # the bundled Worker, end to end
```

The last two exist because each layer was once untested and broken: the database
path ignored every shop's rate card, and the Worker could not register a shop,
read its payment keys or count a compressed PDF.

### Windows agent

```bash
dotnet publish agent/windows-print-agent/WindowsPrintAgent.csproj \
  -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o bin/publish
```

The publish **must** be self-contained — a framework-dependent build produces a
~150 KB stub that cannot run on a shop PC. CI fails the build if the executable
comes out too small.

Shop-side setup: [`agent/windows-print-agent/INSTALL.md`](agent/windows-print-agent/INSTALL.md).

---

## Deployment

| Component | Host | Trigger |
|---|---|---|
| API | Cloudflare Worker `printok` | Auto-deploy on push to `main` |
| Push and rate limits | Cloudflare Worker `printok-realtime` (Durable Objects) | With the API |
| Frontend | Cloudflare Pages `printok` | Auto-deploy on push to `main` |
| Database | Cloudflare D1 `printok` | Migrated with the API |
| Documents | Cloudflare R2 `printok-documents` | — |
| Agent binary | GitHub Releases | GitHub Actions on `agent/**` changes |
| Android app | GitHub Releases, tag `android` | GitHub Actions, once the [signing key](#android-app-signing-key) is set |

`wrangler.jsonc` is the source of truth for bindings: a binding added only in the
dashboard is removed by the next deploy.

Details: [`docs/deployment-guide.md`](docs/deployment-guide.md).

---

### Android app signing key

Android installs an update only if it is signed with the same key as the copy
already on the phone. So the app needs one permanent key, made once and kept for
good. Until it is set, the "Android app" workflow signs with a temporary key that
changes every build: fine for testing, not for shops.

> **This repository is public.** Never commit the key, its base64 text or its
> password, and never paste them into an issue, a pull request or a chat.

**1. Make the key**, on your own computer and outside this folder. You need a
Java JDK (`sudo pacman -S jdk-openjdk` on Arch).

```bash
mkdir -m 700 -p ~/printok-key && cd ~/printok-key
keytool -genkeypair -keystore printok.jks -alias printok \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=PrintOk"
```

It asks for a new password, twice. Use a long one from a password manager. The
alias must stay `printok`, because the workflow looks for that name.

**2. Back it up before going on.** Keep `printok.jks` and its password in two
safe places, such as a password manager and an offline USB drive. GitHub never
shows a secret again, so it is not a backup. If the key is lost, every shop has
to uninstall the app and set it up again.

**3. Turn the key into text** that GitHub can store:

```bash
base64 -w0 printok.jks > printok-base64.txt
```

**4. Add two secrets on GitHub**: Settings, then Secrets and variables, then
Actions, then New repository secret. Names must match exactly.

| Name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Everything in `printok-base64.txt`, which is one long line |
| `ANDROID_KEYSTORE_PASSWORD` | The password from step 1 |

Then delete the text copy: `rm printok-base64.txt`.

**5. Publish.** On GitHub: Actions, then Android app, then Run workflow, on
`main`. When it passes, `PrintOk.apk` is in the release named
[PrintOk for Android](https://github.com/Ayan-css/PrintOK/releases/tag/android).
The site's download buttons
appear by themselves within a minute or so of that file existing. After that, each push to `main` that touches the app or the API publishes it
again. For a new version, raise `versionCode` and `versionName` in
`android/app/build.gradle.kts` first.

**6. Uninstall any test copy** before installing the published app. It was signed
with a temporary key, so Android refuses to update it.

If it goes wrong:

| What you see | What to do |
|---|---|
| The run passes, but there is no release | `ANDROID_KEYSTORE_BASE64` is missing, or the run was not on `main` |
| "keystore password was incorrect" | Set `ANDROID_KEYSTORE_PASSWORD` again, with no space or new line after it |
| "No key with alias 'printok'" | The key was made with another alias. Make it again as in step 1 |
| "App not installed" on the phone | A copy signed with another key is on it. Uninstall that first |

If the key or its password ever leaks, do not carry on with it: anyone holding it
can sign an app that phones accept as an update to PrintOk.

How the app itself works: [`docs/android-app.md`](docs/android-app.md).

---

## Required configuration

The Worker refuses to serve, or refuses specific operations, when these are
missing — deliberately, rather than failing quietly.

| Name | Kind | Needed for |
|---|---|---|
| `DB`, `DOCUMENTS`, `PRINTER_HUB`, `RATE_LIMIT` | bindings | Everything. Declared in `wrangler.jsonc` |
| `JWT_SECRET` | secret | Sessions and document links. At least 16 characters |
| `API_BASE_URL` | variable | Document links, and the address paired agents are given |
| `PUBLIC_WEB_URL` | variable | QR code targets |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secrets | Payments |
| `EMAIL_PROVIDER`, `EMAIL_FROM` / `EMAIL_API_KEY` | variables / secret | Password resets and enquiries |

---

## Before launch

Razorpay keys are set, `/admin` is claimed, one real page has printed, and the
pricing and contact address are real. What remains is tracked in `TODO.md`,
which is kept out of git because this repository is public and it names what is
not yet hardened.

The two that still block a real shop signing up:

1. **The printer compatibility matrix is 27/28 unverified** —
   `docs/printer-compatibility.md`. The defect that started this project was
   found by a person watching a printer, not by a test
2. **Nothing alerts anyone.** Events are structured and greppable; there is no
   destination and no alert

---

## Project conventions

- `graphify query "<question>"` before exploring the codebase; run
  `graphify update .` after changing it
- See [`AGENTS.md`](AGENTS.md) for AI agent operating rules
- `STATUS.md` is the single local, gitignored working document: delivery status,
  security findings, competitive gap analysis and the open launch blockers
