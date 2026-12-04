/**
 * True for an Enter keydown that should submit/act — false while an IME is composing
 * (the Enter only confirms a candidate). `keyCode === 229` covers Safari, which fires
 * `compositionend` before the confirming keydown so `isComposing` is already false.
 */
export function isSubmitEnter(event: KeyboardEvent): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- REASON: keyCode 229 is the only Safari IME signal
  return event.key === 'Enter' && !event.isComposing && event.keyCode !== 229;
}
