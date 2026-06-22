// src/types.ts
// P4 阶段类型定义, 实施时填充实现

export type EntityType =
    | "User" | "Color" | "Project" | "Technology" | "Skill"
    | "Food" | "Hobby" | "City" | "String" | "Other";

export interface ExtractedEntity {
    type: EntityType;
    canonical_name: string;
    aliases?: string[];
    attributes?: Record<string, unknown>;
    confidence: number;
}

export interface ExtractedRelation {
    from: string;
    from_type: EntityType;
    relation: string;
    to: string;
    to_type: EntityType;
    confidence: number;
}

export interface ExtractedInvalidate {
    target: string;
    reason?: string;
}

export interface GraphExtractionResult {
    entities: ExtractedEntity[];
    relations: ExtractedRelation[];
    invalidates: ExtractedInvalidate[];
}

export interface GraphWalkResult {
    matched: boolean;
    facts: string[];
    relations: StoredRelation[];
    entities: StoredEntity[];
    source: "graph" | "shared-graph" | "none";
}

export interface StoredEntity {
    id: string;
    type: EntityType;
    canonical_name: string;
    aliases: string[];
    attributes: Record<string, unknown>;
    first_seen: string;
    last_seen: string;
    mention_count: number;
}

export interface StoredRelation {
    id: string;
    from: string;
    from_type: EntityType;
    relation: string;
    to: string;
    to_type: EntityType;
    confidence: number;
    source_chat?: string;
    source_msg?: string;
    createdAt: string;
    updatedAt: string;
}

/** 业务层实现, 包内只消费 (P4 10.1: Extractor 外置, SDK 不调 LLM) */
export interface MemoryExtractionProvider {
    /** 调 LLM 抽 entities/relations/invalidates, 失败 throw. 返回 raw LLM 文本 (JSON 字符串, 由 parseExtractionResult 解析). */
    extract(userMsg: string, assistantMsg: string): Promise<string>;
}
