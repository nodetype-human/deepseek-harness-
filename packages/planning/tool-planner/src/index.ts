/**
 * Model-facing planner consumer: the `consult_planner` tool runs the composed
 * planner engine in isolation and returns the terse plan text the calling
 * agent acts on. Named exports preserve loader injection metadata.
 * @module @deepseek-ai/dsh-tool-planner
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { normalizeObjective } from '@deepseek-ai/dsh-planning'
import type { DecompositionPlan } from '@deepseek-ai/dsh-planning'

/** Cordis plugin name. */
export const name = 'tool-planner'
/** Services required before the tool registers. */
export const inject = ['tools', 'planner']

/** Planner tool configuration. */
export interface Config {
  /** Optional override of the registered tool name. */
  toolName?: string
}

/** Loader schema for the planner tool consumer. */
export const Config: z<Config> = z.object({
  toolName: z.string(),
})

/**
 * Render one plan into the terse text the calling agent acts on: one line per
 * unit with its id, contribution, dependencies, write surface, and criteria —
 * the fields needed to delegate each unit.
 * @param plan - the accepted decomposition.
 * @param fellBack - whether the planner collapsed to the conservative single unit.
 * @returns the model-facing plan text.
 */
export function renderPlan(plan: DecompositionPlan, fellBack: boolean): string {
  const units = plan.workGraph.units()
  const header = fellBack
    ? "PLAN — the planner's decomposition did not parse, so the objective runs as ONE unit:"
    : `PLAN — ${units.length} unit(s); run each in order or delegate each to a subagent (adapt as you see fit):`
  let out = header
  for (const unit of units) {
    out += `\n- ${unit.id} — ${unit.objectiveContribution.trim()}`
    if (unit.dependencySet.length > 0) {
      out += `  [needs: ${unit.dependencySet.join(', ')}]`
    }
    if (unit.writeSurface.length > 0) {
      out += `  [writes: ${unit.writeSurface.join(', ')}]`
    }
    if (unit.completionCriteria.length > 0) {
      out += `  criteria: ${unit.completionCriteria.join('; ')}`
    }
  }
  return out
}

/**
 * Register the `consult_planner` tool on `ctx.tools`.
 * @param ctx - registrant context carrying the tool registry and planner engine.
 * @param config - optional tool-name override.
 */
export function apply(ctx: Context, config: Config = {}): void {
  ctx.tools.register(defineTool({
    name: config.toolName ?? 'consult_planner',
    description:
      'Consult the planner agent to decompose a large objective into work units before '
      + 'executing it. The planner runs an isolated model call and returns a terse plan: '
      + 'one line per unit with what it does, the units it builds on, the files it writes, '
      + 'and its completion criteria. Use it for substantial multi-part tasks; for a small '
      + 'or atomic task, do the work directly instead.',
    parameters: {
      objective: {
        type: 'string',
        required: true,
        description: 'The objective to decompose, stated as one concrete outcome.',
      },
      successCriteria: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional success criteria for the whole objective; the planner splits or refines them per unit.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plan: { type: 'string', required: true },
          unitCount: { type: 'integer', required: true },
          fellBack: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.plan }],
    },
    async execute(args, exec) {
      const objective = normalizeObjective(args.objective, args.successCriteria ?? [])
      const session = exec.agent?.session
      const result = await ctx.planner.proposePlan({
        objective,
        ...(session === undefined ? {} : { session }),
      })
      return {
        plan: renderPlan(result.plan, result.fellBack),
        unitCount: result.plan.workGraph.units().length,
        fellBack: result.fellBack,
      }
    },
    presentCall: args => ({
      card: 'generic',
      title: 'Consult the planner',
      kind: 'other',
      rawInput: args.objective,
    }),
  }))
}
