import type { Migrations } from '@vocator/plugin-kit/server';

import { users } from './0001-users.ts';
import { saferLogin } from './0002-safer-login.ts';
import { people } from './0003-people.ts';
import { mode } from './0004-mode.ts';
import { activity } from './0005-activity.ts';
import { secondStep } from './0006-second-step.ts';
import { settings } from './0007-settings.ts';
import { emails } from './0008-emails.ts';
import { pictures } from './0009-pictures.ts';
import { themes } from './0010-themes.ts';
import { templateNames } from './0011-template-names.ts';
import { patterns } from './0012-patterns.ts';
import { unpublishedPatterns } from './0013-unpublished-patterns.ts';
import { livePatterns } from './0014-live-patterns.ts';
import { patternCategories } from './0015-pattern-categories.ts';
import { themePatterns } from './0016-theme-patterns.ts';
import { contacts } from './0017-contacts.ts';
import { contactFields } from './0018-contact-fields.ts';
import { mergeSources } from './0019-merge-sources.ts';
import { contactEvents } from './0020-contact-events.ts';
import { duplicateRules } from './0022-duplicate-rules.ts';
import { mergedContacts } from './0024-merged-contacts.ts';
import { emailChangeRequests } from './0025-email-change-requests.ts';
import { contactFieldGroups } from './0026-contact-field-groups.ts';
import { segments } from './0027-segments.ts';
import { searchAccents } from './0028-search-accents.ts';
import { bulkChanges } from './0029-bulk-changes.ts';
import { contactImports } from './0030-contact-imports.ts';
import { importHistory } from './0031-import-history.ts';
import { commandRuns } from './0032-command-runs.ts';
import { apps } from './0033-apps.ts';
import { contactChanges } from './0034-contact-changes.ts';
import { segmentChoicesOfApps } from './0036-segment-choices-of-apps.ts';
import { forms } from './0037-forms.ts';
import { rolesOfApps } from './0039-roles-of-apps.ts';
import { dashboard } from './0040-dashboard.ts';
import { dashboardLayouts } from './0041-dashboard-layouts.ts';
import { oauth } from './0042-oauth.ts';
import { formEntries } from './0043-form-entries.ts';
import { formSteps } from './0044-form-steps.ts';
import { pages } from './0045-pages.ts';
import { coverBlocks } from './0046-cover-blocks.ts';
import { website } from './0047-website.ts';
import { sentEmails } from './0048-sent-emails.ts';
import { formWebsite } from './0049-form-website.ts';
import { pageViews } from './0050-page-views.ts';
import { campaigns } from './0051-campaigns.ts';
import { formActions } from './0052-form-actions.ts';
import { unsubscribing } from './0053-unsubscribing.ts';
import { formEmails } from './0054-form-emails.ts';
import { formApi } from './0055-form-api.ts';
import { broadcasts } from './0056-broadcasts.ts';
import { emailResults } from './0057-email-results.ts';
import { campaignRuns } from './0058-campaign-runs.ts';
import { campaignPauses } from './0059-campaign-pauses.ts';
import { pageCodes } from './0060-page-codes.ts';
import { emailReports } from './0061-email-reports.ts';
import { campaignStarts } from './0062-campaign-starts.ts';
import { campaignExits } from './0063-campaign-exits.ts';
import { domainChecks } from './0064-domain-checks.ts';
import { mailSenders } from './0065-mail-senders.ts';
import { broadcastLimit } from './0066-broadcast-limit.ts';
import { emailApi } from './0067-email-api.ts';
import { bounceMailboxes } from './0068-bounce-mailboxes.ts';
import { pluginThemes } from './0069-plugin-themes.ts';
import { campaignTurns } from './0070-campaign-turns.ts';
import { campaignSpam } from './0071-campaign-spam.ts';
import { campaignWaits } from './0072-campaign-waits.ts';
import { campaignEvents } from './0073-campaign-events.ts';
import { campaignSecrets } from './0074-campaign-secrets.ts';
import { campaignLimit } from './0075-campaign-limit.ts';
import { campaignDeleted } from './0076-campaign-deleted.ts';
import { websiteViews } from './0077-website-views.ts';
import { websiteVisits } from './0078-website-visits.ts';
import { visitDevices } from './0079-visit-devices.ts';
import { recognizedVisitors } from './0080-recognized-visitors.ts';
import { files } from './0081-files.ts';
import { setup } from './0082-setup.ts';
import { visitEvents } from './0083-visit-events.ts';
import { websiteLinks } from './0084-website-links.ts';
import { setupSkipped } from './0085-setup-skipped.ts';
import { landingPageVisitors } from './0086-landing-page-visitors.ts';
import { oneUnsubscribeLine } from './0087-one-unsubscribe-line.ts';
import { linkFixes } from './0088-link-fixes.ts';
import { liveLinkFixes } from './0089-live-link-fixes.ts';
import { testMode } from './0090-test-mode.ts';
import { categories } from './0091-categories.ts';
import { bin } from './0092-bin.ts';
import { scores } from './0093-scores.ts';
import { entryReasons } from './0094-entry-reasons.ts';
import { binContent } from './0095-bin-content.ts';
import { scoreRules } from './0096-score-rules.ts';
import { library } from './0097-library.ts';
import { showDot } from './0098-show-dot.ts';

/**
 * Every change to the database tables, in order. Vocator runs the new ones when it starts, so
 * upgrading needs no extra step. Never change one that has been released: add a new one.
 */
export const migrations: Migrations = {
  '0001-users': users,
  '0002-safer-login': saferLogin,
  '0003-people': people,
  '0004-mode': mode,
  '0005-activity': activity,
  '0006-second-step': secondStep,
  '0007-settings': settings,
  '0008-emails': emails,
  '0009-pictures': pictures,
  '0010-themes': themes,
  '0011-template-names': templateNames,
  '0012-patterns': patterns,
  '0013-unpublished-patterns': unpublishedPatterns,
  '0014-live-patterns': livePatterns,
  '0015-pattern-categories': patternCategories,
  '0016-theme-patterns': themePatterns,
  '0017-contacts': contacts,
  '0018-contact-fields': contactFields,
  '0019-merge-sources': mergeSources,
  '0020-contact-events': contactEvents,
  '0022-duplicate-rules': duplicateRules,
  '0024-merged-contacts': mergedContacts,
  '0025-email-change-requests': emailChangeRequests,
  '0026-contact-field-groups': contactFieldGroups,
  '0027-segments': segments,
  '0028-search-accents': searchAccents,
  '0029-bulk-changes': bulkChanges,
  '0030-contact-imports': contactImports,
  '0031-import-history': importHistory,
  '0032-command-runs': commandRuns,
  '0033-apps': apps,
  '0034-contact-changes': contactChanges,
  '0036-segment-choices-of-apps': segmentChoicesOfApps,
  '0037-forms': forms,
  '0039-roles-of-apps': rolesOfApps,
  '0040-dashboard': dashboard,
  '0041-dashboard-layouts': dashboardLayouts,
  '0042-oauth': oauth,
  '0043-form-entries': formEntries,
  '0044-form-steps': formSteps,
  '0045-pages': pages,
  '0046-cover-blocks': coverBlocks,
  '0047-website': website,
  '0048-sent-emails': sentEmails,
  '0049-form-website': formWebsite,
  '0050-page-views': pageViews,
  '0051-campaigns': campaigns,
  '0052-form-actions': formActions,
  '0053-unsubscribing': unsubscribing,
  '0054-form-emails': formEmails,
  '0055-form-api': formApi,
  '0056-broadcasts': broadcasts,
  '0057-email-results': emailResults,
  '0058-campaign-runs': campaignRuns,
  '0059-campaign-pauses': campaignPauses,
  '0060-page-codes': pageCodes,
  '0061-email-reports': emailReports,
  '0062-campaign-starts': campaignStarts,
  '0063-campaign-exits': campaignExits,
  '0064-domain-checks': domainChecks,
  '0065-mail-senders': mailSenders,
  '0066-broadcast-limit': broadcastLimit,
  '0067-email-api': emailApi,
  '0068-bounce-mailboxes': bounceMailboxes,
  '0069-plugin-themes': pluginThemes,
  '0070-campaign-turns': campaignTurns,
  '0071-campaign-spam': campaignSpam,
  '0072-campaign-waits': campaignWaits,
  '0073-campaign-events': campaignEvents,
  '0074-campaign-secrets': campaignSecrets,
  '0075-campaign-limit': campaignLimit,
  '0076-campaign-deleted': campaignDeleted,
  '0077-website-views': websiteViews,
  '0078-website-visits': websiteVisits,
  '0079-visit-devices': visitDevices,
  '0080-recognized-visitors': recognizedVisitors,
  '0081-files': files,
  '0082-setup': setup,
  '0083-visit-events': visitEvents,
  '0084-website-links': websiteLinks,
  '0085-setup-skipped': setupSkipped,
  '0086-landing-page-visitors': landingPageVisitors,
  '0087-one-unsubscribe-line': oneUnsubscribeLine,
  '0088-link-fixes': linkFixes,
  '0089-live-link-fixes': liveLinkFixes,
  '0090-test-mode': testMode,
  '0091-categories': categories,
  '0092-bin': bin,
  '0093-scores': scores,
  '0094-entry-reasons': entryReasons,
  '0095-bin-content': binContent,
  '0096-score-rules': scoreRules,
  '0097-library': library,
  '0098-show-dot': showDot,
};
