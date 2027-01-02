import { httpError } from '@shared/api/httpError';

import { assistantFetch } from './client';
import { downscaleImage } from './downscaleImage';

import type { DownscaleResult } from './downscaleImage';

/** What could be read; `null` for a field that the photo does not show clearly. */
export interface Receipt {
  /** An API amount (`"42.50"`) in the budget's currency. */
  total: string | null;
  occurredOn: string | null;
  merchant: string | null;
  /** Code of an active category. */
  category: string | null;
  /** Set when the receipt is in another currency, which is why `total` is `null`. */
  foreignCurrency: string | null;
}

/** The photo cannot be sent; the texts are `assistant.image_<reason>`. */
export class PhotoError extends Error {
  readonly reason: Extract<DownscaleResult, { ok: false }>['reason'];

  constructor(reason: PhotoError['reason']) {
    super(`The photo cannot be sent: ${reason}`);
    this.reason = reason;
  }
}

/** Shrinks the photo and has the server read it. Nothing is recorded. */
export async function readReceipt(photo: File, signal: AbortSignal): Promise<Receipt> {
  const shrunk = await downscaleImage(photo);
  if (!shrunk.ok) throw new PhotoError(shrunk.reason);
  const { mediaType, data, previewUrl } = shrunk.image;
  URL.revokeObjectURL(previewUrl);
  const response = await assistantFetch('/receipts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaType, data }),
    signal,
  });
  if (!response.ok)
    throw httpError(`Reading the receipt failed (${String(response.status)})`, response);
  return (await response.json()) as Receipt;
}
