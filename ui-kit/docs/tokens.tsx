import { sure } from '../src/components/sure.ts';
import theme from '../src/theme.css?raw';

/** Every value in theme.css that has a comment above it. The comment says what it is for. */
const values = [...theme.matchAll(/\n {2}\/\* (.*?) \*\/\n {2}--([\w-]+): ([^;]+);/g)].map(
  (found) => ({
    usage: sure(found[1]),
    name: sure(found[2]),
    value: sure(found[3]),
  }),
);
const startingWith = (start: string) => values.filter(({ name }) => name.startsWith(start));

const cell = 'py-2 pr-4 text-left align-middle';

export function Colours() {
  const places = [
    { title: 'White', mode: 'light' },
    { title: 'Dark', mode: 'dark' },
    { title: 'Wine', mode: 'light', surface: 'wine' },
  ];
  return (
    <Frame>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={cell}>Name</th>
            {places.map(({ title }) => (
              <th key={title} className={cell}>
                {title}
              </th>
            ))}
            <th className={cell}>What it is for</th>
          </tr>
        </thead>
        <tbody>
          {startingWith('color-').map(({ name, usage }) => (
            <tr key={name} className="border-t border-line">
              <td className={cell}>
                <code>{name}</code>
              </td>
              {places.map(({ title, mode, surface }) => (
                // eslint-disable-next-line jsx-a11y/control-has-associated-label -- The header of the column says which one it is.
                <td key={title} className={cell}>
                  <div data-mode={mode}>
                    <div
                      data-surface={surface}
                      className="rounded-control border border-line bg-surface p-1.5"
                    >
                      <div
                        className="h-7 w-12 rounded-tag"
                        style={{ background: `var(--${name})` }}
                      />
                    </div>
                  </div>
                </td>
              ))}
              <td className={cell}>{usage}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Frame>
  );
}

export function TypeSizes() {
  const speaks = ['text-display', 'text-title', 'text-heading'];
  return (
    <Frame>
      {startingWith('text-').map(({ name, value, usage }) => (
        <div key={name} className="border-b border-line py-4">
          <div
            style={{
              font: `${speaks.includes(name) ? 700 : name === 'text-subheading' ? 600 : 400} var(--${name})/var(--${name}--line-height) var(${speaks.includes(name) ? '--font-display' : '--font-sans'})`,
            }}
          >
            Invite the right people
          </div>
          <div className="mt-1 text-small text-text-muted">
            <code>{name}</code>, {value}. {usage}
          </div>
        </div>
      ))}
    </Frame>
  );
}

export function Corners() {
  return (
    <Frame>
      <div className="flex flex-wrap gap-6">
        {startingWith('radius-')
          .filter(({ name }) => name !== 'radius-sharp')
          .map(({ name, value, usage }) => (
            <div key={name} className="w-40">
              <div
                className="h-20 border border-edge bg-surface-tint"
                style={{ borderRadius: `var(--${name})` }}
              />
              <div className="mt-2">
                <code>{name}</code>, {value}
              </div>
              <div className="text-small text-text-muted">{usage}</div>
            </div>
          ))}
      </div>
    </Frame>
  );
}

/** Keeps Storybook's own styles for text and tables out. */
export function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-surface="white"
      className="sb-unstyled my-6 overflow-x-auto rounded-card border border-line p-5"
    >
      {children}
    </div>
  );
}
