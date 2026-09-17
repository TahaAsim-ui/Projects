import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
// compiled output lives at out/mcp -> out -> project root
const PROJECT_ROOT = join(__dirname, '../..')

export const CREDENTIALS_DIR = join(PROJECT_ROOT, '.credentials')
export const GOOGLE_CREDENTIALS_PATH = join(CREDENTIALS_DIR, 'google.json')
// Public/native Azure AD app registrations don't use a client secret (PKCE
// only), so this only ever needs to hold a client_id.
export const MICROSOFT_CLIENT_CONFIG_PATH = join(CREDENTIALS_DIR, 'microsoft-client.json')
// MSAL's persisted token cache blob (accounts + tokens), read/written via
// its ICachePlugin hooks rather than a hand-rolled shape.
export const MICROSOFT_CACHE_PATH = join(CREDENTIALS_DIR, 'microsoft.json')
// A personal access token — no OAuth app registration needed for GitHub,
// unlike Google/Microsoft, so this is just { "token": "..." }.
export const GITHUB_CREDENTIALS_PATH = join(CREDENTIALS_DIR, 'github.json')
