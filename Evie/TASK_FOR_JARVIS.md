# Task: set up Google + Microsoft API access for yourself

You (Jarvis) need read/send access to Gmail, Outlook, and Calendar via
their direct APIs instead of browser automation — see `SETUP.md` in this
same project folder for full background if anything below is unclear.

Do the console/admin scaffolding steps below. **Stop before the final
consent/"Allow" screen in each flow and hand that back to the user** — the
actual grant of access to their live email/calendar has to be a click the
user makes themselves, not you, even though you're driving the browser
under their logged-in session. Don't skip that boundary.

If Google Cloud Console or Azure Portal ever prompts you to enable billing,
link a payment method, or touch any project/app registration that isn't the
new one you just created, stop and ask the user — don't proceed.

## Part 1 — Google Cloud (Gmail + Calendar)

1. Go to console.cloud.google.com. Create a **new** project (don't modify
   any existing project) — any name, e.g. "jarvis-assistant" — and make
   sure it's selected.
2. APIs & Services -> Library: enable the **Gmail API** and the
   **Google Calendar API**.
3. APIs & Services -> OAuth consent screen: User type **External**, fill in
   the required app name/support email fields with reasonable values. If it
   ends up in "Testing" mode, add the user's own Gmail address under
   **Test users**.
4. APIs & Services -> Credentials -> Create Credentials -> OAuth client ID:
   Application type **Desktop app**, any name, Create. You'll get a
   **Client ID** and **Client secret**.
5. Create the file `.credentials/google-client.json` in this project
   (create the `.credentials` folder if it doesn't exist) with:
   ```json
   { "client_id": "...", "client_secret": "..." }
   ```
6. **Stop here for Google.** Tell the user the Cloud Console setup is done
   and they need to personally run `node scripts/setup-google-auth.mjs`
   from a terminal and approve the consent screen that opens — that's the
   step only they can do.

## Part 2 — Microsoft Azure (Outlook Mail + Calendar)

1. Go to portal.azure.com -> Microsoft Entra ID -> App registrations ->
   New registration. Name it anything. Supported account types:
   **Personal Microsoft accounts only**. Redirect URI: platform
   **Mobile and desktop applications**, URI `http://localhost`. Register.
2. API permissions -> Add a permission -> Microsoft Graph -> Delegated:
   add **Mail.Read**, **Mail.Send**, **Calendars.ReadWrite**.
3. On the app's Overview page, copy the **Application (client) ID**.
   (No client secret needed — this is a public/native app registration.)
4. Create the file `.credentials/microsoft-client.json` in this project
   with:
   ```json
   { "client_id": "..." }
   ```
5. **Stop here for Microsoft.** Tell the user the Azure setup is done and
   they need to personally run `node scripts/setup-outlook-auth.mjs` from
   a terminal and approve the consent screen that opens.

## When done

Report back to the user which parts succeeded, which (if any) you got
stuck on or skipped, and remind them of the two commands above that only
they can run.
