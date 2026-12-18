import { atom, read, update } from 'claude-code'
import type { Hook, Register, SessionUsage } from 'claude-code'

import type { Cache, Gauges, Master } from '../types'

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

function tone(percent: number | null): 'success' | 'warning' | 'error' | 'inactive' {
  if (percent === null) return 'inactive'
  if (percent >= 85) return 'error'
  if (percent >= 60) return 'warning'
  return 'success'
}

const SVG_COLOR = { success: '#3fa66b', warning: '#d99a22', error: '#d9534f', inactive: '#8a8a8a' }

/** A donut ring as an SVG document, filled to `percent`. */
export function ringSvg(percent: number | null): string {
  const r = 9
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, percent ?? 0))
  const color = SVG_COLOR[tone(percent)]
  const dash = ((p / 100) * c).toFixed(2)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` +
    `<circle cx="12" cy="12" r="${r}" fill="none" stroke="#8a8a8a" stroke-opacity="0.3" stroke-width="3"/>` +
    (p > 0
      ? `<circle cx="12" cy="12" r="${r}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" ` +
        `stroke-dasharray="${dash} ${c.toFixed(2)}" transform="rotate(-90 12 12)"/>`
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

function label(percent: number | null): string {
  return percent === null ? '–' : `${Math.round(percent)}%`
}

function resetsIn(iso: string | null, now: number): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!(ms > 0)) return ''
  const h = Math.floor(ms / 3_600_000)
  const d = Math.floor(h / 24)
  if (d >= 1) return `, resets in ${d}d ${h % 24}h`
  const m = Math.ceil((ms % 3_600_000) / 60_000)
  return h >= 1 ? `, resets in ${h}h ${m}m` : `, resets in ${m}m`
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
export const NO_DRAFT_HINT_APP =
  "Master prompt: this app's prompt box can't be read by mods. Type /master followed by your draft instead."
export const NO_DRAFT_HINT = 'Master prompt: type a draft in the prompt box first'

/** The button: reads the draft from the box, rewrites it and puts it back. */
async function masterPrompt($: Api, surface: string): Promise<void> {
  const state = await read($, master)
  if (state.isBusy) return
  const { text: draft } = await $.prompt.read()
  if (!draft.trim()) {
    // Outside the terminal the app draws its own prompt box, which mods cannot read.
    $.ui.toast(surface === 'terminal' ? NO_DRAFT_HINT : NO_DRAFT_HINT_APP, { timeoutMs: 8000 })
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

/** `/master <draft>`: works on every surface, the app's own prompt box included. */
async function masterCommand($: Api, draft: string): Promise<{ text: string; isTextDisplayOnly: true }> {
  if (!draft.trim()) {
    return { text: 'Usage: /master <your draft prompt>', isTextDisplayOnly: true }
  }
  await update($, master, m => ({ ...m, isBusy: true }))
  try {
    const r = await rewrite($, draft)
    if ('error' in r) return { text: `Master prompt: ${r.error}.`, isTextDisplayOnly: true }
    const filled = await $.prompt.fill({ text: r.text, mode: 'replace' })
    if (filled.isFilled) {
      await update($, master, m => ({ ...m, previous: draft }))
      return {
        text: 'Master prompt: the stronger version is in your prompt box. Read it, then send it.',
        isTextDisplayOnly: true,
      }
    }
    // The box could not take it (the app draws its own): offer it as the box's
    // dim suggestion, Tab to take, and show it here, copied, in case neither lands.
    const suggested = await $.prompt.suggest({ text: r.text }).catch(() => ({ isShown: false }))
    const copied = await $.ui.copy({ text: r.text }).catch(() => ({ isCopied: false }))
    const how = [
      suggested.isShown ? 'press Tab in the prompt box to take it' : '',
      copied.isCopied ? 'copied to your clipboard' : '',
    ].filter(Boolean)
    return {
      text: `Master prompt${how.length ? ` (${how.join('; ')})` : ''}:\n\n${r.text}`,
      isTextDisplayOnly: true,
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
    const { Box, Text, Button } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    const g = await read($, gauges)
    const c = await read($, cache)
    const m = await read($, master)
    const now = await $.clock.now()

    const ring = (name: string, percent: number | null, extra = '') => {
      const alt = `${name}: ${label(percent)} used${extra}`
      if (Svg) {
        return (
          <Box key={name} flexDirection="row" alignItems="center" gap="xs">
            <Svg source={ringSvg(percent)} alt={alt} width={18} height={18} />
            <Text size="footnote" tabular>
              {name} {label(percent)}
            </Text>
          </Box>
        )
      }
      return (
        <Text key={name}>
          <Text color={tone(percent)}>{ringGlyph(percent)}</Text> {name}{' '}
          <Text dimColor>{label(percent)}</Text>
        </Text>
      )
    }

    const cacheText =
      c.isWarm === null ? 'cache –' : c.isWarm ? `cache warm ${c.minutesLeft}m` : 'cache cold'
    const cacheColor = c.isWarm === null ? 'inactive' : c.isWarm ? 'success' : 'warning'

    return (
      <Box flexDirection="row" alignItems="center" gap="md" justifyContent="space-between">
        <Box flexDirection="row" alignItems="center" gap="md">
          {ring('ctx', g.context)}
          {ring('5h', g.fiveHour, resetsIn(g.fiveHourResets, now))}
          {ring('7d', g.sevenDay, resetsIn(g.sevenDayResets, now))}
          <Text color={cacheColor}>{Svg ? cacheText : `◆ ${cacheText}`}</Text>
        </Box>
        <Box flexDirection="row" alignItems="center" gap="sm">
          {m.previous !== null && !m.isBusy && (
            <Button key="undo" label="Undo" hotkey="u" onPress={() => undo($)} />
          )}
          <Button
            key="master"
            label={m.isBusy ? 'Rewriting…' : 'Master prompt'}
            hotkey="m"
            onPress={() => masterPrompt($, e.surface)}
          />
        </Box>
      </Box>
    )
  })
}
