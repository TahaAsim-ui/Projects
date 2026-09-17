import { stageDraft, takeDraft } from './drafts.js'
import { runPowerShell } from './powershell.js'

// Late-bound COM automation (New-Object -ComObject / GetActiveObject) needs
// no Office PIAs installed, unlike early-bound Add-Type Interop assemblies —
// this is the same automation surface VBA has used for decades. Every script
// below first tries to attach to an already-running Word instance so state
// (the open document) persists across separate tool calls the same way a
// running browser tab does; only if none is running does it start a new,
// visible instance rather than leaving it as an orphaned background process.
const GET_WORD_APP_PREAMBLE = `
function Get-WordApp {
  try {
    return [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
  } catch {
    $wordApp = New-Object -ComObject Word.Application
    $wordApp.Visible = $true
    return $wordApp
  }
}
`

export interface WordDocumentInfo {
  path: string
  name: string
  wordCount: number
}

const OPEN_DOCUMENT_SCRIPT =
  GET_WORD_APP_PREAMBLE +
  `
$word = Get-WordApp
$doc = $word.Documents.Open($env:JARVIS_PATH)
$doc.Activate()
[PSCustomObject]@{ path = $doc.FullName; name = $doc.Name; wordCount = $doc.Words.Count } | ConvertTo-Json
`

export async function openWordDocument(path: string): Promise<WordDocumentInfo> {
  return runPowerShell(OPEN_DOCUMENT_SCRIPT, { JARVIS_PATH: path })
}

const CREATE_DOCUMENT_SCRIPT =
  GET_WORD_APP_PREAMBLE +
  `
$word = Get-WordApp
$doc = $word.Documents.Add()
[PSCustomObject]@{ path = $doc.FullName; name = $doc.Name; wordCount = $doc.Words.Count } | ConvertTo-Json
`

export async function createWordDocument(): Promise<WordDocumentInfo> {
  return runPowerShell(CREATE_DOCUMENT_SCRIPT)
}

const READ_TEXT_SCRIPT =
  GET_WORD_APP_PREAMBLE +
  `
$word = Get-WordApp
if ($word.Documents.Count -eq 0) { throw "No Word document is currently open" }
$doc = $word.ActiveDocument
[PSCustomObject]@{ path = $doc.FullName; text = $doc.Content.Text } | ConvertTo-Json
`

export async function readWordDocumentText(): Promise<{ path: string; text: string }> {
  return runPowerShell(READ_TEXT_SCRIPT)
}

export interface WordEditDraft {
  action: 'insert' | 'replace'
  text: string
  findText?: string
}

export function prepareWordEdit(draft: WordEditDraft): { draftId: string; draft: WordEditDraft } {
  const draftId = stageDraft<WordEditDraft>(draft)
  return { draftId, draft }
}

const EDIT_SCRIPT =
  GET_WORD_APP_PREAMBLE +
  `
$word = Get-WordApp
if ($word.Documents.Count -eq 0) { throw "No Word document is currently open" }
$doc = $word.ActiveDocument

if ($env:JARVIS_ACTION -eq 'insert') {
  $doc.Content.InsertAfter("\`r\`n" + $env:JARVIS_TEXT)
} elseif ($env:JARVIS_ACTION -eq 'replace') {
  $find = $doc.Content.Find
  # Positional Find.Execute args match Word's long-stable object model:
  # FindText, MatchCase, MatchWholeWord, MatchWildcards, MatchSoundsLike,
  # MatchAllWordForms, Forward, Wrap(1=wdFindContinue), Format, ReplaceWith,
  # Replace(2=wdReplaceAll)
  $find.Execute($env:JARVIS_FIND_TEXT, $false, $false, $false, $false, $false, $true, 1, $false, $env:JARVIS_TEXT, 2) | Out-Null
} else {
  throw "Unknown edit action '$env:JARVIS_ACTION'"
}

[PSCustomObject]@{ success = $true; path = $doc.FullName } | ConvertTo-Json
`

export async function confirmWordEdit(draftId: string): Promise<WordEditDraft> {
  const draft = takeDraft<WordEditDraft>(draftId)
  if (!draft) {
    throw new Error('No pending edit found for that id — it may have already run or expired.')
  }
  await runPowerShell(EDIT_SCRIPT, {
    JARVIS_ACTION: draft.action,
    JARVIS_TEXT: draft.text,
    JARVIS_FIND_TEXT: draft.findText ?? ''
  })
  return draft
}

export interface WordSaveDraft {
  path?: string
}

export function prepareWordSave(draft: WordSaveDraft): { draftId: string; draft: WordSaveDraft } {
  const draftId = stageDraft<WordSaveDraft>(draft)
  return { draftId, draft }
}

const SAVE_SCRIPT =
  GET_WORD_APP_PREAMBLE +
  `
$word = Get-WordApp
if ($word.Documents.Count -eq 0) { throw "No Word document is currently open" }
$doc = $word.ActiveDocument
if ($env:JARVIS_PATH) {
  $doc.SaveAs($env:JARVIS_PATH)
} else {
  $doc.Save()
}
[PSCustomObject]@{ success = $true; path = $doc.FullName } | ConvertTo-Json
`

export async function confirmWordSave(draftId: string): Promise<WordSaveDraft> {
  const draft = takeDraft<WordSaveDraft>(draftId)
  if (!draft) {
    throw new Error('No pending save found for that id — it may have already run or expired.')
  }
  await runPowerShell(SAVE_SCRIPT, { JARVIS_PATH: draft.path ?? '' })
  return draft
}
