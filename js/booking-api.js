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
  const response = await fetch(new URL(bookingApiBase + action, document.baseURI), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    cache: 'no-store',
    credentials: 'omit',
    signal,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) throw new BookingError(json?.error ?? 'unavailable', response.status);
  return json;
}
