// src/store.ts
// P4 (2026-06-12): entities/relations 文件 IO + 进程内 mutex
// 用本地 mutex (src/mutex.ts) 避免引 baize-memory-core (rootDir 限制)

import { join } from "node:path";
import { homedir } from "node:os";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { withGraphMutex } from "./mutex.js";
import type { StoredEntity, StoredRelation } from "./types.js";

function graphDir(profileId: string, includeShared = false): string {
    const base = includeShared
        ? join(homedir(), ".baize", "memory", "shared")
        : join(homedir(), ".baize", "memory", profileId);
    return join(base, "graph");
}

function entitiesFile(profileId: string, includeShared = false): string {
    return join(graphDir(profileId, includeShared), "entities.json");
}

function relationsFile(profileId: string, includeShared = false): string {
    return join(graphDir(profileId, includeShared), "relations.json");
}

export function loadEntities(profileId: string, includeShared = false): Record<string, StoredEntity> {
    const p = entitiesFile(profileId, includeShared);
    if (!existsSync(p)) return {};
    try { return JSON.parse(readFileSync(p, "utf-8")); } catch { return {}; }
}

export function loadRelations(profileId: string, includeShared = false): StoredRelation[] {
    const p = relationsFile(profileId, includeShared);
    if (!existsSync(p)) return [];
    try { return JSON.parse(readFileSync(p, "utf-8")); } catch { return []; }
}

export function saveEntities(
    profileId: string,
    entities: Record<string, StoredEntity>,
    includeShared = false,
): void {
    const dir = graphDir(profileId, includeShared);
    mkdirSync(dir, { recursive: true });
    writeFileSync(entitiesFile(profileId, includeShared), JSON.stringify(entities, null, 2), "utf-8");
}

export function saveRelations(
    profileId: string,
    relations: StoredRelation[],
    includeShared = false,
): void {
    const dir = graphDir(profileId, includeShared);
    mkdirSync(dir, { recursive: true });
    writeFileSync(relationsFile(profileId, includeShared), JSON.stringify(relations, null, 2), "utf-8");
}

export async function withGraphLock<T>(
    profileId: string,
    isShared: boolean,
    file: "entities" | "relations",
    fn: () => Promise<T>,
): Promise<T> {
    return withGraphMutex(`${profileId}:${isShared ? "shared" : "private"}:${file}`, fn);
}

export function generateId(): string {
    return randomUUID();
}
