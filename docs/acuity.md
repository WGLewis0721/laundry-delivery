# Soapbox Caddie booking through Acuity

Soapbox Caddie qualifies ZIP codes and lets customers select a bag. The embedded Acuity scheduler handles appointment availability, contact details, intake, and submission. A new-tab link opens the same appointment type if the embed is difficult to use. Acuity provides the appointment confirmation and manages rescheduling and cancellation according to the client's policies.

## Phase A baseline

The starting branch was main at 1930531. The previous flow stored names, contact details, addresses and pickup windows in session storage, then generated a random order ID. The confirmation and tracking pages displayed demo content. This change replaces those results with guidance on finding Acuity's appointment details. The site saves only the ZIP and plan in the booking draft and purges the legacy simulated confirmation when visiting the scheduler. Existing homepage and pricing links still lead to the booking wizard.

## Configure the native scheduler

1. In the verified client account, open **Scheduling Page → Link**. Copy the general scheduling URL and its exact HTTPS origin into **js/acuity-config.js**. Use the Acuity default scheduling URL with its owner ID, or the account's branded as.me URL. Keep an existing calendarID only if all selected services are supposed to use that calendar.
   Under **Embed Other**, copy the iframe URL and exact origin separately. Soapbox Caddie's console supplies app.acuityscheduling.com with owner and ref=embedded_csp. The direct link uses the branded domain. If the embed is unavailable, customers can still open the direct link.
2. Use **Appointment Types → Direct Scheduling Link** to retrieve the numeric appointment type ID for each approved service. Validate $45 small, $60 medium and $80 large. Keep a plan ID null until its service and payment behavior are approved. Plan IDs must be distinct.
3. Use **Intake Forms** to verify or configure the approved pickup ZIP, address and instructions. Record their IDs from **Client Email → Insert field**. Intake ID fields in the JS configuration are optional public reference values. The site sends only appointmentType and configured owner/calendarID to Acuity. All intake fields and payment details are entered in Acuity.
4. Verify the calendar timezone is America/Chicago along with the appointment duration, hours, lead time, cancellation policy, payment settings, and required intake. The timezone in JS documents the intended configuration. The account controls which timezone customers see.
5. Verify the appointment-specific native confirmation page and customer email. Keep the manage-appointment button and add approved branding, fill-line instructions and tagline using the editor. Verify reminder and cancellation behavior separately.
6. Use enabled: true only in the acceptance preview until release approval. Verify every public URL, iframe, intake form and appointment against the account. For rollback, disable the integration or revert the release. Retrieve approval for any rollback of client-account settings that affects real bookings.

## Current limits

- The public scheduling URL can be opened directly. The site's client-side ZIP check cannot enforce eligibility inside Acuity. Confirm the client's handling for out-of-area addresses, including any native form validation, before release.
- The cross-origin iframe gives the site no trustworthy appointment, payment or fulfillment status. Its load event cannot prove Acuity rendered. The new-tab fallback remains available whenever the scheduler is configured. Use native Acuity confirmation and email. A custom verified Pickup Pass requires a separate verified source for appointment data.
- Native subscriptions require an eligible Acuity plan and Stripe or Square. A product can charge an initial fee and issue redeemable appointment credits. Confirm weekly cadence, two included bags, the $25 additional bag policy, pickup scheduling and existing processor settings before linking subscription pickup. A one-time $55 appointment would not fulfill the subscription terms.
- A booking confirmation verifies an appointment. Check Acuity's payment record or the payment receipt for payment. Laundry order fulfillment has no live tracking on this site.

## Tests

Use Node.js 22 or later. Unit tests require no third-party packages.

~~~
node --test tests/acuity.test.mjs
python scripts/check-design-assets.py
python scripts/check-design-parity.py
python scripts/check-icon-registry.py
git diff --check
~~~

Run the browser tests with Playwright installed outside the repository. This PowerShell example uses Edge already installed on Windows.

~~~powershell
$qaPath = Join-Path $env:TEMP 'soapbox-acuity-browser'
npm install --prefix $qaPath --no-save playwright@1.57.0
$env:SOAPBOX_PLAYWRIGHT_LIBRARY = Join-Path $qaPath 'node_modules/playwright'
$env:SOAPBOX_BROWSER_CHANNEL = 'msedge'
node --test tests/acuity.browser.mjs
~~~

The browser suite mounts the site under /laundry-delivery/, checks desktop and mobile presentation, and substitutes a deterministic scheduler response. It also exercises the checked-in disabled configuration. Repeat the unit and browser suites after configuration changes. Separately inspect each actual Acuity scheduler and complete the approved ClickOps booking, independently verify payment and receipt of the customer email, then cancel and verify cleanup. Record the test appointment and redacted evidence outside the repository.

## Official Acuity references

- [Build dynamic links](https://help.acuityscheduling.com/hc/en-us/articles/31917903147021-Building-dynamic-links) and [supported parameters](https://help.acuityscheduling.com/hc/en-us/articles/31919067234445-Parameters-for-dynamic-links).
- [Embed on a third-party website](https://help.acuityscheduling.com/hc/en-us/articles/50974566846989-Add-Acuity-to-a-third-party-website).
- [Create and manage intake forms](https://help.acuityscheduling.com/hc/en-us/articles/16676931038093-Create-custom-intake-forms-and-manage-client-responses).
- [Customize the confirmation page](https://help.acuityscheduling.com/hc/en-us/articles/16676898629133-Customize-the-confirmation-page) and [use email template tags](https://help.acuityscheduling.com/hc/en-us/articles/17949540611213-Personalize-email-templates-with-tags).
- [Configure native subscriptions](https://help.acuityscheduling.com/hc/en-us/articles/28615820183309-Creating-subscriptions).
