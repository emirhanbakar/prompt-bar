import { expect, mock, test } from 'claude-code/testing'

import {
  IN_BOX,
  MASTER_COLOR,
  cacheTone,
  tone,
  NO_DRAFT_HINT,
  NO_FIELD_DRAFT,
  extractPrompt,
  fieldKey,
  fixed,
  label,
  meterFill,
  ringGlyph,
  ringSvg,
  terminalLayout,
  toCache,
  toGauges,
} from './register'

const BAND = {
  plugin: 'prompt-bar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const NOW = 1_800_000_000_000

const MEASURE = {
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63.5, resetsAt: new Date(NOW + 2 * 3_600_000).toISOString() },
    { kind: 'seven_day', percentUsed: 91 },
  ],
  promptCache: { isWarm: true, expiresAt: NOW + 37 * 60_000 + 5_000, ttl: '1h' as const },
  changed: ['context', 'rateLimits', 'promptCache'] as ('context' | 'rateLimits' | 'promptCache')[],
}

test('pure helpers read the engine figures right', () => {
  expect(toGauges(MEASURE)).toEqual({
    context: 42,
    fiveHour: 63.5,
    sevenDay: 91,
    fiveHourResets: MEASURE.rateLimits[0]!.resetsAt,
    sevenDayResets: null,
  })
  expect(toCache(MEASURE, NOW)).toEqual({ isWarm: true, minutesLeft: 38 })
  expect(toCache({ promptCache: { isWarm: true, expiresAt: NOW - 1, ttl: '1h' } }, NOW)).toEqual({
    isWarm: false,
    minutesLeft: 0,
  })
  expect(toCache({}, NOW)).toEqual({ isWarm: null, minutesLeft: 0 })
  expect([null, 0, 30, 50, 70, 100].map(ringGlyph)).toEqual(['○', '○', '◔', '◑', '◕', '●'])
  expect(extractPrompt('sure!\n<prompt>\nDo it well.\n</prompt>')).toBe('Do it well.')
  expect(extractPrompt('  plain reply ')).toBe('plain reply')
})

test('the bar shows rings and a warm cache, on every surface', async ($, on) => {
  let modelCalls = 0
  on('model.complete', () => {
    modelCalls++
    return { value: { isAnswered: true, text: '', usage: {} as never } }
  })
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(MEASURE)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const all = async (re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text ?? ''
    if (surface === 'terminal') {
      expect(await all(/context/)).toMatch(/context ███░░░░░  42%/)
      expect(await all(/5 uur/)).toMatch(/5 uur █████░░░  64%/)
      expect(await all(/7 dagen/)).toMatch(/7 dagen ███████░  91%/)
      expect(await all(/cache/)).toMatch(/cache ● warm 38m/)
    } else {
      // The app: a ring per figure, its name above its value.
      expect(await all(/^Context$/)).toBe('Context')
      expect(await all(/^42%/)).toBe('42%')
      expect(await all(/^64%/)).toMatch(/64%\s+↻ 2u/)
      expect(await all(/^91%/)).toBe('91%')
      expect(await all(/^warm/)).toBe('warm · 38 min')
      expect(await ui.find({ type: 'Svg' })).toBeDefined()
    }
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
    await ui.unmount()
  }
  // Reading and drawing the figures never calls the model.
  expect(modelCalls).toBe(0)
})

test('a cold cache and no subscription limits read as such', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [],
    promptCache: { isWarm: false, ttl: '1h' },
    changed: ['context', 'promptCache'],
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toMatch(/cache ○ koud/)
  expect((await ui.find({ type: 'Text', text: /5 uur/ }))?.text).toMatch(/5 uur ░░░░░░░░    –/)
  await ui.unmount()
})

test('Master prompt rewrites the draft and Undo puts it back', async ($, on) => {
  let box = 'make the login page better'
  const clock = mock.clock(on, { now: NOW })
  const asked: string[] = []
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('model.complete', (_, e) => {
    asked.push(e.prompt)
    // The first try rides the conversation; say it had nothing, so the plain call runs.
    if ('from' in e && e.from) {
      return { value: { isAnswered: false, reason: 'empty-reply', usage: {} as never } }
    }
    return {
      value: {
        isAnswered: true,
        text: '<prompt>Redesign the login page end to end, with tests.</prompt>',
        usage: { input_tokens: 1, output_tokens: 1 } as never,
      },
    }
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  await clock.advance(1)
  expect(box).toBe('Redesign the login page end to end, with tests.')
  // One try on the conversation, then the plain fallback, both carrying the draft.
  expect(asked.length).toBe(2)
  expect(asked.every(p => p.includes('make the login page better'))).toBe(true)

  await ui.press({ key: 'undo' })

  await clock.advance(1)
  expect(box).toBe('make the login page better')
  await ui.unmount()
})

test('an empty draft calls no model', async ($, on) => {
  let calls = 0
  const clock = mock.clock(on, { now: NOW })
  const toasts: string[] = []
  on('prompt.read', () => ({ value: { text: '   ', cursor: 0 } }))
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true, text: 'x', usage: {} as never } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined } as never
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  await clock.advance(1)
  expect(calls).toBe(0)
  expect(toasts).toEqual([NO_DRAFT_HINT])
  await ui.unmount()

  // In the app the button reads the bar's own field, empty here.
  const app = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await app.press({ key: 'master' })
  await clock.advance(1)
  expect(calls).toBe(0)
  expect(toasts[1]).toBe(NO_FIELD_DRAFT)
  await app.unmount()
})

test('a draft edited while rewriting is not overwritten', async ($, on) => {
  let reads = 0
  const clock = mock.clock(on, { now: NOW })
  let filled = false
  on('prompt.read', () => {
    reads++
    const text = reads === 1 ? 'first draft' : 'first draft, then more typing'
    return { value: { text, cursor: text.length } }
  })
  on('prompt.fill', (_, e) => {
    filled = true
    return { isFilled: true, text: e.text, cursor: 0 }
  })
  on('model.complete', () => ({
    value: { isAnswered: true, text: '<prompt>Better.</prompt>', usage: {} as never },
  }))

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  await clock.advance(1)
  expect(reads).toBe(2)
  expect(filled).toBe(false)
  await ui.unmount()
})

const TYPED = {
  command: 'master',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 100 },
} as const

const REWRITTEN = '<prompt>Build a todo app with tests and a clean UI.</prompt>'

test('/master rewrites its argument into the prompt box', async ($, on) => {
  let box = ''
  let asked = ''
  on('model.complete', (_, e) => {
    asked = e.prompt
    return { value: { isAnswered: true, text: REWRITTEN, usage: {} as never } }
  })
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })

  const out = await $.command.run({ ...TYPED, args: 'maak een todo app' })
  expect(asked).toContain('maak een todo app')
  expect(box).toBe('Build a todo app with tests and a clean UI.')
  expect(out.text).toMatch(/in your prompt box/)
})

test('/master shows and copies the rewrite when the box refuses it', async ($, on) => {
  const copied: string[] = []
  on('model.complete', () => ({
    value: { isAnswered: true, text: REWRITTEN, usage: {} as never },
  }))
  on('prompt.fill', () => ({ isFilled: false, refusal: 'no_composer', text: '', cursor: 0 }))
  on('prompt.suggest', () => ({ isShown: false }))
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } } as never
  })

  const out = await $.command.run({ ...TYPED, args: 'maak een todo app' })
  expect(copied).toEqual(['Build a todo app with tests and a clean UI.'])
  expect(out.text).toContain('Build a todo app with tests and a clean UI.')
  expect(out.text).toMatch(/copied/)
})

test('/master with no draft calls no model', async ($, on) => {
  let calls = 0
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true, text: 'x', usage: {} as never } }
  })
  const out = await $.command.run({ ...TYPED, args: '  ' })
  expect(calls).toBe(0)
  expect(out.text).toMatch(/Usage/)
})

test('the session registers /master', async ($, on) => {
  const names: string[] = []
  on('command.register', (_, e) => {
    names.push(e.name)
    return { value: { command: e.name } } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('clock.now', () => ({ value: NOW }))
  on('clock.every', () => ({ value: undefined }) as never)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(names).toEqual(['master'])
})

test('/master offers the rewrite as a Tab suggestion when the box refuses it', async ($, on) => {
  const suggested: string[] = []
  on('model.complete', () => ({
    value: { isAnswered: true, text: REWRITTEN, usage: {} as never },
  }))
  on('prompt.fill', () => ({ isFilled: false, refusal: 'no_composer', text: '', cursor: 0 }))
  on('prompt.suggest', (_, e) => {
    suggested.push(e.text)
    return { isShown: true }
  })
  on('ui.copy', () => ({ value: { isCopied: false, reason: 'no-surface' } }) as never)

  const out = await $.command.run({ ...TYPED, args: 'maak een todo app' })
  expect(suggested).toEqual(['Build a todo app with tests and a clean UI.'])
  expect(out.text).toMatch(/press Tab/)
  expect(out.text).not.toMatch(/copied/)
  expect(out.text).toContain('Build a todo app with tests and a clean UI.')
})

test('in the app the button rewrites the bar field into the prompt box', async ($, on) => {
  let box = ''
  let asked = ''
  const toasts: string[] = []
  const clock = mock.clock(on, { now: NOW })
  on('model.complete', (_, e) => {
    asked = e.prompt
    return { value: { isAnswered: true, text: REWRITTEN, usage: {} as never } }
  })
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined } as never
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Input', key: 'draft' })).toBeDefined()
  await ui.input({ key: 'draft', text: 'maak een todo app', kind: 'change' })
  await ui.press({ key: 'master' })
  await clock.advance(1)

  expect(asked).toContain('maak een todo app')
  expect(box).toBe('Build a todo app with tests and a clean UI.')
  expect(toasts).toEqual([IN_BOX])
  // The field empties once the rewrite is in the box.
  expect((await ui.find({ type: 'Input', key: 'draft' }))?.props?.value ?? '').toBe('')
  await ui.unmount()
})

test('Enter in the bar field does the same, and a refused box leaves the rewrite in the field', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('model.complete', () => ({
    value: { isAnswered: true, text: REWRITTEN, usage: {} as never },
  }))
  on('prompt.fill', () => ({ isFilled: false, text: '', cursor: 0 }))
  on('prompt.suggest', () => ({ isShown: true }))
  on('ui.copy', () => ({ value: { isCopied: true } }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.input({ key: 'draft', text: 'maak een todo app' })
  await clock.advance(1)
  // The mod put the rewrite in the field: a fresh field holding exactly it.
  const input = await ui.find({ type: 'Input' })
  expect(input?.key).toBe('draft-1')
  expect(input?.props?.value).toBe('Build a todo app with tests and a clean UI.')
  await ui.unmount()
})

test('the terminal bar has no field: its button reads the prompt box', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  await ui.unmount()
})

test('meters and figures hold their edges and their width', () => {
  // Empty only at 0%, full only at 100%, never past it.
  expect([0, 0.4, 1, 50, 99, 100, 140].map(p => meterFill(p, 8))).toEqual([0, 1, 1, 4, 7, 8, 8])
  expect(meterFill(null, 8)).toBe(0)
  expect(meterFill(-5, 8)).toBe(0)
  // Every figure is four cells wide, so nothing beside it moves.
  expect([0, 7, 42, 100].map(p => fixed(label(p), 4))).toEqual(['  0%', '  7%', ' 42%', '100%'])
  expect(fixed(label(null), 4)).toBe('   –')
  expect(label(-3)).toBe('0%')
  // Rings: an empty track at 0% and for no reading, a full arc at 100% and past it.
  expect(ringSvg(0)).not.toContain('stroke-dasharray')
  expect(ringSvg(null)).not.toContain('stroke-dasharray')
  expect(ringSvg(100)).toBe(ringSvg(140))
  // The layout follows the band's width.
  expect([40, 63, 64, 99, 100, 200].map(terminalLayout)).toEqual([
    'narrow', 'narrow', 'medium', 'medium', 'wide', 'wide',
  ])
})

test('the terminal bar fits a narrow window and a full one', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({
    ...MEASURE,
    context: { tokens: 400_000, window: 400_000, percent: 100 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 0 }],
  })

  const text = async (columns: number) => {
    const ui = await $.ui.mount({
      ...BAND,
      props: { ...BAND.props, bodyColumns: columns },
      surface: 'terminal',
    })
    const t = (await ui.find({ type: 'Text', text: /cache|ctx/ }))?.text ?? ''
    await ui.unmount()
    return t
  }

  const narrow = await text(48)
  expect(narrow).toBe('ctx ● 100% · 5u ○   0% · 7d ○    – · ● 38m')
  expect(narrow.length).toBeLessThanOrEqual(48)
  expect(await text(80)).toBe(
    'context █████ 100%  │  5 uur ░░░░░   0%  │  7 dagen ░░░░░    –  │  cache ● warm 38m',
  )
  expect(await text(140)).toMatch(/^context ████████ 100%/)
})

test('rings warn as they fill, and the cache as it runs out', async () => {
  expect([tone(null), tone(0), tone(59), tone(60), tone(84), tone(85), tone(100)]).toEqual([
    'inactive', 'success', 'success', 'warning', 'warning', 'error', 'error',
  ])
  expect(cacheTone({ isWarm: null, minutesLeft: 0 })).toBe('inactive')
  expect(cacheTone({ isWarm: true, minutesLeft: 60 })).toBe('cache')
  expect(cacheTone({ isWarm: true, minutesLeft: 16 })).toBe('cache')
  expect(cacheTone({ isWarm: true, minutesLeft: 15 })).toBe('warning')
  expect(cacheTone({ isWarm: true, minutesLeft: 5 })).toBe('error')
  expect(cacheTone({ isWarm: true, minutesLeft: 1 })).toBe('error')
  expect(cacheTone({ isWarm: false, minutesLeft: 0 })).toBe('warning')
  // A nearly spent ring is red, track included; each tone keeps its own gradient id.
  const red = ringSvg(91)
  expect(red).toContain('#e11d48')
  expect(red).toContain('stroke="#e11d48" stroke-opacity="0.25"')
  expect(red).toContain('id="pb-error"')
  expect(ringSvg(42)).toContain('id="pb-success"')
  expect(ringSvg(42)).not.toContain('stroke="#e11d48"')
})

test('in the app, a nearly spent limit says so and Master prompt is coloured', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(MEASURE)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /bijna op/ }))?.text).toMatch(/7 dagen\s+· bijna op/)
  // Only the 91% limit warns red; 42% and 64% don't.
  expect((await ui.find({ type: 'Text', text: /^Context/ }))?.text).toBe('Context')
  const card = await ui.find({ type: 'Box', key: 'master-card' })
  expect(card).toBeDefined()
  expect(JSON.stringify(card)).toContain(MASTER_COLOR.rest)
  expect((await ui.find({ type: 'Text', text: /^Master prompt$/ }))?.text).toBe('Master prompt')
  await ui.unmount()
})

test("the field's submit control works even when the app sends it without text", async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(JSON.stringify(e))
    return { value: { isAnswered: true, text: REWRITTEN, usage: {} as never } }
  })
  on('prompt.fill', (_, e) => ({ isFilled: true, text: e.text, cursor: 0 }))
  on('ui.toast', () => ({ value: undefined }) as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.input({ key: 'draft', text: 'maak een todo app', kind: 'change' })
  await ui.input({ key: 'draft', text: '' })
  await clock.advance(1)
  expect(asked.length).toBe(1)
  expect(asked[0]).toContain('maak een todo app')
  // Rewritten into the prompt box, the field is cleared.
  expect((await ui.find({ type: 'Input' }))?.props?.value).toBe('')
  await ui.unmount()
})

test('typing in the field is never overwritten by a redraw', async ($, on) => {
  // The bug: the field was drawn from the stored typing, so every keystroke
  // redrew it with that keystroke's text, arriving after newer keystrokes and
  // overwriting them (lost letters, a caret thrown to the end). Now typing
  // redraws nothing, and any redraw hands the field the same text as before.
  const clock = mock.clock(on, { now: NOW })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  let asked = ''
  on('model.complete', (_, e) => {
    asked = JSON.stringify(e)
    return { value: { isAnswered: true, text: REWRITTEN, usage: {} as never } }
  })
  on('prompt.fill', (_, e) => ({ isFilled: true, text: e.text, cursor: 0 }))
  on('ui.toast', () => ({ value: undefined }) as never)
  let draws = 0
  on('ui.render', { component: 'AbovePrompt' }, async (_, e, next) => {
    draws++
    return next(e)
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const drawn = async () => {
    const input = await ui.find({ type: 'Input' })
    return { key: input?.key, value: input?.props?.value }
  }
  const before = await drawn()
  expect(before).toEqual({ key: 'draft', value: '' })
  const drawsBefore = draws

  // Fast typing, a paste, an edit mid-text, multiline, accents and emoji,
  // each a whole-text change as the field reports it.
  const typed = [
    'm', 'ma', 'maa', 'maak',
    'maak een todo app',
    'maak een tdo app', 'maak een todo-app',
    'maak een todo-app\nmet tests',
    'maak een todo-app\nmet tests, café ✨ 👩‍💻',
  ]
  for (const [i, text] of typed.entries()) {
    await ui.input({ key: 'draft', text, kind: 'change' })
    // A reply streaming in redraws the band between keystrokes.
    if (i % 3 === 0) await $.session.measure({ ...MEASURE, changed: ['context'] })
    expect(await drawn()).toEqual(before)
  }
  await clock.advance(15_000)
  expect(await drawn()).toEqual(before)
  // Keystrokes themselves never drew the band; only the readings did.
  expect(draws - drawsBefore).toBeLessThanOrEqual(Math.ceil(typed.length / 3) + 1)
  // The button reads exactly what was typed, nothing lost.
  await ui.press({ key: 'master' })
  await clock.advance(1)
  expect(asked).toContain(JSON.stringify(typed[typed.length - 1]).slice(1, -1))
  await ui.unmount()
})

test('each text the mod puts in the field draws a fresh field, two clears too', () => {
  expect(fieldKey({ text: '', rev: 0 })).toBe('draft')
  expect(fieldKey({ text: '', rev: 1 })).toBe('draft-1')
  expect(fieldKey({ text: '', rev: 2 })).toBe('draft-2')
})

test('a new, empty chat draws the whole bar at once, its field first to focus', async ($, on) => {
  // No message, no usage reading yet: the bar draws and works all the same.
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const input = await ui.find({ type: 'Input' })
  expect(input?.key).toBe('draft')
  expect(input?.props?.autoFocus).toBe(true)
  expect(input?.props?.value).toBe('')
  expect((await ui.find({ type: 'Text', text: /^Context$/ }))?.text).toBe('Context')
  expect(await ui.find({ type: 'Text', text: /^–$/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
  await ui.unmount()
})

test('the ✕ closes the bar to one button that brings it back, typing kept', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(MEASURE)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    if (surface === 'desktop') await ui.input({ key: 'draft', text: 'half getypt', kind: 'change' })
    // In the app, the ✕ and the way back are clicked: no key letter on them.
    const hide = await ui.find({ type: 'Button', key: 'hide' })
    expect(hide?.props?.hotkey).toBe(surface === 'terminal' ? 'x' : undefined)
    await ui.press({ key: 'hide' })
    await clock.advance(1)
    expect((await ui.find({ type: 'Button', key: 'show' }))?.props?.hotkey).toBe(
      surface === 'terminal' ? 'b' : undefined,
    )
    // Closed: no figures, no field, no Master prompt; only the way back.
    expect(await ui.find({ type: 'Button', key: 'show' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeUndefined()
    expect(await ui.find({ type: 'Input' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /42%/ })).toBeUndefined()

    await ui.press({ key: 'show' })
    await clock.advance(1)
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'show' })).toBeUndefined()
    if (surface === 'desktop') {
      expect((await ui.find({ type: 'Input' }))?.props?.value).toBe('half getypt')
    }
    await ui.unmount()
  }
})
