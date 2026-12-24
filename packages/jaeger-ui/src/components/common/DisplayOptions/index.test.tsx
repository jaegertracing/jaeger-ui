// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import DisplayOptions, { EDisplayGroup } from '.';
import DisplayOption from './DisplayOption';

// The time after which the popover closes once the pointer has left the button or the popover.
const HOVER_LEAVE_DELAY_MS = 100;

async function openAndGetGroupHeadings(): Promise<(string | null)[]> {
  fireEvent.mouseEnter(screen.getByText('Display'));
  const popover = await screen.findByRole('tooltip');
  return within(popover)
    .getAllByRole('group')
    .map(group => group.firstElementChild!.textContent);
}

describe('DisplayOptions', () => {
  // The document of jsdom reports that it does not have the focus while a blur event is dispatched. A browser
  // reports that only when its window lost the focus, so the tests give the answer of a browser.
  beforeEach(() => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the button without the popover until the pointer is over it', () => {
    render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);

    expect(screen.getByText('Display')).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('adds the class of the view to the button', () => {
    render(<DisplayOptions className="view-class" groups={{}} />);

    expect(screen.getByText('Display')).toHaveClass('DisplayOptions', 'view-class');
  });

  it('shows the popover title, and the heading and content of each group', async () => {
    render(
      <DisplayOptions
        groups={{
          [EDisplayGroup.Nodes]: <span>node options</span>,
          [EDisplayGroup.ColorBy]: <span>color options</span>,
        }}
      />
    );

    fireEvent.mouseEnter(screen.getByText('Display'));
    const popover = await screen.findByRole('tooltip');

    expect(within(popover).getByText('Display')).toBeInTheDocument();
    const nodesGroup = within(popover).getByRole('group', { name: 'Nodes' });
    expect(within(nodesGroup).getByText('node options')).toBeInTheDocument();
    const colorByGroup = within(popover).getByRole('group', { name: 'Color by' });
    expect(within(colorByGroup).getByText('color options')).toBeInTheDocument();
  });

  it('shows the heading of a group before its options', async () => {
    render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);

    fireEvent.mouseEnter(screen.getByText('Display'));
    const group = await screen.findByRole('group', { name: 'Nodes' });

    expect(Array.from(group.children, child => child.textContent)).toEqual(['Nodes', 'node options']);
  });

  it('orders the groups as EDisplayGroup declares them, whatever the order of the keys', async () => {
    render(
      <DisplayOptions
        groups={{
          [EDisplayGroup.Layout]: <span>layout options</span>,
          [EDisplayGroup.Annotations]: <span>annotation options</span>,
          [EDisplayGroup.ColorBy]: <span>color options</span>,
          [EDisplayGroup.GraphDensity]: <span>density options</span>,
          [EDisplayGroup.Nodes]: <span>node options</span>,
        }}
      />
    );

    expect(await openAndGetGroupHeadings()).toEqual([
      'Nodes',
      'Graph density',
      'Color by',
      'Annotations',
      'Layout',
    ]);
  });

  it('renders no group that the view does not pass', async () => {
    render(
      <DisplayOptions
        groups={{
          [EDisplayGroup.Layout]: <span>layout options</span>,
          [EDisplayGroup.ColorBy]: undefined,
          [EDisplayGroup.Nodes]: <span>node options</span>,
        }}
      />
    );

    expect(await openAndGetGroupHeadings()).toEqual(['Nodes', 'Layout']);
  });

  describe('with a footer', () => {
    async function openAndGetTextOfGroupsAndFooter(): Promise<(string | null)[]> {
      fireEvent.mouseEnter(screen.getByText('Display'));
      const firstGroup = await screen.findByRole('group', { name: 'Nodes' });
      return Array.from(firstGroup.parentElement!.children, child => child.textContent);
    }

    it('shows the footer under the last group', async () => {
      render(
        <DisplayOptions
          footer={<span>footer content</span>}
          groups={{
            [EDisplayGroup.Nodes]: <span>node options</span>,
            [EDisplayGroup.Layout]: <span>layout options</span>,
          }}
        />
      );

      expect(await openAndGetTextOfGroupsAndFooter()).toEqual([
        'Nodesnode options',
        'Layoutlayout options',
        'footer content',
      ]);
    });

    it('shows nothing under the last group when the view passes no footer', async () => {
      render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);

      expect(await openAndGetTextOfGroupsAndFooter()).toEqual(['Nodesnode options']);
    });

    it('moves the focus on Tab from the last option to the footer', async () => {
      const user = userEvent.setup();
      render(
        <DisplayOptions
          footer={<button type="button">footer action</button>}
          groups={{ [EDisplayGroup.Nodes]: <input aria-label="node option" type="checkbox" /> }}
        />
      );
      await user.tab();
      await user.keyboard('{Enter}');
      await screen.findByRole('group', { name: 'Nodes' });

      await user.tab();
      await user.tab();

      expect(screen.getByRole('button', { name: 'footer action' })).toHaveFocus();
    });
  });

  describe('with the keyboard', () => {
    const groups = { [EDisplayGroup.Nodes]: <input aria-label="node option" type="checkbox" /> };

    it('moves the focus to the button on Tab', async () => {
      const user = userEvent.setup();
      render(<DisplayOptions groups={groups} />);

      await user.tab();

      const button = screen.getByRole('button', { name: 'Display' });
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it.each(['{Enter}', ' '])('opens the popover when the key "%s" is pressed on the button', async key => {
      const user = userEvent.setup();
      render(<DisplayOptions groups={groups} />);

      await user.tab();
      await user.keyboard(key);

      expect(await screen.findByRole('group', { name: 'Nodes' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Display' })).toHaveAttribute('aria-expanded', 'true');
    });

    it('moves the focus on Tab from the button to an option, which Space toggles', async () => {
      const user = userEvent.setup();
      render(<DisplayOptions groups={groups} />);

      await user.tab();
      await user.keyboard('{Enter}');
      await user.tab();

      const option = screen.getByRole('checkbox', { name: 'node option' });
      expect(option).toHaveFocus();
      expect(option).not.toBeChecked();
      await user.keyboard(' ');
      expect(option).toBeChecked();
      expect(screen.getByRole('button', { name: 'Display' })).toHaveAttribute('aria-expanded', 'true');
    });

    it('closes the popover on Escape and returns the focus from the option to the button', async () => {
      const user = userEvent.setup();
      render(<DisplayOptions groups={groups} />);

      await user.tab();
      await user.keyboard('{Enter}');
      await user.tab();
      expect(screen.getByRole('checkbox', { name: 'node option' })).toHaveFocus();
      await user.keyboard('{Escape}');

      const button = screen.getByRole('button', { name: 'Display' });
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('closes the popover when Tab moves the focus past the last option', async () => {
      const user = userEvent.setup();
      render(
        <>
          <DisplayOptions groups={groups} />
          <button type="button">next control</button>
        </>
      );

      await user.tab();
      await user.keyboard('{Enter}');
      await user.tab();
      await user.tab();

      expect(screen.getByRole('button', { name: 'next control' })).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Display' })).toHaveAttribute('aria-expanded', 'false');
    });

    describe('when an option loses the focus to no element', () => {
      async function openAndFocusOption(): Promise<{ button: HTMLElement; option: HTMLElement }> {
        const user = userEvent.setup();
        render(<DisplayOptions groups={groups} />);
        await user.tab();
        await user.keyboard('{Enter}');
        await user.tab();
        const option = screen.getByRole('checkbox', { name: 'node option' });
        expect(option).toHaveFocus();
        return { button: screen.getByRole('button', { name: 'Display' }), option };
      }

      it('keeps the popover open while the pointer is over the popover', async () => {
        const { button, option } = await openAndFocusOption();
        const container = button.parentElement as HTMLElement;
        vi.spyOn(container, 'matches').mockImplementation(selector => selector === ':hover');

        fireEvent.blur(option);

        expect(button).toHaveAttribute('aria-expanded', 'true');
      });

      it('keeps the popover open and the focus on the option when the document loses the focus', async () => {
        const { button, option } = await openAndFocusOption();
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);

        fireEvent.blur(option);

        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(option).toHaveFocus();
      });
    });

    describe('when the pointer leaves the popover while an option has the focus', () => {
      async function openFocusOptionAndLeavePopover(): Promise<{ button: HTMLElement; option: HTMLElement }> {
        const user = userEvent.setup();
        render(<DisplayOptions groups={groups} />);
        await user.tab();
        await user.keyboard('{Enter}');
        await user.tab();
        const option = screen.getByRole('checkbox', { name: 'node option' });
        expect(option).toHaveFocus();
        vi.useFakeTimers();
        fireEvent.mouseLeave(screen.getByRole('tooltip'));
        return { button: screen.getByRole('button', { name: 'Display' }), option };
      }

      it('keeps the popover open and the focus on the option when the document then loses the focus', async () => {
        const { button, option } = await openFocusOptionAndLeavePopover();
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        fireEvent.blur(option);

        act(() => {
          vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
        });

        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(option).toHaveFocus();
      });

      it('closes the popover and returns the focus to the button when the document keeps the focus', async () => {
        const { button } = await openFocusOptionAndLeavePopover();

        act(() => {
          vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
        });

        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(button).toHaveFocus();
      });
    });

    it('closes the popover when the pointer leaves while the button has the focus and the document does not', async () => {
      vi.useFakeTimers();
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<DisplayOptions groups={groups} />);
      const button = screen.getByRole('button', { name: 'Display' });

      await user.tab();
      await user.keyboard('{Enter}');
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute('aria-expanded', 'true');
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      fireEvent.mouseLeave(button);
      act(() => {
        vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
      });

      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    describe('when a key is pressed on the button just after the pointer left it', () => {
      it.each(['{Enter}', ' '])('opens the popover and keeps it open for the key "%s"', async key => {
        vi.useFakeTimers();
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        render(<DisplayOptions groups={groups} />);
        const button = screen.getByRole('button', { name: 'Display' });

        await user.tab();
        fireEvent.mouseLeave(button);
        await user.keyboard(key);
        act(() => {
          vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
        });

        expect(button).toHaveAttribute('aria-expanded', 'true');
      });

      it('keeps open the popover that the pointer opened', async () => {
        vi.useFakeTimers();
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        render(<DisplayOptions groups={groups} />);
        const button = screen.getByRole('button', { name: 'Display' });

        await user.tab();
        fireEvent.mouseEnter(button);
        act(() => {
          vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
        });
        expect(button).toHaveAttribute('aria-expanded', 'true');
        fireEvent.mouseLeave(button);
        await user.keyboard('{Enter}');
        act(() => {
          vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
        });

        expect(button).toHaveAttribute('aria-expanded', 'true');
      });
    });
  });

  it('closes the popover when the pointer leaves the button after a click', async () => {
    vi.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);
    const button = screen.getByRole('button', { name: 'Display' });

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseLeave(button);
    act(() => {
      vi.advanceTimersByTime(HOVER_LEAVE_DELAY_MS);
    });

    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  describe('with options that have a description', () => {
    const groups = {
      [EDisplayGroup.Nodes]: (
        <>
          <DisplayOption description="Describes the first option.">
            <input aria-label="first option" type="checkbox" />
          </DisplayOption>
          <DisplayOption description="Describes the second option.">
            <input aria-label="second option" type="checkbox" />
          </DisplayOption>
        </>
      ),
    };
    const displayButton = () => screen.getByRole('button', { name: 'Display' });

    async function openAndFocusFirstHelpIcon(): Promise<ReturnType<typeof userEvent.setup>> {
      const user = userEvent.setup();
      render(<DisplayOptions groups={groups} />);
      await user.tab();
      await user.keyboard('{Enter}');
      await user.tab();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Help: first option' })).toHaveFocus();
      expect(await screen.findByText('Describes the first option.')).toBeInTheDocument();
      return user;
    }

    it('moves the focus on Tab from each option to its help icon, and the popover stays open', async () => {
      const user = await openAndFocusFirstHelpIcon();

      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
      await user.tab();
      expect(screen.getByRole('checkbox', { name: 'second option' })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Help: second option' })).toHaveFocus();
      expect(await screen.findByText('Describes the second option.')).toBeInTheDocument();
      expect(displayButton()).toHaveAttribute('aria-expanded', 'true');
    });

    // jsdom does not compute :hover, so the test asserts where the tooltip is in the document, and not that the
    // popover stays open when a press on the tooltip takes the focus from an option.
    it('puts the tooltip of a help icon inside the element whose hover keeps the popover open', async () => {
      await openAndFocusFirstHelpIcon();

      expect(displayButton().parentElement).toContainElement(screen.getByText('Describes the first option.'));
    });

    it('closes the popover and returns the focus to the button when Escape reaches the popover from a help icon', async () => {
      const user = await openAndFocusFirstHelpIcon();

      await user.keyboard('{Escape}');

      expect(displayButton()).toHaveAttribute('aria-expanded', 'false');
      expect(displayButton()).toHaveFocus();
    });
  });

  it('keeps the popover open when the button is clicked while the pointer is over it', async () => {
    const user = userEvent.setup();
    render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);

    const button = screen.getByRole('button', { name: 'Display' });
    await user.hover(button);
    expect(await screen.findByRole('group', { name: 'Nodes' })).toBeInTheDocument();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('group', { name: 'Nodes' })).toBeInTheDocument();
  });
});
