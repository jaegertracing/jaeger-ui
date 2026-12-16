// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest';

const mockAnalytics = vi.hoisted(() => ({ enabled: true }));

vi.mock('../../../utils/tracking', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/tracking')>()),
  // The adapter reads the web-analytics gate at call time through this getter.
  get isWaEnabled() {
    return mockAnalytics.enabled;
  },
  trackEvent: vi.fn(),
}));

import { setDetailPanelMode, useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import { useSavedLayoutPrefsStore } from './store.layout';
import * as track from './store.track';
import { IEvent, IOtelSpan, IOtelTrace } from '../../../types/otel';
import { makeOtelSpan } from '../../../utils/test/makeOtelSpan';
import { trackEvent } from '../../../utils/tracking';

const noEntries = { entries: () => [] };
const logItem = { name: 'log', attributes: noEntries } as unknown as IEvent;

function makeSpan(spanID: string, depth: number, parentSpan?: IOtelSpan, extra: Partial<IOtelSpan> = {}) {
  return makeOtelSpan({ spanID, name: spanID, depth, parentSpan, ...extra });
}

const root = makeSpan('root', 0, undefined, { hasChildren: true });
const parent = makeSpan('parent', 1, root, { hasChildren: true });
const child = makeSpan('child', 2, parent, { events: [logItem] });
const sibling = makeSpan('sibling', 1, root);
const spans = [root, parent, child, sibling] as unknown as IOtelSpan[];
const trace = {
  traceID: 'trace-1',
  spans,
  spanMap: new Map(spans.map(span => [span.spanID, span])),
} as unknown as IOtelTrace;

const timeline = () => useTraceTimelineStore.getState();
const layout = () => useDisplayedLayoutStore.getState();

type TInteraction = {
  // The adapter call the component makes; omitted where the interaction is not reported.
  track?: () => void;
  // The Zustand update the component makes after the adapter call; omitted where it makes none.
  apply?: () => void;
};

const interactions: TInteraction[] = [
  { apply: () => timeline().setTrace(trace) },
  {
    track: () => track.trackChildrenToggle('parent'),
    apply: () => timeline().childrenToggle('parent'),
  },
  {
    track: () => track.trackChildrenToggle('parent'),
    apply: () => timeline().childrenToggle('parent'),
  },
  {
    track: track.trackCollapseAll,
    apply: () => timeline().collapseAll(spans),
  },
  {
    track: track.trackExpandOne,
    apply: () => timeline().expandOne(spans),
  },
  {
    track: track.trackCollapseOne,
    apply: () => timeline().collapseOne(spans),
  },
  { track: track.trackExpandAll, apply: () => timeline().expandAll() },
  // The adapter reports nothing without an open detail; the store creates the detail entry.
  {
    track: () => track.trackDetailTagsToggle('child'),
    apply: () => timeline().detailTagsToggle('child'),
  },
  {
    track: () => track.trackDetailToggle('child'),
    apply: () => timeline().detailToggle('child'),
  },
  {
    track: () => track.trackDetailTagsToggle('child'),
    apply: () => timeline().detailTagsToggle('child'),
  },
  {
    track: () => track.trackDetailTagsToggle('child'),
    apply: () => timeline().detailTagsToggle('child'),
  },
  {
    track: () => track.trackDetailProcessToggle('child'),
    apply: () => timeline().detailProcessToggle('child'),
  },
  // The span detail keeps its active tab itself, so the choice of a tab has no store action.
  { track: track.trackDetailLogsOpen },
  { track: track.trackDetailReferencesOpen },
  {
    track: () => track.trackDetailLogItemToggle('child', logItem),
    apply: () => timeline().detailLogItemToggle('child', logItem),
  },
  {
    track: () => track.trackDetailLogItemToggle('child', logItem),
    apply: () => timeline().detailLogItemToggle('child', logItem),
  },
  { apply: () => timeline().detailWarningsToggle('child') },
  {
    apply: () => timeline().focusUiFindMatches(trace, 'sibling'),
  },
  {
    track: () => track.trackDetailToggle('child'),
    apply: () => timeline().detailToggle('child'),
  },
  {
    track: () => track.trackTimelineBarsVisible(false),
    apply: () => layout().setTimelineBarsVisible(false),
  },
  {
    track: () => track.trackColumnWidth(0.3),
    apply: () => layout().setSpanNameColumnWidth(0.3),
  },
  {
    track: () => track.trackDetailPanelMode('sidepanel'),
    apply: () => setDetailPanelMode('sidepanel'),
  },
  {
    track: () => track.trackDetailToggle('parent'),
    apply: () => timeline().detailToggle('parent'),
  },
  {
    track: () => track.trackDetailTagsToggle('parent'),
    apply: () => timeline().detailTagsToggle('parent'),
  },
  {
    track: () => track.trackColumnWidth(0.4),
    apply: () => layout().setSidePanelWidth(0.4),
  },
  {
    track: () => track.trackDetailToggle('parent'),
    apply: () => timeline().detailToggle('parent'),
  },
  {
    track: () => track.trackDetailPanelMode('inline'),
    apply: () => setDetailPanelMode('inline'),
  },
  {
    apply: () => timeline().clearShouldScrollToFirstUiFindMatch(),
  },
];

// Exact category strings are "public API" and tests should fail if they are changed.
// The Redux tracking middleware emitted these events for this session on main at 02beb5e4,
// before #4742 deleted it. The exceptions are the `logs` and `references` events, which report
// the choice of a tab of the span detail.
const expectedEvents = [
  ['jaeger/ux/trace/timeline/parent', 'close', 1],
  ['jaeger/ux/trace/timeline/parent', 'open', 1],
  ['jaeger/ux/trace/timeline/expand-collapse', 'collapse-all'],
  ['jaeger/ux/trace/timeline/expand-collapse', 'expand-one'],
  ['jaeger/ux/trace/timeline/expand-collapse', 'collapse-one'],
  ['jaeger/ux/trace/timeline/expand-collapse', 'expand-all'],
  ['jaeger/ux/trace/timeline/row', 'close'],
  ['jaeger/ux/trace/timeline/tags', 'close'],
  ['jaeger/ux/trace/timeline/process', 'open'],
  ['jaeger/ux/trace/timeline/logs', 'open'],
  ['jaeger/ux/trace/timeline/references', 'open'],
  ['jaeger/ux/trace/timeline/logs/item', 'open'],
  ['jaeger/ux/trace/timeline/logs/item', 'close'],
  ['jaeger/ux/trace/timeline/row', 'open'],
  ['jaeger/ux/trace/timeline/timeline-visible', 'false'],
  ['jaeger/ux/trace/timeline/column', 'resize', 300],
  ['jaeger/ux/trace/timeline/panel-mode', 'sidepanel'],
  ['jaeger/ux/trace/timeline/row', 'open'],
  ['jaeger/ux/trace/timeline/tags', 'close'],
  ['jaeger/ux/trace/timeline/column', 'resize', 400],
  ['jaeger/ux/trace/timeline/row', 'close'],
  ['jaeger/ux/trace/timeline/panel-mode', 'inline'],
];

function resetStores() {
  useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
  useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
  // The scripted session was recorded starting from the inline detail mode.
  useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
  useSavedLayoutPrefsStore.setState({}, true);
  localStorage.clear();
  vi.mocked(trackEvent).mockClear();
}

function runAdapter() {
  resetStores();
  interactions.forEach(({ track: trackInteraction, apply }) => {
    trackInteraction?.();
    apply?.();
  });
  return vi.mocked(trackEvent).mock.calls.slice();
}

describe('timeline analytics adapter', () => {
  it('reports showing the timeline', () => {
    resetStores();
    layout().setTimelineBarsVisible(false);
    track.trackTimelineBarsVisible(true);
    layout().setTimelineBarsVisible(true);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['jaeger/ux/trace/timeline/timeline-visible', 'true']]);
  });

  it('emits the events the Redux tracking middleware emitted for a scripted session', () => {
    expect(runAdapter()).toEqual(expectedEvents);
    // Covers every timeline category, not every tracker; several trackers share a category.
    const categories = Object.entries(track)
      .filter(([name]) => name.startsWith('CATEGORY_'))
      .map(([, category]) => category);
    expect(new Set(expectedEvents.map(([category]) => category))).toEqual(new Set(categories));
  });

  it('reports the toggle direction from the state before the store action runs', () => {
    resetStores();
    timeline().setTrace(trace);

    track.trackChildrenToggle('parent');
    timeline().childrenToggle('parent');
    track.trackChildrenToggle('parent');
    timeline().childrenToggle('parent');

    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      [track.CATEGORY_PARENT, 'close', 1],
      [track.CATEGORY_PARENT, 'open', 1],
    ]);
  });

  it('emits no parent event before a trace is loaded', () => {
    resetStores();
    track.trackChildrenToggle('parent');
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('emits no parent event for a span missing from the loaded trace', () => {
    resetStores();
    timeline().setTrace(trace);
    track.trackChildrenToggle('missing');
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('emits no subsection or log item event when the span has no open detail', () => {
    resetStores();
    timeline().setTrace(trace);
    track.trackDetailTagsToggle('child');
    track.trackDetailProcessToggle('child');
    track.trackDetailLogItemToggle('child', logItem);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  // A reporter whose isEnabled() returns false receives no timeline events.
  it('emits nothing when web analytics is disabled', () => {
    mockAnalytics.enabled = false;
    try {
      runAdapter();
      expect(trackEvent).not.toHaveBeenCalled();
    } finally {
      mockAnalytics.enabled = true;
    }
  });

  // Zustand `setTrace` does not refocus the uiFind matches on a same-ID reload, so a detail row the
  // user closed stays closed. The adapter reports what the user sees, as #4613 decided.
  it('reads the detail row from Zustand after a same-ID reload with uiFind', () => {
    resetStores();
    timeline().setTrace(trace, 'sibling');
    timeline().detailToggle('sibling');
    expect(timeline().detailStates.has('sibling')).toBe(false);

    const reloaded = { ...trace, spans: [...trace.spans] } as IOtelTrace;
    timeline().setTrace(reloaded, 'sibling');
    expect(timeline().detailStates.has('sibling')).toBe(false);

    vi.mocked(trackEvent).mockClear();
    track.trackDetailToggle('sibling');
    expect(trackEvent).toHaveBeenCalledWith(track.CATEGORY_ROW, 'open');
  });

  // A same-ID reload that adds a uiFind match leaves the parent collapsed in Zustand. The parent
  // toggle reports the collapsed state the user sees, so the next click is an open (#4613).
  it('reads the parent toggle from Zustand after a same-ID reload adds a uiFind match', () => {
    resetStores();
    timeline().setTrace(trace, 'late-match');
    expect(timeline().collapsedSpanIDs.has('parent')).toBe(true);

    const lateMatch = makeSpan('late', 2, parent, { name: 'late-match' });
    const reloaded = { ...trace, spans: [...trace.spans, lateMatch] } as unknown as IOtelTrace;
    timeline().setTrace(reloaded, 'late-match');
    expect(timeline().collapsedSpanIDs.has('parent')).toBe(true);

    vi.mocked(trackEvent).mockClear();
    track.trackChildrenToggle('parent');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([[track.CATEGORY_PARENT, 'open', 1]]);
  });
});
