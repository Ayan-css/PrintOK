# PrintOk — Production Deployment Guide

Everything server-side runs on Cloudflare: Pages for the site, a Worker for the
API, D1 for data, R2 for documents, Durable Objects for push and rate limits.

Moving an existing Supabase deployment? See
[`cloudflare-migration.md`](cloudflare-migration.md) first.

## 1. Plan

Use **Workers Paid**. The free plan allows 10 ms of CPU per request, and one
password check takes about 30 ms.

## 2. API

Pushing to `main` builds and deploys the API: Workers Builds runs `npm run build`,
then `npm run deploy:ci`, which deploys the Durable Objects, migrates D1 and
deploys the Worker. `npm run deploy` does the same from a computer.

Secrets go on the **Worker** (Settings, Variables and Secrets), not in the build
configuration. Build variables exist only while building; the API never sees them.
They are listed in `wrangler.jsonc`, and `scripts/push-cf-secrets.sh` sets them all
from a local `.env.production`.

```bash
curl https://api.printok.store/health          # "status":"ok", "storage":"d1"
```

## 3. Schema changes

Edit `services/api/prisma/schema.prisma` and add the matching SQL as the next
numbered file in `services/api/prisma/migrations`. Every deploy applies it.
Migrate first, deploy second, so a new column must be nullable or have a default.

D1 has no interactive transactions, and Prisma ignores `$transaction` on it.
Anything that must be all-or-nothing has to be a single SQL statement.

## 4. Frontend

The Pages project `printok` deploys `apps/customer-web/public` on every push to
`main`. It has no build step.

---

## 5. Live Razorpay Payment Gateway Configuration

1. Log into your [Razorpay Dashboard](https://dashboard.razorpay.com/) and switch to **Live Mode**.
2. Go to **Account & Settings ➔ Webhooks ➔ Add New Webhook**.
3. Set Webhook URL:
   ```text
   https://api.printok.store/api/payments/webhook
   ```
4. Paste your `RAZORPAY_WEBHOOK_SECRET`.
5. Select Active Events: `order.paid`, `payment.captured`, `payment.failed`.
6. Save Webhook.

---

## 6. Building & Distributing the Windows Print Agent

To deploy the background print service to shop Windows computers:

1. **Compile Executable**:
   ```bash
   dotnet publish agent/windows-print-agent/WindowsPrintAgent.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o bin/publish
   ```
   The publish must be **self-contained**. A framework-dependent publish produces a
   ~150 KB apphost stub that cannot run without its sibling DLLs and an installed
   .NET 8 runtime, which no shop PC is guaranteed to have.

2. Executable location (Manual compilation):
   `bin/publish/WindowsPrintAgent.exe` (tens of MB — if it is ~150 KB, the publish was not self-contained).

3. **Automated CI/CD Compilation & Dashboard Download**:
   - The GitHub Actions workflow (`.github/workflows/build-print-agent.yml`) compiles a
     self-contained single-file `WindowsPrintAgent.exe` on a Windows runner and publishes it
     to the `latest` GitHub release, together with `PrintAgent-win-x64.zip` (executable +
     `appsettings.json` template + `README.txt` setup instructions).
   - Shop owners click **⬇️ Download PrintAgent.exe** on the merchant dashboard
     (endpoint `/api/agent-installer`), then **⚙️ Auto-Config (.json)** for their pre-filled
     settings. `/api/agent-installer?format=zip` returns the full bundle instead.

4. **Run on Shop PC**:
   Place `WindowsPrintAgent.exe` and `appsettings.json` in the same folder and run the
   executable. To start it automatically on boot, press `Win+R`, type `shell:startup`,
   and drop a shortcut to the executable into that folder.

5. **Agent Configuration (`appsettings.json` next to the executable)**:
   ```json
   {
     "PrintOkApiUrl": "https://api.printok.store",
     "AgentApiKey": "paired_agent_key_here",
     "ShopId": "shop_123",
     "PrinterId": "printer_456",
     "PrinterName": "",
     "PollIntervalMs": 3000,
     "HeartbeatIntervalSeconds": 30
   }
   ```
   `PrinterName` is the exact Windows printer name; leave it empty to use the PC's default
   printer. The agent resolves these flat keys first and falls back to a nested `PrintOk`
   section, so configs emitted by older builds keep working. Settings can also be supplied as
   command line arguments (`--AgentApiKey=...`) or `PRINTOK_`-prefixed environment variables,
   both of which override the file.

   *(Shop owners can also click **⚙️ Auto-Config (.json)** on their dashboard to download pre-filled settings).*

   Full end-user setup and troubleshooting: `agent/windows-print-agent/INSTALL.md`.

---

## 7. Post-Deployment Verification Checklist

| Step | Test Action | Expected Result | Status |
| :--- | :--- | :--- | :--- |
| 1 | Mobile Customer Scan & Upload | PDF cost calculated server-side, Token `#001` generated | Pass |
| 2 | Live Razorpay Payment | Status updates `Paid` $\rightarrow$ `Queued` | Pass |
| 3 | Print Agent Spooling | Agent downloads doc, verifies SHA-256, spools to Win32 printer | Pass |
| 4 | Offline Heartbeat Alert | Merchant dashboard shows "Offline" alert if agent misses 45s heartbeat | Pass |
| 5 | Counter Cash Approval | Merchant clicks "⚡ Cash Approve", job auto-prints immediately | Pass |
| 6 | Ephemeral Payload Deletion | Document automatically removed from storage upon print completion | Pass |