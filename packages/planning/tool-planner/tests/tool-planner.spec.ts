import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { PlannerEngine, WorkGraph, WorkUnitId } from '@deepseek-ai/dsh-planning'
import type { PlanProposalRequest, PlanProposalResult } from '@deepseek-ai/dsh-planning'
import * as ToolPlanner from '@deepseek-ai/dsh-tool-planner'
import { renderPlan } from '@deepseek-ai/dsh-tool-planner'

/** A planner engine stub returning one bare unit and reporting a fallback. */
class StubPlanner extends PlannerEngine {
  readonly requests: PlanProposalRequest[] = []

  async proposePlan(request: PlanProposalRequest): Promise<PlanProposalResult> {
    this.requests.push(request)
    const graph = new WorkGraph([{
      id: WorkUnitId('solo'),
      objectiveContribution: 'do the whole task',
      dependencySet: [],
      writeSurface: [],
      completionCriteria: [],
    }])
    return Object.freeze({
      plan: Object.freeze({ planId: 'plan-1', objective: request.objective, workGraph: graph }),
      fellBack: true,
    })
  }
}

function bareGraph(): WorkGraph {
  return new WorkGraph([{
    id: WorkUnitId('bare'),
    objectiveContribution: 'bare unit',
    dependencySet: [],
    writeSurface: [],
    completionCriteria: [],
  }])
}

describe('renderPlan', () => {
  it('renders the fallback header and omits empty unit fields', () => {
    const plan = Object.freeze({
      planId: 'plan-1',
      objective: Object.freeze({ desiredOutcome: 'x', successCriteria: Object.freeze([]) }),
      workGraph: bareGraph(),
    })
    const text = renderPlan(plan, true)
    expect(text).toContain('did not parse')
    expect(text).toContain('- bare — bare unit')
    expect(text).not.toContain('[needs:')
    expect(text).not.toContain('[writes:')
    expect(text).not.toContain('criteria:')
  })

  it('renders needs, writes, and criteria for a decomposed plan', () => {
    const graph = new WorkGraph([
      {
        id: WorkUnitId('a'),
        objectiveContribution: 'first',
        dependencySet: [],
        writeSurface: ['a.html'],
        completionCriteria: ['renders'],
      },
      {
        id: WorkUnitId('b'),
        objectiveContribution: 'second',
        dependencySet: [WorkUnitId('a')],
        writeSurface: [],
        completionCriteria: [],
      },
    ])
    const plan = Object.freeze({
      planId: 'plan-2',
      objective: Object.freeze({ desiredOutcome: 'x', successCriteria: Object.freeze([]) }),
      workGraph: graph,
    })
    const text = renderPlan(plan, false)
    expect(text).toContain('PLAN — 2 unit(s)')
    expect(text).toContain('[writes: a.html]')
    expect(text).toContain('[needs: a]')
    expect(text).toContain('criteria: renders')
  })
})

describe('tool-planner registration and execution', () => {
  async function boot(config: ToolPlanner.Config = {}): Promise<Context> {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(StubPlanner)
    await ctx.plugin(ToolPlanner, config)
    return ctx
  }

  it('registers consult_planner by default and honors a toolName override', async () => {
    const ctx = await boot()
    expect(ctx.tools.get('consult_planner')).toBeDefined()
    await ctx.fiber.dispose()

    const renamed = await boot({ toolName: 'plan_consult' })
    expect(renamed.tools.get('plan_consult')).toBeDefined()
    expect(renamed.tools.get('consult_planner')).toBeUndefined()
    await renamed.fiber.dispose()
  })

  it('executes without success criteria and forwards the calling agent session', async () => {
    const ctx = await boot()
    const planner = ctx.planner as StubPlanner
    const definition = ctx.tools.get('consult_planner')
    const appended: string[] = []
    const session = {
      id: 'session-1',
      append: (type: string) => { appended.push(type) },
    }
    const exec = { agent: { session } } as unknown as ToolRunContext

    const result = await definition?.execute({ objective: '  build it  ' }, exec) as {
      plan: string
      unitCount: number
      fellBack: boolean
    }
    expect(result.unitCount).toBe(1)
    expect(result.fellBack).toBe(true)
    expect(result.plan).toContain('- solo — do the whole task')
    expect(planner.requests[0]?.objective.desiredOutcome).toBe('build it')
    expect(planner.requests[0]?.objective.successCriteria).toEqual([])
    expect(planner.requests[0]?.session).toBe(session)
    // The stub engine does not log; only an LLM provider appends planner/request.
    expect(appended).toEqual([])

    const rendered = definition?.output.render({}, result)
    expect(rendered).toEqual([{ type: 'text', text: result.plan }])
    const presentation = definition?.presentCall?.({ objective: 'build it' })
    expect(presentation).toMatchObject({ card: 'generic', title: 'Consult the planner', rawInput: 'build it' })
    await ctx.fiber.dispose()
  })
})
