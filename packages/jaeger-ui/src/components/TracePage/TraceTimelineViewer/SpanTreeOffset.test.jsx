// Copyright (c) 2018 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { act, render, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import SpanTreeOffset, { getAncestorGuides, getMaxIndentGuides } from './SpanTreeOffset';
import { RECORDED_TREE } from './generateRowStates';

// Derives the tree props from a span the same way SpanBarRow and SpanDetailRow do.
const treeProps = (span, tree = RECORDED_TREE) => ({
  childCount: tree.childCount(span),
  ancestors: getAncestorGuides(span, tree),
});

describe('SpanTreeOffset', () => {
  const ownSpanID = 'ownSpanID';
  const parentSpanID = 'parentSpanID';
  const rootSpanID = 'rootSpanID';
  let props;
  let rootSpan;
  let parentSpan;
  let ownSpan;

  beforeEach(() => {
    // Create span chain with parentSpan references
    rootSpan = {
      spanID: rootSpanID,
      hasChildren: true,
      childSpans: [],
      parentSpan: null,
      resource: { serviceName: 'root-service' },
    };
    parentSpan = {
      spanID: parentSpanID,
      hasChildren: true,
      childSpans: [],
      parentSpan: rootSpan,
      resource: { serviceName: 'parent-service' },
    };
    ownSpan = {
      spanID: ownSpanID,
      hasChildren: false,
      childSpans: [],
      parentSpan,
      resource: { serviceName: 'own-service' },
    };
    rootSpan.childSpans = [parentSpan];
    parentSpan.childSpans = [ownSpan];

    props = {
      color: '#000000',
      ...treeProps(ownSpan),
    };
  });

  describe('.SpanTreeOffset--indentGuide', () => {
    it('renders no .SpanTreeOffset--indentGuide if span has no ancestors', () => {
      const propsWithRootSpan = { ...props, ...treeProps(rootSpan) };
      const { container } = render(<SpanTreeOffset {...propsWithRootSpan} />);
      const indentGuides = container.querySelectorAll('.SpanTreeOffset--indentGuide');
      expect(indentGuides.length).toBe(0);
    });

    it('renders one .SpanTreeOffset--indentGuide per ancestor span', () => {
      const { container } = render(<SpanTreeOffset {...props} />);
      const indentGuides = container.querySelectorAll('.SpanTreeOffset--indentGuide');
      expect(indentGuides.length).toBe(2); // rootSpan and parentSpan
      expect(indentGuides[0].getAttribute('data-testid')).toBe(`indent-guide-${rootSpanID}`);
      expect(indentGuides[1].getAttribute('data-testid')).toBe(`indent-guide-${parentSpanID}`);
    });

    describe('in a very deep row', () => {
      const maxIndentGuides = getMaxIndentGuides();

      afterEach(() => vi.unstubAllGlobals());

      // A chain of spans, root first. The last one has as many ancestors as asked for.
      const makeChain = ancestorCount => {
        const spans = [];
        for (let depth = 0; depth <= ancestorCount; depth++) {
          const span = {
            spanID: `span-${depth}`,
            childSpans: [],
            parentSpan: spans[depth - 1] ?? null,
            resource: { serviceName: 'service' },
          };
          spans[depth - 1]?.childSpans.push(span);
          spans.push(span);
        }
        return spans;
      };
      const renderDeepest = (ancestorCount, extraProps) => {
        const { container, queryByTestId } = render(
          <SpanTreeOffset
            {...props}
            {...treeProps(makeChain(ancestorCount)[ancestorCount])}
            {...extraProps}
          />
        );
        return {
          guideIDs: [...container.querySelectorAll('.SpanTreeOffset--indentGuide')].map(guide =>
            guide.getAttribute('data-testid')
          ),
          horizontalLine: container.querySelector('.SpanTreeOffset--horizontalLine'),
          omittedGuides: queryByTestId('omitted-guides'),
        };
      };

      it('draws every guide up to the limit', () => {
        const { guideIDs, horizontalLine, omittedGuides } = renderDeepest(maxIndentGuides);
        expect(guideIDs).toHaveLength(maxIndentGuides);
        expect(horizontalLine).not.toBeNull();
        expect(omittedGuides).toBeNull();
      });

      it.each([
        ['a span bar row', {}],
        ['a detail row', { isDetailRow: true }],
      ])('draws the outermost guides and keeps the indentation of %s beyond the limit', (_, extraProps) => {
        const { guideIDs, omittedGuides } = renderDeepest(maxIndentGuides + 3, extraProps);
        expect(guideIDs).toEqual(
          Array.from({ length: maxIndentGuides }, (_guide, depth) => `indent-guide-span-${depth}`)
        );
        expect(omittedGuides.style.getPropertyValue('--omitted-guide-count')).toBe('3');
      });

      it.each([
        ['the screen is wider than the window', 3840, 1000],
        ['the window spans several screens', 1000, 3840],
      ])('draws enough guides to fill the name column when %s', (_, screenWidth, windowWidth) => {
        vi.stubGlobal('screen', { width: screenWidth });
        vi.stubGlobal('innerWidth', windowWidth);
        const { guideIDs } = renderDeepest(500);
        // A guide is 28 pixels wide.
        expect(guideIDs.length * 28).toBeGreaterThanOrEqual(3840);
        expect(guideIDs.length).toBeLessThan(500);
      });

      it('draws more guides when the window becomes wider than the screen was', () => {
        vi.stubGlobal('screen', { width: 1000 });
        vi.stubGlobal('innerWidth', 1000);
        const { container } = render(<SpanTreeOffset {...props} {...treeProps(makeChain(500)[500])} />);
        const countGuides = () => container.querySelectorAll('.SpanTreeOffset--indentGuide').length;
        const initialCount = countGuides();

        vi.stubGlobal('innerWidth', 3840);
        act(() => window.dispatchEvent(new Event('resize')));
        expect(countGuides()).toBeGreaterThan(initialCount);
        expect(countGuides()).toBe(getMaxIndentGuides());
      });

      it('limits the guides by the depth in the drawn tree, not by the recorded depth', () => {
        // Every span between the root and the deepest one is filtered out and lifted past.
        const spans = makeChain(maxIndentGuides + 3);
        const deepest = spans[spans.length - 1];
        const tree = {
          parentOf: span => (span === deepest ? spans[0] : null),
          isLastChild: span => span === deepest,
          depthOf: span => (span === deepest ? 1 : 0),
          childCount: span => (span === spans[0] ? 1 : 0),
          liftedPast: () => [],
          filteredOutErrors: () => [],
          filteredOutErrorIDs: () => new Set(),
        };
        const { guideIDs, omittedGuides } = renderDeepest(0, treeProps(deepest, tree));
        expect(guideIDs).toEqual(['indent-guide-span-0']);
        expect(omittedGuides).toBeNull();
      });
    });

    describe('is-last class (last-child span)', () => {
      it('adds is-last to immediate parent guide when span is last child and isDetailRow is false', () => {
        // ownSpan is the only (last) child of parentSpan
        const { container } = render(<SpanTreeOffset {...props} />);
        const parentGuide = container.querySelector(`[data-testid="indent-guide-${parentSpanID}"]`);
        expect(parentGuide).toHaveClass('is-last');
        expect(parentGuide).not.toHaveClass('is-terminated');
      });

      it('adds is-terminated (not is-last) to immediate parent guide when span is last child and isDetailRow is true', () => {
        // ownSpan is the only (last) child of parentSpan
        const { container } = render(<SpanTreeOffset {...props} isDetailRow />);
        const parentGuide = container.querySelector(`[data-testid="indent-guide-${parentSpanID}"]`);
        expect(parentGuide).not.toHaveClass('is-last');
        expect(parentGuide).toHaveClass('is-terminated');
      });

      it('does not add is-last or is-terminated to immediate parent guide when span is not the last child', () => {
        const siblingSpan = {
          spanID: 'siblingSpanID',
          hasChildren: false,
          childSpans: [],
          parentSpan,
          resource: { serviceName: 'sibling-service' },
        };
        // ownSpan is no longer the last child
        parentSpan.childSpans = [ownSpan, siblingSpan];
        const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan)} />);
        const parentGuide = container.querySelector(`[data-testid="indent-guide-${parentSpanID}"]`);
        expect(parentGuide).not.toHaveClass('is-last');
        expect(parentGuide).not.toHaveClass('is-terminated');
        // restore
        parentSpan.childSpans = [ownSpan];
      });
    });

    describe('is-terminated class (non-immediate ancestor)', () => {
      it('adds is-terminated to an ancestor guide when its branch has ended above this row', () => {
        // parentSpan is the only (last) child of rootSpan
        const { container } = render(<SpanTreeOffset {...props} />);
        const rootGuide = container.querySelector(`[data-testid="indent-guide-${rootSpanID}"]`);
        expect(rootGuide).toHaveClass('is-terminated');
        expect(rootGuide).not.toHaveClass('is-last');
      });

      it('does not add is-terminated to an ancestor guide when its branch continues below this row', () => {
        const uncleSpan = {
          spanID: 'uncleSpanID',
          hasChildren: false,
          childSpans: [],
          parentSpan: rootSpan,
          resource: { serviceName: 'uncle-service' },
        };
        rootSpan.childSpans = [parentSpan, uncleSpan];
        const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan)} />);
        const rootGuide = container.querySelector(`[data-testid="indent-guide-${rootSpanID}"]`);
        expect(rootGuide).not.toHaveClass('is-terminated');
      });
    });

    describe('horizontal line', () => {
      it('renders the horizontal line for the immediate parent when isDetailRow is false', () => {
        const { container } = render(<SpanTreeOffset {...props} />);
        const parentGuide = container.querySelector(`[data-testid="indent-guide-${parentSpanID}"]`);
        expect(parentGuide.querySelector('.SpanTreeOffset--horizontalLine')).not.toBeNull();
      });

      it('does not render the horizontal line for the immediate parent when isDetailRow is true', () => {
        const { container } = render(<SpanTreeOffset {...props} isDetailRow />);
        const parentGuide = container.querySelector(`[data-testid="indent-guide-${parentSpanID}"]`);
        expect(parentGuide.querySelector('.SpanTreeOffset--horizontalLine')).toBeNull();
      });

      it('does not render the horizontal line for non-immediate ancestors', () => {
        const { container } = render(<SpanTreeOffset {...props} />);
        const rootGuide = container.querySelector(`[data-testid="indent-guide-${rootSpanID}"]`);
        expect(rootGuide.querySelector('.SpanTreeOffset--horizontalLine')).toBeNull();
      });
    });

    describe('self-guide in detail row (parent span)', () => {
      it('renders a self-guide when isDetailRow is true and span has children', () => {
        const parentWithChildren = {
          ...ownSpan,
          hasChildren: true,
          childSpans: [{ spanID: 'childSpanID' }],
        };
        const { getByTestId } = render(
          <SpanTreeOffset
            {...props}
            {...treeProps(parentWithChildren)}
            isDetailRow
            showChildrenIcon={false}
          />
        );
        expect(getByTestId('detail-row-self-guide')).toBeInTheDocument();
        expect(getByTestId('detail-row-self-guide')).toHaveClass('SpanTreeOffset--indentGuide');
        expect(getByTestId('detail-row-self-guide')).not.toHaveClass('is-last');
        expect(getByTestId('detail-row-self-guide')).not.toHaveClass('is-terminated');
      });

      it('does not render a self-guide when isDetailRow is false', () => {
        const parentWithChildren = {
          ...ownSpan,
          hasChildren: true,
          childSpans: [{ spanID: 'childSpanID' }],
        };
        const { queryByTestId } = render(
          <SpanTreeOffset {...props} {...treeProps(parentWithChildren)} showChildrenIcon={false} />
        );
        expect(queryByTestId('detail-row-self-guide')).toBeNull();
      });

      it('does not render a self-guide when span has no children', () => {
        const { queryByTestId } = render(
          <SpanTreeOffset {...props} {...treeProps(ownSpan)} isDetailRow showChildrenIcon={false} />
        );
        expect(queryByTestId('detail-row-self-guide')).toBeNull();
      });
    });
  });

  describe('icon', () => {
    let renderResult;
    let spanWithChildren;

    beforeEach(() => {
      spanWithChildren = { ...ownSpan, hasChildren: true, childSpans: [{}] };
      const updatedProps = { ...props, ...treeProps(spanWithChildren) };
      renderResult = render(<SpanTreeOffset {...updatedProps} />);
    });

    it('renders icon wrapper with dot if props.span.hasChildren is false', () => {
      const propsWithoutChildren = { ...props, ...treeProps(ownSpan) };
      const { container } = render(<SpanTreeOffset {...propsWithoutChildren} />);
      const iconWrapper = container.querySelector('.SpanTreeOffset--iconWrapper');
      expect(iconWrapper).not.toBeNull();
      expect(container.querySelector('.SpanTreeOffset--dot')).not.toBeNull();
    });

    it('does not render icon wrapper if props.span.hasChildren is true and showChildrenIcon is false', () => {
      const propsWithIconDisabled = {
        ...props,
        ...treeProps(spanWithChildren),
        showChildrenIcon: false,
      };
      const { container } = render(<SpanTreeOffset {...propsWithIconDisabled} />);
      expect(container.querySelector('.SpanTreeOffset--iconWrapper')).toBeNull();
    });

    it('renders icon wrapper with child count if props.span.hasChildren is true and props.isCollapsed is false', () => {
      const { container } = renderResult;
      const iconWrapper = container.querySelector('.SpanTreeOffset--iconWrapper');
      expect(iconWrapper).not.toBeNull();
      expect(iconWrapper.textContent).toBe('1'); // One child
    });

    it('renders icon wrapper if props.span.hasChildren is true and props.isCollapsed is true', () => {
      const propsWithCollapsedChildren = {
        ...props,
        ...treeProps(spanWithChildren),
        isCollapsed: true,
      };
      const { container } = render(<SpanTreeOffset {...propsWithCollapsedChildren} />);
      expect(container.querySelector('.SpanTreeOffset--iconWrapper')).not.toBeNull();
    });

    it('calls onClick when Enter is pressed on the span wrapper', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'Enter' });
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('calls onClick when Space is pressed on the span wrapper', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: ' ' });
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it.each(['shiftKey', 'altKey', 'ctrlKey', 'metaKey'])(
      'calls onClick when Enter or Space is pressed with %s on the span wrapper',
      modifier => {
        const onClick = jest.fn();
        const { container } = render(
          <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={onClick} />
        );
        const wrapper = container.querySelector('.SpanTreeOffset');
        fireEvent.keyDown(wrapper, { key: 'Enter', [modifier]: true });
        fireEvent.keyDown(wrapper, { key: ' ', [modifier]: true });
        expect(onClick).toHaveBeenCalledTimes(2);
      }
    );

    it('does not call onClick for other keys on the span wrapper', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'Tab' });
      expect(onClick).not.toHaveBeenCalled();
    });

    it('sets tabIndex on the span wrapper when onClick is provided', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      expect(wrapper).toHaveAttribute('tabindex', '0');
    });

    it('sets role="button", aria-expanded="false", and Expand label when collapsed', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      expect(wrapper).toHaveAttribute('role', 'button');
      expect(wrapper).toHaveAttribute('aria-expanded', 'false');
      expect(wrapper).toHaveAttribute('aria-label', 'Expand child spans');
    });

    it('sets role="button", aria-expanded="true", and Collapse label when expanded', () => {
      const onClick = jest.fn();
      const { container } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed={false} onClick={onClick} />
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      expect(wrapper).toHaveAttribute('role', 'button');
      expect(wrapper).toHaveAttribute('aria-expanded', 'true');
      expect(wrapper).toHaveAttribute('aria-label', 'Collapse child spans');
    });

    it('does not set role="button" or aria-expanded on a leaf span', () => {
      const onClick = jest.fn();
      const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan)} onClick={onClick} />);
      const wrapper = container.querySelector('.SpanTreeOffset');
      expect(wrapper).not.toHaveAttribute('role');
      expect(wrapper).not.toHaveAttribute('aria-expanded');
      expect(wrapper).not.toHaveAttribute('tabindex');
    });

    it('calls onClick and stops propagation when ArrowRight is pressed on a collapsed parent', () => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed onClick={onClick} />
        </div>
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'ArrowRight' });
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(parentKeyDown).not.toHaveBeenCalled();
    });

    it('calls onClick and stops propagation when ArrowLeft is pressed on an expanded parent', () => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed={false} onClick={onClick} />
        </div>
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'ArrowLeft' });
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(parentKeyDown).not.toHaveBeenCalled();
    });

    it('does not call onClick or stop propagation when ArrowRight is pressed on an expanded parent', () => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed={false} onClick={onClick} />
        </div>
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'ArrowRight' });
      expect(onClick).not.toHaveBeenCalled();
      expect(parentKeyDown).toHaveBeenCalledTimes(1);
    });

    it('does not call onClick or stop propagation when ArrowLeft is pressed on a collapsed parent', () => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed onClick={onClick} />
        </div>
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'ArrowLeft' });
      expect(onClick).not.toHaveBeenCalled();
      expect(parentKeyDown).toHaveBeenCalledTimes(1);
    });

    it('does not call onClick or stop propagation when arrows are pressed on a leaf span', () => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset {...props} {...treeProps(ownSpan)} onClick={onClick} />
        </div>
      );
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key: 'ArrowRight' });
      fireEvent.keyDown(wrapper, { key: 'ArrowLeft' });
      expect(onClick).not.toHaveBeenCalled();
      expect(parentKeyDown).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['ArrowRight', true],
      ['ArrowLeft', false],
    ])('consumes the repeats of a held %s that called onClick', (key, isCollapsed) => {
      const onClick = jest.fn();
      const parentKeyDown = jest.fn();
      const renderOffset = collapsed => (
        <div onKeyDown={parentKeyDown}>
          <SpanTreeOffset
            {...props}
            {...treeProps(spanWithChildren)}
            isCollapsed={collapsed}
            onClick={onClick}
          />
        </div>
      );
      const { container, rerender } = render(renderOffset(isCollapsed));
      const wrapper = container.querySelector('.SpanTreeOffset');
      fireEvent.keyDown(wrapper, { key });
      rerender(renderOffset(!isCollapsed));
      expect(fireEvent.keyDown(wrapper, { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(wrapper, { key, repeat: true })).toBe(false);
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(parentKeyDown).not.toHaveBeenCalled();

      // Another key pressed while the arrow is held does not end the arrow's press.
      fireEvent.keyDown(wrapper, { key: 'Control' });
      parentKeyDown.mockClear();
      expect(fireEvent.keyDown(wrapper, { key, repeat: true })).toBe(false);
      expect(parentKeyDown).not.toHaveBeenCalled();

      // A modifier added while the arrow is held leaves the repeats to the global shortcuts until
      // it is released.
      expect(fireEvent.keyDown(wrapper, { key, repeat: true, shiftKey: true })).toBe(true);
      expect(parentKeyDown).toHaveBeenCalledTimes(1);
      expect(fireEvent.keyDown(wrapper, { key, repeat: true })).toBe(false);
      expect(parentKeyDown).toHaveBeenCalledTimes(1);
      parentKeyDown.mockClear();

      // A fresh press has nothing to toggle, so it and its repeats reach the global shortcuts.
      fireEvent.keyDown(wrapper, { key });
      fireEvent.keyDown(wrapper, { key, repeat: true });
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(parentKeyDown).toHaveBeenCalledTimes(2);
    });

    it.each(['shiftKey', 'altKey', 'ctrlKey', 'metaKey'])(
      'leaves modified arrows (%s) to the global shortcuts without calling onClick',
      modifier => {
        const onClick = jest.fn();
        const parentKeyDown = jest.fn();
        const { container, rerender } = render(
          <div onKeyDown={parentKeyDown}>
            <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} isCollapsed onClick={onClick} />
          </div>
        );
        const wrapper = container.querySelector('.SpanTreeOffset');
        expect(fireEvent.keyDown(wrapper, { key: 'ArrowRight', [modifier]: true })).toBe(true);
        rerender(
          <div onKeyDown={parentKeyDown}>
            <SpanTreeOffset
              {...props}
              {...treeProps(spanWithChildren)}
              isCollapsed={false}
              onClick={onClick}
            />
          </div>
        );
        expect(fireEvent.keyDown(wrapper, { key: 'ArrowLeft', [modifier]: true })).toBe(true);
        expect(onClick).not.toHaveBeenCalled();
        expect(parentKeyDown).toHaveBeenCalledTimes(2);
      }
    );

    it('does not expose a button role or expanded state on a parent without onClick', () => {
      const { container } = render(<SpanTreeOffset {...props} {...treeProps(spanWithChildren)} />);
      const wrapper = container.querySelector('.SpanTreeOffset');
      expect(wrapper).not.toHaveAttribute('role');
      expect(wrapper).not.toHaveAttribute('aria-expanded');
      expect(wrapper).not.toHaveAttribute('aria-label');
      expect(wrapper).not.toHaveAttribute('tabindex');
    });
  });
  describe('with a lifted tree', () => {
    it('draws the indent guides of the visible ancestors and the last-child state the tree reports', () => {
      // parentSpan is filtered out: ownSpan is drawn directly under rootSpan, as its last child.
      const tree = {
        parentOf: span => (span === ownSpan ? rootSpan : null),
        isLastChild: span => span === ownSpan,
        depthOf: span => (span === ownSpan ? 1 : 0),
        childCount: span => (span === rootSpan ? 1 : 0),
        liftedPast: () => [],
        filteredOutErrors: () => [],
        filteredOutErrorIDs: () => new Set(),
      };
      const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan, tree)} />);
      const indentGuides = container.querySelectorAll('.SpanTreeOffset--indentGuide');
      expect(indentGuides.length).toBe(1);
      expect(indentGuides[0].getAttribute('data-testid')).toBe(`indent-guide-${rootSpanID}`);
      expect(indentGuides[0]).toHaveClass('is-last');
    });

    it('terminates the guide of a non-immediate ancestor when its branch ends in the chain', () => {
      // Both ancestors are visible; parentSpan is the last child of rootSpan, ownSpan is not the last
      // child of parentSpan.
      const tree = {
        parentOf: span => (span === ownSpan ? parentSpan : span === parentSpan ? rootSpan : null),
        isLastChild: span => span === parentSpan,
        depthOf: span => (span === ownSpan ? 2 : span === parentSpan ? 1 : 0),
        childCount: span => (span === ownSpan ? 0 : 1),
        liftedPast: () => [],
        filteredOutErrors: () => [],
        filteredOutErrorIDs: () => new Set(),
      };
      const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan, tree)} />);
      const indentGuides = container.querySelectorAll('.SpanTreeOffset--indentGuide');
      expect(indentGuides.length).toBe(2);
      expect(indentGuides[0]).toHaveClass('is-terminated');
      expect(indentGuides[1]).not.toHaveClass('is-last');
    });

    it('shows the child count the tree reports', () => {
      const tree = {
        parentOf: () => null,
        isLastChild: () => false,
        depthOf: () => 0,
        childCount: () => 3,
        liftedPast: () => [],
        filteredOutErrors: () => [],
        filteredOutErrorIDs: () => new Set(),
      };
      const { container } = render(<SpanTreeOffset {...props} {...treeProps(ownSpan, tree)} />);
      expect(container.querySelector('.SpanTreeOffset--box')).toHaveTextContent('3');
    });
  });

  it('names the toggle of a collapsed parent for expanding or collapsing its child spans', () => {
    const spanWithChildren = { ...ownSpan, hasChildren: true, childSpans: [{}] };
    const { getByRole } = render(
      <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={jest.fn()} isCollapsed />
    );
    const toggle = getByRole('button', { name: 'Expand child spans' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  describe('description of the toggle', () => {
    let spanWithChildren;

    beforeEach(() => {
      spanWithChildren = { ...ownSpan, hasChildren: true, childSpans: [{}] };
    });

    it('points the toggle at the describing element when childrenToggleDescribedBy is given', () => {
      const { getByRole } = render(
        <SpanTreeOffset
          {...props}
          {...treeProps(spanWithChildren)}
          onClick={jest.fn()}
          childrenToggleDescribedBy="description-id"
        />
      );
      expect(getByRole('button')).toHaveAttribute('aria-describedby', 'description-id');
    });

    it('gives the toggle no aria-describedby when childrenToggleDescribedBy is absent', () => {
      const { getByRole } = render(
        <SpanTreeOffset {...props} {...treeProps(spanWithChildren)} onClick={jest.fn()} />
      );
      expect(getByRole('button')).not.toHaveAttribute('aria-describedby');
    });
  });

  describe('getAncestorGuides()', () => {
    it('returns an empty array for a root span', () => {
      expect(getAncestorGuides(rootSpan)).toEqual([]);
    });

    it('returns one guide per ancestor, ordered from the root to the immediate parent', () => {
      const guides = getAncestorGuides(ownSpan);
      expect(guides.map(guide => guide.spanID)).toEqual([rootSpanID, parentSpanID]);
      expect(guides[0].color).toEqual(expect.any(String));
      expect(guides[0].color).not.toBe(guides[1].color);
    });

    it('marks each guide terminated when the next span down the chain is its last child', () => {
      const siblingSpan = { spanID: 'siblingSpanID', childSpans: [] };
      parentSpan.childSpans = [ownSpan, siblingSpan];
      expect(getAncestorGuides(ownSpan).map(guide => guide.isTerminated)).toEqual([true, false]);
    });

    it('follows the drawn tree instead of the recorded parents', () => {
      // parentSpan is hidden: ownSpan is drawn directly under rootSpan, as its last child.
      const tree = {
        ...RECORDED_TREE,
        parentOf: span => (span === ownSpan ? rootSpan : null),
        isLastChild: span => span === ownSpan,
      };
      expect(getAncestorGuides(ownSpan, tree)).toEqual([
        { spanID: rootSpanID, color: expect.any(String), isTerminated: true },
      ]);
    });
  });
});
