export type Mode = 'off' | 'on' | 'busy'
export type Layer = { mode: Mode; n: number }

declare module 'claude-code' {
  interface PluginState {
    'prompt-improver': {
      isBusy: boolean
      isArmed: boolean
      isReview: boolean
      improved: string | null
      note: string
      layers: Layer[]
    }
  }
}
