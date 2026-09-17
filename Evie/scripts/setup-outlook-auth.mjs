// One-time interactive setup: exchanges your Microsoft OAuth consent for a
// persisted token cache so Jarvis can call the Outlook Mail/Calendar
// (Microsoft Graph) APIs directly without ever opening a browser tab.
//
// Prerequisites (do these once at portal.azure.com -> Microsoft Entra ID):
//   1. App registrations -> New registration.
//      - Supported account types: "Personal Microsoft accounts only" (use
//        the default authority below), or "Accounts in any organizational
//        directory and personal Microsoft accounts" if you also want a
//        work/school account (then change AUTHORITY in src/mcp/microsoft.ts
//        and below to 'https://login.microsoftonline.com/common').
//      - Redirect URI: platform "Mobile and desktop applications",
//        URI "http://localhost".
//   2. API permissions -> Add a permission -> Microsoft Graph -> Delegated:
//      Mail.Read, Mail.Send, Calendars.ReadWrite.
//   3. Overview page -> copy the "Application (client) ID". Public/native
//      app registrations don't use a client secret at all.
//   4. Create .credentials/microsoft-client.json in this project with:
//        { "client_id": "..." }
//
// Then run: node scripts/setup-outlook-auth.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { exec } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { PublicClientApplication } from '@azure/msal-node'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = join(__dirname, '..')
const CREDENTIALS_DIR = join(PROJECT_ROOT, '.credentials')
const CLIENT_CONFIG_PATH = join(CREDENTIALS_DIR, 'microsoft-client.json')
const CACHE_PATH = join(CREDENTIALS_DIR, 'microsoft.json')

const REDIRECT_PORT = 53683
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}`
// Must match src/mcp/microsoft.ts's AUTHORITY.
const AUTHORITY = 'https://login.microsoftonline.com/consumers'
const SCOPES = ['Mail.Read', 'Mail.Send', 'Calendars.ReadWrite']

function loadClientConfig() {
  let raw
  try {
    raw = readFileSync(CLIENT_CONFIG_PATH, 'utf-8')
  } catch {
    console.error(`\nCouldn't find ${CLIENT_CONFIG_PATH}.`)
    console.error('\nCreate it first with your Application (client) ID from the Azure app registration:\n')
    console.error(JSON.stringify({ client_id: 'YOUR_CLIENT_ID' }, null, 2))
    console.error('')
    process.exit(1)
  }
  return JSON.parse(raw)
}

function loadCacheString() {
  try {
    return readFileSync(CACHE_PATH, 'utf-8')
  } catch {
    return undefined
  }
}

async function main() {
  mkdirSync(CREDENTIALS_DIR, { recursive: true })
  const { client_id } = loadClientConfig()

  const pca = new PublicClientApplication({
    auth: { clientId: client_id, authority: AUTHORITY },
    cache: {
      cachePlugin: {
        beforeCacheAccess: async (context) => {
          const data = loadCacheString()
          if (data) context.cache.deserialize(data)
        },
        afterCacheAccess: async (context) => {
          if (context.hasChanged) writeFileSync(CACHE_PATH, context.cache.serialize())
        }
      }
    }
  })

  const authUrl = await pca.getAuthCodeUrl({ scopes: SCOPES, redirectUri: REDIRECT_URI })

  console.log('\nOpening your browser to approve access. If it does not open, visit this URL manually:\n')
  console.log(authUrl, '\n')
  exec(`start "" "${authUrl}"`)

  const code = await new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, REDIRECT_URI)
      const code = url.searchParams.get('code')
      const error = url.searchParams.get('error')
      res.end(
        error ? 'Authorization failed — you can close this tab.' : 'Authorization complete — you can close this tab.'
      )
      server.close()
      if (error) reject(new Error(error))
      else if (code) resolve(code)
      else reject(new Error('No authorization code received'))
    })
    server.listen(REDIRECT_PORT)
  })

  await pca.acquireTokenByCode({ code, scopes: SCOPES, redirectUri: REDIRECT_URI })
  console.log(`\nSaved credentials to ${CACHE_PATH}\n`)
}

main().catch((err) => {
  console.error('Setup failed:', err.message)
  process.exit(1)
})
