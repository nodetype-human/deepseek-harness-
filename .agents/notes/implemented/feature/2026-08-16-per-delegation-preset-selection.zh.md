# Agent Note: Per-delegation preset selection

Status: implemented

[English](2026-08-16-per-delegation-preset-selection.md) | 中文

## 问题

委派的子 agent 总是加入父级 standing agent-preset 组合（`composeFrom`），因此一个委派方 agent 无法把工作拆到异构的 agent config 上——运行在某个 preset 上的 planner agent 想把一个单元委派给编码 preset、另一个单元委派给评审 preset，只能另开顶层会话。当时仅有的组合选择器是创建时的会话级 preset 选择，以及空白会话的 recompose 契约，两者都覆盖不到会话中按次委派的路由。

## 决策

`SubagentStartRequest` 新增可选的 `agentPreset: string`，并通过配套的 `SubagentCapabilities.agentPreset` 能力标志对外声明。设置时，`applyChildComposition` 按名册的 standing mount 挂载指定 preset，取代加入父级当前组合；未设置时，原先的认父语义不变。该选择记录在两个持久化位置：子 agent 会话的 header（`childSessionMeta`），使冷读其转录时能重建子 agent 实际运行所用的工具集；以及可继续子 agent 的版本 3 `subagent/descriptor` 事件，使冷恢复即便在父级组合已经变更之后，也会按描述符所记录的 preset 重组装。

各提供方按能力分别声明支持：`spawn` 支持（新子 agent 没有可被歪曲的继承历史）；`fork` 以及全部进程外提供方（`acp`、`codex`、`claude-code`、`dsh-sdk`）不支持。`startContinuable` 另外会在以父级历史播种子 agent 的提供方上拒绝显式指定，因为继续管理器——而非提供方——负责组装可继续子 agent，一次性能力标志管不到那条路径。

面向模型的 `subagent`/fork 工具新增 `preset` 参数，并新增按实例配置的 `allowedPresets`。守卫位于工具的 `execute`：不允许的 id 在触及名册之前失败；未知的 id 经由 `agentPresets.resolve` 失败并列出可用 preset；在没有名册的部署中指定名称会明确失败，而不是悄悄回落为继承（schema 措辞不是执行——同文件中 `run_in_background` 的先例）。

组合辅助函数从同步变为异步，因为 `mount` 要等待 standing-mount 校验，而 `composeFrom` 刻意同步且不会失败。两个调用点（一次性驱动、继续管理器）都在创建窗口内等待它；失败的挂载经由工厂既有的事务把未发布的子 agent 回滚。

## 文件地图

- 请求与能力契约：`packages/subagent/subagent/src/types.ts`（`SubagentStartRequest.agentPreset`、`SubagentCapabilities.agentPreset`）。
- 持久化描述符 v3：`packages/subagent/subagent/src/descriptor.ts`（原为 v2；v2 载荷不再可恢复，在预发布的磁盘格式立场下可接受）。
- 组装与 header 记录：`packages/subagent/subagent/src/child-agent.ts`（`applyChildComposition` 异步挂载/认父分支，`childSessionMeta` 显式优先解析）。
- 可继续创建/描述符/恢复接线：`packages/subagent/subagent/src/continuation.ts`；播种提供方拒绝位于 `packages/subagent/subagent/src/index.ts`（`startContinuable`）。
- 提供方：`subagent-spawn-in-process`、`subagent-fork-in-process`、`subagent-acp`、`out-of-process.ts`（`NO_START_CAPABILITIES`）中的能力标志。
- 一次性驱动：`packages/subagent/subagent-in-process-driver/src/index.ts`。
- 模型工具：`packages/subagent/tool-subagent/src/index.ts`（`preset` 参数、`allowedPresets` 守卫、名册前置解析）。

## 备选方案

- **提供方配置绑定（`provider: spawn@code`）**：把 preset 绑在组合里而不是请求里。可静态枚举、挂载即校验，但静态恰恰不满足动机场景——模型在委派时按单元选择 config，而不是在部署时选，且（提供方 × preset）的组合行会成倍增长。
- **什么都不做（会话＋空白 recompose）**：保持最小的缝，但 recompose 一旦有了轮次即不可用，因此运行中的 agent 无法触达异构委派；为每个 preset 另开顶层会话又会丢失父级谱系、深度记账与可继续的问答通道。
- **fork 接受显式 preset**：否决，因为 fork 种子会重放父级已完成的轮次，而在另一份组合下重放它们，等于改写被继承历史产生时所用的组合——正是子 header 的 `agentPreset` 字段所要防止的同类缺陷，只不过被放进了同一会话内部。

## 后果

所得：一个 planner 式父级可以在同一会话内委派异构单元（把 `consult_planner` 的工作图跑成混合 preset 的团队）；显式 preset 子 agent 的冷读与冷恢复都能重建其实际运行的组合，并以描述符为唯一持久化权威；能力标志与播种提供方两道门面让请求/拒绝行为在最早时点响亮可见。

代价：`SUBAGENT_DESCRIPTOR_VERSION` 从 2 升至 3，因此 v2 持久化的子 agent 报告为不可恢复（在预发布磁盘格式立场下接受）；`applyChildComposition` 变为异步使创建窗口延长一次 mount 等待；在子 agent 持久化之后删除其 preset 会让该子的冷恢复明确失败而不是重新加入父级——这是刻意取舍，但运维可见。

## 测试

- `packages/subagent/subagent-in-process-driver/tests/preset-inheritance.spec.ts`：显式指定的组装与 header 记录；未知 preset 在任何子 agent 组装之前拒绝。
- `packages/subagent/subagent/tests/continuation-preset.spec.ts`（新增）：可继续创建按显式 preset 组装、冷恢复按描述符重组装（以父级不变的活链为区分基准）、未指定时保持继承现状，以及可继续 fork 的拒绝。
- `packages/subagent/subagent-fork-in-process/tests/subagent-fork-in-process.spec.ts`：一次性 fork 在服务能力边界拒绝显式 preset。
- `packages/subagent/tool-subagent/tests/tool-subagent.spec.ts`：`allowedPresets` 守卫、未知 preset 的名册报错、向提供方请求的透传，以及无名册拒绝。
- `pnpm run test:snapshot:refresh` 为新增的 `preset` 参数重新记录了组装应用的期望输出；完整的无密钥 snapshot 回放通过。
