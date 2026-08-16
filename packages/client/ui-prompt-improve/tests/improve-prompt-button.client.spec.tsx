// @vitest-environment jsdom
/**
 * ImprovePromptButton over the InputZone owner share: the chip is disabled on an
 * empty draft or a non-plain machine phase, rewrites the draft in place on click,
 * adds a submit on Alt-click, and surfaces business and transport failures inline.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { PromptImproveResult } from '@deepseek-ai/dsh-host-prompt-improve/types'
import { ImprovePromptButton, type ImprovePromptProps } from '../src/client/ImprovePromptButton.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: ImprovePromptProps['t'] = makeTranslate(zh, commonZh)

const ARIA = zh['btn.aria']

interface SetupOptions {
  draft?: string
  phase?: 'plain' | 'adjudicating' | 'claimed' | 'submitting'
  improve?: (text: string) => Promise<PromptImproveResult>
}

function setup({ draft = 'make it better', phase = 'plain', improve }: SetupOptions = {}) {
  const setDraft = vi.fn()
  const submit = vi.fn()
  const props = {
    input: { draft, phase },
    inputActions: { setDraft, submit },
    improve: improve ?? (async () => ({ ok: true, improved: '<task>better</task>', provider: 'p', model: 'm' })),
    t,
  } as unknown as ImprovePromptProps
  render(<ImprovePromptButton {...props} />)
  return { setDraft, submit }
}

const chip = () => screen.getByRole('button', { name: ARIA })

describe('ImprovePromptButton', () => {
  it('renders the localized label', () => {
    setup()
    expect(chip().textContent).toContain(zh['btn.label'])
  })

  it('is disabled on an empty or whitespace draft', () => {
    setup({ draft: '' })
    expect((chip() as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    setup({ draft: '   ' })
    expect((chip() as HTMLButtonElement).disabled).toBe(true)
  })

  it('is disabled while the machine is not in the plain phase', () => {
    setup({ phase: 'submitting' })
    expect((chip() as HTMLButtonElement).disabled).toBe(true)
  })

  it('rewrites the draft in place on click without sending', async () => {
    const improve = vi.fn(async () => ({ ok: true as const, improved: '<task>xml</task>', provider: 'p', model: 'm' }))
    const { setDraft, submit } = setup({ draft: 'raw ask', improve })
    fireEvent.click(chip())
    expect(improve).toHaveBeenCalledWith('raw ask')
    await waitFor(() => expect(setDraft).toHaveBeenCalledWith('<task>xml</task>'))
    expect(submit).not.toHaveBeenCalled()
  })

  it('improves and then sends on Alt-click', async () => {
    const { setDraft, submit } = setup({ draft: 'raw ask' })
    fireEvent.click(chip(), { altKey: true })
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    expect(setDraft).toHaveBeenCalledWith('<task>better</task>')
  })

  it('does nothing while disabled', async () => {
    const improve = vi.fn()
    setup({ draft: '', improve })
    fireEvent.click(chip())
    expect(improve).not.toHaveBeenCalled()
  })

  it('surfaces a business failure inline and stays enabled', async () => {
    const improve = vi.fn(async () => ({ ok: false as const, error: 'model said no' }))
    setup({ improve })
    fireEvent.click(chip())
    expect(await screen.findByText('model said no')).toBeTruthy()
    expect((chip() as HTMLButtonElement).disabled).toBe(false)
  })

  it('surfaces an empty improvement with the localized empty message', async () => {
    const improve = vi.fn(async () => ({ ok: true as const, improved: '   ', provider: 'p', model: 'm' }))
    setup({ improve })
    fireEvent.click(chip())
    expect(await screen.findByText(zh['err.empty'])).toBeTruthy()
  })

  it('surfaces transport rejections, rendering the message for Errors', async () => {
    const improve = vi.fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce('socket closed')
    setup({ improve })
    fireEvent.click(chip())
    expect(await screen.findByText('network down')).toBeTruthy()
    fireEvent.click(chip())
    expect(await screen.findByText(zh['err.failed'])).toBeTruthy()
  })

  it('shows the busy label while a rewrite is in flight and single-flights clicks', async () => {
    let resolve!: (value: PromptImproveResult) => void
    const improve = vi.fn(() => new Promise<PromptImproveResult>((done) => { resolve = done }))
    setup({ improve })
    fireEvent.click(chip())
    await waitFor(() => expect(chip().textContent).toContain(zh['btn.busy']))
    fireEvent.click(chip())
    expect(improve).toHaveBeenCalledTimes(1)
    resolve({ ok: true, improved: '<task>x</task>', provider: 'p', model: 'm' })
    await waitFor(() => expect(chip().textContent).toContain(zh['btn.label']))
  })
})
