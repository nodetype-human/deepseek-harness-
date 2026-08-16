import { describe, expect, it } from 'vitest'
import {
  WorkGraph,
  WorkUnitId,
  groupIntoPhases,
  normalizeObjective,
  planConformance,
  singleUnitGraph,
} from '@deepseek-ai/dsh-planning'
import type { WorkUnit } from '@deepseek-ai/dsh-planning'

function unit(
  id: string,
  dependencySet: string[] = [],
  completionCriteria: string[] = ['works'],
): WorkUnit {
  return {
    id: WorkUnitId(id),
    objectiveContribution: `contribution of ${id}`,
    dependencySet: dependencySet.map(WorkUnitId),
    writeSurface: [],
    completionCriteria,
  }
}

describe('normalizeObjective', () => {
  it('trims the outcome and deduplicates criteria in first-seen order', () => {
    const spec = normalizeObjective('  ship it  ', ['builds', ' builds ', '', 'tests pass', 'builds'])
    expect(spec.desiredOutcome).toBe('ship it')
    expect(spec.successCriteria).toEqual(['builds', 'tests pass'])
  })

  it('rejects an empty outcome', () => {
    expect(() => normalizeObjective('   ', [])).toThrow('non-empty')
  })
})

describe('WorkGraph construction', () => {
  it('accepts a valid multi-unit graph', () => {
    const graph = new WorkGraph([unit('a'), unit('b', ['a']), unit('c', ['a', 'b'])])
    expect(graph.units()).toHaveLength(3)
  })

  it('rejects empty graphs, duplicate ids, dangling and self dependencies', () => {
    expect(() => new WorkGraph([])).toThrow('at least one unit')
    expect(() => new WorkGraph([unit('a'), unit('a')])).toThrow('duplicate')
    expect(() => new WorkGraph([unit('a', ['ghost'])])).toThrow('unknown unit')
    expect(() => new WorkGraph([unit('a', ['a'])])).toThrow('itself')
  })

  it('rejects dependency cycles', () => {
    expect(() => new WorkGraph([unit('a', ['b']), unit('b', ['a'])])).toThrow('cycle')
  })
})

describe('topological order and phases', () => {
  it('orders dependencies first with declaration-order tie-breaks', () => {
    const graph = new WorkGraph([unit('styles'), unit('structure'), unit('logic', ['structure', 'styles'])])
    expect(graph.topologicalOrder()).toEqual(['styles', 'structure', 'logic'])
  })

  it('groups units by dependency depth', () => {
    const graph = new WorkGraph([
      unit('structure'),
      unit('styles'),
      unit('styling-pass', ['structure']),
      unit('logic', ['structure', 'styles']),
    ])
    const phases = groupIntoPhases(graph)
    expect(phases).toEqual([
      { depth: 0, unitIds: ['structure', 'styles'] },
      { depth: 1, unitIds: ['styling-pass', 'logic'] },
    ])
  })
})

describe('planConformance', () => {
  it('fails when any unit carries no criterion', () => {
    const graph = new WorkGraph([unit('a'), unit('b', [], ['  '])])
    expect(planConformance(graph)).toBe('fail')
  })

  it('passes when every unit carries a non-blank criterion', () => {
    const graph = new WorkGraph([unit('a'), unit('b', ['a'])])
    expect(planConformance(graph)).toBe('pass')
  })
})

describe('singleUnitGraph', () => {
  it('forms one no-bet unit covering the whole objective', () => {
    const spec = normalizeObjective('ship it', ['builds'])
    const graph = singleUnitGraph('obj-1', spec)
    expect(graph.units()).toHaveLength(1)
    const only = graph.units()[0]
    expect(only?.id).toBe('obj-1-wu-0')
    expect(only?.objectiveContribution).toBe('ship it')
    expect(only?.completionCriteria).toEqual(['builds'])
    expect(groupIntoPhases(graph)).toEqual([{ depth: 0, unitIds: ['obj-1-wu-0'] }])
  })
})

describe('WorkUnitId', () => {
  it('rejects empty ids', () => {
    expect(() => WorkUnitId('')).toThrow('non-empty')
  })
})
