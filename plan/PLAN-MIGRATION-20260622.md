# PLAN-BAIZE-GRAPH-RAG-MIGRATION — baize-graph-rag 迁移 plan

> **父规范**: `baize-loop/plan/baize-chat/17-full-specification.md` §11  
> **作者**: BaiZe 架构  
> **创建时间**: 2026-06-22  
> **状态**: pending approval

---

## ASSUMPTIONS

- A1: baize-graph-rag 已是事实 slot 形态, 补 slot.json 即可挂载
- A2: 实体/关系抽取能力依赖 embedding (经 baize-switch)

---

## 1. Objective

将 baize-graph-rag 从 `baize-loop/packages/` 移入 `baize-slot/baize-graph-rag/`,
补全 slot.json, 作为知识图谱检索 slot 独立运行。

---

## 2. 迁移清单

| 来源 | 目标 | 改造量 |
|------|------|--------|
| `baize-loop/packages/baize-graph-rag/` | `baize-slot/baize-graph-rag/` | 移仓 |

---

## 3. Task 清单

### Task 1: 移仓 + 补 slot.json
- [x] T1.1 `slot.json` 已创建 (type: process)
- [ ] T1.2 将 baize-graph-rag 源码移入 `baize-slot/baize-graph-rag/`
- [ ] T1.3 实现 BaizeSlot 接口 (load/init/handle/unload/health)
- [ ] T1.4 确认 graph.entity.search / graph.relation.query 能力可用

### Task 2: 集成验证
- [ ] T2.1 embedding 请求经 baize-switch
- [ ] T2.2 实体/关系抽取 + 图遍历检索端到端验证
- [ ] T2.3 与 baize-chat 的 Phase 1 协作流 (并行召回) 集成测试

---

## 4. 验证标准

- [ ] 实体抽取 + 关系抽取功能正常
- [ ] 1-hop / 2-hop 图遍历检索可用
- [ ] soft delete 失效处理正常
- [ ] 与 memory-core 并行召回归并到 chat prompt

---

## 5. 排期

**Phase 1 (Iteration 0)** — 移仓
**Phase 2** — BaizeSlot 接口实现 + 与 chat 集成
