# Registration API

`POST /api/auth/register` requires these JSON fields:

- `name` and `fatherName`: nonempty strings, trimmed, up to 100 characters.
- `gender`: `male`, `female`, `other`, or `prefer_not_to_say`.
- `dateOfBirth`: real Gregorian calendar date as a `YYYY-MM-DD` string
  (years `0001`–`9999`); it must not be later than today's date in UTC+14.
  No minimum-age restriction is imposed.
- `country`: uppercase ISO 3166-1 alpha-2 code from `src/utils/countries.js`.
  This 249-code list includes territories and excludes non-ISO region codes such as
  `UK`, `EU`, and `XK`; frontend choices should use `GET /api/auth/countries`.
- `email`: valid email address, trimmed and lowercased.
- `password`: existing password policy (see `src/utils/passwordPolicy.js`).
- `referralCode`: existing user or admin invitation code, trimmed and case-insensitive.

`GET /api/auth/countries` is public and returns HTTP 200 with
`{ "success": true, "data": { "countries": ["AD", "AE", "..."] } }`.
The array contains the complete list used by registration validation.

New registrations do not automatically receive a verification email.
`POST /api/auth/register` returns `verificationRequired`, `verificationEmailSent`,
and `email`, but does not issue a session token; `verificationEmailSent` is false.
Users request a verification email when ready. Each link is valid for 24 hours.
If requested email delivery fails or times out, the response reports that delivery
could not be confirmed. A slow SMTP delivery may still arrive afterwards.
`POST /api/auth/verify-email` accepts `{ "token": "..." }` and consumes the
link once after the user confirms it. `POST /api/auth/resend-verification` accepts `{ "email": "..." }`,
rotates the token, and is rate limited. Unverified users can sign in and use
their dashboard, but cannot submit deposits or withdrawals or create a test
checkout until their email is verified. Admin sign-in still requires verification.
Existing accounts without an email-verification flag remain eligible. Changing
an account email resets verification and invalidates prior verification and
password-reset links; request a new verification email for the new address.
`SMTP_USER` and `SMTP_PASS` must be configured for email delivery; set
`SMTP_HOST`, `SMTP_PORT`, `FROM_EMAIL`, and `FRONTEND_URL` as appropriate for
the deployment. Users can request another link if the first expires or sending fails.
Deploy frontend and backend together: the new financial forms fail closed until
the backend returns email-verification status, while an older frontend does not
show the new verification guidance.

The web app signs users and admins out after 15 seconds away from a tab.
Browsers can suspend background timers, so elapsed time is checked when the
page resumes or reopens; the server cannot independently observe background
state. On logout the current token is revoked server-side, without signing out
other sessions. If the device is offline or revocation fails, local sign-out
still happens but the existing token may remain valid until expiry; the login
screen warns about this. The token revocation collection stores only token
hashes and expires records after the corresponding token expires.

Manual deposit and withdrawal requests send an email when submitted and another
when an administrator resolves them. Pending emails do not confirm a deposit
credit or a withdrawal payment. A completed withdrawal email reports the
administrator's status and does not independently confirm an on-chain transfer.
Transaction emails are best-effort: delivery failures are logged and do not
roll back transactions, and there is no automatic delivery retry queue.

When approving a pending deposit, admins may optionally add extra investment
credit. The verified deposit amount remains separate from the extra credit in
transaction records and deposit totals; both increase the investment balance
and follow its existing profit and eligibility rules. The credit and in-app
notification are saved atomically with the approval. Push and email delivery
are best-effort. Amounts use the application's numeric precision limits.
Deploy the backend before the frontend; older servers do not expose the extra
credit control.

New users select a Micro or Macro investment plan; existing users without a
stored plan are treated as Macro. Micro starts with $100–$200 principal,
earns $1 per complete $100 of principal and retained investment profit per
day, and pauses profit when principal falls below $100. After the initial
24-hour withdrawal grace period, $30 of cumulative investment profit unlocks
Micro withdrawals; referral earnings do not count toward this threshold.
Micro accounts do not earn passive referral income. Direct referral bonuses
require the referred user to maintain at least $300 principal for 24 hours:
the bonus is $25, except a Macro referrer earns $50 for a Macro referral.

Micro users may choose to convert when principal plus retained investment
profit reaches $300. Only enough retained profit to reach $300 principal is
transferred; remaining profit stays in the profit balance. Macro withdrawal
rules then apply. Conversion saves the wallet, audit record and in-app
notification together, and attempts an email after commit; email is not
retried automatically. Micro financial operations and conversion require
MongoDB transactions. Deploy the backend before the frontend.

New registrations create in-app notifications for administrator accounts;
push delivery is best-effort and requires an enabled subscription. Approved
KYC records are available to administrators under the Verified KYC section.

Admins can pause investment profit and passive referral income globally or
for an individual user. Global pause overrides individual settings. On resume,
the next credit is no earlier than 24 hours after the latest applicable resume;
paused time is not paid retroactively. Direct referral bonuses remain subject
to the existing eligibility rules and are not paused. Global pauses queue an
email and inbox notice for users registered when the pause is created. The
admin supplies an email subject of 3–100 characters and a message of
5–131,072 characters; the request body is limited to 256 KB. Older clients
that omit the subject use "Profit temporarily paused". Deploy the backend
before the frontend so the custom subject is not ignored. SMTP acceptance
does not guarantee delivery, and the
announcement worker processes a limited number per minute. Bulk announcement
emails, including global profit-pause emails, address each recipient by the
name currently stored on their account. An account with a missing or blank
name receives the in-app notice but no email; this is logged and shown as an
unconfirmed email in dispatch status. MongoDB must be a
replica set or sharded cluster: both Micro and Macro payouts and the controls
now require transactions. Do not deploy without verifying transaction support.

The running backend polls the Federal Reserve and SEC public RSS feeds every
five minutes without an API key. They provide official announcements, not
comprehensive stock, forex, gold or crypto news. On each feed's first successful
fetch, existing items are shown without notifications; later new items queue
notifications for users registered at ingestion time. Provider outages,
finite feed history and queue backlogs can delay or omit items. Push delivery
is best-effort and requires existing VAPID configuration and subscriptions.
An optional `ALPHA_VANTAGE_API_KEY` with NEWS_SENTIMENT access adds its feed;
its first poll also queues its returned articles. The separately embedded
TradingView news widget does not generate application notifications. Market
status uses Alpha Vantage.
Exchange next-bell information requires `TRADING_HOURS_API_TOKEN` and a
TradingHours plan covering the configured markets. `TRADING_HOURS_MARKETS`
is a comma-separated list of up to 50 provider market IDs; the default is
`us.nyse,jp.jpx`, not every exchange or forex/crypto venue. Confirm venue IDs,
coverage, licensing and API access with the provider before relying on times.
Set credentials in the deployment environment, not in source control.

Admins can preview and confirm withdrawal-issue notices only when there is an
actual issue. The announcement option queues users whose role is `user` and
whose KYC status is `APPROVED`; eligibility is checked again before sending.
The withdrawal option targets only the user of the selected pending withdrawal
and is skipped if that request is no longer pending. The notice estimates
2–5 days without guaranteeing resolution. Neither option changes withdrawal
status or balances. Queue creation requires MongoDB transactions (a replica set
or sharded cluster) and delivery requires the cron worker and configured SMTP.
The admin notice history reports notifications created, SMTP acceptance,
unconfirmed attempts, skipped recipients, and unknown outcomes. SMTP acceptance
does not guarantee inbox delivery, and an unconfirmed attempt may still have
been delivered. Interrupted deliveries can become unknown and are not
automatically retried, to avoid duplicate messages; review before resending.

The backend checks reminder eligibility every five minutes and attempts at
most one KYC and one deposit email per user per 24 hours, beginning at least
24 hours after registration. Existing eligible users are included. Users with
unverified email addresses are excluded until they verify; legacy accounts
without an email-verification flag remain eligible. Inactive users are
excluded. Pending KYC or deposits receive an under-review message, not a
request to resubmit. Approved KYC and any completed or approved deposit stop
their respective reminders. An existing positive principal or first-deposit
date also suppresses deposit reminders for legacy accounts. Attempts are
claimed in MongoDB across workers; failed SMTP attempts are logged and tried
again after 24 hours. Delivery may
be delayed by downtime, processing backlogs, or SMTP failures. SMTP must be
configured and the server cron must be running; email delivery is not
guaranteed. This does not change email-verification requirements.

Admin user overviews and financial ledgers distinguish pending, approved,
completed, and rejected deposit and withdrawal-request counts. The queue's
request number includes all earlier requests of that type, regardless of their
current status; it is context, not a reason given by the user. Deposit
principal at submission is recorded for new manual requests only.

Admin `GET /api/admin/user-overview` accepts an optional `country` filter using
an ISO country code, or `UNKNOWN` for missing or invalid country values. It
combines with search and status filters before pagination. The country is the
user's recorded registration country, not a current location.

The admin user overview includes monthly daily-yield reporting in UTC. The
current month's credited amount comes from recorded daily-yield transactions;
the month-end and next three calendar months are estimates using the current
$100-step rule and next scheduled credit. While the main balance is at least
$300, each credit is $1 for every complete $100 of main balance plus retained
profit; referral balance is excluded. Each projected credit increases retained
profit for subsequent estimates. Forecasts assume no deposits, withdrawals or
schedule changes, exclude referral income and withdrawal fees, and are not
payment obligations. Missing wallets or unavailable schedules are reported as
unavailable rather than as zero. Existing credits and schedules are not changed
when the rule is deployed; it applies at the next scheduled credit.

The admin financial report for a selected user separates recorded investment
profit, direct referral bonuses and passive referral credits, and reports
completed versus pending withdrawals. Requestable gross and estimated net
reflect current wallet funds, eligibility and the 20% fee; a valid destination
and admin review are still required. Completed withdrawal status does not
independently confirm an on-chain transfer. Passive referral projections use
currently qualifying direct referrals and their schedules, assume they remain
eligible, and exclude future direct bonuses or new referrals. Current-month
totals include recorded credits; future months are estimates only. Unknown
balances and schedules make the affected estimates unavailable.

Admins can correct a pending manual TRC20 deposit with an uploaded proof by
supplying `correctedAmount` and `correctionReason` (10–300 characters) when
approving. The verified amount must be positive with at most two decimals.
The transaction retains the submitted amount, reason, reviewer, and review time.
A corrected amount may be below the submission minimum because it represents
funds actually received; the $300 principal threshold for starting profit
still applies. Uncorrected approvals retain their existing minimum rule.
Deposit approvals, rejections, and Binance webhook credits use MongoDB
transactions to prevent duplicate or partial credits. MongoDB must support
multi-document transactions (replica set or sharded cluster); standalone
servers cannot resolve deposits. Deploy the backend before enabling the
correction controls in the frontend. The optional
`src/tests/depositDatabase.test.js` integration test requires
`MONEXA_TEST_MONGO_URI` pointing to a local replica set and database named
`monexa_admin_test`; without it, that test is skipped.

Withdrawal requests for both plans must be at least $10 gross, before the
20% fee. This minimum applies during the initial grace period as well; existing
pending requests are unaffected. A balance below $10 cannot be requested until
the total available balance reaches the minimum.

For withdrawals submitted under the current policy, an approved request of at
least $50 made when the $50 unwithdrawn profit and referral target is met
permanently removes that target for later requests. Pending and rejected
requests do not unlock it; an early grace-period request does not qualify unless
the target was also met. Existing requests created before this change do not
contain a qualifying snapshot and cannot be reliably classified automatically.
An administrator may review a historical completed withdrawal of at least $50
using `POST /api/admin/users/:userId/withdrawal-unlock` with `transactionId`
and a review `reason` (10–300 characters). This records the administrator, time,
and reason on the transaction; only historical requests without a qualifying
snapshot are eligible for review. It does not change the balance or transaction
status. KYC, available balance, and the 20% fee still apply.
If a request reserves principal below $300, yield pauses and an in-app
notification explains the shortfall; rejection restores reserved funds.

Admins can deduct investment using `POST /api/admin/users/:userId/investment-deduction`.
Supply a unique 24-hex `requestId`, a positive `amount` with at most two
decimal places, and a `reason` of 10–300 characters. Reusing the same request
ID with identical details returns the existing result; different details are
rejected. The deduction cannot exceed current principal and does not debit
profit or referral balances. The transaction records the admin, reason and
balances before and after; the reason is visible to the user. An in-app
notification, transaction and wallet update commit together in a MongoDB
transaction. Push delivery is best-effort. If principal falls below $300,
profit pauses and its next schedule is cleared. Wallet writes use optimistic
concurrency so stale saves fail instead of overwriting newer changes. A
replica set or sharded cluster is required. After an uncertain response,
retry the same request ID or check history before creating a new request.

Login, `GET /api/auth/me`, and `PUT /api/user/profile`
responses include `country`. It is `null` for existing users without one.
The new fields are required for registration but remain optional in stored
user records so older accounts continue to work.

`GET /api/auth/me` also returns `fatherName`, `gender`, and `dateOfBirth`
in `data.user`, with `null` for fields not yet set.
`PUT /api/user/profile` accepts those three fields and `country` as optional
updates, using the same validation rules as registration. Omitted fields are
preserved, so existing clients and users may update their profile without
filling in every field. Supplied fields cannot be blank or null. The response
includes the saved values alongside the existing profile fields.

Profile pictures are private to the signed-in user and stored in their user
record. `PUT /api/user/profile-picture` accepts one multipart field named
`picture` (JPG, PNG, or WebP, maximum 512 KB); replacing it overwrites the
previous picture. `GET /api/user/profile-picture` returns the authenticated
user's image with `Cache-Control: private, no-store`, or HTTP 404 when none
exists. The profile page resizes selected images before uploading.
`DELETE /api/user/profile-picture` removes the authenticated user's picture;
it succeeds even when the user has no picture.

Run focused tests with `node --test src/tests/registration.test.js` from the
`Backend` directory.
