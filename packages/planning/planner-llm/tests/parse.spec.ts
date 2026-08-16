import { describe, expect, it } from 'vitest'
import { parseCriteriaList, parseList, parsePlanUnits, slug, stripUnitPrefix } from '@deepseek-ai/dsh-planner-llm'

describe('stripUnitPrefix', () => {
  it('tolerates markdown, enumeration, and case around the UNIT keyword', () => {
    expect(stripUnitPrefix('UNIT api :: build it')).toBe('api :: build it')
    expect(stripUnitPrefix('unit api :: build it')).toBe('api :: build it')
    expect(stripUnitPrefix('- UNIT api :: build it')).toBe('api :: build it')
    expect(stripUnitPrefix('1. **UNIT** api :: build it')).toBe('api :: build it')
    expect(stripUnitPrefix('* `UNIT` api :: build it')).toBe('api :: build it')
    expect(stripUnitPrefix('# UNIT api :: build it')).toBe('api :: build it')
  })

  it('rejects prose and lookalike keywords', () => {
    expect(stripUnitPrefix('UNITS are great')).toBeUndefined()
    expect(stripUnitPrefix('UNITY api :: x')).toBeUndefined()
    expect(stripUnitPrefix('some prose line')).toBeUndefined()
    expect(stripUnitPrefix('')).toBeUndefined()
  })
})

describe('parsePlanUnits', () => {
  it('parses a clean plan into units with needs, writes, and criteria', () => {
    const units = parsePlanUnits([
      'UNIT structure :: build the shell :: needs=- :: writes=shell.html :: criteria=nav renders',
      'UNIT content :: add page two :: needs=structure :: writes=page2.html :: criteria=page2 renders; nav links',
    ].join('\n'))
    expect(units).toHaveLength(2)
    expect(units?.[0]?.id).toBe('structure')
    expect(units?.[0]?.dependencySet).toEqual([])
    expect(units?.[0]?.writeSurface).toEqual(['shell.html'])
    expect(units?.[0]?.completionCriteria).toEqual(['nav renders'])
    expect(units?.[1]?.dependencySet).toEqual(['structure'])
    expect(units?.[1]?.completionCriteria).toEqual(['page2 renders', 'nav links'])
  })

  it('decomposes a markdown-wrapped plan into its units', () => {
    const units = parsePlanUnits([
      'Here is the plan:',
      '',
      '- **UNIT** structure :: build the shell :: needs=- :: writes=shell.html :: criteria=nav renders',
      '- **UNIT** styling :: design tokens :: needs=- :: writes=styles.css :: criteria=uses custom properties',
    ].join('\n'))
    expect(units?.map(unit => unit.id)).toEqual(['structure', 'styling'])
  })

  it('slugs free-form ids and drops empty declarations', () => {
    const units = parsePlanUnits('UNIT My Page Two! :: does things :: needs=- :: writes=- :: criteria=-')
    expect(units?.[0]?.id).toBe('my-page-two')
    expect(units?.[0]?.dependencySet).toEqual([])
    expect(units?.[0]?.writeSurface).toEqual([])
    expect(units?.[0]?.completionCriteria).toEqual([])
    expect(units?.[0]?.objectiveContribution).toBe('does things')
  })

  it('returns undefined when nothing parses', () => {
    expect(parsePlanUnits('I will now produce the plan in JSON form: {"units": []}')).toBeUndefined()
    expect(parsePlanUnits('')).toBeUndefined()
  })

  it('skips a UNIT line whose id strips to nothing and defaults a missing contribution', () => {
    const units = parsePlanUnits([
      'UNIT !!!',
      'UNIT solo',
      'UNIT keep :: real unit :: needs=- :: writes=a.html :: junk=ignored :: criteria=ok',
    ].join('\n'))
    expect(units?.map(unit => unit.id)).toEqual(['solo', 'keep'])
    expect(units?.[0]?.objectiveContribution).toBe('delegated subtask')
    expect(units?.[1]?.objectiveContribution).toBe('real unit')
    expect(units?.[1]?.writeSurface).toEqual(['a.html'])
    expect(units?.[1]?.completionCriteria).toEqual(['ok'])
  })
})

describe('list helpers', () => {
  it('splits comma lists and treats dash as none', () => {
    expect(parseList('a, b,c')).toEqual(['a', 'b', 'c'])
    expect(parseList('-')).toEqual([])
    expect(parseList('  ')).toEqual([])
  })

  it('splits criteria on semicolons so criteria may contain commas', () => {
    expect(parseCriteriaList('renders, fast; tests pass')).toEqual(['renders, fast', 'tests pass'])
    expect(parseCriteriaList('-')).toEqual([])
  })

  it('slugs to lowercase kebab capped at 32 characters', () => {
    expect(slug('My Page Two!')).toBe('my-page-two')
    expect(slug('a'.repeat(40))).toBe('a'.repeat(32))
    expect(slug('!!!')).toBe('')
  })
})
