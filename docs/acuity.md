# Soapbox Caddie booking through Acuity

Soapbox Caddie qualifies ZIP codes and lets customers select a bag. Acuity handles appointment availability, contact details, intake, and submission. The site embeds Acuity on wider viewports and links directly to the same native appointment type on narrower viewports. The direct link is also available alongside the embed. Acuity provides the appointment confirmation and manages rescheduling and cancellation according to the client's policies.

## Phase A baseline

The starting branch was main at 1930531. The previous flow stored names, contact details, addresses and pickup windows in session storage, then generated a random order ID. The confirmation and tracking pages displayed demo content. This change replaces those results with guidance on finding Acuity's appointment details. The site saves only the ZIP and plan in the booking draft and purges the legacy simulated confirmation when visiting the scheduler. Existing homepage and pricing links still lead to the booking wizard.

## Configure the native scheduler

1. In the verified client account, open **Scheduling Page → Link**. Copy the general scheduling URL and its exact HTTPS origin into **js/acuity-config.js**. Use the Acuity default scheduling URL with its owner ID, or the account's branded as.me URL. Keep an existing calendarID only if all selected services are supposed to use that calendar.
   Under **Embed Other**, copy the iframe URL and exact origin separately. Soapbox Caddie's console supplies app.acuityscheduling.com with owner and ref=embedded_csp. The direct link uses the branded domain. If the embed is unavailable, customers can still open the direct link.
2. Use **Appointment Types → Direct Scheduling Link** to retrieve the numeric appointment type ID for each approved service. Validate $45 small, $60 medium and $80 large. Keep a plan ID null until its service and payment behavior are approved. Plan IDs must be distinct.
3. Use **Intake Forms** to verify or configure the approved pickup ZIP, address and instructions. Record their IDs from **Client Email → Insert field**. Intake ID fields in the JS configuration are optional public reference values. The site sends only appointmentType and configured owner/calendarID to Acuity. All intake fields and payment details are entered in Acuity.
4. Verify the calendar timezone is America/Chicago along with the appointment duration, hours, lead time, cancellation policy, payment settings, and required intake. The timezone in JS documents the intended configuration. The account controls which timezone customers see.
5. Verify the appointment-specific native confirmation page and customer email. Keep the manage-appointment button and add approved branding, fill-line instructions and tagline using the editor. Verify reminder and cancellation behavior separately.
6. Enable only the acceptance preview until the live tests pass. Review the activation PR and approve release before merging to main, which publishes GitHub Pages. To roll back, set enabled to false in js/acuity-config.js and publish that change. This keeps the site's safe unavailable state. Restore the prior confirmation assignment for the three bag services only with account-owner approval.

## Verified account and acceptance

The public scheduler is soapboxcaddie.as.me. The three existing six-hour pickup types are Small ($45, 71507331), Medium ($60, 71534170), and Large ($80, 71534185). They use the SOAPBOX CADDIE calendar in Central Time. Square requires full payment for regular online bookings. The pickup services share the existing pickup address and special-care fields. The current form accepts the ZIP as part of a free-text address, has no dedicated ZIP field, and includes separately required drop-off fields. The site's ZIP list screens the website handoff only.

On December 18, 2026, the three native Acuity scheduling paths were verified on an enabled loopback preview at the /laundry-delivery/ project path. The preview used the actual Acuity scheduler. In a clean Chrome Incognito window, a controlled Small pickup was booked for December 19 at 8:00 a.m. CST with a one-use 100% coupon. Checkout displayed $0.00 and accepted no card. Acuity showed one matching record and $0.00 owed. The approved inbox received the branded confirmation and management link. The test appointment was cancelled, the client cancellation email was suppressed, and the one-use coupon was expired. No production release was made during acceptance.

Booking Confirmation 2 is assigned to Small, Medium, and Large bookings and includes the pickup address, fill-line instructions, tagline, and native manage link. Acuity kept the original confirmation on the separate New Customer service. The existing 24-hour email reminder and global scheduler logo, styling, hours, and payment policies were retained.

## Current limits

- The public scheduling URL can be opened directly. The site's client-side ZIP check cannot enforce eligibility inside Acuity. Confirm the client's handling for out-of-area addresses, including any native form validation, before release.
- The cross-origin iframe gives the site no trustworthy appointment, payment or fulfillment status. Its load event cannot prove Acuity rendered. The new-tab fallback remains available whenever the scheduler is configured. Use native Acuity confirmation and email. A custom verified Pickup Pass requires a separate verified source for appointment data.
- The existing Peace Plan lists $184 at purchase and $140 per week. Its credit rules grant eight Large pickup appointments per week. This differs from the requested $75 startup, $55 per week, two bags, and $25 per additional bag. The subscription handoff is unavailable pending approved billing and credit rules. Acuity offers native recurring billing and credits on eligible plans with Stripe or Square.
- Acuity's scheduling instructions direct first-time customers to a separate free New Customer Caddie Bag appointment before booking pickup. The integration maps the three pickup types. Review how the website should offer that first-time route before approving activation.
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

The browser suite mounts the site under /laundry-delivery/, checks desktop and mobile presentation, and substitutes a deterministic scheduler response. It exercises both the release mappings and the disabled state. Repeat the unit and browser suites after configuration changes. Verify actual links and availability separately. Use a single approved real appointment for live ClickOps, confirm receipt in the approved inbox and verify cancellation. Keep redacted evidence outside the repository.

## Official Acuity references

- [Build dynamic links](https://help.acuityscheduling.com/hc/en-us/articles/31917903147021-Building-dynamic-links) and [supported parameters](https://help.acuityscheduling.com/hc/en-us/articles/31919067234445-Parameters-for-dynamic-links).
- [Embed on a third-party website](https://help.acuityscheduling.com/hc/en-us/articles/50974566846989-Add-Acuity-to-a-third-party-website).
- [Create and manage intake forms](https://help.acuityscheduling.com/hc/en-us/articles/16676931038093-Create-custom-intake-forms-and-manage-client-responses).
- [Customize the confirmation page](https://help.acuityscheduling.com/hc/en-us/articles/16676898629133-Customize-the-confirmation-page) and [use email template tags](https://help.acuityscheduling.com/hc/en-us/articles/17949540611213-Personalize-email-templates-with-tags).
- [Configure native subscriptions](https://help.acuityscheduling.com/hc/en-us/articles/28615820183309-Creating-subscriptions).
