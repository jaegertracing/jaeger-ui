// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import PrunedSpanRow from './PrunedSpanRow';
import type { TAncestorGuide } from './SpanTreeOffset';
import { IOtelSpan } from '../../../types/otel';
import colorGenerator from '../../../utils/color-generator';

const mockUseSpanColorGroup = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/useSpanColorGroup', () => ({ useSpanColorGroup: mockUseSpanColorGroup }));

vi.mock('./SpanTreeOffset', async importOriginal => ({
  ...(await importOriginal<typeof import('./SpanTreeOffset')>()),
  default: ({ ancestors, color }: { ancestors: TAncestorGuide[]; color: string }) => (
    <span
      data-testid="span-tree-offset"
      data-depth={ancestors.length}
      data-color={color}
      data-guide-colors={ancestors.map(guide => guide.color).join()}
      data-parent-id={ancestors[ancestors.length - 1].spanID}
      data-parent-terminated={String(ancestors[ancestors.length - 1].isTerminated)}
    />
  ),
}));

function makeSpan(depth: number): IOtelSpan {
  // Chain `depth` ancestors above the span so it sits at that depth.
  let parentSpan: IOtelSpan | null = null;
  for (let i = 0; i < depth; i++) {
    parentSpan = {
      spanID: `ancestor-${i}`,
      depth: i,
      childSpans: [],
      parentSpan,
      resource: { serviceName: 'svc-root', attributes: [] },
    } as unknown as IOtelSpan;
  }
  return {
    spanID: 'span-1',
    depth,
    hasChildren: true,
    childSpans: [],
    parentSpan,
    resource: { serviceName: 'svc-a', attributes: [] },
  } as unknown as IOtelSpan;
}

describe('PrunedSpanRow', () => {
  beforeEach(() => {
    mockUseSpanColorGroup.mockReturnValue((span: IOtelSpan) => span.resource.serviceName);
  });

  it('colors the indent guides by the configured color group', () => {
    mockUseSpanColorGroup.mockReturnValue((span: IOtelSpan) => `group-${span.spanID}`);
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(1)}
        prunedChildrenCount={1}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(screen.getByTestId('span-tree-offset')).toHaveAttribute(
      'data-guide-colors',
      ['group-ancestor-0', 'group-span-1'].map(key => colorGenerator.getColorByKey(key)).join()
    );
  });

  it('renders singular label for 1 pruned child', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(2)}
        prunedChildrenCount={1}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(screen.getByText('1 span pruned')).toBeInTheDocument();
  });

  it('renders plural label for multiple pruned children', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(1)}
        prunedChildrenCount={5}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(screen.getByText('5 spans pruned')).toBeInTheDocument();
  });

  it('renders SpanTreeOffset at parent depth + 1 with gray color', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(3)}
        prunedChildrenCount={2}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    const offset = screen.getByTestId('span-tree-offset');
    expect(offset).toHaveAttribute('data-depth', '4');
    expect(offset).toHaveAttribute('data-color', '#bbb');
  });

  it('draws the placeholder as the last child of parentSpan', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(1)}
        prunedChildrenCount={2}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    const offset = screen.getByTestId('span-tree-offset');
    expect(offset).toHaveAttribute('data-parent-id', 'span-1');
    expect(offset).toHaveAttribute('data-parent-terminated', 'true');
  });

  it('renders label inside endpoint-name (operation name font size)', () => {
    const { container } = render(
      <PrunedSpanRow
        parentSpan={makeSpan(0)}
        prunedChildrenCount={3}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    const small = container.querySelector('.endpoint-name');
    expect(small).toBeInTheDocument();
    expect(small).toHaveTextContent('3 spans pruned');
  });

  it('includes error count in label when errors are present', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(0)}
        prunedChildrenCount={5}
        prunedErrorCount={2}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(screen.getByText('5 spans pruned, 2 errors')).toBeInTheDocument();
  });

  it('uses singular "error" for 1 error', () => {
    render(
      <PrunedSpanRow
        parentSpan={makeSpan(0)}
        prunedChildrenCount={3}
        prunedErrorCount={1}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(screen.getByText('3 spans pruned, 1 error')).toBeInTheDocument();
  });

  it('renders hollow error icon when errors are present', () => {
    const { container } = render(
      <PrunedSpanRow
        parentSpan={makeSpan(0)}
        prunedChildrenCount={5}
        prunedErrorCount={2}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    const icon = container.querySelector('.SpanBarRow--errorIcon');
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveClass('SpanBarRow--errorIcon--hollow');
  });

  it('does not render error icon when no errors', () => {
    const { container } = render(
      <PrunedSpanRow
        parentSpan={makeSpan(0)}
        prunedChildrenCount={5}
        prunedErrorCount={0}
        nameColumnWidth={0.5}
        timelineBarsVisible={true}
      />
    );
    expect(container.querySelector('.SpanBarRow--errorIcon')).not.toBeInTheDocument();
  });
});
