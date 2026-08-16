/**
 * Branded identity of one registered metric.
 * @module @deepseek-ai/dsh-prompt-metric/brand
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity of one registered metric. */
export type MetricName = Branded<'MetricName'>

/**
 * Brand one non-empty metric name.
 * @param value - the name to brand.
 * @returns the branded name.
 */
export function MetricName(value: string): MetricName {
  if (value.trim().length === 0) {
    throw new Error('prompt-metric: metric name must be a non-empty string')
  }
  return value as MetricName
}
