import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { getPrefs } from '../src/prefs.js'
import { createStation } from '../src/station.js'
import { rememberVisit } from '../src/handover.js'
import { watchState } from '../src/watch.js'

const today = Date.now()
const sessions = [
  { id: 'running', title: '后台任务', updatedAt: today, running: true },
  { id: 'last', title: '昨天的工作', updatedAt: today - 86400000 },
]
const model = { phase: 'ready', workspaceId: 'a', workspaceName: '同名', total: 2, today: 1, running: 1, sessions }

function fixture(t, storage = true) {
  const { window } = new JSDOM('<body></body>', storage ? { url: 'https://example.test/' } : {})
  const prefs = getPrefs(window)
  const doc = window.document
  const opened = []
  const station = createStation(doc, { prefs, onOpenSession: id => opened.push(id),
    assets: { heroImage: '/hero', stateImages: { working: '/working', error: '/error', waiting: '/waiting' } } })
  doc.body.append(station.element)
  const home = (overrides = {}) => station.update({ expanded: true, activity: { ...model, ...overrides } })
  const get = selector => doc.querySelector(selector)
  const type = (field, value, isComposing = false) => {
    field.focus()
    field.value = value
    field.dispatchEvent(new window.InputEvent('input', { isComposing, bubbles: true }))
  }
  home()
  t.after(() => { station.destroy(); window.close() })
  return { home, get, type, prefs, opened, doc, window, station }
}

test('handover uses visits, not background activity, and forgets unavailable targets on refresh', t => {
  const { prefs, home, get, opened } = fixture(t)
  const resume = get('.aw-resume')
  assert.match(resume.textContent, /最近更新后台任务/)
  rememberVisit(prefs, model, 'last')
  home()
  assert.match(resume.textContent, /上次打开昨天的工作/)
  resume.click()
  home({ workspaceId: 'b' })
  assert.match(resume.textContent, /最近更新后台任务/)
  home({ sessions: sessions.slice(0, 1) })
  resume.click()
  home({ phase: 'unavailable' })
  assert.equal(resume.hidden, true)
  resume.click()
  assert.deepEqual(opened, ['last', 'running'])
})

test('handover is local to a stable workspace ID, including the separate unassigned group, and respects IME', t => {
  const { prefs, home, get, type, window, station } = fixture(t)
  const input = get('.aw-shift-note')
  type(input, 'zao', true)
  assert.equal(prefs.get('handover.workspace.a'), undefined)
  input.value = '早班检查工单'
  input.dispatchEvent(new window.CompositionEvent('compositionend'))
  assert.equal(get('.aw-note-line span').textContent, '已保存')
  home({ workspaceId: 'b' })
  assert.equal(input.value, '')
  type(input, '检查配件')
  home({ workspaceId: null })
  assert.equal(input.value, '')
  type(input, '未分组')
  home({ workspaceName: '改名' })
  assert.equal(input.value, '早班检查工单')
  station.update({ expanded: false })
  home({ workspaceId: 'b' })
  assert.equal(get('.aw-shift-note').value, '检查配件')
  type(get('.aw-shift-note'), '')
  home({ workspaceId: null })
  assert.equal(get('.aw-shift-note').value, '未分组')
  home({ workspaceId: 'b' })
  assert.equal(get('.aw-shift-note').value, '')
  home({ workspaceId: undefined })
  assert.equal(get('.aw-note-line').hidden, true)
})

test('storage rejection does not claim a durable save', t => {
  const { get, home, type } = fixture(t, false)
  type(get('.aw-shift-note'), '稍后继续')
  assert.match(get('.aw-note-line span').textContent, /仅此窗口/)
  home({ workspaceId: 'b' })
  home()
  assert.equal(get('.aw-shift-note').value, '稍后继续')
})

test('cross-window note updates never get overwritten by a stale editor', t => {
  const { get, type, window, prefs, home } = fixture(t)
  const input = get('.aw-shift-note')
  type(input, '第一版')
  const key = 'dsh-afterwave-style.handover.workspace.a'
  window.localStorage.setItem(key, JSON.stringify('另一窗口'))
  window.dispatchEvent(new window.StorageEvent('storage', { key }))
  assert.equal(input.value, '第一版')
  type(input, '第一版补充')
  assert.equal(prefs.get('handover.workspace.a'), '另一窗口')
  assert.match(get('.aw-note-line span').textContent, /冲突/)
  input.blur()
  home({ workspaceId: 'b' })
  home()
  assert.equal(input.value, '第一版补充')
  get('.aw-load-note').click()
  assert.equal(input.value, '另一窗口')
  type(input, '继续写')
  assert.equal(prefs.get('handover.workspace.a'), '继续写')
})

test('the draft filter follows live backups, preserves status, counts graphemes and exposes no draft text', t => {
  const { prefs, home, get, opened, doc } = fixture(t)
  const draft = get('[data-scope="draft"]')
  for (const [id, text] of [['outside', '私密'], ['running', '私密🧑‍🔧'], ['last', ' ']]) {
    prefs.set('typing.draft.' + id, { text, at: 1 })
  }
  assert.equal(draft.dataset.count, '1')
  assert.match(draft.title, /共 3 字/)
  draft.click()
  assert.equal(get('.aw-row-draft').textContent, '草稿 3 字')
  assert.equal(get('.aw-row-flag').textContent, '运行中')
  assert.doesNotMatch(doc.body.innerHTML, /私密/)
  get('.aw-row').click()
  assert.deepEqual(opened, ['running'])
  prefs.remove('typing.draft.running')
  assert.equal(get('.aw-list').hidden, true)
  home({ workspaceId: 'b', sessions: [{ id: 'outside', title: '其他' }] })
  assert.equal(get('.aw-row-draft').textContent, '草稿 2 字')
  assert.equal(draft.getAttribute('aria-pressed'), 'false')
})

test('watch changes by time and attention, without hiding a waiting session behind a running or failed one', t => {
  const { home, get } = fixture(t)
  assert.deepEqual(watchState(model, 7, true), { state: 'working', shift: 'morning' })
  assert.deepEqual(watchState({ ...model, running: 0 }, 13, true), { state: 'rest', shift: 'day' })
  assert.equal(watchState(model, 22, false).shift, 'night')
  const failed = { ...sessions[1], failed: true }
  home({ sessions: [sessions[0], failed] })
  assert.equal(get('.aw-row-flag').textContent, '执行失败')
  assert.equal(get('.aw-mascot-art').getAttribute('src'), '/error')
  home({ sessions: [failed, { ...sessions[0], waiting: true }] })
  assert.equal(get('.aw-row-flag').textContent, '待处理')
  assert.equal(get('.aw-mascot-art').getAttribute('src'), '/waiting')
  home({ running: 0, sessions: [{ ...sessions[1], unread: true }] })
  assert.equal(get('.aw-row-flag').textContent, '未读')
  assert.equal(get('.aw-mascot-art').getAttribute('src'), '/hero')
})

test('logbook restores its disclosure, matches weekdays to the rolling window and separates local and global tokens', t => {
  // The fallback Token series ends at local today, independent of the supplied session days.
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 21, 12) })
  const { prefs, get, home, station } = fixture(t)
  const days = Array.from({ length: 7 }, (_, i) => ({ date: '2026-12-' + (15 + i), count: i === 6 ? 2 : 0 }))
  prefs.set('token.stats', { days: { '2026-12-21': 888 }, total: 888 })
  home({ days })
  assert.match(get('.aw-week-summary').textContent, /2 个会话/)
  assert.equal(get('.aw-log-details').hidden, true)
  get('.aw-log-toggle').click()
  assert.equal(get('.aw-log-details').hidden, false)
  assert.equal(get('.aw-heat-axis span:last-child').textContent, '一')
  assert.doesNotMatch(get('.aw-column:last-child').title, /888/)
  get('.aw-trend-mode:last-child').click()
  assert.match(get('.aw-column:last-child').title, /^2026-12-21/)
  assert.match(get('.aw-column:last-child').title, /888/)
  station.update({ expanded: false })
  home({ days })
  assert.equal(get('.aw-log-toggle').getAttribute('aria-expanded'), 'true')
})

test('log switches between weekly summary and detailed modes even across activity refreshes', t => {
  const { doc, window, get, home } = fixture(t)
  const days = Array.from({ length: 7 }, (_, i) => ({ date: '2026-12-' + (15 + i), count: 1 }))
  home({ days })
  const toggle = get('.aw-log-toggle')
  const check = expanded => {
    for (const part of ['.aw-week', '.aw-week-summary']) assert.equal(get(part).hidden, expanded)
    for (const part of ['.aw-log-details', '.aw-trend-title', '.aw-trend-modes']) assert.equal(get(part).hidden, !expanded)
    assert.equal(toggle.getAttribute('aria-expanded'), String(expanded))
  }
  check(false)
  toggle.click()
  assert.equal(toggle.querySelector('button'), null)
  for (const mode of doc.querySelectorAll('.aw-trend-mode')) {
    mode.click()
    home({ days })
    check(true)
    assert.equal(mode.getAttribute('aria-pressed'), 'true')
    const cell = get('.aw-column:last-child')
    const summary = get('.aw-heat-summary')
    const initial = summary.textContent
    cell.dispatchEvent(new window.Event('pointermove', { bubbles: true }))
    assert.equal(summary.textContent, cell.title)
    get('.aw-heatmap').dispatchEvent(new window.Event('pointerleave'))
    assert.equal(summary.textContent, initial)
  }
  toggle.click()
  check(false)
  toggle.click()
  assert.equal(get('.aw-trend-mode:last-child').getAttribute('aria-pressed'), 'true')
  home({ days: [] })
  toggle.click()
  assert.equal(get('.aw-week').hidden, true)
  assert.equal(get('.aw-week-summary').textContent, '数据未就绪')
})

test('older sessions can be reached without a title, and a new filter resets the page', t => {
  const { get, doc, home, type, opened } = fixture(t)
  const rows = Array.from({ length: 43 }, (_, i) => ({ id: String(i), title: '工单 ' + i }))
  home({ sessions: rows, total: rows.length })
  const more = get('.aw-show-more')
  assert.equal(doc.querySelectorAll('.aw-row').length, 20)
  more.click()
  assert.equal(doc.activeElement.dataset.id, '20')
  more.click()
  assert.equal(more.hidden, true)
  assert.equal(doc.activeElement.dataset.id, '40')
  get('.aw-row[data-id="42"]').click()
  assert.deepEqual(opened, ['42'])
  type(get('.aw-query'), '工单')
  assert.equal(doc.querySelectorAll('.aw-row').length, 20)
  assert.equal(more.hidden, false)
  home({ workspaceId: 'b' })
  assert.equal(more.hidden, true)
})
