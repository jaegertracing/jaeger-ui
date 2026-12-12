# RFC 0002: Making Jaeger UI OpenTelemetry-Native

* **Status**: Partially Implemented — Phases 1–2 done; the facade design has graduated into [ADR-0002](../adr/0002-otlp-api-v3-migration.md)
* **Created**: 2025-12-29
* **Last Updated**: 2026-11-06
* **Tracking Issue**: [#3265](https://github.com/jaegertracing/jaeger-ui/issues/3265)

> Originally filed as ADR-0002. It is a proposal with a phased implementation plan, so it now lives here and remains the plan of record for the outstanding milestones; [ADR-0002](../adr/0002-otlp-api-v3-migration.md) records the OTEL facade and `api/v3` client that resulted.

**Where this stands**: Phases 1–2 are complete. On Phase 3, service/span-name discovery (3.1) and trace search (3.3) run on `/api/v3/`. The validated `fetchTrace` boundary and captured wire-contract tests have landed in [#4455](https://github.com/jaegertracing/jaeger-ui/pull/4455) and [#4480](https://github.com/jaegertracing/jaeger-ui/pull/4480). `transformOtelTrace()` in `src/api/v3/parser.ts` converts the validated wire data into the enriched `IOtelTrace`, and the shared behavior tests run through both it and the legacy transformer ([#4503](https://github.com/jaegertracing/jaeger-ui/pull/4503)). Single-trace loading uses `JaegerClient.fetchTrace` and `transformOtelTrace` through `hooks/useTraceLoading.ts` ([#4605](https://github.com/jaegertracing/jaeger-ui/pull/4605)); large-trace performance parity was measured and accepted on 23 October 2026  ([report and decision on #4278](https://github.com/jaegertracing/jaeger-ui/issues/4278#issuecomment-6372283243); same-trace visual parity is not separately verified.

---

## TL;DR

This RFC presents a plan to make Jaeger UI "OpenTelemetry-native" by migrating the UI to use OpenTelemetry (OTEL) nomenclature and concepts throughout. We will build a facade over the existing internal data model that presents an OTEL-centric interface, migrate components incrementally to use OTEL terminology (attributes instead of tags, resource instead of process, events instead of logs), and finally switch to consuming OTLP data directly from `/api/v3/` endpoints.

**Key Insight**: Most components don't deeply depend on the exact trace data model - they only access small bits of it. This allows piecemeal migration.

**Recommendation**: Adopt a facade pattern over the legacy internal data model, enabling incremental component migration to OTEL nomenclature before switching backend APIs.

---

## Context & Problem

### Current State

Jaeger UI currently uses legacy Jaeger terminology throughout:
- **tags** (not OTEL "attributes")
- **process** (not OTEL "resource")
- **logs** (not OTEL "events")
- **serviceName** (not OTEL "resource.attributes['service.name']")
- **KeyValuePair** (not OTEL "Attribute" with typed values)

### The Data Flow

```
Backend (/api/) 
  → API Layer (jaeger.ts)
    → Actions (jaeger-api.ts)
      → Reducers (trace.ts) + Transform (transform-trace-data.tsx)
        → Redux Store (legacy Jaeger model)
          → Components (100+)
```

### Legacy Jaeger Data Model

```typescript
// Current internal types (src/types/trace.tsx)
KeyValuePair { key: string, value: any }
Process { serviceName: string, tags: KeyValuePair[] }
Log { timestamp: number, fields: KeyValuePair[] }
Span {
  spanID, traceID, processID,
  operationName,
  startTime, duration,
  tags: KeyValuePair[],
  logs: Log[],
  process: Process,
  references: SpanReference[],
  ...
}
```

### Component Usage Patterns

Analysis of 100+ components shows most access data through **simple properties**:

```typescript
// Common patterns in components:
span.process.serviceName          // ~30 usages
span.tags.find(t => t.key === X)  // ~25 usages
span.logs                         // ~15 usages
span.operationName                // ~40 usages
process.serviceName               // ~20 usages
```

**Key Observation**: Components don't deeply couple to data structure - they use simple accessor patterns.

### Problem Statement

**Goal**: Make Jaeger UI "OpenTelemetry-native"
- UI should use OTEL nomenclature everywhere
- Information architecture should match OTEL concepts
- Users should see OTEL terminology (attributes, resource, events)

**Why This Matters**:
1. Alignment with industry standard (OpenTelemetry)
2. Consistency with OTEL ecosystem and documentation
3. Future-proofing for OTEL-specific features
4. Reduced cognitive load for users familiar with OTEL

### What We Need: Facade Pattern

Build a **facade/wrapper over legacy data** that presents OTEL interface:
1. Legacy data stays in Redux store (initially)
2. Facade layer presents OTEL view: `.attributes`, `.resource`, `.events`
3. Components migrate to use facade (OTEL nomenclature)
4. Once all components migrated, swap to real OTLP from `/api/v3/`
5. Remove facade layer

---

## OTEL Data Model (Target State)

### OTEL Span Interface

```typescript
// Target: OTEL-centric interface
interface OtelSpan {
  // Identity
  traceID: string;
  spanID: string;
  parentSpanID?: string;        // was: references[0].spanID

  // Naming & Classification
  name: string;                 // was: operationName
  kind: SpanKind;               // was: derived from tags['span.kind'] (lowercase, e.g. "server")
                                // in OTLP-JSON wire format: "SPAN_KIND_SERVER" (strip prefix when parsing)

  // Timing
  startTime: Microseconds;      // was: startTime
  endTime: Microseconds;        // was: startTime + duration
  duration: Microseconds;       // keep for convenience

  // Core Data (OTEL terminology)
  attributes: IAttribute[];     // was: tags: KeyValuePair[]
  events: IEvent[];             // was: logs: Log[]
  links: ILink[];               // was: references (except parent)
  status: IStatus;              // was: derived from tags['error'], etc.

  // Context
  resource: IResource;          // was: process
  instrumentationScope: IScope; // new OTEL concept (required in OTEL)

  // UI-specific (derived properties - keep these)
  depth: number;
  hasChildren: boolean;
  relativeStartTime: Microseconds;    // microseconds since trace start
  childSpans: ReadonlyArray<IOtelSpan>;
  inboundLinks: ILink[];        // was: subsidiaries (not parent)
}

// OTEL Resource (was Process)
interface Resource {
  attributes: Attribute[];      // includes service.name, etc.
  serviceName: string;          // convenience: attributes['service.name']
}

// OTEL Attribute (was KeyValuePair)
interface Attribute {
  key: string;
  value: AttributeValue;        // string | number | boolean | array | object
}

// OTEL Event (was Log)
interface Event {
  timeUnixMicro: number;        // was: timestamp
  name: string;                 // new: event type/name
  attributes: Attribute[];      // was: fields: KeyValuePair[]
}

// OTEL Link (was SpanReference for non-parent refs)
interface Link {
  traceId: string;
  spanId: string;
  attributes: Attribute[];
}

// OTEL Status
interface Status {
  code: StatusCode;             // ERROR, OK, UNSET
  message?: string;
}
```

### Nomenclature Mapping

| Legacy Jaeger         | OpenTelemetry           | Notes                     |
| --------------------- | ----------------------- | ------------------------- |
| `tags`                | `attributes`            | Core terminology change   |
| `process`             | `resource`              | Context terminology       |
| `process.serviceName` | `resource.serviceName`  | Convenience accessor      |
| `logs`                | `events`                | Semantic events not logs  |
| `operationName`       | `name`                  | Simpler, standard name    |
| `KeyValuePair`        | `Attribute`             | Typed values in OTEL      |
| `references`          | `parentSpanID + links` | Split parent vs other refs|
| `spanID, traceID`     | `spanID, traceID`      | Consistent with Jaeger    |

### Span References vs. Links

In the legacy model reference types `CHILD_OF` | `FOLLOWS_FROM` were used to indicate both parent/child relations between spans as well as the blocking nature of the child span: a `CHILD_OF` span is presumed to block parent's execution, while a `FOLLOWS_FROM` span does not block parent's execution. In OTEL model the span hierarchy is represented explicitiy via `parentSpanID` field, but the blocking nature of the child span is not represented explicitly. Instead, it can be inferred from the child span's `span_kind`. A `PRODUCER`-`CONSUMER` pair of spans is a non-blocking pair, consumer runs independenly of the parent producer span and does not affet its critical path. Only `INTERNAL`/`CLIENT`/`SERVER` span kinds should be considered blocking.

---

## Decision

**Adopt a facade pattern approach with incremental component migration:**

1. **Phase 1**: Build OTEL facade over legacy internal data model
2. **Phase 2**: Migrate components to use facade (OTEL nomenclature)
3. **Phase 3**: Switch backend to `/api/v3/` OTLP data
4. **Phase 4**: Remove facade, use OTLP data directly

### Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│ Phase 1-2: Facade Pattern (OTEL view of legacy data)            │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Backend (/api/ - legacy Jaeger JSON)                           │
│    ↓                                                             │
│  API Layer + Actions + Reducers (unchanged)                     │
│    ↓                                                             │
│  Redux Store: Legacy Jaeger Model                               │
│    {                                                             │
│      spans: Span[]  // legacy structure                         │
│      // spanID, operationName, tags, logs, process, etc.        │
│    }                                                             │
│    ↓                                                             │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ OTEL FACADE LAYER (NEW)                                  │   │
│  │ src/model/                                                │   │
│  │                                                           │   │
│  │  - OtelSpanFacade wraps Span                             │   │
│  │    • .attributes → maps span.tags                        │   │
│  │    • .resource → maps span.process                       │   │
│  │    • .events → maps span.logs                            │   │
│  │    • .name → maps span.operationName                     │   │
│  │    • .spanID → maps span.spanID                          │   │
│  │                                                           │   │
│  │  - OtelTraceFacade wraps Trace                           │   │
│  │    • .spans → returns OtelSpanFacade[]                   │   │
│  │                                                           │   │
│  │  - Selectors: useOtelSpan(), useOtelTrace()             │   │
│  └──────────────────────────────────────────────────────────┘   │
│    ↓                                                             │
│  Components (GRADUALLY MIGRATED)                                │
│  - Use otelSpan.attributes instead of span.tags                 │
│  - Use otelSpan.resource instead of span.process                │
│  - Use otelSpan.events instead of span.logs                     │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│ Phase 3-4: Native OTLP (remove facade)                          │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Backend (/api/v3/ - OTLP JSON/protobuf)                        │
│    ↓                                                             │
│  API Layer: OTLP Client (NEW)                                   │
│    ↓                                                             │
│  Redux Store: OTLP Model (DIRECTLY)                             │
│    {                                                             │
│      spans: IOtelSpan[]  // native OTLP structure                │
│      // spanID, name, attributes, events, resource, etc.        │
│    }                                                             │
│    ↓                                                             │
│  Components (ALREADY MIGRATED - no changes needed)              │
│  - Already using .attributes, .resource, .events                │
│  - Facade removed, using native OTLP directly                   │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### Core Principles

1. **OTEL-Native UI**: All components use OTEL terminology
2. **Incremental Migration**: Migrate components one-by-one
3. **Testable**: Each component migration is independently testable
4. **Backwards Compatible**: Old and new components coexist during migration
5. **Backend Switch Last**: Change backend API only after UI is ready

---

## Implementation Plan

### Phase 1: Build OTEL Facade ✅

**Goal**: Create facade layer that presents OTEL interface over legacy data.

#### 1.1 Create Facade Types ✅
  ```typescript
  export interface OtelSpan { ... }
  export interface OtelTrace { ... }
  export interface Resource { ... }
  export interface Attribute { ... }
  export interface Event { ... }
  export interface Link { ... }
  export interface Status { ... }
  export enum SpanKind { ... }
  export enum StatusCode { ... }
  ```

#### 1.2 Implement Facade Classes ✅
  ```typescript
  export class OtelSpanFacade implements OtelSpan {
    constructor(private legacySpan: Span) {}
    
    // Map legacy → OTEL
    get spanId(): string { return this.legacySpan.spanID; }
    get name(): string { return this.legacySpan.operationName; }
    get attributes(): IAttribute[] { 
      return this.legacySpan.tags.map(kv => ({
        key: kv.key,
        value: kv.value as AttributeValue
      }));
    }
    get resource(): Resource {
      return {
        attributes: this.legacySpan.process.tags,
        serviceName: this.legacySpan.process.serviceName
      };
    }
    get events(): Event[] {
      return this.legacySpan.logs.map(log => ({
        timeUnixMicro: log.timestamp,
        name: log.fields.find(f => f.key === 'event')?.value || 'log',
        attributes: log.fields
      }));
    }
    // ... all other mappings
  }
  ```

- ✅ Create `src/model/OtelTraceFacade.tsx`
- ✅ Create `src/model/OtelSpanFacade.tsx`

#### 1.3 Create Facade Selectors ✅ (goal met by a different design)
  ```typescript
  // Redux selectors that return facade wrappers
  export const selectOtelTrace = (state, traceId) => {
    const legacyTrace = selectTrace(state, traceId);
    return legacyTrace ? new OtelTraceFacade(legacyTrace) : null;
  };
  
  export const selectOtelSpans = (state, traceId) => {
    const legacyTrace = selectTrace(state, traceId);
    return legacyTrace?.spans.map(s => new OtelSpanFacade(s)) || [];
  };
  ```

#### 1.4 Create React Hooks ✅ (goal met by a different design)
  ```typescript
  export const useOtelTrace = (traceId: string): OtelTrace | null => {
    const trace = useSelector(state => selectOtelTrace(state, traceId));
    return trace;
  };
  
  export const useOtelSpan = (traceId: string, spanId: string): IOtelSpan | null => {
    const spans = useSelector(state => selectOtelSpans(state, traceId));
    return spans.find(s => s.spanID === spanId) || null;
  };
  ```

> **What was built instead.** The selectors and hooks sketched in 1.3 and 1.4 do not exist, and neither does a `src/selectors/` directory — they became unnecessary once trace state moved out of Redux into TanStack Query ([ADR-0004](../adr/0004-state-management-strategy.md)). API loading and native OTLP uploads use `transformOtelTrace()`; only legacy uploads still use `transformTraceData(...).asOtelTrace()` in `SearchTracePage/FileLoader.tsx`. Components receive `IOtelTrace` / `IOtelSpan` as plain data and never construct a facade themselves. The sketches above are kept as the record of what was proposed; [ADR-0002](../adr/0002-otlp-api-v3-migration.md) describes the design that shipped.

#### 1.6 Terminology Toggle Feature Flag ✅
Introduce a top-level configuration flag `useOpenTelemetryTerms` (defaulting to `false`) to control the display terminology.

- When `false`: Use legacy terminology (Tags, Logs, Processes, References, Operation Name).
- When `true`: Use OpenTelemetry terminology (Attributes, Events, Resources, Links, Span Name).

**Implementation Guidelines**:
- Components MUST check this flag before rendering labels or choosing which properties of the facade to display.
- Prefer using the `OtelSpanFacade` even when the flag is `false`, as the facade provides a unified interface, but use the flag to decide which terminology to present to the user.

**Status**: ✅ The flag now defaults to `true`, so OpenTelemetry terminology is what the UI shows out of the box. Every component in the Phase 2 breakdown below reads the flag, so an operator who sets it to `false` still gets the legacy Jaeger labels throughout.

#### 1.7 Testing ✅
- ✅ Test all property mappings
- ✅ Test with real trace data
- ✅ Performance benchmarks (facade overhead should be minimal)

### Phase 2: Component Migration

**Goal**: Migrate components incrementally to use OTEL facade.

#### Component Categories

**Category A: High Priority - Heavy Tag/Process/Log Users** (~20 components)
- TraceTimelineViewer components (SpanDetail, VirtualizedTraceView, etc.)
- TraceStatistics components
- SearchResults components

**Category B: Medium Priority - Moderate Users** (~30 components)
- TracePage header components
- TraceSpanView components
- Flamegraph components

**Category C: Low Priority - Light or No Direct Usage** (~50 components)
- Layout/container components
- Utility components

#### Per-Component Migration

**For each component:**

1. **Identify legacy property usage:**
   - `span.tags` → `otelSpan.attributes`
   - `span.process` → `otelSpan.resource`
   - `span.logs` → `otelSpan.events`
   - `span.operationName` → `otelSpan.name`
   - `span.spanID` → `otelSpan.spanId`
   - `process.serviceName` → `resource.serviceName`

2. **Update to use facade:**
   ```typescript
   // Before:
   const span = useSelector(state => selectSpan(state, spanId));
   const tags = span.tags;
   const serviceName = span.process.serviceName;
   
   // After:
   const otelSpan = useOtelSpan(traceId, spanId);
   const attributes = otelSpan.attributes;
   const serviceName = otelSpan.resource.serviceName;
   ```

3. **Update UI labels:**
  Use `config.useOpenTelemetryTerms` to control which labels to display:
   - Legacy → OpenTelemetry
   - "Tags" → "Attributes"
   - "Process" → "Resource"
   - "Logs" → "Events"
   - "references" → "Links"
   - "operationName" → "spanName"

4. **Update tests:**
   - Mock OtelSpan instead of Span
   - Test with facade wrapped data

5. **Visual regression test**
6. **Code review and merge**

#### Detailed Component Breakdown

**Pilot Migration**
- [x] `TraceTimelineViewer/SpanDetail/KeyValuesTable` - Tags → Attributes ✅
- [x] `TraceTimelineViewer/SpanDetail/AccordianLogs` - Logs → Events ✅

**Core Display Components**
- [x] `TraceTimelineViewer/VirtualizedTraceView` - Main trace view ✅
- [x] `TraceTimelineViewer/SpanBarRow` - Span bars ✅
- [x] `TraceTimelineViewer/SpanDetailRow` - Span details ✅
- [x] `TraceTimelineViewer/utils` - Utility functions (isErrorSpan, etc.) ✅

**Statistics & Analysis**
- [x] `TraceStatistics/tableValues` - Heavy tag user ✅ (Terminology updated)
- [x] `TraceStatistics/PopupSql` - Tag extraction ✅
- [x] `TraceStatistics/index` - Statistics display ✅ (Terminology updated)

**Search & Results**
- [x] `SearchResults/ResultItem` - Service name display ✅
- [x] `SearchTracePage` - Trace list ✅
- [x] `SearchForm.jsx` - Terminology: "Operation" → "Span Name", "Tags" → "Attributes" ✅

**Supporting Components**
- [x] `TracePageHeader` - Header info ✅
- [x] `TraceFlamegraph` - Flamegraph view ✅
- [x] `TraceSpanView` - Span table view ✅. Terminology update: "Operation" → "Span Name" ✅
- [x] `TracePageSearchBar` - Tooltip terminology update ✅

**Timeline & Graph**
- [x] `TimelineHeaderRow` - "Service & Operation" → "Service & Span Name" ✅
- [x] `SpanBarRow` - Tooltip terminology update ✅
- [x] `AccordionLinks` - "References" → "Links" ✅
- [x] `OpNode` - Graph nodes: "Operation" → "Span Name" ✅

**Remaining Components**
- [x] `model/ddg/transformTracesToPaths` - DDG Path Aggregation ✅
- [x] Verification and final testing ✅

### Phase 3: Backend API Switch (Incremental)

**Goal**: Switch from `/api/` to `/api/v3/` OTLP endpoints using **React Query** for data loading. This phase is broken down into granular milestones to minimize risk and allow for early validation.

#### Milestone 3.1: Metadata Exploration (Search Page)
**Goal**: Implement the simplest OTLP endpoints and integrate them into the Search page.

> **Note**: The `/api/v3/operations` endpoint returns the field as `spanKind` (proto3 camelCase), holding a **lowercase** string value (e.g. `"server"`, `"client"`). This is a Jaeger-specific serialization, not the OTLP-JSON proto enum name. `useSpanNames` already normalizes with `.toLowerCase()` when filtering.

- [x] Implement `fetchServices()` and `fetchSpanNames(service)` in `JaegerClient` (`src/api/v3/client.ts`).
- [x] Setup `QueryClient` and `QueryClientProvider` (`src/query/app-query-client.tsx`).
- [x] Create `useServices()` and `useSpanNames(service)` hooks (`src/hooks/useTraceDiscovery.ts`).
- [x] Update `SearchForm` to use these hooks instead of Redux/JaegerAPI.
- [x] Wire `app-query-client` into the root `App` component so all pages benefit.
- **Verification**: Search page dropdowns are populated from `/api/v3/`.

#### Milestone 3.2: Single Trace Loading
**Goal**: Load a full trace by ID using the new OTLP parser.

**Native loading implemented; performance parity accepted.** `JaegerClient.fetchTrace()` and its boundary tests landed in #4455 and #4480. `transformOtelTrace()` converts validated data into enriched `IOtelTrace` and runs the shared behavior tests alongside the legacy transformer ([#4503](https://github.com/jaegertracing/jaeger-ui/pull/4503)). [#4605](https://github.com/jaegertracing/jaeger-ui/pull/4605) switches `hooks/useTraceLoading.ts` to this client and parser. TracePage, TraceDiff, and the Search-results Deep Dependency Graph use the native path through their existing hooks. Large-trace performance was accepted on 23 October 2026: total processing is 520 vs 508 ms at 50k spans and 595 vs 609 ms at 80k, per the [report on #4278](https://github.com/jaegertracing/jaeger-ui/issues/4278#issuecomment-6372283243).

**The typing choice is implemented at the network boundary.** A full trace contains nested `resourceSpans` / `scopeSpans`, recursive `AnyValue` attributes, events, links, and status. `schemas.ts` refines the generated Zod schemas for the observed wire encodings; `JaegerClient.fetchTrace` validates the response envelope and returns `TracesDataWire`. The parser consumes that validated type rather than defining a private wire interface.

> **Implementation note (#4605):** The hooks preserve `UseQueryResult<IOtelTrace>` and `Map<string, FetchedTrace>`, their `['trace', id]` cache keys, canonical-ID alias caching, and GenAI classification. `utils/trace-id.ts` matches the server by trying 1–32 hex digits first, then standard or URL-safe base64 decoding to exactly 8 or 16 bytes. The original ID remains the query key.

> Both hooks and the shared client's trace query defaults disable structural sharing because native traces contain cyclic parent/child references. Manual reload is separate work in #4574 and must be verified through the native path after both changes land.

> Trace fetches use the existing transport without a fixed client deadline because storage and archive reads may take longer than 10 seconds before response headers arrive. Smaller v3 requests retain the transport's 10-second default.

**Backend response shape** (`jaeger-query`, `apiv3.HTTPGateway.returnTrace`): `GET /api/v3/traces/{trace_id}` returns a **single** JSON object wrapping the payload in a grpc-gateway envelope, `{"result": {"resourceSpans": [...]}}`, serialised with jsonpb. The proto declares `GetTrace` as a server-streaming RPC, but the HTTP gateway buffers and concatenates all chunks before writing ([jaeger#6467](https://github.com/jaegertracing/jaeger/issues/6467) tracks making it a real stream). A client may therefore assume one document today, but should keep envelope handling separable so incremental parsing can be added without touching the enrichment logic.

- [x] Implement `fetchTrace(traceId)` in `JaegerClient` (`src/api/v3/client.ts`) with validated response-envelope and wire-contract tests (#4455, #4480).
- [x] Implement the OTLP parser (`src/api/v3/parser.ts`) to convert validated OTLP wire data to enriched `IOtelTrace` (depth, parent/child refs, relative timing; #4503).
- [x] Run the shared behavior tests through `transformTraceData(...).asOtelTrace()` and `transformOtelTrace()` using inline span specs (#4503).
- [x] Switch the existing React Query `useTrace` / `useTraces` hooks in `src/hooks/useTraceLoading.ts` to `JaegerClient.fetchTrace` and `transformOtelTrace` (#4605).
- [x] Route `TracePage` through the native loader (#4605).
- [ ] Verify visual parity (trace loaded from `/api/v3/` looks identical to legacy).
- **Verification**: Opening a trace (e.g., via direct URL) loads data from `/api/v3/`.

#### Milestone 3.3: Trace Search ✅
**Goal**: Implement full search functionality, including input parameter conversion.
- [x] Implement `fetchTraceSummaries(query)` in `JaegerClient` using the `/api/v3/trace-summaries` endpoint.
  - Uses camelCase query params (e.g. `query.serviceName`) matching the OpenAPI spec and backend PR #8625.
  - Converts microsecond epoch timestamps to ISO 8601 for the API.
  - Returns `TraceSummary[]` with BigInt-safe nanosecond→microsecond conversion.
  - Zod runtime validation via `TraceSummariesResponseSchema` (permissive: only `traceId` required).
  - Schemas generated from `jaeger-idl` OpenAPI spec via `openapi-zod-client`; enriched in `schemas.ts`.
- [x] Map Search UI parameters (`SearchQuery`) to API query parameters in `client.ts`.
- [x] Create `useSearchTraces(query)` hook (`src/hooks/useTraceDiscovery.ts`) with React Query.
- [x] Update `SearchTracePage` to use `useSearchTraces` instead of Redux/JaegerAPI.
- **Verification**: Searching for traces from the UI returns results from `/api/v3/trace-summaries`.

#### Milestone 3.4: Extended Operations & Legacy Decommission
**Goal**: Migrate remaining operations and decommission legacy code.

**Client consolidation is delivered.** `JaegerClient` owns the remaining requests, preserving existing endpoints rather than moving every call to `/api/v3/`. Dependencies and DDG retain `/api/dependencies` and `/api/deep-dependencies` ([#4629](https://github.com/jaegertracing/jaeger-ui/pull/4629)); metrics retain `/api/metrics/*` ([#4647](https://github.com/jaegertracing/jaeger-ui/pull/4647)). Native uploads parse in the browser instead of calling `/api/transform` ([#4634](https://github.com/jaegertracing/jaeger-ui/pull/4634)).

- [x] Implement `archiveTrace` and `fetchDecoration` in `JaegerClient` and migrate their callers.
- [x] Carry dependency, DDG, and metrics requests into `JaegerClient`, preserving their existing routes.
- [x] Update remaining components to use the new client.
- [ ] Gradually decommission Redux actions/reducers for trace data.
- [x] Remove legacy `src/api/jaeger.ts`.
- [ ] Transition to Phase 4 (Cleanup).

---

#### 3.5 OTLP Data Model (Wire vs. Domain)

To maintain a clean separation between the backend's wire format and the UI's domain model, we will adopt a two-tier type system for the OTLP route:

1.  **Wire Format Types (`IOtlpTraceData`)**:
    - **Customary Source**: These types should be **generated** from the [Jaeger API v3 Swagger/IDL definition](https://github.com/jaegertracing/jaeger-idl/tree/main/proto/api_v3).
    - **Role**: Defines the raw JSON/Protobuf structure as returned by `/api/v3/`. No UI-specific properties.
2.  **Domain Model Types (`IOtelTrace`, `IOtelSpan`)**:
    - **Role**: The "enriched" model used by UI components.
    - **Unified Interface**: This is the same interface that `OtelTraceFacade` implements for legacy data.
    - **Properties**: Includes derived UI properties (depth, hasChildren, relative timing, critical path, etc.) that are NOT present in the wire format.

#### 3.6 OTLP Parser & Enrichment

The new parser replaces the role of `transformTraceData` for the OTLP route. Covered by Milestone 3.2.

- [x] `src/api/v3/parser.ts` converts validated wire data; the client validates it before calling `transformOtelTrace` (#4503):
  ```typescript
  /**
   * Transforms validated OTLP wire data into the enriched domain model.
   * This is equivalent to transformTraceData for the native route.
   */
  export function transformOtelTrace(data: TracesDataWire): IOtelTrace | null {
    // 1. Map validated OTLP properties to IOtelTrace
    //    - span.kind arrives as a JSON number (for example, 2 for server);
    //      map it to the SpanKind enum.
    // 2. Calculate derived properties (depth, parent/child refs, etc.)
    // 3. Return the enriched trace, or null when there are no spans.
  }
  ```

**Field encodings on this route.** `jaeger-query` serialises the payload with the Collector's own `ptrace.JSONMarshaler` (`jptrace.TracesData.MarshalJSONPB` delegates to it), so the bytes on the wire are canonical OTLP/JSON as pdata emits it, not gogo protojson:

| Field | Wire encoding | Notes |
| :--- | :--- | :--- |
| `traceId`, `spanId`, `parentSpanId` | lower-case **hex string** | `hex.EncodeToString`; the `format: bytes` in the OpenAPI spec is wrong, base64 never appears |
| `startTimeUnixNano`, `endTimeUnixNano` | **quoted decimal string** | per the proto3 JSON rule for 64-bit ints; parse with `BigInt`, never `Number` |
| `kind` | **JSON number** (`2` = server) | pdata writes the enum as int32 and **omits the field entirely when `0`** (`UNSPECIFIED`) |
| `status.code` | JSON number | same enum treatment |

#### 3.6.1 Wire Format Type Generation & Validation ✅

**Status**: ✅ Complete (2026-05-25) - Runtime validation with Zod active for services, operations, and trace summaries endpoints.

To ensure type safety and runtime validation of API responses, we will use code generation from the OpenAPI spec combined with Zod schemas.

##### Type & Schema Generation Strategy

**Chosen Approach**: Use `openapi-zod-client` to generate both TypeScript types AND Zod schemas from OpenAPI spec.

**Requirements**:
- **OpenAPI v3 spec** (current Swagger v2 being migrated in jaeger-idl repository)
- `openapi-zod-client` has optimal support for OpenAPI v3 format

**Why automated schema generation?**
- Keeps TypeScript types and Zod schemas in perfect sync with OpenAPI spec
- Single source of truth (corrected OpenAPI spec)
- No manual schema maintenance required
- API contract changes caught at both compile time (TypeScript) and runtime (Zod)

**Alternative Considered**: `openapi-typescript` for types only
- Would require manual Zod schema creation
- Risk of schemas drifting out of sync with types
- Rejected in favor of automated approach

**Installation**:

```bash
# Dev dependency only (build-time code generation)
npm install -D openapi-zod-client

# Production dependency (runtime validation)
npm install zod

# Generate both TypeScript types + Zod schemas from corrected Swagger spec
npx openapi-zod-client https://raw.githubusercontent.com/jaegertracing/jaeger-idl/refs/heads/main/swagger/api_v3/query_service.openapi.yaml \
  --output src/api/v3/generated-client.ts \
  --with-alias
```

**Generated output** provides both types and schemas:
```typescript
// src/api/v3/generated-client.ts (auto-generated)
import { z } from 'zod';

// Auto-generated Zod schema
export const v1SpanSchema = z.object({
  trace_id: z.string(),  // Validates string type (from corrected spec)
  span_id: z.string(),
  parent_span_id: z.string().optional(),
  name: z.string(),
  start_time_unix_nano: z.string(),
  // ... all other fields with automatic validation
});

// Auto-generated TypeScript type (inferred from Zod schema)
export type v1Span = z.infer<typeof v1SpanSchema>;

// Export all schemas for runtime validation
export const schemas = {
  v1Span: v1SpanSchema,
  ServicesResponse: ServicesResponseSchema,
  OperationsResponse: OperationsResponseSchema,
  // ... other auto-generated schemas
};
```

##### Handling OTEL-JSON vs. Swagger Spec Mismatch

**The Mismatch**: Swagger spec currently defines IDs as `type: "string", format: "bytes"`, but OTEL-JSON wire format uses hex encoding per OTLP specification.

The OpenAPI `format` field accepts arbitrary strings, so `bytes` is legal but inert: tools that do not recognise it fall back to the base string type. `byte` (singular) is the registered format for base64. `protoc-gen-openapi` sets `bytes` explicitly in `NewBytesSchema()`; it does not pass the protobuf type name through. This also explains why the generated client works today: `openapi-zod-client` does not recognise `bytes`, so it produces a plain `z.string()` and does not attempt base64 decoding.

| Protobuf | Swagger Spec (Current) | Actual Wire Format |
|----------|------------------------|-------------------|
| `bytes trace_id` | `type: string, format: bytes` | `"0102030405060708090a0b0c0d0e0f10"` (hex) |

**Chosen Approach: Fix Swagger Spec (Option A)**

Correct OpenAPI generation in the jaeger-idl repository, either in gnostic or through a new override, to accurately represent OTEL-JSON wire format.

**Status** (jaeger-idl repository):
- [x] **OpenAPI v3 spec available** at `swagger/api_v3/query_service.openapi.yaml` (generated by gnostic/`protoc-gen-openapi`).
- [x] `trace_id`/`span_id` fields in `TraceSummary` and `ServiceSummary.name` annotated with `field_behavior = REQUIRED` (jaeger-idl PR #204), causing `required:` arrays to be emitted in the OpenAPI YAML.
- [ ] Correct `format: bytes` for raw OTLP span/trace IDs in the OpenAPI spec. The UI's landed boundary refinement already validates their actual hex encoding (#4455); the spec remains inaccurate.
- [ ] The leading comment on the `GetTrace` RPC is copied verbatim into the `GET /api/v3/traces/{traceId}` description and correctly states that HTTP responses use a `{"result": ...}` envelope. Its `200` response schema instead references `opentelemetry.proto.trace.v1.TracesData`, which is the envelope's contents rather than the HTTP response itself. The server builds the envelope with `GRPCGatewayWrapper`, which is already declared in the IDL. The generated response should reference that wrapper so clients can type the envelope instead of hand-rolling it.
- [ ] Add required-field declarations for the OTLP trace model in the OpenAPI spec. Generated `opentelemetry.proto.*` schemas still leave fields such as `Span.traceId`, `spanId`, and `name` optional; #4455 enforces required span IDs at the UI boundary in the meantime.

**Benefits**:
- Swagger spec becomes the true source of truth for REST API contract
- Eliminates confusion about expected format (hex vs base64)
- Other API consumers can trust the spec documentation
- Generated TypeScript types remain `string` (no change to Jaeger UI)

**Alternative Considered (Not Chosen): Accept Mismatch**
- Live with `format: bytes` in Swagger spec
- Use custom Zod validation to enforce hex format
- **Trade-off**: Spec doesn't accurately document wire format

##### Runtime Validation with Zod

Create Zod schemas to validate API responses and enforce hex encoding:

```typescript
// src/api/v3/schemas.ts
import { z } from 'zod';

// Hex-encoded ID validators
const traceIdHex = z.string().regex(/^[0-9a-f]{32}$/i, 'Invalid trace ID: must be 32-char hex string');
const spanIdHex = z.string().regex(/^[0-9a-f]{16}$/i, 'Invalid span ID: must be 16-char hex string');

// Simple endpoints - full validation
export const ServicesResponseSchema = z.object({
  services: z.array(z.string())
});

export const OperationsResponseSchema = z.object({
  operations: z.array(z.object({
    name: z.string(),
    spanKind: z.string()
  }))
});

// Complex endpoints - validate critical fields
export const SpanSchema = z.object({
  trace_id: traceIdHex,
  span_id: spanIdHex,
  parent_span_id: spanIdHex.optional(),
  name: z.string(),
  start_time_unix_nano: z.string(),
  end_time_unix_nano: z.string(),
  // Relaxed validation for nested structures (performance)
  attributes: z.array(z.unknown()).optional(),
  events: z.array(z.unknown()).optional(),
  links: z.array(z.unknown()).optional(),
  status: z.unknown().optional()
});
```

##### Integration in API Client

```typescript
// src/api/v3/client.ts
import type { components } from './generated-types';
import { ServicesResponseSchema, SpanSchema } from './schemas';

type ServicesResponse = components['schemas']['ServicesResponse'];

export class JaegerClient {
  async fetchServices(): Promise<string[]> {
    const response = await this.fetchWithTimeout(`${this.apiRoot}/services`);
    if (!response.ok) {
      throw new Error(`Failed to fetch services: ${response.status}`);
    }
    const data = await response.json();
    
    // Runtime validation
    const validated = ServicesResponseSchema.parse(data);
    return validated.services;
  }

  async fetchTrace(traceId: string): Promise<IOtlpTraceData> {
    const response = await this.fetchWithTimeout(`${this.apiRoot}/traces/${traceId}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch trace: ${response.status}`);
    }
    const data = await response.json();
    
    // Validate critical structure (avoids full validation overhead)
    // Zod will throw ZodError if IDs are base64 instead of hex
    // Error message will clearly indicate format mismatch
    
    return data as IOtlpTraceData;
  }
}
```

##### Code Generation Workflow

- [x] Add `generate:api-types` script to `package.json` (root) to regenerate `src/api/v3/generated-client.ts` from the OpenAPI spec:
```json
{
  "scripts": {
    "generate:api-types": "openapi-zod-client https://raw.githubusercontent.com/jaegertracing/jaeger-idl/refs/heads/main/swagger/api_v3/query_service.openapi.yaml --output packages/jaeger-ui/src/api/v3/generated-client.ts --with-alias && node scripts/postprocess-schemas.cjs && vp fmt packages/jaeger-ui/src/api/v3/generated-client.ts"
  }
}
```

`scripts/postprocess-schemas.cjs` adds a copyright header and strips the unused Zodios client code that the generator emits alongside the Zod schemas.

Schema aliasing (stable export names like `ServicesResponseSchema`) lives in `src/api/v3/schemas.ts`, not in the generated file.

**When to Regenerate**:
- When `jaeger-idl` OpenAPI spec changes (new fields, required annotations, etc.)
- During development as API evolves

##### Testing Strategy

**Unit Tests**: Validate Zod schemas with valid/invalid payloads
```typescript
describe('ID Validation', () => {
  it('accepts hex-encoded trace ID', () => {
    expect(traceIdHex.parse('0102030405060708090a0b0c0d0e0f10')).toBe('0102030405060708090a0b0c0d0e0f10');
  });

  it('rejects base64-encoded trace ID', () => {
    expect(() => traceIdHex.parse('AQIDBA==')).toThrow('must be 32-char hex string');
  });
});
```

**Integration Tests**: Test against real Jaeger backend to confirm hex encoding


#### 3.7 Integration Testing Strategy

The client validates captured backend responses at the network boundary. The native parser is compared with the legacy transformer before the UI switches routes.

##### 1. Captured Client Contract Tests
The `JaegerClient.fetchTrace` tests mock `fetch` with captured v3 JSON and malformed variants. A full-page fetch harness belongs with the native loader integration work.
- [x] Cover response-envelope validation, trace ID checks, URL construction, and failed requests with captured wire data (#4455, #4480).
- [x] Add native-loader integration tests for valid, empty, and rejected responses, supported ID aliases, cache reuse, and cyclic branching-trace cache replacement (#4605).
- [ ] Verify user-initiated reload through the native loader with search/view state preserved and refetch failures visible (#4574).

> **Implementation note (#4605):** Hook tests exercise the real client and parser with mocked HTTP responses. Basic browser checks cover Timeline, Graph, Statistics, Flamegraph, GenAI detection, TraceDiff, Search-results DDG, ID normalization, error feedback, and uploaded-cache reuse on small seeded traces. These checks do not establish same-trace visual parity or 50k–80k-span performance parity.

##### 2. Contract Validation (Zod)
Layer refinements over the generated OTLP schemas at the network boundary, then pass the validated `TracesDataWire` to the parser.
- [x] Validate the full trace/span wire shape, including hex IDs, quoted decimal int64 values, enums, recursive `AnyValue`, and the `{"result": ...}` envelope (#4455).

##### 3. Backend capture and parser contract
The pinned backend generator ingests OTLP data, captures the v3 response, and checks the committed fixture for drift. The parser runs the shared behavior tests with inline span specs rendered as OTLP by #4527. Comparing legacy and v3 routes for the same stored trace belongs with native loader integration.
- [x] Capture a reproducible v3 wire response and run its drift check separately from backend-free unit tests (#4480).
- [x] Run the shared behavior tests through `transformOtelTrace()` (#4503).

#### 3.8 Facade Coexistence & Cache Transition

During the transition, the UI will see two paths to the same unified interface (`IOtelTrace`):
- **Legacy Path**: `Jaeger JSON (v1) -> Redux Store -> OtelTraceFacade -> IOtelTrace`
- **Native Path**: `OTLP JSON (v3) -> React Query -> OtlpParser -> IOtelTrace`

**Handling the Overlap**:
- **Redundant Fetching (Temporary)**: Navigating from Search to Trace will trigger a re-fetch from `/api/v3/`.
- **Deliberate Separation**: We will separate **Trace Summaries** (lighter, for Search) from the **Full Trace** (for Trace Page) to optimize memory usage.
- **Decommissioning**: Once Milestones 3.1-3.3 are complete, the Legacy Path and Redux dependency for trace data will be removed.

**Deliberate Separation (Permanent Design) of Search and Trace data**

We will move towards a model where the Search page only fetches **Trace Summaries**, while the Trace page fetches the **Full Trace**.
- **Rationale**: Currently, loading full traces on the Search page causes significant memory bloat, especially when searching over large sets. Separating these ensures the Search page remains lightweight.
- **UI Performance**: To maintain the "fast navigation" feel, we can implement **Pre-fetching** on hover/intent via React Query, loading the full trace in the background before the user even clicks.

### Phase 4: Cleanup & Optimization

**Goal**: Remove facade layer and legacy code.

The blast radius is already small: outside tests, the facade classes have three importers (`model/transform-trace-data.ts`, `components/TracePage/TraceFlamegraph/index.tsx`, and each other) and `transform-trace-data` has three (`hooks/useTraceLoading.ts`, `SearchTracePage/FileLoader.tsx`, `TraceTimelineViewer/generateRowStates.ts`). Once the parser from Milestone 3.2 produces `IOtelTrace` natively, all six call sites lose their reason to exist.

> **Implementation note:** Native loading removes the transformer and facade bridge from `hooks/useTraceLoading.ts` ([#4605](https://github.com/jaegertracing/jaeger-ui/pull/4605)), and native uploads use the parser directly ([#4634](https://github.com/jaegertracing/jaeger-ui/pull/4634)). The historical caller inventory above is no longer current. Legacy uploads and test fixtures still use the transformer and facades; [#4761](https://github.com/jaegertracing/jaeger-ui/issues/4761) tracks their remaining callers. Performance parity was accepted on 23 October 2026 ([#4278](https://github.com/jaegertracing/jaeger-ui/issues/4278#issuecomment-6372283243)); same-trace visual parity has not been separately verified. Deletion waits on the legacy-upload window.

> **Legacy-upload window (decided October 2026, [recorded on #4278](https://github.com/jaegertracing/jaeger-ui/issues/4278#issuecomment-6372283243)):** Legacy Jaeger JSON uploads stay supported for about six months through the existing transformer. The unchecked transformer, facade, and legacy-type items below are deferred to the end of that window, not dropped.

- [ ] Remove `OtelSpanFacade`, `OtelTraceFacade` classes and the `asOtelTrace()` bridge on the legacy trace type
- [x] Parse uploaded OTLP files client-side in `SearchTracePage/FileLoader.tsx`, dropping the `/api/transform` round trip in `utils/readJsonFile.ts` (an OTLP file is already in the parser's input format)
- [ ] Remove legacy types (mark as deprecated first)
- [x] Remove `src/api/jaeger.ts` (old REST API)
- [ ] Remove `transformTraceData` (old transformer)
- [ ] Documentation updates

**Backend follow-through (jaeger repo).** This migration is not finished when the UI stops calling `/api/traces`, `/api/services`, and `/api/transform` — it is finished when `jaeger-query` stops serving what nothing consumes. Those v1 HTTP handlers exist largely for the UI, and leaving them in place indefinitely means the backend carries two query paths and two serialisation formats forever, which is the cost this RFC set out to remove.

The v1 API is public, so this is a deprecation exercise rather than a delete: announce, give a release or two of overlap, then remove. It belongs in the `jaeger` repo and should be tracked there once the UI side of Phase 4 lands. `/api/transform` is the exception worth doing early — it exists only to convert OTLP files for the UI, and a native parser makes it dead on arrival.

> **Retirement schedule (decided November 2026, [recorded on #4278](https://github.com/jaegertracing/jaeger-ui/issues/4278#issuecomment-6626447894)):** For `/api/traces/{traceID}` and `/api/transform`, this decision replaces the announce-and-overlap plan above, with no deprecation period. v2.23.0 still serves both routes, and [jaeger#10048](https://github.com/jaegertracing/jaeger/pull/10048) is set to remove them in v2.24.0.
>
> - `/api/traces/{traceID}`: no caller in jaeger or jaeger-ui uses it. Jaeger UI loads traces and opens the JSON views through `/api/v3/traces/{id}` ([#4605](https://github.com/jaegertracing/jaeger-ui/pull/4605), [#4678](https://github.com/jaegertracing/jaeger-ui/pull/4678)), and [jaeger#10004](https://github.com/jaegertracing/jaeger/pull/10004) moved the remaining backend callers to v3.
> - `/api/transform`: it has no v3 counterpart. It retires because Jaeger UI now parses OTLP uploads in the browser ([#4634](https://github.com/jaegertracing/jaeger-ui/pull/4634)), which leaves it without a caller in jaeger or jaeger-ui.

---

## Component Migration Details

### High Priority Components

**1. TraceTimelineViewer/SpanDetail/**
Files: `index.tsx`, `KeyValuesTable.tsx`, `AccordianKeyValues.tsx`, `AccordianLogs.tsx`, `AccordianReferences.tsx`

Changes needed:
- `process.serviceName` → `resource.serviceName`
- `tags` → `attributes` (heavy usage)
- `logs` → `events` (with event.name handling)
- UI labels: "Tags" → "Attributes", "Logs" → "Events", "Process" → "Resource"

**2. TraceTimelineViewer/VirtualizedTraceView.tsx**
Heavy user of `span.tags.find(...)` for `peer.service`, `span.kind`

Changes needed:
- Multiple `span.tags.find(...)` → `span.attributes.find(...)`
- `span.process.serviceName` → `span.resource.serviceName` (multiple times)

**3. TraceTimelineViewer/utils.tsx**
Utility functions: `isErrorSpan`, `isKindClient`, etc.

Changes needed:
- `span.tags.some(...)` → `span.attributes.some(...)`

**4. TraceStatistics/tableValues.tsx**
Heavy tag iteration and filtering

Changes needed:
- `span.tags.length`, `span.tags[tagIndex]` → attributes equivalents
- `span.process.serviceName` → `span.resource.serviceName`

**5. TraceSpanView/index.tsx**
Service name operations map

Changes needed:
- `span.process.serviceName` → `span.resource.serviceName`
- Filter key names update

**6. SearchResults/ResultItem.tsx**
Error checking with service name

Changes needed:
- `sp.process.serviceName` → `sp.resource.serviceName`

---

## Risks & Mitigation

### Risk 1: Facade Performance Overhead

**Impact**: Medium - Could slow down large trace rendering

**Mitigation**:
- Performance benchmarks before/after
- Memoization for facade wrappers
- Profile hot paths
- Facade is temporary (removed in Phase 4)

### Risk 2: Incomplete Component Migration

**Impact**: High - Components break when facade is removed

**Mitigation**:
- Comprehensive search for all usages
- TypeScript strict mode catches issues
- Gradual migration with coexistence
- Code review for each component
- Create linter rule to detect legacy property access

### Risk 3: UI/UX Regressions

**Impact**: Medium - User experience degrades

**Mitigation**:
- Visual regression testing
- Manual testing for each component
- Beta testing with internal users
- Gradual rollout
- Easy rollback per component

### Risk 4: Backend API Not Ready

**Impact**: High - Blocks Phase 3

**Mitigation**:
- Coordinate with backend team early
- Phase 1-2 can proceed independently
- Mock OTLP data for testing
- Feature flag allows using legacy API

---

## Success Metrics

### Technical Metrics

- [ ] **Component Migration**: 100% of components use OTEL nomenclature
- [ ] **Test Coverage**: Maintain or exceed current coverage (>80%)
- [ ] **Performance**: No regression in trace loading (±5%)
- [ ] **Type Safety**: TypeScript strict mode passes

### User Metrics

- [ ] **Visual Parity**: No visual regressions
- [ ] **User Feedback**: >80% positive on OTEL terminology
- [ ] **Error Rate**: No increase in client errors
- [ ] **Adoption**: Users understand OTEL terminology

---

## Next Steps

1. **Review & Approval** - Present ADR to team and stakeholders
2. **Backend Coordination** - Confirm `/api/v3/` timeline with backend team
3. **Phase 1 Kickoff** - Create facade layer structure
4. **Pilot Migration** - Migrate 1-2 pilot components to validate approach
5. **Component Migration** - Follow incremental migration schedule
6. **Backend Switch** - Coordinate switch to `/api/v3/`
7. **Cleanup** - Remove facade and legacy code

---

## References

- [OpenTelemetry Specification](https://opentelemetry.io/docs/specs/otel/)
- [OpenTelemetry Tracing Spec](https://opentelemetry.io/docs/specs/otel/trace/)
- [OTLP Specification](https://opentelemetry.io/docs/specs/otlp/)
- [Jaeger IDL API v3 Proto Files](https://github.com/jaegertracing/jaeger-idl/tree/main/proto/api_v3)
- [Jaeger UI Architecture](../../CONTRIBUTING.md)

---

**Status**: Accepted  
**Reviewed By**: @yurishkuro  
**Review Date**: 2025-12-29
