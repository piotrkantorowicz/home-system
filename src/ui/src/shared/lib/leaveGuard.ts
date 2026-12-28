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

/** The input of the dialog that is closing right now, by an agreed close. */
let agreed: ReadonlySet<string> | null = null;

/**
 * Closes a dialog whose input the user has given up. A dialog that the address opened closes by a navigation, which
 * would ask about that input again. The agreement holds only while `close` runs, so a dialog that stays open keeps its
 * input protected.
 */
export function closeAgreed(unsaved: ReadonlySet<string>, close: () => void) {
  agreed = unsaved;
  try {
    close();
  } finally {
    agreed = null;
  }
}

export const hasUnsavedInput = () =>
  pageUnsaved.size > 0 ||
  layers.some((layer) => layer.unsaved !== agreed && layer.unsaved.size > 0);

let unsavedForms = 0;
const preventUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

/**
 * Lets the browser ask before a reload or a closed tab, until every caller has called the function it got back. Counted,
 * because the browser registers the same listener only once: the first form to become clean would remove it for all.
 */
export function warnBeforeUnload() {
  unsavedForms += 1;
  // Only while there is something to lose: the listener can keep a page out of the back/forward cache.
  if (unsavedForms === 1) window.addEventListener('beforeunload', preventUnload);
  return () => {
    unsavedForms -= 1;
    if (unsavedForms === 0) window.removeEventListener('beforeunload', preventUnload);
  };
}
