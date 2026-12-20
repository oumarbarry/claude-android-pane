declare module 'claude-code' {
  interface PluginState {
    'android-pane': { frame: string | null; isLive: boolean; error: string | null }
  }
}
export type Frame = string
