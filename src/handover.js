import { icon } from './icons.js'
import { draftPrefix, readDraft, characterCount } from './drafts.js'

// The unassigned group has no workspace ID. Never key a note by a display
// name: different workspaces may share it, and a rename should keep the note.
function groupKey(activity) {
  if (activity?.phase !== 'ready') return null
  if (activity.workspaceId === null) return 'unassigned'
  return activity.workspaceId ? 'workspace.' + activity.workspaceId : null
}

export function rememberVisit(prefs, activity, id) {
  const group = groupKey(activity)
  if (!group || !id) return
  prefs.set('visit.' + group, { id, at: Date.now() })
}

export function draftCounts(prefs, sessions, cached) {
  const counts = new Map()
  const keys = new Set(prefs.keys(draftPrefix))
  for (const { id } of sessions) {
    const key = draftPrefix + id
    if (!keys.has(key)) continue
    if (cached.has(id)) {
      counts.set(id, cached.get(id))
      continue
    }
    const draft = readDraft(prefs, key)
    if (draft?.text.trim()) counts.set(id, characterCount(draft.text))
  }
  return counts
}

const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' })
const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
// Preserve a conflicting edit across a home remount in this window without
// overwriting the other window's message or persisting a second copy.
const pendingNotes = new WeakMap()

export function makeHandover(doc, prefs, open) {
  const box = doc.createElement('section')
  box.className = 'aw-handover'
  box.setAttribute('aria-label', '交班记录')
  const resume = doc.createElement('button')
  resume.type = 'button'
  resume.className = 'aw-resume'
  const label = doc.createElement('span')
  const title = doc.createElement('strong')
  const stamp = doc.createElement('time')
  const action = doc.createElement('span')
  action.className = 'aw-resume-action'
  resume.append(label, title, stamp, action)
  const line = doc.createElement('label')
  line.className = 'aw-note-line'
  const note = doc.createElement('input')
  note.className = 'aw-shift-note'
  note.maxLength = 160
  note.autocomplete = 'off'
  note.placeholder = '给下次开工留一句话…'
  note.setAttribute('aria-label', '本工作区交班留言，最多 160 字，自动保存在本机')
  const receipt = doc.createElement('span')
  receipt.setAttribute('role', 'status')
  const latest = doc.createElement('button')
  latest.type = 'button'
  latest.className = 'aw-load-note'
  latest.textContent = '载入另一版'
  latest.hidden = true
  const pending = pendingNotes.get(prefs) ?? new Map()
  pendingNotes.set(prefs, pending)
  line.append(icon(doc, 'pencil'), note, receipt)
  box.append(resume, line, latest)

  let group, key, baseline, target
  let editing = false
  resume.addEventListener('click', () => { if (target) open?.(target.id) })
  function refreshNote() {
    if (!key) return
    const stored = prefs.get(key, '')
    if (pending.has(key)) {
      note.value = pending.get(key)
      receipt.textContent = '有冲突，本窗口保留中'
      latest.hidden = false
      latest.title = '放弃本窗口的修改，载入另一版：' + stored
      return
    }
    if (stored === baseline) return
    if (editing) {
      receipt.textContent = '另一窗口已修改'
      return
    }
    baseline = stored
    note.value = typeof stored === 'string' ? stored : ''
    note.title = note.value
    receipt.textContent = ''
  }
  function save() {
    if (!key || !editing) return
    if (pending.has(key) || prefs.get(key, '') !== baseline) {
      pending.set(key, note.value)
      refreshNote()
      return
    }
    baseline = note.title = note.value
    const ok = baseline ? prefs.set(key, baseline) : prefs.remove(key)
    receipt.textContent = ok ? '已保存' : '仅此窗口'
  }
  latest.addEventListener('click', () => {
    pending.delete(key)
    latest.hidden = true
    baseline = undefined
    refreshNote()
    note.focus()
  })
  note.addEventListener('focus', () => { editing = true })
  note.addEventListener('input', event => { if (!event.isComposing) save() })
  note.addEventListener('compositionend', save)
  note.addEventListener('keydown', event => {
    if (!event.isComposing && event.keyCode !== 229 && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      note.blur()
    }
  })
  note.addEventListener('blur', () => {
    editing = false
    if (receipt.textContent === '已保存') receipt.textContent = ''
    refreshNote()
  })

  function update(activity) {
    const next = groupKey(activity)
    if (next !== group) {
      note.blur()
      group = next
      key = group && 'handover.' + group
      baseline = undefined
      latest.hidden = true
      latest.title = ''
      note.value = note.title = receipt.textContent = ''
      line.hidden = !group
      refreshNote()
    }
    const rows = activity?.phase === 'ready' ? activity.sessions : []
    const visit = group && prefs.get('visit.' + group)
    const last = rows.find(row => row.id === visit?.id)
    target = last || rows.find(row => row.updatedAt > 0)
    resume.hidden = !target
    box.hidden = !target && !group
    if (!target) {
      label.textContent = title.textContent = title.title = stamp.textContent = stamp.title = action.textContent = ''
      return
    }
    resume.disabled = !open
    label.textContent = last ? '上次打开' : '最近更新'
    title.textContent = title.title = target.title
    action.textContent = last ? '继续' : '打开'
    action.append(icon(doc, 'jump', 14))
    const at = new Date(last ? visit.at : target.updatedAt)
    const valid = Number.isFinite(at.getTime())
    stamp.textContent = valid ? (at.toDateString() === new Date().toDateString() ? time.format(at) : date.format(at)) : ''
    stamp.title = valid ? at.toLocaleString() : ''
    return last?.id
  }
  return { element: box, update, refreshNote, get key() { return key } }
}
