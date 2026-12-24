// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import DisplayOption from './DisplayOption';

function renderOption() {
  render(
    <DisplayOption description="Draws one node per instance.">
      <label>
        <input type="checkbox" />
        Split by instance
      </label>
    </DisplayOption>
  );
}

describe('DisplayOption', () => {
  it('shows the control and no description until the user asks for it', () => {
    renderOption();

    expect(screen.getByRole('checkbox', { name: 'Split by instance' })).toBeInTheDocument();
    expect(screen.queryByText('Draws one node per instance.')).not.toBeInTheDocument();
  });

  it('names the help icon after the option', () => {
    renderOption();

    expect(screen.getByRole('button', { name: 'Help: Split by instance' })).toBeInTheDocument();
  });

  it('shows the description as a tooltip while the pointer is over the help icon', async () => {
    const user = userEvent.setup();
    renderOption();

    await user.hover(screen.getByRole('button'));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Draws one node per instance.');
  });

  it('opens the tooltip to the right of the help icon in a row without a name', async () => {
    const user = userEvent.setup();
    renderOption();

    await user.hover(screen.getByRole('button'));

    const tooltip = (await screen.findByRole('tooltip')).closest('.ant-tooltip');
    expect(tooltip).toHaveClass('ant-tooltip-placement-right');
  });

  it('shows the description as a tooltip when Tab moves the focus from the control to the help icon', async () => {
    const user = userEvent.setup();
    renderOption();

    await user.tab();
    expect(screen.getByRole('checkbox')).toHaveFocus();
    await user.tab();

    expect(screen.getByRole('button')).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Draws one node per instance.');
  });

  it('shows the name of an option that has one, then the help icon named after it, then the control', () => {
    render(
      <DisplayOption name="Spacing" description="Sets the space between the nodes.">
        <select aria-label="Spacing" />
      </DisplayOption>
    );

    const name = screen.getByText('Spacing');
    const helpIcon = screen.getByRole('button', { name: 'Help: Spacing' });
    const control = screen.getByRole('combobox', { name: 'Spacing' });
    expect(name.compareDocumentPosition(helpIcon)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(helpIcon.compareDocumentPosition(control)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('opens the tooltip above the help icon in a row that has a name', async () => {
    const user = userEvent.setup();
    render(
      <DisplayOption name="Spacing" description="Sets the space between the nodes.">
        <select aria-label="Spacing" />
      </DisplayOption>
    );

    await user.hover(screen.getByRole('button', { name: 'Help: Spacing' }));

    const tooltip = (await screen.findByRole('tooltip')).closest('.ant-tooltip');
    expect(tooltip).toHaveClass('ant-tooltip-placement-top');
  });
});
