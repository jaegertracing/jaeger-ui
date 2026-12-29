// Copyright (c) 2020 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

/** An uploaded trace cannot be reloaded, so the tooltip of its Incomplete tag omits the reload suggestion. */
export function getIncompleteTraceTooltip(orphanCount: number, isReloadable: boolean): string {
  const noun = orphanCount !== 1 ? 'spans' : 'span';
  const verb = orphanCount !== 1 ? 'have' : 'has';
  const finding = `This trace may be incomplete: ${orphanCount} ${noun} ${verb} missing parent ${noun}.`;
  if (!isReloadable) return finding;
  return (
    `${finding} ` +
    `This can happen if the trace is still being collected when you view it. ` +
    `Try again later by opening or reloading the trace to see whether more spans are available.`
  );
}

export function getTraceEmoji(spans: ReadonlyArray<{ traceID: string }>): string {
  if (!spans.length) return '';

  // prettier-ignore
  const emojiSet = [
    '🐶', '🐱', '🐭', '🦊', '🐨', '🐮', '🐷', '🐸', '🐵', '🐔', '🐤', '🦆',
    '🦉', '🐝', '🦋', '🐢', '🦀', '🐳', '🐊', '🦒', '🪶', '🦩', '🐉', '🍄',
    '🌸', '🌜', '🔥', '🌪️', '💧', '🍏', '🍊', '🍉', '🍒', '🥦', '🌽', '🍠',
    '🥐', '🥖', '🥚', '🧀', '🍗', '🍟', '🍕', '🍣', '🍤', '🍙', '🍪', '⚽️',
    '🏀', '🥎', '🎹', '🎲', '🎮', '🧩', '🚗', '🚲', '🚂', '⛺️', '📞', '⏰',
    '🔌', '💎', '🪚', '🧲', '🧬', '🎀', '📬', '📘', '🩷', '🎵', '🏴', '🚩', 
  ];

  const traceID = spans[0].traceID;
  let index = 0;

  if (traceID) {
    for (let i = 0; i < traceID.length; i++) {
      const hexChar = traceID.slice(i, i + 1);
      index = (index * 16 + parseInt(hexChar, 16)) % emojiSet.length;
    }
  }

  return emojiSet[index];
}
