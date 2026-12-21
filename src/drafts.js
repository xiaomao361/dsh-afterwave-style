export const draftPrefix = 'typing.draft.'

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

export function characterCount(text) {
  if (!text) return 0
  if (!segmenter) return Array.from(text).length
  let n = 0
  for (const _ of segmenter.segment(text)) n++
  return n
}

export function readDraft(prefs, key) {
  const draft = key && prefs.get(key)
  return typeof draft?.text === 'string' && Number.isFinite(draft.at) ? draft : null
}
