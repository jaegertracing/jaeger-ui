# Request for Comments (RFCs)

[ADR-000 of the `jaeger` repository](https://github.com/jaegertracing/jaeger/blob/main/docs/adr/000-writing-rfcs-and-adrs.md) holds the rules and workflows for RFCs and [ADRs](../adr/).

## RFCs in This Repository

Each entry is marked with the RFC's status: ✅ Implemented · 🚧 Partially implemented · 📝 Draft · ♻️ Superseded. The RFC's own `Status` header is the source of truth; open the document for the milestone-level detail.

- 📝 [RFC 0001: Jaeger UI as an Embedded Web Component](./0001-embedded-web-component.md) - Extending Jaeger UI from an SPA into a reusable Custom Element with Shadow DOM isolation, with a Grafana panel plugin as the reference integration
- 🚧 [RFC 0002: Making Jaeger UI OpenTelemetry-Native](./0002-otel-native-jaeger-ui.md) - A facade over the legacy data model, incremental component migration to OTEL nomenclature, then a switch to `/api/v3/` OTLP endpoints; extracted from ADR-0002, which records the facade design that resulted
- ✅ [RFC 0003: Span Color Palette for Trace Visualization](./0003-span-color-palette.md) - IBM Carbon, Grafana Classic, and Tableau 20 weighed as a theme-aware 20-color span palette; extracted from ADR-0003, which records the outcome
- ✅ [RFC 0004: State Management Strategy for Jaeger UI](./0004-state-management-strategy.md) - React Context, Zustand, and Redux Toolkit weighed at 50,000-span scale, recommending Zustand + TanStack Query, plus the phased checklist for removing Redux; extracted from ADR-0004, which records the decision
- ✅ [RFC 0005: Migrate to Vite+ (Full Vite Toolchain)](./0005-vite-plus-migration.md) - Per-PR plan for replacing Webpack, Babel, ESLint, Prettier, and Jest with Rolldown, Oxlint, Oxfmt, and Vitest, and the unknowns resolved along the way; extracted from ADR-0007, which records the resulting toolchain
- 🚧 [RFC 0006: Target State Management Architecture](./0006-target-state-management-architecture.md) - Where each kind of state should live once Redux is gone: target data flows, the URL mapping pattern, and the intended Zustand store shapes; extracted from ADR-0008
- 🚧 [RFC 0007: Layout Settings Priority Stack](./0007-layout-settings-priority-stack.md) - Cascading `URL > heuristics > localStorage` resolution for trace-view layout settings, so opening a shared link cannot overwrite the recipient's saved preferences; extracted from ADR-0010
- 📝 [RFC 0008: Graph Visualization Stack](./0008-graph-visualization-stack.md) - Plexus + `@viz-js/viz` (current) weighed against `@xyflow/react` + `elkjs` and Apache ECharts for the trace DAG and service dependency graph views, across layout quality, node interactivity, scale, and migration cost; recommends adding the missing layout controls in place and migrating the service dependency graph to `@xyflow/react` first, rejects ECharts, and sets out the spikes that would confirm or sink the plan
- ✅ [RFC 0009: Find, Keep and Hide: One Criterion Vocabulary for Spans in the Trace View](./0009-trace-span-search-and-filter.md) - Treats the in-page search and the service filter as one vocabulary of criteria with three verbs (find, keep, hide), adds status, duration, token, attribute, span kind and GenAI span type criteria behind one filter popover next to the search input, and offers a lift-children tree mode beside the remove-subtree pruning; the span type hide in lift mode is the GenAI logical view; graduated into ADR-0012, which records the outcome

