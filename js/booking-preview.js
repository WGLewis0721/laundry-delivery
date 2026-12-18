export const previewOrigin = 'https://wglewis0721.github.io';
export const previewPath = '/laundry-delivery/schedule.html';
export const previewPort = 8793;
export const previewHeader = 'X-Soapbox-Preview-Key';
export const previewKeyPattern = /^[a-f\d]{48}$/;

export function activateBookingPreview(browser, store) {
  const { origin, pathname, search, hash } = browser.location;
  if (origin !== previewOrigin || pathname !== previewPath) return null;

  const keyName = 'sc_local_booking_preview';
  const fragment = '#local-booking=';
  if (hash === '#stop-local-booking') {
    store.remove(keyName);
    browser.history.replaceState(null, '', pathname + search);
    return null;
  }
  let key = store.get(keyName);
  if (hash.startsWith(fragment)) {
    key = hash.slice(fragment.length);
    if (previewKeyPattern.test(key)) store.set(keyName, key);
    else store.remove(keyName);
    browser.history.replaceState(null, '', pathname + search);
  }
  if (typeof key !== 'string' || !previewKeyPattern.test(key)) return null;
  return { key, base: 'http://127.0.0.1:' + previewPort + '/laundry-delivery/api/booking/' };
}
