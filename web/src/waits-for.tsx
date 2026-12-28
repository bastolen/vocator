import { Code, Label, useWords } from '@vocator/ui-kit'
import { words } from './words.ts'

/** Says that work waits until someone, or a schedule, runs a command on the server. */
export function WaitsFor({ command }: { command: string }) {
  const text = useWords(words)
  return (
    <div className="mt-1.5 flex flex-col gap-2.5">
      <p className="flex flex-wrap items-center gap-2">
        <Label>{text.waiting}</Label>
        {text.waitsFor}
      </p>
      <div className="rounded-card bg-surface">
        <Code>{`vocator ${command}`}</Code>
      </div>
    </div>
  )
}
