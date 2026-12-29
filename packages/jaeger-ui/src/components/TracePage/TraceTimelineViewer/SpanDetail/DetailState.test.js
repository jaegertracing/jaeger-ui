// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DetailState from './DetailState';

describe('DetailState', () => {
  describe('constructor defaults', () => {
    it('starts with attributes, resource, span fields, scope, and warnings closed', () => {
      const state = new DetailState();
      expect(state.isAttributesOpen).toBe(false);
      expect(state.isResourceOpen).toBe(false);
      expect(state.isSpanFieldsOpen).toBe(false);
      expect(state.isScopeOpen).toBe(false);
      expect(state.isWarningsOpen).toBe(false);
    });

    it('starts with no opened event items', () => {
      const state = new DetailState();
      expect(state.events.openedItems.size).toBe(0);
    });

    it('starts with no selected tab', () => {
      expect(new DetailState().selectedTabKey).toBeUndefined();
    });
  });

  describe('selectTab()', () => {
    it('returns a state with the key of the chosen tab and leaves the earlier state unchanged', () => {
      const initialDetailState = new DetailState().toggleAttributes();
      const nextDetailState = initialDetailState.selectTab('events');
      expect(nextDetailState.selectedTabKey).toBe('events');
      expect(nextDetailState.isAttributesOpen).toBe(true);
      expect(initialDetailState.selectedTabKey).toBeUndefined();
    });

    it('keeps the selected tab when another item of the detail is toggled', () => {
      expect(new DetailState().selectTab('links').toggleResource().selectedTabKey).toBe('links');
    });
  });

  describe('forDetailPanelMode()', () => {
    it('expands attributes and resource for sidepanel mode', () => {
      const state = DetailState.forDetailPanelMode('sidepanel');
      expect(state.isAttributesOpen).toBe(true);
      expect(state.isResourceOpen).toBe(true);
    });

    it('leaves warnings and events at standard defaults for sidepanel mode', () => {
      const state = DetailState.forDetailPanelMode('sidepanel');
      expect(state.isWarningsOpen).toBe(false);
      expect(state.events.openedItems.size).toBe(0);
    });

    it('returns collapsed defaults for inline mode', () => {
      const state = DetailState.forDetailPanelMode('inline');
      expect(state.isAttributesOpen).toBe(false);
      expect(state.isResourceOpen).toBe(false);
    });
  });
});
