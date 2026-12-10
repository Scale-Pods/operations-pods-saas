# Operations Pod SaaS — Customer Reorder & Quotation Engine (CRR)

A SaaS application designed with a **Liquid Glassmorphism** theme, implementing **Product P1: Customer Reorder & Quotation Engine (CRR)** from the Operations Pod SaaS architecture specification (based on ZV Steels CRR Manager & Sambhav Pipes).

---

## 💎 Features & Architecture

### 1. Liquid Glassmorphism Theme
- High-end frosted glass aesthetics (`backdrop-blur-xl`, iridescent specular reflections, glowing mesh gradients, translucent cards).
- Ambient glowing animated fluid orbs with subtle reflections.
- Glass modals, glass pills, liquid gradient buttons, and micro-interactions.

### 2. First-Time User Setup Wizard (Google Sheets & Data Mapping)
Automatically launches for first-time signups before they enter the tool (and can be reopened anytime via **"Sheet Setup"** in the top bar):
- **Organization Baseline**: Company legal entity name, industry vertical, operational currency, prediction window days (default: 7 days), and salesperson notification contact.
- **Previous Orders Google Sheet**: URL, Sheet/Tab name, context description, and detailed column schema breakdown (Order ID, Customer, Date, SKU, Quantity MT, Rate, Payment Terms, Delivery Site).
- **Customer Contacts Google Sheet**: URL, Tab name, description, and column schema (Customer ID, Company, Contact Person, WhatsApp E.164, Official Email, Assigned Rep, Cadence Days, Opt-in Status).
- **Dynamic Extra Sheets**: Add unlimited custom sheets (e.g. *Product Catalog & Baseline Spot Rates*, *Inventory Levels*, *Sales Rep Matrix*).
- **Outreach Touchpoint Cadence**: Configure the 6-touchpoint sequence (Day 0 AI Voice/WhatsApp, Day 1 Catalog, Day 3 Quote dispatch, Day 6 Expiry reminder).
- **n8n & Supabase Sync**: Direct webhook connection for n8n automated sync, and Supabase database credentials.

### 3. CRR Dashboard Capabilities (Product P1)
- **Reorder Pipeline & Touchpoints (Kanban & List)**:
  - Stage 1: Prediction Due (≤ 7 days reorder window)
  - Stage 2: Day 0 Outreach Sent (WhatsApp / AI Voice call)
  - Stage 3: Interest Captured via CRR Portal
  - Stage 4: Quotation Delivered
  - Stage 5: Reorder Confirmed (dispatched to P4/P5)
- **Salesperson Rate Input Alert Workflow**:
  - In-app rate modal allowing sales reps to confirm spot unit rates, delivery timelines, and price validity period (5–7 days).
  - Automatically compiles standard terms and generates a commercial quotation.
- **Customer Intelligence & History Directory**:
  - Tracks replenishment cycle intervals, lifetime order value, account health score, and 1-click manual sequence trigger.
- **Connected Google Sheets Hub**:
  - Live view of all connected sheets, row counts, sync timestamps, schema editors, and **"Trigger n8n Resync"** webhook executor.
- **Quotations Manager**:
  - Real-time quote tracker, preview modal, delivery tracking (WhatsApp / Email), and acceptance status.
- **Platform Modules & Receivables Recovery Integration**:
  - Operations Pod product switcher (P1 CRR, P2 Care, P3 Deals, P4 Audit PO, P5 Inventory, P6 Analytics).
  - Dedicated access link to **ScalePods Receivables Recovery** (as required by Section 6 of the architecture doc).
  - Subscription tier selector (Free, Basic, Growth, Enterprise) with capability gates and AI Voice Credits metering (450 on Growth, 2,250 on Enterprise).

---

## 🚀 Running the App Locally

```bash
# 1. Install dependencies
npm install

# 2. Start the Vite development server
npm run dev

# 3. Build for production
npm run build

# 4. Preview production build
npm run preview
```

---

## 🔐 Supabase keys

The browser never talks to Supabase directly. It calls `/api/crr/*`, and the server uses the secret key from `.env` (see `.env.example`):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`: secret key, server only. Never prefix it with `VITE_` and never commit it.
- `SUPABASE_ANON_KEY`: public key, used for admin panel sign-in.

In the SQL Editor run, in this order: `supabase_provision_org_tables.sql`, `supabase_crr_upgrade.sql`, `supabase_security_lockdown.sql`.

On Vercel, add the same variables (plus `ANTHROPIC_API_KEY`) under Project Settings → Environment Variables, then redeploy. `api/server.mjs` serves the `/api` routes there.

The CRR screens have no user sign-in yet, so anyone who can open the app can see every organization. Add sign-in before putting it on a public address.

---

## 🗄️ Supabase Database Schema

Open the **"Sync & DB"** button in the top navigation, navigate to the **"Supabase SQL Schema"** tab, and copy the full SQL script into your Supabase SQL Editor. It creates:
- `crr_organizations`
- `crr_sheets_config`
- `crr_customers`
- `crr_reorder_cycles`
- `crr_quotations`
- Row Level Security (RLS) policies

---

## ⚡ n8n Workflow Automation Template

Open the **"Sync & DB"** modal and download or copy the **n8n Workflow Template JSON**.
It connects:
1. `Webhook Trigger` (receives Google Sheet sync events from the dashboard)
2. `Google Sheets Read` node (reads the user's Google Sheet tabs)
3. `Function Node` (maps the user's custom column descriptions)
4. `Supabase Upsert` (syncs customers and order cycles)
5. `If Reorder Window` (checks if next predicted order is within 7 days)
6. `Dispatch WhatsApp / AI Voice Outreach` node

---

## CRR: data ingestion & prediction

**One-time database upgrade:** run `supabase_crr_upgrade.sql` in the Supabase SQL Editor.

- Every spreadsheet column becomes a `col_*` column in `org_<slug>_orders`; the original row is also kept in `source_data`.
- Sheets without orders (contacts, price lists, catalogues) are stored in `org_<slug>_records`.
- Predictions are computed by `server/predictionEngine.mjs`, which backtests several forecasting methods on each customer's own history and uses the most accurate one. Money is predicted only when the data contains prices or amounts.
- Run the tests with `npm test`.
