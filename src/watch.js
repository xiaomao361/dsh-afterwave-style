// Original linework for the home illustration. No external images or SVG IDs
// shared between mounted panels. The portrait stays replaceable independently.
const harbor = `<svg class="aw-harbor" aria-hidden="true" focusable="false" viewBox="0 0 200 150" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
  <g opacity=".42" stroke-width=".8">
    <path d="M0 109h200M1 116h47m-43 6h17m6 0h36m69-4h44m7-4h16m-52 11h27m8 0h8M6 130h28m-14 5h26m110 1h43" />
    <path d="M0 104h8V93l11 4v-6l13 5v-5l13 5v8h14M139 105v-8h10v-6h10v-4h8v9h20v-4h13" fill="currentColor" fill-opacity=".2"/>
    <path d="M12 96V78h4l1 16m6 0V83h3v12M4 81h5m-8-4h10m-8-4h5m9-4h7" />
  </g>
  <g stroke-width="1.05" opacity=".82">
    <path d="M14 108l13-43h7l10 43h-5l-9-34-11 34zM21 93h16l-13-9h11l-14 9M20 98h20M26 65l3-20h3l1 20M22 65h16v6H22zM20 60l15-1 12 5H20z" fill="currentColor" fill-opacity=".12"/>
    <path d="M9 50l64-16 4 2L9 55zM14 53l6-5 5 3 4-6 6 3 5-6 6 3 4-6 5 3 5-5 5 2 6-4M14 48l17-17 39 3m-39-3v15M9 50v-7h9v5M10 54v6h9v-8M57 42v22m-3-1 3 4 3-4zM57 67c5 6-4 6-3 2"/>
    <path d="M140 109h51l9-10-20 2h-40m11 0V87h10v-7h12v7h6v14m-15-21V63m-5 6h11m-4 1 7 3-7 1zM154 91h4m4 0h5m4 0h4m7 5v-9m-3 1h7" fill="currentColor" fill-opacity=".1"/>
    <path d="M10 108h42M0 109h46m108 0h46M41 113h15m100 1h14m-16-70q4-3 7 1 2-5 7-4m-1 11q3-2 6 1 1-4 5-3"/>
  </g>
  <g class="aw-lantern">
    <path d="M176 0v22m-4 6v-6h8v6l7 7h-22l7-7h8" fill="currentColor"/>
    <path d="M171 36a5 5 0 0 0 10 0" fill="#ffd898" stroke="none"/>
    <path d="M172 40l-41 67h69V75l-19-35z" stroke="none" fill="#ffc46a" opacity=".18"/>
  </g>
  <g class="aw-coffee" stroke-width="1.5">
    <path d="M23 121h17l-2 13H25zM40 122c9-2 8 8-1 8M21 135h23" fill="var(--aw-paper)"/>
    <path class="aw-steam" d="M29 118c3-4-5-5-1-10m7 9c3-4-5-5-1-9"/>
  </g>
</svg>`

const shifts = { morning: '早班', day: '日班', night: '夜班' }
const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })

export function watchState(activity, hour, resting) {
  const shift = hour < 6 || hour >= 19 ? 'night' : hour < 11 ? 'morning' : 'day'
  const sessions = activity?.phase === 'ready' ? activity.sessions : []
  const state = sessions.some(s => s.waiting) ? 'waiting'
    : sessions.some(s => s.failed && !s.running) ? 'error'
    : activity?.running ? 'working'
    : resting ? 'rest' : 'idle'
  return { shift, state }
}

export function mountWatch(stage, hero, calendar, assets, prefs, refreshSpeech) {
  const doc = stage.ownerDocument
  const win = doc.defaultView
  const events = new win.AbortController()
  const options = { signal: events.signal, passive: true }
  stage.insertAdjacentHTML('afterbegin', harbor)
  const badge = doc.createElement('span')
  badge.className = 'aw-watch-badge'
  stage.append(badge)
  let current, idleTimer, clock, resting = false
  function update(activity = current) {
    current = activity
    const now = new Date()
    const { shift, state } = watchState(current, now.getHours(), resting)
    stage.dataset.shift = shift
    stage.dataset.state = state
    badge.textContent = shifts[shift] + ' · 04'
    calendar.textContent = dateLabel.format(now)
    const stored = prefs.get('portrait')
    const local = typeof stored === 'string' && /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*$/.test(stored)
    const portrait = state === 'idle' ? assets?.heroImage : assets?.stateImages?.[state === 'rest' ? 'idle' : state]
    const src = local ? stored : portrait || assets?.heroImage
    stage.hidden = Boolean(prefs.get('focus') || !src)
    if (src && hero.getAttribute('src') !== src) hero.src = src
    hero.style.opacity = String((prefs.get('opacity') ?? 100) / 100)
    refreshSpeech(shift, state)
  }
  function tick() {
    win.clearTimeout(clock)
    update()
    const next = new Date()
    next.setHours(next.getHours() + 1, 0, 0, 0)
    clock = win.setTimeout(tick, Math.max(1, next.getTime() - Date.now()))
  }
  function wake() {
    win.clearTimeout(idleTimer)
    if (resting) { resting = false; update() }
    idleTimer = win.setTimeout(() => { resting = true; update() }, 5 * 60000)
  }
  for (const event of ['keydown', 'pointerdown', 'wheel']) doc.addEventListener(event, wake, options)
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) { wake(); tick() } }, options)
  win.addEventListener('focus', tick, options)
  tick()
  wake()
  return {
    update,
    destroy() { events.abort(); win.clearTimeout(clock); win.clearTimeout(idleTimer) },
  }
}
