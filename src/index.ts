// src/index.ts
// 包入口: re-export 公共 API
// P4 (2026-06-12) 实施: 跟 baize-memory-core 同 ESM 模式

export const VERSION = "0.1.0";

// 类型
export type {
    EntityType,
    ExtractedEntity,
    ExtractedRelation,
    ExtractedInvalidate,
    GraphExtractionResult,
    GraphWalkResult,
    StoredEntity,
    StoredRelation,
    MemoryExtractionProvider,
} from "./types.js";

// 抽取
export { parseExtractionResult, extract, EXTRACT_SYSTEM_PROMPT } from "./extractor.js";

// 检索
export { walk } from "./walker.js";

// 持久化
export {
    loadEntities, loadRelations, saveEntities, saveRelations,
    withGraphLock, generateId,
} from "./store.js";

// 实体合并 + 写盘
export { upsertGraph } from "./upsert.js";
export type { UpsertGraphInput, UpsertGraphResult } from "./upsert.js";

// 监控
export { getStats } from "./stats.js";
export type { GraphStats } from "./stats.js";

// 工具
export { containsForbiddenContent } from "./safety.js";
export { jaroWinkler } from "./similarity.js";
export { classifyQueryTypes } from "./classifier.js";

// Slot 适配 (BaizeSlot 契约)
export { createSlot, GraphRagSlot } from "./slot.js";
export type { BaizeSlot, SlotContext, SlotManifest, SlotRequest, SlotResponse, SlotHealthStatus } from "./slot.js";
