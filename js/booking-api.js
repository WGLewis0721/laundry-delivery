import store from './store.js';
import { activateBookingPreview, previewHeader } from './booking-preview.js';

const preview = globalThis.window ? activateBookingPreview(window, store) : null;
export const localPreviewActive = Boolean(preview);

// The same-origin Node server uses this path. A separately hosted backend can use
// a configured HTTPS URL, with the GitHub Pages origin on its CORS allowlist.
export const bookingApiBase = 'api/booking/';

export class BookingError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function callBookingApi(action, data, signal) {
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    cache: 'no-store', credentials: 'omit', signal };
  if (preview) {
    options.headers[previewHeader] = preview.key;
    options.targetAddressSpace = 'loopback';
    options.mode = 'cors';
  }
  let response;
  try {
    response = await fetch(new URL((preview?.base ?? bookingApiBase) + action, document.baseURI), options);
  } catch (error) {
    if (preview && !signal?.aborted) throw new BookingError('preview_unreachable', 503);
    throw error;
  }
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) throw new BookingError(json?.error ?? 'unavailable', response.status);
  return json;
}
