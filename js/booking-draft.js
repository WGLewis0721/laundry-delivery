import { isBookingPlan } from './acuity.js';

const zipPattern = /^\d{5}$/;

export function qualifyZip(value) {
  if (typeof value !== 'string' || !zipPattern.test(value.trim())) return 'invalid';
  const zip = Number(value);
  return zip >= 36101 && zip <= 36120 ? 'served' : 'unserved';
}

export function restoreBookingDraft(search, saved, estimatePlan) {
  const params = new URLSearchParams(search);
  const requestedZip = params.has('zip') ? params.get('zip') : saved?.zip;
  const requestedPlan = params.has('bag') || params.has('plan')
    ? [params.get('bag'), params.get('plan')].find(isBookingPlan)
    : [saved?.plan, estimatePlan].find(isBookingPlan);

  return {
    zip: typeof requestedZip === 'string' && zipPattern.test(requestedZip.trim())
      ? requestedZip.trim()
      : '',
    plan: requestedPlan ?? null,
  };
}
