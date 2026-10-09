#!/usr/bin/env node
// Every t('…') string in src/ must have a Spanish entry in src/i18n/es/*.json.
// Also rejects t() called with a non-literal first argument (it can't be checked).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const esDir = join(root, 'src/i18n/es')
const es = {}
const from = {}
for (const f of readdirSync(esDir).filter(f => f.endsWith('.json')).sort()) {
  const part = JSON.parse(readFileSync(join(esDir, f), 'utf8'))
  for (const [k, v] of Object.entries(part)) {
    if (typeof v !== 'string' || !v.trim()) { console.error(`${f}: empty Spanish for "${k}"`); process.exitCode = 1 }
    // The same English in two files must read the same — otherwise whichever
    // file merges last silently wins. Put shared words in common.json.
    if (k in es && es[k] !== v) {
      console.error(`"${k}": ${from[k]} says "${es[k]}" but ${f} says "${v}" — keep one (common.json)`)
      process.exitCode = 1
    }
    es[k] = v
    from[k] = f
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(p)
  }
  return out
}

// t('...'), t("..."), t(`...`) — first argument only, no ${} in templates.
const call = /(?<![\w.])t\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g
const bad = /(?<![\w.$])t\(\s*(?!['"`)])/g
const unescape = s => s.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n')

let missing = 0, dynamic = 0, total = 0
for (const file of walk(join(root, 'src'))) {
  if (file.includes('/i18n/') || file.endsWith('/lib/i18n.tsx')) continue
  const src = readFileSync(file, 'utf8')
  if (!/from '@\/lib\/i18n'/.test(src)) continue
  for (const m of src.matchAll(call)) {
    total++
    const key = unescape(m[1] ?? m[2] ?? m[3])
    if (!(key in es)) {
      missing++
      console.error(`${file.replace(root, '')}: no Spanish for ${JSON.stringify(key)}`)
    }
  }
  for (const m of src.matchAll(bad)) {
    const line = src.slice(0, m.index).split('\n').length
    // A deliberate dynamic call (e.g. t(item.label) over a list whose labels
    // are all in the dictionary) is marked with an `i18n-ok` comment on its line.
    if (src.split('\n')[line - 1].includes('i18n-ok')) continue
    dynamic++
    console.error(`${file.replace(root, '')}:${line}: t() needs a string literal`)
  }
}
console.log(`i18n: ${total} strings, ${missing} missing Spanish, ${dynamic} non-literal`)
if (missing || dynamic) process.exitCode = 1
