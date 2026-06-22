// src/upsert.ts
// P4 (2026-06-12): 写盘主流程 (实体合并 + 关系追加 + soft delete)
// 进程内 mutex 串行, fuzzy merge, 失败不抛 (audit 业务层处理)

import { jaroWinkler } from "./similarity.js";
import {
    loadEntities, loadRelations, saveEntities, saveRelations,
    withGraphLock, generateId,
} from "./store.js";
import type {
    GraphExtractionResult, StoredEntity, StoredRelation, EntityType,
} from "./types.js";

const FUZZY_MERGE_THRESHOLD = 0.88;
const CONFIDENCE_WRITE_THRESHOLD = 0.5;

export interface UpsertGraphInput {
    profileId: string;
    sourceChat?: string;
    sourceMsg?: string;
    isShared?: boolean;
}

export interface UpsertGraphResult {
    ok: boolean;
    entitiesCount: number;
    relationsCount: number;
    invalidatesCount: number;
    mergedCount: number;
}

/**
 * 实体合并 (P4 10.3 + L1.9 归一化):
 * - 命中策略 1: 完全等值 (canonical_name 或 alias 完全一致) - LLM 归一化后的标准名
 * - 命中策略 2: jaro-winkler ≥ 0.88 (同 type) - 不同 LLM provider 行为差异兜底
 */
function findFuzzyMatch(
    e: { type: EntityType; canonical_name: string; aliases?: string[] },
    entities: Record<string, StoredEntity>,
): StoredEntity | null {
    let best: StoredEntity | null = null;
    let bestScore = 0;
    for (const stored of Object.values(entities)) {
        if (stored.type !== e.type) continue;
        // L1.9: 完全等值 (归一化主路径, LLM 抽取时已规范)
        if (stored.canonical_name === e.canonical_name) {
            return stored;  // perfect match
        }
        // 检查 alias 完全等值
        if (stored.aliases.includes(e.canonical_name)) {
            return stored;
        }
        // 检查 e.aliases 是否跟已有 canonical_name/alias 完全等值
        for (const incomingAlias of e.aliases || []) {
            if (stored.canonical_name === incomingAlias || stored.aliases.includes(incomingAlias)) {
                return stored;
            }
        }
        // 兜底: jaro-winkler (同 type)
        const score1 = jaroWinkler(stored.canonical_name, e.canonical_name);
        let score2 = 0;
        for (const alias of stored.aliases) {
            score2 = Math.max(score2, jaroWinkler(alias, e.canonical_name));
        }
        for (const incomingAlias of e.aliases || []) {
            score1 && score2;  // 保留分号防 linter
            const s = jaroWinkler(stored.canonical_name, incomingAlias);
            if (s > score2) score2 = s;
        }
        const score = Math.max(score1, score2);
        if (score > bestScore) {
            bestScore = score;
            best = stored;
        }
    }
    return bestScore >= FUZZY_MERGE_THRESHOLD ? best : null;
}

/**
 * 写 graph 完整流程 (P4 10.1):
 * 1. 处理 entities (合并 + 累加 mention_count + 合并 aliases/attributes)
 * 2. 处理 invalidates (soft delete, confidence → 0)
 * 3. 处理 relations (新增, 不去重)
 * 4. 写 entities.json / relations.json (进程内 mutex 串行)
 */
export async function upsertGraph(
    extraction: GraphExtractionResult,
    input: UpsertGraphInput,
): Promise<UpsertGraphResult> {
    const { profileId, sourceChat, sourceMsg, isShared = false } = input;
    const now = new Date().toISOString();
    let mergedCount = 0;

    await withGraphLock(profileId, isShared, "entities", async () => {
        await withGraphLock(profileId, isShared, "relations", async () => {
            const entities = loadEntities(profileId, isShared);
            const relations = loadRelations(profileId, isShared);

            // 1. 处理 entities (合并 + 累加)
            for (const e of extraction.entities) {
                if (e.confidence < CONFIDENCE_WRITE_THRESHOLD) continue;
                const matched = findFuzzyMatch(e, entities);
                if (matched) {
                    const stored = entities[matched.id];
                    stored.last_seen = now;
                    stored.mention_count += 1;
                    if (e.aliases) {
                        // v0.4.7 fix: 合并分支同样净化 (过滤 canonical_name + 去重)
                        for (const a of e.aliases) {
                            if (a !== stored.canonical_name && !stored.aliases.includes(a)) {
                                stored.aliases.push(a);
                            }
                        }
                    }
                    if (e.attributes) {
                        stored.attributes = { ...stored.attributes, ...e.attributes };
                    }
                    mergedCount++;
                } else {
                    const id = generateId();
                    // v0.4.7 fix (2026-06-13): 新写时过滤 canonical_name 自身 + 去重
                    // LLM 抽 aliases 时常把 canonical_name 也算上, 需在存盘前净化
                    const cleanAliases = Array.from(new Set(
                        (e.aliases || []).filter(a => a !== e.canonical_name)
                    ));
                    entities[id] = {
                        id,
                        type: e.type,
                        canonical_name: e.canonical_name,
                        aliases: cleanAliases,
                        attributes: e.attributes || {},
                        first_seen: now,
                        last_seen: now,
                        mention_count: 1,
                    };
                }
            }

            // 2. 处理 invalidates (soft delete)
            const invalidationTargets = new Set(
                extraction.invalidates.map((i) => i.target),
            );
            for (const r of relations) {
                if (invalidationTargets.has(`${r.to_type}:${r.to}`) ||
                    invalidationTargets.has(r.to)) {
                    r.confidence = 0;
                    r.updatedAt = now;
                }
            }

            // 3. 处理 relations (新增, 不去重)
            for (const r of extraction.relations) {
                if (r.confidence < CONFIDENCE_WRITE_THRESHOLD) continue;
                relations.push({
                    id: generateId(),
                    from: r.from,
                    from_type: r.from_type,
                    relation: r.relation,
                    to: r.to,
                    to_type: r.to_type,
                    confidence: r.confidence,
                    source_chat: sourceChat,
                    source_msg: sourceMsg,
                    createdAt: now,
                    updatedAt: now,
                });
            }

            saveEntities(profileId, entities, isShared);
            saveRelations(profileId, relations, isShared);
        });
    });

    return {
        ok: true,
        entitiesCount: extraction.entities.length,
        relationsCount: extraction.relations.length,
        invalidatesCount: extraction.invalidates.length,
        mergedCount,
    };
}
