// Copyright (c) 2026 Tim Ywel
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

/**
 * src/slot.ts
 *
 * baize-graph-rag 的 BaizeSlot 适配层.
 * 把 walk() / upsertGraph() 包装成 3 个 capability 的路由:
 *   - graph.entity.search  → walk() (2 跳 BFS)
 *   - graph.relation.query  → walk() (返回 relations 列表)
 *   - graph.entity.link     → upsertGraph() (实体合并 + 关系追加)
 *
 * 关联:
 * - baize-loop/meta/slot-api/types.ts (BaizeSlot 契约)
 * - plan/baize-chat/17-full-specification.md §7.0 (三 Slot 协作)
 * - plan/baize-chat/12-graph-rag-integration-20260622-093256.md
 */

import { walk } from './walker.js';
import { upsertGraph, type UpsertGraphInput, type UpsertGraphResult } from './upsert.js';
import { getStats, type GraphStats } from './stats.js';
import type { GraphExtractionResult, GraphWalkResult, StoredEntity, StoredRelation } from './types.js';

/**
 * BaizeSlot 契约的类型本地副本 — 与 baize-loop/meta/slot-api/types.ts 保持结构一致.
 * 设计: 插槽自包含, 不在编译期依赖 baize-loop 仓库 (跨仓).
 */

export interface SlotHealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy' | 'stopped';
  lastCheckAt: string;
  latencyMs?: number;
  detail?: Record<string, unknown>;
  error?: { code: string; message: string };
}

export interface SlotManifest {
  id: string;
  version: string;
  type: 'process' | 'http' | 'websocket';
  entry: { process?: string; http?: { baseUrl: string }; ws?: { url: string } };
  capabilities: string[];
  subscribes?: string[];
  healthDegradedMs?: number;
  healthUnhealthyMs?: number;
  allowBreakingVersion?: boolean;
}

export interface SlotContext {
  slotId: string;
  bus: {
    on(event: string, listener: (e: { event: string; ts: string; publisher: string; payload: unknown; correlation_id?: string }) => void): () => void;
    emit(event: string, payload: unknown, options?: { correlation_id?: string }): void;
    off(event: string, listener: (e: unknown) => void): void;
  };
  config: {
    get<T = unknown>(key: string, defaultValue?: T): T;
    set(key: string, value: unknown): Promise<void>;
  };
  logger: {
    debug(msg: string, meta?: Record<string, unknown>): void;
    info(msg: string, meta?: Record<string, unknown>): void;
    warn(msg: string, meta?: Record<string, unknown>): void;
    error(msg: string, meta?: Record<string, unknown>): void;
  };
  metrics: {
    counter(name: string, value?: number, tags?: Record<string, string>): void;
    histogram(name: string, value: number, tags?: Record<string, string>): void;
  };
}

export interface SlotRequest {
  route: string;
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  requestId: string;
  auth?: { userId: string; token: string; roles?: string[] };
  timeoutMs?: number;
}

export interface SlotResponse {
  status: number;
  body?: unknown;
  error?: { code: string; message: string; i18nKey?: string; detail?: unknown };
  latencyMs: number;
}

export interface BaizeSlot {
  readonly id: string;
  readonly version: string;
  readonly capabilities: readonly string[];
  load(ctx: SlotContext, manifest: SlotManifest): Promise<void>;
  init(): Promise<void>;
  handle?(request: SlotRequest): Promise<SlotResponse>;
  unload(): Promise<void>;
  health(): Promise<SlotHealthStatus>;
  onReload?(): Promise<void>;
}

const REQUIRED_CAPABILITIES = [
  'graph.entity.search',
  'graph.relation.query',
  'graph.entity.link',
] as const;

const SUPPORTED_EVENTS = ['chat.message.created', 'memory.episode.committed'] as const;

export class GraphRagSlot implements BaizeSlot {
  readonly id: string;
  readonly version: string;
  readonly capabilities: readonly string[];

  private ctx: SlotContext | null = null;
  private subscriptions: Array<() => void> = [];
  private profileId = 'default';
  private initialized = false;

  constructor(manifest: SlotManifest) {
    this.id = manifest.id;
    this.version = manifest.version;
    this.capabilities = manifest.capabilities;
  }

  async load(ctx: SlotContext, manifest: SlotManifest): Promise<void> {
    for (const cap of REQUIRED_CAPABILITIES) {
      if (!manifest.capabilities.includes(cap)) {
        throw new Error(`GraphRagSlot 缺少 capability: ${cap}`);
      }
    }
    this.ctx = ctx;
    ctx.logger.info('graph-rag slot loaded', { id: this.id, version: this.version });
  }

  async init(): Promise<void> {
    if (!this.ctx) throw new Error('load() must be called before init()');
    this.profileId = this.ctx.config.get<string>('profileId', 'default');

    // 订阅事件: chat 消息触发实体抽取, memory commit 触发同步
    for (const evt of SUPPORTED_EVENTS) {
      const unsub = this.ctx.bus.on(evt, () => {
        this.ctx?.metrics.counter(`graph_rag.event.${evt}`);
      });
      this.subscriptions.push(unsub);
    }

    this.initialized = true;
    this.ctx.metrics.counter('graph_rag.slot.initialized');
    this.ctx.logger.info('graph-rag slot initialized', { profileId: this.profileId });
  }

  async handle(request: SlotRequest): Promise<SlotResponse> {
    if (!this.initialized) {
      return this.err(503, 'UNKNOWN', 'service not initialized', request.requestId);
    }
    const t0 = Date.now();
    try {
      switch (request.route) {
        case 'graph.entity.search':
          return this.handleEntitySearch(request, t0);
        case 'graph.relation.query':
          return this.handleRelationQuery(request, t0);
        case 'graph.entity.link':
          return await this.handleEntityLink(request, t0);
        default:
          return this.err(400, 'INVALID_REQUEST', `unsupported route: ${request.route}`, request.requestId);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.ctx?.logger.error('graph-rag handle failed', { route: request.route, err: msg });
      return this.err(500, 'UNKNOWN', msg, request.requestId, Date.now() - t0);
    }
  }

  private handleEntitySearch(req: SlotRequest, t0: number): SlotResponse {
    const body = (req.body ?? {}) as { query: string; maxDepth?: number; includeShared?: boolean };
    if (!body.query) return this.err(400, 'INVALID_REQUEST', 'query required', req.requestId);
    const result: GraphWalkResult = walk(body.query, {
      profileId: this.profileId,
      maxDepth: body.maxDepth ?? 2,
      includeShared: body.includeShared ?? false,
    });
    this.ctx?.metrics.histogram('graph_rag.entity.search.latency', Date.now() - t0);
    return {
      status: 200,
      body: {
        matched: result.matched,
        facts: result.facts,
        entities: result.entities.map((e: StoredEntity) => ({
          id: e.id, type: e.type, name: e.canonical_name, aliases: e.aliases,
        })),
        source: result.source,
      },
      latencyMs: Date.now() - t0,
    };
  }

  private handleRelationQuery(req: SlotRequest, t0: number): SlotResponse {
    const body = (req.body ?? {}) as { query: string; maxDepth?: number; includeShared?: boolean };
    if (!body.query) return this.err(400, 'INVALID_REQUEST', 'query required', req.requestId);
    const result: GraphWalkResult = walk(body.query, {
      profileId: this.profileId,
      maxDepth: body.maxDepth ?? 2,
      includeShared: body.includeShared ?? false,
    });
    this.ctx?.metrics.histogram('graph_rag.relation.query.latency', Date.now() - t0);
    return {
      status: 200,
      body: {
        matched: result.matched,
        relations: result.relations.map((r: StoredRelation) => ({
          from: r.from, relation: r.relation, to: r.to,
          confidence: r.confidence, source_chat: r.source_chat, source_msg: r.source_msg,
        })),
        source: result.source,
      },
      latencyMs: Date.now() - t0,
    };
  }

  private async handleEntityLink(req: SlotRequest, t0: number): Promise<SlotResponse> {
    const body = (req.body ?? {}) as { extraction: GraphExtractionResult; sourceChat?: string; sourceMsg?: string; isShared?: boolean };
    if (!body.extraction) return this.err(400, 'INVALID_REQUEST', 'extraction required', req.requestId);
    const input: UpsertGraphInput = {
      profileId: this.profileId,
      sourceChat: body.sourceChat,
      sourceMsg: body.sourceMsg,
      isShared: body.isShared ?? false,
    };
    const result: UpsertGraphResult = await upsertGraph(body.extraction, input);
    if (result.ok) {
      const entityId = body.extraction.entities[0]?.canonical_name ?? 'unknown';
      this.ctx?.bus.emit('graph.entity.linked', {
        entity_id: entityId,
        relations_added: result.relationsCount,
      });
    }
    this.ctx?.metrics.counter('graph_rag.entity.link', result.relationsCount);
    return { status: result.ok ? 200 : 500, body: result, latencyMs: Date.now() - t0 };
  }

  async unload(): Promise<void> {
    // 幂等
    for (const unsub of this.subscriptions) {
      try { unsub(); } catch { /* ignore */ }
    }
    this.subscriptions = [];
    this.initialized = false;
    this.ctx?.logger.info('graph-rag slot unloaded', { id: this.id });
  }

  async health(): Promise<SlotHealthStatus> {
    let stats: GraphStats | null = null;
    try { stats = getStats(this.profileId); } catch { /* 降级 */ }
    return {
      status: this.initialized ? 'healthy' : 'stopped',
      lastCheckAt: new Date().toISOString(),
      detail: {
        profileId: this.profileId,
        subscriptions: this.subscriptions.length,
        entitiesCount: stats?.entitiesCount ?? 0,
        relationsCount: stats?.relationsCount ?? 0,
      },
    };
  }

  private err(status: number, code: 'INVALID_REQUEST' | 'UNKNOWN', message: string, requestId: string, latencyMs = 0): SlotResponse {
    return { status, error: { code, message }, latencyMs, body: { requestId } };
  }
}

export function createSlot(manifest: SlotManifest): GraphRagSlot {
  return new GraphRagSlot(manifest);
}
