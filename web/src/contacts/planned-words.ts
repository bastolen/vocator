/** The words of what is planned for a contact. */
const en = {
  planned: 'Planned',
  paused: 'Paused',
  failed: 'Needs attention',
  since: (day: string) => `Since ${day}`,
  campaignPaused: 'Campaign paused',
  broadcast: 'Broadcast',
  ifNothingChanges: 'Gets this if nothing changes',
  moreFor: (name: string) => `More for ${name}`,
  toCampaign: 'Go to campaign',
  toBroadcast: 'Go to broadcast',
  timeHidden: 'The time depends on a sensitive field',
  stepHidden: 'You cannot see the step, because it depends on a sensitive field.',
  latest: (when: string) => `${when} at the latest`,
  waitsUntil: (when: string) => `Waits until ${when}`,
  again: (when: string) => `Tries again ${when}`,
};

export type PlannedWords = typeof en;
const nl: PlannedWords = {
  planned: 'Gepland',
  paused: 'Gepauzeerd',
  failed: 'Heeft aandacht nodig',
  since: (day) => `Sinds ${day}`,
  campaignPaused: 'Campagne gepauzeerd',
  broadcast: 'Broadcast',
  ifNothingChanges: 'Krijgt dit als er niets verandert',
  moreFor: (name) => `Meer voor ${name}`,
  toCampaign: 'Naar de campagne',
  toBroadcast: 'Naar de broadcast',
  timeHidden: 'De tijd hangt van een gevoelig veld af',
  stepHidden: 'Je kunt de stap niet zien, omdat die van een gevoelig veld afhangt.',
  latest: (when) => `uiterlijk ${when}`,
  waitsUntil: (when) => `Wacht tot ${when}`,
  again: (when) => `Probeert het opnieuw ${when}`,
};

export const plannedWords = { en, nl };
