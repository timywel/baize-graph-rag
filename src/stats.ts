// src/stats.ts
// P4 (2026-06-12): 监控 (10.7 量化目标)

import { loadEntities, loadRelations } from "./store.js";
import type { EntityType } from "./types.js";

export interface GraphStats {
    entitiesCount: number;
    relationsCount: number;
    activeRelationsCount: number;
    byType: Partial<Record<EntityType, number>>;
}

export function getStats(profileId: string): GraphStats {
    const e = loadEntities(profileId);
    const r = loadRelations(profileId);
    const active = r.filter((x) => x.confidence >= 0.5);
    const byType: Partial<Record<EntityType, number>> = {};
    for (const ent of Object.values(e)) {
        byType[ent.type] = (byType[ent.type] || 0) + 1;
    }
    return {
        entitiesCount: Object.keys(e).length,
        relationsCount: r.length,
        activeRelationsCount: active.length,
        byType,
    };
}
