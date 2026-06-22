# @timywel/baize-graph-rag

> 白泽图谱记忆核心库: 实体/关系抽取 + 图遍历检索 + soft delete 失效处理
> (BaiZe graph RAG core: entity/relation extraction, 2-hop BFS graph traversal, soft-delete invalidation)

## 状态

**v0.2.0** — slot 形态完整, 可挂载到 baize-loop 主控 (见 `slot.json`)

- [x] 实体/关系抽取 (`extractor.ts`, 业务层注入 `MemoryExtractionProvider`)
- [x] 2 跳 BFS 图遍历 (`walker.ts`, entity-type 限定)
- [x] 模糊合并 (jaro-winkler ≥ 0.88) + soft delete (confidence < 0.5)
- [x] 文件 IO + 进程内 mutex (`store.ts` / `mutex.ts`)
- [x] BaizeSlot 适配 (3 capabilities)
- [x] 47 测试通过 (vitest)

## 暴露的 slot capabilities

| Route | 实现 |
|-------|------|
| `graph.entity.search` | `walk()` — 2 跳 BFS, 命中实体 |
| `graph.relation.query` | `walk()` — 2 跳 BFS, 返回关系列表 |
| `graph.entity.link` | `upsertGraph()` — 实体合并 + 关系追加 |

## 安装

```bash
npm install @timywel/baize-graph-rag
```

## 用法 (作为库)

```ts
import { walk, upsertGraph } from '@timywel/baize-graph-rag';

// 检索: 用户 → 2 跳 BFS
const result = walk('我喜欢什么颜色', { profileId: 'alice' });
if (result.matched) {
  console.log(result.facts); // ["用户喜欢:天蓝色", ...]
}

// 写入: 抽取 → 合并 → 持久化
upsertGraph(
  {
    entities: [{ type: 'Color', canonical_name: '天蓝色', confidence: 0.9 }],
    relations: [{ from: 'alice', from_type: 'User', relation: '喜欢', to: '天蓝色', to_type: 'Color', confidence: 0.9 }],
    invalidates: [],
  },
  { profileId: 'alice' }
);
```

## 用法 (作为 slot)

```ts
import { createSlot } from '@timywel/baize-graph-rag';
import manifest from './slot.json';

const slot = createSlot(manifest);
await slot.load(ctx, manifest);
await slot.init();
// 主控调用 slot.handle({ route: 'graph.entity.search', body: { query } })
```

## 关联文档

- `baize-loop/plan/baize-chat/17-full-specification.md` §7.0 — 三 Slot 协作模型
- `baize-loop/plan/baize-chat/12-graph-rag-integration-20260622-093256.md` — 集成计划

## License

MIT © Tim Ywel
