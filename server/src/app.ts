import { existsSync } from 'node:fs';
import { join } from 'node:path';

import express, {
  Router,
  type ErrorRequestHandler,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { sql, type Kysely } from 'kysely';

import type {
  AttentionRow,
  CampaignStep,
  Comparison,
  CategoryKind,
  ContactAction,
  FormActionRun,
  ContactsMerged,
  Database,
  EmailBlock,
  PageBlock,
  ExportFormat,
  FieldCheck,
  FormQuestion,
  ImportSource,
  MailProvider,
  MergeValues,
  PlannedSource,
  ServerCheck,
  SetupStep,
  SpamCheck,
  Unchecked,
} from '@vocator/plugin-kit/server';

import { activityRouter } from './activity-routes.ts';
import { record, recordPlugins } from './activity.ts';
import { addressesRouter, createAddresses } from './addresses.ts';
import { openAllowedHosts } from './allowed-hosts.ts';
import { tellAboutApps } from './app-notices.ts';
import { appsRouter } from './apps.ts';
import { createAuth } from './auth.ts';
import { createBin, putInBin, type BinKind } from './bin.ts';
import { createMailboxes } from './bounce-mailbox.ts';
import { createBounces } from './bounces.ts';
import { createBroadcasts } from './broadcasts.ts';
import { createBrokenPage, wantsPage, type BrokenPage } from './broken-page.ts';
import { brokenSegments } from './broken-segments.ts';
import { createBulkChanges, type ContactActions } from './bulk-changes.ts';
import { toPluginStart, type PluginStarts } from './campaign-plugin-starts.ts';
import { createCampaignRuns } from './campaign-runs.ts';
import { createCampaignSteps } from './campaign-steps.ts';
import { createStepRuns } from './campaign-work.ts';
import { brokenCampaigns, campaignInBin, campaignsRouter, startSources } from './campaigns.ts';
import { categoriesRouter } from './categories.ts';
import { createCategoryKinds } from './category-kinds.ts';
import { copyCategories, forgetItem } from './category-links.ts';
import { changeScores } from './change-scores.ts';
import { commandsRouter } from './commands-routes.ts';
import type { Terminal } from './config.ts';
import { addEvent } from './contact-events.ts';
import {
  addPluginField,
  contactFieldsRouter,
  fieldInBin,
  type FieldTypes,
} from './contact-fields.ts';
import { contactsRouter, contactWasActive, currentId } from './contacts.ts';
import { crashesRouter } from './crashes.ts';
import { coreAttention, coreParts } from './dashboard-parts.ts';
import { createDashboard, type Source } from './dashboard.ts';
import { compareTables, migrate, sayChanges } from './database.ts';
import { openCountry } from './default-country.ts';
import { openDevices } from './devices.ts';
import { findTxt as askDns, type FindTxt } from './dns.ts';
import { createDomainCheck } from './domain-check.ts';
import { duplicatesRouter } from './duplicates-routes.ts';
import { checkFew, checkSomeContacts, type PluginWays, type Way } from './duplicates.ts';
import { createEmailClicks } from './email-clicks.ts';
import { openFollowing } from './email-following.ts';
import { openLimit } from './email-limit.ts';
import { emailLinksRouter, fixLink } from './email-links.ts';
import { createPacer, openPace } from './email-pace.ts';
import { emailRequestsRouter, ownEmailRequestRouter } from './email-requests.ts';
import { emailResultsRouter } from './email-results.ts';
import type { EmailCheck } from './email-warnings.ts';
import { emailInBin, emailsRouter } from './emails.ts';
import { fail } from './errors.ts';
import { exportRouter, type ExportFormats } from './export-contacts.ts';
import { createFormActions } from './form-actions.ts';
import { createFormCounts } from './form-counts.ts';
import { createEntryWork, entriesRouter } from './form-entries.ts';
import { createPluginQuestions } from './form-questions.ts';
import { formPreviewRouter, publicFormsRouter } from './form-routes.ts';
import { createSpamChecks, createVisits } from './form-visits.ts';
import { openFormWebsites } from './form-websites.ts';
import { brokenForms, formInBin, formsRouter } from './forms.ts';
import { generalRouter } from './general.ts';
import { checkAnswers, refuseOpenRoutes } from './guards.ts';
import { securityHeaders } from './headers.ts';
import { createImportWork } from './import-work.ts';
import { importsRouter, type ImportSources } from './imports.ts';
import { fileInBin, libraryRouter } from './library.ts';
import { pluginProvider } from './mail-providers.ts';
import { mailReportsRouter, openReportAddress } from './mail-reports.ts';
import { mailRouter } from './mail-routes.ts';
import { createMail, openMailSettings, type MailSender, type SendMail } from './mail.ts';
import { mediaRouter, trashedFile } from './media.ts';
import { mergeRouter, type Movers } from './merge-contacts.ts';
import { mergeSourcesRouter } from './merge-sources.ts';
import { connectRouter, oauthPlaces, tokenRouter } from './oauth.ts';
import { createCallSystem } from './outgoing.ts';
import { pluginPath } from './page-plugins.ts';
import { checkPath, openPageSite } from './page-site.ts';
import {
  forSearchEngines,
  notFoundPage,
  brokenPages,
  pageInBin,
  pagesRouter,
  publicPages,
} from './pages.ts';
import { patternInBin, patternsRouter } from './patterns.ts';
import { adminOnly, createAllow, listPermissions } from './permissions.ts';
import { plannedRouter } from './planned.ts';
import { createPluginBlocks } from './plugin-blocks.ts';
import { createPluginPlanned } from './plugin-planned.ts';
import { retirePluginThemes, savePluginThemes } from './plugin-themes.ts';
import {
  importServerPart,
  listPlugins,
  type PluginBlockInfo,
  type PluginCampaignStart,
  type PluginEditorBlock,
  type PluginComparison,
  type PluginBinKind,
  type PluginContactAction,
  type PluginFormAction,
  type PluginContactEvent,
  type PluginExportFormat,
  type PluginFieldType,
  type PluginImportSource,
  type PluginMenu,
  type PluginQuickAction,
  type PluginPart,
  type PluginQuestionInfo,
  type PluginSpamCheck,
} from './plugins.ts';
import { createScoreRules, scoreRulesRouter } from './point-rules.ts';
import { createPublicApi } from './public-api.ts';
import { readPluginPattern, type ReadyPattern } from './ready-patterns.ts';
import { createRedirects, isPage } from './redirects.ts';
import { rolesRouter } from './roles.ts';
import type { PluginRule, PluginRules } from './rule-query.ts';
import { saveContact } from './save-contact.ts';
import { contactScoresRouter } from './score-points.ts';
import { scoreUsesRouter } from './score-uses.ts';
import { readScores, scoresRouter } from './scores.ts';
import { coreGroups } from './search-groups.ts';
import { createSearch, type Group } from './search.ts';
import { createVault, encryptAgain } from './secrets.ts';
import { securityRouter } from './security.ts';
import { segmentInBin, segmentsRouter } from './segments.ts';
import { createSending } from './sending.ts';
import { sentEmailsRouter, viewRouter } from './sent-emails.ts';
import { serverRouter } from './server-status.ts';
import { createSettings, type Env } from './settings.ts';
import { createSetup } from './setup.ts';
import { openShowDot } from './show-dot.ts';
import { sure } from './sure.ts';
import { noticeTestMode } from './test-mode-end.ts';
import { testModeRouter } from './test-mode-routes.ts';
import { openTestMode } from './test-mode.ts';
import { templateInBin, templatesRouter, themeInBin, themesRouter } from './themes.ts';
import { openTimeZone } from './time-zone.ts';
import { timelineRouter } from './timeline.ts';
import { scriptPath } from './tracking-place.ts';
import { trackingRouter } from './tracking-routes.ts';
import { openTracking } from './tracking-settings.ts';
import { createTracker } from './tracking.ts';
import { openUnsubscribeLine } from './unsubscribe-line.ts';
import { unsubscribeRouter } from './unsubscribe-page.ts';
import { setContactable } from './unsubscribing.ts';
import { usersRouter } from './users.ts';
import { trustProxy } from './visitor.ts';
import { cleanUpVisits } from './website-visits.ts';

interface Options {
  db: Kysely<Database>;
  /** The address people open Vocator at. */
  publicUrl: string;
  /** Signs the login cookies. */
  secret: string;
  /** What the names of the cookies start with. */
  cookiePrefix?: string;
  /** What is in .env. It wins from what administrators set in Vocator. */
  env?: Env;
  /** For when no mail server is set, in .env or in Vocator. */
  sendMail?: SendMail;
  /** Who the emails of `sendMail` come from. */
  sender?: MailSender;
  /** Sees every request first. */
  log?: RequestHandler;
  pluginsDir: string;
  /** Whether plugins may change their tables. Without it, one that needs to does not start. */
  updateTables?: boolean;
  /** How people run commands on this server, for the screens. */
  terminal?: Omit<Terminal, 'startStopped'>;
  webDir: string;
  /** After how many days an entry of the activity log is deleted. */
  activityDays: number;
  /** Gets the rules for segments of every plugin that starts. */
  rules?: PluginRules;
  /** How long Vocator waits before it believes that a person clicked, in milliseconds. */
  clickPatience?: number;
  /** Looks in the DNS. */
  findTxt?: FindTxt;
}

/** What the browser gets to know about a plugin. */
interface PluginInfo {
  packageName: string;
  version: string;
  id: string;
  title: string;
  titles: Record<string, string>;
  description: string;
  permissions: string[];
  menu: PluginMenu;
  quickActions: PluginQuickAction[];
  blocks: PluginEditorBlock[];
  questions: PluginQuestionInfo[];
  campaignSteps: PluginBlockInfo[];
  campaignStarts: PluginCampaignStart[];
  spamChecks: PluginSpamCheck[];
  parts: PluginPart[];
  fieldTypes: PluginFieldType[];
  comparisons: PluginComparison[];
  importSources: PluginImportSource[];
  contactEvents: PluginContactEvent[];
  /** What someone can do with many contacts at once. */
  contactActions: PluginContactAction[];
  /** What it puts in the bin. */
  binKinds: PluginBinKind[];
  formActions: PluginFormAction[];
  exportFormats: PluginExportFormat[];
  error: string | null;
  screen: string | null;
  style: string | null;
}

/**
 * Puts the whole server together: the settings, the plugins, the work in the background and all
 * routes.
 */
export async function createApp({
  db,
  publicUrl,
  secret,
  cookiePrefix,
  env = {},
  sendMail,
  sender,
  log,
  pluginsDir,
  updateTables = false,
  terminal = {
    ...{ start: 'pnpm ', scheduled: 'pnpm ' },
    ...{ restart: null, applyEnv: null, folder: null },
  },
  webDir,
  activityDays,
  rules = new Map(),
  clickPatience,
  findTxt = askDns,
}: Options) {
  const vault = createVault(secret);
  const settings = createSettings(db, vault, env);
  const country = openCountry(settings);
  const mailSettings = openMailSettings(settings, db);
  const timeZone = openTimeZone(settings);
  const showDot = openShowDot(settings);
  const formWebsites = openFormWebsites(settings);
  const allowedHosts = openAllowedHosts(settings);
  const pageSite = openPageSite(settings, { publicUrl, secret });
  const tracking = openTracking(settings);
  const pace = openPace(settings);
  const following = openFollowing(settings);
  const limit = openLimit(settings, timeZone.current);
  const unsubscribeLine = openUnsubscribeLine(settings, country);
  const { currentLine } = unsubscribeLine;
  const testMode = openTestMode(settings);
  await noticeTestMode(db, testMode);
  const callSystem = createCallSystem(allowedHosts.current, testMode);
  const mail = createMail(mailSettings, testMode, sendMail, sender);
  const auth = createAuth({ db, publicUrl, secret, mail, cookiePrefix });
  const setup = createSetup({
    hasMail: async () => Boolean(await mailSettings.find()),
    ...{ db, timeZone, country, mail, tracking, publicUrl, terminal, cookiePrefix },
  });
  await encryptAgain(db, vault);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  if (log) {
    app.use(log);
  }
  app.use(securityHeaders(publicUrl, webDir));
  const brokenPage = createBrokenPage(db, pageSite);
  await brokenPage.refresh();

  // Before the landing pages get an address of their own, Vocator checks that it is behind it.
  app.get(checkPath, (request, response) => {
    response.set('Cache-Control', 'no-store').type('text').send(pageSite.prove(request));
  });
  /**
   * What there is at the address that is only for landing pages. A tag manager can load any script
   * there, so nobody can sign in, and there are no screens and no data. Something new for visitors has
   * to be added here too.
   */
  const forVisitors = Router();
  app.use(async (request, response, next) => {
    if (await pageSite.isHere(request)) {
      return forVisitors(request, response, next);
    }
    next();
  });

  // Something new outside these that needs the address of the visitor has to be added here.
  const addresses = createAddresses(db, env);
  app.use(['/auth', '/api', '/e', scriptPath], addresses.findVisitor);
  forVisitors.use(addresses.findVisitor);
  // Before everything under /auth, so there is no way around it.
  app.use('/auth', addresses.keepOut);

  // The pictures and PDFs in emails. Everyone who gets an email has to see them, from any address.
  const media = mediaRouter(db);
  app.get(
    '/media/trashed/:name',
    addresses.findVisitor,
    trashedFile(db, async (request, response) => (await auth.findUser(request, response)).user),
  );
  app.use('/media', media);
  forVisitors.use('/media', media);
  // An email in the browser, for who got it. Only the link in that email leads there.
  app.use('/v', viewRouter(db, publicUrl, pageSite));
  /** Whether someone is logged in here. */
  const isColleague = async (request: Request, response: Response) =>
    Boolean(request.headers.cookie && (await auth.findUser(request, response)).user);
  const devices = openDevices(secret);
  const movers: Movers = new Map();
  const fieldTypes: FieldTypes = new Map();
  const ways: PluginWays = new Map();
  // Plugins start later, and add their kinds then.
  const scoreRules = createScoreRules({
    timeZone: timeZone.current,
    following: following.current,
  });
  app.use('/unsubscribe', unsubscribeRouter(db, scoreRules));
  // The script for websites, and the views that it sends. Every visitor has to get it, from any address.
  const tracker = createTracker({
    ...{ db, publicUrl, pageSite, isColleague, devices, movers, finding: { fieldTypes, ways } },
    ...{ settings: tracking, timeZone: timeZone.current, scores: scoreRules },
  });
  app.use(scriptPath, tracker.router);
  forVisitors.use(scriptPath, tracker.router);
  // Where the links in emails go, which count clicks.
  const emailClicks = createEmailClicks({
    ...{ db, pageSite, isColleague, devices, forLink: tracker.forLink },
    scores: scoreRules,
    patience: clickPatience,
  });
  app.use('/r', emailClicks.router);
  // Where mail services tell what happened to an email. The address has a secret in it.
  const bounces = createBounces(db, scoreRules);
  const mailboxes = createMailboxes({
    ...{ db, settings: mailSettings, bounces, patience: clickPatience },
  });
  const reportAddress = openReportAddress(settings, publicUrl);
  app.use(
    '/webhooks/mail',
    mailReportsRouter({
      ...{ db, settings: mailSettings, address: reportAddress, bounces },
      opened: emailClicks.reported,
      patience: clickPatience,
    }),
  );

  // Browsers say which site a change comes from. Refuse other sites, which could abuse a login.
  const { origin } = new URL(publicUrl);
  app.use('/auth/api', (request, _response, next) => {
    const from = request.headers.origin;
    if (from && from !== origin && !['GET', 'HEAD'].includes(request.method)) {
      throw fail(403, `Open Vocator at ${publicUrl}. To use another address, set PUBLIC_URL.`);
    }
    next();
  });

  // Only these parts of Better Auth are open. There is no way to sign up.
  app.post(
    [
      '/auth/api/auth/sign-in/email',
      '/auth/api/auth/sign-out',
      '/auth/api/auth/request-password-reset',
      // The second step, for someone who gave the right password.
      '/auth/api/auth/two-factor/verify-totp',
      '/auth/api/auth/two-factor/verify-backup-code',
      '/auth/api/auth/two-factor/send-otp',
      '/auth/api/auth/two-factor/verify-otp',
      '/auth/api/auth/passkey/verify-authentication',
    ],
    auth.handler,
  );
  app.get('/auth/api/auth/passkey/generate-authenticate-options', auth.handler);
  app.post('/auth/api/auth/change-password', auth.requireLogin, auth.changePassword);
  // These can be long. This comes first, because the other one refuses it.
  const long = ['emails', 'patterns', 'forms', 'pages', 'campaigns'].map(
    (name) => `/auth/api/${name}`,
  );
  app.use(long, express.json({ limit: '2mb' }));
  app.use('/auth/api', express.json());

  // Apps get their tokens here, from any address. They prove who they are with a code and a secret.
  app.use('/api/oauth', tokenRouter({ db, auth, publicUrl }));
  app.get('/.well-known/oauth-authorization-server', (_request, response) => {
    response.json(oauthPlaces(publicUrl));
  });

  app.get('/api/health', async (_request, response) => {
    await sql`select 1`.execute(db);
    response.json({ status: 'ok' });
  });

  // The first thing a browser asks: who am I?
  app.get('/auth/api/session', async (request, response) => {
    const found = await auth.findUser(request, response);
    const { user, settingUp = null, mode = null } = found;
    const needsSetup = !user && !settingUp && !(await auth.hasUsers());
    response.json({
      user,
      settingUp,
      mode,
      needsSetup,
      setup: needsSetup
        ? await setup.firstSteps()
        : await setup.stepsFor(user ?? settingUp, setup.isReopened(request)),
      setupReopened: Boolean(user?.admin) && setup.isReopened(request),
      canEmail: await mail.canSend(),
      testMode: Boolean(user) && (await testMode.current()).isOn,
      showDot: found.showDot ?? true,
      dotForEveryone: await showDot.current(),
      terminal: user && { start: terminal.start, restart: terminal.restart },
    });
  });

  // For the first visitor of a new Vocator. It refuses everyone after the first user.
  app.post('/auth/api/setup', auth.setUp);
  app.use('/auth/api/setup', auth.requireLogin, setup.router);

  // For people with a link to choose a password. They are not logged in yet.
  app.post('/auth/api/link', auth.showLink);
  app.post('/auth/api/link/use', auth.usePasswordLink);

  // An administrator without a second step can only use these, to set one up.
  app.post('/auth/api/session/confirm', auth.requirePerson, auth.confirmPassword);
  const security = securityRouter({
    ...{ db, auth, vault, mail },
    allow: createAllow([]),
  });
  refuseOpenRoutes(security);
  app.use('/auth/api/security', auth.requirePerson, checkAnswers, security);

  // Everything below is only for people who are logged in. Each route in `api` also says who of them
  // may use it, or Vocator does not start.
  const api = express.Router();
  app.use('/auth/api', auth.requireLogin, checkAnswers, api);
  app.use('/auth/plugin-files', auth.requireLogin);

  const installed = listPlugins(pluginsDir);
  await recordPlugins(db, installed);
  await retirePluginThemes(db, installed);
  const groups = listPermissions(installed);
  const allow = createAllow(groups);
  api.use('/crashes', crashesRouter({ allow }));
  // These can change the default theme, which that page has the look of.
  api.use(['/themes', '/bin'], ({ method }, response, next) => {
    if (method !== 'GET') {
      response.on('finish', () => void brokenPage.refresh());
    }
    next();
  });
  api.put('/account', allow('signed-in'), auth.changeAccount);
  api.put('/account/mode', allow('signed-in'), auth.changeMode);
  api.put('/account/dot', allow('signed-in'), auth.changeShowDot);
  api.use('/account/email-request', ownEmailRequestRouter({ db, auth, allow, mail, publicUrl }));
  api.use('/users/email-requests', emailRequestsRouter({ db, auth, allow }));
  api.use('/users', usersRouter({ db, auth, allow, mail, groups }));
  // Plugins start later, and add their types of fields then.
  const zone = timeZone.current;
  const actions: ContactActions = new Map();
  const { confirmChanges } = auth;
  /** The change itself is saved by then, so a mistake here only means that `duplicate:find` does it. */
  const checkNow = async () =>
    checkFew(db, ways, await country.current()).catch((error) =>
      console.error('Could not look for duplicate contacts.', error),
    );
  const bulk = createBulkChanges({
    ...{ db, allow, confirmChanges, rules, timeZone: zone, country: country.current },
    ...{ actions, checkFew: checkNow },
    addToCampaign: async (db, campaign, who) =>
      (await campaigns.startByHand(db, campaign, who)).filter((result) =>
        ['started', 'kept'].includes(result),
      ).length,
  });
  api.use('/contacts/bulk', bulk.router);
  const formats: ExportFormats = new Map();
  api.use(
    '/contacts/export',
    exportRouter({
      ...{ db, allow, confirmChanges, rules, timeZone: zone },
      ...{ country: country.current, formats },
    }),
  );
  api.use(
    '/contacts',
    contactsRouter({
      ...{ db, allow, fieldTypes, ways, rules, timeZone: zone, country: country.current },
      ...{ following: following.current, scores: scoreRules },
    }),
  );
  api.use(
    '/duplicates',
    duplicatesRouter({ db, allow, ways, country: country.current, checkFew: checkNow }),
  );
  api.use('/contacts', timelineRouter({ db, allow, rules }));
  api.use('/contacts', mergeRouter({ db, allow, ways, movers, rules }));
  api.use('/contacts', contactScoresRouter({ db, allow, timeZone: zone }));
  api.use('/scores', scoreRulesRouter({ db, allow, rules: scoreRules }));
  api.use('/scores', scoresRouter({ db, allow, rules: scoreRules }));
  const importSources: ImportSources = new Map();
  const imports = createImportWork(db, { fieldTypes, ways, rules, mail, publicUrl });
  api.use('/imports', importsRouter({ db, allow, sources: importSources, work: imports, rules }));
  api.use('/contact-fields', contactFieldsRouter({ db, allow, fieldTypes, checkFew: checkNow }));
  api.use(
    '/segments',
    segmentsRouter({
      ...{ db, allow, rules, timeZone: timeZone.current },
      following: following.current,
    }),
  );
  // Plugins start later, and add their blocks then.
  const maker = {
    ...{ publicUrl, plugins: createPluginBlocks() },
    sites: async () => [publicUrl, (await pageSite.current()).address],
  };
  const emailChecks: EmailCheck[] = [];
  api.use(
    '/emails',
    emailsRouter({
      db,
      allow,
      maker,
      mail,
      timeZone: zone,
      currentLine,
      following: following.current,
      checks: emailChecks,
    }),
  );
  api.use('/emails', emailResultsRouter({ db, allow, timeZone: zone }));
  api.use('/emails', emailLinksRouter({ db, allow, maker }));
  const pacer = createPacer(db, pace.current);
  const sending = createSending({
    ...{ db, maker, pageSite, mail, timeZone: zone, currentLine, pacer, bounces },
    ...{ following: following.current, limit: limit.today, testMode },
  });
  const broadcasts = createBroadcasts({
    ...{ db, allow, rules, mail, sending, bounces, publicUrl },
    ...{ pace: pace.current, limit: limit.today, testMode },
  });
  api.use('/broadcasts', broadcasts.router);
  api.use('/contacts', sentEmailsRouter({ db, allow, mail, sending, publicUrl }));
  api.use('/patterns', patternsRouter({ db, allow, maker }));
  const questions = createPluginQuestions();
  const spamChecks = createSpamChecks();
  // Plugins start later, and add their steps then.
  const steps = createCampaignSteps(
    createStepRuns({
      ...{ sending, rules, timeZone: zone, fieldTypes, ways, maker, mail, publicUrl },
      ...{ vault, callSystem },
    }),
  );
  api.use('/scores', scoreUsesRouter({ db, allow, steps }));
  const starts: PluginStarts = new Map();
  const campaigns = createCampaignRuns({
    ...{ db, steps, starts, rules, timeZone: zone, mail, publicUrl },
  });
  const counts = createFormCounts(db, zone);
  const formActions = createFormActions({ db, mail, sending, publicUrl, rules, timeZone: zone });
  const entries = createEntryWork({
    ...{ db, fieldTypes, ways, questions, counts, actions: formActions, checkFew: checkNow },
    startCampaigns: campaigns.startWithForm,
    ...{
      startSpam: campaigns.startWithSpam,
      endSpam: campaigns.endSpam,
      movers,
      scores: scoreRules,
    },
  });
  api.use(
    '/forms',
    formsRouter({
      ...{ db, allow, questions, counts, actions: formActions, maker },
      websites: formWebsites.current,
    }),
  );
  api.use('/forms', formPreviewRouter({ db, allow, questions }));
  api.use('/forms', entriesRouter({ db, allow, work: entries, confirmChanges, timeZone: zone }));
  // For visitors of websites, so everyone can open what is under /e, from any address.
  const visits = createVisits(secret);
  const publicForms = publicFormsRouter({
    ...{ db, visits, counts, questions, spamChecks, websites: formWebsites.current, pageSite },
    ...{ work: entries, findBrowser: tracker.findBrowser },
  });
  app.use('/e', publicForms);
  forVisitors.use('/e', publicForms);
  api.use('/pages', pagesRouter({ db, allow, maker, pageSite, timeZone: zone }));
  api.use(
    '/campaigns',
    campaignsRouter({
      ...{ db, allow, steps, starts, questions, rules, timeZone: zone },
      ...{ runs: campaigns, maker, mail, currentLine, following: following.current },
      ...{ vault, hosts: allowedHosts.current },
    }),
  );
  // Plugins start later, and add their lines then.
  const pluginPlanned = createPluginPlanned();
  api.use(
    '/contacts',
    plannedRouter({ db, allow, from: { campaigns, broadcasts }, plugins: pluginPlanned }),
  );
  api.use(
    '/merge-sources',
    mergeSourcesRouter(db, maker.plugins.sources, (id) => startSources(db, questions, starts, id)),
  );
  // Plugins start later, and add their kinds then.
  const categoryKinds = createCategoryKinds();
  api.use('/categories', categoriesRouter({ db, allow, kinds: categoryKinds }));
  const bin = createBin({ db, allow });
  [
    ...[emailInBin, formInBin, pageInBin, campaignInBin, segmentInBin],
    ...[patternInBin, templateInBin, themeInBin, fileInBin, fieldInBin(checkNow)],
  ].forEach(bin.add);
  api.use('/bin', bin.router);
  api.use('/files', libraryRouter({ db, allow, maker }));
  api.use('/themes', themesRouter({ db, allow, plugins: installed }));
  api.use('/templates', templatesRouter({ db, allow, maker }));
  api.use('/roles', adminOnly, auth.confirmChanges, rolesRouter(db, groups));
  api.use('/test-mode', adminOnly, auth.confirmChanges, testModeRouter({ db, testMode }));
  api.use('/addresses', adminOnly, auth.confirmChanges, addressesRouter(db, addresses));
  api.use('/commands', commandsRouter(db, allow));
  api.use('/server', adminOnly, serverRouter(db, env, settings, terminal.applyEnv));
  const domains = createDomainCheck({ db, allow, settings, mail: mailSettings, findTxt });
  // Plugins start later, and add their parts then.
  const dashboard = createDashboard({
    ...{ db, allow, timeZone: zone },
    ...{
      parts: coreParts(activityDays, installed),
      attention: coreAttention(domains, tracking.read, maker, {
        segments: () => brokenSegments(db, rules),
        forms: () => brokenForms(db, { questions, actions: formActions, maker }),
        pages: () => brokenPages(db, maker),
        campaigns: () =>
          brokenCampaigns({
            ...{ db, steps, starts, questions, rules, timeZone: zone },
            ...{ following: following.current, hosts: allowedHosts.current, maker },
          }),
      }),
    },
  });
  api.use('/dashboard', dashboard.router);
  // Plugins start later, and add their groups then.
  const search = createSearch({ db, allow, groups: coreGroups(installed, country.current) });
  api.use('/search', search.router);
  // Plugins start later, and add their requests then.
  const publicApi = createPublicApi({
    ...{ db, groups, publicUrl, pageSite, fieldTypes, ways, rules },
    ...{ country: country.current, checkFew: checkNow, plugins: maker.plugins, activityDays },
    timeZone: zone,
    ...{ auth, mail, sending, broadcasts, questions, entries, campaigns, testMode },
    ...{ categoryKinds, scores: scoreRules },
  });
  api.use('/connect', connectRouter({ db, auth, allow, groups, publicUrl }));
  api.use(
    '/apps',
    appsRouter({ db, allow, confirmChanges, groups, publicApi, publicUrl, timeZone: zone }),
  );
  api.use(
    '/general',
    generalRouter({
      ...{ db, allow, timeZone, country, formWebsites, allowedHosts, unsubscribeLine, showDot },
      checkFew: checkNow,
    }),
  );
  api.use(
    '/tracking',
    trackingRouter({ db, allow, publicUrl, pageSite, tracking, timeZone: zone, confirmChanges }),
  );
  api.use(
    '/mail',
    mailRouter({
      ...{
        db,
        auth,
        allow,
        settings: mailSettings,
        pace,
        following,
        limit,
        reportAddress,
        domains,
        mailboxes,
      },
    }),
  );
  api.use(
    '/activity',
    activityRouter({ db, allow, groups, plugins: installed, days: activityDays }),
  );

  const plugins: PluginInfo[] = [];
  // Everyone needs the plugins for the menu. What went wrong with one is not for everyone.
  api.get('/plugins', allow('signed-in'), ({ user }, response) => {
    if (user.may('plugins.view')) {
      return void response.json(plugins);
    }
    response.json(
      plugins.map((plugin) => ({ ...plugin, error: plugin.error && 'It did not start.' })),
    );
  });
  refuseOpenRoutes(api);

  for (const plugin of installed) {
    const {
      packageName,
      version,
      id,
      title,
      titles,
      description,
      permissions,
      activity,
      menu,
      blocks,
      questions: ownQuestions,
      campaignSteps,
      campaignStarts,
      scoreRules: ownScoreRules,
      spamChecks: ownSpamChecks,
      parts,
      setupSteps,
      quickActions,
      fieldTypes: ownTypes,
      contactEvents,
      contactActions,
      binKinds,
      formActions: ownFormActions,
      exportFormats,
      mergeSources,
      comparisons,
      rules: ownRules,
      importSources: ownSources,
      problem = null,
      serverFile,
      screenDir,
      pageDir,
    } = plugin;
    let error: string | null = problem;
    const checks = new Map<string, FieldCheck>();
    const runs = new Map<string, ContactAction>();
    const formRuns = new Map<string, FormActionRun>();
    const ownBin = new Map<string, Pick<BinKind, 'restore' | 'erase'>>();
    const writers = new Map<string, ExportFormat>();
    const ownWays = new Map<string, Comparison>();
    const values = new Map<string, PluginRule>();
    const readers = new Map<string, ImportSource>();
    const dashboardParts = new Map<string, Source>();
    const attention: Source<AttentionRow[]>[] = [];
    const plans = new Map<string, PlannedSource>();
    const ownKinds = new Map<string, CategoryKind>();
    const searchGroups: Group[] = [];
    const setupParts = new Map<string, SetupStep>();
    const serverChecks = new Map<string, ServerCheck>();
    const holds: Parameters<typeof sending.holdBack>[0][] = [];
    const ownChecks: EmailCheck[] = [];
    const tells: Parameters<typeof sending.whenSent>[0][] = [];
    const bounceTells: Parameters<typeof bounces.whenBounced>[0][] = [];
    const clickTells: Parameters<typeof emailClicks.whenClicked>[0][] = [];
    const visitTells: Parameters<typeof tracker.whenVisited>[0][] = [];
    const fillers = new Map<string, MergeValues>();
    if (!problem) {
      try {
        await savePluginThemes(db, plugin);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    }
    if (error) {
      console.error(`Plugin ${packageName} did not start. ${error}`);
    } else if (serverFile) {
      try {
        const start = await importServerPart(serverFile);
        const router = express.Router();
        let provider: MailProvider | undefined;
        let mover: ContactsMerged | undefined;
        const checkRule = (key: string, isEvent: boolean) => {
          const rule = ownRules.find(({ on }) => on === `${id}:${key}`);
          if (!rule || (rule.kind === 'event') !== isEvent) {
            const type = isEvent ? ' with the type "event"' : '';
            throw new Error(`"${key}" is not under "rules"${type} in the package.json.`);
          }
        };
        const checkBinKind = (key: string) => {
          if (!binKinds.some((known) => known.key === key)) {
            throw new Error(`"${key}" is not under "binKinds" in the package.json.`);
          }
        };
        const own = new Map<string, EmailBlock<Unchecked>>();
        const onPages = new Map<string, PageBlock<Unchecked>>();
        const patterns = new Map<string, ReadyPattern>();
        const asked = new Map<string, FormQuestion<Unchecked>>();
        const guards = new Map<string, SpamCheck>();
        const ownSteps = new Map<string, CampaignStep<Unchecked>>();
        await start({
          router,
          db,
          allow,
          contactWasActive,
          currentContactId: currentId,
          whenContactsMerge(move) {
            if (mover) {
              throw new Error('A plugin can use whenContactsMerge once.');
            }
            mover = move;
          },
          callSystem,
          async readTestMode() {
            const { isOn, sendsData } = await testMode.current();
            return { isOn, sendsData: !isOn || sendsData };
          },
          saveContact: (db, details) =>
            saveContact(db, details, { fieldTypes, ways, plugin: title }),
          changeScores: async (db, contactId, change) => {
            const by = { plugin: title, timeZone: zone };
            return (await changeScores(db, contactId, change, by)).scores;
          },
          readScores: async (db) =>
            (await readScores(db)).map(({ name, title }) => ({ name, title })),
          setContactable: (db, contactId, way, reason) =>
            setContactable(db, contactId, way, {
              ...{ reason, details: { plugin: title }, scores: scoreRules },
            }),
          async sendEmail({ contactId, emailId, why, once }) {
            const source = { type: 'plugin' as const, id, name: title, why };
            const own = once === undefined ? undefined : `${id}:${once}`;
            const { status, ...sent } = await sending.send({
              contactId,
              emailId,
              source,
              once: own,
            });
            return { id: sent.id, status, ...(sent.problem && { problem: sent.problem }) };
          },
          async fixEmailLink({ emailId, link, address, draft, userId }) {
            const user =
              userId &&
              (await db
                .selectFrom('users')
                .select('name')
                .where('id', '=', userId)
                .executeTakeFirst());
            return fixLink(db, maker, {
              ...{ id: emailId, now: link, address: address.trim(), draft, note: 'Link fixed' },
              by: { userId, name: user ? user.name : title, plugin: title },
            });
          },
          holdBackEmails(check) {
            holds.push(async (db, email) => {
              const hold = await check(db, email);
              return hold && { ...hold, plugin: title };
            });
          },
          addEmailWarning: (key, check) =>
            void ownChecks.push({ key: `${id}:${key}`, plugin: title, check }),
          whenEmailSent: (tell) => void tells.push(tell),
          whenEmailClicked: (tell) => void clickTells.push(tell),
          whenContactVisits: (tell) => void visitTells.push(tell),
          addVisit: (visit) => tracker.addVisit(visit, { id, title }),
          recognizeVisitor: (visitor) => tracker.recognizeVisitor(visitor, title),
          whenEmailBounced: (tell) => void bounceTells.push(tell),
          addMergeValues(source, read) {
            if (!mergeSources.some((known) => known.id === source)) {
              throw new Error(`"${source}" is not under "mergeSources" in the package.json.`);
            }
            fillers.set(source, read);
          },
          addComparison(key, comparison) {
            if (!comparisons.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "comparisons" in the package.json.`);
            }
            ownWays.set(key, comparison);
          },
          addImportSource(key, source) {
            if (!ownSources.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "importSources" in the package.json.`);
            }
            readers.set(key, source);
          },
          async addContactEvent(db, { contactId, kind, userId, at, what, detail, why }) {
            if (!contactEvents.some(({ key }) => key === kind)) {
              throw new Error(`"${kind}" is not under "contactEvents" in the package.json.`);
            }
            const details = { what, detail, why };
            const now = await currentId(db, contactId);
            return addEvent(db, { contactId: now, kind: `${id}:${kind}`, userId, at, details });
          },
          addContactField: (field) => addPluginField(db, { id, title, types: ownTypes }, field),
          checkFieldType(key, check) {
            if (!ownTypes.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "fieldTypes" in the package.json.`);
            }
            checks.set(key, check);
          },
          addContactRule(key, value) {
            checkRule(key, false);
            values.set(`${id}:${key}`, { value });
          },
          addContactEventRule(key, event) {
            checkRule(key, true);
            values.set(`${id}:${key}`, { event });
          },
          addContactAction(key, run) {
            if (!contactActions.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "contactActions" in the package.json.`);
            }
            runs.set(key, run);
          },
          addBinKind(key, kind) {
            checkBinKind(key);
            ownBin.set(key, kind);
          },
          moveToBin(db, { kind, userId, ...item }) {
            checkBinKind(kind);
            return putInBin(db, { ...item, kind: `${id}:${kind}` }, { userId });
          },
          addFormAction(key, run) {
            if (!ownFormActions.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "formActions" in the package.json.`);
            }
            formRuns.set(key, run);
          },
          addExportFormat(key, write) {
            if (!exportFormats.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "exportFormats" in the package.json.`);
            }
            writers.set(key, write);
          },
          async record(db, entry) {
            const kind = `${id}:${entry.kind}` as const;
            if (!activity.some((known) => known.kind === kind)) {
              throw new Error(`"${entry.kind}" is not under "activity" in the package.json.`);
            }
            await record(db, { ...entry, kind });
          },
          async migrate(migrations) {
            const table = `plugin_${id.replaceAll('-', '_')}_migrations`;
            const tables = await compareTables(db, table, migrations);
            if (tables === 'newer') {
              throw new Error(
                'Its tables are of a newer version of this plugin. Add that version.',
              );
            }
            if (updateTables) {
              const changes = await migrate(db, table, migrations);
              if (changes) {
                console.log(`Updated the tables of the plugin ${title}: ${sayChanges(changes)}.`);
              }
            } else if (tables !== 'same') {
              throw new Error(
                `Its tables are not up to date. Run this command, and then restart Vocator: ${terminal.start}database:migrate`,
              );
            }
          },
          addDashboardPart(key, source) {
            const part = parts.find(
              (known) => known.key === key && known.place === 'dashboard.part',
            );
            if (!part) {
              throw new Error(`"${key}" is not a part of the dashboard in the package.json.`);
            }
            const { permission, default: isDefault } = part;
            // Throws when one of them does not exist.
            source.dependsOn?.forEach((key) => allow(key));
            dashboardParts.set(key, {
              ...source,
              ...{ id: `${id}:${key}`, version, permission, isDefault },
            });
          },
          addAttention(key, source) {
            // Throws when one of them does not exist.
            const { permission, dependsOn = [] } = source;
            for (const key of [...(permission ? [permission] : []), ...dependsOn]) {
              allow(key);
            }
            attention.push({ ...source, id: `attention/${id}:${key}`, version });
          },
          addPlanned(key, source) {
            if (source.permission) {
              // Throws when it does not exist.
              allow(source.permission);
            }
            plans.set(key, source);
          },
          addCategoryKind(key, kind) {
            // Throws when one of them does not exist.
            allow(kind.permission);
            if (kind.editPermission) {
              allow(kind.editPermission);
            }
            ownKinds.set(key, kind);
          },
          forgetCategoryItem: (db, key, item) => forgetItem(db, `${id}:${key}`, item),
          copyCategories: (db, key, from, to) => copyCategories(db, `${id}:${key}`, from, to),
          addSearchGroup(key, group) {
            if (group.permission) {
              // Throws when it does not exist.
              allow(group.permission);
            }
            searchGroups.push({ ...group, id: `${id}:${key}`, admin: false });
          },
          addSetupStep(key, step) {
            if (!setupSteps.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "setupSteps" in the package.json.`);
            }
            setupParts.set(key, step);
          },
          addServerCheck(key, check) {
            serverChecks.set(key, check);
          },
          addApiRequest: (key, request) => publicApi.add(key, request, { id, title }),
          addMailProvider(added) {
            if (provider) {
              throw new Error('A plugin can add one mail provider.');
            }
            provider = added;
          },
          addEmailBlock(key, block) {
            if (!blocks.some((known) => known.key === key && known.on.includes('email'))) {
              throw new Error(`"${key}" is not under "blocks" in the package.json.`);
            }
            own.set(key, block);
          },
          addPageBlock(key, block) {
            if (!blocks.some((known) => known.key === key && known.on.includes('page'))) {
              throw new Error(`"${key}" is not under "blocks" for "page" in the package.json.`);
            }
            onPages.set(key, block);
          },
          addFormQuestion(key, question) {
            if (!ownQuestions.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "questions" in the package.json.`);
            }
            asked.set(key, question);
          },
          addCampaignStep(key, step) {
            if (!campaignSteps.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "campaignSteps" in the package.json.`);
            }
            ownSteps.set(key, step);
          },
          async startCampaigns(db, key, start) {
            if (!campaignStarts.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "campaignStarts" in the package.json.`);
            }
            await campaigns.startWithPlugin(db, `${id}:${key}`, start);
          },
          async giveScorePoints(db, key, { contactId, event }) {
            if (!ownScoreRules.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "scoreRules" in the package.json.`);
            }
            await scoreRules.give(db, contactId, [{ kind: `${id}:${key}` }], event);
          },
          addSpamCheck(key, check) {
            if (!ownSpamChecks.some((known) => known.key === key)) {
              throw new Error(`"${key}" is not under "spamChecks" in the package.json.`);
            }
            guards.set(key, check);
          },
          addEmailPattern(key, pattern) {
            patterns.set(key, readPluginPattern(key, pattern, { id, title, titles, blocks }));
          },
        });
        refuseOpenRoutes(router);
        const noWay = comparisons.find(({ key }) => !ownWays.has(key));
        if (noWay) {
          throw new Error(`server.ts does not add the comparison "${noWay.key}".`);
        }
        const noReader = ownSources.find(({ key }) => !readers.has(key));
        if (noReader) {
          throw new Error(`server.ts does not add the import source "${noReader.key}".`);
        }
        const noPart = parts.find(
          ({ place, key }) => place === 'dashboard.part' && !dashboardParts.has(key),
        );
        if (noPart) {
          throw new Error(`server.ts does not add the dashboard part "${noPart.key}".`);
        }
        const noSetupStep = setupSteps.find(({ key }) => !setupParts.has(key));
        if (noSetupStep) {
          throw new Error(`server.ts does not add the step of the setup "${noSetupStep.key}".`);
        }
        const missing = blocks.find(
          ({ key, on }) =>
            (on.includes('email') && !own.has(key)) || (on.includes('page') && !onPages.has(key)),
        );
        if (missing) {
          throw new Error(`server.ts does not add the block "${missing.key}".`);
        }
        const noQuestion = ownQuestions.find(({ key }) => !asked.has(key));
        if (noQuestion) {
          throw new Error(`server.ts does not add the question "${noQuestion.key}".`);
        }
        const noStep = campaignSteps.find(({ key }) => !ownSteps.has(key));
        if (noStep) {
          throw new Error(`server.ts does not add the campaign step "${noStep.key}".`);
        }
        const noCheck = ownSpamChecks.find(({ key }) => !guards.has(key));
        if (noCheck) {
          throw new Error(`server.ts does not add the spam check "${noCheck.key}".`);
        }
        const noRule = ownRules.find(({ on }) => !values.has(on));
        if (noRule) {
          throw new Error(`server.ts does not add the rule "${noRule.title}".`);
        }
        const noAction = contactActions.find(({ key }) => !runs.has(key));
        if (noAction) {
          throw new Error(`server.ts does not add the action "${noAction.title}".`);
        }
        const noKind = binKinds.find(({ key }) => !ownBin.has(key));
        if (noKind) {
          throw new Error(`server.ts does not add the kind "${noKind.title}" for the bin.`);
        }
        const noFormAction = ownFormActions.find(({ key }) => !formRuns.has(key));
        if (noFormAction) {
          throw new Error(`server.ts does not add the form action "${noFormAction.title}".`);
        }
        const noWriter = exportFormats.find(({ key }) => !writers.has(key));
        if (noWriter) {
          throw new Error(`server.ts does not add the export format "${noWriter.title}".`);
        }
        for (const [key, block] of own) {
          maker.plugins.add(id, key, block);
        }
        for (const { key, script, websites } of blocks) {
          const block = onPages.get(key);
          if (block) {
            maker.plugins.addPage(key, { plugin: id, block, script, websites });
          }
        }
        for (const { key, base } of ownQuestions) {
          questions.add(id, key, { ...sure(asked.get(key)), base });
        }
        for (const [key, step] of ownSteps) {
          steps.add(`${id}:${key}`, step);
        }
        for (const [key, check] of guards) {
          spamChecks.add(`${id}:${key}`, check);
        }
        maker.plugins.patterns.push(...patterns.values());
        for (const source of dashboardParts.values()) {
          dashboard.addPart(source);
        }
        attention.forEach(dashboard.addAttention);
        for (const [key, source] of plans) {
          const known = parts.filter(({ place }) => place === 'planned.action');
          pluginPlanned.add({
            ...{ ...source, id: `${id}:${key}` },
            known: known.map(({ key }) => key),
          });
        }
        for (const step of setupSteps) {
          setup.addStep({ ...step, key: `${id}:${step.key}` }, sure(setupParts.get(step.key)));
        }
        for (const [key, check] of serverChecks) {
          setup.addCheck(`${id}:${key}`, check);
        }
        if (mover) {
          movers.set(id, mover);
        }
        if (provider) {
          mailSettings.add(pluginProvider(id, provider));
        }
        api.use(`/plugins/${id}`, router);
      } catch (cause) {
        // One broken plugin must not stop Vocator, so its error is kept and shown instead.
        error = cause instanceof Error ? cause.message : String(cause);
        publicApi.removePlugin(id);
        console.error(`Plugin ${packageName} did not start.`, cause);
      }
    }
    if (!error) {
      maker.plugins.sources.push(...mergeSources);
      for (const [source, read] of fillers) {
        maker.plugins.values.set(source, read);
      }
      searchGroups.forEach(search.add);
      holds.forEach(sending.holdBack);
      emailChecks.push(...ownChecks);
      for (const [key, kind] of ownKinds) {
        categoryKinds.add(`${id}:${key}`, kind);
      }
      tells.forEach(sending.whenSent);
      clickTells.forEach(emailClicks.whenClicked);
      bounceTells.forEach(bounces.whenBounced);
      visitTells.forEach(tracker.whenVisited);
      for (const rule of ownRules) {
        const subject = { ...rule, sensitive: false, plugin: { title, titles } };
        rules.set(rule.on, { subject, ...sure(values.get(rule.on)) });
      }
      for (const { key, permission } of contactActions) {
        actions.set(`${id}:${key}`, { permission, run: sure(runs.get(key)) });
      }
      for (const { key, title, titles, permission } of binKinds) {
        bin.add({ ...sure(ownBin.get(key)), id: `${id}:${key}`, title, titles, permission });
      }
      for (const { key, permission, needsContact, fields } of ownFormActions) {
        formActions.add(id, key, {
          permission,
          needsContact,
          fields,
          run: sure(formRuns.get(key)),
        });
      }
      for (const { key, permission } of exportFormats) {
        formats.set(`${id}:${key}`, { permission, format: sure(writers.get(key)) });
      }
      for (const { key, base } of ownTypes) {
        fieldTypes.set(`${id}:${key}`, { base, check: checks.get(key) });
      }
      for (const { key, title, permission } of ownSources) {
        importSources.set(`${id}:${key}`, { ...sure(readers.get(key)), title, permission });
      }
      for (const start of campaignStarts) {
        const added = toPluginStart({ id, title, titles }, start);
        starts.set(added.id, added);
      }
      for (const { key, ...named } of ownScoreRules) {
        scoreRules.add(`${id}:${key}`, { ...named, plugin: { title, titles } });
      }
      for (const { key, types } of comparisons) {
        ways.set(`${id}:${key}`, { ...pluginWay(`${id}:${key}`, sure(ownWays.get(key))), types });
      }
    }
    const files = `/auth/plugin-files/${id}`;
    if (screenDir) {
      app.use(files, express.static(screenDir));
    }
    // Everyone may load these. The preview of a page is in a sandbox, so for a browser that is
    // another website.
    if (pageDir && !error) {
      const open = (response: Response) =>
        void response.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
      const pageFiles = express.static(pageDir, { index: false, setHeaders: open });
      app.use(pluginPath(id), pageFiles);
      forVisitors.use(pluginPath(id), pageFiles);
    }
    plugins.push({
      packageName,
      version,
      id,
      title,
      titles,
      description,
      permissions: permissions.map(({ key }) => key),
      menu,
      quickActions,
      blocks,
      questions: ownQuestions,
      campaignSteps,
      campaignStarts,
      spamChecks: ownSpamChecks,
      parts,
      fieldTypes: ownTypes,
      comparisons,
      importSources: ownSources,
      contactEvents,
      contactActions,
      binKinds,
      formActions: ownFormActions,
      exportFormats,
      error,
      screen: screenDir ? `${files}/index.js` : null,
      style: screenDir && existsSync(join(screenDir, 'style.css')) ? `${files}/style.css` : null,
    });
  }
  publicApi.open();
  app.use('/api/v1', publicApi.router);

  // So a page never answers in the place of data.
  api.use(() => {
    throw fail(404, 'Not found');
  });

  // Everyone may load what is in /assets. Files of a build have a hash in their name, so they never
  // change.
  app.use(
    '/assets/build',
    express.static(join(webDir, 'assets/build'), { immutable: true, maxAge: '1y' }),
  );
  app.use(express.static(webDir, { index: false }));
  // The landing pages. Everyone may see them, from any IP address.
  const searchEngines = forSearchEngines(db, pageSite);
  const landingPages = publicPages(db, maker, { pageSite, timeZone: zone, tracker });
  const notFound = notFoundPage(db, pageSite);
  forVisitors.use(searchEngines, landingPages, notFound);
  app.use(searchEngines);
  app.use(addresses.findVisitor, landingPages);
  // What is left after this is a screen, and the browser decides which one to show.
  app.use(createRedirects(auth, setup, notFound));

  app.use((request, response) => {
    if (isPage(request)) {
      return response.sendFile('index.html', { root: webDir });
    }
    response.status(404).json({ message: 'Not found' });
  });
  app.use(createErrorHandler(brokenPage));

  return Object.assign(app, {
    /** The names of the plugins that did not start. */
    brokenPlugins: plugins.filter(({ error }) => error).map(({ packageName }) => packageName),
    /** Changes of many contacts, for the command `bulk-change:run`. */
    bulk,
    /** Does a part of the search for duplicates that waits, for the command `duplicate:find`. */
    checkContacts: async () => checkSomeContacts(db, ways, await country.current()),
    /** The imports that wait, for the command `import:run`. */
    imports,
    /** The steps of campaigns whose time has come, for the command `campaign:run`. */
    campaigns,
    /** Emails to contacts that wait, for the command `email:send`. */
    broadcasts,
    domains,
    /** Finds out which emails came back, for the command `bounce:read`. */
    mailboxes,
    /** Tries again what failed after people sent a form, for the command `form:entry:retry`. */
    retryEntries: entries.retryAll,
    /** Deletes old visits and anonymous contacts, for the command `visit:clean-up`. */
    cleanUpVisits: async (signal: AbortSignal, log: Pick<Console, 'log'>) =>
      cleanUpVisits(db, await tracking.read(), signal, log),
    /** Deletes for good what is in the bin for too long, for the command `bin:clean-up`. */
    cleanUpBin: bin.cleanUp,
    /** Emails about apps that stop soon, for the command `api:app:notify`. */
    tellAboutApps: (signal?: AbortSignal) =>
      tellAboutApps(db, { mail, publicUrl, timeZone: zone }, signal),
  });
}

/** A mistake in a plugin only means that nothing is the same, so the other rules go on. */
function pluginWay(id: string, { keys, same }: Comparison): Way {
  function attempt<Result>(work: () => Result, instead: Result) {
    try {
      return work();
    } catch (error) {
      console.error(`The comparison ${id} failed.`, error);
      return instead;
    }
  }
  return {
    keys: (text) => attempt(() => [...new Set(keys(text).map(String))].slice(0, mostKeys), []),
    same: (one, other) => attempt(() => Boolean(same(one, other)), false),
  };
}

/** Of one value. More would make the search slow for everyone. */
const mostKeys = 50;

/** Express refuses a request of more than 100 kB itself, without a code for the screens. */
const tooLarge = ({ status }: { status: number }) => (status === 413 ? 'too-large' : undefined);

const createErrorHandler =
  (brokenPage: BrokenPage): ErrorRequestHandler =>
  (error, request, response, next) => {
    if (response.headersSent) {
      return next(error);
    }
    response.locals.problem = error.message;
    // Input that does not match its Zod schema. Plugins bring their own Zod, so look at the name.
    if (error.name === 'ZodError') {
      return response
        .status(400)
        .json({ message: 'Check your input.', code: 'check-input', issues: error.issues });
    }
    if (error.status >= 400 && error.status < 500) {
      const { message, code = tooLarge(error), wait, issues } = error;
      return response.status(error.status).json({ message, code, wait, issues });
    }
    console.error(error);
    if (wantsPage(request)) {
      return brokenPage.send(request, response, 500);
    }
    response.status(500).json({
      message: 'Something went wrong. The log of Vocator says more.',
      code: 'server-error',
    });
  };
