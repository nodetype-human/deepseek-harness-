/**
 * One-call auxiliary generation assembly: the shared tail every auxiliary
 * caller runs after building its request — stream the chunks under the abort
 * signal, validate the terminal finish reason, and join the text blocks.
 *
 * @module @deepseek-ai/dsh-llm/stream-text
 */

import { BlockAssembler } from './assembler.ts'
import type { FinishReason, StreamChunk } from './types.ts'

/**
 * Assemble one auxiliary generation into joined text. The signal is checked
 * before the first chunk, between chunks, and after the last one; the
 * caller's finish validator maps the terminal reason to an error when the
 * generation must fail closed.
 * @param chunks - the provider stream to assemble.
 * @param signal - cancellation bounding the assembly.
 * @param finishToError - the caller's finish-reason validator; returning
 * `undefined` accepts the finish.
 * @returns the text blocks joined with newlines; non-text blocks are dropped.
 */
export async function assembleStreamText(
  chunks: AsyncIterable<StreamChunk>,
  signal: AbortSignal,
  finishToError: (finish: FinishReason) => Error | undefined,
): Promise<string> {
  signal.throwIfAborted()
  const assembler = new BlockAssembler()
  for await (const chunk of chunks) {
    signal.throwIfAborted()
    assembler.push(chunk)
  }
  signal.throwIfAborted()
  const terminalError = finishToError(assembler.finish)
  if (terminalError !== undefined) throw terminalError
  const blocks = assembler.blocks()
  return blocks
    .filter((block): block is Extract<(typeof blocks)[number], { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
}
