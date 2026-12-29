// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

import defaultConfig from '../../../constants/default-config';
import { useConfig } from '../../../hooks/useConfig';
import { makeAttributes } from '../../../model/attributes';
import { makeOtelSpan } from '../../../utils/test/makeOtelSpan';
import TraceViewSettings from './TraceViewSettings';
import track from './KeyboardShortcutsHelp.track';
import { useDisplayedLayoutStore } from '../TraceTimelineViewer/store';

vi.mock('../../../hooks/useConfig', () => ({
  useConfig: vi.fn(() => defaultConfig),
}));
vi.mock('./KeyboardShortcutsHelp.track');
vi.mock('../keyboard-mappings', () => mockDefault({}));

const defaultProps = {
  detailPanelMode: 'inline',
  enableSidePanel: false,
  onDetailPanelModeToggle: jest.fn(),
  onTimelineToggle: jest.fn(),
  timelineBarsVisible: true,
};

describe('<TraceViewSettings>', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    vi.mocked(useConfig).mockReturnValue(defaultConfig);
  });

  it('renders the settings gear button with accessible label', () => {
    render(<TraceViewSettings {...defaultProps} />);
    const button = screen.getByRole('button', { name: /trace view settings/i });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('title', 'Trace view settings');
  });

  it('opens dropdown on click and shows "Show Timeline" item', async () => {
    render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    expect(await screen.findByText('Show Timeline')).toBeInTheDocument();
  });

  it('calls onTimelineToggle when "Show Timeline" is clicked', async () => {
    render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await userEvent.click(await screen.findByText('Show Timeline'));
    expect(defaultProps.onTimelineToggle).toHaveBeenCalledTimes(1);
  });

  it('does not show "Show Span in Sidebar" when enableSidePanel is false', async () => {
    render(<TraceViewSettings {...defaultProps} enableSidePanel={false} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await screen.findByText('Show Timeline');
    expect(screen.queryByText('Show Span in Sidebar')).not.toBeInTheDocument();
  });

  it('shows "Show Span in Sidebar" when enableSidePanel is true', async () => {
    render(<TraceViewSettings {...defaultProps} enableSidePanel />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    expect(await screen.findByText('Show Span in Sidebar')).toBeInTheDocument();
  });

  it('calls onDetailPanelModeToggle when "Show Span in Sidebar" is clicked', async () => {
    render(<TraceViewSettings {...defaultProps} enableSidePanel />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await userEvent.click(await screen.findByText('Show Span in Sidebar'));
    expect(defaultProps.onDetailPanelModeToggle).toHaveBeenCalledTimes(1);
  });

  it('tells screen readers whether the timeline and the sidebar are on', async () => {
    render(<TraceViewSettings {...defaultProps} enableSidePanel detailPanelMode="inline" />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    expect(
      await screen.findByRole('menuitemcheckbox', { name: 'Show Timeline', checked: true })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Show Span in Sidebar', checked: false })
    ).toBeInTheDocument();
  });

  describe('Collapse Empty Gaps', () => {
    beforeEach(() => {
      useDisplayedLayoutStore.setState({ collapseGapsEnabled: false });
    });

    function collapseGapsItem() {
      return screen.getByText('Collapse Empty Gaps').closest('[role="menuitemcheckbox"]');
    }

    it('is unchecked by default and checked while on', async () => {
      const { unmount } = render(<TraceViewSettings {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      await screen.findByText('Collapse Empty Gaps');
      expect(collapseGapsItem().querySelector('svg')).toBeNull();
      unmount();

      useDisplayedLayoutStore.setState({ collapseGapsEnabled: true });
      render(<TraceViewSettings {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      await screen.findByText('Collapse Empty Gaps');
      expect(collapseGapsItem().querySelector('svg')).not.toBeNull();
    });

    it('tells screen readers whether it is on, also when the setting is restored', async () => {
      const { unmount } = render(<TraceViewSettings {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      expect(
        await screen.findByRole('menuitemcheckbox', { name: 'Collapse Empty Gaps', checked: false })
      ).toBeInTheDocument();
      unmount();

      useDisplayedLayoutStore.setState({ collapseGapsEnabled: true });
      render(<TraceViewSettings {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      expect(
        await screen.findByRole('menuitemcheckbox', { name: 'Collapse Empty Gaps', checked: true })
      ).toBeInTheDocument();
    });

    it('toggles the preference when clicked', async () => {
      render(<TraceViewSettings {...defaultProps} />);
      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      await userEvent.click(await screen.findByText('Collapse Empty Gaps'));
      expect(useDisplayedLayoutStore.getState().collapseGapsEnabled).toBe(true);
    });
  });

  it('always shows "Keyboard Shortcuts" in the dropdown', async () => {
    render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    expect(await screen.findByText('Keyboard Shortcuts')).toBeInTheDocument();
  });

  it('opens the keyboard shortcuts modal and calls track() when "Keyboard Shortcuts" is clicked', async () => {
    render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await userEvent.click(await screen.findByText('Keyboard Shortcuts'));
    expect(track).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('returns the cached kbdTable on a second call to getHelpModal', async () => {
    const { unmount } = render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await userEvent.click(await screen.findByText('Keyboard Shortcuts'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    unmount();

    render(<TraceViewSettings {...defaultProps} />);
    await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
    await userEvent.click(await screen.findByText('Keyboard Shortcuts'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  describe('attribute columns picker', () => {
    const sampleSpans = [
      makeOtelSpan({
        spanID: 's1',
        attributes: makeAttributes([
          { key: 'http.method', value: 'GET' },
          { key: 'customer.id', value: 'c-1' },
        ]),
      }),
      makeOtelSpan({
        spanID: 's2',
        attributes: makeAttributes([{ key: 'http.method', value: 'POST' }]),
      }),
    ];

    it('lazily discovers trace attributes on open, selects existing or custom keys, and clears columns', async () => {
      const onAttributeColumnsChange = vi.fn();
      const spanKeysSpy = vi.spyOn(sampleSpans[0].attributes, 'keys');

      const { rerender } = render(
        <TraceViewSettings
          {...defaultProps}
          attributeColumns={[]}
          onAttributeColumnsChange={onAttributeColumnsChange}
          spans={sampleSpans}
        />
      );

      // Lazy: no attribute scan before opening the gear menu
      expect(spanKeysSpy).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      expect(await screen.findByText('Attribute Columns')).toBeInTheDocument();
      expect(spanKeysSpy).toHaveBeenCalled();

      // Open the combo-box and pick a discovered key
      const combobox = screen.getByRole('combobox', { name: 'Attribute Columns' });
      await userEvent.click(combobox);
      const httpOption = await screen.findByText('http.method');
      expect(httpOption).toBeInTheDocument();
      await userEvent.click(httpOption);
      expect(onAttributeColumnsChange).toHaveBeenCalledWith(['http.method']);

      // Type a custom attribute key not present in the trace and pick the synthesized tag option
      await userEvent.click(combobox);
      await userEvent.type(combobox, 'custom.tag');
      await userEvent.click(await screen.findByTitle('custom.tag'));
      expect(onAttributeColumnsChange).toHaveBeenLastCalledWith(['custom.tag']);

      // Rerender with active columns to verify the Clear action
      rerender(
        <TraceViewSettings
          {...defaultProps}
          attributeColumns={['http.method', 'custom.tag']}
          onAttributeColumnsChange={onAttributeColumnsChange}
          spans={sampleSpans}
        />
      );
      await userEvent.click(screen.getByRole('button', { name: 'Clear all columns' }));
      expect(onAttributeColumnsChange).toHaveBeenLastCalledWith([]);
    });

    it('renders "Tag Columns" when useOtelTerms is false', async () => {
      render(
        <TraceViewSettings
          {...defaultProps}
          attributeColumns={[]}
          onAttributeColumnsChange={vi.fn()}
          spans={sampleSpans}
          useOtelTerms={false}
        />
      );

      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      expect(await screen.findByText('Tag Columns')).toBeInTheDocument();
    });

    it('hides the columns section and skips discovery when attributeColumnsEnabled is false', async () => {
      vi.mocked(useConfig).mockReturnValue({
        ...defaultConfig,
        traceTimeline: { ...defaultConfig.traceTimeline, attributeColumnsEnabled: false },
      });
      const spanKeysSpy = vi.spyOn(sampleSpans[0].attributes, 'keys');

      render(
        <TraceViewSettings
          {...defaultProps}
          attributeColumns={['http.method']}
          onAttributeColumnsChange={vi.fn()}
          spans={sampleSpans}
        />
      );

      await userEvent.click(screen.getByRole('button', { name: /trace view settings/i }));
      await screen.findByText('Show Timeline');
      expect(screen.queryByText('Attribute Columns')).not.toBeInTheDocument();
      expect(spanKeysSpy).not.toHaveBeenCalled();
    });
  });
});
