# Agent Note: Composer prompt-improve affordance

Status: implemented

[English](2026-08-16-composer-prompt-improve-affordance.md) | 中文

## Problem

用户在作曲器中以自由形式的自然语言撰写 agent 请求。结构良好的提示词——清晰的任务陈述、显式的上下文、一个角色、钉死的输出形态——可度量地改进模型输出，但把草稿手工重写成那种形态是没人会采纳的摩擦。harness 没有任何 affordance 能在撰写时点把草稿转化为优化的结构化提示词，而定制操作唯一的客户端→Host 路径是重量级的 typert Remote seam。

## Decision

两个检入的包在发送按钮旁提供可选的一键重写。

`@deepseek-ai/dsh-host-prompt-improve` 在 `promptImprove` 命名空间下注册一个 Remote-only 的 `TypertRemoteService`，只有一个直接方法 `improve`。每次调用针对 `ctx.agentDefaultModel.currentSelection()` 运行一次辅助 `ctx.llm.stream()`——一个永不追加进会话转录的非会话式请求——由一份从 Claude 提示词最佳实践提炼的固定 meta 提示词引导（清晰、动机、角色、XML 结构、长上下文排序、肯定式表述、显式输出格式、agentic/思考指导）。输入有界（32,000 字符），输出有上限（4,096 token）；空草稿、超长草稿、空回复、输出上限终止与提供方失败都落入 `{ ok: false, error }` 分支而不是抛出，单个包裹的 markdown 围栏被防御性地剥除。该服务由 `packages/bundle/web-app/cordis.patch.yml` 中的 `prompt-improve` 行组合；其线面由 Typert 生成，并通过 `api-remotes` 组合为浏览器挂载。

`@deepseek-ai/dsh-client-ui-prompt-improve` 在 conversation 声明的 `conversation.input.right` 列表席位、紧邻发送按钮之前注册一个 "Improve" chip。chip 从 InputZone owner share 读取草稿与机器阶段，通过注入的 face 调用 Remote，并通过标准 `inputActions`（`setDraft`，Alt-点击时 `submit`）写回结果。它只保存瞬时的忙/错误状态，草稿为空或阶段非 plain 时禁用，其文案在 `promptImprove` locale 命名空间内本地化。

## Alternatives considered

动态 Cordis 插件可以避免新包，但本会话的模型对 `cordis_define` 的 `oneOf` `plugin` 参数做了双重编码，因此动态定义被拒绝；检入的包与模型无关且在重启后存活。确定性模板重写（无 LLM）被拒绝，因为它无法把最佳实践指导应用到草稿的实际内容上。`/improve` 斜杠命令被拒绝，因为它记录一个可见的命令节点，且不位于发送按钮旁。

## Consequences

代价：两个新包及其完整伴生面（invariant、README、测试）、typert 生成，以及在 web-app 组合、`api-remotes`、两个 tsconfig 聚合与源启动路径映射中的接线；每次重写在默认模型上花费一次提供方请求。收益：一个始终可用、重启后存活的提示词结构化 affordance，恰好位于撰写时点，复用认可的 Remote seam 与作曲器的标准输入面，不触碰 InputBar 内部。重写只面向默认模型选择；按会话的模型或推理强度覆盖、预览/撤销步骤，以及本地化文案评审仍延期。
