// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import DisplayOptions, { EDisplayGroup } from '.';

// The time after which the popover closes once the pointer has left the button or the popover.
const HOVER_LEAVE_DELAY_MS = 100;

async function openAndGetGroupHeadings(): Promise<(string | null)[]> {
  fireEvent.mouseEnter(screen.getByText('Display'));
  const table = await screen.findByRole('table');
  return within(table)
    .getAllByRole('row')
    .map(row => within(row).getAllByRole('cell')[0].textContent);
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
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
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
    const tooltip = await screen.findByRole('tooltip');

    expect(within(tooltip).getByText('Display')).toBeInTheDocument();
    const [nodesRow, colorByRow] = within(tooltip).getAllByRole('row');
    expect(within(nodesRow).getByText('Nodes')).toBeInTheDocument();
    expect(within(nodesRow).getByText('node options')).toBeInTheDocument();
    expect(within(colorByRow).getByText('Color by')).toBeInTheDocument();
    expect(within(colorByRow).getByText('color options')).toBeInTheDocument();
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

  it('renders no row for a group that the view does not pass', async () => {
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

      expect(await screen.findByRole('table')).toBeInTheDocument();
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

  it('keeps the popover open when the button is clicked while the pointer is over it', async () => {
    const user = userEvent.setup();
    render(<DisplayOptions groups={{ [EDisplayGroup.Nodes]: <span>node options</span> }} />);

    const button = screen.getByRole('button', { name: 'Display' });
    await user.hover(button);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});
