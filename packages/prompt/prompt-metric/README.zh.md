# @deepseek-ai/dsh-prompt-metric

[English](README.md) | 中文

提示词优化 seam 的度量能力。`PromptMetricRegistry`（`ctx.promptMetrics`）是命名的评分函数注册表，评分函数作用于与签名关联的证据样本；评估与优化在此解析各自的目标，使两者命名同一个度量。度量为一个 `MetricSample`——签名、示例、预测——分级出一个 `MetricScore`，其 `score` 位于 [0, 1]，其可选的 `feedback` 文本供反思式优化器与分数一并消费。

本包以导出工厂的形式提供两个纯提供者：

- `conformanceMetric()` 将签名的结构裁决映射为固定分数——pass 1、warning 0.5、fail 0、not-applicable 1——当预测携带字段时按产生的字段名分级，否则按声明的输出类型分级。
- `deterministicCheckMetric(checks)` 对预测输出字段求值固定的 `equals` / `contains` / `not-contains` 检查，不经模型调用；分数为通过比例。对缺失字段的检查使 `equals` 与 `contains` 失败、使 `not-contains` 通过。

## 设计说明

- 注册是 Cordis 效果；重复的度量名抛出异常，撤销与注册一样发出 `prompt-metric/change`。
- 同步提供者直接返回分数；度量形态允诺 Promise，以便模型评审提供者无需形态变更即可注册。

## 模型体验

无，注册表只保存评分函数，不发起任何模型请求；调用模型的评审提供者自行拥有其请求上下文，并在其注册处留痕。

#### KV Cache 影响

无，本包不发起任何模型请求，也不使任何消费者已持有的前缀失效。

## 已知限制与延期工作

- **无模型评审提供者** — 休眠的 `critic.*` 目录家族尚无注册的消费者；评审度量在构建时是同一注册表下可选启用、受审计的提供者。
- **无文件检查** — `deterministicCheckMetric` 只对预测值分级；对运行所写文件的检查属于拥有文件系统访问的提供者。
