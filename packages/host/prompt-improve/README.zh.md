# @deepseek-ai/dsh-host-prompt-improve

[English](README.md) | 中文

Host 端 Remote 服务，将作曲器的自然语言草稿重写为优化的结构化 XML 提示词。`PromptImproveGateway` 注册 `promptImprove` 服务并发布一个生成的直接 Remote：`promptImprove/improve`。每次调用针对当前默认模型选择运行一次辅助 `ctx.llm.stream()`，由一份从 Claude 提示词最佳实践提炼的 meta 提示词引导（清晰、动机、角色、XML 结构、长上下文排序、肯定式表述、显式输出格式，以及 agentic/思考指导），返回重写后的 XML 提示词，或携带原因的业务失败。

回复被钉死为仅 XML 提示词；单个包裹的 markdown 围栏被防御性地剥除。空草稿与超过 32,000 字符的草稿在任何模型调用之前被拒绝。公共载荷类型位于 `./types`，Typert 生成由 `./typert` 与 `./remote` 暴露的 Host 与 Client Remote 工件。

该服务是 Remote-only 的，有意不声明任何同进程 Cordis `Context` 合并。客户端包通过显式的 [`api-remotes`](../../api/remotes/README.md) 组合消费它，而不是导入 Host 实现。

## 模型体验

### 辅助重写调用

#### 模型看到的内容

每调用一条用户消息：以 `<raw_request>` 标签包裹草稿的重写指令。请求携带包内自有的最佳实践系统提示词，无工具、无会话历史：

##### 最佳实践重写指导

```markdown
You are an expert prompt engineer. Rewrite the raw user request into an optimized, structured XML prompt by applying Claude prompting best practices.

Apply these principles:
1. Be clear and direct: make the task, desired output, format, and constraints explicit and specific; use numbered steps when order or completeness matters.
2. Add context: include the motivation and background the request implies so the goal is unambiguous.
3. Give a role: open with a concise expert role suited to the task.
4. Structure with XML tags: wrap each kind of content in its own descriptive tag; use consistent, descriptive tag names; nest tags when content has a natural hierarchy.
5. Order for long content: place long reference data near the top and the question or command at the end.
6. Phrase instructions positively: state what to do rather than what to avoid.
7. Specify the output format explicitly; an XML format indicator can pin the response shape.
8. For multi-step or agentic tasks: use explicit action language, direct parallel execution of independent tool calls, and ask for incremental progress and state tracking where relevant.
9. For complex reasoning, invite the model to think step by step before answering.
10. Preserve the user's intent, specifics, and language. Make reasonable implicit defaults explicit; never invent requirements that change the meaning.

Produce one structured XML prompt using this skeleton, omitting any section that has no content, and adding task-specific tags where helpful:
<role>the expert role for this task</role>
<context>background and motivation</context>
<task>one clear task statement</task>
<instructions>ordered, specific steps or directives</instructions>
<constraints>hard limits and rules</constraints>
<output_format>exact expected output shape</output_format>
<examples>only when examples genuinely help</examples>

Reply rules:
- Output ONLY the XML prompt: no preamble, no explanation, no markdown code fences.
- Keep the same language as the original request.
- Never answer the request itself; only rewrite it.
```

#### Token 影响

独立的辅助请求：固定系统提示词加草稿，输出上限 4,096 token；任何会话中都不保留内容。

#### KV Cache 影响

独立的模型请求；每次重写自包含，因此既不复用也不预热会话前缀。

## 已知限制与延期工作

- **仅默认模型** — 重写总是使用 `agentDefaultModel.currentSelection()`；无法指向特定会话所选的模型或推理强度。
- **无会话归属** — 辅助调用不与会话日志关联，因此重写无法从任何会话历史重建。
- **输出有界** — 超过 4,096 token 输出上限的重写会失败而非截断，并请求更短的草稿。
