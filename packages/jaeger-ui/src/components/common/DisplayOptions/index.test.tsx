// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import DisplayOptions, { EDisplayGroup } from '.';

async function openAndGetGroupHeadings(): Promise<(string | null)[]> {
  fireEvent.mouseEnter(screen.getByText('Display'));
  const table = await screen.findByRole('table');
  return within(table)
    .getAllByRole('row')
    .map(row => within(row).getAllByRole('cell')[0].textContent);
}

describe('DisplayOptions', () => {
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
});
