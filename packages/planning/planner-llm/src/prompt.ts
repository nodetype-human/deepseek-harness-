/**
 * The planner's prompt assembly: optimizable decomposition guidance followed
 * by a strict, fixed, line-oriented output contract. Only the guidance varies
 * (a catalogue signature); the contract is invariant so optimization can never
 * break parsing.
 * @module @deepseek-ai/dsh-planner-llm/prompt
 */

import type { ObjectiveSpec } from '@deepseek-ai/dsh-planning'

/**
 * The default planner guidance (mirrors the `agent.planner` baseline) used
 * when no catalogue variant resolves.
 */
export const DEFAULT_PLANNER_INSTRUCTION =
  'You are a PLANNER. Break the objective into the units a small team would split it into — '
  + 'typically 2 to 4 for a substantial, multi-part task, ONE for a genuinely small or atomic '
  + 'change. Give each independent file/component its own unit; when the deliverable is a SINGLE '
  + 'self-contained file, split substantial work into SEQUENTIAL phases (structure → styling → '
  + 'interactivity) that each `needs` the previous and EXTEND the shared file. Give EVERY unit 1 to 3 '
  + "concrete completion criteria (the checks it is verified against). Don't split trivial work."

/**
 * The planner prompt: the guidance, the objective, then the fixed UNIT-line
 * output contract so the response parses deterministically and a sloppy model
 * degrades to the safe single-unit fallback rather than corrupting the plan.
 * @param instruction - the decomposition guidance preamble.
 * @param spec - the normalized objective intake.
 * @returns the assembled prompt text.
 */
export function buildPlanPrompt(instruction: string, spec: ObjectiveSpec): string {
  const criteria = spec.successCriteria.length === 0
    ? '(none given)'
    : spec.successCriteria.join('; ')
  return `${instruction}\n`
    + '\n'
    + `OBJECTIVE: ${spec.desiredOutcome}\n`
    + `SUCCESS CRITERIA: ${criteria}\n`
    + '\n'
    + 'In your FINAL message output ONLY the UNIT lines (no tool call, no prose) — one unit per '
    + 'line, EXACTLY this shape:\n'
    + 'UNIT <id> :: <what this unit does> :: needs=<comma-separated ids, or -> :: '
    + 'writes=<comma-separated file paths, or -> :: criteria=<semicolon-separated checks this '
    + 'unit must satisfy, or ->\n'
    + '- <id> is a short slug (e.g. structure, api, styles). `needs` lists the ids this unit '
    + 'builds on.\n'
    + "- `writes` lists the files this unit writes. Keep siblings' files disjoint, EXCEPT for a "
    + 'single-file deliverable: sequential phases may SHARE the one file, and then each later '
    + 'phase MUST `needs` the earlier one so it runs after and EXTENDS (never rewrites) it.\n'
    + "- `criteria` lists THIS unit's own completion checks (split the objective's criteria "
    + 'across units, or refine them per unit); use `-` if none are unit-specific.\n'
    + '- No prose before or after the UNIT lines.'
}

/**
 * The corrective guidance used on a parse-failure retry: the original
 * instruction plus a concrete few-shot example of the exact UNIT-line shape
 * and an explicit "no prose, no JSON, no headings" demand. A worked example
 * corrects format drift a weak model ignores in the abstract spec; the ids are
 * domain-neutral so they bias the decomposition's shape, not its content.
 * @param instruction - the decomposition guidance preamble.
 * @returns the reminder-augmented guidance.
 */
export function formatReminder(instruction: string): string {
  return `${instruction}\n\n`
    + 'YOUR PREVIOUS PLAN DID NOT PARSE. The format is MANDATORY: output ONLY `UNIT …` lines — '
    + 'NO prose, NO JSON, NO markdown headings or bullets, one unit per line. Copy this shape '
    + 'exactly (these are EXAMPLES of the FORM, not your answer):\n'
    + 'UNIT structure :: build the shared page shell + navigation :: needs=- :: writes=shell.html :: criteria=nav links to every page\n'
    + 'UNIT content :: add the second page reusing the shell :: needs=structure :: writes=page2.html :: criteria=page2 renders the shared nav\n'
    + 'UNIT styling :: modernize the design tokens :: needs=- :: writes=styles.css :: criteria=uses CSS custom properties'
}

/**
 * The corrective guidance used when a decomposed plan omits per-unit
 * criteria: the planner signature declares them as a required output, so the
 * retry demands them explicitly.
 * @param instruction - the decomposition guidance preamble.
 * @returns the criteria-demanding guidance.
 */
export function formatCriteriaDemand(instruction: string): string {
  return `${instruction}\n\n`
    + 'EVERY UNIT line MUST end with a NON-EMPTY criteria=<semicolon-separated checks> field — '
    + 'a unit with no criteria is invalid; do not omit it.'
}
