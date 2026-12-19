/** The figures the bar draws, copied from Claude Code's own usage readings. */
export type Gauges = {
  /** Context window fill, 0-100, or null before the first response. */
  context: number | null
  /** 5-hour usage limit used, 0-100, or null when there is no reading. */
  fiveHour: number | null
  /** 7-day usage limit used, 0-100, or null when there is no reading. */
  sevenDay: number | null
  /** When each limit resets (ISO), when known. */
  fiveHourResets: string | null
  sevenDayResets: string | null
}

/** The prompt cache as the bar shows it. */
export type Cache = {
  /** null before the first response. */
  isWarm: boolean | null
  /** Whole minutes left while warm (rounded up). */
  minutesLeft: number
}

/** The Master prompt button's state. */
export type Master = {
  isBusy: boolean
  /** The draft as it was before the last rewrite, for Undo. */
  previous: string | null
}

/**
 * What the mod itself last put in the bar's field (cleared it, or left a
 * rewrite there) and how many times it has: the field is drawn from this
 * alone, never from the person's typing.
 */
export type FieldSet = {
  text: string
  rev: number
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-bar': {
      gauges: Shaped<Gauges>
      cache: Shaped<Cache>
      master: Shaped<Master>
      /** The bar's own draft field, outside the terminal. */
      field: Shaped<string>
      /** What the mod last put in that field; the field is drawn from it. */
      fieldSet: Shaped<FieldSet>
      /** True while the person has closed the bar with its ✕. */
      hidden: Shaped<boolean>
    }
  }
}
