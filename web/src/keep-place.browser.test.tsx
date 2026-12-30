import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, onTestFinished, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { Button, LanguageProvider, SaveBar } from '@vocator/ui-kit';

import './style.css';

let saves = 0;

function Example() {
  const [changed, setChanged] = useState(false);
  const save = () => {
    saves += 1;
    setChanged(false);
  };
  return (
    <LanguageProvider>
      <MemoryRouter>
        <a href="#top">Top</a>
        <Button onClick={() => setChanged(true)}>Change</Button>
        <Button disabled={!changed} onClick={save}>
          Save here
        </Button>
        <SaveBar changed={changed} onSave={save} onUndo={() => setChanged(false)} />
        <a href="#next">Next</a>
      </MemoryRouter>
    </LanguageProvider>
  );
}

function show() {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(<Example />);
  onTestFinished(() => {
    root.unmount();
    place.remove();
  });
}

const button = (name: string) => page.getByRole('button', { name });

test('a button that switches off keeps the focus, and does nothing', async () => {
  saves = 0;
  show();
  await button('Change').click();
  button('Save here').element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(button('Save here')).toHaveAttribute('aria-disabled', 'true');
  await expect.element(button('Save here')).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(saves).toBe(1);
  await userEvent.tab();
  await expect.element(page.getByRole('link', { name: 'Next' })).toHaveFocus();
  await expect.element(button('Save here')).toHaveAttribute('disabled');
});

test('the keyboard goes on from where the save bar was', async () => {
  show();
  await button('Change').click();
  button('Undo changes').element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(button('Undo changes')).not.toBeInTheDocument();
  await userEvent.tab();
  await expect.element(page.getByRole('link', { name: 'Next' })).toHaveFocus();
});
