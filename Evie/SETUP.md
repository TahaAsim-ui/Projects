# One-time setup: Gmail / Google Calendar

Jarvis talks to Gmail and Google Calendar directly via Google's API instead
of opening a browser tab. That needs a one-time OAuth setup on your Google
account — these are steps only you can do (Jarvis can't touch your Google
account for you).

## 1. Create a Google Cloud project

1. Go to https://console.cloud.google.com/ and create a new project (any name, e.g. "jarvis-assistant").
2. Make sure that project is selected in the top project-picker dropdown.

## 2. Enable the two APIs

1. Go to **APIs & Services -> Library**.
2. Search for **Gmail API** -> click it -> **Enable**.
3. Search for **Google Calendar API** -> click it -> **Enable**.

## 3. Configure the OAuth consent screen

1. Go to **APIs & Services -> OAuth consent screen**.
2. User type: **External** (unless you have a Google Workspace org, then Internal is fine either way).
3. Fill in the required app name/support email fields — anything reasonable, this app is just for you.
4. Under **Scopes**, you don't need to add anything here manually; the setup script requests the right scopes directly.
5. Under **Test users** (if the consent screen is in "Testing" mode), add your own Gmail address — otherwise Google will block the consent step.

## 4. Create an OAuth client ID

1. Go to **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**.
2. Application type: **Desktop app**.
3. Give it any name, click **Create**.
4. You'll get a **Client ID** and **Client secret** — keep this dialog open (or download the JSON).

## 5. Save the client credentials locally

In the project folder, create `.credentials/google-client.json` (create the `.credentials` folder if it doesn't exist — it's gitignored, never committed):

```json
{
  "client_id": "PASTE_YOUR_CLIENT_ID_HERE",
  "client_secret": "PASTE_YOUR_CLIENT_SECRET_HERE"
}
```

## 6. Run the setup script

From the project root:

```
node scripts/setup-google-auth.mjs
```

This opens your browser to Google's consent screen. Approve access, and it'll
save a `.credentials/google.json` file containing your refresh token — that's
what Jarvis actually uses at runtime. You only need to do this once (unless
you ever revoke access from your Google account).

---

# One-time setup: Outlook Mail / Calendar

Same idea, via Microsoft's Graph API instead of Google's.

## 1. Register an app in Azure

1. Go to https://portal.azure.com/ -> **Microsoft Entra ID -> App registrations -> New registration**.
2. Name it anything (e.g. "jarvis-assistant").
3. Supported account types: **Personal Microsoft accounts only** (this matches the default in the setup script — if you actually want a work/school account too, pick "Accounts in any organizational directory and personal Microsoft accounts" and change `AUTHORITY` in both `src/mcp/microsoft.ts` and `scripts/setup-outlook-auth.mjs` from `.../consumers` to `.../common`).
4. Redirect URI: platform **Mobile and desktop applications**, URI `http://localhost`.
5. Click **Register**.

## 2. Add API permissions

1. On the app's page, go to **API permissions -> Add a permission -> Microsoft Graph -> Delegated permissions**.
2. Add: **Mail.Read**, **Mail.Send**, **Calendars.ReadWrite**.
3. No admin consent needed for a personal Microsoft account.

## 3. Get the client ID

1. On the app's **Overview** page, copy the **Application (client) ID**.
2. Public/native app registrations like this one don't use a client secret at all — just the client ID.

## 4. Save the client ID locally

Create `.credentials/microsoft-client.json`:

```json
{
  "client_id": "PASTE_YOUR_APPLICATION_CLIENT_ID_HERE"
}
```

## 5. Run the setup script

```
node scripts/setup-outlook-auth.mjs
```

Opens your browser to Microsoft's consent screen. Approve access, and it
saves `.credentials/microsoft.json` (MSAL's persisted token cache) — that's
what Jarvis uses at runtime. One-time, unless you revoke access later.

---

# One-time setup: GitHub

Much simpler than Google/Microsoft — GitHub notifications, issues, and pull
requests only need a personal access token, no app registration or consent
screen at all.

## 1. Create a classic personal access token

1. Go to https://github.com/settings/tokens -> **Generate new token -> Generate new token (classic)**.
2. Give it any name (e.g. "jarvis-assistant") and an expiration you're comfortable with.
3. Scopes: check **repo** (read/write issues and pull requests, including private repos) and **notifications**.
4. Click **Generate token** and copy it immediately — GitHub only shows it once.

## 2. Save the token locally

Create `.credentials/github.json` (same gitignored folder as the others):

```json
{
  "token": "PASTE_YOUR_TOKEN_HERE"
}
```

That's it — no script to run, no browser consent flow. Jarvis picks it up the
next time it (re)spawns the MCP server. If you ever revoke the token on
GitHub, just generate a new one and overwrite this file.
