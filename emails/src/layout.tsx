import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from 'react-email';

import { darkStyles, display, light, sans, wine } from './theme.ts';
import type { Words } from './words.ts';

const paragraph = { margin: '0 0 16px', fontSize: 16, lineHeight: '25px', color: light.text };
const small = { margin: 0, fontSize: 13, lineHeight: '20px', color: light.muted };

export interface LayoutProps {
  language: string;
  words: Words;
  title: string;
  /** What the inbox shows after the subject. */
  preview: string;
  paragraphs: string[];
  /** Names with what belongs to them, such as questions with their answers. */
  details?: { name: string; value: string }[];
  button?: string;
  link?: string;
  /** To type somewhere, in place of a button. */
  code?: string;
  /** What to do when this email is a surprise. */
  surprise: string;
}

/** What every email from Vocator itself looks like. */
export function Layout({
  language,
  words,
  title,
  preview,
  paragraphs,
  details = [],
  button,
  link,
  code,
  surprise,
}: LayoutProps) {
  const { direction } = new Intl.Locale(language).getTextInfo();
  return (
    <Html lang={language} dir={direction}>
      <Head>
        <title>{title}</title>
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style>{darkStyles}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body
        dir={direction}
        style={{ margin: 0, padding: '32px 12px', background: light.background, fontFamily: sans }}
      >
        <Container style={{ width: '100%', maxWidth: 560 }}>
          <Section style={{ background: wine, borderRadius: '14px 14px 0 0' }}>
            <Img
              src="cid:header"
              alt="Vocator"
              width="560"
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
                borderRadius: '14px 14px 0 0',
                // For the name, when the program does not show pictures.
                color: '#fbefec',
                fontFamily: display,
                fontSize: 28,
                fontWeight: 700,
              }}
            />
          </Section>
          <Section
            className="card"
            style={{ background: light.card, borderRadius: '0 0 14px 14px' }}
          >
            <div className="inside" style={{ padding: '36px 40px 38px' }}>
              <Heading
                as="h1"
                className="text"
                style={{
                  margin: '0 0 14px',
                  fontFamily: display,
                  fontSize: 30,
                  lineHeight: '36px',
                  fontWeight: 700,
                  color: light.text,
                }}
              >
                {title}
              </Heading>
              {paragraphs.map((text) => (
                <Text key={text} className="text" style={paragraph}>
                  {text}
                </Text>
              ))}
              {details.map(({ name, value }, index) => (
                <Text
                  // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                  key={index}
                  className="text"
                  style={{ ...paragraph, margin: '0 0 12px', whiteSpace: 'pre-line' }}
                >
                  <strong>{name}</strong>
                  <br />
                  {value}
                </Text>
              ))}
              {code && (
                <Text
                  className="text"
                  dir="ltr"
                  style={{
                    margin: '10px 0 0',
                    fontSize: 34,
                    lineHeight: '42px',
                    fontWeight: 700,
                    letterSpacing: 6,
                    color: light.text,
                  }}
                >
                  {code}
                </Text>
              )}
              {link && (
                <>
                  <Button
                    className="button"
                    href={link}
                    style={{
                      margin: '10px 0 28px',
                      padding: '14px 24px',
                      borderRadius: 9,
                      background: light.action,
                      color: light.onAction,
                      fontSize: 16,
                      lineHeight: '22px',
                      fontWeight: 600,
                    }}
                  >
                    {button}
                  </Button>
                  <div
                    className="line"
                    style={{ borderTop: `1px solid ${light.line}`, paddingTop: 20 }}
                  >
                    <Text className="muted" style={small}>
                      {words.noButton}
                    </Text>
                    <Text style={{ ...small, wordBreak: 'break-all' }}>
                      <Link className="link" dir="ltr" href={link} style={{ color: light.action }}>
                        {link}
                      </Link>
                    </Text>
                  </div>
                </>
              )}
            </div>
          </Section>
          <Text className="muted" style={{ ...small, padding: '20px 16px 0', textAlign: 'center' }}>
            {surprise}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
