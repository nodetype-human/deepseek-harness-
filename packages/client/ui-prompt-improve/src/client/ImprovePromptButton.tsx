import { useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the ui-conversation SlotMap merge (the input.right seat and
// its InputZone owner share).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ImprovePromptInjected } from './index.ts'
import css from './ImprovePromptButton.module.css'

/** Full improve-chip props: runtime share (InputZone owner + standard kit), injected rewrite verb & the locale seat. */
export type ImprovePromptProps =
  PropsRuntime<'conversation.input.right'> & InjectFace<ImprovePromptInjected> & PropsLocale<'promptImprove'>

/**
 * An optional prompt-improvement affordance beside the send button. The chip
 * rewrites the current draft into an optimized structured XML prompt and
 * replaces the draft in place for review; Alt-click improves and then sends.
 * Disabled while the draft is empty, the machine is not plain, or a rewrite is
 * in flight.
 */
export function ImprovePromptButton({ input, inputActions, improve, t }: ImprovePromptProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const draft = input.draft
  const enabled = !busy && input.phase === 'plain' && draft.trim() !== ''

  const run = (andSend: boolean): void => {
    /* v8 ignore next 1 -- the button is disabled whenever !enabled, so onClick cannot fire; the guard only fences programmatic misuse. */
    if (!enabled) return
    setBusy(true)
    setError(null)
    void improve(draft).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (result.improved.trim() === '') {
        setError(t('err.empty'))
        return
      }
      inputActions.setDraft(result.improved)
      if (andSend) inputActions.submit()
    }, (callError: unknown) => {
      setBusy(false)
      setError(callError instanceof Error ? callError.message : t('err.failed'))
    })
  }

  return (
    <div className={css.wrap}>
      <button
        type="button"
        className={busy ? `${css.btn} ${css.busy}` : css.btn}
        disabled={!enabled}
        aria-label={t('btn.aria')}
        title={t('btn.title')}
        onClick={event => run(event.altKey)}
      >
        <span className={css.icon} aria-hidden="true">✦</span>
        <span>{busy ? t('btn.busy') : t('btn.label')}</span>
      </button>
      {error !== null ? <span className={css.error} role="alert">{error}</span> : null}
    </div>
  )
}
