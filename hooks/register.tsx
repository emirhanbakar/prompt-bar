import { atom, read, update } from 'claude-code'
import type { Hook, Register, SessionUsage } from 'claude-code'

import type { Cache, FieldSet, Gauges, Master } from '../types'

type Api = Parameters<Hook<'session.start'>>[0]

// The shape tags decline values an older version stored, which outlive a reload.
const gauges = atom(
  { plugin: 'prompt-bar', key: 'gauges' } as const,
  { context: null, fiveHour: null, sevenDay: null, fiveHourResets: null, sevenDayResets: null },
  { shape: 'gauges-1' },
)
const cache = atom(
  { plugin: 'prompt-bar', key: 'cache' } as const,
  { isWarm: null, minutesLeft: 0 },
  { shape: 'cache-1' },
)
const master = atom(
  { plugin: 'prompt-bar', key: 'master' } as const,
  { isBusy: false, previous: null },
  { shape: 'master-1' },
)
// Outside the terminal the app's prompt box can't be read, so the bar has its own field.
// What the person has typed there, written on every change and read only by
// the handlers: the drawing never reads it, so typing redraws nothing.
const field = atom({ plugin: 'prompt-bar', key: 'field' } as const, '', { shape: 'field-1' })
// What the mod itself last put in the field. The field is drawn from this, so
// a redraw (a press, a usage reading while a reply streams, the 15 s refresh)
// hands it the same text as before and never an echo of older typing.
const fieldSet = atom(
  { plugin: 'prompt-bar', key: 'fieldSet' } as const,
  { text: '', rev: 0 } as FieldSet,
  { shape: 'field-set-1' },
)

// The ✕ closes the bar down to one small button that brings it back.
const hidden = atom({ plugin: 'prompt-bar', key: 'hidden' } as const, false, { shape: 'hidden-1' })

/** Brings the bar back, its field holding what was typed before it closed. */
async function showBar($: Api): Promise<void> {
  const typed = await read($, field)
  if (typed !== (await read($, fieldSet)).text) await setField($, typed)
  await update($, hidden, () => false)
}

/**
 * The field's key: `draft` until the mod first puts text in it, then a new
 * one per put, so the app draws a fresh field holding exactly that text, even
 * when it equals what the mod put last (two clears in a row).
 */
export function fieldKey(set: FieldSet): string {
  return set.rev === 0 ? 'draft' : `draft-${set.rev}`
}

/** Puts `text` in the bar's field, for the person to see and the button to read. */
async function setField($: Api, text: string): Promise<void> {
  await update($, field, () => text)
  await update($, fieldSet, s => ({ text, rev: s.rev + 1 }))
}

/** The model a press of Master prompt uses when it cannot ride the conversation. */
const REWRITE_MODEL = 'opus'

export const REWRITE_INSTRUCTIONS = `You are a prompt engineer. Rewrite the DRAFT below into a stronger, more ambitious prompt for Claude Code, a coding agent.

Make it:
- Clear about the goal and why it matters, and what "done" looks like.
- Ambitious: aim for the best version of the result, not the minimum; include quality bars (tests, edge cases, polish, verification) the author would want but did not spell out.
- Concrete: name the files, behaviours, constraints and checks implied by the draft or the conversation so far.
- Faithful: keep the author's intent, facts, names and any code or paths exactly; do not invent requirements that contradict the draft.
- Written in the author's voice, as the instruction they will send, in the same language as the draft. No preamble, no explanation of your changes.

Reply with the rewritten prompt only, between <prompt> and </prompt>.`

/** Pulls the rewritten prompt out of the model's reply. */
export function extractPrompt(reply: string): string {
  const match = reply.match(/<prompt>([\s\S]*?)<\/prompt>/)
  const body = match?.[1] ?? reply
  return body.trim()
}

/** Turns Claude Code's usage reading into the bar's figures. */
export function toGauges(usage: Pick<SessionUsage, 'context' | 'rateLimits'>): Gauges {
  const five = usage.rateLimits.find(r => r.kind === 'five_hour')
  const seven = usage.rateLimits.find(r => r.kind === 'seven_day')
  return {
    context: usage.context.percent ?? null,
    fiveHour: five ? five.percentUsed : null,
    sevenDay: seven ? seven.percentUsed : null,
    fiveHourResets: five?.resetsAt ?? null,
    sevenDayResets: seven?.resetsAt ?? null,
  }
}

/** The cache's warmth and whole minutes left, from its expiry time. */
export function toCache(usage: Pick<SessionUsage, 'promptCache'>, now: number): Cache {
  const pc = usage.promptCache
  if (!pc) return { isWarm: null, minutesLeft: 0 }
  const left = pc.expiresAt === undefined ? 0 : pc.expiresAt - now
  const isWarm = pc.isWarm && left > 0
  return { isWarm, minutesLeft: isWarm ? Math.ceil(left / 60_000) : 0 }
}

export function tone(percent: number | null): 'success' | 'warning' | 'error' | 'inactive' {
  if (percent === null) return 'inactive'
  if (percent >= 85) return 'error'
  if (percent >= 60) return 'warning'
  return 'success'
}

/**
 * The cache's colour by what is left of its hour: calm while there's time,
 * amber in its last 15 minutes, red in its last 5, amber once it's cold (the
 * next request pays full price), grey before the first reading.
 */
export function cacheTone(c: Cache): 'cache' | 'warning' | 'error' | 'inactive' {
  if (c.isWarm === null) return 'inactive'
  if (!c.isWarm) return 'warning'
  if (c.minutesLeft <= 5) return 'error'
  if (c.minutesLeft <= 15) return 'warning'
  return 'cache'
}

/** The colour of the Master prompt button, and of it under the pointer. */
export const MASTER_COLOR = { rest: '#7c3aed', hover: '#6d28d9', busy: '#a78bfa', text: '#ffffff' } as const

/** A small four-pointed spark for the Master prompt button, in white. */
export const SPARK_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">` +
  `<path fill="#ffffff" d="M8 1.2c.4 2.9 1.9 4.4 4.8 4.8-2.9.4-4.4 1.9-4.8 4.8-.4-2.9-1.9-4.4-4.8-4.8 2.9-.4 4.4-1.9 4.8-4.8z"/>` +
  `<path fill="#ffffff" fill-opacity=".75" d="M12.6 9.6c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z"/>` +
  `</svg>`

/** Two-stop gradients per tone, legible on light and dark grounds. */
const GRADIENT = {
  success: ['#2dd4bf', '#16a34a'],
  warning: ['#fbbf24', '#f97316'],
  error: ['#fb7185', '#e11d48'],
  inactive: ['#9ca3af', '#9ca3af'],
  cache: ['#60a5fa', '#2dd4bf'],
} as const

/** A ring as an SVG document, filled to `percent` with a gradient arc. */
export function ringSvg(percent: number | null, kind: keyof typeof GRADIENT = tone(percent)): string {
  const r = 14
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, percent ?? 0))
  const [from, to] = GRADIENT[kind]
  const dash = ((p / 100) * c).toFixed(2)
  // Each tone its own gradient id, so rings drawn side by side in one page
  // never borrow each other's colours.
  const id = `pb-${kind}`
  // Nearly spent: the track itself turns faintly red, so the whole ring warns.
  const track = kind === 'error' ? `stroke="#e11d48" stroke-opacity="0.25"` : `stroke="#8a8f98" stroke-opacity="0.22"`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">` +
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<circle cx="18" cy="18" r="${r}" fill="none" ${track} stroke-width="4.5"/>` +
    (p > 0
      ? `<circle cx="18" cy="18" r="${r}" fill="none" stroke="url(#${id})" stroke-width="4.5" stroke-linecap="round" ` +
        `stroke-dasharray="${dash} ${c.toFixed(2)}" transform="rotate(-90 18 18)"/>`
      : '') +
    `</svg>`
  )
}

/** A ring in one terminal cell: ○ ◔ ◑ ◕ ●. */
export function ringGlyph(percent: number | null): string {
  if (percent === null) return '○'
  const steps = ['○', '◔', '◑', '◕', '●']
  return steps[Math.min(4, Math.round((Math.max(0, percent) / 100) * 4))] ?? '●'
}

/** Cells of a terminal meter that are filled: 0 only at 0%, all only at 100%. */
export function meterFill(percent: number | null, cells: number): number {
  if (percent === null || !(percent > 0)) return 0
  if (percent >= 100) return cells
  return Math.min(cells - 1, Math.max(1, Math.round((percent / 100) * cells)))
}

/** Which terminal layout fits the band's width in cells. */
export function terminalLayout(columns: number): 'wide' | 'medium' | 'narrow' {
  if (columns >= 100) return 'wide'
  if (columns >= 64) return 'medium'
  return 'narrow'
}

/** A value padded to a fixed width, so the bar never shifts as figures change. */
export function fixed(text: string, width: number): string {
  return text.length >= width ? text : ' '.repeat(width - text.length) + text
}

export function label(percent: number | null): string {
  return percent === null ? '–' : `${Math.round(Math.max(0, percent))}%`
}

function resetsIn(iso: string | null, now: number): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!(ms > 0)) return ''
  const h = Math.floor(ms / 3_600_000)
  const d = Math.floor(h / 24)
  if (d >= 1) return `${d}d ${h % 24}u`
  const m = Math.ceil((ms % 3_600_000) / 60_000)
  return h >= 1 ? `${h}u ${m}m` : `${m}m`
}

/** Reads Claude Code's own figures (no model call) into the atoms. */
async function refresh($: Api): Promise<void> {
  const usage = await $.session.usage()
  const now = await $.clock.now()
  const g = toGauges(usage)
  const c = toCache(usage, now)
  await update($, gauges, old => (JSON.stringify(old) === JSON.stringify(g) ? old : g))
  await update($, cache, old =>
    old.isWarm === c.isWarm && old.minutesLeft === c.minutesLeft ? old : c,
  )
}

type Rewrite = { text: string } | { error: string }

/** Asks the model for a stronger version of `draft`. The only model call the mod makes. */
async function rewrite($: Api, draft: string): Promise<Rewrite> {
  const prompt = `${REWRITE_INSTRUCTIONS}\n\n<draft>\n${draft}\n</draft>`
  // Ride the conversation (served from the prompt cache while it is warm) so the
  // rewrite knows the work at hand; with no conversation yet, a plain completion.
  let result
  try {
    result = await $.model.complete({ from: {}, prompt, maxTokens: 4000, timeoutMs: 120_000 })
  } catch {
    result = undefined
  }
  if (!result || !result.isAnswered || !extractPrompt(result.text)) {
    result = await $.model.complete({
      model: REWRITE_MODEL,
      prompt,
      maxTokens: 4000,
      timeoutMs: 120_000,
    })
  }
  if (!result.isAnswered) return { error: `the model call failed (${result.reason})` }
  const text = extractPrompt(result.text)
  return text ? { text } : { error: 'the model sent back nothing' }
}

/** What the Master prompt button says when it cannot see the draft. */
export const NO_DRAFT_HINT = 'Master prompt: type a draft in the prompt box first'

/** The button in the terminal: reads the draft from the box, rewrites it and puts it back. */
async function masterPrompt($: Api): Promise<void> {
  const state = await read($, master)
  if (state.isBusy) return
  const { text: draft } = await $.prompt.read()
  if (!draft.trim()) {
    $.ui.toast(NO_DRAFT_HINT)
    return
  }
  await update($, master, m => ({ ...m, isBusy: true }))
  try {
    const r = await rewrite($, draft)
    if ('error' in r) {
      $.ui.toast(`Master prompt: ${r.error}; your draft is unchanged`)
      return
    }
    // If the person kept typing while we waited, don't overwrite their newer text.
    const { text: now } = await $.prompt.read()
    if (now !== draft) {
      $.ui.toast('Master prompt: the draft changed while rewriting; left it as it is')
      return
    }
    const filled = await $.prompt.fill({ text: r.text, mode: 'replace' })
    if (filled.isFilled) {
      await update($, master, m => ({ ...m, previous: draft }))
    } else {
      $.ui.toast('Master prompt: could not write to the prompt box')
    }
  } finally {
    await update($, master, m => ({ ...m, isBusy: false }))
  }
}

/**
 * Puts a rewrite in the prompt box; where the box won't take it, offers it as the
 * box's dim suggestion (Tab to take) and copies it. Says which of those landed.
 */
async function deliver($: Api, text: string, draft: string): Promise<{ isFilled: boolean; how: string[] }> {
  const filled = await $.prompt.fill({ text, mode: 'replace' })
  if (filled.isFilled) {
    await update($, master, m => ({ ...m, previous: draft }))
    return { isFilled: true, how: [] }
  }
  const suggested = await $.prompt.suggest({ text }).catch(() => ({ isShown: false }))
  const copied = await $.ui.copy({ text }).catch(() => ({ isCopied: false }))
  const how = [
    suggested.isShown ? 'press Tab in the prompt box to take it' : '',
    copied.isCopied ? 'copied to your clipboard' : '',
  ].filter(Boolean)
  return { isFilled: false, how }
}

export const IN_BOX = 'Master prompt: the stronger version is in your prompt box. Read it, then send it.'
export const NO_FIELD_DRAFT = "Master prompt: type your draft in the bar's field first"

/** `/master <draft>`: works on every surface, the app's own prompt box included. */
async function masterCommand($: Api, draft: string): Promise<{ text: string; isTextDisplayOnly: true }> {
  if (!draft.trim()) {
    return { text: 'Usage: /master <your draft prompt>', isTextDisplayOnly: true }
  }
  await update($, master, m => ({ ...m, isBusy: true }))
  try {
    const r = await rewrite($, draft)
    if ('error' in r) return { text: `Master prompt: ${r.error}.`, isTextDisplayOnly: true }
    const d = await deliver($, r.text, draft)
    if (d.isFilled) return { text: IN_BOX, isTextDisplayOnly: true }
    return {
      text: `Master prompt${d.how.length ? ` (${d.how.join('; ')})` : ''}:\n\n${r.text}`,
      isTextDisplayOnly: true,
    }
  } finally {
    await update($, master, m => ({ ...m, isBusy: false }))
  }
}

/** The button outside the terminal: rewrites the bar's own field into the prompt box. */
async function masterFromField($: Api, draft: string): Promise<void> {
  const state = await read($, master)
  if (state.isBusy) return
  if (!draft.trim()) {
    $.ui.toast(NO_FIELD_DRAFT)
    return
  }
  await update($, master, m => ({ ...m, isBusy: true }))
  try {
    const r = await rewrite($, draft)
    if ('error' in r) {
      $.ui.toast(`Master prompt: ${r.error}; your draft is still in the field`)
      return
    }
    const d = await deliver($, r.text, draft)
    if (d.isFilled) {
      await setField($, '')
      $.ui.toast(IN_BOX)
    } else {
      // The box refused it: leave the rewrite in the field to read and copy.
      await setField($, r.text)
      $.ui.toast(
        `Master prompt: the stronger version is in the bar's field${d.how.length ? ` (${d.how.join('; ')})` : ''}`,
        { timeoutMs: 8000 },
      )
    }
  } finally {
    await update($, master, m => ({ ...m, isBusy: false }))
  }
}

async function undo($: Api): Promise<void> {
  const { previous } = await read($, master)
  if (previous === null) return
  const filled = await $.prompt.fill({ text: previous, mode: 'replace' })
  if (filled.isFilled) await update($, master, m => ({ ...m, previous: null }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({
      name: 'master',
      description: 'Rewrite a draft into a stronger, more ambitious prompt and put it in the prompt box',
      argumentHint: '<your draft prompt>',
    })
    await refresh($)
    // The cache's minutes count down with no event of their own: re-read each 15 s.
    $.clock.every(15_000, () => void refresh($))
    return result
  })

  on('command.run', { command: 'master' }, ($, e) => masterCommand($, e.args))

  on('session.measure', async ($, e, next) => {
    const now = await $.clock.now()
    const g = toGauges(e)
    const c = toCache(e, now)
    await update($, gauges, old => (JSON.stringify(old) === JSON.stringify(g) ? old : g))
    await update($, cache, () => c)
    return next(e)
  })

  // A draft change after a rewrite makes Undo stale only if the box was emptied
  // by a submit; keep Undo until the next submit.
  on('prompt.submit', async ($, e, next) => {
    await update($, master, m => (m.previous === null ? m : { ...m, previous: null })).catch(
      () => undefined,
    )
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const els = $.ui.resolve(e)
    const { Box, Text, Button, Input } = els
    const isTerminal = e.surface === 'terminal'

    // Closed: one quiet button just above the prompt box brings the bar back.
    if (await read($, hidden)) {
      return (
        <Box flexDirection="row" alignItems="center">
          <Button
            key="show"
            label="Prompt bar tonen"
            hotkey={isTerminal ? 'b' : undefined}
            plain
            dimColor
            onPress={() => showBar($)}
          >
            ▴ Prompt bar
          </Button>
        </Box>
      )
    }
    const hideButton = (
      <Button
        key="hide"
        label="Prompt bar verbergen"
        // A key letter only where there is no pointer to click it with.
        hotkey={isTerminal ? 'x' : undefined}
        plain
        dimColor
        onPress={() => update($, hidden, () => true)}
      >
        ✕
      </Button>
    )
    const shown = isTerminal ? null : await read($, fieldSet)
    const Svg = 'Svg' in els ? els.Svg : undefined
    const g = await read($, gauges)
    const c = await read($, cache)
    const m = await read($, master)
    const now = await $.clock.now()

    const cacheText =
      c.isWarm === null ? '–' : c.isWarm ? `warm · ${c.minutesLeft} min` : 'koud'
    const cacheKind = cacheTone(c)
    const cacheColor = cacheKind === 'cache' ? 'success' : cacheKind

    // Outside the terminal the app's own prompt box can't be read by a mod: the
    // button works from this field, and the rewrite goes into the prompt box.
    const draftField = (
      <Input
        key={shown ? fieldKey(shown) : 'draft'}
        // Clicking into the band or ctrl+x tab lands in the field first.
        autoFocus
        // Two rows: the app then gives the field the full width (one row it
        // draws narrow, whatever Box holds it).
        rows={2}
        // The field's font and alignment are the app's, not a mod's.
        placeholder="Typ hier je concept"
        submitLabel="Enter ↵"
        // Drawn from what the mod put there, never from the typing: an echo of
        // a keystroke would arrive after newer ones and overwrite them.
        value={shown?.text ?? ''}
        onInput={value => void update($, field, () => value)}
        onSubmit={async value => {
          // Some apps send the field's submit control without its text: then
          // use what was typed, which every change has already stored.
          const draftNow = value.trim() ? value : await read($, field)
          $.clock.after(0, () => void masterFromField($, draftNow))
        }}
      />
    )

    const buttons = (
      <Box flexDirection="row" alignItems="center" gap="sm">
        {m.previous !== null && !m.isBusy && (
          <Button key="undo" label="Undo" hotkey="u" variant="secondary" onPress={() => undo($)} />
        )}
        <Button
          key="master"
          label={m.isBusy ? 'Bezig…' : 'Master prompt'}
          hotkey="m"
          variant="primary"
          onPress={async () => {
            // The model call can outlast a press's 10 s bound: run it on a timer
            // so the press answers at once.
            const draftNow = isTerminal ? '' : await read($, field)
            $.clock.after(0, () => void (isTerminal ? masterPrompt($) : masterFromField($, draftNow)))
          }}
        />
        {hideButton}
      </Box>
    )

    if (isTerminal || !Svg) {
      // The terminal: meters of █░ whose shape alone shows the level, so the bar
      // still reads without colour (NO_COLOR, no TTY). Colours are theme keys,
      // which follow light, dark and colour-blind themes; the engine draws and
      // resets them per span, and the mod writes no escape codes of its own.
      const layout = terminalLayout(e.props.bodyColumns)
      const cells = layout === 'wide' ? 8 : 5
      const sep = <Text dimColor>{layout === 'narrow' ? ' · ' : '  │  '}</Text>
      const item = (name: string, short: string, percent: number | null) => {
        const filled = meterFill(percent, cells)
        const value = <Text weight="bold">{fixed(label(percent), 4)}</Text>
        if (layout === 'narrow') {
          return (
            <Text key={name}>
              <Text dimColor>{short}</Text> <Text color={tone(percent)}>{ringGlyph(percent)}</Text>{' '}
              {value}
            </Text>
          )
        }
        return (
          <Text key={name}>
            <Text dimColor>{name}</Text> <Text color={tone(percent)}>{'█'.repeat(filled)}</Text>
            <Text dimColor>{'░'.repeat(cells - filled)}</Text>{' '}
            {value}
          </Text>
        )
      }
      const cacheMark = c.isWarm === null ? '·' : c.isWarm ? '●' : '○'
      const cacheValue =
        c.isWarm === null ? '–' : c.isWarm ? fixed(`${c.minutesLeft}m`, 3) : 'koud'
      const row = (
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" columnGap={2} flexWrap="wrap">
          <Text>
            {item('context', 'ctx', g.context)}
            {sep}
            {item('5 uur', '5u', g.fiveHour)}
            {sep}
            {item('7 dagen', '7d', g.sevenDay)}
            {sep}
            <Text dimColor>{layout === 'narrow' ? '' : 'cache '}</Text>
            <Text color={cacheColor}>{cacheMark}</Text>{' '}
            <Text weight="bold" color={cacheColor}>
              {layout === 'narrow' ? cacheValue : c.isWarm ? `warm ${cacheValue}` : cacheValue}
            </Text>
          </Text>
          {buttons}
        </Box>
      )
      if (isTerminal) return row
      return (
        <Box flexDirection="column" gap="sm">
          {row}
          {draftField}
        </Box>
      )
    }

    // The app: a ring per figure with its name above its value.
    // The value takes the ring's colour once it warns (amber, red); calm
    // figures stay in the text colour so the warnings stand out.
    const gauge = (
      name: string,
      value: string,
      svg: string,
      alt: string,
      kind: 'success' | 'warning' | 'error' | 'inactive' | 'cache',
      note = '',
    ) => {
      const warn = kind === 'warning' || kind === 'error'
      return (
        <Box key={name} flexDirection="row" alignItems="center" gap="sm">
          <Svg source={svg} alt={alt} width={34} height={34} />
          <Box flexDirection="column">
            <Text size="caption" dimColor>
              {name}
              {kind === 'error' ? <Text size="caption" weight="semibold" color="error">{name === 'Cache' ? '  · bijna koud' : '  · bijna op'}</Text> : null}
            </Text>
            <Text weight="semibold" tabular color={warn ? kind : undefined}>
              {value}
              {note ? <Text size="caption" dimColor weight="regular">{`  ↻ ${note}`}</Text> : null}
            </Text>
          </Box>
        </Box>
      )
    }
    const fiveReset = resetsIn(g.fiveHourResets, now)
    const sevenReset = resetsIn(g.sevenDayResets, now)
    const cachePct = c.isWarm ? Math.min(100, (c.minutesLeft / 60) * 100) : 0

    // The app's Master prompt: a violet pill with a spark, the one coloured
    // control in the bar, so the main action is plain to see. It is a card
    // Button (plain, its own Box showing), pressed like any other.
    const masterBg = m.isBusy ? MASTER_COLOR.busy : MASTER_COLOR.rest
    const appButtons = (
      <Box flexDirection="row" alignItems="center" gap="sm" flexShrink={0}>
        {m.previous !== null && !m.isBusy && (
          <Button key="undo" label="Undo" hotkey="u" variant="secondary" onPress={() => undo($)} />
        )}
        <Button
          key="master"
          label={m.isBusy ? 'Bezig…' : 'Master prompt'}
          plain
          onPress={async () => {
            const draftNow = await read($, field)
            $.clock.after(0, () => void masterFromField($, draftNow))
          }}
        >
          <Box
            key="master-card"
            flexDirection="row"
            alignItems="center"
            gap="xs"
            paddingX="sm"
            paddingY={0}
            borderStyle="round"
            borderColor={masterBg}
            backgroundColor={masterBg}
            hover={m.isBusy ? undefined : { backgroundColor: MASTER_COLOR.hover, borderColor: MASTER_COLOR.hover }}
          >
            <Svg source={SPARK_SVG} alt="" width={14} height={14} />
            <Text weight="semibold" color={MASTER_COLOR.text}>
              {m.isBusy ? 'Bezig…' : 'Master prompt'}
            </Text>
          </Box>
        </Button>
      </Box>
    )

    // The bar's content on the left, the ✕ alone in the top right corner.
    return (
      <Box flexDirection="row" alignItems="flex-start" gap="sm">
        <Box flexDirection="column" gap="sm" flexGrow={1} flexShrink={1}>
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="md">
          <Box flexDirection="row" alignItems="center" gap="lg" flexWrap="wrap" flexShrink={1}>
            {gauge('Context', label(g.context), ringSvg(g.context), `Context: ${label(g.context)} vol`, tone(g.context))}
            {gauge('5 uur', label(g.fiveHour), ringSvg(g.fiveHour), `5-uurslimiet: ${label(g.fiveHour)} gebruikt`, tone(g.fiveHour), fiveReset)}
            {gauge('7 dagen', label(g.sevenDay), ringSvg(g.sevenDay), `7-daagse limiet: ${label(g.sevenDay)} gebruikt`, tone(g.sevenDay), sevenReset)}
            {gauge(
              'Cache',
              cacheText,
              ringSvg(cachePct, cacheKind === 'warning' && !c.isWarm ? 'inactive' : cacheKind),
              `Prompt cache: ${cacheText}`,
              cacheKind,
            )}
          </Box>
          {appButtons}
        </Box>
        {draftField}
        </Box>
        {hideButton}
      </Box>
    )
  })
}
