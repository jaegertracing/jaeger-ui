// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

import {
  DEFAULT_TRACE_GRAPH_OPTIONS,
  EColorBy,
  EDetailLevel,
  EGraphDirection,
  EGraphSpacing,
  type TTraceGraphOptions,
} from './options';
import TraceGraphDisplayOptions from './TraceGraphDisplayOptions';

async function openPopover(options: Partial<TTraceGraphOptions> = {}) {
  const setOption = vi.fn();
  const saveUrlOptions = vi.fn();
  render(
    <TraceGraphDisplayOptions
      options={{ ...DEFAULT_TRACE_GRAPH_OPTIONS, ...options }}
      setOption={setOption}
      urlOverridesUserDefaults={false}
      saveUrlOptions={saveUrlOptions}
    />
  );
  fireEvent.mouseEnter(screen.getByText('Display'));
  const popover = await screen.findByRole('tooltip');
  return { setOption, saveUrlOptions, popover };
}

// Renders the popover and clears the URL override when the action saves, so a test can see the button turn
// disabled after a save.
function PopoverThatSavesOnce({ onSave }: { onSave: () => void }) {
  const [urlOverridesUserDefaults, setUrlOverridesUserDefaults] = React.useState(true);
  const saveUrlOptions = () => {
    onSave();
    setUrlOverridesUserDefaults(false);
  };
  return (
    <TraceGraphDisplayOptions
      options={DEFAULT_TRACE_GRAPH_OPTIONS}
      setOption={() => {}}
      urlOverridesUserDefaults={urlOverridesUserDefaults}
      saveUrlOptions={saveUrlOptions}
    />
  );
}

// Returns the labels of the radio buttons and the checkboxes that match the pseudo-class.
function labelsOf(element: HTMLElement, pseudoClass: '' | ':checked' | ':disabled' = ''): (string | null)[] {
  const inputs = element.querySelectorAll(`input${pseudoClass}`);
  return Array.from(inputs, input => input.closest('label')!.textContent);
}

describe('<TraceGraphDisplayOptions>', () => {
  it('shows the controls in their groups', async () => {
    const { popover } = await openPopover();

    expect(
      within(popover)
        .getAllByRole('group')
        .map(group => [group.firstElementChild!.textContent, labelsOf(group)])
    ).toEqual([
      ['Nodes', ['Services', 'Endpoints', 'Spans', 'Split by instance', 'Combine repeated nodes']],
      ['Color by', ['Service', 'Time', 'Self time']],
      ['Annotations', ['Call order']],
      ['Layout', ['Auto', 'Left to right', 'Top down', 'Compact', 'Comfortable']],
    ]);
    expect(
      within(popover)
        .getAllByRole('radiogroup')
        .map(radioGroup => radioGroup.getAttribute('aria-label'))
    ).toEqual(['Level of detail', 'Color by', 'Direction', 'Spacing']);
  });

  it.each([
    ['Split by instance', 'Draws calls to different instances of a service as separate nodes.'],
    [
      'Combine repeated nodes',
      'Draws calls to the same service or endpoint as one node, even when several nodes make them. With "Split by instance", calls to different instances stay in separate nodes.',
    ],
    ['Call order', 'Numbers the nodes in the order in which they were first called.'],
    ['Direction', 'Auto lays the graph out left to right, and top down while repeated nodes are combined.'],
    ['Spacing', 'Sets how much space the layout leaves between the nodes.'],
    [
      'Set as my default',
      'Saves the options in the URL of this page as your defaults for other traces in this browser.',
    ],
  ])('explains "%s" behind a help icon', async (name, description) => {
    const { popover } = await openPopover();

    await userEvent.hover(within(popover).getByRole('button', { name: `Help: ${name}` }));

    expect(await screen.findByText(description)).toBeInTheDocument();
  });

  it.each<[string, Partial<TTraceGraphOptions>, string[]]>([
    ['the defaults', {}, ['Services', 'Service', 'Auto', 'Compact']],
    [
      'other options',
      {
        detailLevel: EDetailLevel.Endpoint,
        splitByInstance: true,
        combineRepeatedNodes: true,
        colorBy: EColorBy.SelfTime,
        showCallOrder: true,
        direction: EGraphDirection.LeftToRight,
        spacing: EGraphSpacing.Comfortable,
      },
      [
        'Endpoints',
        'Split by instance',
        'Combine repeated nodes',
        'Self time',
        'Call order',
        'Left to right',
        'Comfortable',
      ],
    ],
    [
      'the Span level with a direction, which does not apply to it',
      { detailLevel: EDetailLevel.Span, direction: EGraphDirection.TopDown },
      ['Spans', 'Service', 'Top down', 'Compact'],
    ],
  ])('checks the controls of %s', async (_description, options, expected) => {
    const { popover } = await openPopover(options);

    expect(labelsOf(popover, ':checked')).toEqual(expected);
  });

  it.each([
    [EDetailLevel.Service, []],
    [EDetailLevel.Endpoint, []],
    [EDetailLevel.Span, ['Split by instance', 'Combine repeated nodes', 'Auto', 'Left to right', 'Top down']],
  ])('disables at the level "%s" the controls %j', async (detailLevel, expected) => {
    const { popover } = await openPopover({ detailLevel });

    expect(labelsOf(popover, ':disabled')).toEqual(expected);
  });

  it.each<[string, Partial<TTraceGraphOptions>, keyof TTraceGraphOptions, unknown]>([
    ['Spans', {}, 'detailLevel', EDetailLevel.Span],
    ['Split by instance', {}, 'splitByInstance', true],
    ['Split by instance', { splitByInstance: true }, 'splitByInstance', false],
    ['Combine repeated nodes', {}, 'combineRepeatedNodes', true],
    ['Combine repeated nodes', { combineRepeatedNodes: true }, 'combineRepeatedNodes', false],
    ['Time', {}, 'colorBy', EColorBy.Time],
    ['Call order', {}, 'showCallOrder', true],
    ['Call order', { showCallOrder: true }, 'showCallOrder', false],
    ['Top down', {}, 'direction', EGraphDirection.TopDown],
    ['Comfortable', {}, 'spacing', EGraphSpacing.Comfortable],
  ])('on a click on "%s" with the options %j, sets %s to %s', async (label, options, name, value) => {
    const { setOption, popover } = await openPopover(options);

    await userEvent.click(within(popover).getByLabelText(label, { selector: 'input' }));

    expect(setOption.mock.calls).toEqual([[name, value]]);
  });

  describe('the "Set as my default" action', () => {
    const saveButton = () => screen.getByRole('button', { name: 'Set as my default' });
    const displayButton = () => screen.getByRole('button', { name: 'Display' });

    it('takes the focus and saves nothing on a click while the URL overrides no saved option', async () => {
      const { saveUrlOptions } = await openPopover();

      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(saveButton());

      expect(saveButton()).toHaveFocus();
      expect(saveUrlOptions).not.toHaveBeenCalled();
    });

    it('saves once when Enter is pressed twice, keeps the focus and leaves the popover open', async () => {
      const onSave = vi.fn();
      const user = userEvent.setup();
      render(<PopoverThatSavesOnce onSave={onSave} />);
      await user.tab();
      await user.keyboard('{Enter}');
      const lastOption = (await screen.findAllByRole('radio')).at(-1)!;
      lastOption.focus();
      await user.tab();
      expect(saveButton()).toHaveFocus();

      await user.keyboard('{Enter}');
      await user.keyboard('{Enter}');

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      expect(saveButton()).toHaveFocus();
      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
    });

    it('saves on a click of the pointer, and leaves the popover open', async () => {
      const onSave = vi.fn();
      const user = userEvent.setup();
      render(<PopoverThatSavesOnce onSave={onSave} />);
      await user.hover(displayButton());
      await screen.findByRole('group', { name: 'Nodes' });
      expect(saveButton()).toHaveAttribute('aria-disabled', 'false');

      await user.click(saveButton());

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
    });
  });
});
