# @deepseek-ai/dsh-client-ui-prompt-improve

[English](README.md) | 中文

作曲器 affordance：在 `conversation.input.right` 工具行席位、紧邻发送按钮之前，添加一个可选的 "Improve" chip。点击 chip 通过 [`promptImprove` Remote](../../host/prompt-improve/README.md) 将当前草稿重写为优化的结构化 XML 提示词，并原地替换草稿，以便发送前审阅；Alt-点击则改进后直接发送，不再有单独的审阅步骤。

chip 从 InputZone owner share 读取草稿与机器阶段，并通过标准 `inputActions` 面（`setDraft`、`submit`）写入；它只保存瞬时的忙/错误状态。草稿为空、输入机器不在 plain 阶段，或已有一次重写在途时，它处于禁用状态，并将 Remote 或业务失败内联呈现。

## 模型体验

通过 Host 的 `promptImprove` Remote 间接影响：浏览器端只注册一个 slot 条目，自身不发起任何模型请求；每次点击在那里触发一次辅助提供方请求（见该包的模型体验）。

#### KV Cache 影响

无；本包不组装任何模型输入。

## 已知限制与延期工作

- **仅英文文案** — chip 标签与内联错误串未本地化；locale 字典延期。
- **无预览/撤销** — 重写原地替换草稿；先前的草稿只能通过作曲器自身的撤销找回。
- **单重重写模型** — chip 总是指向 Host 默认模型选择；无法按重写字选择模型或推理强度。
