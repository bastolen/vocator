import { api } from '@vocator/plugin-kit/screen'
import { useQuickTask } from './use-task.ts'

export function useLogOut() {
  const run = useQuickTask()
  return () =>
    run(async () => {
      await api('/auth/sign-out', { json: {} })
      // A fresh start, so nothing of this person stays in the memory of the browser.
      location.assign('/auth/login')
    })
}
