/**
 * Metric capability for the prompt-optimization seams: the `ctx.promptMetrics`
 * registry of named scoring functions plus the pure conformance and
 * deterministic-check providers. Model-backed judge providers are deferred
 * consumers of the same registry.
 * @module @deepseek-ai/dsh-prompt-metric
 */

export { MetricName } from './brand.ts'
export { conformanceMetric } from './conformance.ts'
export { deterministicCheckMetric } from './deterministic-check.ts'
export type { CheckOp, OutputCheck } from './deterministic-check.ts'
export { PromptMetricRegistry, default } from './registry.ts'
export type { MetricSample, MetricScore, MetricSpec, Prediction, PromptMetric } from './types.ts'
