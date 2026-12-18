import { AcuityError } from './acuity.mjs';
import { bookingTimeZone, centralDate, pickupPlans, qualifyZip } from '../js/booking-draft.js';

const keyPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const controls = /[\u0000-\u001f\u007f]/;

class BookingProblem extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

function requireValue(condition, code = 'invalid_details', status = 400) {
  if (!condition) throw new BookingProblem(code, status);
}

function text(value, max, required = true) {
  if (!required && (value === undefined || value === '')) return '';
  requireValue(typeof value === 'string' && value.length <= max && !controls.test(value));
  const result = value.trim();
  requireValue(!required || result);
  return result;
}

function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

function availabilityQuery(data) {
  requireValue(typeof data.plan === 'string' && Object.hasOwn(pickupPlans, data.plan), 'service_unavailable', 404);
  requireValue(qualifyZip(data.zip) === 'served', 'zip_unavailable', 400);
}

function bookingDetails(data) {
  const time = isoTime(data.time);
  requireValue(time && time === data.time);
  const email = text(data.email, 254).toLowerCase();
  const phone = text(data.phone, 28);
  const digitCount = phone.replace(/\D/g, '').length;
  requireValue(emailPattern.test(email) && /^\+?[\d(). -]{7,28}$/.test(phone) && digitCount >= 10 && digitCount <= 15);
  const pickup = text(data.pickup, 220);
  // The ZIP is a separate, qualified field. Keep a contradictory ZIP out of the address.
  const addressZip = pickup.match(/(?:^|[ ,])(\d{5})(?:-\d{4})?$/)?.[1];
  requireValue(!addressZip || addressZip === data.zip, 'zip_unavailable');
  return {
    plan: data.plan, time, email, phone,
    firstName: text(data.firstName, 80), lastName: text(data.lastName, 80),
    pickup: addressZip ? pickup : pickup + ', ' + data.zip,
    // The paid product is one pickup bag. Additional bag charges require approved rules.
    quantity: '1', bagNumber: text(data.bagNumber, 60, false),
    dropoff: text(data.dropoff, 240), firstBag: text(data.firstBag, 240),
    instructions: text(data.instructions, 700, false),
  };
}

function formatTimes(rows, date) {
  if (!Array.isArray(rows)) throw new Error('Invalid availability response');
  const byTime = new Map();
  for (const row of rows) {
    const time = isoTime(row?.time);
    if (time && centralDate(new Date(time)) === date && Number(row.slotsAvailable ?? 1) > 0) {
      byTime.set(time, row.time);
    }
  }
  return byTime;
}

function publicAttempt(record) {
  if (!record) return { status: 'missing' };
  if (record.status === 'confirmed') return { status: 'confirmed', receipt: record.receipt };
  return { status: record.status, reason: record.reason };
}

export function createBookingService({ acuity, attempts, checkout, square, now = () => new Date() }) {
  const currentDate = () => centralDate(now());

  async function currentAttempt(record) {
    if (record?.status !== 'confirmed') return publicAttempt(record);
    const { appointmentId, plan, time } = record.receipt;
    const appointment = await acuity.get(appointmentId);
    if ([true, 'true', 1].includes(appointment?.canceled)) return { status: 'canceled' };
    if (!acuity.matches(appointment, plan, time)) return { status: 'review', reason: 'needs_review' };
    return publicAttempt(record);
  }

  async function startBooking(data) {
    requireValue(keyPattern.test(data.key), 'invalid_request');
    const existing = await attempts.read(data.key);
    if (existing) return currentAttempt(existing);

    requireValue(checkout, 'booking_disabled', 503);
    availabilityQuery(data);
    const booking = bookingDetails(data);
    requireValue(booking.time > now().toISOString(), 'slot_changed', 409);
    requireValue(checkout.plan === booking.plan && (!checkout.time || checkout.time === booking.time) && checkout.email === booking.email,
      'booking_disabled', 503);

    const token = square ? text(data.paymentToken, 2048) : undefined;
    const date = centralDate(new Date(booking.time));
    const available = formatTimes(await acuity.times(booking.plan, date), date);
    requireValue(available.has(booking.time), 'slot_changed', 409);
    if (checkout.couponGuard) {
      try { await acuity.checkCertificate(booking.plan, checkout.certificate, booking.email); }
      catch (error) {
        if (error instanceof AcuityError && error.status === 400) throw new BookingProblem('coupon_unavailable', 409);
        throw error;
      }
    }
    if (!await attempts.begin(data.key)) return publicAttempt(await attempts.read(data.key));
    const testKey = checkout.couponGuard ?? 'test-' + booking.plan + '-' + booking.time.replace(/\D/g, '');
    if (!await attempts.begin(testKey)) {
      const record = { status: 'rejected', reason: 'already_attempted' };
      await attempts.save(data.key, record);
      return publicAttempt(record);
    }

    const cents = pickupPlans[booking.plan].cents;
    let paymentId;
    let appointmentId;
    let stage = 'authorization';
    try {
      if (square) paymentId = await square.authorize(data.key, token, cents);
      stage = 'create';
      const created = await acuity.create(booking, available.get(booking.time), {
        certificate: checkout.certificate, notify: !square,
      });
      appointmentId = Number(created?.id);
      if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) throw new Error('Missing appointment ID');
      stage = 'verify';
      const confirmed = await acuity.get(appointmentId);
      if (Number(confirmed?.id) !== appointmentId || !acuity.matches(confirmed, booking.plan, booking.time)) {
        throw new Error('Unverified appointment');
      }
      stage = 'capture';
      if (square) await square.capture(paymentId, cents);
      const result = {
        status: 'confirmed',
        receipt: { appointmentId, plan: booking.plan, time: booking.time,
          timezone: bookingTimeZone, payment: square ? 'sandbox' : 'test_coupon' },
      };
      await attempts.save(data.key, result);
      return publicAttempt(result);
    } catch (error) {
      let review = true;
      let reason = 'needs_review';
      if (stage === 'create' && error instanceof AcuityError && error.status === 400) {
        review = false;
        reason = 'acuity_rejected';
      }
      if (paymentId && (stage === 'create' || stage === 'verify')) {
        try { await square.void(paymentId); } catch { review = true; }
      }
      const result = { status: review ? 'review' : 'rejected', reason, stage, appointmentId, paymentId };
      await attempts.save(data.key, result);
      return publicAttempt(result);
    }
  }

  return async function dispatch(action, data) {
    try {
      requireValue(data && typeof data === 'object' && !Array.isArray(data), 'invalid_request');
      if (action === 'status') {
        requireValue(typeof data.key === 'string' && keyPattern.test(data.key), 'invalid_request');
        return { status: 200, body: await currentAttempt(await attempts.read(data.key)) };
      }
      if (action === 'book') {
        requireValue(typeof data.key === 'string', 'invalid_request');
        return { status: 200, body: await startBooking(data) };
      }
      requireValue(['dates', 'times'].includes(action), 'not_found', 404);
      requireValue(acuity, 'unavailable', 503);
      availabilityQuery(data);
      if (action === 'dates') {
        requireValue(typeof data.month === 'string' && isCalendarDate(data.month + '-01') &&
          data.month >= currentDate().slice(0, 7), 'invalid_date');
        const dates = await acuity.dates(data.plan, data.month);
        requireValue(Array.isArray(dates), 'unavailable', 503);
        return { status: 200, body: {
          dates: [...new Set(dates.map(row => row?.date).filter(date => isCalendarDate(date) &&
            date.startsWith(data.month + '-') && date >= currentDate()))].sort(),
          checkout: checkout?.plan === data.plan ? checkout.publicSettings : null,
        } };
      }
      requireValue(isCalendarDate(data.date) && data.date >= currentDate(), 'invalid_date');
      const rows = await acuity.times(data.plan, data.date);
      const times = [...formatTimes(rows, data.date).keys()].filter(time => time > now().toISOString()).sort();
      return { status: 200, body: { times } };
    } catch (error) {
      if (error instanceof BookingProblem) return { status: error.status, body: { error: error.message } };
      return { status: 503, body: { error: 'unavailable' } };
    }
  };
}
