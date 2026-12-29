import { Details, useLanguage, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import type { MailData, Sender, Server, Service, Titles } from './mail-data.ts';
import { Code } from './mail-parts.tsx';
import { securityNames } from './mail-service-form.tsx';

/** For who may only look, and for what is in .env. */
export function Overview({
  service,
  data,
  sender,
}: {
  service: Service;
  data: MailData;
  /** Shown below it. */
  sender?: Sender;
}) {
  const text = useWords(words);
  const { language } = useLanguage();
  const { saved } = service;
  const kind = data.kinds.find(({ id }) => id === service.kind);
  if (!saved || !kind) {
    return null;
  }
  return (
    <Details
      items={[
        { name: text.mailService, value: kind.titles?.[language] ?? kind.title },
        ...(kind.fields
          ? kind.fields.map(({ key, title, titles, secret }) => ({
              name: titles?.[language] ?? title,
              value: secret ? text.passwordSet : <Code>{(saved as Titles)[key] ?? ''}</Code>,
            }))
          : serverItems(saved as Server, text)),
        ...(sender
          ? [
              {
                name: text.sender,
                value: (
                  <bdi>{sender.name ? `${sender.name} <${sender.address}>` : sender.address}</bdi>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}

const serverItems = (server: Server, text: (typeof words)['en']) => {
  const { host, port, security, user, hasPassword, local } = server;
  return [
    { name: text.server, value: <Code>{host}</Code> },
    { name: text.port, value: <Code>{port}</Code> },
    {
      name: text.security,
      value: local ? text.serverLocal : <Code>{securityNames[security]}</Code>,
    },
    { name: text.username, value: user ? <Code>{user}</Code> : text.none },
    { name: text.password, value: hasPassword ? text.passwordSet : text.none },
  ];
};
