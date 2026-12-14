# RFC 0010: GenAI Conversation View

- **Status**: Draft
- **Created**: 2026-12-10
- **Last Updated**: 2026-12-14
- **Tracking Issue**: [#4936](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- **Related**: [#4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), [jaegertracing/jaeger#8541](https://github.com/jaegertracing/jaeger/issues/8541)

## TL;DR

We propose a **GenAI Conversation** view of Search results. It groups traces that share a conversation identifier, presents their user and assistant messages as a chronological chat, and keeps Jaeger's existing trace timeline beside the chat so that any turn can be investigated without leaving Search.

Conversation is one option in the Search results view selector alongside List, Table and Deep Dependency Graph. It is available when the query is an exact filter on `gen_ai.conversation.id` or `session.id` and the backend reports that trace-summary search is paginated. Every trace that the search returns is a turn. The Search form collapses while the view is open. The chat is a resizable, collapsible, independently scrollable sidebar, and the trace area occupies the full available viewport height and scrolls independently.

## Context

Agent frameworks commonly emit one trace per conversation turn and put the same `gen_ai.conversation.id` on one or more spans in every trace. Jaeger can search for the value, but it displays the traces as unrelated results in newest-first order. Investigating a conversation requires opening traces one at a time and remembering the messages and trace state between pages.

The Search page currently reads `/api/v3/trace-summaries` through `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`. A summary identifies a trace but does not carry span attributes, so a row of an arbitrary search cannot tell whether its trace belongs to a conversation. When the query itself is an exact conversation-identifier filter, it can: every returned trace has a span that matches the filter. The view therefore needs no span search. The full trace of each turn supplies the message text.

The query service reports at `/api/v3/capabilities` whether `FindTraceSummaries` honors the `Pagination` contract: `SearchCapabilities.paginated`, defined in `api_v3/capabilities.proto`. The contract in `api_v3/query_service.proto` promises that a client that follows the continuation tokens sees every matching trace exactly once, and that an empty `next_page_token` means the search is exhausted. The UI reads backend capabilities from the `JAEGER_BACKEND_CAPABILITIES` object that the query service injects, which has no field for `paginated` today.

Issue [#4936](https://github.com/jaegertracing/jaeger-ui/issues/4936) established the interaction through prototype reviews:

1. Conversation belongs in Search results rather than a separate page.
2. List, Table, Deep Dependency Graph and Conversation belong in one view selector.
3. The Search form collapses in Conversation view.
4. The conversation reads like a chat; trace metadata is deferred until a turn is inspected.
5. Traces open beside the chat on the same page.
6. The trace area uses the full available vertical space while the chat scrolls independently.

The current code involved in this design is concentrated in:

- `packages/jaeger-ui/src/components/SearchTracePage/SearchResults/`, which owns the List, Table and Deep Dependency Graph result views;
- `packages/jaeger-ui/src/components/SearchTracePage/url.ts`, which owns deep-linkable Search state;
- `packages/jaeger-ui/src/components/TracePage/`, whose existing timeline, controls and span details are reused;
- `packages/jaeger-ui/src/utils/genai/`, which parses and classifies GenAI attributes;
- `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`, which own trace discovery data; and
- `packages/jaeger-ui/src/types/config.ts` and `packages/jaeger-ui/src/utils/config/get-config.ts`, which own backend capabilities.

### Goals

1. Read the loaded portion of a conversation from oldest to newest.
2. Open and inspect the trace for any turn without losing the conversation.
3. Use the existing trace timeline and its controls rather than introduce a second trace inspector.
4. State clearly when the instrumentation did not record conversation text.
5. Support one-trace and multi-trace conversations without assuming a framework-specific span shape.
6. Page through long conversations without reordering or duplicating turns.

### Non-goals

- A top-level Conversations or Sessions page.
- A dedicated conversation route.
- A trace-header shortcut to Conversation; it can be designed separately after the Search flow exists.
- A new chat or agent SDK integration.
- Fetching message content from external references.
- Combining several traces into one synthetic trace or one shared waterfall.
- Adding a new query API, storage model or semantic convention.
- Offering Conversation for a search that is not an exact conversation-identifier filter.
- A dedicated narrow-screen layout in the first version.

## Design

### Decision summary

| Question from #4936 | Proposal |
| --- | --- |
| Entry points | Search results view selector after an exact `gen_ai.conversation.id` or `session.id` search. No action appears on individual trace-summary rows. |
| Dedicated page or Search view | Search results view. The query remains in place and the Search form collapses. |
| Transcript source and fallback | Paginated trace-summary search supplies the turns and their start times. Full traces supply the transcript text and the existing trace view. On a backend that does not report `paginated`, Conversation is unavailable. A failed trace request shows a retryable load error, never the missing-content state. |
| Representative message spans | Within each full trace, prefer the shallowest eligible GenAI span containing both input and output. Otherwise show the input and the output that exist, under their normal roles, even when they come from two spans. One exchange per turn; the other messages remain in the trace pane. |
| One-trace conversations | Keep one trace as one turn and apply the same representative-span rule. Do not expand recorded history into inferred turns. |
| Missing, redacted or external content | Keep the turn selectable, show an explicit missing-content state, preserve redaction and never fetch external content. |
| Long conversations | Page trace summaries newest first with a fixed upper time bound, display loaded traces by summary start time and load older pages from the top of the chat. |
| Identifier fallback | Accept `gen_ai.conversation.id` and, for frameworks that do not emit it, `session.id`, under the same rule. The query's key selects the namespace. Never union the namespaces. |

### Entry and availability

The Search results toolbar uses one **View** selector with these options:

- List
- Table
- Deep Dependency Graph
- GenAI Conversation

Conversation is available when both conditions hold:

1. the query contains an exact filter on exactly one of `gen_ai.conversation.id` and `session.id`; and
2. the backend capabilities report that trace-summary search is paginated.

The rule is the same for both keys, and every trace that the trace-summary search returns is a turn. The UI does not inspect spans or traces to decide whether the view is offered.

An arbitrary trace search or tag search does not enable the view. A per-result Conversation button is not shown because trace-summary rows do not contain the attributes needed to decide whether that action is valid.

On a backend that does not report `paginated`, the existing Search views remain available and Conversation is omitted. The UI does not probe for pagination by issuing requests, and it does not treat a first response without a continuation token as proof that the backend pages.

The Search form retains its query and can be expanded again, but collapses by default when Conversation is selected. Switching back to another results view restores the normal Search layout without running a different search.

### Identifier selection

`gen_ai.conversation.id` is the primary identifier. `session.id` is a fallback for frameworks that do not emit the GenAI attribute.

The query key selects the namespace. The view records that key and uses only that key for paging; it never unions equal values from the two namespaces.

An empty identifier does not create a conversation.

### Layout and navigation

Conversation view is a two-pane Search results layout.

```text
┌─ collapsed Search form / results toolbar ────────────────────────────────────┐
│ View: GenAI Conversation                                                     │
├─ conversation (resizable) ─┬─ existing trace view (remaining width) ─────────┤
│ independently scrollable   │ independently scrollable; full viewport height │
│ chronological chat         │ selected trace, or loaded-trace overview       │
└────────────────────────────┴─────────────────────────────────────────────────┘
```

#### Conversation pane

The left pane is a chronological chat. It is independently scrollable, resizable within bounded desktop widths, and collapsible. Its header shows the matched conversation value. Each turn shows:

- its ordinal position;
- user and assistant messages, rendered as untrusted text;
- a loading state while its trace is being retrieved;
- a missing-content state when a successfully loaded trace has no message text; or
- a retryable load-error state when its trace cannot be retrieved.

Duration, service count, span count, errors and trace ID are not repeated beside every message. They remain available in the trace area after selection.

Clicking a turn selects it and highlights it in the chat. Clicking the selected turn again clears the selection. Selection is exclusive: at most one turn is selected.

#### Trace pane

The right pane uses the existing trace timeline. It begins at the top of the results area, occupies the full available viewport height, and scrolls independently of the chat. Selecting a turn does not move the top of the trace pane to the corresponding chat row.

With a selected turn, the pane shows only that turn's trace. With no selection, it shows the loaded turn traces as separate trace timelines in chronological order; they are not merged into a combined waterfall. The overview uses one duration scale based on the longest loaded trace so bar lengths remain comparable. Selecting a turn returns that trace to its own full-width duration scale.

The trace pane reuses the existing trace tree, timeline, span selection, GenAI filtering and detail UI. Conversation mode adds the surrounding layout and turn selection.

On narrow screens both columns remain, and the user can collapse the chat to give the trace the full width.

### Turns and messages

Each distinct trace that the trace-summary search returns is one turn. Turns are ordered by the trace-summary start time ascending, with trace ID as a stable tie-breaker. The projection of one trace does not depend on how many other traces are loaded.

An eligible message span is a GenAI span whose effective identifier equals the searched key and value. Its effective identifier is its own value when present, otherwise the value on its nearest identifier-bearing ancestor. A different value anywhere between the span and that ancestor excludes the span. This admits a child model span whose agent ancestor carries the identifier without crossing into a nested conversation with a different identifier. Resolving eligibility requires the full trace.

Message selection is deterministic for each trace:

1. Prefer the shallowest eligible span containing both input and output messages. Break ties by start time and then span ID.
2. If none contains both, take the input from the earliest eligible span containing input and the output from the latest eligible span containing output, breaking ties by span ID. Either may be absent.
3. From the input, show the last user message; from the output, show the last assistant message. If roles are absent, use the last input item and the last output item. They are shown under the normal user and assistant roles, whether they come from one span or two.

The chat shows one exchange per turn by design; it is not a reconstruction of every nested model call. An agent that makes several model calls records more messages than the chat shows, and those messages are one click away in the trace pane. The view does not merge all eligible spans, infer additional turns from recorded history or deduplicate by content. The same projection applies when the conversation contains only one trace.

Message parsing reuses the existing GenAI attribute parser, including the current and deprecated OpenTelemetry message representations. A value that the parser cannot interpret is returned as its raw text, and the chat shows that text as the message, like any other content. The conversation projection is a pure helper over parsed span attributes so that selection rules can be tested independently of React and network requests.

### Data flow

Conversation view uses two requests:

1. **Trace-summary search** runs the exact identifier filter and is the paged list of turns. Each summary supplies a trace ID, `minStartTimeUnixNano` and summary metadata. The request sets `pagination` with a page size instead of `search_depth`, which the proto makes mutually exclusive, and the client must expose the response's `nextPageToken` rather than applying a one-request hard cap. A summary without a valid start time cannot be placed in order and is left out of the chat; the List view still shows it.
2. **Trace retrieval** loads the full traces of the current summary page with bounded concurrency. The full trace supplies the messages and the existing trace view.

When trace retrieval fails, the turn stays in the chat and shows **Trace could not be loaded** with a Retry action that retries only that trace.

### Missing, redacted and external content

A successfully loaded trace remains a turn when no eligible span holds message content. The chat shows **Message content was not recorded** and still allows the turn's trace to be selected. This state is reserved for a trace that was inspected successfully; transport, server and trace-response parsing failures use the retryable load-error state above. Redacted content remains redacted.

An external content reference may be displayed as an unpreviewed reference when a recognized convention exists. Jaeger does not fetch the reference, forward credentials, or render remote content. Linking it requires the same safe-URL treatment as other user-provided links.

### Long conversations

Trace-summary search requests the most recent page first. The UI sorts loaded turns into chronological display order and places **Load older turns** at the top of the chat.

Paging follows these rules:

- hold the original upper time bound fixed while loading older pages, so a turn that starts after the first request is outside the paged search and appears only after a refresh;
- follow the summary response's `nextPageToken` and merge pages by trace ID;
- process one summary page of at most 20 traces per initial load or **Load older turns** action;
- keep the selected turn while older pages are added;
- stop when the summary response has an empty `nextPageToken`;
- state that only loaded turns are shown while the total conversation length is unknown.

Every displayed turn comes from a summary and therefore has its ordering timestamp before its full trace is loaded. Loading older turns is an explicit user action.

### URL and state

The Search query, time range, service constraint and results-view choice are deep-linkable URL state. The selected trace ID, conversation width, collapsed state and scroll positions are local presentation state. Selecting or clearing a turn does not add a browser-history entry.

Browser Back, Forward and reload restore the Search query and results view, then show the newest loaded page with no selected turn. A URL that requests Conversation on a backend that does not report `paginated` falls back to the default results view and explains that paginated trace search is required.

### Accessibility and privacy

- Turns are keyboard-selectable and expose selected state.
- Pane resizing has keyboard support and an accessible label.
- Collapsing the chat leaves a labelled control to restore it.
- Message roles are conveyed as text, not color alone.
- Message text is rendered as text and bounded to prevent unbounded layout or memory use.
- The UI does not imply that missing message content is an error; OpenTelemetry instrumentation may omit it by design.

## Alternatives Considered

### Dedicated conversation page

Rejected. A conversation is a view over Search results, and moving to another page loses the Search context. Keeping it in Search also lets the trace open beside the chat.

### Conversation button on each trace-summary row

Rejected. Trace summaries contain no span attributes, so the UI cannot tell whether an arbitrary row belongs to a conversation. The query, not the row, identifies the conversation.

### Transcript-only page with links to trace pages

Rejected. It makes reading easy but preserves the context switching that the feature is intended to remove.

### Chat rows vertically aligned with their traces

Rejected. A long trace would stretch one chat row, a long chat would move the trace below the viewport, and the two panes could not scroll independently. The chat identifies the turn; the full-height trace pane inspects it.

### Always-visible trace metadata in the chat

Rejected. It makes the transcript harder to scan and duplicates information already present in the trace view.

### Span search to decide availability

Rejected. When the query is an exact identifier filter, every trace that the trace-summary search returns has a span that matches it, so a span search establishes nothing more. Without it, the view needs no `span_search` capability.

### GenAI evidence for `session.id`

Rejected. Requiring a GenAI span before offering the view for `session.id` costs several special cases: a false negative when the first matching spans are not GenAI spans, traces that are loaded and then omitted, pages that add no turns, and a separate load status for unverified traces. Without the requirement, the worst result is a chat whose turns say **Message content was not recorded**.

### A stable result snapshot across continuation tokens

Rejected. No storage backend can back such a capability: the `Pagination` contract says nothing about traces indexed while the client pages. The fixed upper time bound keeps turns that start after the first request out of the paged search; they appear after a refresh.

### Partial-transcript marker

Rejected. Marking a turn whenever an eligible span holds a message that the chat omits would mark almost every trace of an agent that makes several model calls, with an error-colored icon for a normal trace. The chat shows one exchange per turn by design, and the other messages are in the trace pane.

### Deep-link the selected turn

Deferred. Restoring a turn on an arbitrary older page would require an unbounded page scan or a second turn-retrieval contract. The Search query and Conversation view remain shareable, turn selection is local, and the selected trace can still be shared through Jaeger's existing trace URL.

### Union `gen_ai.conversation.id` and `session.id`

Rejected. Equal values under different keys do not prove the same grouping and could join unrelated traces.

## Limitations

- Conversation requires a backend that reports paginated trace-summary search. Other deployments continue to use the existing result views.
- `session.id` can name a scope broader than a GenAI conversation, including Jaeger UI's own telemetry. Such a search shows turns with **Message content was not recorded**.
- Message capture is optional and may be disabled or redacted. Such a conversation can contain turns with no readable transcript.
- The chat shows one exchange per turn. Other messages in the trace, including those outside the identifier-bearing subtree, remain available only in the trace view.
- Conversation length is unknown until paging reaches an empty `nextPageToken`. A turn that starts after the first request appears only after a refresh.
- The unselected overview may require several full traces. It needs lazy loading and bounded concurrency, and is not intended to load an entire unbounded conversation eagerly.
- Narrow screens keep the two-column layout until a dedicated layout is designed.

## Validation Plan

The implementation should cover these cases with focused unit and component tests:

- an exact filter on `gen_ai.conversation.id` or on `session.id` enables Conversation when the backend reports `paginated`, and does not enable it otherwise;
- an arbitrary search does not enable Conversation;
- the primary and fallback identifiers remain separate namespaces;
- every returned trace is a turn, including a trace with no GenAI span, which shows the missing-content state;
- message selection is deterministic for combined, split, repeated and missing content;
- input and output from two separate spans are shown under the user and assistant roles;
- a value that the parser cannot interpret is shown as its raw text, never as markup;
- a child GenAI span inherits the nearest matching identifier, while a conflicting subtree is excluded;
- one trace with several message exchanges stays one turn and shows its representative exchange;
- summary pages follow `nextPageToken` with a fixed upper time bound, deduplicate by trace ID and are inserted chronologically without losing the selected turn;
- each paging action processes one summary page of at most 20 traces, and paging stops at an empty token;
- trace retrieval failures show a retryable load error, retry only that trace, and are never reported as unrecorded message content;
- selecting a turn filters the trace pane and selecting it again restores the loaded overview;
- the chat and trace panes scroll independently, and the trace pane remains full-height regardless of which turn is selected;
- the collapsed conversation pane remains discoverable and keyboard operable; and
- URL restoration preserves the Search query and results view and deliberately clears local turn selection.

Large fixtures should include uneven traces, such as one turn with tens of spans beside turns with one or two, to exercise timeline sizing, lazy loading and independent scrolling.

## Implementation Plan

Each milestone is an independently reviewable PR and updates its status here after merge.

**Dependency.** Milestone 1 depends on a pull request in [jaegertracing/jaeger](https://github.com/jaegertracing/jaeger) that adds `SearchCapabilities.paginated` to the `JAEGER_BACKEND_CAPABILITIES` object that the query service injects into the UI. The field name is settled in that pull request.

| Status | Milestone | Scope | User-visible result |
| --- | --- | --- | --- |
| Planned | 1. Data and projection foundation | Add the paginated capability to `BackendCapabilities`; expose trace-summary pagination tokens with a fixed upper time bound; add pure identifier, ancestry and representative-message helpers. | None. The data contracts and projection are testable before UI work. |
| Planned | 2. Results view selector | Replace the separate List, Table and Deep Dependency Graph controls with one view selector; expose Conversation for an exact identifier filter on a paginated backend; preserve the query and collapse the Search form. | Conversation becomes a valid Search results view. |
| Planned | 3. Conversation layout | Add the resizable, collapsible and independently scrollable chat; place the existing trace view in a full-height independent pane; add exclusive local turn selection and Search-view URL restoration. | A user can read the chat and inspect any turn without leaving Search. |
| Planned | 4. Overview, paging and states | Add the loaded-trace overview, bounded lazy trace loading, one-summary-page-per-action paging, load-error retry, missing-content states and accessibility work. | Long, incomplete and uneven conversations have defined behavior. |

## References

- [Issue #4936: Design a conversation view for GenAI traces](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- [PR #4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), an earlier closed implementation attempt; it is prior art, not an approved design
- [jaegertracing/jaeger#8541: Group multi-turn GenAI agent traces](https://github.com/jaegertracing/jaeger/issues/8541)
- [`api_v3/query_service.proto`](https://github.com/jaegertracing/jaeger-idl/blob/main/proto/api_v3/query_service.proto), which defines the `Pagination` contract
- [`api_v3/capabilities.proto`](https://github.com/jaegertracing/jaeger-idl/blob/main/proto/api_v3/capabilities.proto), which defines `SearchCapabilities` and `GET /api/v3/capabilities`
- [OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
