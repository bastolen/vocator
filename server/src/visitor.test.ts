import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, expect, onTestFinished, test } from 'vitest'
import { createTestDatabase, password, startVocator } from './testing.ts'
import { trustProxy } from './visitor.ts'

const { db, drop } = await createTestDatabase()
afterAll(drop)

test('only the last address counts, because a visitor can make up the ones before it', async () => {
  const app = express().set('trust proxy', trustProxy)
  app.get('/', ({ ip }, response) => void response.send(ip))
  const server = app.listen(0, '127.0.0.1')
  onTestFinished(() => void server.close())
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const seen = async (forwarded?: string) =>
    (
      await fetch(`http://127.0.0.1:${port}`, {
        headers: forwarded ? { 'X-Forwarded-For': forwarded } : {},
      })
    ).text()

  expect(await seen()).toBe('127.0.0.1')
  expect(await seen('203.0.113.7')).toBe('203.0.113.7')
  expect(await seen('198.51.100.1, 203.0.113.7')).toBe('203.0.113.7')
  // Someone in the same network as the proxy is a visitor too.
  expect(await seen('198.51.100.1, 192.168.1.20')).toBe('192.168.1.20')
  expect(await seen('198.51.100.1, 2001:db8::7')).toBe('2001:db8::7')
})

test('the header only counts from a proxy on this computer or in its own network', () => {
  for (const proxy of ['127.0.0.1', '::1', '172.18.0.1', '::ffff:172.18.0.1', 'fd00::1']) {
    expect(trustProxy(proxy, 0), proxy).toBe(true)
    expect(trustProxy(proxy, 1), proxy).toBe(false)
  }
  for (const stranger of ['203.0.113.7', '172.32.0.1', '::ffff:203.0.113.7', '2001:db8::1']) {
    expect(trustProxy(stranger, 0), stranger).toBe(false)
  }
  expect(trustProxy(undefined, 0)).toBe(false)
})

test('making up addresses does not help someone who guesses passwords', async () => {
  const vocator = await startVocator({ db })
  onTestFinished(vocator.stop)
  await vocator.logInAsAdmin()
  const guess = async (number: number) => {
    const response = await vocator.browser()('/auth/api/auth/sign-in/email', {
      json: { email: `nobody${number}@example.com`, password },
      headers: { 'X-Forwarded-For': `198.51.100.${number}, 192.168.1.20` },
    })
    return response.status
  }
  for (let number = 0; number < 20; number++) expect(await guess(number)).toBe(401)
  expect(await guess(20)).toBe(429)
})
