# On-site booking with Acuity

Soapbox Caddie handles the entire pickup flow on schedule.html. The browser checks ZIP, lets the customer choose a bag and shows dates and times from Acuity. It collects intake and requests the booking through the Soapbox Caddie API. The server verifies the returned appointment in Acuity before the website displays the confirmation card for the selected bag. A failed or uncertain submission remains unconfirmed.

## API boundary

The browser calls the Node server in server/index.mjs. The backend uses its Acuity credentials for availability, appointment creation and verification. It uses normal client booking validation and rechecks the selected time before attempting to book. The Square Sandbox path tokenizes card details in the Square SDK, then authorizes and captures the test payment on the server. The site never receives raw card details. No Acuity iframe, direct scheduling link or redirect is required.

- Acuity availability and booking APIs use server-side HTTP Basic Auth. Acuity does not support browser CORS for its authenticated API. [Acuity quick start](https://developers.acuityscheduling.com/reference/quick-start).
- GET /availability/dates and GET /availability/times expose client availability. POST /appointments creates a client booking and accepts form answers or a server-selected certificate. GET /appointments/{id} verifies the returned appointment. [Official scheduling walkthrough](https://developers.acuityscheduling.com/page/how-to-schedule-an-appointment-with-the-acuity-scheduling-api) · [Create an appointment](https://developers.acuityscheduling.com/reference/post-appointments) · [Retrieve an appointment](https://developers.acuityscheduling.com/reference/get-appointments-id).
- The documented create-appointment request has no field for card details or Square payment tokens. Acuity documents a GET endpoint for existing appointment transactions and an admin Mark as paid workflow for payments taken elsewhere. This matters because an Acuity balance can remain due after a separate Square charge. [Acuity appointment payment reference](https://developers.acuityscheduling.com/reference/get-appointments-id-payments) · [Acuity external payment guidance](https://help.acuityscheduling.com/hc/en-us/articles/28051970286221-Collect-payment-for-appointments-after-booking).
- Square documents embedded card tokenization and server-side payment authorization with later capture or cancellation. [Square Web Payments card guide](https://developer.squareup.com/docs/web-payments/take-card-payment) · [Square payments integration guide](https://developer.squareup.com/docs/developer-guides/payments-guide).

## Current availability and payment controls

The verified account maps Small ($45, Acuity ID 71507331), Medium ($60, ID 71534170), and Large ($80, ID 71534185) to the SOAPBOX CADDIE calendar in America/Chicago. The optional subscription and separate first-time bag delivery services are outside this checkout. The existing pickup form uses the pickup, drop-off, initial bag drop-off, quantity and laundry instruction fields. The bridge accepts one bag per booked appointment. Approve add-on pricing and first-time onboarding before extending the flow.

Checkout is disabled by default. With credentials present, this mode can still show actual dates and times. The on-site test modes are restricted to the loopback host, one configured email, plan and time, and a server-held certificate. A private single-use Acuity coupon for a 100% discount supports a $0 scheduling and notification test without changing any appointment price. Verify the coupon scope and discount in Acuity before enabling the mode. The coupon is never published by the server.

Square Sandbox tests the full advertised amount as a simulated payment. Sandbox authorization comes first, then Acuity creation and server verification, then Square capture. The sandbox route suppresses native Acuity email and cannot use Square's production API. A definite Acuity rejection voids the Sandbox hold, and an uncertain result enters review. The customer-facing paid route remains disabled pending secure live credentials and an approved way to reconcile Square payments with the Acuity appointment balance and customer notices. No service price or billing policy is changed by this branch.

## Run the backend

Node.js 22 or later. The service runs without a package install. For a local preview use a private environment file stored outside Git:

~~~powershell
node --env-file='C:/private/soapbox-booking.env' server/index.mjs
~~~

Open http://127.0.0.1:8791/laundry-delivery/. The backend can also serve just the booking API for GitHub Pages. For that deployment, configure js/booking-api.js with the approved backend's HTTPS endpoint ending in /laundry-delivery/api/booking/ and allowlist the Pages origin in BOOKING_ORIGINS.

| Setting | Purpose |
| --- | --- |
| ACUITY_USER_ID, ACUITY_API_KEY | Acuity Integrations credentials loaded on the server |
| BOOKING_MODE | disabled for availability only, coupon-test for one approved $0 appointment, or square-sandbox for one controlled Sandbox payment and Acuity booking |
| BOOKING_TEST_PLAN, BOOKING_TEST_DATETIME, BOOKING_TEST_EMAIL | Restrict the test to the approved plan, exact ISO time and inbox |
| ACUITY_TEST_CERTIFICATE | Private one-use full-discount test certificate |
| SQUARE_SANDBOX_APP_ID, SQUARE_SANDBOX_LOCATION, SQUARE_SANDBOX_TOKEN | Sandbox settings. The access token stays on the server |
| BOOKING_HOST, PORT, BOOKING_ORIGINS | Bind address, port and exact allowed origin list. Controlled checkout binds to 127.0.0.1 |
| BOOKING_STATE_DIR | Private state directory for booking attempts, with filesystem-backed duplicate protection |

Store real credentials only in backend secret storage. Keep the attempt store on a private persistent volume supporting atomic file creation before enabling live writes. A request ID lets the page recheck status after an interrupted response without rebooking. The state stores sanitized receipt and reconciliation IDs, plus status. Customer intake stays in Acuity, and the browser stores the in-flight attempt key alone. For a future live release, agree on an operational review path for uncertain create or capture outcomes and add ingress rate limits suited to the selected host.

## Test and release gates

~~~powershell
node --test tests/acuity.test.mjs
$env:SOAPBOX_PLAYWRIGHT_LIBRARY = Join-Path $env:TEMP 'soapbox-acuity-browser/node_modules/playwright'
$env:SOAPBOX_BROWSER_CHANNEL = 'msedge'
node --test tests/acuity.browser.mjs
python scripts/check-design-assets.py
python scripts/check-design-parity.py
python scripts/check-icon-registry.py
git diff --check
~~~

Install the optional browser harness outside the repository with npm install --prefix the temporary soapbox-acuity-browser directory --no-save playwright@1.57.0. The browser tests drive the on-site flow at desktop and mobile widths through the actual Node bridge. Provider boundaries use deterministic fixtures and create no appointment or real payment.

For live acceptance, first verify availability with server credentials in disabled mode. Then obtain approval for a fresh appointment, inbox and one-use coupon. Perform the $0 appointment through the on-site UI using desktop controls, verify the appointment and received confirmation, and cancel the single test. Exercise Square Sandbox with test credentials. Production paid checkout requires approved payment reconciliation, hosting and explicit release approval. The earlier Acuity embed acceptance does not certify this API path.

## Live-site test from this computer

On Windows, run scripts/start-live-acuity-preview.ps1 from PowerShell 7. It prompts for the Acuity user ID, API key and the test inbox. Use a fresh single-use 100% Acuity coupon for Small Bag Pickup when prompted. A prepared coupon in your private local profile is used automatically. The launcher checks real availability and opens the live schedule in Chrome or your default browser. Allow loopback access when the browser requests it. Leave the setup window open during the test.

The preview link activates only for the published schedule page in the tab that opens it. The local server listens on 127.0.0.1:8793 and validates the live site origin and a per-run key. The appointment uses the selected available time and the configured inbox. Acuity checks the coupon before booking. The test submits one appointment without a card. The regular live schedule and local simulator retain their existing configuration. [Chrome loopback access guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access).
