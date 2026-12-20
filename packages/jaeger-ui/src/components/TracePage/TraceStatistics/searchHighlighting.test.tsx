// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import TraceStatistics from './index';
import { specToTrace } from '../../../model/test/materializer-otlp';
import filterSpans from '../../../utils/filter-spans';
import type { IOtelTrace } from '../../../types/otel';

const HIGHLIGHT_RGB = 'rgb(255, 243, 215)';
const HIGHLIGHT_INLINE = 'rgb(255,243,215)';

function getRenderedRows(container: HTMLElement) {
  const rows = Array.from(container.querySelectorAll('.span-view-table tbody tr.ant-table-row'));
  return rows.map(tr => {
    const firstTd = tr.querySelector('td');
    const style = firstTd?.getAttribute('style') ?? '';
    return {
      name: firstTd?.textContent?.trim() ?? '',
      isChild: tr.classList.contains('ant-table-row-level-1'),
      highlighted: style.includes(HIGHLIGHT_RGB) || style.includes(HIGHLIGHT_INLINE),
    };
  });
}

function selectDropdownOption(container: HTMLElement, comboIndex: number, optionTitle: string) {
  const combos = container.querySelectorAll('.TraceStatisticsHeader [role="combobox"]');
  fireEvent.mouseDown(combos[comboIndex]);
  const option = Array.from(
    document.querySelectorAll(
      `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${optionTitle}"]`
    )
  ).at(-1);
  if (!option) {
    throw new Error(`Missing select option "${optionTitle}" at combobox ${comboIndex}`);
  }
  fireEvent.click(option);
}

function renderWithSearch(trace: IOtelTrace, uiFind: string | undefined) {
  const findMatchesIDs = uiFind ? filterSpans(uiFind, trace.spans) : null;
  return render(
    <TraceStatistics trace={trace} uiFind={uiFind} findMatchesIDs={findMatchesIDs} useOtelTerms />
  );
}

afterEach(() => {
  cleanup();
});

describe('TraceStatistics search highlighting', () => {
  const hexCollisionTrace = specToTrace({
    traceID: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    serviceName: 'frontend',
    spans: [
      {
        spanID: '000000000000cafe',
        name: 'GET /checkout',
        kind: 'server',
        startTime: 1000,
        duration: 120,
        status: { code: 'error' },
        attributes: [{ key: 'http.response.status_code', value: 500 }],
      },
      {
        spanID: '000000000000abcd',
        parentSpanID: '000000000000cafe',
        serviceName: 'cafe',
        name: 'GET /menu',
        kind: 'server',
        startTime: 1010,
        duration: 80,
        status: { code: 'ok' },
        attributes: [{ key: 'http.response.status_code', value: 200 }],
      },
    ],
  });

  it('highlights matching service on attribute search and avoids hex spanID substring collision', () => {
    const { container } = renderWithSearch(hexCollisionTrace, 'http.response.status_code=500');
    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'frontend')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'cafe')?.highlighted).toBe(false);
  });

  it('does not collide with hex spanID substring on plain service search', () => {
    const { container } = renderWithSearch(hexCollisionTrace, 'frontend');
    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'frontend')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'cafe')?.highlighted).toBe(false);
  });

  it('highlights matching ordinary service names on attribute search', () => {
    const trace = specToTrace({
      traceID: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      serviceName: 'checkout-service',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'POST /orders',
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'error.type', value: 'timeout' }],
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'payment-service',
          name: 'POST /charge',
          startTime: 1010,
          duration: 40,
        },
        {
          spanID: '0000000000000003',
          parentSpanID: '0000000000000001',
          serviceName: 'inventory-service',
          name: 'GET /stock',
          startTime: 1055,
          duration: 30,
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'error.type=timeout');
    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'checkout-service')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'payment-service')?.highlighted).toBe(false);
    expect(rows.find(r => r.name === 'inventory-service')?.highlighted).toBe(false);
  });

  it('highlights only the matching operation within a multi-operation service', async () => {
    const trace = specToTrace({
      traceID: 'cccccccccccccccccccccccccccccccc',
      serviceName: 'order-service',
      spans: [
        { spanID: '0000000000000001', name: 'POST /cart', startTime: 1000, duration: 150 },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          name: 'validate-stock',
          startTime: 1010,
          duration: 30,
        },
        {
          spanID: '0000000000000003',
          parentSpanID: '0000000000000001',
          name: 'persist-order',
          startTime: 1050,
          duration: 60,
          attributes: [{ key: 'db.error', value: 'deadlock' }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'db.error=deadlock');
    selectDropdownOption(container, 1, 'Span Name');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'persist-order')).toBe(true);
    });

    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'order-service')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'persist-order')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'POST /cart')?.highlighted).toBe(false);
    expect(rows.find(r => r.name === 'validate-stock')?.highlighted).toBe(false);
  });

  it('does not highlight identical operation names under an unrelated service', async () => {
    const trace = specToTrace({
      traceID: 'dddddddddddddddddddddddddddddddd',
      serviceName: 'alpha-svc',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'process',
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'http.response.status_code', value: 503 }],
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'beta-svc',
          name: 'process',
          startTime: 1010,
          duration: 40,
          attributes: [{ key: 'http.response.status_code', value: 200 }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'http.response.status_code=503');
    selectDropdownOption(container, 1, 'Span Name');
    await waitFor(() => {
      expect(getRenderedRows(container).filter(r => r.name === 'process')).toHaveLength(2);
    });

    const rows = getRenderedRows(container);
    const alphaIdx = rows.findIndex(r => r.name === 'alpha-svc');
    const betaIdx = rows.findIndex(r => r.name === 'beta-svc');
    expect(rows[alphaIdx].highlighted).toBe(true);
    expect(rows[alphaIdx + 1]).toMatchObject({ name: 'process', isChild: true, highlighted: true });
    expect(rows[betaIdx].highlighted).toBe(false);
    expect(rows[betaIdx + 1]).toMatchObject({ name: 'process', isChild: true, highlighted: false });
  });

  it('highlights multiple matching spans across services', () => {
    const trace = specToTrace({
      traceID: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      serviceName: 'api-gateway',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'GET /pay',
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'retry.attempt', value: 3 }],
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'billing-svc',
          name: 'charge',
          startTime: 1010,
          duration: 50,
          attributes: [{ key: 'retry.attempt', value: 3 }],
        },
        {
          spanID: '0000000000000003',
          parentSpanID: '0000000000000001',
          serviceName: 'audit-svc',
          name: 'log',
          startTime: 1065,
          duration: 20,
          attributes: [{ key: 'retry.attempt', value: 0 }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'retry.attempt=3');
    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'api-gateway')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'billing-svc')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'audit-svc')?.highlighted).toBe(false);
  });

  it('highlights matching rows when grouped and sub-grouped by Span Kind', async () => {
    const trace = specToTrace({
      traceID: '11111111111111111111111111111111',
      serviceName: 'edge',
      spans: [
        { spanID: '0000000000000001', name: 'handle', kind: 'server', startTime: 1000, duration: 100 },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'client',
          name: 'fetch',
          kind: 'client',
          startTime: 1010,
          duration: 50,
          attributes: [{ key: 'err', value: 'yes' }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'err=yes');
    selectDropdownOption(container, 0, 'Span Kind');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'client')).toBe(true);
    });

    let rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'client')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'server')?.highlighted).toBe(false);

    selectDropdownOption(container, 1, 'Service Name');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.isChild)).toBe(true);
    });

    rows = getRenderedRows(container);
    const clientIdx = rows.findIndex(r => !r.isChild && r.name === 'client');
    const serverIdx = rows.findIndex(r => !r.isChild && r.name === 'server');
    expect(rows[clientIdx].highlighted).toBe(true);
    expect(rows[clientIdx + 1]).toMatchObject({ name: 'client', isChild: true, highlighted: true });
    expect(rows[serverIdx].highlighted).toBe(false);
    expect(rows[serverIdx + 1]).toMatchObject({ name: 'edge', isChild: true, highlighted: false });
  });

  it('highlights attribute grouping including missing attribute ("Without Attribute") rows', async () => {
    const trace = specToTrace({
      traceID: '22222222222222222222222222222222',
      serviceName: 'frontend',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'route',
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'db.system', value: 'postgres' }],
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'worker',
          name: 'bg-job',
          startTime: 1010,
          duration: 50,
          attributes: [{ key: 'failed', value: true }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'failed=true');
    selectDropdownOption(container, 0, 'db.system');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'Without Attribute: db.system')).toBe(true);
    });

    let rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'Without Attribute: db.system')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'postgres')?.highlighted).toBe(false);

    // Also test Service Name -> db.system detail "Without Attribute: db.system"
    selectDropdownOption(container, 0, 'Service Name');
    selectDropdownOption(container, 1, 'db.system');
    await waitFor(() => {
      expect(
        getRenderedRows(container).some(r => r.isChild && r.name === 'Without Attribute: db.system')
      ).toBe(true);
    });

    rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'worker')?.highlighted).toBe(true);
    expect(rows.find(r => r.isChild && r.name === 'Without Attribute: db.system')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'frontend')?.highlighted).toBe(false);
    expect(rows.find(r => r.isChild && r.name === 'postgres')?.highlighted).toBe(false);
  });

  it('prevents group identity collisions (substring names, separator chars, "none", and literal Without-prefix value)', async () => {
    const trace = specToTrace({
      traceID: '33333333333333333333333333333333',
      serviceName: 'alpha-svc',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'op',
          startTime: 1000,
          duration: 100,
          attributes: [
            { key: 'marker', value: 'hit' },
            { key: 'db.system', value: 'Without Attribute: db.system' },
          ],
        },
        { spanID: '0000000000000002', serviceName: 'svc', name: 'op', startTime: 1010, duration: 20 },
        {
          spanID: '0000000000000003',
          serviceName: 'a\tb\u000bc',
          name: 'op',
          startTime: 1020,
          duration: 20,
        },
        {
          spanID: '0000000000000004',
          serviceName: 'none',
          name: 'op',
          startTime: 1030,
          duration: 20,
        },
      ],
    });

    const { container, rerender } = renderWithSearch(trace, 'marker=hit');
    let rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'alpha-svc')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'svc')?.highlighted).toBe(false);
    expect(rows.find(r => r.name === 'none')?.highlighted).toBe(false);

    // Search specifically for service "none": only "none" should highlight, not alpha-svc / svc
    const noneMatches = filterSpans('none', trace.spans);
    rerender(<TraceStatistics trace={trace} uiFind="none" findMatchesIDs={noneMatches} useOtelTerms />);
    rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'none')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'alpha-svc')?.highlighted).toBe(false);
    expect(rows.find(r => r.name === 'svc')?.highlighted).toBe(false);

    // Group by db.system: literal "Without Attribute: db.system" (matched) vs real missing-attr row (unmatched)
    const hitMatches = filterSpans('marker=hit', trace.spans);
    rerender(<TraceStatistics trace={trace} uiFind="marker=hit" findMatchesIDs={hitMatches} useOtelTerms />);
    selectDropdownOption(container, 0, 'db.system');
    await waitFor(() => {
      expect(getRenderedRows(container).filter(r => r.name === 'Without Attribute: db.system')).toHaveLength(
        2
      );
    });
    rows = getRenderedRows(container);
    expect(rows.filter(r => r.highlighted)).toHaveLength(1);
    expect(rows.find(r => r.highlighted)?.name).toBe('Without Attribute: db.system');
  });

  it('handles empty, unmatched, and whitespace searches with zero highlights', () => {
    const emptyRes = renderWithSearch(hexCollisionTrace, undefined);
    expect(getRenderedRows(emptyRes.container).every(r => !r.highlighted)).toBe(true);
    emptyRes.unmount();

    const noMatchRes = renderWithSearch(hexCollisionTrace, 'nonexistent.attribute=xyz');
    expect(getRenderedRows(noMatchRes.container).every(r => !r.highlighted)).toBe(true);
    noMatchRes.unmount();

    const whitespaceRes = renderWithSearch(hexCollisionTrace, '   ');
    expect(getRenderedRows(whitespaceRes.container).every(r => !r.highlighted)).toBe(true);
  });

  it('supports case-insensitive, exclusion, and combined search expressions', () => {
    const trace = specToTrace({
      traceID: '44444444444444444444444444444444',
      serviceName: 'checkout',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'POST /checkout',
          status: { code: 'error' },
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'tagKeyA', value: 'sharedVal' }],
        },
        {
          spanID: '0000000000000002',
          serviceName: 'billing',
          name: 'POST /bill',
          startTime: 1010,
          duration: 50,
          attributes: [{ key: 'tagKeyB', value: 'sharedVal' }],
        },
      ],
    });

    const { container, rerender } = renderWithSearch(trace, 'CHECKOUT');
    expect(getRenderedRows(container).find(r => r.name === 'checkout')?.highlighted).toBe(true);
    expect(getRenderedRows(container).find(r => r.name === 'billing')?.highlighted).toBe(false);

    // Exclusion: sharedVal -tagKeyA matches only billing
    const exclMatches = filterSpans('sharedVal -tagKeyA', trace.spans);
    rerender(
      <TraceStatistics trace={trace} uiFind="sharedVal -tagKeyA" findMatchesIDs={exclMatches} useOtelTerms />
    );
    expect(getRenderedRows(container).find(r => r.name === 'billing')?.highlighted).toBe(true);
    expect(getRenderedRows(container).find(r => r.name === 'checkout')?.highlighted).toBe(false);

    // Combined: error=true billing matches both
    const comboMatches = filterSpans('error=true billing', trace.spans);
    rerender(
      <TraceStatistics trace={trace} uiFind="error=true billing" findMatchesIDs={comboMatches} useOtelTerms />
    );
    expect(getRenderedRows(container).find(r => r.name === 'checkout')?.highlighted).toBe(true);
    expect(getRenderedRows(container).find(r => r.name === 'billing')?.highlighted).toBe(true);
  });

  it('recalculates highlights when changing search, grouping, and loaded trace', async () => {
    const trace1 = hexCollisionTrace;
    const trace2 = specToTrace({
      traceID: '55555555555555555555555555555555',
      serviceName: 'payments',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'charge',
          startTime: 1000,
          duration: 100,
          attributes: [{ key: 'http.response.status_code', value: 200 }],
        },
      ],
    });

    const { container, rerender } = renderWithSearch(trace1, 'http.response.status_code=500');
    expect(getRenderedRows(container).find(r => r.name === 'frontend')?.highlighted).toBe(true);

    // Grouping change while search is active
    selectDropdownOption(container, 0, 'Span Name');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'GET /checkout')).toBe(true);
    });
    expect(getRenderedRows(container).find(r => r.name === 'GET /checkout')?.highlighted).toBe(true);
    expect(getRenderedRows(container).find(r => r.name === 'GET /menu')?.highlighted).toBe(false);

    // Switch trace while search is still active -> no stale highlights
    const matches2 = filterSpans('http.response.status_code=500', trace2.spans);
    rerender(
      <TraceStatistics
        trace={trace2}
        uiFind="http.response.status_code=500"
        findMatchesIDs={matches2}
        useOtelTerms
      />
    );
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'charge')).toBe(true);
    });
    expect(getRenderedRows(container).every(r => !r.highlighted)).toBe(true);

    // Clear search
    rerender(<TraceStatistics trace={trace2} uiFind={undefined} findMatchesIDs={null} useOtelTerms />);
    expect(getRenderedRows(container).every(r => !r.highlighted)).toBe(true);
  });

  it('highlights both present and Without Attribute groups when all spans match', async () => {
    const trace = specToTrace({
      traceID: '66666666666666666666666666666666',
      serviceName: 'api',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'query-db',
          startTime: 1000,
          duration: 100,
          attributes: [
            { key: 'env', value: 'prod' },
            { key: 'db.system', value: 'postgres' },
          ],
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'worker',
          name: 'send-email',
          startTime: 1010,
          duration: 50,
          attributes: [{ key: 'env', value: 'prod' }],
        },
      ],
    });

    const { container } = renderWithSearch(trace, 'env=prod');
    selectDropdownOption(container, 0, 'db.system');
    await waitFor(() => {
      expect(getRenderedRows(container).some(r => r.name === 'Without Attribute: db.system')).toBe(true);
    });

    const rows = getRenderedRows(container);
    expect(rows.find(r => r.name === 'postgres')?.highlighted).toBe(true);
    expect(rows.find(r => r.name === 'Without Attribute: db.system')?.highlighted).toBe(true);
  });
});
