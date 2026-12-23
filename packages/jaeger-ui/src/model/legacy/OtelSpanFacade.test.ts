// Copyright (c) 2025 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import OtelSpanFacade from './OtelSpanFacade';
import { evaluateSpanFilter, type ISpanFilter } from '../../components/TracePage/spanFilter';
import { Span, Process } from './types';
import { SpanKind, StatusCode } from '../../types/otel';

// A legacy trace file is not validated on upload, so a tag value can have a type that the
// legacy span type does not allow.
const NON_STRING_STATUS_CODE = ['ERROR'] as unknown as string;

describe('OtelSpanFacade', () => {
  const mockProcess: Process = {
    serviceName: 'test-service',
    tags: [{ key: 'res-tag', value: 'res-val' }],
  };

  const mockLegacySpan: Span = {
    traceID: 'trace-1',
    spanID: 'span-1',
    operationName: 'test-op',
    startTime: 1000,
    duration: 500,
    processID: 'p1',
    process: mockProcess,
    tags: [
      { key: 'span.kind', value: 'server' },
      { key: 'error', value: 'true' },
      { key: 'http.method', value: 'GET' },
      { key: 'otel.library.name', value: 'test-lib' },
    ],
    logs: [
      {
        timestamp: 1100,
        fields: [
          { key: 'event', value: 'test-event' },
          { key: 'foo', value: 'bar' },
        ],
      },
    ],
    references: [
      { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null },
      { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-1', span: null },
    ],
    isStartTimeRepaired: false,
    isServiceNameRepaired: false,
    depth: 1,
    hasChildren: true,
    relativeStartTime: 100,
    childSpans: [],
    warnings: [],
    subsidiarilyReferencedBy: [
      { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'sub-ref-1', span: null },
    ],
  };

  let facade: OtelSpanFacade;

  beforeEach(() => {
    facade = new OtelSpanFacade(mockLegacySpan);
  });

  it('maps basic identity fields', () => {
    expect(facade.traceID).toBe('trace-1');
    expect(facade.spanID).toBe('span-1');
    expect(facade.name).toBe('test-op');
  });

  it('maps parentSpanID from CHILD_OF reference', () => {
    expect(facade.parentSpanID).toBe('parent-1');
  });

  describe('parentSpanID calculation', () => {
    it('uses CHILD_OF reference with same traceID', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [{ refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-1');
    });

    it('ignores CHILD_OF reference with different traceID', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [{ refType: 'CHILD_OF', traceID: 'trace-2', spanID: 'parent-1', span: null }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBeUndefined();
    });

    it('uses earliest CHILD_OF reference when multiple exist with same traceID', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null },
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-2', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-1');
    });

    it('uses FOLLOWS_FROM reference with same traceID when no CHILD_OF exists', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [{ refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-1', span: null }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('link-1');
    });

    it('uses earliest FOLLOWS_FROM reference when multiple exist with same traceID and no CHILD_OF', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-1', span: null },
          { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-2', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('link-1');
    });

    it('prefers CHILD_OF with same traceID over FOLLOWS_FROM', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-1', span: null },
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-1');
    });

    it('returns undefined when no references have same traceID', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'CHILD_OF', traceID: 'trace-2', spanID: 'parent-1', span: null },
          { refType: 'FOLLOWS_FROM', traceID: 'trace-3', spanID: 'link-1', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBeUndefined();
    });

    it('returns undefined when no references exist', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBeUndefined();
    });

    it('ignores CHILD_OF with different traceID but uses FOLLOWS_FROM with same traceID', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'CHILD_OF', traceID: 'trace-2', spanID: 'parent-1', span: null },
          { refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'link-1', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('link-1');
    });
  });

  it('maps span kind from tags', () => {
    expect(facade.kind).toBe(SpanKind.SERVER);
  });

  it('maps an unrecognized span kind tag to UNSPECIFIED', () => {
    const span = { ...mockLegacySpan, tags: [{ key: 'span.kind', value: 'bogus' }] };
    expect(new OtelSpanFacade(span).kind).toBe(SpanKind.UNSPECIFIED);
  });

  it('keeps the client spans of a legacy trace, where span.kind is a tag and not an attribute', () => {
    const legacySpan = (spanID: string, kind: string) =>
      new OtelSpanFacade({
        traceID: 'trace-1',
        spanID,
        operationName: `op-${spanID}`,
        startTime: 0,
        duration: 1000,
        processID: 'p1',
        process: { serviceName: 'svc-a', tags: [] },
        tags: [{ key: 'span.kind', value: kind }],
        logs: [],
        references: [],
      } as unknown as Span);
    const legacySpans = [legacySpan('legacy-client', 'client'), legacySpan('legacy-server', 'server')];
    expect(legacySpans[0].attributes.has('span.kind')).toBe(false);
    const f: ISpanFilter = {
      clauses: [{ verb: 'keep', criterion: { shape: 'attr', text: 'span.kind:client' } }],
      treeMode: 'lift',
    };
    expect(evaluateSpanFilter(legacySpans, f).filteredOutSpanIDs).toEqual(new Set(['legacy-server']));
  });

  describe('genAIKind classification', () => {
    it('classifies a span with no gen_ai.* attributes as undefined', () => {
      expect(facade.genAIKind).toBeUndefined();
    });

    it('classifies a span with a known gen_ai.operation.name', () => {
      const span: Span = {
        ...mockLegacySpan,
        tags: [...mockLegacySpan.tags, { key: 'gen_ai.operation.name', value: 'chat' }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.genAIKind).toBe('LLM_CALL');
    });

    it('classifies a span with gen_ai.* attributes but no recognized operation.name as UNKNOWN_GENAI', () => {
      const span: Span = {
        ...mockLegacySpan,
        tags: [...mockLegacySpan.tags, { key: 'gen_ai.system', value: 'openai' }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.genAIKind).toBe('UNKNOWN_GENAI');
    });
  });

  it('maps timing fields', () => {
    expect(facade.startTime).toBe(1000);
    expect(facade.endTime).toBe(1500);
    expect(facade.duration).toBe(500);
  });

  it('gives the start time plus the duration as the end time in nanoseconds', () => {
    expect(facade.endTimeUnixNano).toBe(1_500_000n);
  });

  it('gives 0n as the start time in nanoseconds of a span that is marked as repaired', () => {
    const span = new OtelSpanFacade({ ...mockLegacySpan, isStartTimeRepaired: true });
    expect(span.startTime).toBe(1000);
    expect(span.startTimeUnixNano).toBe(0n);
    expect(span.endTimeUnixNano).toBe(500_000n);
  });

  it('truncates a fractional time and counts a duration that is not a number as zero', () => {
    const span = new OtelSpanFacade({ ...mockLegacySpan, startTime: 1000.7, duration: NaN });
    expect(span.startTimeUnixNano).toBe(1_000_000n);
    expect(span.endTimeUnixNano).toBe(1_000_000n);
  });

  it.each([
    ['has no service name', { tags: [] }],
    ['has a service name that is not a string', { serviceName: 42, tags: [] }],
    ['is named unknown-service', { serviceName: 'unknown-service', tags: [] }],
  ])(
    'names the service unknown-service and marks the resource of a marked span whose process %s',
    (_, process) => {
      // A legacy trace file is not validated on upload, so a process can lack a field that the
      // Process type requires.
      const span = new OtelSpanFacade({
        ...mockLegacySpan,
        process: process as unknown as Process,
        isServiceNameRepaired: true,
      });
      expect(span.resource.serviceName).toBe('unknown-service');
      expect(span.resource.isServiceNameRepaired).toBe(true);
    }
  );

  it('leaves unmarked the resource of an unmarked span whose process is named unknown-service', () => {
    const span = new OtelSpanFacade({
      ...mockLegacySpan,
      process: { serviceName: 'unknown-service', tags: [] },
    });
    expect(span.resource.serviceName).toBe('unknown-service');
    expect(span.resource.isServiceNameRepaired).toBe(false);
  });

  it('maps attributes from tags', () => {
    expect(facade.attributes.entries()).toContainEqual({ key: 'http.method', value: 'GET' });
  });

  it('leaves the tags that it reads into span fields out of the attributes', () => {
    const tags = [
      { key: 'span.kind', value: 'client' },
      { key: 'otel.status_code', value: 'ERROR' },
      { key: 'otel.status_description', value: 'connection refused' },
      { key: 'otel.scope.name', value: 'library' },
      { key: 'otel.scope.version', value: '1.2.3' },
      { key: 'otel.library.name', value: 'library' },
      { key: 'otel.library.version', value: '1.2.3' },
      { key: 'w3c.tracestate', value: 'vendor=value' },
      { key: 'error', value: 'true' },
      { key: 'http.method', value: 'GET' },
    ];
    expect(new OtelSpanFacade({ ...mockLegacySpan, tags }).attributes.entries()).toEqual([
      { key: 'error', value: 'true' },
      { key: 'http.method', value: 'GET' },
    ]);
  });

  it.each(['error', 'Ok'])(
    'leaves the otel.status_code tag %s out of the attributes, because the status holds its value',
    value => {
      const tags = [
        { key: 'otel.status_code', value },
        { key: 'http.method', value: 'GET' },
      ];
      expect(new OtelSpanFacade({ ...mockLegacySpan, tags }).attributes.entries()).toEqual([
        { key: 'http.method', value: 'GET' },
      ]);
    }
  );

  it('keeps an otel.status_code tag that is not a string as an attribute of an error span', () => {
    const tags = [
      { key: 'error', value: 'true' },
      { key: 'otel.status_code', value: NON_STRING_STATUS_CODE },
    ];
    const span = new OtelSpanFacade({ ...mockLegacySpan, tags });
    expect(span.status.code).toBe(StatusCode.ERROR);
    expect(span.attributes.entries()).toEqual(tags);
  });

  it.each([
    { tag: { key: 'span.kind', value: 'bogus' }, otherTags: [] },
    { tag: { key: 'span.kind', value: 'unspecified' }, otherTags: [] },
    { tag: { key: 'otel.status_code', value: 'failed' }, otherTags: [] },
    { tag: { key: 'otel.status_code', value: 'UNSET' }, otherTags: [] },
    { tag: { key: 'otel.status_code', value: NON_STRING_STATUS_CODE }, otherTags: [] },
    { tag: { key: 'otel.status_description', value: '' }, otherTags: [] },
    { tag: { key: 'otel.scope.name', value: 'unknown' }, otherTags: [] },
    { tag: { key: 'otel.library.name', value: 'unknown' }, otherTags: [] },
    { tag: { key: 'otel.library.version', value: '' }, otherTags: [] },
    {
      tag: { key: 'otel.library.name', value: 'older-library' },
      otherTags: [{ key: 'otel.scope.name', value: 'library' }],
    },
  ])('keeps the tag $tag as an attribute, because no field holds its value', ({ tag, otherTags }) => {
    const span = new OtelSpanFacade({ ...mockLegacySpan, tags: [...otherTags, tag] });
    expect(span.attributes.entries()).toEqual([tag]);
  });

  it('maps events from logs', () => {
    expect(facade.events).toHaveLength(1);
    expect(facade.events[0].timestamp).toBe(1100);
    expect(facade.events[0].name).toBe('test-event');
    expect(facade.events[0].attributes.entries()).toEqual([
      { key: 'event', value: 'test-event' },
      { key: 'foo', value: 'bar' },
    ]);
  });

  describe('links calculation', () => {
    it('excludes parentSpanID reference from links', () => {
      // The mockLegacySpan has a CHILD_OF reference to 'parent-1' which is identified as parent
      expect(facade.parentSpanID).toBe('parent-1');
      expect(facade.links.find(l => l.spanID === 'parent-1')).toBeUndefined();
    });

    it('includes other CHILD_OF references (different traceID) in links', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null },
          { refType: 'CHILD_OF', traceID: 'trace-2', spanID: 'other-parent', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-1');
      const link = spanFacade.links.find(l => l.spanID === 'other-parent');
      expect(link).toBeDefined();
      expect(link?.traceID).toBe('trace-2');
    });

    it('includes secondary CHILD_OF references (same traceID) in links', () => {
      // First CHILD_OF is parent, subsequent ones should be links
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'parent-1', span: null },
          { refType: 'CHILD_OF', traceID: 'trace-1', spanID: 'secondary-parent', span: null },
        ],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-1');
      const link = spanFacade.links.find(l => l.spanID === 'secondary-parent');
      expect(link).toBeDefined();
      expect(link?.traceID).toBe('trace-1');
    });

    it('includes FOLLOWS_FROM references in links', () => {
      // mockLegacySpan already has a FOLLOWS_FROM reference to 'link-1'
      const link = facade.links.find(l => l.spanID === 'link-1');
      expect(link).toBeDefined();
      expect(link?.traceID).toBe('trace-1');
    });

    it('consumes the FOLLOWS_FROM reference selected as the parent', () => {
      const span: Span = {
        ...mockLegacySpan,
        traceID: 'trace-1',
        references: [{ refType: 'FOLLOWS_FROM', traceID: 'trace-1', spanID: 'parent-link', span: null }],
      };
      const spanFacade = new OtelSpanFacade(span);
      expect(spanFacade.parentSpanID).toBe('parent-link');
      expect(spanFacade.links.find(l => l.spanID === 'parent-link')).toBeUndefined();
    });
  });

  it('maps status from error tag', () => {
    expect(facade.status.code).toBe(StatusCode.ERROR);
  });

  it.each([
    { tags: [{ key: 'otel.status_code', value: 'ERROR' }], expected: { code: StatusCode.ERROR } },
    { tags: [{ key: 'otel.status_code', value: 'OK' }], expected: { code: StatusCode.OK } },
    { tags: [{ key: 'otel.status_code', value: 'error' }], expected: { code: StatusCode.ERROR } },
    { tags: [{ key: 'otel.status_code', value: 'Ok' }], expected: { code: StatusCode.OK } },
    { tags: [{ key: 'otel.status_code', value: 'failed' }], expected: { code: StatusCode.UNSET } },
    {
      tags: [{ key: 'otel.status_code', value: NON_STRING_STATUS_CODE }],
      expected: { code: StatusCode.UNSET },
    },
    { tags: [{ key: 'http.method', value: 'GET' }], expected: { code: StatusCode.UNSET } },
    {
      tags: [
        { key: 'otel.status_code', value: 'ERROR' },
        { key: 'otel.status_description', value: 'connection refused' },
      ],
      expected: { code: StatusCode.ERROR, message: 'connection refused' },
    },
    {
      tags: [{ key: 'otel.status_description', value: 'deadline exceeded' }],
      expected: { code: StatusCode.UNSET, message: 'deadline exceeded' },
    },
    {
      tags: [
        { key: 'error', value: 'true' },
        { key: 'otel.status_code', value: 'OK' },
      ],
      expected: { code: StatusCode.ERROR },
    },
  ])('maps status $expected from the otel.status_* tags', ({ tags, expected }) => {
    const status = new OtelSpanFacade({ ...mockLegacySpan, tags }).status;
    expect(status.code).toBe(expected.code);
    expect(status.message).toBe(expected.message);
  });

  it('reads a repeated field tag from its first occurrence', () => {
    const span = new OtelSpanFacade({
      ...mockLegacySpan,
      tags: [
        { key: 'span.kind', value: 'server' },
        { key: 'otel.status_code', value: 'OK' },
        { key: 'span.kind', value: 'client' },
        { key: 'otel.status_code', value: 'ERROR' },
      ],
    });
    expect(span.kind).toBe(SpanKind.SERVER);
    expect(span.status.code).toBe(StatusCode.OK);
  });

  it('reads a repeated field tag from its first occurrence when that value is falsy', () => {
    const span = new OtelSpanFacade({
      ...mockLegacySpan,
      tags: [
        { key: 'span.kind', value: '' },
        { key: 'error', value: '' },
        { key: 'span.kind', value: 'client' },
        { key: 'error', value: 'true' },
      ],
    });
    expect(span.kind).toBe(SpanKind.UNSPECIFIED);
    expect(span.status.code).toBe(StatusCode.UNSET);
  });

  it('maps the trace state from the w3c.tracestate tag', () => {
    const tags = [{ key: 'w3c.tracestate', value: 'vendor=value' }];
    expect(new OtelSpanFacade({ ...mockLegacySpan, tags }).traceState).toBe('vendor=value');
    expect(facade.traceState).toBeUndefined();
    const emptyTags = [{ key: 'w3c.tracestate', value: '' }];
    expect(new OtelSpanFacade({ ...mockLegacySpan, tags: emptyTags }).traceState).toBeUndefined();
  });

  it('maps resource from process', () => {
    expect(facade.resource.serviceName).toBe('test-service');
    expect(facade.resource.attributes.entries()).toContainEqual({ key: 'res-tag', value: 'res-val' });
  });

  it('maps instrumentation scope from tags', () => {
    expect(facade.instrumentationScope.name).toBe('test-lib');
  });

  it('prefers the otel.scope.* tags over the otel.library.* tags', () => {
    const tags = [
      { key: 'otel.library.name', value: 'old-name' },
      { key: 'otel.library.version', value: '0.1.0' },
      { key: 'otel.scope.name', value: 'new-name' },
      { key: 'otel.scope.version', value: '0.2.0' },
    ];
    const scope = new OtelSpanFacade({ ...mockLegacySpan, tags }).instrumentationScope;
    expect(scope).toEqual({ name: 'new-name', version: '0.2.0' });
  });

  it('falls back to an otel.library.* tag for each scope field on its own', () => {
    const tags = [
      { key: 'otel.scope.name', value: 'new-name' },
      { key: 'otel.library.name', value: 'old-name' },
      { key: 'otel.library.version', value: '0.1.0' },
    ];
    const scope = new OtelSpanFacade({ ...mockLegacySpan, tags }).instrumentationScope;
    expect(scope).toEqual({ name: 'new-name', version: '0.1.0' });
  });

  it('maps UI-specific fields', () => {
    expect(facade.depth).toBe(1);
    expect(facade.hasChildren).toBe(false);
    expect(facade.childSpans).toEqual([]);
    expect(facade.relativeStartTime).toBe(100);
    expect(facade.inboundLinks[0].spanID).toBe('sub-ref-1');
  });

  describe('handling missing or undefined fields in legacy span', () => {
    it('gracefully handles missing tags, references, logs, and subsidiarilyReferencedBy', () => {
      const minimalSpan = {
        traceID: 'trace-minimal',
        spanID: 'span-minimal',
        operationName: 'minimal-op',
        startTime: 1000,
        duration: 500,
        processID: 'p1',
        depth: 0,
        relativeStartTime: 0,
        process: { serviceName: 'min-svc', tags: [] },
      } as unknown as Span;

      const spanFacade = new OtelSpanFacade(minimalSpan);
      expect(spanFacade.traceID).toBe('trace-minimal');
      expect(spanFacade.parentSpanID).toBeUndefined();
      expect(spanFacade.events).toEqual([]);
      expect(spanFacade.links).toEqual([]);
      expect(spanFacade.inboundLinks).toEqual([]);
      expect(spanFacade.status.code).toBe(StatusCode.UNSET);
      expect(spanFacade.instrumentationScope.name).toBe('unknown');
    });
  });
});
