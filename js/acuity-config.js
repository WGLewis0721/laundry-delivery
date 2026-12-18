// Public values copied from the client's Acuity console after verification.
// Keep production disabled until the release gates in docs/acuity.md pass.
export const acuityConfig = {
  enabled: false,
  schedulerUrl: null,
  schedulerOrigin: null,
  appointmentTypeIds: {
    small: null,
    medium: null,
    large: null,
    subscription: null,
  },
  intakeFieldIds: { zip: null, address: null, instructions: null },
  timezone: 'America/Chicago',
};
