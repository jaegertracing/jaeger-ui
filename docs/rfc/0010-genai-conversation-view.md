# RFC 0010: GenAI Conversation View

- **Status**: Draft
- **Created**: 2026-12-10
- **Last Updated**: 2026-12-22
- **Tracking Issue**: [#4936](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- **Related**: [#4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), [jaegertracing/jaeger#8541](https://github.com/jaegertracing/jaeger/issues/8541)

## TL;DR

We propose a **GenAI Conversation** view of Search results. It groups traces that share a conversation identifier, presents their user and assistant messages as a chronological chat, and keeps Jaeger's existing trace timeline beside the chat so that any turn can be investigated without leaving Search.

Conversation is one option in the Search results view selector alongside List, Table and Deep Dependency Graph. It is available when the Tags field holds a `key=value` entry for `gen_ai.conversation.id` or `session.id`. It uses the search that the Search page sends today, limited by Limit Results, and every trace that the search returns is a turn. The Search form collapses while the view is open. The view has two panes: the chat, which is resizable, collapsible and scrolls independently, and the trace pane, which occupies the full available viewport height and scrolls independently.

## Context

Agent frameworks commonly emit one trace per conversation turn and put the same `gen_ai.conversation.id` on one or more spans in every trace. Jaeger can search for the value, but it displays the traces as unrelated results in newest-first order. Investigating a conversation requires opening traces one at a time and remembering the messages and trace state between pages.

The Search page currently reads `/api/v3/trace-summaries` through `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`. A summary carries no span attributes, so the UI cannot decide from a summary row whether its trace belongs to a conversation. It can decide from the query: when the Tags field holds a `key=value` entry for a conversation identifier, every returned trace has a span that matches it. The view therefore needs no span search. The full trace of each turn supplies the message text.

The Search page sends one trace-summary request, whose `searchDepth` comes from the Limit Results field of the Search form. The field defaults to 20, and `searchConfig.maxLimit` sets the maximum that the field offers. A typical conversation has a handful of turns, and a long agent session has about 50, which Limit Results already covers. The API does not guarantee an ordering of the results, and some backends do not apply the limit precisely (`TraceQueryParameters` and `search_depth` in `api_v3/query_service.proto`).

Issue [#4936](https://github.com/jaegertracing/jaeger-ui/issues/4936) established the interaction through prototype reviews:

1. Conversation belongs in Search results rather than a separate page.
2. List, Table, Deep Dependency Graph and Conversation belong in one view selector.
3. The Search form collapses in Conversation view.
4. The conversation reads like a chat; trace metadata is deferred until a turn is inspected.
5. Traces open beside the chat on the same page.
6. The trace pane uses the full available vertical space while the chat scrolls independently.

The current code involved in this design is concentrated in:

- `packages/jaeger-ui/src/components/SearchTracePage/SearchResults/`, which owns the List, Table and Deep Dependency Graph result views and the saved List or Table choice (`store.search-results.ts`);
- `packages/jaeger-ui/src/components/SearchTracePage/url.ts`, which owns deep-linkable Search state;
- `packages/jaeger-ui/src/components/TracePage/`, whose existing timeline, controls, span details and span graph are reused;
- `packages/jaeger-ui/src/utils/genai/`, which parses and classifies GenAI attributes; and
- `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`, which own trace discovery data.

### Goals

1. Read the turns that the search returns from oldest to newest.
2. Open and inspect the trace for any turn without losing the conversation.
3. Use the existing trace timeline and its controls rather than introduce a second trace inspector.
4. State clearly when the instrumentation did not record message text.
5. Support one-trace and multi-trace conversations without assuming a framework-specific span shape.
6. Say when Limit Results may have left turns out.

### Non-goals

- A top-level Conversations or Sessions page.
- A dedicated conversation route.
- A trace-header shortcut to Conversation; it can be designed separately after the Search flow exists.
- A new chat or agent SDK integration.
- Fetching message content from external references.
- Combining several traces into one synthetic trace or one shared waterfall.
- Adding a new query API, storage model or semantic convention.
- Offering Conversation for a search without a conversation-identifier entry in the Tags field.
- A dedicated narrow-screen layout in the first version.

## Design

### Decision summary

| Question from #4936 | Proposal |
| --- | --- |
| Entry points | Search results view selector after a search whose Tags field holds a `gen_ai.conversation.id` or `session.id` entry. No action appears on individual trace-summary rows. |
| Dedicated page or Search view | Search results view. The query remains in place and the Search form collapses. |
| Message source and fallback | The trace-summary search that the Search page sends today supplies the turns and their start times. Full traces supply the message text and the trace pane. A failed trace request shows a retryable load error, never the missing-content state. |
| Representative message spans | Within each full trace, take the input from the earliest-starting eligible span that holds input, and the output from the latest-ending eligible span that holds output. One exchange per turn; the other messages remain in the trace pane. |
| One-trace conversations | Keep one trace as one turn and apply the same rule. Do not expand recorded history into inferred turns. |
| Missing, redacted or external content | Keep the turn selectable, show an explicit missing-content state, preserve redaction and never fetch external content. |
| Long conversations | Limit Results bounds the turns. When the search returns as many traces as the limit, the chat says that turns may be missing, and the user raises Limit Results to see them. |
| Identifier fallback | Accept `gen_ai.conversation.id` and, for frameworks that do not emit it, `session.id`, under the same rule. The entry's key selects the namespace. Never union the namespaces. |

### Entry and availability

The Search results toolbar uses one **View** selector with these options:

- List
- Table
- Deep Dependency Graph
- GenAI Conversation

Conversation is available when the Tags field holds a `key=value` entry for exactly one of `gen_ai.conversation.id` and `session.id`. That is the only condition. The rule is the same for both keys, and every trace that the trace-summary search returns is a turn. The UI does not inspect spans or traces to decide whether the view is offered.

A search without such an entry does not enable the view. A per-result Conversation button is not shown because trace-summary rows do not contain the attributes needed to decide whether that action is valid.

The Search form retains its query and can be expanded again, but collapses by default when Conversation is selected. Switching back to another results view restores the normal Search layout without running a different search.

### Identifier selection

`gen_ai.conversation.id` is the primary identifier. `session.id` is a fallback for frameworks that do not emit the GenAI attribute.

The entry's key selects the namespace. The view records that key and uses only that key to find eligible message spans; it never unions equal values from the two namespaces.

An empty identifier does not create a conversation.

### Layout and navigation

Conversation view has two panes: the chat and the trace pane.

```text
┌─ collapsed Search form / results toolbar ────────────────────────────────────┐
│ View: GenAI Conversation                                                     │
├─ chat (resizable) ─────────┬─ trace pane (remaining width) ──────────────────┤
│ independently scrollable   │ independently scrollable; full viewport height │
│ chronological turns        │ selected trace, or overview of loaded turns    │
└────────────────────────────┴─────────────────────────────────────────────────┘
```

#### Chat

The chat lists the turns in chronological order. It scrolls independently, is resizable within bounded desktop widths, and is collapsible. Its header shows the matched conversation value. When the search returns as many traces as Limit Results, the top of the chat says that turns may be missing and that raising Limit Results shows them. Each turn shows:

- user and assistant messages, rendered as untrusted text;
- a loading state while its trace is being retrieved;
- a missing-content state when a successfully loaded trace has no message text; or
- a retryable load-error state when its trace cannot be retrieved.

Turns carry no ordinal position, because the view does not know how many turns the search left out.

Duration, service count, span count, errors and trace ID are not repeated beside every message. They remain available in the trace pane after selection.

Clicking a turn selects it and highlights it in the chat. Clicking the selected turn again clears the selection. Selection is exclusive: at most one turn is selected.

#### Trace pane

The trace pane begins at the top of the results area, occupies the full available viewport height, and scrolls independently of the chat. Selecting a turn does not move the top of the trace pane to the corresponding chat row.

With a selected turn, the trace pane shows that turn's trace in the existing trace timeline, with its trace tree, span selection, GenAI filtering and span details. The timeline keeps its interaction state, such as collapsed spans and open details, in one store that holds a single trace (`useTraceTimelineStore` in `TraceTimelineViewer/store.timeline.ts`), and the trace pane shows one timeline at a time.

With no selection, the trace pane shows an overview of the loaded turns in chronological order: one span graph per turn, the same canvas that the trace page header draws (`CanvasSpanGraph`). The span graphs use one duration scale based on the longest loaded trace, so bar lengths remain comparable. They hold no interaction state and need no change to the timeline store. Each span graph sits in a fixed-height container, as in the trace page header. Clicking a span graph selects its turn.

On narrow screens both panes remain, and the user can collapse the chat to give the trace pane the full width.

### Turns and messages

Each distinct trace that the trace-summary search returns is one turn. Turns are ordered by the trace-summary start time ascending, with trace ID as a stable tie-breaker. A summary without a start time is placed after all other turns, in trace ID order; `fetchTraceSummaries` substitutes the end time, or 0, for a missing start time today, so the Conversation view needs it to report the missing value instead. The projection of one trace does not depend on how many other traces are loaded.

An eligible message span is a GenAI span whose effective identifier equals the searched key and value. The effective identifier is resolved in two steps along the chain of the span and its ancestors:

1. the span attribute with the searched key on the span itself or, if it has none, on its nearest ancestor that has one;
2. only when no span on that chain has such a span attribute, the attribute with that key on the resource of the span or, if its resource has none, of its nearest ancestor whose resource has one.

Instrumentation often sets `session.id` as a resource attribute, which step 2 covers. Resolving span attributes first keeps a resource value from overriding a nested conversation: with `session.id=A` on the resource and `session.id=B` on an agent span, a child model span without a span attribute of its own belongs to `B`. The rule admits a child model span whose agent ancestor carries the identifier, and excludes a span below a nested conversation with a different identifier. Resolving eligibility requires the full trace.

Message selection is deterministic for each trace:

1. Take the input from the eligible span with the earliest start time among those that hold input.
2. Take the output from the eligible span with the latest end time among those that hold output.
3. Break ties by span ID. Either side may be absent.
4. From the input, show the last user message; from the output, show the last assistant message. If roles are absent, use the last input item and the last output item. They are shown under the normal user and assistant roles, whether they come from one span or two.

For an agent that calls a model several times, the first model call holds the user's message and the last one holds the final answer; the model calls in between hold tool-call requests and tool results, which the chat does not show. When the agent span itself records the input and the output, it starts first and ends last, so the rule picks it.

The chat shows one exchange per turn by design; it is not a reconstruction of every nested model call. The other messages are one click away in the trace pane. The view does not merge all eligible spans, infer additional turns from recorded history or deduplicate by content. The same projection applies when the conversation contains only one trace.

Message parsing reuses the existing GenAI attribute parser, including the current and deprecated OpenTelemetry message representations. A value that the parser cannot interpret is returned as its raw text, and the chat shows that text as the message, like any other content. The conversation projection is a pure helper over parsed span attributes so that selection rules can be tested independently of React and network requests.

### Data flow

Conversation view uses two requests:

1. **Trace-summary search** is the request that the Search page sends today, with the Tags entry and with `searchDepth` taken from Limit Results. Each summary supplies a trace ID, `minStartTimeUnixNano` and summary metadata.
2. **Trace retrieval** loads the full trace of a turn when the turn scrolls into view, with bounded concurrency, because a user can set a large limit. The full trace supplies the messages and the trace pane.

When trace retrieval fails, the turn stays in the chat and shows **Trace could not be loaded** with a Retry action that retries only that trace.

### Missing, redacted and external content

A successfully loaded trace remains a turn when no eligible span holds message content. The chat shows **Message content was not recorded** and still allows the turn's trace to be selected. This state is reserved for a trace that was inspected successfully; transport, server and trace-response parsing failures use the retryable load-error state above. Redacted content remains redacted.

An external content reference may be displayed as an unpreviewed reference when a recognized convention exists. Jaeger does not fetch the reference, forward credentials, or render remote content. Linking it requires the same safe-URL treatment as other user-provided links.

### Long conversations

The view works within the limits that Search has today. The API does not guarantee an ordering of the results; most backends return the most recent matching traces first, so a conversation longer than Limit Results usually loses its earliest turns, but a backend can drop others. When the number of returned traces equals the limit, the chat says that turns may be missing. The user raises Limit Results, which reruns the search, to see them. A backend that does not apply the limit precisely can return fewer traces than the limit while more exist; the chat then shows no notice.

### URL and state

The Search query, including Limit Results, the time range and the service constraint, is deep-linkable URL state, as today. Conversation is selected in the URL with `view=conversation`, the way `view=ddg` selects Deep Dependency Graph today. Selecting Conversation does not change the List or Table choice that the user saved in `useSearchResultsStore`, so a shared Conversation link does not overwrite the recipient's choice; this follows the principle of [RFC 0007](./0007-layout-settings-priority-stack.md), which keeps a shared link from overwriting the recipient's saved trace-view settings.

Submitting the Search form builds the URL from the form fields today, so a new search drops `view`. While Conversation is selected, submitting the form keeps `view=conversation`, so that raising Limit Results reruns the search without leaving the view. Deep Dependency Graph keeps today's behavior.

When the URL selects Conversation but the query does not qualify, for example after the user removes the Tags entry and searches again, the results show the saved List or Table choice, and the view selector does not offer Conversation.

The selected trace ID, chat width, collapsed state and scroll positions are local presentation state. Selecting or clearing a turn does not add a browser-history entry. Browser Back, Forward and reload restore the Search query and results view, then show the chat with no selected turn.

### Accessibility and privacy

- Turns are keyboard-selectable and expose selected state.
- Resizing the chat has keyboard support and an accessible label.
- Collapsing the chat leaves a labelled control to restore it.
- Message roles are conveyed as text, not color alone.
- Message text is rendered as text and bounded to prevent unbounded layout or memory use.
- The UI does not imply that missing message content is an error; OpenTelemetry instrumentation may omit it by design.

## Alternatives Considered

### Dedicated conversation page

Rejected. A conversation is a view over Search results, and moving to another page loses the Search context. Keeping it in Search also lets the trace open beside the chat.

### Conversation button on each trace-summary row

Rejected. Trace summaries contain no span attributes, so the UI cannot decide from a row whether its trace belongs to a conversation. The query, not the row, identifies the conversation.

### Chat-only page with links to trace pages

Rejected. It makes reading easy but preserves the context switching that the feature is intended to remove.

### Chat rows vertically aligned with their traces

Rejected. A long trace would stretch one chat row, a long chat would move the trace below the viewport, and the two panes could not scroll independently. The chat identifies the turn; the full-height trace pane inspects it.

### Always-visible trace metadata in the chat

Rejected. It makes the chat harder to scan and duplicates information already present in the trace pane.

### Several full timelines in the overview

Rejected. The timeline keeps its interaction state in one store that holds a single trace, so several timelines on one page would share their collapse and detail state. Supporting them would need a refactor of that store. Span graphs give the same comparison on a shared scale without it.

### Shallowest span with both input and output

Rejected. Picking the shallowest eligible span that holds both input and output, with ties broken by the earliest start time, picks the first model call of an agent whose model calls are siblings. The chat would then show a tool-call request as the assistant's reply.

### Span search to decide availability

Rejected. When the query holds a conversation-identifier entry, every trace that the trace-summary search returns has a span that matches it, so a span search establishes nothing more. Without it, the view needs no `span_search` capability.

### GenAI evidence for `session.id`

Rejected. Requiring a GenAI span before offering the view for `session.id` costs several special cases: a false negative when the first matching spans are not GenAI spans, traces that are loaded and then omitted, and a separate load status for unverified traces. Without the requirement, the worst result is a chat whose turns say **Message content was not recorded**.

### Pagination

Deferred. Following continuation tokens with a **Load older turns** action would reach turns past Limit Results. It would depend on the `SearchCapabilities.paginated` capability, which the `JAEGER_BACKEND_CAPABILITIES` object does not carry today, and on a pull request in `jaegertracing/jaeger` to add it. Limit Results already covers typical conversations, so the first version does without paging.

### Partial-transcript marker

Rejected. Marking a turn whenever an eligible span holds a message that the chat omits would mark almost every trace of an agent that makes several model calls, with an error-colored icon for a normal trace. The chat shows one exchange per turn by design, and the other messages are in the trace pane.

### Deep-link the selected turn

Deferred. Turn selection stays local in the first version, and the selected trace can still be shared through Jaeger's existing trace URL. A reload reruns the search with the time range from the URL, so the selected turn is usually among the results again, and a later change can add the selected trace ID to the URL. It would still need a state for a turn that the search no longer returns, for example when the limit is reached and the backend returns a different set of traces.

### Union `gen_ai.conversation.id` and `session.id`

Rejected. Equal values under different keys do not prove the same grouping and could join unrelated traces.

## Limitations

- The chat shows at most Limit Results turns. Most backends return the most recent ones, but the API does not guarantee which. A conversation longer than the largest limit that the deployment accepts cannot be shown in full.
- A backend that does not apply the limit precisely can return fewer traces than the limit while more exist, and the chat then does not say that turns may be missing.
- Other conditions of the query, such as the service, the operation, a duration or another Tags entry, narrow the traces that the search returns, and the chat shows only those turns.
- `session.id` can name a scope broader than a GenAI conversation, including Jaeger UI's own telemetry. Such a search shows turns with **Message content was not recorded**.
- Message capture is optional and may be disabled or redacted. Such a conversation can contain turns with no readable messages.
- The chat shows one exchange per turn. Other messages in the trace, including those outside the identifier-bearing subtree, remain available only in the trace pane.
- The overview shows span graphs, not full timelines; a turn's spans can be expanded and inspected after it is selected.
- Narrow screens keep both panes until a dedicated layout is designed.

## Validation Plan

The implementation should cover these cases with focused unit and component tests:

- a Tags entry for `gen_ai.conversation.id` or for `session.id` enables Conversation;
- a search without such an entry does not enable Conversation;
- the primary and fallback identifiers remain separate namespaces;
- every returned trace is a turn, including a trace with no GenAI span, which shows the missing-content state, and a summary without a start time, which is placed after the other turns;
- a resource attribute with the searched key identifies a span when no span on its ancestor chain has a span attribute with that key, and a span attribute on an ancestor takes precedence over it: with `session.id=A` on the resource and `session.id=B` on an agent span, the agent's child model span belongs to `B`;
- for an agent whose model calls are siblings, the chat shows the user's message from the first model call and the final answer from the last one;
- message selection is deterministic for combined, split, repeated and missing content;
- a value that the parser cannot interpret is shown as its raw text, never as markup;
- a child GenAI span inherits the nearest ancestor's identifier, while a subtree with a different identifier is excluded;
- one trace with several message exchanges stays one turn and shows its representative exchange;
- the chat says that turns may be missing when the number of returned traces equals Limit Results, and says nothing when it is lower;
- a turn's full trace loads when the turn scrolls into view, with bounded concurrency, so a large limit does not load every trace at once;
- trace retrieval failures show a retryable load error, retry only that trace, and are never reported as unrecorded message content;
- the overview draws one span graph per loaded turn on a shared duration scale, selecting a turn shows its timeline, and selecting it again restores the overview;
- the chat and trace pane scroll independently, and the trace pane remains full-height regardless of which turn is selected;
- the collapsed chat remains discoverable and keyboard operable;
- `view=conversation` selects Conversation without changing the saved List or Table choice, and falls back to that choice when the query does not qualify;
- submitting the Search form while Conversation is selected, for example after raising Limit Results, keeps `view=conversation`; and
- URL restoration preserves the Search query and results view and deliberately clears local turn selection.

Large fixtures should include uneven traces, such as one turn with tens of spans beside turns with one or two, to exercise span graph sizing, lazy loading and independent scrolling.

## Implementation Plan

Each milestone is an independently reviewable PR and updates its status here after merge.

| Status | Milestone | Scope | User-visible result |
| --- | --- | --- | --- |
| Planned | 1. Projection foundation | Add pure identifier, ancestry and message-selection helpers, including the two-step span-then-resource identifier rule; let the client report a summary's missing start time for Conversation while List and Table keep today's substitution. | None. The projection is testable before UI work. |
| Planned | 2. Results view selector | Replace the separate List, Table and Deep Dependency Graph controls with one view selector, without changing the saved List or Table choice. | The existing views share one selector. |
| Planned | 3. Conversation view | Offer Conversation in the selector for a qualifying Tags entry, with `view=conversation` in the URL, kept when the Search form is submitted; collapse the Search form; add the resizable, collapsible and independently scrollable chat and the full-height trace pane; load a turn's trace when it scrolls into view, with bounded concurrency and the loading, missing-content and retryable load-error states; add the notice that turns may be missing; add exclusive local turn selection; meet the requirements of Accessibility and privacy. With no turn selected, the trace pane asks the user to select one. | A user can read the chat and inspect any turn without leaving Search. |
| Planned | 4. Overview | Replace the trace pane's empty state with the span-graph overview of the loaded turns on a shared duration scale. | With no turn selected, the user can compare the turns at a glance. |

## References

- [Issue #4936: Design a conversation view for GenAI traces](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- [PR #4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), an earlier closed implementation attempt; it is prior art, not an approved design
- [jaegertracing/jaeger#8541: Group multi-turn GenAI agent traces](https://github.com/jaegertracing/jaeger/issues/8541)
- [`api_v3/query_service.proto`](https://github.com/jaegertracing/jaeger-idl/blob/main/proto/api_v3/query_service.proto), which states that search results have no guaranteed ordering and that `search_depth` may not be a precise limit
- [OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
