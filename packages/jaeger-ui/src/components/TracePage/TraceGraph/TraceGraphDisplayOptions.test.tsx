// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

async function openPopover(options: Partial<TTraceGraphOptions> = {}, urlOverridesSavedOptions = false) {
  const setOption = vi.fn();
  const saveUrlOptions = vi.fn();
  render(
    <TraceGraphDisplayOptions
      options={{ ...DEFAULT_TRACE_GRAPH_OPTIONS, ...options }}
      setOption={setOption}
      urlOverridesSavedOptions={urlOverridesSavedOptions}
      saveUrlOptions={saveUrlOptions}
    />
  );
  fireEvent.mouseEnter(screen.getByText('Display'));
  const popover = await screen.findByRole('tooltip');
  const [nodesGroup, colorByGroup, annotationsGroup, layoutGroup] = within(popover).getAllByRole('group');
  return { setOption, saveUrlOptions, popover, nodesGroup, colorByGroup, annotationsGroup, layoutGroup };
}

// Draws the popover as the Trace Graph does: once the action has saved, the URL overrides no saved option.
function PopoverThatSavesOnce({ onSave }: { onSave: () => void }) {
  const [urlOverridesSavedOptions, setUrlOverridesSavedOptions] = React.useState(true);
  const saveUrlOptions = () => {
    onSave();
    setUrlOverridesSavedOptions(false);
  };
  return (
    <TraceGraphDisplayOptions
      options={DEFAULT_TRACE_GRAPH_OPTIONS}
      setOption={() => {}}
      urlOverridesSavedOptions={urlOverridesSavedOptions}
      saveUrlOptions={saveUrlOptions}
    />
  );
}

function labelsOf(group: HTMLElement, role: 'radio' | 'checkbox'): (string | null)[] {
  return within(group)
    .getAllByRole(role)
    .map(input => input.closest('label')!.textContent);
}

// Returns the text of the tooltip that the help icon of the named option shows under the pointer. The popover
// is a tooltip too, so the tooltip of the icon is the one that does not hold the group.
async function descriptionBehindHelpIcon(group: HTMLElement, optionName: string): Promise<string | null> {
  const helpTooltips = () => screen.getAllByRole('tooltip').filter(tooltip => !tooltip.contains(group));
  expect(helpTooltips()).toHaveLength(0);
  await userEvent.hover(within(group).getByRole('button', { name: `Help: ${optionName}` }));
  await waitFor(() => expect(helpTooltips()).toHaveLength(1));
  return helpTooltips()[0].textContent;
}

describe('<TraceGraphDisplayOptions>', () => {
  it('shows the levels and the split in the Nodes group, and the colorings in the Color by group', async () => {
    const { nodesGroup, colorByGroup } = await openPopover();

    expect(within(nodesGroup).getByText('Nodes')).toBeInTheDocument();
    expect(labelsOf(nodesGroup, 'radio')).toEqual(['Services', 'Endpoints', 'Spans']);
    expect(labelsOf(nodesGroup, 'checkbox')).toEqual(['Split by instance', 'Combine repeated nodes']);
    expect(within(colorByGroup).getByText('Color by')).toBeInTheDocument();
    expect(labelsOf(colorByGroup, 'radio')).toEqual(['Service', 'Time', 'Self time']);
  });

  it('explains the split by instance behind a help icon', async () => {
    const { nodesGroup } = await openPopover();

    expect(await descriptionBehindHelpIcon(nodesGroup, 'Split by instance')).toBe(
      'Draws each instance of a service as its own node.'
    );
  });

  it('explains the combining of repeated nodes behind a help icon', async () => {
    const { nodesGroup } = await openPopover();

    expect(await descriptionBehindHelpIcon(nodesGroup, 'Combine repeated nodes')).toBe(
      'Draws a service or an endpoint as one node, whichever node called it.'
    );
  });

  it('shows the spacing in the Layout group, with its name, its help icon and "Compact" chosen', async () => {
    const { layoutGroup } = await openPopover();

    expect(within(layoutGroup).getByText('Layout')).toBeInTheDocument();
    expect(within(layoutGroup).getByText('Spacing')).toBeInTheDocument();
    const spacingGroup = within(layoutGroup).getByRole('radiogroup', { name: 'Spacing' });
    expect(labelsOf(spacingGroup, 'radio')).toEqual(['Compact', 'Comfortable']);
    expect(within(layoutGroup).getByLabelText('Compact')).toBeChecked();
    expect(await descriptionBehindHelpIcon(layoutGroup, 'Spacing')).toBe(
      'Sets how much space the layout leaves between the nodes.'
    );
  });

  it('shows the direction before the spacing in the Layout group', async () => {
    const { layoutGroup } = await openPopover();

    expect(
      within(layoutGroup)
        .getAllByRole('radiogroup')
        .map(group => group.getAttribute('aria-label'))
    ).toEqual(['Direction', 'Spacing']);
  });

  it('checks the spacing of the options, and sets the spacing that the user chooses', async () => {
    const { setOption, layoutGroup } = await openPopover({ spacing: EGraphSpacing.Comfortable });
    expect(within(layoutGroup).getByLabelText('Comfortable')).toBeChecked();
    expect(within(layoutGroup).getByLabelText('Compact')).not.toBeChecked();

    await userEvent.click(within(layoutGroup).getByLabelText('Compact'));

    expect(setOption.mock.calls).toEqual([['spacing', EGraphSpacing.Compact]]);
  });

  it('enables the spacing at the Span level', async () => {
    const { layoutGroup } = await openPopover({ detailLevel: EDetailLevel.Span });

    within(within(layoutGroup).getByRole('radiogroup', { name: 'Spacing' }))
      .getAllByRole('radio')
      .forEach(radio => expect(radio).toBeEnabled());
  });

  it('checks the controls of the current options', async () => {
    const { nodesGroup, colorByGroup } = await openPopover({
      detailLevel: EDetailLevel.Endpoint,
      splitByInstance: true,
      colorBy: EColorBy.SelfTime,
    });

    expect(within(nodesGroup).getByLabelText('Endpoints')).toBeChecked();
    expect(within(nodesGroup).getByLabelText('Services')).not.toBeChecked();
    expect(within(nodesGroup).getByRole('checkbox', { name: 'Split by instance' })).toBeChecked();
    expect(within(colorByGroup).getByLabelText('Self time')).toBeChecked();
  });

  it.each([EDetailLevel.Service, EDetailLevel.Endpoint])(
    'enables the split by instance at the %s level',
    async detailLevel => {
      const { nodesGroup } = await openPopover({ detailLevel });

      expect(within(nodesGroup).getByRole('checkbox', { name: 'Split by instance' })).toBeEnabled();
    }
  );

  it('disables the split by instance at the Span level', async () => {
    const { nodesGroup } = await openPopover({ detailLevel: EDetailLevel.Span });

    expect(within(nodesGroup).getByRole('checkbox', { name: 'Split by instance' })).toBeDisabled();
  });

  it.each([EDetailLevel.Service, EDetailLevel.Endpoint])(
    'enables the combining of repeated nodes at the %s level',
    async detailLevel => {
      const { nodesGroup } = await openPopover({ detailLevel });

      expect(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' })).toBeEnabled();
      expect(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' })).not.toBeChecked();
    }
  );

  it('disables the combining of repeated nodes at the Span level', async () => {
    const { nodesGroup } = await openPopover({ detailLevel: EDetailLevel.Span });

    expect(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' })).toBeDisabled();
  });

  it('turns the combining of repeated nodes on', async () => {
    const { setOption, nodesGroup } = await openPopover();

    await userEvent.click(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' }));

    expect(setOption.mock.calls).toEqual([['combineRepeatedNodes', true]]);
  });

  it('checks the combining of repeated nodes when it is on, and turns it off', async () => {
    const { setOption, nodesGroup } = await openPopover({ combineRepeatedNodes: true });
    expect(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' })).toBeChecked();

    await userEvent.click(within(nodesGroup).getByRole('checkbox', { name: 'Combine repeated nodes' }));

    expect(setOption.mock.calls).toEqual([['combineRepeatedNodes', false]]);
  });

  it('sets the option that the user changes', async () => {
    const { setOption, nodesGroup, colorByGroup } = await openPopover();

    await userEvent.click(within(nodesGroup).getByLabelText('Spans'));
    await userEvent.click(within(nodesGroup).getByRole('checkbox', { name: 'Split by instance' }));
    await userEvent.click(within(colorByGroup).getByLabelText('Time'));

    expect(setOption.mock.calls).toEqual([
      ['detailLevel', EDetailLevel.Span],
      ['splitByInstance', true],
      ['colorBy', EColorBy.Time],
    ]);
  });

  describe('the "Set as my default" action', () => {
    const saveButton = () => screen.getByRole('button', { name: 'Set as my default' });
    const displayButton = () => screen.getByRole('button', { name: 'Display' });

    // Opens the popover of a view that has options to save, and moves the focus to the action with Tab.
    async function openPopoverAndFocusSaveButton() {
      const onSave = vi.fn();
      const user = userEvent.setup();
      render(<PopoverThatSavesOnce onSave={onSave} />);
      await user.tab();
      await user.keyboard('{Enter}');
      const lastOption = (await screen.findAllByRole('radio')).at(-1)!;
      lastOption.focus();
      await user.tab();
      expect(saveButton()).toHaveFocus();
      return { onSave, user };
    }

    it('is under the groups and saves the options of the URL when it is clicked', async () => {
      const { saveUrlOptions, popover, colorByGroup } = await openPopover({}, true);

      expect(colorByGroup.compareDocumentPosition(saveButton())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(popover).toContainElement(saveButton());
      expect(saveButton()).toHaveAttribute('aria-disabled', 'false');
      await userEvent.click(saveButton());

      expect(saveUrlOptions).toHaveBeenCalledTimes(1);
    });

    it('is disabled and saves nothing on a click while the URL overrides no saved option', async () => {
      const { saveUrlOptions } = await openPopover();

      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(saveButton());

      expect(saveUrlOptions).not.toHaveBeenCalled();
    });

    it('takes the focus while it is disabled', async () => {
      await openPopover();

      expect(saveButton()).toBeEnabled();
      saveButton().focus();

      expect(saveButton()).toHaveFocus();
    });

    it('explains behind a help icon what it saves', async () => {
      const { popover } = await openPopover({}, true);

      await userEvent.hover(within(popover).getByRole('button', { name: 'Help: Set as my default' }));

      expect(
        await screen.findByText(
          'Saves the options in the URL of this page as your defaults for other traces in this browser.'
        )
      ).toBeInTheDocument();
    });

    it('keeps the focus and leaves the popover open once Enter has saved', async () => {
      const { onSave, user } = await openPopoverAndFocusSaveButton();

      await user.keyboard('{Enter}');

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      expect(saveButton()).toHaveFocus();
      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
    });

    it('saves once when Enter is pressed twice', async () => {
      const { onSave, user } = await openPopoverAndFocusSaveButton();

      await user.keyboard('{Enter}');
      await user.keyboard('{Enter}');

      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('closes the popover on Escape after Enter has saved, and returns the focus to the Display button', async () => {
      const { user } = await openPopoverAndFocusSaveButton();
      await user.keyboard('{Enter}');

      await user.keyboard('{Escape}');

      expect(displayButton()).toHaveAttribute('aria-expanded', 'false');
      expect(displayButton()).toHaveFocus();
    });

    it('leaves the popover open once a pointer click has saved', async () => {
      const onSave = vi.fn();
      const user = userEvent.setup();
      render(<PopoverThatSavesOnce onSave={onSave} />);
      await user.hover(displayButton());
      await screen.findByRole('group', { name: 'Nodes' });

      await user.click(saveButton());

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it('shows the call order in the Annotations group, after the Color by group', async () => {
    const { annotationsGroup } = await openPopover();

    expect(within(annotationsGroup).getByText('Annotations')).toBeInTheDocument();
    expect(labelsOf(annotationsGroup, 'checkbox')).toEqual(['Call order']);
  });

  it('explains the call order behind a help icon', async () => {
    const { annotationsGroup } = await openPopover();

    expect(await descriptionBehindHelpIcon(annotationsGroup, 'Call order')).toBe(
      'Numbers the nodes in the order in which they were first called.'
    );
  });

  it.each([
    ['the Service level', EDetailLevel.Service],
    ['the Span level', EDetailLevel.Span],
  ])('turns the call order on at %s', async (_description, detailLevel) => {
    const { setOption, annotationsGroup } = await openPopover({ detailLevel });
    expect(within(annotationsGroup).getByRole('checkbox', { name: 'Call order' })).not.toBeChecked();

    await userEvent.click(within(annotationsGroup).getByRole('checkbox', { name: 'Call order' }));

    expect(setOption.mock.calls).toEqual([['showCallOrder', true]]);
  });

  it('turns the call order off', async () => {
    const { setOption, annotationsGroup } = await openPopover({ showCallOrder: true });
    expect(within(annotationsGroup).getByRole('checkbox', { name: 'Call order' })).toBeChecked();

    await userEvent.click(within(annotationsGroup).getByRole('checkbox', { name: 'Call order' }));

    expect(setOption.mock.calls).toEqual([['showCallOrder', false]]);
  });

  it('shows the direction in the Layout group, after the Annotations group, with "Auto" chosen', async () => {
    const { layoutGroup } = await openPopover();

    expect(within(layoutGroup).getByText('Layout')).toBeInTheDocument();
    expect(within(layoutGroup).getByText('Direction')).toBeInTheDocument();
    const directionGroup = within(layoutGroup).getByRole('radiogroup', { name: 'Direction' });
    expect(labelsOf(directionGroup, 'radio')).toEqual(['Auto', 'Left to right', 'Top down']);
    expect(within(layoutGroup).getByLabelText('Auto')).toBeChecked();
  });

  it('explains the direction that "Auto" chooses behind a help icon', async () => {
    const { layoutGroup } = await openPopover();

    expect(await descriptionBehindHelpIcon(layoutGroup, 'Direction')).toBe(
      'Auto lays the graph out left to right, and top down while repeated nodes are combined.'
    );
  });

  it('checks the direction of the options, and sets the direction that the user chooses', async () => {
    const { setOption, layoutGroup } = await openPopover({ direction: EGraphDirection.TopDown });
    expect(within(layoutGroup).getByLabelText('Top down')).toBeChecked();
    expect(within(layoutGroup).getByLabelText('Auto')).not.toBeChecked();

    await userEvent.click(within(layoutGroup).getByLabelText('Left to right'));
    await userEvent.click(within(layoutGroup).getByLabelText('Auto'));

    expect(setOption.mock.calls).toEqual([
      ['direction', EGraphDirection.LeftToRight],
      ['direction', EGraphDirection.Auto],
    ]);
  });

  it.each([EDetailLevel.Service, EDetailLevel.Endpoint])(
    'enables the direction at the %s level',
    async detailLevel => {
      const { layoutGroup } = await openPopover({ detailLevel });

      within(within(layoutGroup).getByRole('radiogroup', { name: 'Direction' }))
        .getAllByRole('radio')
        .forEach(radio => expect(radio).toBeEnabled());
    }
  );

  it('disables the direction at the Span level and keeps the chosen direction checked', async () => {
    const { layoutGroup } = await openPopover({
      detailLevel: EDetailLevel.Span,
      direction: EGraphDirection.TopDown,
    });

    within(within(layoutGroup).getByRole('radiogroup', { name: 'Direction' }))
      .getAllByRole('radio')
      .forEach(radio => expect(radio).toBeDisabled());
    expect(within(layoutGroup).getByLabelText('Top down')).toBeChecked();
  });
});
