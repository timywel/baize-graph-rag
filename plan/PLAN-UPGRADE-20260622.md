# PLAN-BAIZE-GRAPH-RAG-UPGRADE — baize-graph-rag 升级计划

> **作者**: BaiZe 架构 · **创建**: 2026-06-22 · **状态**: pending approval
> **父规范**: `plan/baize-chat/17-full-specification.md` §4.5b, §7.0

---

## 1. 目标

baize-graph-rag 升级为标准 slot，预置 sqlite-vec 实体 embedding 接口，完成与 chat 的并行召回集成。

## 2. Task 清单

### 2.1 BaizeSlot 接口 (P1)

- [ ] 实现 `load/init/handle/unload/health`
- [ ] `handle()`: 支持 `graph.entity.search` / `graph.relation.query` / `graph.entity.link`

### 2.2 sqlite-vec 预置 (P3 实施, 接口 P1 预留)

- [ ] 定义 `GraphVectorDriver` 接口
- [ ] 初始 `NoopGraphVectorDriver`
- [ ] `graph-embedding.db` VIRTUAL TABLE 已设计（entity_vec + relation_vec）

### 2.3 与 chat 并行召回集成

- [ ] 订阅 `chat.message.created` 事件
- [ ] 与 memory-core 并行召回，300ms 超时
- [ ] 结果交给 chat 拼 system prompt

### 2.4 前后端测试

- [ ] 单测: 实体抽取 / 关系抽取 / 图遍历 (≥ 30 case)
- [ ] 前端: graph-rag 管理页面正常
- [ ] Playwright: graph-rag 召回集成 chat 验证 (端到端)
- [ ] 性能: 1-hop traversal ≤ 100ms, 2-hop ≤ 300ms

## 3. 验收

- [ ] 4 条件全部满足后 Phase 3 无缝切换 Noop → 真实 sqlite-vec
- [ ] 前端无回归
