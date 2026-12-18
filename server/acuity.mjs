import { bookingTimeZone } from '../js/booking-draft.js';

const apiRoot = 'https://acuityscheduling.com/api/v1/';
export const appointmentTypes = Object.freeze({ small: 71507331, medium: 71534170, large: 71534185 });
const calendarID = 11149876;
const fieldIds = Object.freeze({
  quantity: 18000701, bagNumber: 18000718, pickup: 18000681,
  dropoff: 18000682, firstBag: 18000683, instructions: 18000685,
});

export class AcuityError extends Error {
  constructor(status) {
    super('Acuity request failed');
    this.status = status;
  }
}

export function createAcuityClient({ userId, apiKey, fetcher = fetch }) {
  const authorization = 'Basic ' + Buffer.from(userId + ':' + apiKey).toString('base64');

  async function request(path, query = {}, body) {
    const url = new URL(path, apiRoot);
    url.search = new URLSearchParams(query);
    const response = await fetcher(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: authorization, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new AcuityError(response.status);
    return response.json();
  }

  function availability(plan, key, value) {
    return request('availability/' + (key === 'month' ? 'dates' : 'times'), {
      [key]: value, appointmentTypeID: appointmentTypes[plan], calendarID, timezone: bookingTimeZone,
    });
  }

  return {
    dates: (plan, month) => availability(plan, 'month', month),
    times: (plan, date) => availability(plan, 'date', date),
    checkCertificate: (plan, certificate, email) => request('certificates/check', {
      appointmentTypeID: appointmentTypes[plan], certificate, email,
    }),
    create(booking, datetime, { certificate, notify }) {
      const fields = Object.entries(fieldIds)
        .filter(([name]) => booking[name])
        .map(([name, id]) => ({ id, value: booking[name] }));
      return request('appointments', notify ? {} : { noEmail: 'true' }, {
        datetime, calendarID, appointmentTypeID: appointmentTypes[booking.plan],
        firstName: booking.firstName, lastName: booking.lastName,
        email: booking.email, phone: booking.phone, certificate, fields,
      });
    },
    get: id => request('appointments/' + id),
    matches(appointment, plan, time) {
      return Number(appointment.calendarID) === calendarID &&
        Number(appointment.appointmentTypeID) === appointmentTypes[plan] &&
        Number(new Date(appointment.datetime)) === Number(new Date(time)) &&
        ![true, 'true', 1].includes(appointment.canceled);
    },
  };
}
