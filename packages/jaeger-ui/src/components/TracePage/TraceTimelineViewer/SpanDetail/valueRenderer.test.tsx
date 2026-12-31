// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import { defaultValueRenderer } from './valueRenderer';

describe('defaultValueRenderer', () => {
  it('shows large integers inside JSON attribute values with the original digits', () => {
    const { node } = defaultValueRenderer('{"message_id":1187654321098765433}', {
      mode: 'full',
      attributeKey: 'request.body',
    });
    render(<>{node}</>);
    // JsonView quotes string values; digits must still be the original integer.
    expect(screen.getByText('"1187654321098765433"')).toBeInTheDocument();
    expect(screen.queryByText(/1187654321098765300/)).not.toBeInTheDocument();
  });
});
