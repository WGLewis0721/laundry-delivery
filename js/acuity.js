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

function schedulerBase(config) {
  if (config?.enabled !== true || config.timezone !== 'America/Chicago' ||
      typeof config.schedulerUrl !== 'string') return null;

  let url;
  try {
    url = new URL(config.schedulerUrl);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.origin !== config.schedulerOrigin ||
      url.port || url.username || url.password || url.hash) return null;

  const defaultScheduler = /^(?:www\.)?acuityscheduling\.com$/.test(url.hostname);
  const brandedScheduler = /^[a-z0-9-]+\.as\.me$/.test(url.hostname);
  if (defaultScheduler) {
    if (url.pathname !== '/schedule.php' || !url.searchParams.has('owner')) return null;
  } else if (!brandedScheduler || url.pathname !== '/') {
    return null;
  }

  for (const [key, value] of url.searchParams) {
    if (!baseParameters.has(key) || !isAcuityId(value) ||
        url.searchParams.getAll(key).length !== 1) return null;
  }
  return url;
}

export function buildSchedulerUrl(plan, config) {
  const id = appointmentTypeFor(plan, config);
  const url = schedulerBase(config);
  if (!id || !url || [...plans].some(other => other !== plan && appointmentTypeFor(other, config) === id)) {
    return null;
  }
  url.searchParams.set('appointmentType', id);
  return url.href;
}
