const plans = new Set(['small', 'medium', 'large', 'subscription']);
const baseParameters = new Set(['owner', 'calendarID']);

export function isBookingPlan(plan) {
  return plans.has(plan);
}

function isAcuityId(value) {
  return (typeof value === 'string' || Number.isSafeInteger(value)) &&
    /^[1-9]\d*$/.test(String(value));
}

export function appointmentTypeFor(plan, config) {
  if (!isBookingPlan(plan) || !Object.hasOwn(config?.appointmentTypeIds ?? {}, plan)) return null;
  const id = config.appointmentTypeIds[plan];
  return isAcuityId(id) ? String(id) : null;
}

function schedulerBase(input, origin, embedded) {
  if (typeof input !== 'string') return null;
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.origin !== origin ||
      url.port || url.username || url.password || url.hash) return null;

  const defaultScheduler = /^(?:www\.)?acuityscheduling\.com$/.test(url.hostname);
  const brandedScheduler = /^[a-z0-9-]+\.as\.me$/.test(url.hostname);
  if (embedded) {
    if (url.hostname !== 'app.acuityscheduling.com' || url.pathname !== '/schedule.php' ||
        !url.searchParams.has('owner') || url.searchParams.getAll('ref').length !== 1 ||
        url.searchParams.get('ref') !== 'embedded_csp') return null;
  } else if (defaultScheduler) {
    if (url.pathname !== '/schedule.php' || !url.searchParams.has('owner')) return null;
  } else if (!brandedScheduler || url.pathname !== '/') {
    return null;
  }

  for (const [key, value] of url.searchParams) {
    if (embedded && key === 'ref') continue;
    if (!baseParameters.has(key) || !isAcuityId(value) ||
        url.searchParams.getAll(key).length !== 1) return null;
  }
  return url;
}

export function buildSchedulerUrl(plan, config, { embedded = false } = {}) {
  if (config?.enabled !== true || config.timezone !== 'America/Chicago') return null;
  const id = appointmentTypeFor(plan, config);
  const url = embedded
    ? schedulerBase(config.embedUrl, config.embedOrigin, true)
    : schedulerBase(config.schedulerUrl, config.schedulerOrigin, false);
  if (!id || !url || [...plans].some(other => other !== plan && appointmentTypeFor(other, config) === id)) {
    return null;
  }
  url.searchParams.set('appointmentType', id);
  return url.href;
}
