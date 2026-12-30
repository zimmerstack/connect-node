# Building on @zimmerstack/connect: rules for coding agents

You are writing code that calls the ZimmerStack Connect API through its official package. A write
through it changes a real hotel's prices and rooms on every booking site it sells on. The package
enforces most of the API's rules for you; this file is the rest. Keep it in the repository (as
AGENTS.md or CLAUDE.md) and follow it. The whole API reference, in one file an agent can read:
https://docs.zimmerstack.com/llms-full.txt

## The key

- It lives in the environment variable `ZIMMERSTACK_CONNECT_KEY` on a server. Never write it into a
  file that is committed, a log line, an error message, a URL, a test fixture or anything a browser
  or a mobile app receives. Never print it. `new ZimmerStack()` reads it by itself.
- The package refuses to start in a browser or in React Native. Do not work around that: the
  person's own frontend calls their own server, and the server calls ZimmerStack. Never put the key in
  a variable a bundler sends to the browser (`VITE_`, `NEXT_PUBLIC_`, `REACT_APP_`, `EXPO_PUBLIC_`).
  An app with no server gets the smallest one: https://docs.zimmerstack.com/guides/node-package#no-server. A plain
  `fetch` from a browser is refused too ("Failed to fetch"), on purpose.
- `zsk_test_…` is a sandbox: nothing reaches a channel. Build and test with it. `zsk_live_…` is a real
  hotel. The package refuses to WRITE with a live key under a test runner; never switch that off to
  make a test pass.
- A software vendor's company key acts on one hotel at a time: `zs.forProperty(propertyId)`
  (`zs.properties.list()` names them), or `ZIMMERSTACK_PROPERTY_ID` in the environment for an app that
  serves one hotel. A test company key that reaches one sandbox finds it by itself; with several,
  name one; a live key never guesses.
- No key yet: a software company signs up, free, at https://www.zimmerstack.com/partners/pms-companies#join
  and makes its test key in the partner portal: Developers → Create company key → Your sandbox
  (zsk_test_), with "Also add and remove hotels" ticked. A hotel's owner makes one in Admin →
  Developers → API keys.
- A software company builds in the order a hotel is made, all with that test key: `zs.properties.list()`
  (the hotels the key reaches), `zs.properties.create(hotel)` (a test hotel in its sandbox, born with its
  first room type and one room-only rate plan), then on `zs.forProperty(id)`: `roomTypes.save`,
  `ratePlans.save`, `availability.set` and `rates.set`. The same steps, one page each:
  https://docs.zimmerstack.com/partner/test-key
- A key is zsk_live_ (or zsk_test_ on a sandbox) + 40 letters and digits + a 6-character checksum (the CRC32 of everything before it, in base 62), so a key can be told from a look-alike without asking us. Where a person pastes a key (a settings screen, a
  deploy script), check it with `checkKey(value)` first: it tells a mistyped or cut-short key from a real
  one without sending it anywhere, and its `message` never contains the key.
- The key your code runs on is replaced by a person, never by code: no route makes, rotates or revokes
  a hotel's own key or a company key. Every key can be rotated, company keys included: the new key is shown once and the old one keeps answering for 24 hours, then answers 401 API_KEY_REVOKED. A key reported as found in a public place (for example by GitHub secret scanning in a public repository) is revoked at once and its holder is emailed: requests on it answer 401 API_KEY_REVOKED.
  So when calls suddenly answer `API_KEY_REVOKED`, do not retry: tell the person to make a new key.
  (The one thing that is by API: the keys a software partner made on a hotel, below.)
- When something is wrong, run `npx @zimmerstack/connect doctor` before changing code: it checks the
  key, the hotels and scopes it reaches, every budget, the last day's refused requests, the webhook
  endpoints and the sync state, and says what to do about each. It only reads and never prints the key.

## Let the package pace; never work around it

- It reads every budget in the `RateLimit` headers and slows down before one runs out, and sends one
  hotel's writes one at a time, in order. It sends a request again only when that is safe: a 429
  always, after its `Retry-After`; a 5xx or a network failure only for a read, or for a write that
  carries an idempotency key (a delete carries none, and is never sent twice). Anything else is a
  `ZimmerStackError` at once. Do not wrap its calls in your own retry loop, and never resend a 4xx
  other than 429: it is a verdict on the request. Fix the request.
- Per minute: 120 requests and 30 writes per key; 300 and 60 for all of a hotel's keys together.
  A write is every call that is not a read. A hotel also has budgets per hour and per day that count
  CHANGED cells (at least 10,000 an hour, 30,000
  a day). Hitting one is `error.code === "RATE_LIMITED"` with `error.retryAfterSeconds` and
  `error.freesAt`: tell the person when to try again; do not sleep through an hour. A job that may wait
  passes `{ maxWaitSeconds: 3600 }` on the call: the package then holds it and tells `onEvent` when it
  lands. `zs.limits.get()` answers every budget with what is left of it.
- One instance per process (`new ZimmerStack()` once, in a module). Two instances do not share a pace.
  Under a company key each hotel (`zs.forProperty(id)`) has its own queue and its own pace: one hotel's
  budget never holds up another's calls.
- Never write on a timer, in a loop over all nights, or "to be safe". Send what a person changed,
  when they changed it: `zs.grid.save(edits)` folds nights into ranges and splits a large save.
- Do not poll faster than every 15 seconds (`zs.batches.wait` already does it right), and stop.

## Every limit, from the API's own table

The package keeps inside these by itself; they are here so you can size a job. `zs.limits.get()` answers
the same rows for your key with what is left of each. "At least" is what the smallest hotel gets: a larger
hotel gets more, and `zs.limits.get()` says exactly.

- `api-address`: 1,200 requests, 60 s fixed, per address, on each API machine.
- `ip`: 240 requests, 60 s sliding, per address.
- `ip-auth`: 20 failed authentications, 60 s sliding, per address.
- `key-auth`: 5 failed authentications, 60 s sliding, per address and key.
- `global-unauthenticated`: 1,200 requests, 60 s sliding, per everyone without a verified key.
- `requests`: 120 requests, 60 s sliding, per key.
- `writes`: 30 writes, 60 s sliding, per key.
- `property`: 300 requests, 60 s sliding, per property (all its keys).
- `property-writes`: 60 writes, 60 s sliding, per property (all its keys).
- `cells`: 20,000 cells, 60 s sliding, per property (all its keys).
- `company`: 1,200 requests, 60 s sliding, per company key (all its hotels).
- `global`: 3,000 requests, 60 s sliding, per everyone.
- `hosted`: 1,200 requests, 60 s sliding, per everyone, through the hosted MCP address.
- `hosted-partner`: 120 requests, 60 s sliding, per partner, through the hosted MCP address.
- `hosted-partner-day`: 5,000 requests, rolling 24 hours, per partner, through the hosted MCP address.
- `hosted-key-auth`: 5 failed authentications, 60 s sliding, per key, through the hosted MCP address.
- `hosted-sender-auth`: 10 failed authentications, 60 s sliding, per sender, through the hosted MCP address.
- `hosted-auth`: 300 failed authentications, 60 s sliding, per everyone, through the hosted MCP address.
- `bookings`: 20 bookings, 60 s sliding, per key.
- `property-bookings`: 40 bookings, 60 s sliding, per property (all its keys).
- `property-bookings-day`: 500 bookings, rolling 24 hours, per property (all its keys).
- `direct-cancels`: 10 cancels, 60 s sliding, per key.
- `property-direct-cancels-day`: 50 cancels, rolling 24 hours, per property (all its keys).
- `no-shows`: 10 no-shows, 60 s sliding, per key.
- `property-no-shows-day`: 100 no-shows, rolling 24 hours, per property (all its keys).
- `cells-hour`: at least 10,000 changed cells, one clock hour (UTC), per property (all its keys).
- `cells-day`: at least 30,000 changed cells, rolling 24 hours, per property (all its keys).
- `vendor-cells-day`: at least 150,000 changed cells, rolling 24 hours, per software vendor (all its hotels).
- `shield-lane`: at least 500 closing cells, one clock hour (UTC), per property (all its keys).
- `structure-creates`: 20 new room types and rate plans, 60 s sliding, per property.
- `structure-creates-day`: 300 new room types and rate plans, rolling 24 hours, per property.
- `structure-edits-day`: 300 changed room types and rate plans, rolling 24 hours, per property.
- `structure-deletes-day`: 60 deleted room types and rate plans, rolling 24 hours, per property.
- `vendor-structure-creates-day`: at least 500 new room types and rate plans, rolling 24 hours, per software vendor (all its hotels).
- `vendor-remote-properties-day`: 10 hotels, rolling 24 hours, per software vendor.
- `vendor-property-removals-day`: 10 hotels, rolling 24 hours, per software vendor.
- `partner-new-properties-hour`: 20 hotels, one hour, per software partner.
- `partner-new-sandboxes-hour`: 30 sandboxes, rolling hour, per software partner.
- `connect-links-hour`: 10 connect links, rolling hour, per property.
- `partner-connect-links-hour`: 120 connect links, rolling hour, per software partner.
- `modifier-changes-day`: 6 changes, rolling 24 hours, per property.
- `rate-resends-day`: 3 re-sends, rolling 24 hours, per property.
- `full-sync-hour`: 1 full sync, rolling hour, per OTA connection.
- `partner-support-tickets-day`: 20 tickets, rolling 24 hours, per software partner.
- `partner-support-messages-hour`: 60 messages, rolling hour, per software partner.
- `maxUpdatesPerRequest`: 1,000 entries, per request.
- `maxCellsPerRequest`: 5,000 cells, per request.
- `maxBodyBytes`: 1,048,576 bytes, per request.
- `horizonDays`: 500 nights, per request.
- `maxNightsPerBooking`: 90 nights, per request.
- `newEntitiesPerRequest`: 20 new room types and rate plans, per request.
- `maxRoomTypes`: 18 room types, per property.
- `maxRatePlans`: 180 rate plans, per property.
- `maxActiveKeysPerProperty`: 5 keys, per property.
- `maxActiveCompanyKeys`: 5 keys, per software partner.
- `maxSandboxes`: 5 sandboxes, per software partner.
- `maxAllowedCidrs`: 20 addresses or ranges, per key.
- `idempotencyRetentionDays`: 7 days, per key.
- `maxSupportMessageChars`: 5,000 characters, per request.
- `maxSupportTicketProperties`: 200 hotels, per request.

## Money and dates

- A price is SENT and READ in major units of the hotel's own currency, with that currency's own decimals (ISO 4217: 2 for
  rupees, euros and dollars, 0 for yen; `decimals` on `GET /property`). Send a number or a decimal string (4500.50 or
  "4500.50"); read `rate` ("4500.50") beside `currency` and `decimals`. It is kept exactly: never round a price yourself.
  `zs.grid.load` gives major units; `zs.grid.save` takes them.
- `rateMinor` and every other `…Minor` field is HUNDREDTHS of the major unit for every currency (450050 = 4500.50;
  1500000 = 15000 yen), which is the ISO minor unit only where the currency has two decimals. Prefer `rate`.
- A price sent as a NUMBER with more decimals than the currency has (4500.505 in rupees) is rounded and named in
  the answer's `rounded` list, and so is a fraction in a currency that has none (15000.5 yen): show that list to
  the person, never hide it. A price sent as a decimal STRING takes at most two decimals: one with more
  ("4500.505") is refused, 400 `VALIDATION`, and nothing is written. It is never rounded for you.
- Never do money arithmetic on floats, and never divide by 100 yourself. The package's helpers work on the
  strings: `toAmount(value, decimals)`, `addAmounts`, `subtractAmounts`, `multiplyAmount(amount, factor, decimals)`,
  `compareAmounts`, `formatAmount(amount, { currency, decimals, locale })`. A ledger that stores whole minor
  units (cents, paise, yen) converts with `amountFromMinorUnits` and `amountToMinorUnits`; an API `…Minor`
  field becomes the string with `amountFromHundredths(rateMinor, decimals)`. `decimals` always comes from the
  API's answer, never from a table of your own.
- A date is a plain `YYYY-MM-DD` calendar day in the hotel's timezone. Never build one with
  `new Date()` arithmetic in local time; use `eachDate(from, to)`.
- `stopSell: true` closes ONE rate plan on that night: a switch. The room type's other rate plans keep
  selling, and so does a rate an OTA derives on its own side. A room count of 0 (`zs.availability.set`)
  is a COUNT: it closes the room type everywhere, and an OTA cancellation or your next count moves it. To
  close a room type and keep it closed, do both in one call: `zs.availability.close` (below). Say which
  of these a button does. Never a zero price.
- Writes may reach 500 days ahead. A write is accepted (202) when it is in ZimmerStack's record; it
  reaches the channels in seconds to minutes. `zs.sync.get()` says how far along it is.

## Sent is not held: read what comes back

- A 202 says "in ZimmerStack's record", not "on the booking sites". Show "saving" until
  `zs.batches.wait(batchId)` reads `landed`. `failed` is not a network error to retry: the channel
  manager refused a value (`parkedCells`, `lastError`) or the write named a room type or rate plan that
  reaches no channel (`unreachable`). A refused value is held, not sent again: send a corrected value for
  those nights. Sending the same value again is refused with the same words.
- Read every write's answer, not only its status: `rejected` (cells not written, with the reason),
  `rounded` (prices kept differently from what was sent), `priceWarnings` and `warnings`. Show them to the
  person who saved.
- A value that ZimmerStack's record and the channel manager both already hold is dropped as unchanged
  (`noopCells`): it is not sent again. So sending the same grid twice does no harm, and it does not
  "refresh" the channels either: never resend on a timer to be safe.
- Someone can change a price or a stay rule on the channel manager's side or in an OTA's extranet. A
  nightly read finds it: `channel.drift.detected` names the nights (`data.drift.cells`, your value and
  theirs), your value is sent again unless the hotel switched that repair off, and `channel.drift.healed`
  follows when a later read agrees. `zs.sync.get()` carries `rates.driftCells`. Show it; never answer it
  by pushing the whole calendar every night.
- `channel.sync.alert` says a problem began (`data.sync.event`: a refused value, a disconnect, prices or
  room counts that stopped going out, a setting changed) and `channel.sync.recovered` that it ended. Show
  both to the hotel; neither is a reason to resend everything.
- A night more than a year ahead that your software never wrote is closed on the booking sites. A room
  count you write for it is sent as written; otherwise it opens by itself when it comes inside the year.

## See what a write will do, and read what it did not do

- Every answer of `zs.availability.set`, `zs.rates.set` and `zs.restrictions.set` may carry `notices`: what
  the write did NOT do, one sentence each with a stable `code`, a `level` (warning or info) and an
  `action`. Read them after every save with `noticesOf(accepted)` and show the warnings to the person
  who saved (`message` and `action`). Branch on `code` (`NOTICES` lists all 20 with what each
  means); a code you do not know was added later, so show it too. A notice is never an error: the write
  was accepted.
- The two that explain most surprises: `ROOM_STILL_ON_SALE` (you stop-sold one rate plan and the room
  still sells through `otherRatePlanIds`) and `COUNT_ZERO_IS_NOT_STOP_SELL` (a count of 0 is a count, which
  the next OTA cancellation or your next count moves).
- `zs.availability.dryRun(updates)`, `zs.rates.dryRun(updates)` and `zs.restrictions.dryRun(updates)` answer
  what the same `set` WOULD do and write nothing: a `WritePreview` (`dryRun: true`, `verdict`, what would
  change, what is already held, the notices), never a `WriteAccepted`. Use one before a large or unusual
  write, or to show a person what a button will do. It spends the minute budgets like the write it
  previews (one request, one write, the same cells), so it is not a free read of the calendar: never
  dry-run on a timer or to "check" a night. `zs.rates.get` and its siblings are the reads.
- `zs.availability.close({ roomTypeId, dateFrom, dateTo })` closes one room type on those nights everywhere:
  its count goes to 0 and stop-sell is switched on for every one of its rate plans. Read `notReached` in
  the answer: it names what the close could not reach (a rate an OTA links on its own side is closed only
  by the count). `zs.availability.reopen` undoes exactly that close; pass `available` when your software
  knows how many rooms are free now. `closeDryRun` and `reopenDryRun` show what each would do. Call
  close and reopen from a person's action or a rule a person set; never from a loop over all rooms.
- When a person asks "why is this night not selling as we sent it", call
  `zs.explain.night({ roomTypeId, date })` and show its `summary`: what your software last sent, what
  ZimmerStack's record holds and who set it, what the channel manager was last seen holding, and any
  value it refused, in its own words. It reads the channel manager's copy as last seen, never a booking
  site's own screen; `seenAt: null` means "never read back", not "wrong". Never loop it over a calendar.
- Each night one more date comes onto a hotel's calendar, and the hotel chooses how it opens:
  `zs.newDates.get()` reads the choice and `zs.newDates.set(true)` makes every new date open closed
  (0 rooms until a count is written for it); `set(false)` makes it open for sale again. It changes new
  dates only, never a date already on the calendar, and the hotel's own people can switch it too. Call
  `set` from a person's choice or a setting of your product, never to close dates that are on sale:
  that is `zs.availability.close`. A hotel that runs the ZimmerStack PMS also chooses how far ahead
  its dates open: `zs.newDates.setDaysAhead(500)`, or `365`. That too is the hotel's choice: call it
  from a person's choice, never on your own.

## Bookings and events: the webhook is the nudge, the log is the truth

- Every event of a hotel (an OTA booking arriving, changing, cancelled; a website booking; a channel
  problem and its end; drift) has a `sequence`, one higher than the hotel's last. The webhook carries it,
  and `GET /events` lists every event once, in that order, for 90 days.
- Build the receiver so nothing depends on a delivery: verify it (`verifyWebhook`), answer 2xx at once,
  then read the log from the place you saved:
  `for await (const event of zs.events.all({ after: place })) { apply(event); place = event.sequence; }`
  and save `place` with what you applied, in one transaction. Run the same loop on a schedule (every few
  minutes is plenty) and after a restart: a missed, repeated or out-of-order delivery then changes nothing.
- `event.data.booking.version` counts a booking's events (1, 2, 3 …). A copy you hold with a higher
  version is newer than the event in your hand: do not overwrite it.
- `onGap` on `zs.events.all` fires when the log no longer holds what follows your place (a first run, or
  an outage longer than the log keeps): read `zs.channelBookings.all({ since })` and
  `zs.directBookings.all({ since })`, then carry on from the log.
- Narrow an event with `isOtaBookingEvent`, `isWebsiteBookingEvent`, `isSyncEvent`, `isDriftEvent`,
  `isConnectEvent`. A type you do not know is skipped, never an error: new types are added without notice.
- Two families are about your ACCOUNT, not one hotel: `platform.incident.*` (`isIncidentEvent`) and
  `support.ticket.*` (`isSupportTicketEvent`). They carry no `property` and no `sequence` and are not in
  the event log. Check for them BEFORE any code that reads `event.property`; `zs.status.get()` and
  `zs.supportTickets.get(id)` are the reads behind them.
- A cancelled room stays in `rooms[]` with `status: "CANCELLED"`; `stay` and `occupancy` count the rooms
  still live. `finance.virtualCard: true` means the OTA pays the hotel with a card it issues: the guest
  owes the desk nothing for the room. No card number is ever sent.

## Guest contact

- A guest's phone and email are returned by the API until 30 days after checkout. After that guest.phone and guest.email are null and guest.contactWithheld says "retention", so you can tell withheld from a booking that never had one. The name, the stay and the money stay.
  Copy what you need into your own system when the booking arrives; do not plan to read it back later.
- `guest.contactWithheld` says why `phone` and `email` are null: `"retention"` is final, `"unavailable"`
  means ask again. Never treat null as "the guest gave none" when it is set.
- When a hotel removes a guest's details, every read of the booking shows the name "Guest removed", no phone and no email, guest.contactWithheld "removed", and guestDetailsRemovedAt, the instant it was done. The stay and the money stay as they were. No webhook is sent for it: you learn of it on your next read of the booking.
  Then remove that guest's details from your own copy of the booking too.
- Every read that returned contact is logged (the key, the partner behind it, when, which bookings) and the hotel's owner sees the list. Read contact only where a person needs it.
- An endpoint receives phone and email only while its owner has guest contact switched on; it can be switched at any time. A partner's company endpoint starts with it off.

## Webhook endpoints by API (a software partner's company key)

- With the scope `webhooks:manage` a company key creates, changes, pauses, resumes, tests and recovers
  its own company webhook endpoints: `zs.webhookEndpoints.*`. No hotel is named: an endpoint is the
  partner's. A test key manages test endpoints (your sandboxes' events), a live key live ones.
- The signing secret is in the answer of `zs.webhookEndpoints.create` and `.rotateSecret`, once. Store it
  in the server's settings at that moment (never in code, a log or a chat); no call reads it back.
- Before planned downtime call `zs.webhookEndpoints.pause`: events are held and `resume` sends them, oldest
  first. After an outage call `zs.webhookEndpoints.recover(id, since)`, or simply read the log.
- `zs.webhookEndpoints.delete` is for good and takes the delivery log with it: only on a person's action.

## Going live, connect links and a hotel's keys (a software partner's company key)

- A hotel you add (`zs.properties.create`) is live from the start. A hotel that joined you through
  ZimmerStack is not: until it is, a call that names it answers `ARI_NOT_AUTHORITATIVE`.
  `zs.forProperty(id).readiness.get()` answers four checks, each with a sentence and what to do.
- To send a year first, pass `{ beforeGoLive: true }` on each call: `zs.rates.set(prices, { beforeGoLive: true })`.
  Prices and stay rules sent this way are stored and wait (the answer says `heldUntilGoLive: true`).
  A price for every rate plan and night of the year ahead is what the readiness report asks for.
- ROOM COUNTS ARE NOT SENT AHEAD. Until the hotel is live a room count may only LOWER what is on sale:
  one at or below what is on sale goes to the booking sites at once (a held count would oversell a
  room), and one that raises it is refused in the answer's `rejected` list (`NOTHING_ACCEPTED` when
  nothing else in the request landed), because the hotel's own people may still be running its counts.
  Do not loop on that refusal and do not try to work around it: send the room counts with
  `zs.availability.set` right after `goLive` answers.
- `zs.readiness.goLive()` makes your software the hotel's source of truth. Call it when a person decided
  to, once `ready` is true. `NOT_READY` lists the checks that did not pass (`err.details`): fix them and
  call again; never retry it in a loop. Only ZimmerStack support switches a hotel back.
- Connecting a booking site: `zs.connectLinks.create({ propertyId, channel })` (scope `channels:connect`,
  a LIVE key: a test key is refused) answers a one-time `url` for the hotel's own person, who types the
  hotel's id at the booking site (MakeMyTrip also its access token) and confirms every room and rate match
  on ZimmerStack's page. Only Airbnb is connected from the link alone (the host signs in on Airbnb's own
  page): every other booking site must first accept our connectivity partner for the hotel, in its extranet
  or through its support. Send `hotelStep` to the hotel first and the `url` once that step is done. Never
  ask a hotel for a booking site's sign-in, hotel id or token, never store one, and never build a screen
  that takes one: no call accepts it.
  Listen for `channel.connect.completed`, `channel.connect.expired` and `channel.connect.stuck` (match on
  `data.connect.linkId`). A stuck link stays open: `data.connect.stuck` says where and why, and you finish it
  from your side (the partner portal, or `zs.connections.openConsole`).
- `zs.hotelKeys.list`, `.create`, `.rotate` and `.revoke` (scope `keys:manage`) manage the keys you made on
  a hotel you added; never a company key, never the hotel's own. A rotation makes a new key with the same name, scopes, addresses and expiry; the old one keeps answering for 24 hours (retireAt), then stops.
- A VALUE SHOWN ONCE is in one answer and nowhere else: the `key` of `zs.hotelKeys.create` and `.rotate`,
  the `url` of `zs.connectLinks.create`, the `secret` of `zs.webhookEndpoints.create` and `.rotateSecret`.
  Take it with `shownOnce(answer)` and put it in the server's secret store in the same step. It is null
  on a retry of the same request: `shownOnce` then throws `ZimmerStackShownOnceError`, whose `nextStep`
  names the call that gets a new one. Never write code that stores `answer.key ?? ""`. Log
  `withoutShownOnce(answer)`, never the answer itself.

## A hotel's OTA connections: re-map, disconnect, the console

- `zs.connections.*` is for a software partner's company key. Once a booking site is connected, your company key manages that connection for the hotel without your partner portal: read and change which of the hotel's rate plans feeds each room and rate of the booking site (the mapping), disconnect one booking site, and open the channel console for the hotel. The hotel is propertyId in the path and the connection is channelId, as GET /channels gives it with X-ZS-Property naming the hotel. Each request does what the partner portal's own button does, and each is on the hotel's activity log, which the hotel's owner reads, with your key's name.
- Scope channels:connect, which only a company key can hold and which is never ticked by default. A hotel's own key is 403 COMPANY_KEY_REQUIRED. No route reads X-ZS-Property. A live key only: a sandbox has no real OTA, so a test key is 409 LIVE_KEY_REQUIRED. The hotel must be one you have access to, and managing connections must be part of your access (409 CHANNEL_NOT_AVAILABLE, details.reason not_in_your_access: write to support). So every call names its hotel as the first argument and
  `forProperty` is not read. `channelId` comes from `zs.forProperty(propertyId).channels.list()`.
- `zs.connections.mapping(propertyId, channelId)`: GET /properties/{propertyId}/channels/{channelId}/mapping reads the booking site's rooms and rates again, live, and answers one line for each rate of each room (one per number of guests where the booking site prices so): the line's id, what is matched to it now (ratePlanId, yours from GET /catalog, or null), a suggestion for a line with no match, and blocked when the line cannot be matched (the booking site derives it from another rate, or another hotel of the same account holds it). ratePlans lists the hotel's rate plans a line can take. It takes a few seconds: the booking site is asked each time. Show a
  `suggestedRatePlanId` to a person as a suggestion; never save one a person did not confirm.
- `zs.connections.saveMapping(propertyId, channelId, lines)` sends `lines` as the body. PUT the WHOLE matching: every line you want matched, each with a ratePlanId. A line that can be matched and is left out, or sent with ratePlanId null, is unmatched by the save. Lines that are blocked are never changed. Where usesPrimary is true, one line of each rate carries its availability and stay rules: send primary true on that one, or leave primary out on every line of the rate to take the default (the highest guest count). Where mapEveryLine is true (Booking.com) every line that can be matched must be. One room of the booking site takes rate plans of ONE of your room types. The save is checked as the screen's is; a matching that breaks a rule is 400 VALIDATION with data.details.problems naming each line, and nothing is changed. A save that holds what the connection already has answers changed: false and sends nothing.
- A refused save is a `ZimmerStackError` with the code `VALIDATION`: read `err.details.problems` and show each
  one beside its line. data.details.problems of a refused save, each with the lineId it is about: NOTHING_MAPPED (no line has a rate plan) · UNKNOWN_SLOT (a lineId the booking site does not list now: read the mapping again) · BLOCKED_SLOT (the line cannot be matched) · UNMAPPED (this booking site wants the line matched) · UNKNOWN_RATE_PLAN or UNKNOWN_PLAN (not a rate plan of this hotel on the channel manager) · ROOM_SPLIT (one room of the booking site was given rate plans of two of your room types; otaRoomCode names it) · PRIMARY_MISSING or PRIMARY_MULTIPLE (a rate needs exactly one primary line; lineIds names its lines).
- A new matching sends no price by itself. After a save that changed something, send POST /channels/{channelId}/full-sync for that connection (X-ZS-Property naming the hotel): the newly matched rates then receive their prices and room counts. With the package: `zs.forProperty(propertyId).channels.fullSync(channelId)`,
  once, after a save that answered `changed: true` (for Airbnb, once `remaining` is 0). A connection takes
  one full sync an hour, so save the whole matching first.
- Airbnb matches one listing to one rate plan, one change per request, each about half a minute: the answer says remaining, so send the same body again (with a new x-idempotency-key, or none) until remaining is 0, waiting a few seconds when waiting is true. A disconnect of Airbnb unlinks its listings the same way before it removes the connection: done false, remaining, send it again. The client makes a new idempotency key for every call, so call the same method again with the same
  arguments; never pass one `idempotencyKey` to two of these calls.
- `zs.connections.listingStayRules(propertyId, channelId, listingId)` and
  `zs.connections.saveListingStayRules(propertyId, channelId, listingId, changes)`: An Airbnb listing has stay rules of its own, kept on Airbnb: the hours of notice a booking needs, the booking window (how many days ahead a guest may book), the days kept free between two stays and the longest stay. GET /properties/{propertyId}/channels/{channelId}/listings/{listingId}/stay-rules reads them again and answers the choices beside them. listingId is otaRoom.code of the listing's line in the mapping read, and the listing must be matched to a room of the hotel in the path. PUT the same address with changes: only the fields to change, each with from (what your read gave) and to. A value that changed since your read is 409 LISTING_CHANGED with what the listing holds now in data.details.stayRules, and nothing is sent. A save that holds what the listing already has answers changed: false and sends nothing. The booking window is one of choices.daysAhead, 365 days at most. No limit (-1) is read and never set: Airbnb would then sell dates past the calendar ZimmerStack sends. A listing that holds no limit keeps it until you send another value. A save sends no price, stay rule or room count of the hotel. Only an Airbnb connection has listings. While changing a listing through ZimmerStack is switched off, mayChange reads false and a PUT is 409 CHANNEL_NOT_AVAILABLE with details.reason changes_switched_off; reading works.
  With the package a value that changed on Airbnb since the read throws a `ZimmerStackError` with the code
  `LISTING_CHANGED`: show the person `err.details.stayRules`, then save again. Never send `daysAhead: -1`,
  and never offer it on a screen.
- `zs.connections.disconnect(propertyId, channelId, confirm)` removes ONE booking site's connection. POST /properties/{propertyId}/channels/{channelId}/disconnect with confirm set to the booking site's brand word (confirmWord of the mapping read; MakeMyTrip or Goibibo for that connection). The connection is paused, then removed from the channel manager: the booking site stops receiving prices, availability and bookings stop reaching you from it. It does not close the hotel's listing: what the booking site shows from then on is managed in its extranet, so close or update it there. A wrong word is 422 CONFIRMATION_MISMATCH with the right one in data.details.expected, and nothing is changed. To connect it again, make a new connect link. With the package a wrong word throws a
  `ZimmerStackError` with the code `CONFIRMATION_MISMATCH` and the right word in `err.details.expected`. Make
  it a deliberate button a person presses, with the booking site's name on it: never automatic, never in
  a loop, a timer or a clean-up script.
- `zs.connections.openConsole(propertyId)`: POST /properties/{propertyId}/channel-console answers the address of the channel console for that one hotel: every connection, its settings, its mapping and its messages, as the partner portal's Channel console shows it. Open it in a browser or an iframe. The address works once, for the time expiresInSeconds says (15 minutes), and is in this answer only: a replay of the request (the same x-idempotency-key) answers url: null, so ask again for each session. Never store it or send it to anyone outside your team: whoever opens it acts on the hotel's connections. No body. The `url` is also null when the client itself sent the request again after a
  lost answer. Hand it straight to the browser of the person who asked: never put it in a database, a
  log, an email or a chat. `shownOnce` is for a value you keep, and does not take this answer.
- A saved matching, saved stay rules of a listing, a disconnect and each console session are on the hotel's activity log and in our audit, naming your company and the key that asked.
- What the API refuses, as `err.code`: 404 PROPERTY_NOT_FOUND (not a hotel this key may act on) · 404 CHANNEL_NOT_FOUND (no such connection on this hotel) · 409 LIVE_KEY_REQUIRED · 409 CHANNEL_NOT_AVAILABLE (details.reason not_in_your_access, not_matched_here: a booking site our matching does not cover, use the console; switched_off; test_account) · 409 CHANNEL_MANAGER_DISABLED (the hotel is not on the channel manager) · 409 PROPERTY_UNAVAILABLE (the hotel's service is paused or has ended) · 400 VALIDATION (data.details.problems) · 422 CONFIRMATION_MISMATCH · 502 CHANNEL_MANAGER_ERROR (the channel manager or the booking site refused or did not answer; nothing was changed; never kept under an idempotency key, so the retry runs). A listing's stay rules add: 404 LISTING_NOT_FOUND (no such listing matched to this hotel on this connection; details.reason no_longer_listed when Airbnb dropped it) · 409 LISTING_CHANGED · 409 CHANNEL_NOT_AVAILABLE with details.reason no_listings (not an Airbnb connection), changes_switched_off, not_available_yet or stay_rules_incomplete · 429 RATE_LIMITED with data.scope listing-busy (another change is still going to Airbnb on this login: wait Retry-After).

## Billing, support and status (a software partner's company key)

- `zs.billing.get()`, `.invoices()` and `.nextInvoice()` (scope `billing:read`) READ what the partner
  portal's Billing page shows. Nothing pays or changes anything by API. Amounts are decimal strings in
  major units beside `…Minor`: use the money helpers, and never add amounts of two currencies.
- `atCost` on `zs.billing.get()` lists what the channel manager charged above its included room types and
  rate plans, passed on at cost. An item with `status: "RECORDED"` is on no invoice yet: show it as
  recorded, never as billed.
- `zs.supportTickets.create({ severity, subject, message, propertyIds })` (scope `support:write`) opens a
  ticket; ZimmerStack attaches what its own records show. The level follows from the hotels you name: many_hotels needs two or more propertyIds or allProperties true; one_hotel needs exactly one; question takes any or none.
  Open one from a person's action or from one alert, never from a loop, and never put a key, a secret or
  a guest's details in the message.
- Before blaming your own code for a failure across hotels, read `zs.status.get()`: the open incidents
  that touch your hotels. During one, keep what people changed and send it when it is resolved; do not
  resend everything.

## Room types and rate plans

- A hotel sells room types ("Deluxe Room") through rate plans ("Bed and breakfast"). Create or change
  one with `zs.roomTypes.save({ ref, name, roomCount, adults })` and
  `zs.ratePlans.save({ ref, roomTypeRef, name, mealPlan, defaultRate })`. `ref` is the person's own
  id for it: sending the same ref again changes that entity, it never makes a second one. Several in
  one request: `zs.catalog.upsertRoomTypes` and `zs.catalog.upsertRatePlans`. All need the scope
  `catalog:write`.
- A new rate plan needs `defaultRate`, its real price for a night: without it the request is refused
  (400 `VALIDATION`, `details.refs` names the plans) and nothing in it is saved. Every date of a new
  plan can be sold at that price until the price of each night is sent, so never write a test number
  or a made-up one; ask the person for the price. `defaultRate: null` is refused for a plan the
  integration made.
- Every later write names ZimmerStack's numeric `id`, not the ref: room counts name a room type's
  id, prices and stay rules name a rate plan's id. `zs.roomTypes.list()` and `zs.ratePlans.list()`
  give them, and so does the answer of each `save`.
- `zs.roomTypes.delete(idOrRef)` and `zs.ratePlans.delete(idOrRef)` delete for good, and a room
  type takes its rate plans with it. Call them only when a person chose to delete that one entity on
  a screen, after a confirmation that names it. Never from a loop, a sync job, a "reset" or a cleanup
  script, and never to repair a mismatch: send the entity again with `save` instead. A hotel may
  delete 60 entities a day.
- `CATALOG_CONFLICT` or `CHANNEL_MANAGER_ERROR` on a delete means the hotel still uses it: a
  booking site still sells it, an upcoming stay holds one of its rooms, or rooms are still assigned
  to the room type. Nothing was deleted. Show the message and stop; do not try another way round.

## Adding, changing and removing a hotel (a software partner's company key)

- Only a COMPANY key with the scope `properties:write` can do any of the three; a hotel's own key
  cannot (`COMPANY_KEY_REQUIRED`). The person ticks "Also add and remove hotels" when making the key in
  the partner portal; only the account's owner or an Admin is offered that tick box. None of the calls
  names a hotel with `forProperty`.
- `zs.properties.create({ name, owner, address, roomTypes })` adds a hotel and answers with its `id`:
  act on it with `zs.forProperty(id)`. The partner hands the owner their sign-in details from the
  partner portal (or turns the welcome email on in its Settings); the caller never gets them.
  It joins the partner's monthly invoice. With a `zsk_test_` key the same call makes a sandbox, which
  is never billed. A partner may add 20 hotels an hour.
- After adding: a hotel added with its room types is put on the channel manager when its billing
  starts, usually at once (`channelManager` in the answer says). If a call answers 409
  CHANNEL_MANAGER_DISABLED, send its room types again with the same refs (`zs.roomTypes.save` or
  `zs.catalog.upsertRoomTypes`); then the rate plans, then room counts and prices.
- `zs.properties.update(propertyId, { name, address })` changes the name or the address of a hotel the
  partner added. Send only what changes: `name`, and under `address` any of `line1`, `city`,
  `state`, `postalCode`. It never changes the hotel's country, currency, time zone, owner or tax id
  (sending one is `VALIDATION`), and it changes the hotel's record in ZimmerStack, not the name of its
  listing on a booking site. The answer's `changed` lists the fields whose stored value moved; empty
  means everything sent was already stored. `PROPERTY_NOT_CHANGEABLE` means the hotel's owner let the
  partner in, so the owner changes it: show the message and stop. After a new name, `delete` wants that
  new name in `confirm`.
- `zs.properties.delete(propertyId, { confirm })` (also `zs.properties.remove`) removes a hotel the
  partner added, FOR GOOD: its booking sites are disconnected, its rate plans and then its room types
  are removed from the channel manager, the hotel is removed and it comes off the invoice from the next
  1st. `confirm` is the hotel's exact name from `zs.properties.list()`. There is no undo.
  Adding the hotel again makes a new hotel. The removed one's data does not come back and is still erased on its date.
- A client goes with its last hotel: when you remove that hotel the client is removed too, its sign-ins stop the same day and it leaves your lists. A client with something else on its account that is not yours to end stays, and you are told so. Before the call, tell the person when the hotel is its client's last one
  (`liveHotels` is 1 on `zs.organisations.list()`): the client's owner and staff can no longer sign in
  after it. After the call, read `organisation` in the answer. `closed: true` with `liveHotels: 0`
  means the client went (in the API's names a removed client reads closed) and
  `organisation.dataState` says until when its data is held: take the client off the application's own
  lists, and never call `zs.organisations.close` after it. `closed: false` with `liveHotels: 0`
  means the client stays, and its row on `zs.organisations.list()` says what to do. `closable: true`:
  its removal could not run just then, so a person may remove it with `zs.organisations.close`.
  `closable: false`: something else runs on its account, so ZimmerStack closes it for the partner. Tell
  the person to write to support, and stop. A `close` that is refused says why in the error's
  `details.reason`. A `delete` sent again changes nothing, so it never removes a client.
- `zs.organisations.list()` names the clients the partner has today, each with the `id` that
  `zs.properties.create({ organisationId, ... })` takes for that client's next hotel. A client the
  partner removed is not on it. `zs.organisations.close(organisationId, { confirm })` is only for a
  client that was left open with no hotel, when a person chose to remove it: never in a loop, and
  never to tidy up after a removal.
- Until a removed client's data is erased, adding a hotel with the same owner's email brings the same client back: its sign-ins work again and its erase is called off. Its removed hotels do not come back and are still erased on their dates. With `zs.properties.create` the answer's `organisationId` is then the id
  the client had: match it to the client the application already knows, and never make a second one.
  `PROPERTY_BUSY` on that call, with a message that says the client's data is being erased: call
  again after `retryAfterSeconds`, and the hotel is added as a new client.
- Call `delete` only when a person chose to remove that one hotel on a screen, after typing or
  confirming its name. Never from a loop, a timer, a sync job, a "reset", a cleanup or a test against
  a live key, and never to fix a hotel that looks wrong. A partner may remove
  10 hotels a day.
- The answer's `channelManager.state` is `REMOVED`, or `RETRYING` when one step is still finishing:
  that is success, ZimmerStack retries it, do not call again in a loop. `PROPERTY_NOT_REMOVABLE` means
  this key may not remove that hotel (you did not add it, or it uses more than the channel
  manager): show the message and stop.
- The answer's `dataState` says where the removed hotel's data stands: `HELD` until the end of the day
  `heldUntil` names, then `ERASED`. That day can move, and it is null while none can be given (a legal
  hold, for one), so read it when you show it: the same `delete` sent again answers it
  (`replay: true`). `property.data.erased` tells your endpoint when the data is gone, if it lists the
  type. Downloading the data, erasing it sooner and asking for more time are a person's, in the partner
  portal: no call does them.
- Delete your own copies of the hotel's guest data within 30 days of your access ending, unless the hotel is still your customer and wants them kept.
- Both calls take longer than the others (a removal disconnects the booking sites one after another),
  so the client waits up to 95 seconds for them whatever `timeoutMs` is. If `delete` ends in
  `TIMEOUT` or `NETWORK_ERROR`, the person may press Remove again: a hotel already gone answers
  `replay: true`, one still being removed answers `PROPERTY_BUSY`. Never retry it in a loop.

## A room limit for one booking site

- `zs.channels.setLimits(channelId, limits)` takes the channel's WHOLE list of room limits: a limit left
  out is removed, and `[]` removes them all. Always read `zs.channels.limits(channelId)` first and send
  back what should stay. Never build the list from memory, a cache or a default.
- A limit changes what ONE booking site is shown (`at-most`: no more than that many rooms of a room type
  at a time; `hold-back`: the rooms free less that many). It changes no room count of the hotel and no
  other channel. To close a room type everywhere use `zs.availability.close`, not a limit.
- Call it only when a person saved that setting on a screen, never from a loop or a timer. `held: true`
  in the answer means the channel manager holds the limit; show a limit that is not held as not in force.

## A channel's price modifier

- `zs.channels.setModifier(channelId, steps)` moves EVERY price sent to that channel from then on.
  Call it only when a person saved that setting on a screen. Never from a loop, a timer, a seed
  script or a test against a live key. A hotel may change modifiers 6 times a day.
- Saving a modifier makes the channel manager send that channel every date again, so prices already on the channel move to the new rule within minutes.
  Show that sentence where the person saves (`MODIFIER_TAKES_EFFECT`), and offer
  `zs.rates.resend()` as a separate, deliberate button ("Apply to nights already on sale"): 3 a day
  per hotel, never automatic.
- Keep the grid on the price before any modifier; show a channel's price beside it with
  `channelPrice(rate, steps)`.

## A full sync

- `zs.channels.fullSync(channelId)` is a full sync of one channel; `zs.channels.fullSyncAll()` of every
  channel of the hotel. A full sync makes the channel manager send one OTA everything it holds again: room counts, prices and stay rules, for every date. POST /channels/{channelId}/full-sync does it for one OTA connection (channelId as GET /channels gives it); POST /full-sync for every connection of the hotel, one after another. Scope ari:write, a live hotel, as for POST /rates/resend.
- It is not POST /rates/resend. A re-send sends OUR record's prices and stay rules to the channel manager again, which passes them on. A full sync sends nothing of ours: the channel manager repeats to one OTA what it already holds. So a full sync cannot repair a value our record holds wrongly; write the right value for that.
- When an OTA shows something the channel manager does not hold: an OTA dropped an update, or a room or rate was mapped after the dates were sent. Rarely, and by a person: never on a timer and never to make sure. Make it a button a person presses on the channel's own screen.
- An OTA takes one full sync an hour for each connection (data.scope full-sync-hour, 429 with Retry-After; data.details.retryAt says when the next one is taken). The hour is the connection's own, whoever started the last one: a full sync the hotel's owner started in ZimmerStack within the hour counts too. The client never remembers this refusal: it is one channel's own, so a call for
  another channel is still sent. Show `retryAfterSeconds` to the person; do not retry in a loop.
- `fullSyncAll()` does not throw for a channel that could not start: POST /full-sync answers one line for each connection: started true, or code and message (RATE_LIMITED with retryAt, CHANNEL_PAUSED, CHANNEL_NOT_FOUND, CHANNEL_MANAGER_ERROR). One connection that cannot go never stops the others. The status is 202 when at least one started and 200 when none did.
- A paused connection is refused, 409 CHANNEL_PAUSED: nothing is sent to an OTA the hotel is not selling on. The hotel's owner starts selling on it in ZimmerStack.
- A sandbox has no real OTA. Both requests answer 200 there and say so in notice ("Nothing was sent: a sandbox has no real OTA. On a live hotel the same request starts a full sync."); the one-connection request still wants a channelId of the sandbox's own pretend channels. Nothing is sent.

## Website bookings: apply them before you push room counts

- When the hotel also sells on its own website through ZimmerStack's booking engine, those bookings
  reach you as the webhooks `direct.booking.created`, `direct.booking.modified` and
  `direct.booking.cancelled` (the endpoint receives each only when it lists that type) and by
  `zs.directBookings.all({ since })` (scope `direct-bookings:read`). They are not OTA bookings:
  `isWebsiteBookingEvent(event)` tells them apart, `channel.otaName` is `"Website"` and `finance` is null.
- `direct.booking.modified` is a no-show and its undo, nothing else yet: the hotel recorded that the guest
  did not arrive, or undid that. It is NOT a cancellation: `status` stays CONFIRMED and the payment is
  untouched, so never refund on it. Read `stayStatus` and each room's `status`: NOSHOW gives the nights
  back (they are on sale again on every channel), UPCOMING again holds them. `changes` names what moved
  (`"stayStatus"`, `"rooms[0].status"`); `previous` is the booking as it read before, `stayStatus`
  included. On a sandbox, `zs.sandbox.bookings.noShow(bookingId)` makes the real event for a booking
  simulated with `otaName: "Website"`, and `{ undo: true }` its undo.
- A website booking takes one room off the count the channels hold, at once. A PMS that pushes absolute
  room counts must apply the booking to its own calendar BEFORE its next `zs.availability.set` or
  `zs.grid.save`, or that push puts the sold room back on sale. Read `zs.directBookings.all` before a
  full push. Nothing on our side stops the count from going up.
- `zs.directBookings.cancel(bookingId, { refund, reason })` cancels a whole website booking that is
  still UPCOMING, and moves the guest's money (scope `direct-bookings:cancel`, granted on its own).
  `refund` is `"policy"` (the default: what the booking's own cancellation policy gives back, as if the
  guest cancelled), `"full"` (everything paid online: the hotel is at fault, an overbooking) or
  `"none"` (the hotel settles the money itself). Call it only from a person's own cancel button, with
  the refund they chose on the screen; never from a loop, a sync job or a test against a live key.
  Show `refund.amount` and `refund.status` from the answer. `BOOKING_NOT_CANCELLABLE` (checked in,
  checked out, a no-show) goes to the hotel's desk; do not retry it. `replay: true` means it was
  already cancelled and no money moved. Your own cancel comes back as `direct.booking.cancelled`
  ("Cancelled by the hotel"): match it on the booking id and treat it as already applied.

## A no-show: the guest did not arrive

- `zs.channelBookings.noShow(bookingId, { waiveFees, reason })` is for an OTA's booking at a hotel run
  by your software; `zs.directBookings.noShow(bookingId, { reason })` is for a website booking. Both need
  `ari:write` and that family's read scope, and both work only from the arrival day on the hotel's own
  clock, while the booking is UPCOMING. Call them from a person's own no-show button or from your night
  audit's own no-show step, once per booking; never to free a room for another reason. There is no undo
  by API.
- Read `noShow` in the OTA answer; do not assume. `outcome: "REPORTED"`: Booking.com was told with the
  fee waived, the booking is still UPCOMING and its nights are still taken; Booking.com's own cancellation
  follows as `channel.booking.cancelled`, and that is when the room is free. `outcome: "CLOSED"`: the
  no-show is recorded in ZimmerStack, the stay is NOSHOW, its nights are on sale again on every channel
  and no event follows. `bookingSiteTold: false` means that booking site heard nothing from us: tell the
  person to mark it in that site's own extranet where it asks.
- A no-show gives the nights back by itself, as a cancellation does. Free the room in your own calendar
  and do not add it a second time; if you push absolute counts, mark the no-show first and push after.
- `NO_SHOW_NOT_AVAILABLE` is not a failure to retry: `details.reason` says why the booking stands
  (`TOO_EARLY`, `IN_PMS`, `REFUSED_BY_BOOKING_SITE`, …). Show the message to the person. After
  `TOO_EARLY`, the call on the arrival day is a NEW call: a retry under the old idempotency key replays
  the stored refusal for 7 days. `replay: true` means the no-show was already there and nothing ran.
- A website booking's no-show comes back to you as `direct.booking.modified`: treat it as already
  applied. The booking is not cancelled and no money moves; a refund is the hotel's own decision
  (`zs.directBookings.cancel` no longer applies to it: BOOKING_NOT_CANCELLABLE).

## Errors

```ts
import { ZimmerStack, ZimmerStackError } from "@zimmerstack/connect";

try {
  await zs.rates.set(updates);
} catch (err) {
  if (err instanceof ZimmerStackError) {
    // err.code is stable (RATE_LIMITED, RATE_OUT_OF_BAND, SCOPE_MISSING, …); err.message is for people.
    // Show err.message to the person; branch on err.code; never retry unless err.retryable.
  }
  throw err;
}
```

- `SCOPE_MISSING`: the key was not given that permission. Say which one is missing; the hotel's
  owner grants it (Admin → Developers → API keys). Do not look for another route.
- `API_KEY_INVALID`, `API_KEY_REVOKED`, `API_KEY_EXPIRED`: stop. The client refuses every later call
  by itself; repeated bad calls get the server's address refused.
- `RATE_OUT_OF_BAND`, `MODIFIER_OUT_OF_BAND`: the value is outside what the hotel allows. It is a
  guard against a typing slip; show the message, never split the change into smaller steps to pass.

## The MCP server

The package carries an MCP server for you, the agent: `npx -y @zimmerstack/connect mcp`. If it is
connected, use it instead of guessing: `zimmerstack_reference` looks up any operation, type, limit
or error code from the API's own contract, and `zimmerstack_sandbox_read` /
`zimmerstack_sandbox_write` make one call on the sandbox so you can see real ids and try a body
before you write the code that sends it. `zimmerstack_doctor` says what is wrong when a call is
refused or a webhook does not arrive; `zimmerstack_sandbox_limits` prints every budget and how full it
is; `zimmerstack_sandbox_simulate` makes a real booking or channel event of any type on the sandbox, and
`zimmerstack_sandbox_events` reads the ordered log, so a receiver and its catch-up can be tried end to
end. `zimmerstack_sandbox_dry_run` shows what a write would do with nothing written, and its notices;
`zimmerstack_sandbox_explain` tells one night's whole story; `zimmerstack_sandbox_close` closes or reopens
a room type everywhere; `zimmerstack_sandbox_fault` makes the sandbox's pretend channel refuse, throttle
or go down, so the code that handles a refused value or an outage can be tried before a live hotel meets
one (in your own tests: `zs.sandbox.faults.set` and `.clear`). It works with a `zsk_test_` key only and refuses a live one. It is for building; the application
you write calls the API through the client, never through these tools.

The same server also answers at `https://mcp.zimmerstack.com/mcp`, with nothing to install: an AI tool adds
that address as an MCP server and sends a `zsk_test_` key in the `Authorization` header. The steps for each
AI tool are at <https://mcp.zimmerstack.com>.

## Before you call the work done

- [ ] The key is read from the environment, on a server, and appears in no committed file or log.
- [ ] Every screen that writes sends only what the person changed, once, on their action.
- [ ] No retry loop, no timer and no polling faster than 15 seconds around a call of this package.
- [ ] Errors show `err.message` to the person and branch on `err.code`.
- [ ] Tests run against a `zsk_test_` key or a fake `fetch`; none needs a live key.
- [ ] Where a modifier is saved, the screen says when it takes effect, and the re-send is its own button.
- [ ] A PMS that pushes room counts applies every website booking to its own calendar before it pushes.
- [ ] A website booking is cancelled only from a person's own action, with the refund they chose.
- [ ] A room type or a rate plan is deleted only from a person's own action, after a confirmation that names it.
- [ ] The webhook receiver saves its place in the event log and catches up from it; nothing depends on a delivery arriving, or arriving in order.
- [ ] A write's answer is read: `rejected`, `rounded` and a batch that reads `failed` reach the person who saved.
- [ ] Money is handled as the API's decimal strings with the package's helpers; nothing divides by 100.
- [ ] Guest contact the application needs is copied when the booking arrives, and `contactWithheld` is handled.
- [ ] After every save of prices, room counts or stay rules, the notices (`noticesOf`) reach the person who saved.
- [ ] A button that closes a night says what it closes: one rate plan (stop-sell), the room's count (0), or both (`zs.availability.close`).
- [ ] A value shown once (a key, a connect link, a webhook secret) is taken with `shownOnce`, stored at once, and never logged.
- [ ] Code that reads `event.property` runs only after the event is known not to be an incident or a support-ticket event.
- [ ] No screen asks for, and no code stores, a booking site's password.
- [ ] A booking site is disconnected only from a button a person pressed, and the channel console's address is stored and logged nowhere.
- [ ] `npx @zimmerstack/connect doctor` reports nothing that needs attention.
