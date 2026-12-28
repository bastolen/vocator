/** At which step a campaign paused by itself. */
export interface PauseReason {
  version: number
  step: string
  /** For how many runs it did not work in the last hour. */
  failed: number
}
