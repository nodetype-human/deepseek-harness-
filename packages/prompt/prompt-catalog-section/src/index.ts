/**
 * Serves one catalogue signature's prompt text as a system-prompt section,
 * resolved from `ctx.promptCatalog` at every assembly — the composition root
 * resolves the prompt instead of hardcoding it. Named exports preserve loader
 * injection metadata.
 * @module @deepseek-ai/dsh-prompt-catalog-section
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
// Type-only: project the consumed service declarations onto this module.
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-prompt-catalog'

/** Required deployment choice for one catalogue-served prompt section. */
export interface Config {
  /** Signature name whose fulfilling text the section serves. */
  signature: string
  /** Exact variant version; absent serves the most recently registered variant. */
  version?: string
  /** Section order in the assembled prompt; the persona slot by default. */
  order?: number
  /** Section registration name; derived from the signature by default. */
  sectionName?: string
  /** Treat the resolved text as the complete system prompt. */
  complete?: boolean
}

/** Loader schema for the catalogue-served prompt section. */
export const Config: z<Config> = z.object({
  signature: z.string().required(),
  version: z.string(),
  order: z.number().default(0),
  sectionName: z.string(),
  complete: z.boolean().default(false),
})

/** Cordis plugin name. */
export const name = 'prompt-catalog-section'
/** Services required before the section registers. */
export const inject = ['systemPrompt', 'promptCatalog']

/**
 * Register the catalogue-resolved prompt section. An unknown signature fails
 * the assembly that meets it.
 * @param ctx - context exposing the system-prompt and catalogue services.
 * @param config - signature, optional variant, order, name, and completeness.
 */
export function apply(ctx: Context, config: Config): void {
  const signature = config.signature
  if (signature.trim().length === 0) {
    throw new Error('prompt-catalog-section: signature must be a non-empty string')
  }
  const sectionName = config.sectionName ?? `catalog:${signature}`
  ctx.systemPrompt.section({
    name: sectionName,
    order: config.order ?? 0,
    complete: config.complete ?? false,
    text: () => {
      const def = ctx.promptCatalog.resolve(signature, config.version)
      if (def === undefined) {
        const versioned = config.version === undefined
          ? signature
          : `${signature} v${config.version}`
        throw new Error(`prompt-catalog-section: catalogue has no prompt for "${versioned}"`)
      }
      return def.text
    },
  })
}
