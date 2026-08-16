/** `promptImprove` namespace dictionaries (the composer improve chip's copy). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'btn.label': '优化',
  'btn.busy': '优化中…',
  'btn.aria': '将草稿优化为结构化 XML 提示词',
  'btn.title': '将草稿优化为结构化 XML 提示词（Alt-点击：优化并发送）',
  'err.empty': '模型未返回任何内容。',
  'err.failed': '提示词优化失败。',
} satisfies Record<string, string>

/** The promptImprove namespace key union. */
export type PromptImproveKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'btn.label': 'Improve',
  'btn.busy': 'Improving…',
  'btn.aria': 'Rewrite the draft into an optimized structured XML prompt',
  'btn.title': 'Rewrite the draft into an optimized structured XML prompt (Alt-click: improve and send)',
  'err.empty': 'The model returned no text.',
  'err.failed': 'Prompt improvement failed.',
} satisfies Record<PromptImproveKey, string>
