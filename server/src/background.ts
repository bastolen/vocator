/** Keeps doing small parts of work in the background, until `stop`. `work` says if there was any. */
export function keepWorking(work: () => Promise<boolean>, problem: string, rest = 3000) {
  let timer: NodeJS.Timeout
  let stopped = false
  let working = Promise.resolve()
  async function next() {
    let isBusy = false
    try {
      isBusy = await work()
    } catch (error) {
      if (!stopped) console.error(problem, error)
    }
    // Between two parts, others can save a contact.
    if (!stopped) timer = setTimeout(start, isBusy ? 20 : rest)
  }
  const start = () => void (working = next())
  start()
  return {
    async stop() {
      stopped = true
      clearTimeout(timer)
      await working
    },
  }
}
