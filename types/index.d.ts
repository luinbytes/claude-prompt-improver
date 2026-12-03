declare module 'claude-code' {
  interface PluginState {
    'prompt-improver': {
      isBusy: boolean
      isArmed: boolean
      isReview: boolean
      improved: string | null
      note: string
    }
  }
}
