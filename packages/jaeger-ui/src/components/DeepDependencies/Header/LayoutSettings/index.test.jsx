// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';

import LayoutSettings, { densityOptions } from '.';
import * as track from '../../index.track';
import { EDdgDensity } from '../../../../model/ddg/types';

const mockPopover = jest.fn();

vi.mock('antd', async () => {
  const antd = await vi.importActual('antd');
  return {
    ...antd,
    Popover: props => {
      mockPopover(props);
      return <div data-testid="popover-content">{props.content}</div>;
    },
  };
});

describe('LayoutSettings', () => {
  const props = {
    density: EDdgDensity.PreventPathEntanglement,
    setDensity: jest.fn(),
    showOperations: true,
    toggleShowOperations: jest.fn(),
  };

  const densityIdx = densityOptions.findIndex(({ option }) => option === props.density);

  let trackDensityChangeSpy;
  let trackToggleShowOpSpy;

  beforeAll(() => {
    trackDensityChangeSpy = jest.spyOn(track, 'trackDensityChange');
    trackToggleShowOpSpy = jest.spyOn(track, 'trackToggleShowOp');
  });

  beforeEach(() => {
    jest.clearAllMocks();

    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
      },
      writable: true,
    });
  });

  it('uses value found in localStorage', () => {
    localStorage.setItem = jest.fn();
    localStorage.getItem = jest.fn().mockReturnValue(EDdgDensity.OnePerLevel);

    render(<LayoutSettings {...props} />);

    expect(localStorage.getItem).toHaveBeenCalledWith('ddg.layout.density');
    expect(props.setDensity).toHaveBeenCalledWith(EDdgDensity.OnePerLevel);
  });

  it('records new selection in localStorage', () => {
    localStorage.setItem = jest.fn();
    const newIdx = 2;
    const newDensity = densityOptions[newIdx].option;

    render(<LayoutSettings {...props} />);
    const popoverContent = screen.getByTestId('popover-content');
    const radioButtons = popoverContent.querySelectorAll('input[type="radio"]');

    fireEvent.click(radioButtons[newIdx]);

    expect(localStorage.setItem).toHaveBeenCalledWith('ddg.layout.density', newDensity);
  });

  it('renders each densityOption', () => {
    render(<LayoutSettings {...props} />);

    const popoverContent = screen.getByTestId('popover-content');
    const radioButtons = popoverContent.querySelectorAll('input[type="radio"]');

    expect(radioButtons.length).toBe(densityOptions.length);
    expect(radioButtons[densityIdx].checked).toBe(true);
  });

  it('updates density and tracks its change', () => {
    const newIdx = 1;
    const newDensity = densityOptions[newIdx].option;

    render(<LayoutSettings {...props} />);
    const popoverContent = screen.getByTestId('popover-content');
    const radioButtons = popoverContent.querySelectorAll('input[type="radio"]');

    fireEvent.click(radioButtons[newIdx]);

    expect(props.setDensity).toHaveBeenCalledWith(newDensity);
    expect(trackDensityChangeSpy).toHaveBeenCalledWith(props.density, newDensity, densityOptions);
  });

  it('no-ops if current density is selected', () => {
    localStorage.setItem = jest.fn();

    render(<LayoutSettings {...props} />);
    const popoverContent = screen.getByTestId('popover-content');
    const radioButtons = popoverContent.querySelectorAll('input[type="radio"]');

    fireEvent.click(radioButtons[densityIdx]);

    expect(props.setDensity).not.toHaveBeenCalled();
    expect(trackDensityChangeSpy).not.toHaveBeenCalled();
  });

  it('renders showOperations checkbox', () => {
    render(<LayoutSettings {...props} />);

    const popoverContent = screen.getByTestId('popover-content');
    const checkbox = popoverContent.querySelector('input[type="checkbox"]');

    expect(checkbox.checked).toBe(props.showOperations);

    const showOperations = !props.showOperations;
    render(<LayoutSettings {...props} showOperations={showOperations} />);

    const updatedPopoverContent = screen.getAllByTestId('popover-content')[1];
    const updatedCheckbox = updatedPopoverContent.querySelector('input[type="checkbox"]');

    expect(updatedCheckbox.checked).toBe(showOperations);
  });

  it('toggles showOperation and tracks its toggle', () => {
    const checked = !props.showOperations;

    render(<LayoutSettings {...props} />);
    const popoverContent = screen.getByTestId('popover-content');
    const checkbox = popoverContent.querySelector('input[type="checkbox"]');

    fireEvent.click(checkbox);

    expect(props.toggleShowOperations).toHaveBeenCalledWith(checked);
    expect(trackToggleShowOpSpy).toHaveBeenCalledWith(checked);
  });

  it('renders Popover with arrow prop pointing at center', () => {
    mockPopover.mockClear();

    render(<LayoutSettings {...props} />);

    expect(mockPopover).toHaveBeenCalled();
    const popoverProps = mockPopover.mock.calls[0][0];
    expect(popoverProps.arrow).toEqual({ pointAtCenter: true });
    expect(popoverProps.placement).toBe('bottomLeft');
    expect(popoverProps.title).toBe('Display');
  });

  it('shows the name of an option and keeps its description behind a help icon', async () => {
    render(<LayoutSettings {...props} />);

    expect(screen.getByRole('checkbox', { name: 'Show operations' })).not.toBeNull();
    expect(screen.queryByText(/Controls whether or not the operations are considered/)).toBeNull();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Help: Show operations' }));
    expect(
      await screen.findByText(
        'Controls whether or not the operations are considered when creating nodes for the graph.'
      )
    ).not.toBeNull();

    expect(screen.getByRole('radio', { name: 'One resource per level' })).not.toBeNull();
    expect(screen.queryByText(/Represents each resource at most one time/)).toBeNull();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Help: One resource per level' }));
    expect(
      await screen.findByText(
        'Represents each resource at most one time for any given level, or number of hops, from the focal node.'
      )
    ).not.toBeNull();
  });

  it('puts the note of an option before its description', async () => {
    render(<LayoutSettings {...props} />);

    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Help: Separate internal from external' }));

    expect(
      await screen.findByText(
        'Most detailed – Each unique path to the focal node, both upstream and downstream, is represented, and internal nodes are kept separate from external nodes.'
      )
    ).not.toBeNull();
  });

  it('shows the checkbox under "Nodes", the radio buttons under "Graph density", and no other group', () => {
    render(<LayoutSettings {...props} />);

    const [nodesGroup, densityGroup, ...otherGroups] = screen.getAllByRole('group');
    expect(otherGroups).toEqual([]);
    expect(within(nodesGroup).getByText('Nodes')).not.toBeNull();
    expect(within(nodesGroup).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(nodesGroup).queryAllByRole('radio')).toEqual([]);
    expect(within(densityGroup).getByText('Graph density')).not.toBeNull();
    expect(within(densityGroup).getAllByRole('radio')).toHaveLength(densityOptions.length);
    expect(within(densityGroup).queryAllByRole('checkbox')).toEqual([]);
    expect(screen.queryByText('Color by')).toBeNull();
    expect(screen.queryByText('Annotations')).toBeNull();
    expect(screen.queryByText('Layout')).toBeNull();
  });
});
