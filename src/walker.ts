// src/walker.ts
// P4 (2026-06-12): user → entity 2 跳 BFS
// 实体类限定 + invalidates 软删除过滤 + 自然语言 facts 转写

import type { GraphWalkResult, StoredEntity, StoredRelation, EntityType } from "./types.js";
import { loadEntities, loadRelations } from "./store.js";
import { classifyQueryTypes } from "./classifier.js";

interface WalkOptions {
    includeShared?: boolean;
    maxDepth?: number;
    profileId: string;
}

/**
 * 找 user 节点: canonical_name = profileId 或 "default" (兼容旧实现)
 */
function findUserEntities(entities: Record<string, StoredEntity>, profileId: string): StoredEntity[] {
    return Object.values(entities).filter(
        (e) => e.type === "User" && (e.canonical_name === profileId || e.canonical_name === "default"),
    );
}

function matchesFrom(r: StoredRelation, entity: StoredEntity): boolean {
    const fullFrom = `${entity.type}:${entity.canonical_name}`;
    return r.from === entity.canonical_name || r.from === fullFrom;
}

/**
 * 实体匹配 (供 BFS 找 to 端)
 * to 字段可能是 "天蓝色" 或 "Color:天蓝色" 两种格式
 */
function findToEntity(entities: Record<string, StoredEntity>, to: string): StoredEntity | undefined {
    return Object.values(entities).find(
        (e) => e.canonical_name === to || `${e.type}:${e.canonical_name}` === to,
    );
}

/**
 * 从 user node 出发, 按 type 限定遍历 relations
 * max depth = 2 (user → 1 跳 → 实体)
 * 失败降级: 业务层处理 (走 P3-2 BM25)
 */
export function walk(query: string, options: WalkOptions): GraphWalkResult {
    const { includeShared = false, maxDepth = 2, profileId } = options;
    const types: EntityType[] = classifyQueryTypes(query);
    const visited = new Set<string>();
    const matchedRelations: StoredRelation[] = [];
    const matchedEntities: StoredEntity[] = [];

    const entities = loadEntities(profileId, includeShared);
    const relations = loadRelations(profileId, includeShared);

    const userEntities = findUserEntities(entities, profileId);
    if (userEntities.length === 0) {
        return { matched: false, facts: [], relations: [], entities: [], source: "none" };
    }

    // BFS 从 user 出发
    const queue: Array<{ entityId: string; depth: number }> =
        userEntities.map((e) => ({ entityId: e.id, depth: 0 }));
    visited.add(queue[0].entityId);

    while (queue.length > 0) {
        const { entityId, depth } = queue.shift()!;
        if (depth >= maxDepth) continue;
        const fromEntity = entities[entityId];
        if (!fromEntity) continue;

        for (const r of relations) {
            if (r.confidence < 0.5) continue;  // 软删除过滤
            if (!matchesFrom(r, fromEntity)) continue;
            const toEntity = findToEntity(entities, r.to);
            if (!toEntity) continue;
            // 类型限定: query 关键词命中时, 只走对应 type 的实体
            if (types.length > 0 && !types.includes(toEntity.type)) continue;
            matchedRelations.push(r);
            matchedEntities.push(toEntity);
            if (!visited.has(toEntity.id)) {
                visited.add(toEntity.id);
                queue.push({ entityId: toEntity.id, depth: depth + 1 });
            }
        }
    }

    if (matchedRelations.length === 0) {
        return { matched: false, facts: [], relations: [], entities: [], source: "none" };
    }

    // 转成自然语言事实
    const facts = matchedRelations.map((r) => {
        const entity = findToEntity(entities, r.to);
        const targetName = entity?.canonical_name || r.to;
        return `用户${r.relation}:${targetName}`;
    });

    const source: GraphWalkResult["source"] = includeShared ? "shared-graph" : "graph";
    return { matched: true, facts, relations: matchedRelations, entities: matchedEntities, source };
}
