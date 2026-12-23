import type { ComponentProps, ReactNode } from 'react'

export { Link } from 'react-router'

/** Calls the Vocator API and returns the JSON answer. Throws when the request fails. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init)
  const body = await response.json()
  if (!response.ok) throw new Error(body.message ?? response.statusText)
  return body
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex max-w-3xl flex-col gap-6 p-8">
      <h1 className="font-display text-[40px] leading-[1.1] font-extrabold tracking-[-0.01em]">
        {title}
      </h1>
      {children}
    </div>
  )
}

export function Form(props: ComponentProps<'form'>) {
  return <form {...props} className="flex flex-col gap-3" />
}

export function Button(props: ComponentProps<'button'>) {
  return (
    <button
      {...props}
      className="cursor-pointer self-start rounded-sharp bg-action px-4 py-2.5 text-[15px] leading-5 font-semibold text-on-action disabled:cursor-default disabled:opacity-60"
    />
  )
}

export function Field({ label, ...props }: { label: string } & ComponentProps<'input'>) {
  return (
    <label className="flex flex-col gap-1 text-[15px] leading-5 font-semibold">
      {label}
      <input
        {...props}
        className="rounded-sharp border border-control-border bg-surface px-3 py-2 text-base font-normal"
      />
    </label>
  )
}
