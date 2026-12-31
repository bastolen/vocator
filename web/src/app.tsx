import { GearSixIcon, SignOutIcon, UserIcon } from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';

import { useApi, UserContext, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Content,
  DotContext,
  FindButton,
  IconButton,
  Menu,
  SkipLink,
  TopMenu,
  useLanguage,
  useModeRow,
  useWords,
  type Mode,
} from '@vocator/ui-kit';

import type {
  PluginBlockInfo,
  PluginEditorBlock,
  PluginQuestionInfo,
  PluginComparison,
  PluginBinKind,
  PluginContactAction,
  PluginFormAction,
  PluginExportFormat,
  PluginQuickAction,
  PluginContactEvent,
  PluginSpamCheck,
  PluginFieldType,
  PluginImportSource,
  PluginMenu,
  PluginPart,
} from '../../server/src/plugins.ts';
import { AppPage } from './apps/app-page.tsx';
import { AppsPage } from './apps/apps-page.tsx';
import { NewAppPage } from './apps/new-app-page.tsx';
import { BinPage } from './bin/bin-page.tsx';
import { CampaignPage } from './campaigns/campaign-page.tsx';
import { CampaignsPage } from './campaigns/campaigns-page.tsx';
import { NewCampaign } from './campaigns/new-campaign.tsx';
import { CampaignStepsProvider } from './campaigns/steps.tsx';
import { CategoriesPage } from './categories/categories-page.tsx';
import { CategoryPage } from './categories/category-page.tsx';
import { ConfirmPassword } from './confirm-password.tsx';
import { ContactPage } from './contacts/contact-page.tsx';
import { ContactsPage } from './contacts/contacts-page.tsx';
import { NewContact } from './contacts/new-contact.tsx';
import { DashboardPage } from './dashboard/dashboard-page.tsx';
import { withMod } from './device.ts';
import { DuplicatesPage } from './duplicates/duplicates-page.tsx';
import { MergePage } from './duplicates/merge-page.tsx';
import { DuplicateRulesPage } from './duplicates/rules-page.tsx';
import { ComparePage } from './emails/compare-page.tsx';
import { EmailPage } from './emails/email-page.tsx';
import { EmailsPage } from './emails/emails-page.tsx';
import { NewEmailScreen } from './emails/new-email.tsx';
import { PluginBlocksProvider } from './emails/plugin-blocks.tsx';
import { ErrorBoundary } from './error-boundary.tsx';
import { CrashedScreen, NotHere } from './error-page.tsx';
import { EntriesPage } from './forms/entries-page.tsx';
import { EntryPage } from './forms/entry-page.tsx';
import { FormPage } from './forms/form-page.tsx';
import { FormsPage } from './forms/forms-page.tsx';
import { NewForm } from './forms/new-form.tsx';
import { PluginQuestionsProvider } from './forms/plugin-questions.tsx';
import { ImportNews } from './imports/import-news.tsx';
import { ImportPage } from './imports/import-page.tsx';
import { ImportsPage } from './imports/imports-page.tsx';
import { LibraryPage } from './library/library-page.tsx';
import { maySeeLibrary } from './library/may.ts';
import { ConnectPage } from './login/connect.tsx';
import { Mark } from './mark.tsx';
import { Covered, useOver } from './over.ts';
import { NewPage } from './pages/new-page.tsx';
import { PagePage } from './pages/page-page.tsx';
import { PagesPage } from './pages/pages-page.tsx';
import { PatternPage } from './patterns/pattern-page.tsx';
import { PatternsPage } from './patterns/patterns-page.tsx';
import { PhoneMenu } from './phone-menu.tsx';
import { PluginPartsProvider } from './plugin-parts.tsx';
import { PluginScreen } from './plugin-screen.tsx';
import { NewScore } from './scores/new-score.tsx';
import { ScorePage } from './scores/score-page.tsx';
import { ScoresPage } from './scores/scores-page.tsx';
import { ScreenName } from './screen-name.tsx';
import { Find, useFind } from './search/find.tsx';
import { NewSegment } from './segments/new-segment.tsx';
import { SegmentPage } from './segments/segment-page.tsx';
import { SegmentsPage } from './segments/segments-page.tsx';
import { Leave, loginAddress, WithSession } from './session.tsx';
import { AccountPage } from './settings/account-page.tsx';
import { ActivityPage } from './settings/activity-page.tsx';
import { CommandsPage } from './settings/commands-page.tsx';
import { FieldsPage } from './settings/fields-page.tsx';
import { FormSettingsPage } from './settings/form-settings-page.tsx';
import { GeneralPage } from './settings/general-page.tsx';
import { MailDefaultsPage } from './settings/mail-defaults-page.tsx';
import { MailPage } from './settings/mail-page.tsx';
import { NewSenderPage, SenderPage } from './settings/mail-sender-page.tsx';
import { NewServicePage, ServicePage } from './settings/mail-service-page.tsx';
import { NetworkPage } from './settings/network-page.tsx';
import { PluginSettingsPage } from './settings/plugin-settings-page.tsx';
import { PluginsPage } from './settings/plugins-page.tsx';
import { RolePage, RolesPage } from './settings/roles-page.tsx';
import { SecurityPage } from './settings/security-page.tsx';
import { ServerPage } from './settings/server-page.tsx';
import { SettingsIndex, SettingsMenu } from './settings/settings-menu.tsx';
import { Moved, movedSettings, useSettings } from './settings/settings-pages.tsx';
import { TestModePage } from './settings/test-mode-page.tsx';
import { ThemesPage } from './settings/themes-page.tsx';
import { TrackingPage } from './settings/tracking-page.tsx';
import { UsersPage } from './settings/users-page.tsx';
import { isDotOn, type DotChoice } from './show-dot.ts';
import { sure } from './sure.ts';
import { otherwise, TerminalContext } from './terminal.ts';
import { TestModeBar } from './test-mode-bar.tsx';
import { useLogOut } from './use-log-out.ts';
import { isOneScreen, useMenu } from './use-menu.ts';
import { usePhone } from './use-phone.ts';
import { useRoleName } from './use-role-name.ts';
import { useSavedMode } from './use-saved-mode.ts';
import { words } from './words.ts';

export interface Plugin {
  packageName: string;
  version: string;
  id: string;
  title: string;
  titles: Record<string, string>;
  description: string;
  permissions: string[];
  menu: PluginMenu;
  blocks: PluginEditorBlock[];
  questions: PluginQuestionInfo[];
  campaignSteps: PluginBlockInfo[];
  parts: PluginPart[];
  fieldTypes: PluginFieldType[];
  comparisons: PluginComparison[];
  importSources: PluginImportSource[];
  contactEvents: PluginContactEvent[];
  spamChecks: PluginSpamCheck[];
  contactActions: PluginContactAction[];
  binKinds: PluginBinKind[];
  formActions: PluginFormAction[];
  exportFormats: PluginExportFormat[];
  quickActions: PluginQuickAction[];
  error: string | null;
  screen: string | null;
  style: string | null;
}

/** The screens after the login. They are all under /auth, which main.tsx leaves out of `path`. */
export function App() {
  return (
    <WithSession>
      {(session, reload) => {
        const { user, setup, setupReopened, mode, canEmail, testMode, terminal } = session;
        return user && setup && !setupReopened ? (
          <Leave to="/auth/setup" />
        ) : user ? (
          <UserContext value={{ ...user, may: (key) => user.admin || key in user.permissions }}>
            <TerminalContext value={terminal ?? otherwise}>
              <Routes>
                {/* Someone comes from another app here, so there is no menu to wander off with. */}
                <Route
                  path="/connect"
                  element={
                    <>
                      {testMode && <TestModeBar />}
                      <ConnectPage />
                    </>
                  }
                />
                <Route
                  path="*"
                  element={
                    <DotContext value={isDotOn(session)}>
                      <Workspace {...{ mode, canEmail, testMode, reload }} dot={session} />
                    </DotContext>
                  }
                />
              </Routes>
            </TerminalContext>
          </UserContext>
        ) : (
          <Leave to={loginAddress()} />
        );
      }}
    </WithSession>
  );
}

/** Everything someone sees once they are logged in. */
function Workspace({
  mode,
  canEmail,
  testMode,
  dot,
  reload,
}: {
  mode: Mode | null;
  canEmail: boolean;
  testMode: boolean;
  dot: DotChoice;
  reload: () => void;
}) {
  useSavedMode(mode);
  const text = useWords(words);
  const user = useUser();
  const phone = usePhone();
  const { language } = useLanguage();
  const loaded = useApi<Plugin[]>('/plugins');
  const plugins = loaded.data?.map((plugin) => ({
    ...plugin,
    title: plugin.titles[language] ?? plugin.title,
  }));
  // A plugin with permissions only shows up for people who have at least one of them.
  const withScreen =
    plugins?.filter(
      ({ screen, error, permissions }) =>
        screen && !error && (permissions.length === 0 || permissions.some(user.may)),
    ) ?? [];

  // On a new screen, start reading at its top instead of at the link that is gone.
  const content = useRef<HTMLElement>(null);
  const { page, isOver } = useOver();
  const { pathname } = page;
  const { key } = useLocation();
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current !== pathname) {
      const title = content.current?.querySelector<HTMLElement>('[data-error-page] h1');
      (title ?? content.current)?.focus();
    }
    shown.current = pathname;
  }, [pathname]);

  const settings = user.may('users.view') ? '/settings/users' : '/settings/account';
  const settingsPages = useSettings().flatMap(({ pages }) => pages);
  const menu = useMenu(withScreen);
  const find = useFind();
  return (
    <PluginPartsProvider plugins={plugins ?? []}>
      <div data-app className="flex min-h-screen flex-col">
        <SkipLink to="content" />
        <ScreenName />
        {testMode && <TestModeBar />}
        <div className="contents max-sm:hidden">
          <TopMenu
            logo={
              <Link to="/" aria-label={text.home} className="me-1 shrink-0 rounded-control">
                <Mark />
              </Link>
            }
            // A category with only the screen it is called after needs no submenu.
            items={menu.map((category) =>
              isOneScreen(category) ? sure(category.items[0]) : category,
            )}
          >
            <FindButton onClick={find.show} {...withMod('K')} />
            <IconButton to="/settings" icon={GearSixIcon} label={text.settings} />
            <AccountMenu />
          </TopMenu>
        </div>
        <ConfirmPassword />
        {user.may('contacts.edit') && <ImportNews pathname={pathname} />}
        <div className="flex grow">
          {pathname.startsWith('/settings') && (
            <div className="flex shrink-0 max-sm:hidden">
              <SettingsMenu />
            </div>
          )}
          <main ref={content} id="content" tabIndex={-1} className="min-w-0 grow outline-none">
            <ErrorBoundary instead={(error) => <CrashedScreen error={error} />} retryOn={key}>
              {plugins ? (
                <PluginBlocksProvider plugins={plugins}>
                  <PluginQuestionsProvider plugins={plugins}>
                    <CampaignStepsProvider plugins={plugins}>
                      <Covered value={isOver}>
                        <Routes location={page}>
                          <Route index element={<DashboardPage account={<AccountMenu />} />} />
                          <Route
                            path="/settings"
                            element={phone ? <SettingsIndex /> : <Navigate to={settings} replace />}
                          />
                          {settingsPages
                            .filter(({ to, tabs }) => tabs.every((tab) => tab.to !== to))
                            .map(({ to, tabs }) => (
                              <Route
                                key={to}
                                path={to}
                                element={<Navigate to={sure(tabs[0]).to} replace />}
                              />
                            ))}
                          {Object.entries(movedSettings).map(([from, to]) => (
                            <Route
                              key={from}
                              path={`/settings/${from}/*`}
                              element={<Moved to={to} />}
                            />
                          ))}
                          <Route
                            path="/settings/account"
                            element={<AccountPage dot={dot} reload={reload} />}
                          />
                          <Route path="/settings/account/security" element={<SecurityPage />} />
                          {user.may('contacts.view') && (
                            <>
                              <Route path="/contacts" element={<ContactsPage />} />
                              <Route path="/contacts/new" element={<NewContact asPage />} />
                              <Route path="/contacts/duplicates" element={<DuplicatesPage />} />
                              <Route path="/contacts/merge/:one/:other" element={<MergePage />} />
                              <Route
                                path="/contacts/:id"
                                element={<ContactPage canEmail={canEmail} />}
                              />
                              {user.may('contacts.edit') && (
                                <>
                                  <Route path="/contacts/import" element={<ImportsPage />} />
                                  <Route path="/contacts/import/:id" element={<ImportPage />} />
                                </>
                              )}
                            </>
                          )}
                          {user.may('scores.view') && (
                            <>
                              <Route path="/contacts/scores" element={<ScoresPage />} />
                              <Route path="/contacts/scores/new" element={<NewScore asPage />} />
                              <Route path="/contacts/scores/:id" element={<ScorePage />} />
                            </>
                          )}
                          {user.may('segments.view') && (
                            <>
                              <Route path="/segments" element={<SegmentsPage />} />
                              <Route path="/segments/new" element={<NewSegment asPage />} />
                              <Route path="/segments/:id" element={<SegmentPage />} />
                            </>
                          )}
                          {user.may('campaigns.view') && (
                            <>
                              <Route path="/campaigns" element={<CampaignsPage />} />
                              <Route path="/campaigns/new" element={<NewCampaign asPage />} />
                              <Route path="/campaigns/:id" element={<CampaignPage />} />
                            </>
                          )}
                          {user.may('emails.view') && (
                            <>
                              <Route path="/emails" element={<EmailsPage />} />
                              <Route
                                path="/emails/new"
                                element={
                                  <>
                                    <EmailsPage />
                                    <NewEmailScreen />
                                  </>
                                }
                              />
                              <Route
                                path="/emails/:id"
                                element={<EmailPage canEmail={canEmail} />}
                              />
                              <Route path="/emails/:id/compare" element={<ComparePage />} />
                            </>
                          )}
                          {user.may('forms.view') && (
                            <>
                              <Route path="/forms" element={<FormsPage />} />
                              <Route path="/forms/new" element={<NewForm asPage />} />
                              <Route path="/forms/:id" element={<FormPage />} />
                              {user.may('entries.view') && (
                                <>
                                  <Route path="/forms/:id/entries" element={<EntriesPage />} />
                                  <Route path="/forms/:id/entries/:entry" element={<EntryPage />} />
                                </>
                              )}
                            </>
                          )}
                          {user.may('pages.view') && (
                            <>
                              <Route path="/pages" element={<PagesPage />} />
                              <Route path="/pages/new" element={<NewPage asPage />} />
                              <Route path="/pages/:id" element={<PagePage />} />
                            </>
                          )}
                          {maySeeLibrary(user) && (
                            <Route path="/library" element={<LibraryPage />} />
                          )}
                          {user.may('categories.view') && (
                            <>
                              <Route path="/categories" element={<CategoriesPage />} />
                              <Route path="/categories/:id" element={<CategoryPage />} />
                            </>
                          )}
                          {user.may('patterns.view') && (
                            <>
                              <Route path="/patterns" element={<PatternsPage />} />
                              <Route path="/patterns/:id" element={<PatternPage />} />
                            </>
                          )}
                          {user.may('users.view') && (
                            <Route
                              path="/settings/users"
                              element={<UsersPage canEmail={canEmail} reloadSession={reload} />}
                            />
                          )}
                          {user.admin && (
                            <>
                              <Route
                                path="/settings/users/roles"
                                element={phone ? <RolesPage /> : <RolePage />}
                              />
                              <Route path="/settings/users/roles/:id" element={<RolePage />} />
                            </>
                          )}
                          {user.may('fields.view') && (
                            <Route path="/settings/contacts" element={<FieldsPage />} />
                          )}
                          {user.may('duplicates.view') && (
                            <Route
                              path="/settings/contacts/duplicate-rules"
                              element={<DuplicateRulesPage />}
                            />
                          )}
                          <Route path="/settings/bin" element={<BinPage />} />
                          {user.may('themes.manage') && (
                            <Route path="/settings/themes" element={<ThemesPage />} />
                          )}
                          {user.may('general.view') && (
                            <>
                              <Route
                                path="/settings/general"
                                element={<GeneralPage reload={reload} />}
                              />
                              <Route path="/settings/websites" element={<TrackingPage />} />
                              <Route
                                path="/settings/websites/forms"
                                element={<FormSettingsPage />}
                              />
                              <Route path="/settings/server/commands" element={<CommandsPage />} />
                            </>
                          )}
                          {user.admin && <Route path="/settings/server" element={<ServerPage />} />}
                          {user.admin && (
                            <Route
                              path="/settings/email/test-mode"
                              element={<TestModePage reloadSession={reload} />}
                            />
                          )}
                          {(user.admin || user.may('general.view')) && (
                            <Route path="/settings/server/network" element={<NetworkPage />} />
                          )}
                          {(user.may('mail.view') || user.may('general.view')) && (
                            <Route path="/settings/email/defaults" element={<MailDefaultsPage />} />
                          )}
                          {user.may('mail.view') && (
                            <>
                              <Route
                                path="/settings/email"
                                element={<MailPage reloadSession={reload} />}
                              />
                              {user.may('mail.edit') && (
                                <>
                                  <Route
                                    path="/settings/email/services/new"
                                    element={<NewServicePage reloadSession={reload} />}
                                  />
                                  <Route
                                    path="/settings/email/senders/new"
                                    element={<NewSenderPage reloadSession={reload} />}
                                  />
                                </>
                              )}
                              <Route
                                path="/settings/email/services/:id"
                                element={<ServicePage reloadSession={reload} />}
                              />
                              <Route
                                path="/settings/email/senders/:id"
                                element={<SenderPage reloadSession={reload} />}
                              />
                            </>
                          )}
                          {user.may('apps.view') && (
                            <>
                              <Route path="/settings/api" element={<AppsPage />} />
                              {user.may('apps.edit') && (
                                <Route path="/settings/api/new" element={<NewAppPage />} />
                              )}
                              <Route path="/settings/api/:id" element={<AppPage />} />
                            </>
                          )}
                          {user.may('plugins.view') && (
                            <Route
                              path="/settings/plugins"
                              element={<PluginsPage plugins={plugins} />}
                            />
                          )}
                          <Route
                            path="/settings/plugins/:plugin/:key?"
                            element={<PluginSettingsPage />}
                          />
                          {user.may('activity.view') && (
                            <Route path="/settings/activity" element={<ActivityPage />} />
                          )}
                          {withScreen.map((plugin) => (
                            <Route
                              key={plugin.id}
                              path={`/plugins/${plugin.id}/*`}
                              element={<PluginScreen key={plugin.id} plugin={plugin} />}
                            />
                          ))}
                          <Route path="*" element={<NotHere />} />
                        </Routes>
                      </Covered>
                      {/* What opens as a dialog over the page. By itself, it is a page above. */}
                      {isOver && (
                        <Routes>
                          <Route path="/contacts/new" element={<NewContact />} />
                          <Route path="/contacts/scores/new" element={<NewScore />} />
                          <Route path="/segments/new" element={<NewSegment />} />
                          <Route path="/campaigns/new" element={<NewCampaign />} />
                          <Route path="/emails/new" element={<NewEmailScreen />} />
                          <Route path="/forms/new" element={<NewForm />} />
                          <Route path="/pages/new" element={<NewPage />} />
                        </Routes>
                      )}
                    </CampaignStepsProvider>
                  </PluginQuestionsProvider>
                </PluginBlocksProvider>
              ) : (
                <div className="p-14 max-sm:p-4">
                  <Content {...loaded}>{() => null}</Content>
                </div>
              )}
            </ErrorBoundary>
          </main>
        </div>
        {phone && <PhoneMenu categories={menu} onFind={find.show} />}
        <Find {...{ find, menu, plugins: withScreen }} />
      </div>
    </PluginPartsProvider>
  );
}

function AccountMenu() {
  const text = useWords(words);
  const user = useUser();
  const roleName = useRoleName();
  const navigate = useNavigate();
  const logOut = useLogOut();
  const theme = useModeRow();
  return (
    <Menu
      align="end"
      header={
        <div className="flex items-center gap-3">
          <Avatar name={user.name} size={40} />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">
              <bdi>{user.name}</bdi>
            </p>
            <p className="text-small text-text-muted">{roleName({ ...user, name: user.role })}</p>
          </div>
        </div>
      }
      items={[
        { label: text.yourAccount, icon: UserIcon, onSelect: () => navigate('/settings/account') },
        { label: text.settings, icon: GearSixIcon, onSelect: () => navigate('/settings') },
        'divider',
        theme,
        'divider',
        { label: text.logOut, icon: SignOutIcon, onSelect: logOut },
      ]}
      trigger={(open) => (
        <button
          type="button"
          {...open}
          className="relative grid size-[38px] place-items-center rounded-control hover:bg-surface-strong"
        >
          <span aria-hidden className="flex">
            <Avatar name={user.name} size={30} />
          </span>
          <span className="sr-only">{text.accountMenu(user.name)}</span>
        </button>
      )}
    />
  );
}
