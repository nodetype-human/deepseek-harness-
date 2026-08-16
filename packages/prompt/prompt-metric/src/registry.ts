/**
 * Prompt Metric Registry Service Definition (`ctx.promptMetrics`): named
 * scoring functions over signature-linked evidence samples. Both evaluation
 * and optimization resolve their objective here, so the optimized system and
 * the system measuring it name the same metric. Registrations are Cordis
 * effects owned by the registering fiber.
 * @module @deepseek-ai/dsh-prompt-metric/registry
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { MetricName } from './brand.ts'
import type { MetricSpec } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    promptMetrics: PromptMetricRegistry
  }

  interface Events {
    /**
     * Emitted when any metric registration is added or withdrawn.
     * @mode emit
     */
    'prompt-metric/change'(): void
  }
}

/**
 * Registry of named prompt metrics. Duplicate names throw; lookups resolve
 * the live registrations in registration order.
 */
export class PromptMetricRegistry extends Service {
  private readonly specs: MetricSpec[] = []

  constructor(ctx: Context) {
    super(ctx, 'promptMetrics')
  }

  /**
   * Register one metric. A duplicate name throws.
   * @param spec - the named metric to register.
   * @returns the exact Cordis effect disposer.
   */
  register(spec: MetricSpec): () => void {
    MetricName(spec.name)
    if (this.resolve(spec.name) !== undefined) {
      throw new Error(`prompt-metric: metric "${spec.name}" is already registered`)
    }
    // oxlint-disable-next-line typescript/no-misused-promises -- exact synchronous disposer preserves Cordis effect identity
    return this.ctx.effect(function* (this: PromptMetricRegistry) {
      this.specs.push(spec)
      yield () => {
        this.specs.splice(this.specs.indexOf(spec), 1)
        this.ctx.emit('prompt-metric/change')
      }
      this.ctx.emit('prompt-metric/change')
    }.bind(this), 'promptMetrics.register()')
  }

  /**
   * Every registered metric, detached, in registration order.
   * @returns a fresh array over the registered specs.
   */
  metrics(): MetricSpec[] {
    return [...this.specs]
  }

  /**
   * Resolve one metric by name.
   * @param name - metric name to resolve.
   * @returns the matching spec, or `undefined` when unknown.
   */
  resolve(name: MetricName | string): MetricSpec | undefined {
    return this.specs.find(spec => spec.name === name)
  }
}

export default PromptMetricRegistry
