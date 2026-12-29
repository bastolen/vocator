import { api } from '@vocator/plugin-kit/screen';

import { loginAddress } from './session.tsx';
import { useQuickTask } from './use-task.ts';

export function useLogOut() {
  const run = useQuickTask();
  /** `again` comes back to this page after the next login. */
  return (again = false) =>
    run(async () => {
      await api('/auth/sign-out', { json: {} });
      // A fresh start, so nothing of this person stays in the memory of the browser.
      location.assign(again ? loginAddress() : '/auth/login');
    });
}
