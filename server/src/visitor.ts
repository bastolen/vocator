import { BlockList, isIP } from 'node:net'

/** This computer and the network it is in, where a proxy such as Caddy runs. */
const nearby = new BlockList()
nearby.addSubnet('127.0.0.0', 8)
nearby.addSubnet('10.0.0.0', 8)
nearby.addSubnet('172.16.0.0', 12)
nearby.addSubnet('192.168.0.0', 16)
nearby.addSubnet('169.254.0.0', 16)
nearby.addAddress('::1', 'ipv6')
nearby.addSubnet('fc00::', 7, 'ipv6')
nearby.addSubnet('fe80::', 10, 'ipv6')

/**
 * Tells Express whose `X-Forwarded-For` to believe, so `request.ip` is the address of the visitor.
 * Only the proxy that connects to Vocator counts, which adds the last value. Everything before it can
 * be made up by the visitor. `hop` 0 is the connection itself.
 */
export function trustProxy(address: string | undefined, hop: number) {
  // There is no address anymore when the visitor has already gone.
  if (!address || hop !== 0) return false
  return nearby.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
}
