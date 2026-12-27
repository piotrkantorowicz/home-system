import { createContext, use } from 'react';

interface FieldMessage {
  /** Id of the control the message belongs to. */
  controlId: string;
  messageId: string;
}

export const FieldMessageContext = createContext<FieldMessage | null>(null);

/**
 * The `aria-describedby` of a control: its own, or else the error or hint line of the `Field`
 * around it. Another control inside the same `Field` gets nothing.
 */
export function useDescribedBy(id: string | undefined, own: string | undefined) {
  const field = use(FieldMessageContext);
  return own ?? (field !== null && field.controlId === id ? field.messageId : undefined);
}
