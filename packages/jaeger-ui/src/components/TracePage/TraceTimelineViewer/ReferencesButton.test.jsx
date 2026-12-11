// Copyright (c) 2019 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import path from 'path';

import ReferencesButton from './ReferencesButton';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { readFileSync } from 'fs';

vi.mock('../url/ReferenceLink', () => {
  const MockReferenceLink = ({ children, className, link, focusSpan }) => (
    <a
      className={className}
      data-testid="reference-link"
      data-spanid={link.spanID}
      data-traceid={link.traceID}
      role="button"
      onClick={() => focusSpan(link.spanID)}
    >
      {children}
    </a>
  );
  MockReferenceLink.displayName = 'ReferenceLink';
  return mockDefault(MockReferenceLink);
});

vi.mock('../../common/NewWindowIcon', () => mockDefault(() => <span data-testid="new-window-icon">↗</span>));

describe('<ReferencesButton>', () => {
  const trace = specToTrace({
    traceID: '00000000000000000000000000000001',
    serviceName: 'service-one',
    spans: [
      { spanID: '0000000000000001', name: 'op-A' },
      { spanID: '0000000000000002', name: 'op-B' },
      { spanID: '0000000000000003', name: 'op-C', serviceName: 'service-two' },
    ],
  });

  const oneLink = [
    {
      traceID: trace.spans[0].traceID,
      spanID: trace.spans[0].spanID,
      attributes: [],
      span: {
        spanID: trace.spans[0].spanID,
        resource: { serviceName: trace.spans[0].resource.serviceName },
        name: trace.spans[0].name,
      },
    },
  ];

  const externalSpanID = 'extSpan';
  const moreLinks = [
    {
      traceID: trace.traceID,
      spanID: trace.spans[1].spanID,
      attributes: [],
      span: {
        spanID: trace.spans[1].spanID,
        resource: { serviceName: trace.spans[1].resource.serviceName },
        name: trace.spans[1].name,
      },
    },
    {
      traceID: trace.traceID,
      spanID: trace.spans[2].spanID,
      attributes: [],
      span: {
        spanID: trace.spans[2].spanID,
        resource: { serviceName: trace.spans[2].resource.serviceName },
        name: trace.spans[2].name,
      },
    },
    {
      traceID: 'otherTrace',
      spanID: externalSpanID,
      attributes: [],
      // No span property - external trace
    },
  ];

  const baseProps = {
    focusSpan: jest.fn(),
    tooltipText: 'Test tooltip text',
    children: <span data-testid="button-children">References</span>,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders a single link directly', () => {
    render(<ReferencesButton {...baseProps} links={oneLink} />);

    const trigger = screen.getByTestId('button-children').closest('a');
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveClass('ReferencesButton-MultiParent');

    fireEvent.click(trigger);
    expect(baseProps.focusSpan).toHaveBeenCalledWith(oneLink[0].spanID);
  });

  it('renders multiple links as dropdown menu items', async () => {
    render(<ReferencesButton {...baseProps} links={moreLinks} />);

    const trigger = screen.getByTestId('button-children').closest('a');
    expect(trigger).toHaveClass('ReferencesButton-MultiParent');
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger);

    // Find dropdown items (they're rendered as anchors with role="button")
    const dropdownItems = await screen.findAllByRole('button', { hidden: false });
    // Filter to get just the link items (not the trigger itself)
    const linkItems = dropdownItems.filter(item => item.classList.contains('ReferencesButton--TraceRefLink'));

    expect(linkItems.length).toBeGreaterThan(0);

    // Check that the external span has the new window icon
    const externalLinkText = linkItems.find(item => item.textContent.includes(externalSpanID));
    expect(externalLinkText).toBeInTheDocument();
  });

  it('uses the theme token as the effective multi-parent text color', () => {
    const css = readFileSync(path.resolve(import.meta.dirname, 'ReferencesButton.css'), 'utf8');
    const rule = css.match(/\.ReferencesButton-MultiParent\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    const colorDeclarations = rule[1]
      .split(';')
      .map(declaration => declaration.trim())
      .filter(declaration => /^color\s*:/i.test(declaration));
    const importantDeclarations = colorDeclarations.filter(declaration =>
      /!important\s*$/i.test(declaration)
    );
    const effectiveColor = (importantDeclarations.length ? importantDeclarations : colorDeclarations)
      .at(-1)
      ?.replace(/\s*!important\s*$/i, '');
    expect(effectiveColor).toBe('color: var(--text-primary)');
  });
});
