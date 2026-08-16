/**
 * The planner's line-oriented plan parser: tolerant of the markdown a model
 * routinely wraps plans in, strict about the UNIT-line fields. Pure
 * functions.
 * @module @deepseek-ai/dsh-planner-llm/parse
 */

import { WorkUnitId } from '@deepseek-ai/dsh-planning'
import type { WorkUnit } from '@deepseek-ai/dsh-planning'

/** One parsed unit declaration before graph validation. */
interface ParsedUnit {
  /** The unit's slug identity. */
  readonly id: string
  /** What the unit does. */
  readonly contribution: string
  /** Slugs this unit builds on. */
  readonly needs: string[]
  /** File paths this unit writes. */
  readonly writes: string[]
  /** The unit's completion checks. */
  readonly criteria: string[]
}

/**
 * Parse a planner response into work units. Contract (per line):
 * `UNIT <id> :: <contribution> :: needs=<ids|-> :: writes=<paths|-> ::
 * criteria=<checks|->`. Lines that are not UNIT lines are ignored. Returns
 * `undefined` when no UNIT line parses, so the caller falls back to the
 * single unit.
 * @param content - the model's raw response text.
 * @returns the parsed work units, or `undefined` when nothing parses.
 */
export function parsePlanUnits(content: string): WorkUnit[] | undefined {
  const parsed: ParsedUnit[] = []
  for (const line of content.split('\n')) {
    const rest = stripUnitPrefix(line)
    if (rest === undefined) continue
    const fields = rest.split('::').map(part => part.trim())
    const rawId = fields.shift()
    if (rawId === undefined || rawId.length === 0) continue
    const id = slug(rawId)
    const contribution = (fields.shift() ?? '').trim()
    let needs: string[] = []
    let writes: string[] = []
    let criteria: string[] = []
    for (const field of fields) {
      if (field.startsWith('needs=')) {
        needs = parseList(field.slice('needs='.length)).map(slug).filter(token => token.length > 0)
      }
      else if (field.startsWith('writes=')) {
        writes = parseList(field.slice('writes='.length))
      }
      else if (field.startsWith('criteria=')) {
        criteria = parseCriteriaList(field.slice('criteria='.length))
      }
    }
    parsed.push({
      id,
      contribution: contribution.length === 0 ? 'delegated subtask' : contribution,
      needs,
      writes,
      criteria,
    })
  }
  if (parsed.length === 0) return undefined
  return parsed.map(unit => Object.freeze({
    id: WorkUnitId(unit.id),
    objectiveContribution: unit.contribution,
    dependencySet: unit.needs.map(WorkUnitId),
    writeSurface: unit.writes,
    completionCriteria: unit.criteria,
  }))
}

/**
 * Extract the `<id> :: <contribution> :: …` body from one line that declares
 * a unit, tolerating the markdown a model routinely wraps it in: a leading
 * list or enumeration marker, emphasis or heading punctuation around the
 * keyword, and any-case `UNIT`. Returns `undefined` for a line that does not
 * declare a unit.
 * @param line - one response line.
 * @returns the unit declaration body, or `undefined`.
 */
export function stripUnitPrefix(line: string): string | undefined {
  let rest = stripLeadingListMarker(line.trim())
  rest = rest.replace(/^[*`#\s]+/, '')
  if (!/^unit/i.test(rest.slice(0, 4))) return undefined
  const after = rest.slice(4)
  // The keyword must be followed by a non-alphanumeric boundary, so
  // `UNITS`/`UNITY` do not match but `**UNIT**` does.
  if (after.length === 0 || /^[a-z0-9]/i.test(after)) return undefined
  return after.replace(/^[^a-z0-9]+/i, '')
}

/**
 * Drop a leading markdown list or enumeration marker (`- `, `* `, `+ `,
 * `1. `, `2) `) so a planner that formats its units as a list still parses.
 * @param text - the trimmed line.
 * @returns the line without its marker.
 */
export function stripLeadingListMarker(text: string): string {
  const t = text.replace(/^\s+/, '')
  const bullet = t.match(/^[-*+]\s+/)
  if (bullet !== null) return t.slice(bullet[0].length).replace(/^\s+/, '')
  const enumeration = t.match(/^\d+[.)]\s+/)
  if (enumeration !== null) return t.slice(enumeration[0].length).replace(/^\s+/, '')
  return t
}

/**
 * A kebab slug: lowercase, runs of non-alphanumerics collapse to one `-`,
 * trimmed, capped at 32 characters — a model's free-form id token becomes a
 * stable, valid id fragment.
 * @param value - the raw id token.
 * @returns the slug; empty when nothing alphanumeric survives.
 */
export function slug(value: string): string {
  let out = ''
  let previousDash = false
  for (const char of value) {
    if (out.length >= 32) break
    if (/[a-z0-9]/i.test(char)) {
      out += char.toLowerCase()
      previousDash = false
    }
    else if (!previousDash && out.length > 0) {
      out += '-'
      previousDash = true
    }
  }
  return out.replace(/^-+|-+$/g, '')
}

/**
 * Split a `criteria=` value into trimmed, non-empty criteria. Criteria are
 * semicolon-separated (not comma) because a criterion is free text that may
 * itself contain commas; `-` or an empty value means "none unit-specific".
 * @param value - the raw criteria value.
 * @returns the parsed criteria.
 */
export function parseCriteriaList(value: string): string[] {
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed === '-') return []
  return trimmed
    .split(';')
    .map(part => part.trim())
    .filter(part => part.length > 0 && part !== '-')
}

/**
 * Split a `needs=` or `writes=` value into trimmed, non-empty tokens; `-` or
 * an empty value means "none".
 * @param value - the raw list value.
 * @returns the parsed tokens.
 */
export function parseList(value: string): string[] {
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed === '-') return []
  return trimmed
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0 && part !== '-')
}
