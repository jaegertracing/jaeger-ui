// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { IEvent } from '../../../../types/otel';
import type { SpanDetailPanelMode } from '../../../../types/config';

/**
 * Which items of a {@link SpanDetail} component are expanded.
 */
export default class DetailState {
  isAttributesOpen: boolean;
  isResourceOpen: boolean;
  isSpanFieldsOpen: boolean;
  isScopeOpen: boolean;
  events: { isOpen: boolean; openedItems: Set<IEvent> };
  isWarningsOpen: boolean;
  isLinksOpen: boolean;

  constructor(oldState?: DetailState) {
    const {
      isAttributesOpen,
      isResourceOpen,
      isSpanFieldsOpen,
      isScopeOpen,
      isLinksOpen,
      isWarningsOpen,
      events,
    }: DetailState | Record<string, undefined> = oldState || {};
    this.isAttributesOpen = Boolean(isAttributesOpen);
    this.isResourceOpen = Boolean(isResourceOpen);
    this.isSpanFieldsOpen = Boolean(isSpanFieldsOpen);
    this.isScopeOpen = Boolean(isScopeOpen);
    this.isLinksOpen = Boolean(isLinksOpen);
    this.isWarningsOpen = Boolean(isWarningsOpen);
    this.events = {
      isOpen: events ? Boolean(events.isOpen) : true,
      openedItems:
        events && events.openedItems ? new Set(events.openedItems as Iterable<IEvent>) : new Set<IEvent>(),
    };
  }

  toggleAttributes() {
    const next = new DetailState(this);
    next.isAttributesOpen = !this.isAttributesOpen;
    return next;
  }

  toggleResource() {
    const next = new DetailState(this);
    next.isResourceOpen = !this.isResourceOpen;
    return next;
  }

  toggleSpanFields() {
    const next = new DetailState(this);
    next.isSpanFieldsOpen = !this.isSpanFieldsOpen;
    return next;
  }

  toggleScope() {
    const next = new DetailState(this);
    next.isScopeOpen = !this.isScopeOpen;
    return next;
  }

  toggleLinks() {
    const next = new DetailState(this);
    next.isLinksOpen = !this.isLinksOpen;
    return next;
  }

  toggleWarnings() {
    const next = new DetailState(this);
    next.isWarningsOpen = !this.isWarningsOpen;
    return next;
  }

  toggleEvents() {
    const next = new DetailState(this);
    next.events.isOpen = !this.events.isOpen;
    return next;
  }

  toggleEventItem(eventItem: IEvent) {
    const next = new DetailState(this);
    if (next.events.openedItems.has(eventItem)) {
      next.events.openedItems.delete(eventItem);
    } else {
      next.events.openedItems.add(eventItem);
    }
    return next;
  }

  // Returns the appropriate default DetailState for the given panel mode.
  // In side-panel mode, attribute sections are expanded by default to take
  // advantage of the extra screen real estate the panel provides.
  static forDetailPanelMode(mode: SpanDetailPanelMode): DetailState {
    const state = new DetailState();
    if (mode === 'sidepanel') {
      state.isAttributesOpen = true;
      state.isResourceOpen = true;
    }
    return state;
  }

  // Legacy method names for backward compatibility
  toggleTags() {
    return this.toggleAttributes();
  }

  toggleProcess() {
    return this.toggleResource();
  }

  toggleReferences() {
    return this.toggleLinks();
  }

  toggleLogs() {
    return this.toggleEvents();
  }

  toggleLogItem(logItem: IEvent) {
    return this.toggleEventItem(logItem);
  }
}
