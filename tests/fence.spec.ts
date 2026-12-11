import { describe, expect, it } from 'vitest'
import { admit, isLoopbackHost } from '../src/fence.ts'

const req = (host: string, origin?: string) => ({ headers: { host, ...(origin ? { origin } : {}) } })

describe('isLoopbackHost', () => {
  it('accepts loopback names and IPs', () => {
    for (const h of ['127.0.0.1:3080', 'localhost:3080', '[::1]:3080']) expect(isLoopbackHost(h)).toBe(true)
  })
  it('accepts port-less and case-folded loopback spellings', () => {
    for (const h of ['127.0.0.1', 'localhost', '[::1]', '::1', 'LOCALHOST']) expect(isLoopbackHost(h)).toBe(true)
  })
  it('rejects LAN hosts', () => {
    expect(isLoopbackHost('192.168.1.10:3080')).toBe(false)
  })
  it('rejects a missing or blank header', () => {
    expect(isLoopbackHost(undefined)).toBe(false)
    expect(isLoopbackHost('   ')).toBe(false)
  })
})

describe('admit', () => {
  it('allows reads from a trusted host', () => {
    expect(admit(req('192.168.1.10:3080'), 'read', ['192.168.1.10'])).toBe(true)
  })
  it('rejects writes from non-loopback hosts', () => {
    expect(admit(req('192.168.1.10:3080'), 'write', ['192.168.1.10'])).toBe(false)
  })
  it('allows writes from loopback', () => {
    expect(admit(req('127.0.0.1:3080'), 'write', [])).toBe(true)
  })
  it('rejects a cross-origin request even on loopback', () => {
    expect(admit(req('127.0.0.1:3080', 'https://evil.example'), 'read', [])).toBe(false)
  })
  it('rejects a request with no host header', () => {
    expect(admit({ headers: {} }, 'read', [])).toBe(false)
  })
})

describe('admit with a thenable verdict', () => {
  it('fails closed', async () => {
    const { admitAsync } = await import('../src/fence.ts')
    const verdict = Promise.resolve({ rejection: undefined })
    expect(admitAsync(verdict)).toBe(false)
  })
})

describe('admit host and origin edges', () => {
  it('rejects an unparsable host header', () => {
    expect(admit(req('not a host'), 'read', [])).toBe(false)
  })
  it('matches a trusted host entry that includes the port', () => {
    expect(admit(req('harness.example:3080'), 'read', ['harness.example:3080'])).toBe(true)
    expect(admit(req('harness.example:3081'), 'read', ['harness.example:3080'])).toBe(false)
  })
  it('does not read a hostname out of a malformed trusted entry', () => {
    expect(admit(req('harness.example:3080'), 'read', ['harness.example/path'])).toBe(false)
    expect(admit(req('harness.example:3080'), 'read', ['user@harness.example'])).toBe(false)
  })
  it('rejects a Host that carries userinfo or a path', () => {
    expect(admit(req('user@127.0.0.1:3080'), 'read', [])).toBe(false)
    expect(admit(req('127.0.0.1:3080/path'), 'read', [])).toBe(false)
  })
  it('rejects a cross-site fetch even when Host and Origin agree', () => {
    const request = { headers: { host: '127.0.0.1:3080', 'sec-fetch-site': 'cross-site' } }
    expect(admit(request, 'read', [])).toBe(false)
  })
  it('rejects an opaque (null) origin', () => {
    expect(admit(req('127.0.0.1:3080', 'null'), 'read', [])).toBe(false)
  })
  it('accepts a same-origin request on loopback', () => {
    expect(admit(req('127.0.0.1:3080', 'http://127.0.0.1:3080'), 'write', [])).toBe(true)
  })
})

describe('admitAsync verdict shapes', () => {
  it('accepts a synchronous plain-object verdict without a rejection', async () => {
    const { admitAsync } = await import('../src/fence.ts')
    expect(admitAsync({})).toBe(true)
  })
  it('refuses a plain-object verdict that carries a rejection', async () => {
    const { admitAsync } = await import('../src/fence.ts')
    expect(admitAsync({ rejection: 'cross-origin' })).toBe(false)
  })
  it('honours an explicit boolean', async () => {
    const { admitAsync } = await import('../src/fence.ts')
    expect(admitAsync(true)).toBe(true)
    expect(admitAsync(false)).toBe(false)
  })
  it('fails closed for null, arrays and unrecognized values', async () => {
    const { admitAsync } = await import('../src/fence.ts')
    for (const verdict of [null, undefined, [], 'allowed', 1]) expect(admitAsync(verdict)).toBe(false)
  })
})
