# RFC 0010: GenAI Conversation View

- **Status**: Draft
- **Created**: 2026-12-10
- **Last Updated**: 2026-12-12
- **Tracking Issue**: [#4936](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- **Related**: [#4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), [jaegertracing/jaeger#8541](https://github.com/jaegertracing/jaeger/issues/8541)

## TL;DR

We propose a **GenAI Conversation** view of Search results. It groups traces that share a conversation identifier, presents their user and assistant messages as a chronological chat, and keeps Jaeger's existing trace timeline beside the chat so that any turn can be investigated without leaving Search.

Conversation is one option in the Search results view selector alongside List, Table and Deep Dependency Graph. It is available only when span search can validate the requested conversation identifier and trace-summary search can provide a stable, exhaustible paged result set; trace summaries alone cannot establish the identifier. The Search form collapses while the view is open. The chat is a resizable, collapsible, independently scrollable sidebar, and the trace area occupies the full available viewport height and scrolls independently.

## Context

Agent frameworks commonly emit one trace per conversation turn and put the same `gen_ai.conversation.id` on one or more spans in every trace. Jaeger can search for the value, but it displays the traces as unrelated results in newest-first order. Investigating a conversation requires opening traces one at a time and remembering the messages and trace state between pages.

The Search page currently reads `/api/v3/trace-summaries` through `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`. A summary identifies a trace but does not carry span attributes, so `SearchResults` cannot tell whether a result contains a conversation identifier or supply message content. `/api/v3/spans` can return matching spans and their attributes on storage backends that support span search. That endpoint is not assumed to be available to this UI. Implementation must first confirm the span-search and stable trace-summary pagination capabilities and response contracts.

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
- `packages/jaeger-ui/src/utils/genai/`, which parses and classifies GenAI attributes; and
- `packages/jaeger-ui/src/api/v3/client.ts` and `packages/jaeger-ui/src/hooks/useTraceDiscovery.ts`, which own trace discovery data.

### Goals

1. Read the loaded portion of a conversation from oldest to newest.
2. Open and inspect the trace for any turn without losing the conversation.
3. Use the existing trace timeline and its controls rather than introduce a second trace inspector.
4. State clearly when the backend or instrumentation cannot supply conversation text.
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
- Making Conversation available from trace-summary results that do not identify a conversation.

## Design

### Decision summary

| Question from #4936 | Proposal |
| --- | --- |
| Entry points | Search results view selector after an exact conversation-identifier span search. No action appears on individual trace-summary rows. |
| Dedicated page or Search view | Search results view. The query remains in place and the Search form collapses. |
| Transcript source and fallback | Span search validates the exact identifier and backend capability. Trace summaries page the matching trace IDs and provide their start times. Full traces supply transcript text and the existing trace view. If span search or stable, exhaustible trace-summary pagination is unavailable, Conversation is unavailable. A failed trace request shows a retryable load error, never the missing-content state. |
| Representative message spans | Within each full trace, prefer the shallowest eligible GenAI span containing both input and output. Otherwise show deterministic input-only and output-only candidates as unpaired content, never as a synthesized exchange. Show the final readable items and mark the turn as a **Partial transcript** whenever readable content is omitted or unpaired. |
| One-trace conversations | Keep one trace as one turn and apply the same representative-span and partial-transcript rules. Do not expand recorded history into inferred turns. |
| Missing, redacted or external content | Keep the turn selectable, show an explicit missing-content state, preserve redaction and never fetch external content. |
| Long conversations | Page a stable trace-summary result snapshot newest first, display loaded traces by summary start time and load older pages from the top without changing the original upper time bound. |
| Identifier fallback | Prefer `gen_ai.conversation.id`; accept an exact `session.id` query only when a matching span-search result is itself classified as GenAI. Never union the namespaces. |

### Entry and availability

The Search results toolbar uses one **View** selector with these options:

- List
- Table
- Deep Dependency Graph
- GenAI Conversation

Conversation is available only when the query contains an exact filter for `gen_ai.conversation.id` or `session.id`, the backend executes it as a span search, trace-summary search advertises a stable, exhaustible paging contract, and a returned span confirms that key and value. A `gen_ai.conversation.id` match is sufficient. For the `session.id` fallback, at least one matching span-search result must itself pass Jaeger UI's GenAI span classifier; message content is not required. The client inspects one Conversation span-search page of at most 20 matches for that evidence, but it does not scan further pages or fetch full traces merely to decide whether the results-view option is valid.

A GenAI descendant that does not carry the searched `session.id` does not satisfy this availability gate. This conservative rule avoids treating Jaeger UI's own `session.id` telemetry, or another broad application session, as a GenAI conversation. It can produce a false negative when the current span-search page contains only non-GenAI matches; at least one returned GenAI span must carry the identifier to enable this fallback.

An arbitrary trace search or tag search that returns summaries does not enable the view. A per-result Conversation button is not shown because trace-summary rows do not contain the attributes needed to decide whether that action is valid.

On a backend without span search or stable, exhaustible trace-summary pagination, the existing Search views remain available and Conversation is omitted. A capped first summary response without a continuation token is not treated as exhaustive. Summary-only results remain in List or Table view because the UI cannot establish their grouping or choose their messages.

The Search form retains its query and can be expanded again, but collapses by default when Conversation is selected. Switching back to another results view restores the normal Search layout without running a different search.

### Identifier selection

`gen_ai.conversation.id` is the primary identifier. `session.id` is a fallback for frameworks that do not emit the GenAI attribute.

The exact query key selects the namespace. `gen_ai.conversation.id` is preferred when instrumentation provides both attributes. An exact `session.id` query is accepted only under the GenAI-evidence rule above. The view records the matched key and uses only that key for paging; it never silently unions equal values from the two namespaces.

An empty, malformed or non-string identifier does not create a conversation.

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
- a red status icon when the turn is a **Partial transcript**, with an accessible label and a tooltip explaining that additional messages remain in the trace;
- a loading state while its trace is being retrieved;
- a missing-content state when a successfully loaded trace has no message text; or
- a retryable load-error state when a qualifying trace cannot be retrieved.

Duration, service count, span count, errors and trace ID are not repeated beside every message. They remain available in the trace area after selection.

Clicking a turn selects it and highlights it in the chat. Clicking the selected turn again clears the selection. Selection is exclusive: at most one turn is selected.

#### Trace pane

The right pane uses the existing trace timeline. It begins at the top of the results area, occupies the full available viewport height, and scrolls independently of the chat. Selecting a turn does not move the top of the trace pane to the corresponding chat row.

With a selected turn, the pane shows only that turn's trace. With no selection, it shows the loaded turn traces as separate trace timelines in chronological order; they are not merged into a combined waterfall. The overview uses one duration scale based on the longest loaded trace so bar lengths remain comparable. Selecting a turn returns that trace to its own full-width duration scale.

The trace pane reuses the existing trace tree, timeline, span selection, GenAI filtering and detail UI. Conversation mode adds the surrounding layout and turn selection.

On narrow screens, the panes become two states rather than compressed columns: chat first, then the selected trace with a Back to conversation action.

### Turns and messages

Each distinct qualifying trace is one turn trace. Turns are ordered by the trace-summary `startTime` ascending, with trace ID as a stable tie-breaker. The projection of one trace does not depend on how many other traces are loaded.

An eligible message span is a GenAI span whose effective identifier equals the searched key and value. Its effective identifier is its own value when present, otherwise the value on its nearest identifier-bearing ancestor. A different value anywhere between the span and that ancestor excludes the span. This admits a child model span whose agent ancestor carries the identifier without crossing into a nested conversation with a different identifier. Resolving eligibility requires the full trace.

Message selection is deterministic for each trace:

1. Prefer the shallowest eligible span containing both usable input and output messages. Break ties by start time and then span ID.
2. If none contains both, do not synthesize an exchange from separate spans. Select the earliest eligible span containing usable input and the latest eligible span containing usable output, using span ID as the tie-breaker, and present their content as **Unpaired input** and **Unpaired output**. Retain each source span ID independently. Either source may be absent.
3. For a combined-message source, show the last readable user message from its input and the last readable assistant message from its output. If roles are absent, use the last readable input and output items.
4. For an unpaired source, show its last readable item under the corresponding unpaired label. This state is always a **Partial transcript** and does not imply that the two sources belong to one exchange.

The normal projection contains at most one representative user/assistant exchange per turn trace, not a reconstruction of every nested model call. The turn is also partial when the projection omits any additional readable user or assistant message, or any readable roleless input or output item, whether it is on a selected source or another eligible span. A partial turn shows a red status icon beside its ordinal. Its tooltip reads: **Partial transcript: this trace contains messages that Jaeger cannot reliably assign to a single turn. Inspect its spans for full context.** Nested exchanges and other ambiguous message sources remain visible in the existing trace details.

The view does not merge all eligible spans, infer additional turns from recorded history or deduplicate by content. Repeated text may be intentional, message arrays may repeat prior history, and sibling or descendant spans may represent nested model calls or retries. The same projection and partial-transcript rule apply when the conversation contains only one trace.

### Data flow

Conversation view uses three data sources with separate responsibilities:

1. **Span search** validates that the exact identifier filter is supported and returns qualifying span attributes. It is also the `session.id` GenAI-evidence gate. The availability request is capped at 20 matching spans. These results decide availability; they are not the paged turn list.
2. **Trace-summary search** runs the same exact identifier filter and is the authoritative, paged list of candidate traces. Each usable summary supplies a trace ID, `minStartTimeUnixNano` and summary metadata. The client must expose the response's `nextPageToken` rather than applying a one-request hard cap. The backend capability and response contract must distinguish an exhausted result set from a capped response that cannot continue and must preserve a stable result snapshot across continuation tokens; otherwise Conversation is unavailable. A summary without a valid start time is not used in Conversation because it cannot be placed chronologically; the UI reports the result set as incomplete and never substitutes the matching span's start time.
3. **Trace retrieval** loads traces from the current summary page with bounded concurrency. The full trace supplies transcript candidates and the existing trace view. For `session.id`, it also validates that the trace contains an eligible GenAI span; non-GenAI traces from the broader session are omitted. One user action processes one Conversation summary page of at most 20 candidates, deduplicates its trace IDs, and loads no more traces than that page contains. It never uses the general Search limit or scans additional pages merely to fill a target number of qualifying turns.

For `gen_ai.conversation.id`, a qualifying summary remains visible when trace retrieval fails, but its chat row shows **Trace could not be loaded** with a Retry action. For `session.id`, a failed trace cannot pass the GenAI validation, so the page shows it as an unverified candidate load error rather than a conversation turn; Retry either inserts it chronologically after successful validation or discards it when it is not GenAI. Unverified candidates appear in a page-level load status outside the chat, so they are not presented as conversation content before validation.

Message parsing reuses the existing GenAI attribute parser, including the current and deprecated OpenTelemetry message representations. The parser must retain a validation result for every message value so the projection can distinguish malformed or unsupported shapes from valid text produced by generic stringification. Invalid values remain available as diagnostics in span details but do not count as readable conversation content. The conversation projection is a pure helper over parsed span attributes and validation results so that selection rules can be tested independently of React and network requests.

The implementation must add explicit backend-advertised span-search and stable trace-summary pagination capabilities to the existing capability blob. It must not probe by issuing requests expected to fail, infer stable pagination from a single response without a token, or assume `/api/v3/spans` is present solely because other v3 endpoints are available.

### Missing, redacted and external content

A successfully loaded trace remains a turn when its message content is absent. The chat shows **Message content was not recorded** and still allows the turn's trace to be selected. This state is reserved for a trace that was inspected successfully; transport, server and trace-response parsing failures use the retryable load-error state above.

Malformed or unsupported message values are omitted and may expose a diagnostic in span details; they are never rendered as markup. If no valid readable content remains, the turn uses the same missing-content state. Redacted content remains redacted.

An external content reference may be displayed as an unpreviewed reference when a recognized convention exists. Jaeger does not fetch the reference, forward credentials, or render remote content. Linking it requires the same safe-URL treatment as other user-provided links.

### Long conversations

Trace-summary search requests the most recent page first. The UI then sorts loaded turns into chronological display order and places **Load older turns** at the top of the chat.

Conversation is offered only when the backend can distinguish an exhausted result set from a capped response, return a continuation token when older summaries exist, and preserve a stable result snapshot across pages. The snapshot is established by the first response. Traces indexed after that response are outside the current snapshot and appear after the user refreshes or reruns the search. Exhaustion therefore means complete for that snapshot, not complete for all traces that may be indexed later. If the backend cannot guarantee this contract, the view is hidden rather than presenting a potentially skipped or capped result as complete.

Paging follows these rules:

- hold the original upper time bound fixed while loading older pages so new traces do not shift the window;
- follow the summary response's `nextPageToken` and merge pages by trace ID;
- use trace-summary start time and trace ID for deterministic ordering;
- keep the selected turn while older pages are added;
- process exactly one summary page per initial load or **Load older turns** action, capped at 20 candidates and therefore at 20 full-trace requests, with bounded concurrency;
- for `session.id`, omit non-GenAI candidates; a page may therefore add fewer qualifying turns than its summary count, including none;
- stop normally when the summary response has no next-page token;
- treat a repeated nonempty token as a paging protocol error: retain the loaded turns, mark the result incomplete, replace **Load older turns** with an error state, and offer an action that restarts the conversation search from its first page;
- while a valid unseen next-page token remains, keep **Load older turns** available even when the last processed page added no qualifying turns;
- state that only loaded turns are shown when total conversation length is unknown.

Every displayed turn comes from a summary and therefore has its ordering timestamp before its full trace is loaded. Full traces are fetched only for the bounded set of summaries in loaded pages; loading older turns is an explicit user action.

### URL and state

The Search query, time range, service constraint and results-view choice are deep-linkable URL state. The selected trace ID, conversation width, collapsed state and scroll positions are local presentation state. Selecting or clearing a turn does not add a browser-history entry.

Browser Back, Forward and reload restore the Search query and results view, then show the newest loaded page with no selected turn. A URL that requests Conversation on an unsupported backend falls back to the default results view and explains that span search and stable trace-summary pagination are required.

### Accessibility and privacy

- Turns are keyboard-selectable and expose selected state.
- Pane resizing has keyboard support and an accessible label.
- Collapsing the chat leaves a labelled control to restore it.
- Message roles are conveyed as text, not color alone.
- Partial transcripts use a status icon, tooltip text and an accessible label rather than color alone.
- Message text is rendered as text and bounded to prevent unbounded layout or memory use.
- The UI does not imply that missing message content is an error; OpenTelemetry instrumentation may omit it by design.

## Alternatives Considered

### Dedicated conversation page

Rejected. A conversation is a view over Search results, and moving to another page loses the Search context. Keeping it in Search also lets the trace open beside the chat.

### Conversation button on each trace-summary row

Rejected. Trace summaries contain no span attributes, so the UI cannot determine whether the row has a conversation identifier. Only span-search results provide sufficient information.

### Transcript-only page with links to trace pages

Rejected. It makes reading easy but preserves the context switching that the feature is intended to remove.

### Chat rows vertically aligned with their traces

Rejected. A long trace would stretch one chat row, a long chat would move the trace below the viewport, and the two panes could not scroll independently. The chat identifies the turn; the full-height trace pane inspects it.

### Always-visible trace metadata in the chat

Rejected. It makes the transcript harder to scan and duplicates information already present in the trace view.

### Trace-summary fallback

Rejected as a Conversation view. Summaries could display a list of traces returned by a tag query, but they cannot establish the identifier from result data or supply messages. Existing List and Table views already cover that state without calling it a conversation.

### Automatically fill a `session.id` page

Rejected. A broad session could require fetching thousands of non-GenAI traces before finding enough qualifying turns. Each explicit paging action processes one capped summary page instead.

### Deep-link the selected turn

Deferred. Restoring a turn on an arbitrary older page would require an unbounded page scan or a second turn-retrieval contract. The Search query and Conversation view remain shareable, turn selection is local, and the selected trace can still be shared through Jaeger's existing trace URL.

### Union `gen_ai.conversation.id` and `session.id`

Rejected. Equal values under different keys do not prove the same grouping and could join unrelated traces.

## Limitations

- Conversation cannot be offered from trace summaries alone. Deployments without span search or stable, exhaustible trace-summary pagination continue to use the existing result views.
- `session.id` can represent a scope broader than one conversation. The span-search availability gate requires the identifier on a returned GenAI span, and loaded traces are validated before display. The bounded availability check can hide Conversation when qualifying evidence exists only on a later span-search page. After another matching GenAI span enables the view, trace-level ancestry may still validate a GenAI child whose nearest identifier-bearing ancestor carries the same `session.id`.
- Message capture is optional and may be disabled or redacted. Such a conversation can contain turns with no readable transcript.
- A child GenAI span may inherit the identifier from its nearest identifier-bearing ancestor. Messages outside that subtree, or below a conflicting identifier, remain available only in the trace view.
- Conversation length may be unknown until paging reaches exhaustion. The UI reports the loaded window rather than an unverified total.
- Stable paging defines a result snapshot at the first response. Traces indexed later require a refresh or new search and are not silently included partway through the current snapshot.
- The unselected overview may require several full traces. It needs lazy loading and bounded concurrency, and is not intended to load an entire unbounded conversation eagerly.
- A trace with many recorded message pairs does not reveal a framework-independent causal pairing. The representative-span rule intentionally omits nested model exchanges rather than present them as turns and labels the result as a partial transcript.

## Validation Plan

The implementation should cover these cases with focused unit and component tests:

- a qualifying span-search result enables Conversation while summary-only results do not;
- Conversation remains unavailable when the backend cannot distinguish exhausted trace summaries from a capped response without a continuation token;
- the primary and fallback identifiers remain separate namespaces, and `session.id` without GenAI evidence is rejected after inspecting no more than 20 matching spans;
- message selection is deterministic for combined, split, repeated, missing and malformed content;
- separate input-only and output-only spans are shown as unpaired content rather than a synthesized exchange;
- omitted readable roleless input or output items trigger the partial-transcript state;
- a child GenAI span inherits the nearest matching identifier, while a conflicting subtree is excluded;
- one trace with several message exchanges stays one turn, shows its representative exchange and is labelled as a partial transcript;
- summary pages follow `nextPageToken`, require a valid summary start time, deduplicate by trace ID and are inserted chronologically without losing the selected turn;
- summary paging preserves one stable result snapshot, and a repeated token produces an incomplete paging-error state instead of another **Load older turns** action;
- each paging action processes one bounded summary page, and a `session.id` page may produce no turns without consuming the next page automatically;
- trace retrieval failures show a retryable load error, retry only that trace, and are never reported as unrecorded message content;
- selecting a turn filters the trace pane and selecting it again restores the loaded overview;
- the chat and trace panes scroll independently, and the trace pane remains full-height regardless of which turn is selected;
- the collapsed conversation pane remains discoverable and keyboard operable; and
- URL restoration preserves the Search query and results view and deliberately clears local turn selection.

Large fixtures should include uneven traces, such as one turn with tens of spans beside turns with one or two, to exercise timeline sizing, lazy loading and independent scrolling.

## Implementation Plan

Each milestone is an independently reviewable PR and updates its status here after merge.

| Status | Milestone | Scope | User-visible result |
| --- | --- | --- | --- |
| Planned | 1. Search and projection foundation | Confirm and model span-search and stable trace-summary pagination capabilities; add the validated span-search client and hook; expose trace-summary pagination tokens; add pure identifier, ancestry, grouping, representative-message and fixed-window paging helpers. | None. The data contracts and projection are testable before UI work. |
| Planned | 2. Results view selector | Replace the separate List, Table and Deep Dependency Graph controls with one view selector; expose Conversation only for qualifying backend capabilities and span-search data; preserve the query and collapse the Search form. | Conversation becomes a valid Search results view. |
| Planned | 3. Conversation layout | Add the resizable, collapsible and independently scrollable chat; place the existing trace view in a full-height independent pane; add exclusive local turn selection and Search-view URL restoration. | A user can read the chat and inspect any turn without leaving Search. |
| Planned | 4. Overview, paging and states | Add the loaded-trace overview, bounded lazy trace loading, one-summary-page-per-action paging, load-error retry, missing-content states, narrow-screen behavior and accessibility work. | Long, incomplete and uneven conversations have defined behavior. |

## References

- [Issue #4936: Design a conversation view for GenAI traces](https://github.com/jaegertracing/jaeger-ui/issues/4936)
- [PR #4836](https://github.com/jaegertracing/jaeger-ui/pull/4836), an earlier closed implementation attempt; it is prior art, not an approved design
- [jaegertracing/jaeger#8541: Group multi-turn GenAI agent traces](https://github.com/jaegertracing/jaeger/issues/8541)
- [OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
