// Public values verified in the Soapbox Caddie Acuity console.
// Keep production disabled until the release gates in docs/acuity.md pass.
export const acuityConfig = {
  enabled: false,
  schedulerUrl: 'https://soapboxcaddie.as.me/',
  schedulerOrigin: 'https://soapboxcaddie.as.me',
  embedUrl: 'https://app.acuityscheduling.com/schedule.php?owner=34111632&ref=embedded_csp',
  embedOrigin: 'https://app.acuityscheduling.com',
  appointmentTypeIds: {
    small: 71507331,
    medium: 71534170,
    large: 71534185,
    subscription: null,
  },
  intakeFieldIds: { zip: null, address: 18000681, instructions: 18000685 },
  timezone: 'America/Chicago',
};
