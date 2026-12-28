/**
 * What stands between the user and leaving a page: open dialogs and sheets, and forms with unsaved input. Dialogs and
 * forms register here, so they need no router; `LeaveGuard` in the app shell is the only one that talks to it.
 */
export interface Layer {
  /** Closes the dialog the way Escape does, so it may ask about unsaved input first. */
  close: () => void;
  unsaved: ReadonlySet<string>;
  /** Asks about leaving. It can open while the router is still undoing a Back, when no history entry may be added. */
  isQuestion: boolean;
}

const layers: Layer[] = [];
const openListeners = new Set<() => void>();

/** Forms with unsaved input that are part of a page, not of a dialog. */
export const pageUnsaved = new Set<string>();

export function registerLayer(layer: Layer) {
  layers.push(layer);
  if (!layer.isQuestion) {
    openListeners.forEach((listener) => {
      listener();
    });
  }
  return () => {
    layers.splice(layers.indexOf(layer), 1);
  };
}

/** Not called for a question. */
export function onLayerOpen(listener: () => void) {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

/**
 * Call it right before the navigation that follows a save. The form may not have rendered its clean state yet, and would
 * ask about what was just saved.
 */
export const forgetUnsavedInput = () => {
  pageUnsaved.clear();
};

export const topLayer = () => layers.at(-1);

export const hasUnsavedInput = () =>
  pageUnsaved.size > 0 || layers.some((layer) => layer.unsaved.size > 0);
