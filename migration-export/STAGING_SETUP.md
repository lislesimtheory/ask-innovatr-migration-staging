# Staging Setup Guide — Ask Innovatr Staging (Replit Remix)

**What this is**: Your staging project is an exact code copy of the main project.
The database and tables already exist (created by Replit when you set up the project).
These steps get you from a working database to a fully running app.

**Time required**: approximately 10 minutes.

---

## What is already done

- Database created and connected (Replit provisioned this automatically)
- All database tables exist (copied or seeded from the main project)
- Code is identical to the main project at the time of remix

## What you still need to do

Steps 1–5 below are required. Steps 6–7 are optional.

---

## Step 1 — Check the global AI settings row

The AI system needs one special configuration row that controls query limits and
the default AI provider. It may or may not have carried over with the database.

1. Click the **Shell** tab at the bottom of the Replit screen.
2. Click inside it so your cursor is active.
3. Paste this command and press **Enter**:

```
node -e "const {Pool}=require('@neondatabase/serverless');const p=new Pool({connectionString:process.env.DATABASE_URL});p.query(\"SELECT count(*) FROM ra_settings WHERE company_id IS NULL\").then(r=>console.log('Global RA row count:',r.rows[0].count)).catch(e=>console.error(e.message))"
```

- If it prints **`Global RA row count: 1`** — you are good, skip to Step 2.
- If it prints **`Global RA row count: 0`** — continue with Step 1b below.

### Step 1b — Seed the AI settings row (only if Step 1 printed 0)

Paste this entire block into the Shell and press **Enter**:

```
node -e "
const { Pool } = require('@neondatabase/serverless');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.query(\`
  INSERT INTO ra_settings (
    company_id, is_enabled, monthly_token_budget, tokens_used,
    ai_provider, ai_model, max_tokens, credit_mode,
    monthly_query_budget, queries_used, non_member_query_limit,
    member_query_limit, query_budget_overridden
  ) VALUES (
    NULL, true, 500000, 0,
    'openai', 'gpt-4o-mini', 7500, 'queries',
    100, 0, 25, 25, false
  ) ON CONFLICT DO NOTHING
\`).then(() => { console.log('AI settings row created.'); process.exit(0); })
  .catch(e => { console.error(e.message); process.exit(1); });
"
```

You should see: `AI settings row created.`

---

## Step 2 — Add your OpenAI API key

1. In the left-hand sidebar, click the **padlock icon** (labelled "Secrets" on hover).
2. In the **Name** field type exactly:
   ```
   OPENAI_API_KEY
   ```
3. In the **Value** field, paste your OpenAI API key (starts with `sk-`).
4. Click **"Add Secret"**.

---

## Step 3 — Add your Anthropic API key (if using Claude)

Skip this step if you plan to use OpenAI only.

1. In the Secrets panel, click **"New Secret"**.
2. **Name**: `ANTHROPIC_API_KEY`
3. **Value**: your Anthropic API key (starts with `sk-ant-`).
4. Click **"Add Secret"**.

---

## Step 4 — Add the admin email address

This is where budget alert emails and new order notifications are sent.

1. In the Secrets panel, add a new secret.
2. **Name**: `ADMIN_EMAIL`
3. **Value**: your email address (e.g. `you@yourcompany.com`).
4. Click **"Add Secret"**.

---

## Step 5 — Add the Dig integration token (optional)

Only needed if you want the Dig research data integration to work in staging.
Leave this out if you are not using Dig.

1. **Name**: `DIG_ETL_SERVICE_TOKEN`
2. **Value**: your Dig service token.
3. Click **"Add Secret"**.

---

## Step 6 — Connect the Resend email integration (optional)

Without this, the app works fully — budget alert emails and welcome emails just
will not send. If you want emails to work in staging:

1. In the left sidebar, look for **Tools** or the integrations icon (plug symbol).
2. Find **Resend** in the integrations list and click **"Connect"**.
3. Follow the prompts — you will need your Resend API key from resend.com.

---

## Step 7 — Start the app

1. Click the **Run** button (green play triangle at the top), or find the
   **"Start application"** workflow in the left sidebar and click its play button.
2. Wait for the preview pane to appear on the right (30–60 seconds).
3. The Innovatr homepage should load.

---

## Step 8 — Verify the app is working

1. Open the app preview.
2. Log in with the admin account:
   - **Email**: `admin@innovatr.co.za`
   - **Password**: `innovatr2024`
3. Navigate to **Admin → Ask Innovatr** in the portal sidebar.
4. You should see the **"Company AI Settings"** tab as the default landing view
   (not "Documents" — this is one of the v1.1 changes).
5. Press `Ctrl+K` (or `⌘K` on Mac) from any portal page — the Ask Innovatr bar
   should open at the bottom of the screen.
6. Type a question and press Enter — you should see a streaming response.

---

## Quick reference — secrets needed

| Secret name | Required | What it's for |
|---|---|---|
| `DATABASE_URL` | Yes — already set by Replit | PostgreSQL connection |
| `OPENAI_API_KEY` | Yes | Ask Innovatr AI queries + Data Manager analysis |
| `ANTHROPIC_API_KEY` | Only if using Claude | Claude-based queries |
| `ADMIN_EMAIL` | Recommended | Budget alerts, order notifications |
| `DIG_ETL_SERVICE_TOKEN` | Only if using Dig | Dig research data proxy |

> `INTERNAL_FILE_SECRET` — **do not set this manually**. It is generated
> automatically at runtime and does not need to be in Secrets.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| White screen / app won't load | Check the Shell for red errors. Usually a missing secret. |
| "relation does not exist" error | Run `npm run db:push` in the Shell. |
| "Budget exhausted" on first Ask query | Step 1 found 0 rows — repeat Step 1b. |
| Login fails with correct password | Auto-seed may not have run. Restart the app and watch the console for "seeding completed". |
| AI queries return an error | `OPENAI_API_KEY` is missing or incorrect — check Secrets. |
| Emails not sending | Resend integration not connected (Step 6). App still works otherwise. |

---

## Run the test suite

Once the app is running, open `migration-export/TEST_SUITE_STAGING.md` and work
through TC-201 onwards. All of Group A (TC-201–TC-207) should pass before you
test any features.
