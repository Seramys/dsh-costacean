import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import zh from '../locale/zh.json'
import en from '../locale/en.json'
import { createT, setLocale, t } from '../src/client/locale.ts'

/** Every `.ts`/`.tsx` under `dir`, recursively. */
function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (path.endsWith('.ts') || path.endsWith('.tsx')) out.push(path)
  }
  return out
}

describe('locale', () => {
  it('has the same key set in zh and en', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })
  it('covers the panel and settings copy', () => {
    for (const k of ['nav', 'settingsNav', 'today', 'month', 'session', 'estimated', 'budgetWarn', 'budgetOver']) {
      expect(zh).toHaveProperty(k)
      expect(en).toHaveProperty(k)
    }
  })
  it('defines every literal t() key used under src/', () => {
    // Catches "added the control, forgot the copy": every `t('...')` literal in
    // the client source must exist in both dictionaries.
    const missing: string[] = []
    for (const file of sourceFiles(join(__dirname, '..', 'src'))) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) {
        const key = match[1]!
        if (!(key in zh)) missing.push(`${key} (zh, ${file})`)
        if (!(key in en)) missing.push(`${key} (en, ${file})`)
      }
    }
    expect(missing).toEqual([])
  })
})

describe('t', () => {
  it('translates the active locale', () => {
    setLocale('en')
    expect(t('today')).toBe('Today')
    setLocale('zh')
    expect(t('today')).toBe('今日')
  })

  it('falls back to en for a key the active locale misses', () => {
    const translate = createT({ only: 'Only' }, { only: 'Only', extra: 'Extra' })
    expect(translate('extra')).toBe('Extra')
  })

  it('falls back to the key itself when both dictionaries miss it', () => {
    const translate = createT({}, {})
    expect(translate('missing.key')).toBe('missing.key')
  })

  it('substitutes {name} placeholders', () => {
    const translate = createT({ n: '{count} items for {who}' }, {})
    expect(translate('n', { count: 3, who: 'me' })).toBe('3 items for me')
  })
})
