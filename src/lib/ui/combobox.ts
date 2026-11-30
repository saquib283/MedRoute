export interface ResolveNextActiveOptionIndexParams {
  currentIndex: number;
  count: number;
  key: string;
  isDisabled?: (index: number) => boolean;
}

/**
 * Resolves the next active option index for accessible listbox/combobox keyboard
 * navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`), skipping disabled indices
 * and wrapping cleanly at list boundaries. Returns `-1` if no option is enabled.
 */
export function resolveNextActiveOptionIndex({
  currentIndex,
  count,
  key,
  isDisabled,
}: ResolveNextActiveOptionIndexParams): number {
  if (count <= 0) return -1;

  const isOptionDisabled = (idx: number) => Boolean(isDisabled?.(idx));

  const findFirstEnabled = (start: number, step: 1 | -1): number => {
    for (let offset = 0; offset < count; offset += 1) {
      const candidate = (((start + step * offset) % count) + count) % count;
      if (!isOptionDisabled(candidate)) {
        return candidate;
      }
    }
    return -1;
  };

  switch (key) {
    case 'Home':
      return findFirstEnabled(0, 1);
    case 'End':
      return findFirstEnabled(count - 1, -1);
    case 'ArrowDown': {
      if (currentIndex < 0 || currentIndex >= count) {
        return findFirstEnabled(0, 1);
      }
      return findFirstEnabled((currentIndex + 1) % count, 1);
    }
    case 'ArrowUp': {
      if (currentIndex < 0 || currentIndex >= count) {
        return findFirstEnabled(count - 1, -1);
      }
      return findFirstEnabled((currentIndex - 1 + count) % count, -1);
    }
    default:
      return currentIndex;
  }
}
