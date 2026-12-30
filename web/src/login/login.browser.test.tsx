import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { Login } from './login.tsx';

type Answer = [status: number, body: object];

const welcome: Answer = [200, {}];
const wrong: Answer = [401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'No' }];

let sent: [path: string, body: unknown][];
let done: () => void;
let stop = () => {};
afterEach(() => stop());

/** Opens the login, with what the server says to each try. */
async function open(...answers: Answer[]) {
  await page.viewport(1100, 800);
  sent = [];
  done = vi.fn();
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url).split('/api')[1] ?? '';
    if (path === '/session') {
      return Response.json({ user: { id: 'noor' } });
    }
    sent.push([path, JSON.parse(String(options?.body))]);
    const [status, body] = answers.shift() ?? welcome;
    return Response.json(body, { status });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <Login onDone={done} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}

const email = page.getByRole('textbox', { name: 'Email' });
const password = page.getByLabelText('Password', { exact: true });
const signIn = page.getByRole('button', { name: 'Sign in', exact: true });

async function fillIn(secret: string) {
  await email.fill('noor@example.com');
  await password.fill(secret);
  await userEvent.keyboard('{Enter}');
}

test('someone signs in with their email and password', async () => {
  await open(welcome);
  await fillIn('right');
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(sent).toEqual([['/auth/sign-in/email', { email: 'noor@example.com', password: 'right' }]]);
});

test('after a wrong password, someone only types the password again', async () => {
  await open(wrong, welcome);
  await fillIn('wrong');
  await expect.element(page.getByRole('alert')).toMatchTextContent(/Check both and try again/);
  await expect.element(email).toHaveValue('noor@example.com');
  await expect.element(password).toHaveValue('');
  await expect.element(password).toHaveFocus();
  expect(done).not.toHaveBeenCalled();
  await userEvent.keyboard('right{Enter}');
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
});

test('after too many tries, the button waits', async () => {
  await open([429, { code: 'too-many', message: 'No', wait: 30 }]);
  await fillIn('wrong');
  await expect.element(page.getByRole('alert')).toMatchTextContent(/Too many tries/);
  await expect
    .element(page.getByRole('button', { name: /^Sign in, in \d+ seconds/ }))
    .toBeDisabled();
});

test('someone with a second step also needs a code', async () => {
  const steps = { app: true, email: false, passkey: false };
  await open([200, { secondStep: steps }], [401, { code: 'INVALID_CODE', message: 'No' }], welcome);
  await fillIn('right');
  const code = page.getByRole('textbox', { name: 'Code' });
  await expect.element(code).toHaveFocus();
  expect(done).not.toHaveBeenCalled();
  await userEvent.keyboard('111111');
  await signIn.click();
  await expect.element(code).toHaveAttribute('aria-invalid', 'true');
  await expect.element(code).toHaveValue('');
  await expect.element(code).toHaveFocus();
  await userEvent.keyboard('123456{Enter}');
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(sent.at(-1)).toEqual(['/auth/two-factor/verify-totp', { code: '123456' }]);
});
