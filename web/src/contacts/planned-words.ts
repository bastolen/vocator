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
  takeOut: 'Take out of campaign',
  takeOutTitle: (name: string, campaign: string) => `Take ${name} out of ${campaign}?`,
  takeOutText:
    'Nothing more happens for this person in this campaign, also when they are in it more than once. What already happened stays in the timeline. You cannot undo this.',
  startAgain: 'Whether this person can start again depends on the settings of the campaign.',
  takenOut: (name: string, campaign: string) => `${name} is out of ${campaign}`,
  wasOut: (name: string, campaign: string) => `${name} was not in ${campaign} any more`,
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
  takeOut: 'Uit campagne halen',
  takeOutTitle: (name, campaign) => `${name} uit ${campaign} halen?`,
  takeOutText:
    'Er gebeurt in deze campagne niets meer voor deze persoon, ook als die er meer dan één keer in zit. Wat al gebeurd is, blijft in de tijdlijn staan. Je kunt dit niet ongedaan maken.',
  startAgain: 'Of deze persoon opnieuw kan beginnen, hangt af van de instellingen van de campagne.',
  takenOut: (name, campaign) => `${name} is uit ${campaign} gehaald`,
  wasOut: (name, campaign) => `${name} zat niet meer in ${campaign}`,
  timeHidden: 'De tijd hangt van een gevoelig veld af',
  stepHidden: 'Je kunt de stap niet zien, omdat die van een gevoelig veld afhangt.',
  latest: (when) => `uiterlijk ${when}`,
  waitsUntil: (when) => `Wacht tot ${when}`,
  again: (when) => `Probeert het opnieuw ${when}`,
};

export const plannedWords = { en, nl };
