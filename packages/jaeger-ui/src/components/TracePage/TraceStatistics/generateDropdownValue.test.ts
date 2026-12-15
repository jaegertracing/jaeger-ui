// Copyright (c) 2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { generateDropdownValue, generateSecondDropdownValue } from './generateDropdownValue';

import { loadTestTrace } from '../testTrace';

const otelTrace = loadTestTrace();

describe('generateDropdownValue', () => {
  it('check generateDropdownValue (legacy)', () => {
    const expectValues = ['Service Name', 'Operation Name', 'Span Kind', 'span.kind', 'error', 'db.type'];
    const values = generateDropdownValue(otelTrace, false);
    expect(values).toEqual(expectValues);
  });
  it('check generateDropdownValue (OTEL)', () => {
    const expectValues = ['Service Name', 'Span Name', 'Span Kind', 'span.kind', 'error', 'db.type'];
    const values = generateDropdownValue(otelTrace, true);
    expect(values).toEqual(expectValues);
  });

  it('check generateSecondDropdownValue no Attribute is selected (legacy)', () => {
    const expectValues = ['Operation Name', 'Span Kind', 'span.kind', 'error', 'db.type'];
    const values = generateSecondDropdownValue(otelTrace, 'Service Name', false);
    expect(values).toEqual(expectValues);
  });
  it('check generateSecondDropdownValue no Attribute is selected (OTEL)', () => {
    const expectValues = ['Span Name', 'Span Kind', 'span.kind', 'error', 'db.type'];
    const values = generateSecondDropdownValue(otelTrace, 'Service Name', true);
    expect(values).toEqual(expectValues);
  });

  it('check generateSecondDrop Attribute is selected', () => {
    const expectValues = ['Service Name', 'Operation Name', 'Span Kind', 'error'];
    const values = generateSecondDropdownValue(otelTrace, 'span.kind', false);
    expect(values).toEqual(expectValues);
  });

  it('check generateSecondDropdownValue when Span Kind is selected', () => {
    const expectValues = ['Service Name', 'Operation Name', 'span.kind', 'error', 'db.type'];
    const values = generateSecondDropdownValue(otelTrace, 'Span Kind', false);
    expect(values).toEqual(expectValues);
  });

  it('check generateSecondDropdownValue when Operation Name is selected', () => {
    const expectValues = ['Service Name', 'Span Kind', 'span.kind', 'error', 'db.type'];
    const values = generateSecondDropdownValue(otelTrace, 'Operation Name', false);
    expect(values).toEqual(expectValues);
  });
});
