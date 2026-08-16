/**
 * Prompt-improve composer affordance, browser half: occupies the
 * `conversation.input.right` tool-row seat (immediately before the send
 * button) with an "Improve" chip. Clicking it rewrites the current draft into
 * an optimized structured XML prompt through the `promptImprove` Remote and
 * replaces the draft in place; Alt-click improves and then sends. Reads ride
 * the InputZone owner share; the only mutation verbs are the standard
 * `inputActions` draft write and submit.
 */
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.right seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { PromptImproveResult } from '@deepseek-ai/dsh-api-remotes/client'
import { ImprovePromptButton } from './ImprovePromptButton.tsx'
import { en, zh, type PromptImproveKey } from './locales.ts'

export type { PromptImproveKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The composer improve chip's copy. */
    promptImprove: PromptImproveKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'promptImprove'

/** Injected business face of the improve chip: one Remote rewrite verb. */
export interface ImprovePromptInjected {
  /**
   * Rewrite one draft into a structured XML prompt.
   * @param text - the current composer draft.
   * @returns the business outcome (improved prompt or failure reason).
   */
  improve: (text: string) => Promise<PromptImproveResult>
}

/** Required services: the seat's slot registry, the promptImprove Remote, and locale. */
export const inject = ['slots', 'remote', 'remote.promptImprove', 'locale']

/**
 * Client plugin body: register the improve chip over the promptImprove Remote.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-prompt-improve: dictionaries')

  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'improve-prompt',
    order: 10,
    locale: NS,
    inject: (_sessionId: SessionId): ImprovePromptInjected => ({
      improve: async (text) => {
        const result = await ctx.remote.promptImprove.improve({ text })
        if (!result.ok) return { ok: false, error: `${result.error.code}: ${result.error.message}` }
        return result.value
      },
    }),
  }, ImprovePromptButton))
}
