import { useCallback, useState } from 'react';

export function useBulkSelection() {
  const [selectedSet, setSelectedSet] = useState(() => new Set());

  const isSelected = useCallback((id) => Boolean(id && selectedSet.has(id)), [selectedSet]);

  const toggleSelection = useCallback((id) => {
    if (!id) return;
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectItem = useCallback((id) => {
    if (!id) return;
    setSelectedSet((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const deselectItem = useCallback((id) => {
    if (!id) return;
    setSelectedSet((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const selectAll = useCallback((ids = []) => {
    const next = new Set();
    for (const id of ids) {
      if (id) next.add(id);
    }
    setSelectedSet(next);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedSet((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  const pruneSelection = useCallback((validIds = []) => {
    const validSet = new Set(validIds);
    setSelectedSet((prev) => {
      let changed = false;
      const next = new Set();
      for (const id of prev) {
        if (validSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  return {
    selectedIds: Array.from(selectedSet),
    selectedSet,
    selectedCount: selectedSet.size,
    isSelected,
    toggleSelection,
    selectItem,
    deselectItem,
    selectAll,
    clearSelection,
    pruneSelection,
  };
}
