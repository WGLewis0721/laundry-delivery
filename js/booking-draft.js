const zipPattern = /^\d{5}$/;
export const bookingTimeZone = 'America/Chicago';
export const pickupPlans = Object.freeze({
  small: Object.freeze({ label: 'Small Caddie Bag Pickup', cents: 4500, image: 'bag-small.webp' }),
  medium: Object.freeze({ label: 'Medium Caddie Bag Pickup', cents: 6000, image: 'bag-medium.webp' }),
  large: Object.freeze({ label: 'Large Caddie Bag Pickup', cents: 8000, image: 'bag-large.webp' }),
});

export function isBookingPlan(plan) {
  return typeof plan === 'string' && (Object.hasOwn(pickupPlans, plan) || plan === 'subscription');
}

export function centralDate(value = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: bookingTimeZone }).format(value);
}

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
