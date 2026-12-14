import { describe, expect, it } from 'vitest'
import zh from '../locale/zh.json'
import en from '../locale/en.json'

/**
 * Words that stay Latin in the Chinese UI because they are proper nouns,
 * units, or currency codes. Everything else must be Chinese: a Chinese
 * interface that leaks "DSHC settings" or "input" reads like a half-finished
 * translation.
 */
const WHITELIST = /\b(deepseek[\w.-]*|models\.dev|tokens?|USD|CNY|UTC|DSHC)\b|(?<=\d)[KM]\b/gi

describe('zh.json', () => {
  it('has no stray English outside the proper-noun whitelist', () => {
    const offenders = Object.entries(zh)
      .filter(([, value]) => String(value)
        .replace(/\{\w+\}/g, '')
        .replace(WHITELIST, '')
        .match(/[A-Za-z]{2,}/))
      .map(([key]) => key)
    expect(offenders).toEqual([])
  })

  it('keeps the English dictionary complete for every key', () => {
    const missing = Object.keys(zh).filter(key => !(key in en))
    expect(missing).toEqual([])
  })
})
