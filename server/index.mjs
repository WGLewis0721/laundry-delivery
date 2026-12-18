import { resolve } from 'node:path';
import { createAcuityClient } from './acuity.mjs';
import { createAttemptStore } from './attempts.mjs';
import { createBookingService } from './booking.mjs';
import { createBookingServer } from './http.mjs';
import { createSquareSandbox } from './square-sandbox.mjs';
import { pickupPlans } from '../js/booking-draft.js';

const env = process.env;
const port = Number(env.PORT ?? 8791);
const host = env.BOOKING_HOST ?? '127.0.0.1';
const acuity = /^\d+$/.test(env.ACUITY_USER_ID ?? '') && env.ACUITY_API_KEY
  ? createAcuityClient({ userId: env.ACUITY_USER_ID, apiKey: env.ACUITY_API_KEY }) : null;
const mode = env.BOOKING_MODE ?? 'disabled';
let checkout = null;
let square = null;

if (mode !== 'disabled') {
  if (host !== '127.0.0.1') throw new Error('Controlled checkout is only available on the local preview');
  if (!['coupon-test', 'square-sandbox'].includes(mode) || !acuity ||
    !env.ACUITY_TEST_CERTIFICATE || !env.BOOKING_TEST_EMAIL ||
    !env.BOOKING_TEST_DATETIME || !Object.hasOwn(pickupPlans, env.BOOKING_TEST_PLAN ?? '')) {
    throw new Error('An approved test plan, timestamp, email and Acuity certificate are required');
  }
  if (mode === 'square-sandbox') {
    if (!env.SQUARE_SANDBOX_TOKEN || !env.SQUARE_SANDBOX_LOCATION ||
        !env.SQUARE_SANDBOX_APP_ID?.startsWith('sandbox-')) {
      throw new Error('Square Sandbox credentials are required');
    }
    square = createSquareSandbox({ accessToken: env.SQUARE_SANDBOX_TOKEN, locationId: env.SQUARE_SANDBOX_LOCATION });
  }
  checkout = {
    plan: env.BOOKING_TEST_PLAN,
    time: new Date(env.BOOKING_TEST_DATETIME).toISOString(),
    email: env.BOOKING_TEST_EMAIL.trim().toLowerCase(),
    certificate: env.ACUITY_TEST_CERTIFICATE,
    publicSettings: square ? {
      mode, appId: env.SQUARE_SANDBOX_APP_ID, locationId: env.SQUARE_SANDBOX_LOCATION,
    } : { mode },
  };
}

const attempts = createAttemptStore(resolve(env.BOOKING_STATE_DIR ?? '.booking-attempts'));
const dispatch = createBookingService({ acuity, attempts, checkout, square });
const origins = (env.BOOKING_ORIGINS ?? 'http://127.0.0.1:' + port).split(',').map(value => value.trim());
if (origins.some(value => {
  const url = new URL(value);
  return url.origin !== value || (url.protocol !== 'https:' && url.hostname !== '127.0.0.1');
})) throw new Error('Booking origins must be exact HTTPS origins or the local loopback origin');

createBookingServer({ dispatch, origins }).listen(port, host, () => {
  console.log('Soapbox Caddie booking server listening on port ' + port);
});
