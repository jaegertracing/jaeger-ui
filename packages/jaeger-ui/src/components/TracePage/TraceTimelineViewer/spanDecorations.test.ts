// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IconType } from 'react-icons';
import { PiFunctionDuotone } from 'react-icons/pi';

import { makeAttributes } from '../../../model/attributes';
import { SpanKind } from '../../../types/otel';
import type { AttributeValue, IOtelSpan } from '../../../types/otel';
import { GEN_AI_KIND_META, getSpanDecorationIcon, getSpanPillsForSpan } from './spanDecorations';
import { ClientSpanIcon, ConsumerSpanIcon, ProducerSpanIcon, ServerSpanIcon } from './SpanKindIcons';

function makeSpan(attributes: ReadonlyArray<{ key: string; value: AttributeValue }>): IOtelSpan {
  return {
    spanID: 's1',
    attributes: makeAttributes(attributes),
    resource: { serviceName: 'svc', attributes: makeAttributes() },
    name: 'op',
    startTime: 0,
    endTime: 1,
    duration: 1,
    childSpans: [],
    links: [],
    inboundLinks: [],
    events: [],
    status: { code: 0 },
    kind: 0,
  } as unknown as IOtelSpan;
}

describe('getSpanDecorationIcon', () => {
  it.each([
    ['db.system', 'Database span'],
    ['http.method', 'HTTP span'],
    ['messaging.system', 'Messaging span'],
    ['rpc.system', 'RPC span'],
  ])('returns a labeled namespace icon for a %s attribute when the span is not GenAI', (key, label) => {
    const attributes = makeAttributes([{ key, value: 'value' }]);
    expect(getSpanDecorationIcon({ attributes })).toEqual({ icon: expect.any(Function), label });
  });

  it('resolves db over http when both namespaces are present', () => {
    const dbOnly = getSpanDecorationIcon({
      attributes: makeAttributes([{ key: 'db.system', value: 'mysql' }]),
    });
    const both = getSpanDecorationIcon({
      attributes: makeAttributes([
        { key: 'db.system', value: 'mysql' },
        { key: 'http.method', value: 'GET' },
      ]),
    });
    expect(both?.icon).toBe(dbOnly?.icon);
  });

  it('prefers GenAI kind over namespace icons when both would match (#4217)', () => {
    const attributes = makeAttributes([
      { key: 'gen_ai.operation.name', value: 'chat' },
      { key: 'http.request.method', value: 'POST' },
    ]);
    const decoration = getSpanDecorationIcon({ attributes, genAIKind: 'LLM_CALL' });
    expect(decoration).toEqual({
      icon: GEN_AI_KIND_META.LLM_CALL.icon,
      label: 'LLM call',
    });
  });

  const kindIcons: [SpanKind, IconType, string][] = [
    [SpanKind.INTERNAL, PiFunctionDuotone, 'Internal span'],
    [SpanKind.SERVER, ServerSpanIcon, 'Server span'],
    [SpanKind.CLIENT, ClientSpanIcon, 'Client span'],
    [SpanKind.PRODUCER, ProducerSpanIcon, 'Producer span'],
    [SpanKind.CONSUMER, ConsumerSpanIcon, 'Consumer span'],
  ];

  it.each(kindIcons)(
    'returns the kind icon for a %s span with no GenAI kind and no namespace match',
    (kind, icon, label) => {
      const kindIcon = getSpanDecorationIcon({ attributes: makeAttributes([]), kind });
      expect(kindIcon?.icon).toBe(icon);
      expect(kindIcon?.label).toBe(label);
    }
  );

  it('returns null for an UNSPECIFIED span with no GenAI kind and no namespace match', () => {
    expect(getSpanDecorationIcon({ attributes: makeAttributes([]), kind: SpanKind.UNSPECIFIED })).toBeNull();
  });

  it.each(kindIcons)('prefers a namespace icon and a GenAI kind over the %s span icon', kind => {
    const attributes = makeAttributes([{ key: 'db.system', value: 'mysql' }]);
    expect(getSpanDecorationIcon({ attributes, kind })?.label).toBe('Database span');
    expect(getSpanDecorationIcon({ genAIKind: 'AGENT', kind })?.label).toBe('AI Agent');
  });

  it('returns null when there is neither GenAI kind nor a namespace match', () => {
    expect(getSpanDecorationIcon({ attributes: makeAttributes([]) })).toBeNull();
  });

  it('returns null when the span has no attributes', () => {
    expect(getSpanDecorationIcon({})).toBeNull();
  });

  it('ignores attribute keys without a namespace', () => {
    expect(getSpanDecorationIcon({ attributes: makeAttributes([{ key: 'http', value: 'GET' }]) })).toBeNull();
  });

  it('does not treat gen_ai attributes as a namespace icon (kind axis only)', () => {
    expect(
      getSpanDecorationIcon({ attributes: makeAttributes([{ key: 'gen_ai.system', value: 'openai' }]) })
    ).toBeNull();
  });
});

describe('getSpanPillsForSpan', () => {
  it('marks a 5xx http status as an error pill', () => {
    expect(getSpanPillsForSpan(makeSpan([{ key: 'http.status_code', value: '503' }]))).toEqual([
      {
        label: 'http.status_code',
        attrKey: 'http.status_code',
        attrMatchText: '503',
        value: '503',
        isError: true,
      },
    ]);
  });

  it('emits both http pills in registry order', () => {
    expect(
      getSpanPillsForSpan(
        makeSpan([
          { key: 'http.method', value: 'GET' },
          { key: 'http.status_code', value: '200' },
        ])
      )
    ).toEqual([
      { label: 'http.status_code', attrKey: 'http.status_code', attrMatchText: '200', value: '200' },
      { label: 'http.method', attrKey: 'http.method', attrMatchText: 'GET', value: 'GET' },
    ]);
  });

  it('shows an attribute value that cannot be serialized as [unserializable]', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(
      getSpanPillsForSpan(makeSpan([{ key: 'db.system', value: circular as unknown as AttributeValue }]))
    ).toEqual([
      {
        label: 'db.system',
        attrKey: 'db.system',
        attrMatchText: '[object Object]',
        value: '[unserializable]',
      },
    ]);
  });

  it('emits db.system ahead of http pills when both namespaces are present', () => {
    expect(
      getSpanPillsForSpan(
        makeSpan([
          { key: 'http.method', value: 'GET' },
          { key: 'http.status_code', value: '200' },
          { key: 'db.system', value: 'mysql' },
        ])
      )
    ).toEqual([
      { label: 'db.system', attrKey: 'db.system', attrMatchText: 'mysql', value: 'mysql' },
      { label: 'http.status_code', attrKey: 'http.status_code', attrMatchText: '200', value: '200' },
      { label: 'http.method', attrKey: 'http.method', attrMatchText: 'GET', value: 'GET' },
    ]);
  });
});
