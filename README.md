# @local/dsh-toxic-editor

毒舌编辑（自评）——DSH Host 插件 v0.1。

- **常驻规矩**：写完任何设定/副本/脑洞/文案/正文节选，先用 `toxic_review` 自剖一遍，再决定交不交。
- **工具 `toxic_review`**（`text`, `kind`, `title`）：逐条挑刺 → 评分 → 判词 → 必须改的清单；每次自评写入 `<logDir>/toxic-editor-log.jsonl`。
- 检查项：概念超 42 字、没有主角/主角没有想要的东西、金手指无代价、规则少于 4 条/没有陷阱/没有输赢、套话词、直接说感受、超 48 字长句、诡异等词反复出现、正文没有一句对白等。
- 配置：`enabled`、`logDir`、`failBelow`。

详见 `docs/DETAIL.md`（检查项、版本路线、维护规则）。
