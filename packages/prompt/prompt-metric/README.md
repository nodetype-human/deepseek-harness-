# @deepseek-ai/dsh-prompt-metric

English | [中文](README.zh.md)

Metric capability for the prompt-optimization seams. `PromptMetricRegistry` (`ctx.promptMetrics`) is the registry of named scoring functions over signature-linked evidence samples; evaluation and optimization resolve their objective here so both name the same metric. A metric grades one `MetricSample` — signature, example, prediction — into a `MetricScore` whose `score` lies in [0, 1] and whose optional `feedback` text a reflective optimizer consumes alongside the score.

The package ships two pure providers as exported factories:

- `conformanceMetric()` maps the signature's structural verdict onto a fixed score mapping — pass 1, warning 0.5, fail 0, not-applicable 1 — grading produced field names when the prediction carries fields and declared output types otherwise.
- `deterministicCheckMetric(checks)` evaluates fixed `equals` / `contains` / `not-contains` checks over the prediction's output fields without a model call; the score is the passing fraction. A check over an absent field fails `equals` and `contains` and passes `not-contains`.

## Design notes

- Registrations are Cordis effects; duplicate metric names throw, and withdrawal emits `prompt-metric/change` like registration does.
- Synchronous providers return the score directly; the metric shape admits a promise so a model-backed judge can register without a shape change.

## Model Experience

None, as the registry holds scoring functions and issues no model requests; judge providers that call a model own their request context and log it where they register.

#### KV Cache effect

None, as the package issues no model requests and invalidates no prefix any consumer already holds.

## Known Limitations and Deferred Work

- **No model-backed judge provider** — the dormant `critic.*` catalogue family has no registered consumer; a judge metric is an opt-in, audited provider of this same registry when one is built.
- **No file-inspecting checks** — `deterministicCheckMetric` grades prediction values only; checks over files a run wrote belong to a provider with filesystem access.
