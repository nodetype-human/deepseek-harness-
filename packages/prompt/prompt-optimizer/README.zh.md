# @deepseek-ai/dsh-prompt-optimizer

[English](README.md) | 中文

与签名关联的提示词的演化 seam。`PromptOptimizer`（`ctx.promptOptimizer`）经由一次由预备 meta 提示词引导的辅助模型调用，将签名的目录变体变异为带谱系的子代，约束在争前沿的规模，并将改写者测得的改进折叠回 meta 变体的证据。优化器输出只以目录行的形式进入服务——子代以 `parentVersion` 边注册，并像任何人工创作的变体一样在选择服务下成熟；没有任何可加载物绕过目录。

## 行为

每一轮 `evolve()`：

1. 解析父变体（配置的版本或最近的注册），并拒绝未知签名、空白反馈，或已达 `frontierCap` 个在争变体的前沿。
2. 解析变异指导——增量模式用 `meta.rewrite`，结构模式用 `meta.restructure`，优先目录解析，否则用包内回退文本——并将父文本与其测得奖励（选择服务的先验，或 `unmeasured`）及失败反馈一并组装。
3. 发出一次辅助模型调用（无工具，受 `timeoutMs` 约束）并解析回复：最后一条 `RATIONALE:` 行之前的全部内容都是子代文本，该行本身是理由；包裹的代码围栏被剥除。提供方错误向上传播；空子代文本失败即显式报错。
4. 将子代注册为该签名的下一个整数版本，带指向父代的 `parentVersion` 边，并保留父代类型化的输入与输出字段。

`foldRewriterReward()` 是自指折叠：成熟子代相对父代的先验改进钳制到 `±rewardClamp`，映射到 [0, 1]，并经由选择服务记录在 meta 变体上，使改写者按其改写带来的改进程度被计分。

当请求携带会话时，每次辅助分发在调用前追加一条 `prompt-optimizer/request` 仅日志事件，记录确切的路由、签名、模式、父版本、消息与输出上限。

## 配置

| 字段 | 必需 | 默认值 | 含义 |
|---|---|---|---|
| `provider` | 是 | — | 变异调用的已注册提供方路由。 |
| `model` | 是 | — | 变异调用的模型 id。 |
| `timeoutMs` | 否 | `60000` | 端到端辅助请求期限。 |
| `maxOutputTokens` | 否 | `4096` | 辅助生成的输出 token 上限。 |
| `rewriteSignature` | 否 | `meta.rewrite` | 提供增量指导的目录签名。 |
| `restructureSignature` | 否 | `meta.restructure` | 提供结构指导的目录签名。 |
| `frontierCap` | 否 | `4` | 一个签名的前沿最多持有的在争变体数。 |
| `rewardClamp` | 否 | `0.5` | 折叠前对子-父先验差值的绝对界。 |

## 模型体验

### 辅助变异调用

#### 模型看到的内容

每轮一条用户消息：解析出的 meta 指导、`<parent_prompt>` 块中的父提示词、渲染出的测得奖励、失败反馈，以及回复契约（仅重写后的提示词，随后一条 `RATIONALE:` 结尾行）。调用不携带工具，也不携带会话历史。当目录中没有 meta 签名时，发送包内自有的回退指导：

##### 增量回退指导

```markdown
You are a prompt optimizer improving an agent's system prompt. Raise its WEAKEST measured dimensions WITHOUT changing the agent's role or its available tools.
```

##### 结构回退指导

```markdown
You are a prompt optimizer. This prompt has PLATEAUED on incremental edits, so try a fundamentally DIFFERENT STRUCTURE: reorganize into titled sections, pair each rule with its WHY, or invert prose into a tight checklist. PRESERVE the agent's role, its available tools, and its intent EXACTLY — change the FORM, never the capabilities.
```

#### Token 影响

独立的辅助请求：meta 指导加父提示词文本加反馈，受 `maxOutputTokens` 上限约束；会话中不保留任何内容。

#### KV Cache 影响

独立的模型请求；它既不延长也不使会话前缀失效。

## 已知限制与延期工作

- **无策展循环** — `evolve()` 由调用方触发；目前没有任何机制自动度量成熟的子代，或代其触发 `foldRewriterReward`。
- **仅内存证据** — 改写者折叠落在选择服务的内存证据中；持久化先验随 storage 消费者一并到来。
- **无单增量强制** — 子代可能同时改动多处；单增量谱系纪律目前是策展实践，不是机械检查。
- **仅整数版本** — `nextVersion` 拒绝注册版本不是正整数的签名。
