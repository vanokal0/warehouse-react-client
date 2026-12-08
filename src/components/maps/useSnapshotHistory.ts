import { useCallback, useState } from "react";
import { Snapshot } from "./floorplanEditorTypes";

const HISTORY_LIMIT = 100;

type History = {
  past: Snapshot[];
  present: Snapshot;
  future: Snapshot[];
  /** State before the brush stroke in progress (a stroke becomes one undo step). */
  strokeBase?: Snapshot;
};

type Update = (snapshot: Snapshot) => Snapshot;

/** Undo/redo history of editor snapshots. Updaters returning the same snapshot create no step. */
export function useSnapshotHistory() {
  const [history, setHistory] = useState<History | null>(null);

  const reset = useCallback((snapshot: Snapshot) => {
    setHistory({ past: [], present: snapshot, future: [] });
  }, []);

  const edit = useCallback((update: Update) => {
    setHistory((h) => {
      if (!h) return h;
      const next = update(h.present);
      if (next === h.present) return h;
      return { past: [...h.past, h.strokeBase ?? h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
    });
  }, []);

  /** Live change during a stroke; committed as a single step by `endStroke`. */
  const editLive = useCallback((update: Update) => {
    setHistory((h) => {
      if (!h) return h;
      const next = update(h.present);
      if (next === h.present) return h;
      return { ...h, present: next, strokeBase: h.strokeBase ?? h.present };
    });
  }, []);

  const endStroke = useCallback(() => {
    setHistory((h) =>
      h?.strokeBase
        ? { past: [...h.past, h.strokeBase].slice(-HISTORY_LIMIT), present: h.present, future: [] }
        : h
    );
  }, []);

  const undo = useCallback(() => {
    setHistory((h) =>
      h && !h.strokeBase && h.past.length
        ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
        : h
    );
  }, []);

  const redo = useCallback(() => {
    setHistory((h) =>
      h && !h.strokeBase && h.future.length
        ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
        : h
    );
  }, []);

  return {
    present: history?.present ?? null,
    canUndo: !!history?.past.length,
    canRedo: !!history?.future.length,
    reset,
    edit,
    editLive,
    endStroke,
    undo,
    redo,
  };
}

