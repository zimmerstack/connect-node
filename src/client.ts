import { ZimmerStackError, ZimmerStackUsageError } from "./errors.ts";
import {
  API_ORIGIN,
  API_PREFIX,
  IDEMPOTENCY_HEADER,
  OPERATIONS,
  PROPERTY_HEADER,
  SDK_VERSION,
  type AvailabilityWrite,
  type BatchStatus,
  type Billing,
  type BillingInvoices,
  type BillingNextInvoice,
  type Booking,
  type BookingCancel,
  type BookingLaterPayment,
  type BookingModify,
  type BookingCreate,
  type Catalog,
  type CatalogDeleteResult,
  type CatalogUpsertResult,
  type Certification,
  type CertificationEventResult,
  type ChannelBooking,
  type ChannelConsole,
  type ChannelDisconnected,
  type ChannelMapping,
  type ChannelMappingSaved,
  type ChannelMappingWrite,
  type ChannelBookingNoShow,
  type ChannelBookingNoShowResult,
  type CloseResult,
  type CloseRoomType,
  type ConnectLink,
  type ConnectLinkCreate,
  type ConnectLinkCreated,
  type ConnectLinkList,
  type DirectBookingCancel,
  type DirectBookingCancelResult,
  type DirectBookingNoShow,
  type DirectBookingNoShowResult,
  type EventsList,
  type Explain,
  type FullSyncResult,
  type GoLiveResult,
  type HotelKey,
  type HotelKeyCreate,
  type ChannelLimits,
  type ChannelLimitsSet,
  type ChannelLimitsWrite,
  type HotelKeyCreated,
  type HotelKeyList,
  type HotelKeyRevoke,
  type HotelKeyRotated,
  type Limits,
  type ListingStayRules,
  type ListingStayRulesSaved,
  type ListingStayRulesWrite,
  type LiveSearchBookingCreate,
  type LiveSearchBookingModify,
  type LoggedEvent,
  type ModifierResult,
  type NewDates,
  type NewDatesSwitched,
  type OperationKey,
  type Operations,
  type PropertyChange,
  type PropertyChanged,
  type PropertyCreate,
  type PropertyCreated,
  type PropertyFullSyncResult,
  type PropertyRemoved,
  type Organisations,
  type OrganisationClosed,
  type RatePlansUpsert,
  type RatesResendAccepted,
  type RatesWrite,
  type Readiness,
  type ReopenRoomType,
  type RequestLog,
  type RestrictionsWrite,
  type RoomTypesUpsert,
  type SandboxBooking,
  type SandboxBookingCreate,
  type SandboxBookingModify,
  type SandboxFault,
  type SandboxFaultView,
  type SandboxNoShow,
  type SandboxSyncEvent,
  type SandboxSyncEventView,
  type SearchClosedDates,
  type SearchHotels,
  type SearchRooms,
  type SiteBookable,
  type SiteBookableAnswer,
  type SiteBooking,
  type SiteBookingMessage,
  type SiteFullSendAccepted,
  type Status,
  type SupportTicket,
  type SupportTicketCreate,
  type SupportTicketList,
  type WebhookDelivery,
  type WebhookDeliveryDetail,
  type WebhookDeliveryList,
  type WebhookEndpoint,
  type WebhookEndpointCreate,
  type WebhookEndpointCreated,
  type WebhookEndpointDeleted,
  type WebhookEndpointList,
  type WebhookEndpointResumed,
  type WebhookEndpointUpdate,
  type WebhookRecoverResult,
  type WebhookSecretRotated,
  type WebhookTest,
  type WebhookTestQueued,
  type WriteAccepted,
  type WritePreview,
} from "./generated.ts";
import { checkKey } from "./key.ts";
import { buildGrid, cellsOf, chunk, toRanges, type Grid, type GridEdits, type ModifierStep } from "./grid.ts";
import { newerThan, newerVersionLine } from "./newer.ts";

/* ───────────────────────────── options ───────────────────────────── */

export interface ZimmerStackOptions {
  /**
   * `zsk_test_…` (a sandbox: nothing reaches a channel) or `zsk_live_…`. Defaults to the environment
   * variable `ZIMMERSTACK_CONNECT_KEY`, which is where it should live: never in code, a log or a browser.
   */
  apiKey?: string;
  /** A software vendor's company key only: the hotel every call acts on. See also `forProperty`. */
  propertyId?: number;
  /** Only for a local stand-in of the API while testing (http://localhost:…). The key is sent to no other host. */
  baseUrl?: string;
  /** A replacement for the global `fetch`, for tests. */
  fetch?: typeof fetch;
  /** How long one attempt may take. Default 30 s. Adding a hotel and removing one are given at least 95 s. */
  timeoutMs?: number;
  /** How many times a request that may pass later is sent again. Default 3 (four attempts in all), at most 5. */
  maxRetries?: number;
  /**
   * The longest the client holds a call open for a budget before giving the refusal back to you. Default
   * 120 s: a minute's budget is waited out, an hour's or a day's comes back as a retryable error that says
   * when it frees (`retryAfterSeconds`, `freesAt`). Raise it (3600 for a nightly job) and the client holds
   * the call across the longer budget and tells `onEvent` when it lands. Any call can set its own.
   */
  maxWaitSeconds?: number;
  /**
   * A live key under a test runner (NODE_ENV=test, Vitest, Jest, node --test) may read but not write,
   * because a test that loops would change a real hotel. Set true only for a test that is meant to.
   */
  allowLiveWritesInTests?: boolean;
  /** What the client is doing, for your logs: every answer, every wait, every retry. Never carries the key. */
  onEvent?: (event: ClientEvent) => void;
}

export type ClientEvent =
  | { type: "response"; operation: string; status: number; attempt: number; ms: number }
  | { type: "retry"; operation: string; attempt: number; waitMs: number; reason: string }
  /** The client is waiting for a budget the last answers reported, before it sends. `scope` names the budget. */
  | { type: "pace"; operation: string; waitMs: number; scope?: string }
  /** A wait of more than a minute that the client is holding the call for. `message` reads "PUT /rates lands in about 25 minutes (…)". */
  | { type: "wait"; operation: string; scope: string | undefined; waitMs: number; landsAt: string; message: string }
  /** A budget frees too late to hold the call for: it comes back to you as a retryable error. `freesAt` is when to send it again. */
  | { type: "deferred"; operation: string; scope: string | undefined; retryAfterSeconds: number; freesAt: string; message: string }
  /** An answer named a version of this package above the one running (`current`). Told once per client; the version you run keeps working. */
  | { type: "newer-version"; current: string; latest: string; message: string };

/** Per-call options of a write. */
export interface WriteOptions {
  /**
   * Your own key for this write (10 to 64 of A–Z a–z 0–9 _ -), when a retry may come from another
   * process: the same key with the same body within 7 days replays the first answer instead of
   * writing twice. Without one the client makes a fresh key and reuses it on its own retries.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
  /** The longest this call is held open for a budget, in seconds; the client's `maxWaitSeconds` when left out. */
  maxWaitSeconds?: number;
  /**
   * A company key sending to a hotel that is NOT LIVE yet (`zs.readiness.get()` says `live: false`): true
   * sends the header `X-ZS-Before-Go-Live: true`, which says you know. Prices and stay rules are then
   * stored and wait for `zs.readiness.goLive()` (the answer says `heldUntilGoLive: true`).
   *
   * ROOM COUNTS ARE DIFFERENT. Until the hotel is live a room count may only LOWER what is on sale: a
   * count at or below what is on sale is sent to the booking sites AT ONCE (a held count would oversell
   * a room), and a count that RAISES it is refused, in the answer's `rejected` list (422
   * NOTHING_ACCEPTED when nothing else in the request landed), because the hotel's own people may still
   * be running its counts. So send your room counts again right after going live.
   *
   * Without the option such a hotel answers 409 ARI_NOT_AUTHORITATIVE. On a live hotel it changes nothing.
   */
  beforeGoLive?: boolean;
}

export interface ReadOptions {
  signal?: AbortSignal;
  /** The longest this call is held open for a budget, in seconds; the client's `maxWaitSeconds` when left out. */
  maxWaitSeconds?: number;
  /** A company key reading the calendar of a hotel that is not live yet: see `WriteOptions.beforeGoLive`. */
  beforeGoLive?: boolean;
}

/**
 * Per-call options of the two doors for outside sellers (`zs.site.*`, `zs.search.*`) and of the certification
 * calls. They take no idempotency key (the routes keep none) and no `beforeGoLive` (no hotel header is sent).
 */
export interface DoorOptions {
  signal?: AbortSignal;
  /** The longest this call is held open for a budget, in seconds; the client's `maxWaitSeconds` when left out. */
  maxWaitSeconds?: number;
}

/** The header a company key sends with what it writes ahead of go-live (`beforeGoLive: true` on a call). */
export const BEFORE_GO_LIVE_HEADER = "x-zs-before-go-live";

/** What `zs.availability.close` and `.closeDryRun` take: one room type, a range of nights, optionally only some weekdays. */
export type CloseRequest = Omit<CloseRoomType, "dryRun">;
/** What `zs.availability.reopen` and `.reopenDryRun` take: the same, and optionally the count to put on sale. */
export type ReopenRequest = Omit<ReopenRoomType, "dryRun">;
/** A close or a reopen that was DONE: `batches` names the writes to watch land. */
export type CloseDone = CloseResult & { dryRun: false };
/** What a close or a reopen WOULD do. Nothing was written: `batches` is empty. */
export type ClosePreview = CloseResult & { dryRun: true };

/**
 * The body of a real close or reopen. A caller without types may have put `dryRun` in it, meaning "do not
 * do it": that is refused here, never silently done for real.
 */
function realOnly<T extends object>(method: "close" | "reopen", body: T): T {
  if (body !== null && typeof body === "object" && "dryRun" in body) {
    throw new ZimmerStackUsageError(`zs.availability.${method} does it for real and takes no dryRun. To see what it would do, call zs.availability.${method}DryRun with the same room type and nights. Nothing was sent.`);
  }
  return body;
}

/** A dry run that came back as anything but a preview is never passed on as one. */
function previewOnly<T extends { dryRun?: unknown }>(operation: string, answer: T): T {
  if (answer?.dryRun === true) return answer;
  throw new Error(`${operation} was sent as a dry run and the answer is not a preview. Treat it as a real write: read zs.sync.get() and the calendar before you send anything else.`);
}

/**
 * What `zs.limits.get()` answers (GET /limits): every budget this key sits under, with what is left of it
 * right now. The contract's own shape (`Limits`); the name is kept from 0.8.0, when it was written by hand.
 */
export type LimitsNow = Limits;
/** One budget of `zs.limits.get()`: a row of the API's limits table with what is left of it right now. */
export type LimitNow = Limits["budgets"][number];

/** One room type, as `zs.roomTypes.save` takes it. */
export type RoomTypeInput = RoomTypesUpsert["roomTypes"][number];
/** One rate plan, as `zs.ratePlans.save` takes it. */
export type RatePlanInput = RatePlansUpsert["ratePlans"][number];
/**
 * What saving one room type or one rate plan answers: its ZimmerStack `id`, what was done (`action`),
 * how far it has travelled (`sync`), anything to know (`notice`), and where the hotel stands on its
 * channels after the save (`channelManager`).
 */
export type StructureSaved = CatalogUpsertResult["items"][number] & { channelManager: CatalogUpsertResult["channelManager"] };

/** One entity was sent, so the answer names exactly one. */
function savedOne(result: CatalogUpsertResult): StructureSaved {
  const item = result.items[0];
  if (!item) throw new Error("ZimmerStack's answer named no entity for this save. Read zs.catalog.get() to see what the hotel holds before sending it again.");
  return { ...item, channelManager: result.channelManager };
}

/**
 * The last part of a delete's address on /catalog: ZimmerStack's id as it is, or `ref:` and your own
 * ref (DELETE /catalog/room-types/ref:deluxe). What a ref names, and whether the text can be a ref at
 * all, is the API's to say: it answers its 404 for either.
 */
function deleteTarget(what: "room type" | "rate plan", idOrRef: number | { ref: string }): string | number {
  if (typeof idOrRef !== "object" || idOrRef === null) return idOrRef;
  if (typeof idOrRef.ref !== "string" || idOrRef.ref.trim() === "") {
    throw new ZimmerStackUsageError(`To delete a ${what} by your own ref, pass { ref } with the ref you gave it (a string). Or pass ZimmerStack's id (a number).`);
  }
  return `ref:${idOrRef.ref}`;
}

type Op<K extends OperationKey> = Operations[K];
/** What `request` takes for an operation: its path values, its query, its body. */
export type RequestArgs<K extends OperationKey> = (Op<K>["path"] extends undefined ? { path?: undefined } : { path: Op<K>["path"] }) &
  (Op<K>["query"] extends undefined ? { query?: undefined } : { query?: Op<K>["query"] }) &
  (Op<K>["body"] extends undefined ? { body?: undefined } : { body: Op<K>["body"] }) &
  WriteOptions;

/* ───────────────────────────── the shared core ───────────────────────────── */

/** Requests in flight at once. Writes go one at a time per hotel on top of that. */
const PARALLEL = 4;
const KEY_SHAPE = /^zsk_(live|test)_[A-Za-z0-9_-]{16,}$/;
const IDEMPOTENCY_SHAPE = /^[A-Za-z0-9_-]{10,64}$/;
/** After one of these the key will never work again: every later call is refused here, not sent. */
const KEY_IS_DEAD = new Set(["API_KEY_INVALID", "API_KEY_REVOKED", "API_KEY_EXPIRED"]);
const CATALOG_TTL_MS = 10 * 60_000;

/**
 * Writes whose route keeps an idempotency key on the server although the contract copy this package was
 * generated from did not say so yet (the API booking's cancel, the sandbox booking's cancel and modify).
 * The client sends a key for them, so a cancel whose answer was lost can be sent again and never lands
 * twice. Once the generated table (`OPERATIONS`) says the same, this list changes nothing.
 */
export const KEYED_WRITES: ReadonlySet<string> = new Set(["POST /bookings/{bookingId}/cancel", "POST /bookings/{bookingId}/modify", "POST /bookings/{bookingId}/payments", "POST /sandbox/bookings/{bookingId}/cancel", "POST /sandbox/bookings/{bookingId}/modify"]);

/**
 * Routes about the partner's own company: they read no X-ZS-Property, so the client sends none. The last three
 * are our own two doors for outside sellers and their certification: a booking site names its hotel by its own
 * code in the message, a Rate Shopping partner by the hotel's id in the address.
 */
const COMPANY_ROUTES = ["/webhook-endpoints", "/connect-links", "/billing", "/support-tickets", "/site", "/search", "/sandbox/certification"] as const;

/**
 * The hotel a call of one of the two doors is about, though it sends no hotel header: a booking site's own code
 * for it (in the body, or in the query of a read), or the hotel's id in a search's address. Each such hotel has
 * its own queue of writes and its own pace, as a hotel named in X-ZS-Property has: a budget of one hotel's
 * connection (bookings a minute, one full send an hour, searches a minute) never holds up another hotel's calls.
 */
function doorHotel(template: string, args: { path?: Record<string, string | number>; query?: Record<string, unknown>; body?: unknown }): string {
  if (template.startsWith("/site/")) {
    const code = (args.body as { hotelCode?: unknown } | undefined)?.hotelCode ?? args.query?.hotelCode;
    return typeof code === "string" && code !== "" ? `site:${code}` : "";
  }
  if (template.startsWith("/search/hotels/")) {
    const id = args.path?.propertyId;
    return id === undefined ? "" : `search:${id}`;
  }
  return "";
}

/** The three writes that name cells: the `cells` budget counts every night of every row they carry. */
const CELL_WRITES: ReadonlySet<string> = new Set(["PUT /availability", "PUT /rates", "PUT /restrictions"]);

/**
 * Whose budget a name in the `RateLimit` headers is.
 *
 * Under a company key every hotel runs under its own key and property budgets, so those belong to that
 * hotel alone: when one hotel's budget is nearly out, only that hotel's calls wait. What every hotel of the
 * client shares waits for everyone: the company's budget, everyone's ceiling and the address's budgets.
 */
const SHARED_BUDGETS: ReadonlySet<string> = new Set(["company", "global", "ip", "ip-auth", "key-auth", "global-unauthenticated", "api-address"]);
/** Budgets that count every request, and the two that count every write. Any other budget is its own operation's. */
const EVERY_REQUEST: ReadonlySet<string> = new Set(["key", "property", ...SHARED_BUDGETS]);
const EVERY_WRITE: ReadonlySet<string> = new Set(["key-writes", "property-writes"]);
/** What a refusal's `data.scope` is called in the headers: only the key's own two differ. */
const HEADER_OF_SCOPE: Readonly<Record<string, string>> = { requests: "key", writes: "key-writes" };
/**
 * A budget that is one CHANNEL's own, on an operation whose address names the channel: one full sync an hour
 * for each channel. A refusal for one channel says nothing about the hotel's other channels, and the client
 * remembers a refusal by its operation, not by its address. So it is never remembered: the next call is sent.
 */
const PER_CHANNEL_BUDGETS = ["full-sync-hour"] as const;
/**
 * The channel shield's budgets over an hour and a day, and its pause. A write that only CLOSES inventory is
 * still accepted while they are used up (the safety lane), and only the server can tell which write that
 * is. So the client never holds a write back for one of these: it sends, and reports what the API answers.
 * The per-channel budgets above are never held back either, for their own reason.
 *
 * So are the two budgets that count a seller's bookings at one hotel (a booking site's messages, a Rate Shopping
 * partner's new bookings): a CANCELLATION is never counted against them and always passes, and a booking
 * site's cancellation travels on the same operation as its new bookings. A refusal for one of them must never
 * make the client hold a cancellation back, so it is not remembered: the refused message waits out its own
 * Retry-After and no other.
 */
const NEVER_HELD_BACK: ReadonlySet<string> = new Set(["cells-hour", "cells-day", "vendor-cells-day", "shield-pause", "shield-lane", "connection-bookings", "connection-new-bookings-day", ...PER_CHANNEL_BUDGETS]);
/** A wait this long or shorter is the pace of a minute's budget: always waited out, whatever `maxWaitSeconds` says. */
const SHORT_WAIT_MS = 65_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function env(name: string): string | undefined {
  return typeof process !== "undefined" && process.env ? process.env[name] : undefined;
}

function underTestRunner(): boolean {
  return env("NODE_ENV") === "test" || Boolean(env("VITEST") || env("JEST_WORKER_ID") || env("NODE_TEST_CONTEXT"));
}

/** Whether this process has had its one warning that a newer version of the package is out. */
let warnedOfNewer = false;

/**
 * One line among the program's own warnings, the first time a client of this process learns that a newer
 * version is out: `(node:…) [ZIMMERSTACK_NEWER_VERSION] Warning: …`, which Node's
 * `--disable-warning=ZIMMERSTACK_NEWER_VERSION` silences. Not under a test runner (a suite's output is not
 * the place for it) and not where the runtime has no process to warn. A notice never breaks a request.
 */
function warnOfNewerOnce(message: string): void {
  if (warnedOfNewer || underTestRunner()) return;
  if (typeof process === "undefined" || typeof process.emitWarning !== "function") return;
  warnedOfNewer = true;
  try {
    process.emitWarning(message, { code: "ZIMMERSTACK_NEWER_VERSION" });
  } catch {
    /* a notice never breaks a request */
  }
}

/** True while one of the package's own programs is making its client: see `sayingNewerItself`. */
let saysNewerItself = false;

/**
 * For the package's own programs (the doctor, the MCP server), which tell of a newer version in their own
 * words. A client made inside `make` still learns of it and still tells `onEvent`; it does not also warn
 * the process, so the news is said once. Not exported from the package: src/index.ts names what is.
 */
export function sayingNewerItself<T>(make: () => T): T {
  const before = saysNewerItself;
  saysNewerItself = true;
  try {
    return make();
  } finally {
    saysNewerItself = before;
  }
}

function resolveBase(baseUrl: string | undefined): string {
  if (!baseUrl) return API_ORIGIN;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ZimmerStackUsageError("baseUrl is not a URL");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.origin !== API_ORIGIN && !local) {
    throw new ZimmerStackUsageError(`baseUrl may only be ${API_ORIGIN} or a local stand-in (http://localhost:…): the key is sent to no other host`);
  }
  return url.origin;
}

/** "about 40 seconds", "about 2 minutes", "about 3 hours": how long a wait is, for a person. */
export function aboutHowLong(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 90) return `about ${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** One budget of an answer's headers: `"key";q=120;w=60` and `"key";r=117;t=42` read together. */
export interface BudgetSeen {
  name: string;
  /** The quota, when the policy header named it. */
  quota: number | undefined;
  /** The window in seconds; a minute when the policy header did not say. */
  windowSeconds: number;
  remaining: number;
  /** Seconds until the budget has room again. */
  resetSeconds: number;
}

/** Read `RateLimit-Policy` and `RateLimit` into one list. Unknown names are kept: a new budget is paced like any other. */
export function readBudgets(policy: string | null, state: string | null): BudgetSeen[] {
  const quotas = new Map<string, { quota: number | undefined; windowSeconds: number }>();
  for (const part of (policy ?? "").split(",")) {
    const name = /"([^"]+)"/.exec(part)?.[1];
    if (!name) continue;
    const q = /;\s*q=(\d+)/.exec(part);
    const w = /;\s*w=(\d+)/.exec(part);
    quotas.set(name, { quota: q ? Number(q[1]) : undefined, windowSeconds: w ? Number(w[1]) : 60 });
  }
  const out: BudgetSeen[] = [];
  for (const part of (state ?? "").split(",")) {
    const name = /"([^"]+)"/.exec(part)?.[1];
    const left = /;\s*r=(\d+)/.exec(part);
    const refill = /;\s*t=(\d+)/.exec(part);
    if (!name || !left || !refill) continue;
    const known = quotas.get(name);
    out.push({ name, quota: known?.quota, windowSeconds: known?.windowSeconds ?? 60, remaining: Number(left[1]), resetSeconds: Number(refill[1]) });
  }
  return out;
}

interface Wire {
  operation: string;
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | undefined;
  write: boolean;
  /** May it be sent again after a failure whose outcome is unknown (a network error, a 5xx)? */
  resendable: boolean;
  /** The hotel the call acts on (a company key's X-ZS-Property), or "" when it names none: its own queue and its own pace. */
  hotel: string;
  /** How many cells a write to availability, rates or restrictions names; 0 for anything else. */
  cells: number;
  /** The longest this call waits for a budget, in seconds; the client's `maxWaitSeconds` when left out. */
  maxWaitSeconds: number | undefined;
  /** The least one attempt is given, for an operation that does a long thing while you wait. */
  patienceMs?: number;
  signal: AbortSignal | undefined;
}

/**
 * Operations that do a long thing while you wait: adding a hotel creates its account, and removing one takes
 * it off its booking sites one step at a time. One attempt of these is given at least this long, however
 * short `timeoutMs` is, because giving up early leaves you not knowing whether a hotel was added or removed.
 * (The API's own edge answers within 100 s.)
 */
const PATIENCE_MS: Partial<Record<OperationKey, number>> = {
  "POST /properties": 95_000,
  "DELETE /properties/{propertyId}": 95_000,
};

/** How long one attempt of an operation may take: the client's `timeoutMs`, or longer for the slow ones above. */
export function attemptTimeoutMs(operation: string, timeoutMs: number): number {
  return Math.max(timeoutMs, PATIENCE_MS[operation as OperationKey] ?? 0);
}

/** Until when something waits, for which budget, and when the client learned it. */
interface Hold {
  until: number;
  budget: string;
  learnedAt: number;
}

/**
 * A wait too long to hold a call open for (a day's budget that is used up) is trusted this long after it
 * was learned: calls it holds are not sent, and come back saying when the budget frees. After that one call
 * goes out again, so a budget that was raised or freed early is noticed.
 */
const LONG_HOLD_TRUST_MS = 5 * 60_000;

/**
 * The pace of one hotel, or of what every hotel of the client shares. A hold says "nothing of this kind
 * before `until`": on every request, on every write, or on one operation.
 */
class Pace {
  all: Hold | undefined;
  writes: Hold | undefined;
  readonly operations = new Map<string, Hold>();
  /** The cells budget as last seen, less what this client has sent since: a write of more cells than are left waits for the window. */
  cells: { remaining: number; until: number } | undefined;
  /** Writes of this hotel go one after another. */
  writeTail: Promise<unknown> = Promise.resolve();

  hold(kind: "all" | "writes" | string, hold: Hold): void {
    // Fresh news of the same budget replaces what was known; between two budgets the later one decides.
    const pick = (current: Hold | undefined) => (!current || current.budget === hold.budget || hold.until >= current.until ? hold : current);
    if (kind === "all") this.all = pick(this.all);
    else if (kind === "writes") this.writes = pick(this.writes);
    else this.operations.set(kind, pick(this.operations.get(kind)));
  }

  /** The latest hold that applies to this call. */
  holdFor(wire: Wire, now: number): Hold | undefined {
    let latest: Hold | undefined;
    const consider = (h: Hold | undefined) => {
      if (h && h.until > now && (!latest || h.until > latest.until)) latest = h;
    };
    consider(this.all);
    if (wire.write) consider(this.writes);
    consider(this.operations.get(wire.operation));
    if (wire.cells > 0 && this.cells && this.cells.until > now && wire.cells > this.cells.remaining) consider({ until: this.cells.until, budget: "cells", learnedAt: now });
    return latest;
  }
}

class Core {
  readonly #key: string;
  readonly mode: "live" | "test";
  readonly base: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #maxWaitSeconds: number;
  readonly #allowLiveWritesInTests: boolean;
  readonly #onEvent: ((event: ClientEvent) => void) | undefined;

  /** What every hotel of this client shares: the company's budget, everyone's ceiling, the address. */
  readonly #shared = new Pace();
  /** One pace and one queue of writes per hotel, so one hotel's budget never holds up another's calls. */
  readonly #hotels = new Map<string, Pace>();
  #active = 0;
  readonly #queue: Array<() => void> = [];
  #dead: ZimmerStackError | undefined;
  readonly catalogs = new Map<number, { at: number; value: Catalog }>();
  /** A sandbox company key's one hotel, found once when a call asked for a hotel and none was named. */
  soleSandboxProperty: Promise<number | undefined> | undefined;
  /** The same, once known: sent with every later call that names no hotel, so the refusal is met once. */
  soleSandboxId: number | undefined;
  /** What the key's own checksum says is wrong with it, when something is (never the key). */
  readonly keyHint: string | undefined;
  /** The newest version of this package an answer has named, once one named a version above the one running. */
  newerVersion: string | null = null;
  /** False for a client of the package's own programs, which say it themselves. */
  readonly #warnsOfNewer = !saysNewerItself;

  constructor(options: ZimmerStackOptions) {
    const g = globalThis as { window?: { document?: unknown }; navigator?: { product?: string } };
    if ((typeof g.window !== "undefined" && typeof g.window.document !== "undefined") || g.navigator?.product === "ReactNative") {
      throw new ZimmerStackUsageError(
        "@zimmerstack/connect runs on a server only. A key in a browser or a mobile app can be read by anyone and can change a hotel's prices on every channel: call your own server from here, and ZimmerStack from your server (https://docs.zimmerstack.com/guides/node-package#no-server shows the smallest one). If a key was built into this page, anyone can read it now: revoke it and make a new one."
      );
    }
    const key = options.apiKey ?? env("ZIMMERSTACK_CONNECT_KEY");
    if (!key) throw new ZimmerStackUsageError("No API key: set the environment variable ZIMMERSTACK_CONNECT_KEY (zsk_test_… while you build) on your server");
    const shape = KEY_SHAPE.exec(key.trim());
    if (!shape) throw new ZimmerStackUsageError("The API key does not look like a ZimmerStack key (zsk_test_… or zsk_live_…). It was not sent anywhere.");
    this.#key = key.trim();
    // Checked offline, by the key's own checksum (src/key.ts): kept for the day the API refuses the key, so
    // the refusal can say "it was mistyped" instead of leaving the person to guess. Never the key itself.
    const check = checkKey(this.#key);
    this.keyHint = check.ok ? undefined : check.message;
    this.mode = shape[1] as "live" | "test";
    this.base = resolveBase(options.baseUrl);
    const f = options.fetch ?? globalThis.fetch;
    if (typeof f !== "function") throw new ZimmerStackUsageError("No fetch in this runtime: @zimmerstack/connect needs Node 20 or newer");
    this.#fetch = f;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.#maxRetries = Math.min(5, Math.max(0, Math.trunc(options.maxRetries ?? 3)));
    this.#maxWaitSeconds = options.maxWaitSeconds ?? 120;
    this.#allowLiveWritesInTests = options.allowLiveWritesInTests === true;
    this.#onEvent = options.onEvent;
  }

  authorization(): string {
    return "Bearer " + this.#key;
  }

  #emit(event: ClientEvent): void {
    try {
      this.#onEvent?.(event);
    } catch {
      /* a logger must never break a request */
    }
  }

  #hotel(id: string): Pace {
    let pace = this.#hotels.get(id);
    if (!pace) {
      pace = new Pace();
      this.#hotels.set(id, pace);
    }
    return pace;
  }

  send(wire: Wire): Promise<unknown> {
    if (this.#dead) {
      const d = this.#dead;
      return Promise.reject(
        new ZimmerStackError({
          status: d.status,
          code: d.code,
          message: `${d.message} (this key was refused earlier, so ${wire.operation} was not sent; start again with a working key)`,
          operation: wire.operation,
          retryable: false,
        })
      );
    }
    if (wire.write && this.mode === "live" && !this.#allowLiveWritesInTests && underTestRunner()) {
      return Promise.reject(
        new ZimmerStackError({
          status: 0,
          code: "LIVE_KEY_IN_TEST",
          message: `${wire.operation} was not sent: this is a live key (zsk_live_) under a test runner, and a test must not change a real hotel. Use a zsk_test_ sandbox key or a fake fetch.`,
          operation: wire.operation,
          retryable: false,
        })
      );
    }
    if (!wire.write) return this.#attempts(wire);
    // Writes to one hotel go one after another: a burst spends its write budget at once, and two writes to
    // one night must reach the record in the order they were made. Another hotel's writes do not wait for these.
    const hotel = this.#hotel(wire.hotel);
    const run = () => this.#attempts(wire);
    const result = hotel.writeTail.then(run, run);
    hotel.writeTail = result.catch(() => undefined);
    return result;
  }

  #slot(): Promise<() => void> {
    const take = () => {
      this.#active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.#active--;
        this.#queue.shift()?.();
      };
    };
    if (this.#active < PARALLEL) return Promise.resolve(take());
    return new Promise((resolve) => this.#queue.push(() => resolve(take())));
  }

  #maxWaitMs(wire: Wire): number {
    return Math.max(0, wire.maxWaitSeconds ?? this.#maxWaitSeconds) * 1000;
  }

  /** What a call that will not be held open comes back as: the API's own refusal shape, saying when the budget frees. */
  #notNow(wire: Wire, budget: string, waitMs: number, sent: boolean): ZimmerStackError {
    const retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1000));
    const message = `${wire.operation} ${sent ? "was refused" : "was not sent"}: the ${budget} budget is used up and has room again in ${aboutHowLong(waitMs)}. Send it again then.`;
    this.#emit({ type: "deferred", operation: wire.operation, scope: budget, retryAfterSeconds, freesAt: new Date(Date.now() + waitMs).toISOString(), message });
    return new ZimmerStackError({ status: 429, code: "RATE_LIMITED", message, operation: wire.operation, scope: budget, retryAfterSeconds, retryable: true });
  }

  /**
   * Wait until every budget the last answers reported has room again, instead of earning a 429: the hotel's
   * own budgets and what every hotel shares. The pace of a minute's budget is always waited out. A longer
   * wait (a day's budget that is used up) is waited out only inside `maxWaitSeconds`; past that the call is
   * not sent and comes back as a retryable RATE_LIMITED that says when the budget frees.
   */
  async #pace(wire: Wire): Promise<void> {
    for (;;) {
      const now = Date.now();
      const own = this.#hotel(wire.hotel).holdFor(wire, now);
      const shared = this.#shared.holdFor(wire, now);
      const hold = own && shared ? (own.until >= shared.until ? own : shared) : (own ?? shared);
      if (!hold) return;
      const wait = hold.until - now;
      if (wait > SHORT_WAIT_MS && wait > this.#maxWaitMs(wire)) {
        // Too long to hold the call open. While the news is fresh the call is not sent; once it is older,
        // this one goes out to learn whether the budget is still used up.
        if (now - hold.learnedAt < LONG_HOLD_TRUST_MS) throw this.#notNow(wire, hold.budget, wait, false);
        hold.until = 0;
        continue;
      }
      this.#emit({ type: "pace", operation: wire.operation, waitMs: wait, scope: hold.budget });
      if (wait > SHORT_WAIT_MS) this.#lands(wire, hold.budget, wait);
      await sleep(wait, wire.signal);
    }
  }

  /** A wait worth telling a person about: the call is held and lands when the budget frees. */
  #lands(wire: Wire, budget: string | undefined, waitMs: number): void {
    this.#emit({
      type: "wait",
      operation: wire.operation,
      scope: budget,
      waitMs,
      landsAt: new Date(Date.now() + waitMs).toISOString(),
      message: `${wire.operation} lands in ${aboutHowLong(waitMs)}${budget ? ` (waiting for the ${budget} budget)` : ""}.`,
    });
  }

  /** Whose pace a budget moves: what every hotel shares, or this call's hotel alone. */
  #paceOf(budget: string, wire: Wire): Pace {
    return SHARED_BUDGETS.has(budget) ? this.#shared : this.#hotel(wire.hotel);
  }

  /** Which calls a budget holds: every request, every write, or the one operation it was reported on. */
  #holds(budget: string, wire: Wire): "all" | "writes" | string {
    return EVERY_REQUEST.has(budget) ? "all" : EVERY_WRITE.has(budget) ? "writes" : wire.operation;
  }

  /**
   * Read every budget of the answer's headers.
   *   RateLimit-Policy: "key";q=120;w=60, "key-writes";q=30;w=60, "property";q=300;w=60, "cells";q=20000;w=60
   *   RateLimit:        "key";r=117;t=42, "key-writes";r=29;t=42, "property";r=296;t=42, "cells";r=20000;t=0
   * A minute's budget that is nearly out holds the calls it counts until it refills. A budget with a longer
   * window, should the headers carry one, holds only once nothing is left. The cells budget is counted in cells, so it is
   * remembered with what this write just used and compared with the size of the next one.
   */
  #notePace(res: Response, wire: Wire): void {
    const now = Date.now();
    for (const b of readBudgets(res.headers.get("ratelimit-policy"), res.headers.get("ratelimit"))) {
      if (NEVER_HELD_BACK.has(b.name)) continue;
      const pace = this.#paceOf(b.name, wire);
      if (b.name === "cells") {
        // The header was read before this write's own cells were counted: take them off.
        const used = res.ok ? wire.cells : 0;
        pace.cells = { remaining: Math.max(0, b.remaining - used), until: now + (b.resetSeconds > 0 ? Math.min(b.resetSeconds, 65) : Math.min(b.windowSeconds, 65)) * 1000 };
        continue;
      }
      if (b.windowSeconds <= 60) {
        if (b.remaining > PARALLEL) continue;
        pace.hold(this.#holds(b.name, wire), { until: now + Math.min(Math.max(b.resetSeconds, 1), 65) * 1000, budget: b.name, learnedAt: now });
      } else if (b.remaining <= 0 && b.resetSeconds > 0) {
        pace.hold(this.#holds(b.name, wire), { until: now + b.resetSeconds * 1000, budget: b.name, learnedAt: now });
      }
    }
  }

  /**
   * Any answer, a refusal too, may name the newest version of this package (X-ZS-Client-Latest). The highest
   * one named is kept; the first time one is above the version running, `onEvent` is told and the process is
   * warned, once. Nothing is refused for it, here or by the API: the version running keeps working.
   */
  #noteNewer(res: Response): void {
    const named = newerThan(this.newerVersion ?? SDK_VERSION, res.headers.get("x-zs-client-latest"));
    if (!named) return;
    const first = this.newerVersion === null;
    this.newerVersion = named;
    if (!first) return;
    const message = `${newerVersionLine(SDK_VERSION, named)} Update when it suits you: npm install @zimmerstack/connect@latest`;
    this.#emit({ type: "newer-version", current: SDK_VERSION, latest: named, message });
    if (this.#warnsOfNewer) warnOfNewerOnce(message);
  }

  /** A refusal names its budget and its wait: later calls of the same kind do not go out to earn the same 429. */
  #noteRefusal(wire: Wire, scope: string | undefined, retryAfterSeconds: number | undefined): void {
    if (!scope || !retryAfterSeconds || NEVER_HELD_BACK.has(scope)) return;
    const budget = HEADER_OF_SCOPE[scope] ?? scope;
    const now = Date.now();
    this.#paceOf(budget, wire).hold(this.#holds(budget, wire), { until: now + retryAfterSeconds * 1000, budget, learnedAt: now });
  }

  async #attempts(wire: Wire): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      await this.#pace(wire);
      const release = await this.#slot();
      const started = Date.now();
      let res: Response;
      let json: { message?: unknown; data?: unknown } | null;
      try {
        const timeout = AbortSignal.timeout(attemptTimeoutMs(wire.operation, this.#timeoutMs));
        res = await this.#fetch(wire.url, {
          method: wire.method,
          headers: wire.headers,
          body: wire.body,
          // The API never redirects, and the key must not follow one to another address.
          redirect: "manual",
          signal: wire.signal ? AbortSignal.any([timeout, wire.signal]) : timeout,
        });
        json = (await res.json().catch(() => null)) as typeof json;
      } catch (cause) {
        release();
        if (wire.signal?.aborted) throw cause;
        const timedOut = (cause as { name?: string } | null)?.name === "TimeoutError";
        if (!wire.resendable || attempt > this.#maxRetries) {
          throw new ZimmerStackError({
            status: 0,
            code: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
            message: wire.resendable
              ? `${wire.operation} could not reach ZimmerStack after ${attempt} attempts`
              : `${wire.operation} could not reach ZimmerStack, and it is not safe to send again without knowing whether it was applied: read the current state before you retry`,
            operation: wire.operation,
            retryable: wire.resendable,
            cause,
          });
        }
        const waitMs = (2 ** (attempt - 1) + Math.random()) * 1000;
        this.#emit({ type: "retry", operation: wire.operation, attempt, waitMs, reason: timedOut ? "TIMEOUT" : "NETWORK_ERROR" });
        await sleep(waitMs, wire.signal);
        continue;
      }
      release();
      this.#notePace(res, wire);
      this.#emit({ type: "response", operation: wire.operation, status: res.status, attempt, ms: Date.now() - started });
      this.#noteNewer(res);

      if (res.ok) return json && typeof json === "object" ? json.data : undefined;

      const data = (json && typeof json.data === "object" && json.data !== null ? json.data : {}) as Record<string, unknown>;
      const code = typeof data.code === "string" ? data.code : `HTTP_${res.status}`;
      const headerSeconds = Number(res.headers.get("retry-after"));
      const retryAfter = Number.isFinite(headerSeconds) && headerSeconds > 0 ? headerSeconds : typeof data.retryAfterSeconds === "number" ? data.retryAfterSeconds : undefined;
      const scope = typeof data.scope === "string" ? data.scope : undefined;
      // What passes with time: a used-up budget, a fault on ZimmerStack's side, a duplicate of a request
      // still running. Every other answer is a verdict on the request itself.
      const passesWithTime = res.status === 429 || res.status >= 500 || code === "IDEMPOTENCY_IN_FLIGHT";
      const error = new ZimmerStackError({
        status: res.status,
        code,
        message: typeof json?.message === "string" && json.message ? json.message : `${wire.operation} answered ${res.status}`,
        operation: wire.operation,
        details: data.details,
        scope,
        retryAfterSeconds: retryAfter,
        retryable: passesWithTime,
      });
      if (KEY_IS_DEAD.has(code)) {
        // A key the API does not know, whose own checksum does not hold: say so, it is the likeliest reason.
        const refused =
          code === "API_KEY_INVALID" && this.keyHint
            ? new ZimmerStackError({ status: error.status, code, message: `${error.message} ${this.keyHint}`, operation: wire.operation, details: error.details, retryable: false })
            : error;
        this.#dead = refused;
        throw refused;
      }
      if (res.status === 429) this.#noteRefusal(wire, scope, retryAfter);
      // A 429 was refused before anything ran, so sending it again is always safe. A 5xx may have run.
      const safeToResend = res.status === 429 || code === "IDEMPOTENCY_IN_FLIGHT" || wire.resendable;
      if (!passesWithTime || !safeToResend || attempt > this.#maxRetries) throw error;
      // A long Retry-After (an hour's or a day's budget, a pause) is held open only inside maxWaitSeconds;
      // past that the refusal comes back with the time the budget frees, and an event says so.
      if ((retryAfter ?? 0) * 1000 > this.#maxWaitMs(wire)) {
        this.#emit({
          type: "deferred",
          operation: wire.operation,
          scope,
          retryAfterSeconds: retryAfter!,
          freesAt: new Date(Date.now() + retryAfter! * 1000).toISOString(),
          message: `${wire.operation} was refused${scope ? ` by the ${scope} budget` : ""}: it can pass in ${aboutHowLong(retryAfter! * 1000)}. Send it again then.`,
        });
        throw error;
      }
      const waitMs = ((retryAfter ?? 2 ** (attempt - 1)) + Math.random()) * 1000;
      this.#emit({ type: "retry", operation: wire.operation, attempt, waitMs, reason: code });
      if (waitMs > SHORT_WAIT_MS) this.#lands(wire, scope, waitMs);
      await sleep(waitMs, wire.signal);
    }
  }
}

/** How `forProperty` hands its core to the view it creates, without a public constructor argument. */
let handoff: Core | undefined;

/* ───────────────────────────── the client ───────────────────────────── */

/**
 * The ZimmerStack Connect API, from your server.
 *
 * @example
 * import { ZimmerStack } from "@zimmerstack/connect";
 *
 * const zs = new ZimmerStack();                       // reads ZIMMERSTACK_CONNECT_KEY
 * const grid = await zs.grid.load("YYYY-MM-DD", "YYYY-MM-DD");
 * await zs.grid.save({ rates: [{ ratePlanId: 901, date: "YYYY-MM-DD", rate: 5200 }] });
 *
 * Make one per process and reuse it: the pace it keeps is per instance.
 */
export class ZimmerStack {
  readonly #core: Core;
  /** "test" on a sandbox key: nothing you send reaches a channel. */
  readonly mode: "live" | "test";
  /** The hotel a company key acts on through this instance. */
  readonly propertyId: number | undefined;

  constructor(options: ZimmerStackOptions = {}) {
    const shared = handoff;
    handoff = undefined;
    this.#core = shared ?? new Core(options);
    this.mode = this.#core.mode;
    // A company key's hotel: the option, else (for a client made from the environment) ZIMMERSTACK_PROPERTY_ID.
    const fromEnv = shared ? undefined : env("ZIMMERSTACK_PROPERTY_ID")?.trim();
    if (fromEnv && !/^[1-9]\d*$/.test(fromEnv)) {
      throw new ZimmerStackUsageError("ZIMMERSTACK_PROPERTY_ID must be a property's numeric id (zs.properties.list() names them)");
    }
    const propertyId = options.propertyId ?? (fromEnv ? Number(fromEnv) : undefined);
    if (propertyId !== undefined && (!Number.isInteger(propertyId) || propertyId <= 0)) {
      throw new ZimmerStackUsageError("propertyId must be a property's numeric id (zs.properties.list() names them)");
    }
    this.propertyId = propertyId;
  }

  /**
   * A software vendor's company key: the same client, acting on one hotel. Each hotel has its own queue
   * of writes and its own pace, so one hotel's budget never holds up another's calls; what all your hotels
   * share (your company's budget) is paced for all of them together. Make as many as you have hotels.
   *
   * @example
   * const { properties } = await zs.properties.list();
   * for (const p of properties) await zs.forProperty(p.id).sync.get();
   */
  forProperty(propertyId: number): ZimmerStack {
    handoff = this.#core;
    try {
      return new ZimmerStack({ propertyId });
    } finally {
      handoff = undefined;
    }
  }

  /**
   * The newest version of this package, once an answer of the API has named one above the version running;
   * null until then. For a health page or a startup log, never a reason to stop: every version of v1 keeps
   * working. `onEvent` is told the same once ("newer-version"), and the process gets one warning.
   */
  get newerVersion(): string | null {
    return this.#core.newerVersion;
  }

  /** Never prints the key. */
  toJSON(): { mode: string; propertyId: number | undefined } {
    return { mode: this.mode, propertyId: this.propertyId };
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `ZimmerStack { mode: '${this.mode}'${this.propertyId ? `, propertyId: ${this.propertyId}` : ""} }`;
  }

  /**
   * Any operation of the contract by its name, typed. The methods below are this with friendlier names;
   * use it for an operation they do not cover.
   *
   * @example
   * const sync = await zs.request("GET /sync");
   */
  async request<K extends OperationKey>(operation: K, ...rest: {} extends RequestArgs<K> ? [args?: RequestArgs<K>] : [args: RequestArgs<K>]): Promise<Op<K>["response"]> {
    const meta = OPERATIONS[operation];
    if (!meta) throw new ZimmerStackUsageError(`"${operation}" is not an operation of the Connect API`);
    return (await this.#call(operation, meta.idempotent || KEYED_WRITES.has(operation), rest[0] ?? {})) as Op<K>["response"];
  }

  /** One call of the API. `keyed`: the route keeps an idempotency key, so the write may be sent again after a lost answer. */
  async #call(operation: string, keyed: boolean, args: { path?: Record<string, string | number>; query?: Record<string, unknown>; body?: unknown } & WriteOptions): Promise<unknown> {
    if (args.beforeGoLive !== undefined && typeof args.beforeGoLive !== "boolean") throw new ZimmerStackUsageError("beforeGoLive is true or false");
    const [method = "", template = ""] = operation.split(" ");
    const path = template.replace(/\{(\w+)\}/g, (_m, name: string) => {
      const value = args.path?.[name];
      if (value === undefined || value === null || String(value) === "") throw new ZimmerStackUsageError(`${operation} needs ${name}`);
      // A colon is a character a path segment holds as it is, so it is sent as written: a delete by your own
      // ref ends with ref:<ref>, the same address the docs and the Postman files show. All else is encoded.
      return encodeURIComponent(String(value)).replace(/%3A/g, ":");
    });
    const url = new URL(this.#core.base + API_PREFIX + path);
    for (const [name, value] of Object.entries(args.query ?? {})) if (value !== undefined && value !== null) url.searchParams.set(name, String(value));

    const headers: Record<string, string> = { authorization: this.#core.authorization(), accept: "application/json", "user-agent": `zimmerstack-connect-node/${SDK_VERSION}` };
    // Adding a hotel and removing one name no hotel in the header: the one to add does not exist yet, and the
    // one to remove is in the path. Listing them sends the header only when this client was made for one hotel.
    // A company webhook endpoint belongs to the partner, not to a hotel: those routes read no hotel either.
    // So are your links, your bills and your support tickets; and a hotel's keys and its OTA connections
    // (the mapping, a disconnect, the channel console) name their hotel in the path.
    const aboutTheList =
      operation === "POST /properties" || template.startsWith("/properties/") || COMPANY_ROUTES.some((prefix) => template === prefix || template.startsWith(prefix + "/"));
    const hotel = aboutTheList ? undefined : (this.propertyId ?? (operation === "GET /properties" ? undefined : this.#core.soleSandboxId));
    if (hotel) headers[PROPERTY_HEADER] = String(hotel);
    if (args.beforeGoLive === true) headers[BEFORE_GO_LIVE_HEADER] = "true";
    const body = args.body === undefined ? undefined : JSON.stringify(args.body);
    if (body !== undefined) headers["content-type"] = "application/json";
    if (keyed) {
      // One key per write, reused on every retry of it, so a write that timed out can never land twice.
      if (args.idempotencyKey !== undefined && !IDEMPOTENCY_SHAPE.test(args.idempotencyKey)) {
        throw new ZimmerStackUsageError("idempotencyKey must be 10 to 64 characters of A-Z a-z 0-9 _ -");
      }
      headers[IDEMPOTENCY_HEADER] = args.idempotencyKey ?? crypto.randomUUID();
    }
    const wire = {
      operation,
      method,
      url,
      headers,
      body,
      write: method !== "GET",
      resendable: method === "GET" || keyed,
      hotel: hotel ? String(hotel) : doorHotel(template, args),
      cells: CELL_WRITES.has(operation) ? cellsOf((args.body as { updates?: ReadonlyArray<{ dateFrom: string; dateTo: string }> } | undefined)?.updates ?? []) : 0,
      maxWaitSeconds: args.maxWaitSeconds,
      signal: args.signal,
    };
    try {
      return await this.#core.send(wire);
    } catch (err) {
      // A company key that named no hotel. The API refused before anything ran, so sending again is safe.
      if (!(err instanceof ZimmerStackError) || err.code !== "PROPERTY_REQUIRED" || this.propertyId !== undefined) throw err;
      const sole = await this.#soleSandboxProperty(args.signal);
      if (sole === undefined) {
        throw new ZimmerStackError({
          status: err.status,
          code: err.code,
          message:
            "This is a company key: say which hotel each call acts on. Use zs.forProperty(id), new ZimmerStack({ propertyId }) or the environment variable ZIMMERSTACK_PROPERTY_ID; zs.properties.list() names the hotels this key reaches.",
          operation,
          details: err.details,
          retryable: false,
        });
      }
      // The same request (same idempotency key) naming the hotel, on its own copy of the headers.
      return await this.#core.send({ ...wire, hotel: String(sole), headers: { ...headers, [PROPERTY_HEADER]: String(sole) } });
    }
  }

  /**
   * The one hotel a SANDBOX company key reaches (its sandbox), so the first call of a new integration works
   * without naming it. A live key never guesses: a hotel it acts on is always named.
   */
  #soleSandboxProperty(signal: AbortSignal | undefined): Promise<number | undefined> {
    if (this.mode !== "test") return Promise.resolve(undefined);
    this.#core.soleSandboxProperty ??= this.request("GET /properties", { signal })
      .then((list) => {
        const only = list.keyKind === "company" && list.properties.length === 1 && list.properties[0]!.sandbox ? list.properties[0]!.id : undefined;
        this.#core.soleSandboxId = only;
        return only;
      })
      .catch(() => {
        this.#core.soleSandboxProperty = undefined; // a failed lookup is asked again next time
        return undefined;
      });
    return this.#core.soleSandboxProperty;
  }

  /* ── which hotel ── */

  readonly properties = {
    /** The hotels this key may act on. A company key names one of them on every other call (`forProperty`). */
    list: (options?: ReadOptions) => this.request("GET /properties", options),
    /**
     * Add a hotel. Only a software partner's COMPANY key that holds the scope properties:write can; tick
     * "Also add and remove hotels" when you make the key in the partner portal. A hotel's own key is refused.
     *
     * The answer's `id` is the hotel: act on it with `zs.forProperty(id)`. You hand its owner the sign-in
     * details from the partner portal, unless you turned the welcome email on in its Settings (then ZimmerStack
     * emails them); they are never sent to your software. `billing.state` says whether it is on your invoice yet, and
     * `channelManager` turns true with your first `roomTypes.save` or `catalog.upsertRoomTypes` for it.
     *
     * With a test key (zsk_test_) the same call makes a sandbox instead: a practice hotel no booking site
     * sees, never billed. Safe to retry: the same `idempotencyKey` answers with the same hotel and
     * `replay: true`, and never makes a second one.
     *
     * THE SAME OWNER AGAIN. Until the data of a client you removed is erased, adding a hotel with its owner's
     * email makes no new client: the same client comes back. The answer's `organisationId` is the id the client
     * had, its owner and staff sign in again and its erase is called off. Only the client comes back: the hotels
     * you removed stay removed and are still erased on their own days, and this hotel is a new one. Save
     * `organisationId` beside the hotel's id, and match it to the client you already know. While that client's
     * data is being erased the call is refused with PROPERTY_BUSY (`retryable`; `retryAfterSeconds` says how
     * long): call again then, and the hotel is added as a new client.
     *
     * @example
     * const hotel = await zs.properties.create({
     *   name: "Sea Breeze Apartments",
     *   owner: { name: "Nimal Perera", email: "nimal@seabreeze.example", phone: "+94 77 123 4567" },
     *   address: { line1: "12 Beach Road", city: "Galle", country: "LK" },
     *   roomTypes: [{ ref: "deluxe", name: "Deluxe Room", roomCount: 6, defaultRate: "90.00" }],
     * });
     * const seaBreeze = zs.forProperty(hotel.id);
     */
    create: async (hotel: PropertyCreate, options?: WriteOptions): Promise<PropertyCreated> => {
      const created = await this.request("POST /properties", { body: hotel, ...options });
      this.#forgetWhichHotels();
      return created;
    },
    /**
     * Change a hotel YOU ADDED: its name, its address, or both. A company key with the scope properties:write.
     *
     * Send only what changes: `name`, and under `address` any of `line1`, `city`, `state` and `postalCode`. A
     * field you leave out stays as it is. It never changes the hotel's country, currency, time zone, owner or
     * tax id (sending one is refused with VALIDATION), and it changes the hotel's record in ZimmerStack, not
     * the name of its listing on a booking site.
     *
     * The answer is the hotel with its `address` and `changed`: the fields whose stored value moved. An empty
     * `changed` means everything you sent was already stored. A hotel you did not add is refused with
     * PROPERTY_NOT_CHANGEABLE: its owner changes it. With a test key it changes one of your sandboxes, whose
     * name keeps its ending, "(sandbox)". Safe to retry: the call carries an idempotency key.
     *
     * After a new name, `zs.properties.delete` wants that new name in `confirm`.
     *
     * @example
     * const hotel = await zs.properties.update(61, { name: "Sea Breeze Suites", address: { line1: "14 Beach Road" } });
     * hotel.changed; // ["name", "address.line1"]
     */
    update: async (propertyId: number, changes: PropertyChange, options?: WriteOptions): Promise<PropertyChanged> => {
      if (!Number.isInteger(propertyId) || propertyId <= 0) {
        throw new ZimmerStackUsageError("zs.properties.update needs the hotel's numeric id (zs.properties.list() names them)");
      }
      const sent = changes?.name !== undefined || Object.values(changes?.address ?? {}).some((value) => value !== undefined);
      if (!sent) {
        throw new ZimmerStackUsageError("zs.properties.update needs something to change: name, or line1, city, state or postalCode under address.");
      }
      return this.request("PATCH /properties/{propertyId}", { path: { propertyId }, body: changes, ...options });
    },
    /**
     * Remove a hotel YOU ADDED, for good. A company key with the scope properties:write.
     *
     * One call takes that one hotel off ZimmerStack, in this order: its booking sites are disconnected, its
     * rate plans are removed from the channel manager, then its room types, then the hotel is removed from its
     * client's account and no key reaches it. It comes off your invoice from the next 1st; the month already
     * billed is not refunded. Bookings already made stay with the booking sites and the hotel. The client's
     * other hotels are not touched.
     *
     * A CLIENT GOES WITH ITS LAST HOTEL. When this was the client's last hotel, the client is removed in the
     * same call: the subscription you pay for is cancelled, its apps close and its owner's and staff's sign-ins
     * stop. Tell the person so before the call (`liveHotels` is 1 on `zs.organisations.list()`). Then read
     * `organisation` in the answer. `closed: true` with `liveHotels: 0`: the client went (in the API's names a
     * removed client reads closed), `organisation.dataState` says until when its data is held, it is no longer
     * on `zs.organisations.list()`, and no `zs.organisations.close` is needed. `closed: false` with
     * `liveHotels: 0`: the client stays, for one of two reasons. Read the client's row on
     * `zs.organisations.list()` to tell which. `closable: true`: its removal could not run just then, so remove
     * it with `zs.organisations.close`. `closable: false`: something else runs on its account, like a
     * restaurant or a second subscription, so ZimmerStack closes it for you: write to support.
     *
     * THERE IS NO UNDO for the hotel. Call it when a person chose to remove that hotel; never from a loop, a
     * timer or a sync job. `confirm` is the hotel's exact name, as `zs.properties.list()` prints it, so a wrong
     * id never removes a hotel. Move the hotel's booking sites to its next channel manager first, so it keeps
     * selling. A removed client can come back: `zs.properties.create` with the same owner's email, until its
     * data is erased. The removed hotel does not come back with it.
     *
     * The answer: `channelManager.state` is REMOVED when nothing is left on the channel manager, or
     * RETRYING when the hotel is removed and off your bill but one step there is still finishing (ZimmerStack
     * retries it; you do nothing). `dataState` says what happens to the hotel's data: HELD until the end of the day
     * `heldUntil` names, then ERASED. Calling it again later answers `replay: true` with where the data stands
     * then; a repeat changes nothing, so it never removes a client. A hotel you did not add, or one that uses
     * more than the channel manager, is refused with PROPERTY_NOT_REMOVABLE and who can do it. With a test key
     * it deletes a sandbox, at once.
     *
     * @example
     * const { properties } = await zs.properties.list();
     * const hotel = properties.find((p) => p.id === 61);
     * if (hotel) await zs.properties.delete(hotel.id, { confirm: hotel.name });
     */
    delete: (propertyId: number, options: { confirm: string; signal?: AbortSignal }): Promise<PropertyRemoved> => this.#removeProperty(propertyId, options),
    /** The same as `delete`, under the word the partner portal uses ("Remove hotel"). */
    remove: (propertyId: number, options: { confirm: string; signal?: AbortSignal }): Promise<PropertyRemoved> => this.#removeProperty(propertyId, options),
  };

  /**
   * Your clients: the accounts your company added and has today (a company key with properties:write).
   * `list` names each one's id, which `zs.properties.create({ organisationId, ... })` takes to add that client's
   * next hotel instead of making a new client. A client goes with its last hotel (`zs.properties.delete`), so
   * `close` is only for a client that was left open with no hotel.
   */
  readonly organisations = {
    /**
     * The clients you added and have today: id, name, status (ACTIVE or CLOSED), liveHotels, `closable` and
     * `dataState`. A client you removed, with its last hotel or with `close`, is not listed: read what happened
     * to it in the answer of the removal. It comes back when you add a hotel with its owner's email, until its
     * data is erased. CLOSED is a client ZimmerStack closed (our team, or an unpaid bill), with where its data
     * stands in `dataState`; only ZimmerStack opens it again. `closable` is true for a client that was left open
     * with no hotel: remove it with `close`. An ACTIVE client with no hotel and `closable: false` is not yours
     * to remove: ZimmerStack closes it for you, so write to support. `reopenable` is always false, and stays
     * only so that code that reads it keeps working. A test key's sandboxes are never clients: with a test key
     * the list is empty.
     */
    list: (options: { signal?: AbortSignal } = {}): Promise<Organisations> => this.request("GET /organisations", { ...options }),
    /**
     * Remove a client YOU ADDED that was left open with no hotel. Most clients never need it: a client goes
     * with its last hotel, inside `zs.properties.delete`. This is for a client emptied before that rule, or one
     * whose removal could not run with its last hotel's (`closable: true` on `zs.organisations.list()`). Call
     * it when a person chose to remove that client; never from a loop or a clean-up job.
     *
     * The subscription you pay for is cancelled and the client's apps close, its sign-ins with them. The data
     * of the account and of its hotels is held, then erased: `dataState.heldUntil` in the answer is the last
     * day it is held. Until the erase, adding a hotel for the same owner (`zs.properties.create`, with the
     * owner's email or the client's `organisationId`) brings the client back; after it, the `organisationId` is
     * refused with ORGANISATION_ERASED and the owner's email makes a new client. `confirm` is the client's
     * exact name, as `zs.organisations.list()` prints it. Refused with ORGANISATION_HAS_HOTELS while it still
     * has a hotel: remove them, and the client goes with the last one. Refused with ORGANISATION_NOT_CLOSABLE
     * when it is not yours to remove: the error's `details.reason` says why (NOT_BILLED_TO_YOU or
     * OTHER_PRODUCTS), and ZimmerStack closes it for you, so write to support. Called again, or for a client
     * that already went with its last hotel, it answers `replay: true` and changes nothing.
     *
     * @example
     * // A person chose to remove a client that was left open with no hotel.
     * const { organisations } = await zs.organisations.list();
     * const empty = organisations.find((o) => o.id === 421 && o.closable);
     * if (empty) await zs.organisations.close(empty.id, { confirm: empty.name });
     */
    close: (organisationId: number, options: { confirm: string; signal?: AbortSignal }): Promise<OrganisationClosed> => {
      if (!Number.isInteger(organisationId) || organisationId <= 0) {
        throw new ZimmerStackUsageError("zs.organisations.close needs the client's numeric id (zs.organisations.list() names them)");
      }
      const confirm = typeof options?.confirm === "string" ? options.confirm.trim() : "";
      if (!confirm) {
        throw new ZimmerStackUsageError("zs.organisations.close needs { confirm: <the client's exact name> }, as zs.organisations.list() prints it. It removes the client, so the name is asked for.");
      }
      return this.request("POST /organisations/{organisationId}/close", { path: { organisationId }, body: { confirm }, signal: options.signal });
    },
  };

  async #removeProperty(propertyId: number, options: { confirm: string; signal?: AbortSignal }): Promise<PropertyRemoved> {
    if (!Number.isInteger(propertyId) || propertyId <= 0) {
      throw new ZimmerStackUsageError("zs.properties.delete needs the hotel's numeric id (zs.properties.list() names them)");
    }
    const confirm = typeof options?.confirm === "string" ? options.confirm.trim() : "";
    if (!confirm) {
      throw new ZimmerStackUsageError(
        "zs.properties.delete needs { confirm: <the hotel's exact name> }, as zs.properties.list() prints it. Removing a hotel cannot be undone, so the name is asked for."
      );
    }
    const removed = await this.request("DELETE /properties/{propertyId}", { path: { propertyId }, query: { confirm }, signal: options.signal });
    this.#core.catalogs.delete(propertyId);
    this.#forgetWhichHotels();
    return removed;
  }

  /** The hotels this key reaches just changed: the one sandbox a test key was assumed to act on is looked up afresh. */
  #forgetWhichHotels(): void {
    this.#core.soleSandboxProperty = undefined;
    this.#core.soleSandboxId = undefined;
  }

  readonly property = {
    /** The hotel: its timezone and currency, what this key may do, its own limits, what it has used, where it stands. */
    get: (options?: ReadOptions) => this.request("GET /property", options),
  };

  readonly limits = {
    /**
     * Every budget this key sits under, with what is left and when it refills: the key's, its hotel's and,
     * on a company key, your company's, plus the budgets over an hour and a day with this hotel's own
     * figures. Any key may call it, and reading uses up nothing but one request.
     *
     * You do not need it to stay inside the limits: the client paces itself from every answer. Use it to
     * size a job before you start it, or to show a person why something waits.
     *
     * @example
     * const { budgets, shield } = await zs.limits.get();
     * const cells = shield?.budgets.find((b) => b.scope === "cells-day");
     * if (cells?.remaining != null && cells.remaining < plannedCells) console.log(`Room again in ${cells.resetSeconds} s`);
     */
    get: (options?: ReadOptions): Promise<LimitsNow> => this.request("GET /limits", options),
  };

  /* ── what this key did: its own request log ── */

  readonly requests = {
    /**
     * This key's own requests of the last 7 days, newest first: when, the route's pattern, the status, the
     * error code, the address it came from, how long it took and the request id. Never a body, a query or a
     * guest's data. Any key may call it. A company key reads every call made with it across its hotels, or
     * one hotel's through `zs.forProperty(id)`.
     *
     * `since` defaults to the last 24 hours. `status` is one code ("429"), a family ("4xx") or "errors"
     * (400 and above). Use it to answer "did my push arrive" yourself, and to look for an address that is
     * not yours: that is the first sign of a leaked key.
     *
     * @example
     * const { items } = await zs.requests.list({ status: "errors" });
     * for (const r of items) console.log(r.at, r.method, r.route, r.status, r.errorCode, r.requestId);
     */
    list: (query?: Op<"GET /requests">["query"], options?: ReadOptions): Promise<RequestLog> => this.request("GET /requests", { query, ...options }),
    /**
     * The same, page by page to the last one: every request since `since`, newest first.
     *
     * @example
     * for await (const r of zs.requests.all({ status: "errors", since: yesterday })) count[r.errorCode ?? r.status]++;
     */
    all: (query?: Omit<NonNullable<Op<"GET /requests">["query"]>, "cursor">, options?: ReadOptions): AsyncGenerator<RequestLog["items"][number], void, undefined> =>
      this.#pages((cursor) => this.requests.list({ limit: 200, ...query, cursor }, options)),
  };

  /* ── the hotel's ordered event log: the webhooks are the nudge, this is the truth ── */

  readonly events = {
    /**
     * One page of the hotel's event log: every event a webhook can carry for it (OTA bookings, website
     * bookings, channel alerts, drift), once, oldest first, starting after the sequence you pass. Each item
     * is the webhook's own envelope with its `sequence`, so one parser serves both.
     *
     * Keep `nextAfter` as your place. `more: true` means ask again at once. When `earliestSequence` is more
     * than one above the `after` you sent, the events in between are older than the log keeps (90 days):
     * reconcile with `zs.channelBookings.all` and `zs.directBookings.all`, then carry on. Scope
     * channel-bookings:read (the channel events) or direct-bookings:read (the website's). `all` does the paging.
     *
     * @example
     * const page = await zs.events.list({ after: lastSequence });
     */
    list: (query?: Op<"GET /events">["query"], options?: ReadOptions): Promise<EventsList> => this.request("GET /events", { query, ...options }),
    /**
     * Every event after a sequence you saved, in order, to the end of the log. Apply each one, then save its
     * `sequence`: that is your place, and the next run starts from it. A webhook only tells you there is
     * something to read; nothing depends on it having arrived, or on the order deliveries arrived in.
     *
     * `onGap` is called once, before the first event, when the log no longer holds what follows `after`
     * (events are kept 90 days): read the bookings again with `zs.channelBookings.all({ since })` and
     * `zs.directBookings.all({ since })` before you go on. A first run with `after: 0` is told too.
     *
     * @example
     * for await (const event of zs.events.all({ after: await loadPlace() })) {
     *   await apply(event);            // dedupe on event.id if your apply is not idempotent
     *   await savePlace(event.sequence);
     * }
     */
    all: (query?: { after?: number; limit?: number }, options?: ReadOptions & { onGap?: (gap: { after: number; earliestSequence: number }) => void }): AsyncGenerator<LoggedEvent, void, undefined> =>
      this.#eventsAfter(query?.after ?? 0, query?.limit, options),
  };

  async *#eventsAfter(after: number, limit: number | undefined, options: (ReadOptions & { onGap?: (gap: { after: number; earliestSequence: number }) => void }) | undefined): AsyncGenerator<LoggedEvent, void, undefined> {
    if (!Number.isInteger(after) || after < 0) throw new ZimmerStackUsageError("zs.events.all needs the last sequence you applied as its after: a whole number, 0 to read from the beginning of what is kept");
    let place = after;
    let first = true;
    for (;;) {
      const page = await this.events.list({ after: place, limit: limit ?? 100 }, { signal: options?.signal, maxWaitSeconds: options?.maxWaitSeconds });
      if (first && page.earliestSequence !== null && page.earliestSequence > after + 1) options?.onGap?.({ after, earliestSequence: page.earliestSequence });
      first = false;
      yield* page.items;
      // nextAfter moves past events this key's scopes do not show, so an empty page can still move the place.
      if (!page.more || page.nextAfter <= place) return;
      place = page.nextAfter;
    }
  }

  /* ── your company webhook endpoints (a software partner's company key, scope webhooks:manage) ── */

  readonly webhookEndpoints = {
    /** Your company webhook endpoints of this key's mode (a live key: live ones; a test key: test ones), each with its health. */
    list: (options?: ReadOptions): Promise<WebhookEndpointList> => this.request("GET /webhook-endpoints", options),
    /**
     * Create a company webhook endpoint. `dataAck: true` confirms that guest booking details will be sent
     * to that address. Guest contact (phone, email) is off unless `includeGuestContact` is true.
     *
     * THE ANSWER'S `secret` IS SHOWN ONCE: store it in your server's settings at once (never in code or a
     * log). No call reads it back; `rotateSecret` makes a new one. The call carries an idempotency key, so
     * a retry after a lost answer gets the same endpoint and the same secret, never a second endpoint.
     *
     * @example
     * const { endpoint, secret } = await zs.webhookEndpoints.create({ url: "https://pms.example/zimmerstack", dataAck: true });
     */
    create: (body: WebhookEndpointCreate, options?: WriteOptions): Promise<WebhookEndpointCreated> => this.request("POST /webhook-endpoints", { body, ...options }),
    get: (endpointId: number, options?: ReadOptions): Promise<WebhookEndpoint> => this.request("GET /webhook-endpoints/{endpointId}", { path: { endpointId }, ...options }),
    /** Change an endpoint: its address, its event types, the notify email or the guest-contact switch. Send only what changes. */
    update: (endpointId: number, body: WebhookEndpointUpdate, options?: WriteOptions): Promise<WebhookEndpoint> =>
      this.request("PATCH /webhook-endpoints/{endpointId}", { path: { endpointId }, body, ...options }),
    /**
     * Delete an endpoint for good; its deliveries and their log go with it. THERE IS NO UNDO: call it when
     * a person chose to, never from a loop or a cleanup script. To stop events for a while, `pause`.
     */
    delete: (endpointId: number, options?: ReadOptions): Promise<WebhookEndpointDeleted> => this.request("DELETE /webhook-endpoints/{endpointId}", { path: { endpointId }, ...options }),
    /** Hold an endpoint's events (before planned downtime). Nothing is dropped: `resume` sends them, oldest first. */
    pause: (endpointId: number, options?: WriteOptions): Promise<WebhookEndpoint> => this.request("POST /webhook-endpoints/{endpointId}/pause", { path: { endpointId }, ...options }),
    /** Resume a paused endpoint. `heldEvents` says how many held events are going out now. */
    resume: (endpointId: number, options?: WriteOptions): Promise<WebhookEndpointResumed> => this.request("POST /webhook-endpoints/{endpointId}/resume", { path: { endpointId }, ...options }),
    /**
     * A new signing secret, in this answer only. Both secrets sign every delivery until `previousExpiresAt`
     * (24 hours), so switch your receiver to the new one inside that day and nothing is lost.
     */
    rotateSecret: (endpointId: number, options?: WriteOptions): Promise<WebhookSecretRotated> =>
      this.request("POST /webhook-endpoints/{endpointId}/rotate-secret", { path: { endpointId }, ...options }),
    /**
     * Send the endpoint a signed sample of any event type (`zimmerstack.ping` when none is named). The
     * sample says `mode: "test"` and has no `sequence`: it is in no log. On a sandbox, make a real event
     * instead with `zs.sandbox.bookings.create` and `zs.sandbox.syncEvents.create`.
     *
     * @example
     * const { deliveryId } = await zs.webhookEndpoints.test(endpoint.id, { eventType: "channel.booking.created" });
     * const delivery = await zs.webhookEndpoints.deliveries.get(endpoint.id, deliveryId); // what your receiver answered
     */
    test: (endpointId: number, body: WebhookTest = {}, options?: WriteOptions): Promise<WebhookTestQueued> =>
      this.request("POST /webhook-endpoints/{endpointId}/test", { path: { endpointId }, body, ...options }),
    /**
     * Queue again every subscribed event since an instant that failed or never had a delivery: at most 90
     * days back and 10,000 events a run (`truncated: true` means run it again for the rest). Reading the
     * log with `zs.events.all` is the other way to catch up, and needs no endpoint.
     */
    recover: (endpointId: number, since: string | Date, options?: WriteOptions): Promise<WebhookRecoverResult> =>
      this.request("POST /webhook-endpoints/{endpointId}/recover", { path: { endpointId }, body: { since: since instanceof Date ? since.toISOString() : since }, ...options }),
    deliveries: {
      /** An endpoint's delivery log, newest first. Filter with status, eventType, mode (TEST: what a test made), from and to. */
      list: (endpointId: number, query?: Op<"GET /webhook-endpoints/{endpointId}/deliveries">["query"], options?: ReadOptions): Promise<WebhookDeliveryList> =>
        this.request("GET /webhook-endpoints/{endpointId}/deliveries", { path: { endpointId }, query, ...options }),
      /** One delivery: the body as it was sent, and every attempt with what your receiver answered. */
      get: (endpointId: number, deliveryId: string, options?: ReadOptions): Promise<WebhookDeliveryDetail> =>
        this.request("GET /webhook-endpoints/{endpointId}/deliveries/{deliveryId}", { path: { endpointId, deliveryId }, ...options }),
      /** Send one delivery again: the same event, the same id and sequence. */
      redeliver: (endpointId: number, deliveryId: string, options?: WriteOptions): Promise<WebhookDelivery> =>
        this.request("POST /webhook-endpoints/{endpointId}/deliveries/{deliveryId}/redeliver", { path: { endpointId, deliveryId }, ...options }),
    },
  };

  /* ── one-time connect links: the hotel's own person connects a booking site (company key, scope channels:connect) ── */

  readonly connectLinks = {
    /** Your connect links, newest first; `propertyId` narrows them to one hotel. */
    list: (query?: Op<"GET /connect-links">["query"], options?: ReadOptions): Promise<ConnectLinkList> => this.request("GET /connect-links", { query, ...options }),
    /**
     * Make a one-time link for ONE hotel and ONE booking site. Only Airbnb is connected from the link alone
     * (the host signs in on Airbnb's own page). Every other booking site must FIRST accept our connectivity
     * partner for the hotel, in its extranet or through its support: send `hotelStep` to the hotel first, and
     * the answer's `url` once that step is done. On ZimmerStack's hosted page the hotel's own person types
     * the hotel's id at the booking site (MakeMyTrip also its access token), confirms every room and rate
     * match and presses Start selling. The call takes no booking-site detail and no match. You hear
     * `channel.connect.completed`, or `channel.connect.expired` if the link ran out, and `channel.connect.stuck` at
     * once if the page stops on something the hotel's person cannot get past (finish from your side).
     *
     * THE `url` IS SHOWN ONCE: it is in this answer only, and null on a replay of the same request
     * (`shownOnce(answer)` returns it or says what to do). `hotelStep` is what the hotel does at the booking
     * site first (null for Airbnb), for your own screen or message; it can take days. A LIVE key only: a
     * sandbox has no booking site, so a test key is refused (LIVE_KEY_REQUIRED). The hotel is `propertyId`
     * in the body; `forProperty` is not read.
     *
     * @example
     * const made = await zs.connectLinks.create({ propertyId: 61, channel: "bookingcom", returnUrl: "https://pms.example/hotels/61" });
     * await tellTheHotel(made.hotelStep); // first
     * await sendOnceTheStepIsDone(shownOnce(made)); // then the link
     */
    create: (body: ConnectLinkCreate, options?: WriteOptions): Promise<ConnectLinkCreated> => this.request("POST /connect-links", { body, ...options }),
    /** Where one link stands: pending, opened, completed, expired or revoked. Never its address again. */
    get: (linkId: string, options?: ReadOptions): Promise<ConnectLink> => this.request("GET /connect-links/{linkId}", { path: { linkId }, ...options }),
    /** Withdraw a link. A page that is open stops at its next step. */
    revoke: (linkId: string, options?: WriteOptions): Promise<ConnectLink> => this.request("POST /connect-links/{linkId}/revoke", { path: { linkId }, ...options }),
  };

  /* ── a hotel's OTA connections: re-map, an Airbnb listing's stay rules, disconnect, the channel console (company key, scope channels:connect) ── */

  readonly connections = {
    /**
     * One OTA connection's mapping: which of the hotel's rate plans feeds each room and rate of the booking
     * site. The answer has one line for each rate of each room (one per number of guests where the booking
     * site prices so): its `lineId`, what is matched to it now (`ratePlanId`, or null), a suggestion for a
     * line with no match (`suggestedRatePlanId`, never saved until you send it), and `blocked` when the line
     * cannot be matched. `ratePlans` lists the hotel's rate plans a line can take, and `confirmWord` is the
     * word `disconnect` asks for. The booking site is asked each time, so it takes a few seconds.
     *
     * A company key with the scope channels:connect, and a LIVE key only: a sandbox has no real OTA, so a
     * test key is refused (LIVE_KEY_REQUIRED). The hotel is `propertyId`; `forProperty` is not read.
     * `channelId` is the connection, as `zs.forProperty(propertyId).channels.list()` gives it.
     *
     * @example
     * const { channels } = await zs.forProperty(61).channels.list();
     * const mapping = await zs.connections.mapping(61, channels[0]!.channelId);
     * for (const line of mapping.lines) console.log(line.otaRoom.name, line.otaRate.name, line.occupancy, line.ratePlanId ?? line.blocked ?? "not matched");
     */
    mapping: (propertyId: number, channelId: string, options?: ReadOptions): Promise<ChannelMapping> =>
      this.request("GET /properties/{propertyId}/channels/{channelId}/mapping", { path: { propertyId, channelId }, ...options }),
    /**
     * Save one OTA connection's mapping. `lines` is the WHOLE matching: every line you want matched, each
     * with its `ratePlanId`. A line that can be matched and is left out, or sent with `ratePlanId: null`, is
     * unmatched by the save; a blocked line is never changed. Read `mapping()` again before each save: a
     * `lineId` follows what the booking site lists now. Where `usesPrimary` is true, one line of each rate
     * carries its availability and stay rules: send `primary: true` on that one, or leave `primary` out on
     * every line of the rate to take the default. Where `mapEveryLine` is true every line that can be
     * matched must be. One room of the booking site takes rate plans of ONE of your room types.
     *
     * A matching that breaks a rule throws a ZimmerStackError with code VALIDATION and nothing is changed;
     * `details.problems` names each line. A save that holds what the connection already has answers
     * `changed: false` and sends nothing. A new matching sends no price by itself: after a save with
     * `changed: true`, call `zs.forProperty(propertyId).channels.fullSync(channelId)` for that hotel, so the
     * newly matched rates receive their prices and room counts. Airbnb matches one listing per request:
     * while `remaining` is above 0, call again with the same lines (first wait a few seconds when `waiting`
     * is true), and run the full sync when it is 0.
     *
     * @example
     * const mapping = await zs.connections.mapping(61, channelId);
     * // `chosen`: what a person picked on your screen, by lineId. Every other line keeps its match.
     * const lines = mapping.lines.filter((line) => !line.blocked).map((line) => ({ lineId: line.lineId, ratePlanId: chosen.get(line.lineId) ?? line.ratePlanId }));
     * const saved = await zs.connections.saveMapping(61, channelId, lines);
     * if (saved.changed && saved.remaining === 0) await zs.forProperty(61).channels.fullSync(channelId);
     */
    saveMapping: (propertyId: number, channelId: string, lines: ChannelMappingWrite["lines"], options?: WriteOptions): Promise<ChannelMappingSaved> =>
      this.request("PUT /properties/{propertyId}/channels/{channelId}/mapping", { path: { propertyId, channelId }, body: { lines }, ...options }),
    /**
     * One Airbnb listing's stay rules, as Airbnb holds them now: the notice a booking needs (`noticeHours`),
     * the booking window (`daysAhead`: how many days ahead a guest may book), the days kept free between two
     * stays (`daysBetweenStays`), the longest stay (`longestStay`), and for three of them whether a request
     * outside the rule may still be sent to the host. `choices` lists what a save may send for each, and
     * `mayChange` says whether a save is open on this listing now.
     *
     * `listingId` is the listing's id on Airbnb: `otaRoom.code` of its line in `mapping()`. The listing must
     * be matched to a room of the hotel in `propertyId`: on a login that serves several hotels, ask for each
     * listing under its own hotel. `daysAhead: -1` means no limit: Airbnb then sells up to 24 months ahead.
     * It is read here and never set.
     *
     * A company key with the scope channels:connect, a LIVE key only, and an Airbnb connection only.
     *
     * @example
     * const mapping = await zs.connections.mapping(61, channelId);
     * const listingId = mapping.lines.find((line) => line.ratePlanId !== null)!.otaRoom.code;
     * const { stayRules, choices } = await zs.connections.listingStayRules(61, channelId, listingId);
     * console.log("Guests can book", stayRules.daysAhead, "days ahead; a save may send", choices.daysAhead);
     */
    listingStayRules: (propertyId: number, channelId: string, listingId: string, options?: ReadOptions): Promise<ListingStayRules> =>
      this.request("GET /properties/{propertyId}/channels/{channelId}/listings/{listingId}/stay-rules", { path: { propertyId, channelId, listingId }, ...options }),
    /**
     * Save one Airbnb listing's stay rules. `changes` names only the fields to change, each with `from` (the
     * value `listingStayRules()` gave) and `to` (the new value, one of its `choices`). A field left out keeps
     * what the listing holds. A save that changes nothing answers `changed: false` and sends nothing.
     *
     * The booking window takes one of `choices.daysAhead`, 365 days at most. No limit (-1) is never set
     * through ZimmerStack: it throws a ZimmerStackError with code VALIDATION. When a value changed on Airbnb
     * after you read it, the save throws LISTING_CHANGED and nothing is sent: `details.fields` names the
     * fields and `details.stayRules` is what the listing holds now, so show that to the person and save
     * again. It sends no price and no room count, and no full sync is needed after it.
     *
     * @example
     * const { stayRules } = await zs.connections.listingStayRules(61, channelId, listingId);
     * // A person chose 180 days on your screen.
     * const saved = await zs.connections.saveListingStayRules(61, channelId, listingId, { daysAhead: { from: stayRules.daysAhead, to: 180 } });
     * console.log(saved.changed ? "Saved on Airbnb" : "Already so", saved.stayRules.daysAhead);
     */
    saveListingStayRules: (propertyId: number, channelId: string, listingId: string, changes: ListingStayRulesWrite["changes"], options?: WriteOptions): Promise<ListingStayRulesSaved> =>
      this.request("PUT /properties/{propertyId}/channels/{channelId}/listings/{listingId}/stay-rules", { path: { propertyId, channelId, listingId }, body: { changes }, ...options }),
    /**
     * Disconnect ONE booking site's connection from a hotel. The connection is paused, then removed from the
     * channel manager: the booking site stops receiving prices and availability, and its bookings stop
     * reaching you. It does not close the hotel's listing: what the booking site shows from then on is
     * managed in its extranet, so the hotel closes or updates it there. To connect it again, make a new
     * connect link (`zs.connectLinks.create`).
     *
     * `confirm` is the booking site's brand word: `confirmWord` of `mapping()` ("Booking.com", "MakeMyTrip").
     * A wrong word throws a ZimmerStackError with code CONFIRMATION_MISMATCH and the right word in
     * `details.expected`; nothing is changed. Make it a deliberate button a person presses, with the booking
     * site's name on it: never automatic, never from a loop, a timer or a clean-up script. Airbnb unlinks its
     * listings one per request first: while `done` is false, call again (first wait a few seconds when
     * `waiting` is true).
     *
     * @example
     * const { channelName, confirmWord } = await zs.connections.mapping(61, channelId);
     * const typed = await askThePerson(`Type ${confirmWord} to disconnect ${channelName} from this hotel`);
     * const result = await zs.connections.disconnect(61, channelId, typed);
     * if (result.done) console.log(channelName, "is disconnected. Close or update the listing in its extranet.");
     */
    disconnect: (propertyId: number, channelId: string, confirm: string, options?: WriteOptions): Promise<ChannelDisconnected> =>
      this.request("POST /properties/{propertyId}/channels/{channelId}/disconnect", { path: { propertyId, channelId }, body: { confirm }, ...options }),
    /**
     * Open the channel console for ONE hotel: every connection, its settings, its mapping and its messages,
     * as the partner portal's Channel console shows it. A person of your team opens the answer's `url` in a
     * browser or an iframe. The request has no body.
     *
     * THE `url` WORKS ONCE, for the time `expiresInSeconds` says (15 minutes), and is in this answer only. It
     * is null on a replay of the same request (the same `idempotencyKey`, or the client's own retry after a
     * lost answer): call again for each session. Never store it, never log it and never pass it on to anyone
     * outside your team: whoever opens it acts on the hotel's connections. Each session is on the hotel's
     * activity log with your key's name.
     *
     * @example
     * const session = await zs.connections.openConsole(61);
     * if (session.url) return Response.redirect(session.url); // straight to the browser of the person who asked
     */
    openConsole: (propertyId: number, options?: WriteOptions): Promise<ChannelConsole> =>
      this.request("POST /properties/{propertyId}/channel-console", { path: { propertyId }, ...options }),
  };

  /* ── going live: is this hotel ready for your software to be its source of truth ── */

  readonly readiness = {
    /**
     * Is this hotel ready for your software to be its source of truth? Four checks, each passed or not,
     * with a sentence and what to do: it is on the channel manager, every room type and rate plan is
     * linked, ZimmerStack's own pricing will not overwrite your prices, and nothing stale would go out
     * (the record matches the channels, or you sent a price for every rate plan and night of the year
     * first). Room counts are no part of it: the report only says how many room-type nights your software
     * has not written yet. Any key may read it, as often as you like. A hotel you added yourself is live
     * from the start (`live: true`).
     *
     * @example
     * const report = await zs.forProperty(61).readiness.get();
     * for (const check of report.checks) if (!check.passed) console.log(check.id, check.summary, check.action);
     */
    get: (options?: ReadOptions): Promise<Readiness> => this.request("GET /readiness", options),
    /**
     * Make your software this hotel's source of truth: from then on every price, stay rule and room count
     * you send is pushed to its booking sites, and what you sent ahead (`beforeGoLive: true`) goes out.
     * Scope ari:write. Not ready is 409 NOT_READY with the checks that did not pass in `error.details`;
     * that refusal is never kept under an idempotency key, so call again once they pass. Already live
     * answers `replay: true`. Call it when a person decided to; only ZimmerStack support switches a hotel back.
     *
     * @example
     * const hotel = zs.forProperty(61);
     * await hotel.rates.set(aYearOfPrices, { beforeGoLive: true });        // stored, and waits
     * // Room counts are not sent ahead: until go-live a count may only lower what is on sale (it goes out at once), and a higher one is refused.
     * if ((await hotel.readiness.get()).ready) await hotel.readiness.goLive();
     * await hotel.availability.set(aYearOfCounts);                          // right after going live: your room counts
     */
    goLive: (options?: WriteOptions): Promise<GoLiveResult> => this.request("POST /go-live", options),
  };

  /* ── the keys you made on a hotel (company key, scope keys:manage) ── */

  readonly hotelKeys = {
    /** The keys YOU made on a hotel you added. The hotel's own keys are its owner's and are never listed here. */
    list: (propertyId: number, options?: ReadOptions): Promise<HotelKeyList> => this.request("GET /properties/{propertyId}/keys", { path: { propertyId }, ...options }),
    /**
     * Mint a key on a hotel you added (or, with a test key, on one of your sandboxes): any scope a
     * hotel's own key may hold, never a company key's own.
     *
     * THE ANSWER'S `key` IS SHOWN ONCE: store it in the server's settings at once, never in code or a log.
     * It is null on a replay of the same request: `shownOnce(answer)` returns it or says to rotate.
     *
     * @example
     * const minted = await zs.hotelKeys.create(61, { name: "Night audit job", scopes: ["ari:read", "channel-bookings:read"] });
     * await vault.put(`zimmerstack/hotel-61`, shownOnce(minted));
     */
    create: (propertyId: number, body: HotelKeyCreate, options?: WriteOptions): Promise<HotelKeyCreated> => this.request("POST /properties/{propertyId}/keys", { path: { propertyId }, body, ...options }),
    /**
     * A new key with the same name, scopes, addresses and expiry, its secret shown once; the old key keeps
     * answering for 24 hours (`retired.retireAt`), so switch inside that day and nothing stops.
     */
    rotate: (propertyId: number, keyId: number, options?: WriteOptions): Promise<HotelKeyRotated> =>
      this.request("POST /properties/{propertyId}/keys/{keyId}/rotate", { path: { propertyId, keyId }, ...options }),
    /** Revoke a key you made: it stops at once. `reason` (3 to 500 characters) is written on the key and on the hotel's activity log. */
    revoke: (propertyId: number, keyId: number, body: HotelKeyRevoke, options?: WriteOptions): Promise<HotelKey> =>
      this.request("POST /properties/{propertyId}/keys/{keyId}/revoke", { path: { propertyId, keyId }, body, ...options }),
  };

  /* ── your bills, read only (company key, scope billing:read) ── */

  readonly billing = {
    /**
     * Your bills at a glance: what is owed, the one-time onboarding fee, your hotel quota and what opens
     * the next level, what is left of money paid ahead, the days of an unpaid invoice, and `atCost`: what
     * the channel manager charged above its included room types and rate plans for a hotel whose limit
     * ZimmerStack raised. An at-cost line is a record: `status` says RECORDED until ZimmerStack's team has
     * put it on one of your invoices (INVOICED) or waived it. Nothing here pays or changes anything.
     */
    get: (options?: ReadOptions): Promise<Billing> => this.request("GET /billing", options),
    /** Your 24 most recent issued invoices, newest first, each before and after tax with its lines, then the recent payments. */
    invoices: (options?: ReadOptions): Promise<BillingInvoices> => this.request("GET /billing/invoices", options),
    /**
     * What your next monthly invoice is made of, hotel by hotel, read today: the rooms counted, the room
     * band, the price list, the unit price. The invoice reads rooms, prices and the exchange rate again on
     * the day it is made, and that is the bill.
     */
    nextInvoice: (options?: ReadOptions): Promise<BillingNextInvoice> => this.request("GET /billing/next-invoice", options),
  };

  /* ── support tickets (company key, scope support:write) ── */

  readonly supportTickets = {
    /** Your tickets of this key's mode, newest first. `status`: OPEN (waiting for ZimmerStack), ANSWERED (waiting for you), CLOSED. */
    list: (query?: Op<"GET /support-tickets">["query"], options?: ReadOptions): Promise<SupportTicketList> => this.request("GET /support-tickets", { query, ...options }),
    /** The same, page by page to the last one. */
    all: (query?: Omit<NonNullable<Op<"GET /support-tickets">["query"]>, "cursor">, options?: ReadOptions): AsyncGenerator<SupportTicketList["items"][number], void, undefined> =>
      this.#pages((cursor) => this.supportTickets.list({ limit: 100, ...query, cursor }, options)),
    /**
     * Open a support ticket. `severity` follows from the hotels you name: `many_hotels` needs two or more
     * `propertyIds` or `allProperties: true`, `one_hotel` exactly one, `question` any or none. ZimmerStack
     * attaches what its own records show at that moment (`diagnostic`: ids, counts, states and times), so
     * never paste a key, a secret or a guest's details into `message`. It opens whatever your
     * integration's standing. The call carries an idempotency key: a retry never opens a second ticket.
     *
     * @example
     * const ticket = await zs.supportTickets.create({ severity: "many_hotels", subject: "Prices are not going out", message: "Since 08:10 UTC every PUT /rates is accepted and its batch stays pending.", propertyIds: [61, 62, 70] });
     * console.log(ticket.id, ticket.firstReply.target, ticket.firstReply.dueAt);
     */
    create: (body: SupportTicketCreate, options?: WriteOptions): Promise<SupportTicket> => this.request("POST /support-tickets", { body, ...options }),
    /** One ticket: its thread, oldest first, and the diagnostic taken when it opened. */
    get: (ticketId: number, options?: ReadOptions): Promise<SupportTicket> => this.request("GET /support-tickets/{ticketId}", { path: { ticketId }, ...options }),
    /** Write again on a ticket; it waits for ZimmerStack from then. A ticket closed in the last 30 days opens again; one closed longer ago takes no more messages (SUPPORT_TICKET_CLOSED): open a new one and name the old one. */
    reply: (ticketId: number, message: string, options?: WriteOptions): Promise<SupportTicket> =>
      this.request("POST /support-tickets/{ticketId}/messages", { path: { ticketId }, body: { message }, ...options }),
    /** Close your own ticket. */
    close: (ticketId: number, options?: WriteOptions): Promise<SupportTicket> => this.request("POST /support-tickets/{ticketId}/close", { path: { ticketId }, ...options }),
  };

  /* ── is something wrong on ZimmerStack's side ── */

  readonly status = {
    /**
     * The components (the API, bookings coming in, prices and availability going out, each booking site),
     * each operational or named in an open incident, and the incidents that touch YOUR hotels: the open
     * ones and those resolved in the last 7 days. Any key. A company key reads all its hotels', or one
     * hotel's through `zs.forProperty(id)`. An incident is opened and closed by ZimmerStack's staff:
     * `operational` means nobody has reported a problem, not that a monitor measured none.
     *
     * @example
     * const { overall, incidents } = await zs.status.get();
     * for (const incident of incidents.open) console.log(incident.title, incident.status, incident.updates[0]?.message);
     */
    get: (options?: ReadOptions): Promise<Status> => this.request("GET /status", options),
  };

  /* ── room types and rate plans ── */

  readonly catalog = {
    /** Room types and rate plans, with the numeric ids every write uses. */
    get: async (options?: ReadOptions): Promise<Catalog> => {
      const value = await this.request("GET /catalog", options);
      this.#core.catalogs.set(this.propertyId ?? 0, { at: Date.now(), value });
      return value;
    },
    /** Create or change room types by your own `ref`. Needs the scope catalog:write. */
    upsertRoomTypes: (body: RoomTypesUpsert, options?: WriteOptions) => this.#structure("PUT /catalog/room-types", { body, ...options }),
    /**
     * Delete a room type; its rate plans go with it. Name it by ZimmerStack's id (a number), or by your
     * own ref as `{ ref }`: the address then ends with `ref:` and the ref, and the API finds the room
     * type that ref names among this hotel's own. A ref the hotel does not hold is ROOM_TYPE_NOT_FOUND.
     *
     * @example
     * await zs.catalog.deleteRoomType(412); // by ZimmerStack's id
     * await zs.catalog.deleteRoomType({ ref: "deluxe" }); // by your ref
     */
    deleteRoomType: async (roomTypeId: number | { ref: string }, options?: ReadOptions) =>
      this.#structure("DELETE /catalog/room-types/{roomTypeId}", { path: { roomTypeId: deleteTarget("room type", roomTypeId) }, ...options }),
    /** Create or change rate plans by your own `ref`. */
    upsertRatePlans: (body: RatePlansUpsert, options?: WriteOptions) => this.#structure("PUT /catalog/rate-plans", { body, ...options }),
    /**
     * Delete a rate plan, by ZimmerStack's id (a number) or by your own ref as `{ ref }`. Refused while
     * a booking site still has a match to it. A ref the hotel does not hold is RATE_PLAN_NOT_FOUND.
     */
    deleteRatePlan: async (ratePlanId: number | { ref: string }, options?: ReadOptions) =>
      this.#structure("DELETE /catalog/rate-plans/{ratePlanId}", { path: { ratePlanId: deleteTarget("rate plan", ratePlanId) }, ...options }),
  };

  /* ── the same room types and rate plans, one at a time, under the names you would look for ── */

  readonly roomTypes = {
    /** Every room type of the hotel, each with the numeric `id` that room counts and bookings name. */
    list: async (options?: ReadOptions): Promise<Catalog["roomTypes"]> => (await this.catalog.get(options)).roomTypes,
    /**
     * Create a room type, or change it if you sent this `ref` before. `ref` is your own id for it; the
     * answer's `id` is ZimmerStack's, the one every later call names. Needs the scope catalog:write.
     * To send several in one request use `catalog.upsertRoomTypes`.
     *
     * @example
     * const room = await zs.roomTypes.save({ ref: "deluxe", name: "Deluxe Room", roomCount: 8, adults: 2 });
     * room.id; // use it in availability.set and in a rate plan's roomTypeId
     */
    save: async (roomType: RoomTypeInput, options?: WriteOptions): Promise<StructureSaved> => savedOne(await this.catalog.upsertRoomTypes({ roomTypes: [roomType] }, options)),
    /**
     * Delete a room type for good, by its `id` (a number) or by your own `ref` (a string). Its rate
     * plans are deleted with it; the answer's `deletedRatePlanIds` names them. Needs the scope
     * catalog:write.
     *
     * THERE IS NO UNDO. Call it when a person chose to delete; never from a loop, a timer or a sync job.
     * It is refused while a booking site still sells one of its rate plans (unmap the plan on the
     * channel first), while an upcoming stay holds one of its rooms, or while rooms are still assigned
     * to it on a hotel that runs the ZimmerStack PMS: CATALOG_CONFLICT, or CHANNEL_MANAGER_ERROR when
     * the refusal is the channel manager's. Show the message; nothing was deleted. Deletes have a daily
     * budget per hotel (RATE_LIMITED, scope structure-deletes-day).
     *
     * @example
     * await zs.roomTypes.delete("deluxe"); // by your ref
     * await zs.roomTypes.delete(412); // by ZimmerStack's id
     */
    delete: async (idOrRef: number | string, options?: ReadOptions): Promise<CatalogDeleteResult> => this.#deleteOne("roomTypes", idOrRef, options),
  };

  readonly ratePlans = {
    /** Every rate plan of the hotel, each with the numeric `id` that prices and stay rules name. */
    list: async (options?: ReadOptions): Promise<Catalog["ratePlans"]> => (await this.catalog.get(options)).ratePlans,
    /**
     * Create a rate plan, or change it if you sent this `ref` before. Name its room type by
     * `roomTypeRef` (the ref you gave the room type) or by `roomTypeId`. `defaultRate` is its standing
     * price in major units (4500 = 4,500.00). Needs the scope catalog:write. To send several in one
     * request use `catalog.upsertRatePlans`.
     *
     * @example
     * const plan = await zs.ratePlans.save({ ref: "deluxe-bb", roomTypeRef: "deluxe", name: "Bed and breakfast", mealPlan: "CP", defaultRate: 4500 });
     * plan.id; // use it in rates.set and restrictions.set
     */
    save: async (ratePlan: RatePlanInput, options?: WriteOptions): Promise<StructureSaved> => savedOne(await this.catalog.upsertRatePlans({ ratePlans: [ratePlan] }, options)),
    /**
     * Delete a rate plan for good, by its `id` (a number) or by your own `ref` (a string). Needs the
     * scope catalog:write.
     *
     * THERE IS NO UNDO. Call it when a person chose to delete; never from a loop, a timer or a sync job.
     * It is refused with CATALOG_CONFLICT while a booking site still sells the plan: unmap it on the
     * channel first. Deletes have a daily budget per hotel (RATE_LIMITED, scope structure-deletes-day).
     *
     * @example
     * await zs.ratePlans.delete("deluxe-bb"); // by your ref
     * await zs.ratePlans.delete(901); // by ZimmerStack's id
     */
    delete: async (idOrRef: number | string, options?: ReadOptions): Promise<CatalogDeleteResult> => this.#deleteOne("ratePlans", idOrRef, options),
  };

  /**
   * One delete. A number is ZimmerStack's id. A string is your own `ref`: it goes to the API as it is
   * (the address ends with `ref:` and the ref), and the API finds what it names among the hotel's room
   * types or rate plans as they are at that moment, in the same request that deletes. So a delete acts
   * on what exists now, never on a kept copy of the catalog, and it is one request.
   *
   * A ref the hotel does not hold comes back from the API as a 404. It is thrown as the usage error
   * this method always threw for it, with the same words: the call named something that is not there,
   * and nothing was deleted.
   */
  async #deleteOne(kind: "roomTypes" | "ratePlans", idOrRef: number | string, options: ReadOptions | undefined): Promise<CatalogDeleteResult> {
    const what = kind === "roomTypes" ? "room type" : "rate plan";
    const send = (target: number | { ref: string }) => (kind === "roomTypes" ? this.catalog.deleteRoomType(target, options) : this.catalog.deleteRatePlan(target, options));
    if (typeof idOrRef === "number") {
      if (!Number.isInteger(idOrRef) || idOrRef <= 0) throw new ZimmerStackUsageError(`A ${what}'s id is a whole number above 0; zs.${kind}.list() names them`);
      return send(idOrRef);
    }
    if (typeof idOrRef !== "string" || idOrRef.trim() === "") {
      throw new ZimmerStackUsageError(`zs.${kind}.delete takes the ${what}'s id (a number) or your own ref for it (a string)`);
    }
    try {
      return await send({ ref: idOrRef });
    } catch (err) {
      // Only the API's own "no such room type / rate plan". A hotel the key may not act on (PROPERTY_NOT_FOUND)
      // and every other refusal are thrown as they came.
      const notFound = kind === "roomTypes" ? "ROOM_TYPE_NOT_FOUND" : "RATE_PLAN_NOT_FOUND";
      if (!(err instanceof ZimmerStackError) || err.status !== 404 || err.code !== notFound) throw err;
      throw new ZimmerStackUsageError(`This hotel has no ${what} with the ref "${idOrRef}". zs.${kind}.list() names every one with its id and ref; a ${what} made on ZimmerStack's own screens has no ref, so delete it by its id.`);
    }
  }

  async #structure<K extends OperationKey>(operation: K, args: RequestArgs<K>): Promise<Op<K>["response"]> {
    try {
      return await this.request(operation, ...([args] as never));
    } finally {
      this.#core.catalogs.delete(this.propertyId ?? 0); // whatever happened, the catalog may have changed
    }
  }

  /** The catalog, kept ten minutes: it changes when someone adds a room type or a plan, not while a grid is open. */
  async #cachedCatalog(signal?: AbortSignal): Promise<Catalog> {
    const hit = this.#core.catalogs.get(this.propertyId ?? 0);
    if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.value;
    return this.catalog.get({ signal });
  }

  /* ── availability, rates, stay rules ── */

  /** One request per 1,000 updates / 5,000 cells, one after another. */
  async #writeAll<U extends { dateFrom: string; dateTo: string }>(
    operation: "PUT /availability" | "PUT /rates" | "PUT /restrictions",
    updates: readonly U[],
    options: WriteOptions | undefined
  ): Promise<WriteAccepted[]> {
    if (updates.length === 0) return [];
    const parts = chunk(updates);
    if (options?.idempotencyKey !== undefined && parts.length > 1 && options.idempotencyKey.length > 60) {
      throw new ZimmerStackUsageError("This write is split into several requests; give an idempotencyKey of at most 60 characters so each part can carry its own");
    }
    const accepted: WriteAccepted[] = [];
    for (const [i, part] of parts.entries()) {
      const idempotencyKey = options?.idempotencyKey === undefined ? undefined : parts.length > 1 ? `${options.idempotencyKey}-${i + 1}` : options.idempotencyKey;
      // The body carries no dryRun, so the answer is the accepted write, never a preview.
      const answer = await this.request(operation, { body: { updates: part } as never, idempotencyKey, signal: options?.signal, maxWaitSeconds: options?.maxWaitSeconds, beforeGoLive: options?.beforeGoLive });
      accepted.push(answer as WriteAccepted);
    }
    return accepted;
  }

  /**
   * The same request with `dryRun: true`: checked and judged exactly as the write, and nothing is written.
   * One preview per request the write would be split into. No idempotency key of yours is taken: the
   * server keeps none for a dry run, so the real write may carry any key afterwards.
   */
  async #previewAll<U extends { dateFrom: string; dateTo: string }>(
    operation: "PUT /availability" | "PUT /rates" | "PUT /restrictions",
    updates: readonly U[],
    options: ReadOptions | undefined
  ): Promise<WritePreview[]> {
    const previews: WritePreview[] = [];
    for (const part of chunk(updates)) {
      const answer = await this.request(operation, { body: { dryRun: true, updates: part } as never, signal: options?.signal, maxWaitSeconds: options?.maxWaitSeconds, beforeGoLive: options?.beforeGoLive });
      previews.push(previewOnly(operation, answer as WritePreview));
    }
    return previews;
  }

  readonly availability = {
    /** Rooms left to sell per room type per night, as ZimmerStack's record holds them. Up to 500 days. */
    get: (range?: { from?: string; to?: string }, options?: ReadOptions) => this.request("GET /availability", { query: range, ...options }),
    /**
     * Set rooms left to sell: absolute numbers over date ranges. Answers when the values are in
     * ZimmerStack's record (one answer per request sent; a large write is split for you).
     *
     * Each update names its room type by ZimmerStack's id (`roomTypeId`) or by your own ref
     * (`roomTypeRef`, the ref you gave it in `roomTypes.save`), one of the two. The answer is the same
     * either way. A room type made on ZimmerStack's own screens has no ref: name it by its id.
     *
     * @example
     * await zs.availability.set([{ roomTypeRef: "rt-deluxe", dateFrom: "YYYY-MM-DD", dateTo: "YYYY-MM-DD", available: 3 }]);
     */
    set: (updates: AvailabilityWrite["updates"], options?: WriteOptions) => this.#writeAll("PUT /availability", updates, options),
    /**
     * What `set` WOULD do with these updates, and nothing is written, queued or sent. The answer is a
     * `WritePreview` (`dryRun: true`), never a `WriteAccepted`: `verdict` (would-write, nothing-to-write,
     * would-refuse with the refusal a real write would get now), the ranges that would change, the ones
     * already held, the ones held after a refusal, and the same `notices` the real write carries.
     *
     * It is not a free read: it spends the minute budgets like the write it previews (one request, one
     * write, the same cells), and under a test runner a live key may not send it, like any write. It
     * counts nothing against the hour and day budgets. To read the calendar use `get`.
     *
     * @example
     * const [preview] = await zs.availability.dryRun([{ roomTypeId: 412, dateFrom: "YYYY-MM-DD", dateTo: "YYYY-MM-DD", available: 0 }]);
     * if (preview?.verdict === "would-write") await zs.availability.set(updates);
     */
    dryRun: (updates: AvailabilityWrite["updates"], options?: ReadOptions): Promise<WritePreview[]> => this.#previewAll("PUT /availability", updates, options),
    /**
     * Close one room type on a range of nights EVERYWHERE, in one call: its room count goes to 0 and
     * stop-sell is switched on for every one of its rate plans. You do not need to know the hotel's
     * plans. The count closes every rate of the room on every booking site; the stop-sell keeps it closed
     * when a cancellation puts a room back.
     *
     * READ `notReached`: every plan that is not linked or that no booking site sells, and the one thing no
     * stop-sell reaches, a rate a booking site links on its own side (only the count closes that).
     * `batches` names the writes to watch land (`zs.batches.wait`). A close is accepted while your
     * integration is paused or out of budget (`lane: true`): a hotel must never oversell.
     *
     * @example
     * const closed = await zs.availability.close({ roomTypeId: 412, dateFrom: "YYYY-MM-DD", dateTo: "YYYY-MM-DD" });
     * for (const gap of closed.notReached) console.log(gap.what, gap.reason, gap.message);
     */
    close: async (body: CloseRequest, options?: WriteOptions): Promise<CloseDone> => (await this.request("POST /availability/close", { body: realOnly("close", body), ...options })) as CloseDone,
    /** What `close` would do, and nothing is done: the same answer with `dryRun: true` and no batches. Spends the minute budgets like the close. */
    closeDryRun: async (body: CloseRequest, options?: ReadOptions): Promise<ClosePreview> =>
      previewOnly("POST /availability/close", (await this.request("POST /availability/close", { body: { ...body, dryRun: true }, ...options })) as ClosePreview),
    /**
     * Undo exactly what `close` did on these nights, and nothing else: the stop-sell is lifted on the plans
     * the close switched on (a plan that was stop-sold before stays stopped), and each night gets back the
     * count it held before. Pass `available` to put your own count on sale instead: only your software
     * knows how many rooms are free now. A night whose count changed after the close is left as it is, and
     * a night the close had not closed is skipped (`skippedNights`). A reopen opens inventory, so it waits
     * like any other write while your integration is paused.
     *
     * @example
     * const reopened = await zs.availability.reopen({ roomTypeId: 412, dateFrom: "YYYY-MM-DD", dateTo: "YYYY-MM-DD", available: 3 });
     */
    reopen: async (body: ReopenRequest, options?: WriteOptions): Promise<CloseDone> => (await this.request("POST /availability/reopen", { body: realOnly("reopen", body), ...options })) as CloseDone,
    /** What `reopen` would do, and nothing is done. */
    reopenDryRun: async (body: ReopenRequest, options?: ReadOptions): Promise<ClosePreview> =>
      previewOnly("POST /availability/reopen", (await this.request("POST /availability/reopen", { body: { ...body, dryRun: true }, ...options })) as ClosePreview),
  };

  readonly ariChanges = {
    /**
     * Which room counts, prices and stay rules changed since an instant: the safety net behind the
     * `ari.*.changed` webhooks, in their own shape, for when your server missed some. Read the nights it names
     * back with `availability.get`, `rates.get` and `restrictions.get`, and keep `until` as your next `since`.
     * `complete: false` means `since` is before the watch began on this hotel: read the whole year once. Scope ari:read.
     *
     * @example
     * const changes = await zs.forProperty(61).ariChanges.get({ since: lastUntil });
     * if (changes.rates) await refreshRates(changes.rates.from, changes.rates.to);
     */
    get: (query: { since: string }, options?: ReadOptions) => this.request("GET /ari/changes", { query, ...options }),
  };

  readonly content = {
    /**
     * The hotel's content for your booking pages: its description, address, location, photos, amenities and house
     * rules (from its published ZimmerStack website when it has one, `source: "WEBSITE"`, else from its record), each
     * room type's description, bed, size, photos and amenities, and each rate plan's meal plan and cancellation rules.
     * `version` changes only when something here changed; the `content.updated` webhook names the new one. Scope ari:read.
     *
     * @example
     * const content = await zs.forProperty(61).content.get();
     * if (content.version !== stored.version) await savePages(content);
     */
    get: (options?: ReadOptions) => this.request("GET /content", { ...options }),
  };

  readonly rates = {
    /** Nightly prices per rate plan, before any channel's modifier: `rate` (a decimal string in major units, with `currency` and `decimals`) beside `rateMinor` (hundredths of the major unit, in every currency). */
    get: (range?: { from?: string; to?: string }, options?: ReadOptions) => this.request("GET /rates", { query: range, ...options }),
    /**
     * Set nightly prices in MAJOR units over date ranges: a number or a decimal string with the
     * currency's own decimals (4500.5 or "4500.50"). `currency` may be left out: the hotel's own is
     * filled in. What could not be kept as sent is named in the answer's `rounded` list. Never a zero
     * price to stop selling: `restrictions.set` with stopSell closes one rate plan on a night, and
     * `availability.set` with 0 rooms closes the room type on every booking site. Each update names its
     * rate plan by ZimmerStack's id (`ratePlanId`) or by your own ref (`ratePlanRef`), one of the two.
     */
    set: async (updates: Array<Omit<RatesWrite["updates"][number], "currency"> & { currency?: string }>, options?: WriteOptions): Promise<WriteAccepted[]> => {
      if (updates.length === 0) return [];
      const currency = updates.every((u) => u.currency) ? "" : (await this.#cachedCatalog(options?.signal)).currency;
      return this.#writeAll("PUT /rates", updates.map((u) => ({ ...u, currency: u.currency ?? currency })), options);
    },
    /**
     * What `set` WOULD do with these prices, and nothing is written: a `WritePreview` per request, with what
     * would change, what is already held, what would be rounded and the notices (a plan no booking site
     * sells, an engine that will reprice). See `zs.availability.dryRun` for what it costs.
     */
    dryRun: async (updates: Array<Omit<RatesWrite["updates"][number], "currency"> & { currency?: string }>, options?: ReadOptions): Promise<WritePreview[]> => {
      if (updates.length === 0) return [];
      const currency = updates.every((u) => u.currency) ? "" : (await this.#cachedCatalog(options?.signal)).currency;
      return this.#previewAll("PUT /rates", updates.map((u) => ({ ...u, currency: u.currency ?? currency })), options);
    },
    /**
     * Send the hotel's prices to its channels again, unchanged, so nights already there pick the
     * current modifiers up. A hotel may ask a few times a day: make it a deliberate button, never
     * automatic. Watch `rates.dirtyCells` on `sync.get()` fall to 0.
     */
    resend: (options?: WriteOptions): Promise<RatesResendAccepted> => this.request("POST /rates/resend", options),
  };

  readonly restrictions = {
    /** The stay rules per rate plan per night; null = no rule set for that field. */
    get: (range?: { from?: string; to?: string }, options?: ReadOptions) => this.request("GET /restrictions", { query: range, ...options }),
    /** Set stay rules over date ranges: stopSell, closedToArrival, closedToDeparture, minStayArrival, minStayThrough, maxStay. Each update names its rate plan by `ratePlanId` or by your own ref, `ratePlanRef`. */
    set: (updates: RestrictionsWrite["updates"], options?: WriteOptions) => this.#writeAll("PUT /restrictions", updates, options),
    /**
     * What `set` WOULD do with these stay rules, and nothing is written. The notices are the point: a
     * stop-sell on one rate plan answers ROOM_STILL_ON_SALE when the room keeps selling through its other
     * plans. See `zs.availability.dryRun` for what it costs.
     *
     * @example
     * const [preview] = await zs.restrictions.dryRun([{ ratePlanId: 901, dateFrom: "YYYY-MM-DD", dateTo: "YYYY-MM-DD", stopSell: true }]);
     * for (const notice of noticesOf(preview)) console.log(notice.code, notice.message, notice.action);
     */
    dryRun: (updates: RestrictionsWrite["updates"], options?: ReadOptions): Promise<WritePreview[]> => this.#previewAll("PUT /restrictions", updates, options),
  };

  /* ── one night's whole story ── */

  readonly explain = {
    /**
     * Explain one night of one room type (optionally one of its rate plans), from ZimmerStack's record:
     * what your software last sent, what the record holds and who set it, what the channel manager was
     * last seen holding, every send still on file and how it ended, a held value in the channel manager's
     * own words, which connections sell each plan, the rules in force, the bookings that moved the count
     * (ids and times, never a guest), and `summary`: the same in plain sentences, for a person.
     *
     * What it cannot know: it reads the channel manager's copy as last seen, never a booking site's own
     * screen. `seenAt: null` means that night was never read back; `lastSent: null` means the write is older
     * than the ones whose values are kept (`searched` says how far it looked); `channels.known: false` means
     * the hotel's connections have not been read yet. Scope ari:read; it calls no channel, so ask freely.
     *
     * Name the room type by ZimmerStack's id (`roomTypeId`) or by your own ref (`roomTypeRef`), one of the
     * two; the rate plan, when you name one, by `ratePlanId` or by `ratePlanRef`.
     *
     * @example
     * const night = await zs.explain.night({ roomTypeId: 412, date: "YYYY-MM-DD" });
     * for (const sentence of night.summary) console.log(sentence);
     */
    night: (
      query: { date: string } & ({ roomTypeId: number; roomTypeRef?: never } | { roomTypeRef: string; roomTypeId?: never }) & ({ ratePlanId?: number; ratePlanRef?: never } | { ratePlanRef?: string; ratePlanId?: never }),
      options?: ReadOptions
    ): Promise<Explain> => this.request("GET /explain", { query, ...options }),
  };

  /* ── how new dates open ── */

  readonly newDates = {
    /**
     * How this hotel's new dates open. Each night one more date comes onto the hotel's calendar,
     * `opensDaysAhead` days ahead. `closed: false`: it opens for sale, with what `opensWith` says: the room
     * type's own number of rooms on a hotel that uses the channel manager alone (to open with another
     * number, change the room type's number of rooms), the rooms free on a hotel that runs the ZimmerStack
     * PMS. `closed: true`: it opens with 0 rooms on every room type, until a count is written for it.
     * Scope ari:read; from ZimmerStack's record, so ask freely.
     *
     * @example
     * const rule = await zs.newDates.get();
     * console.log(rule.closed ? "new dates open closed" : "new dates open for sale");
     */
    get: (options?: ReadOptions): Promise<NewDates> => this.request("GET /new-dates", options),
    /**
     * Switch how this hotel's new dates open: `true` makes every new date open closed, `false` makes it
     * open for sale. New dates only: no date already on the calendar is changed, either way. A date that
     * opened closed opens when you send its count (`zs.availability.set`); a count you send for a date
     * before it arrives is kept. To close dates already on sale use `zs.availability.close`. The hotel's own
     * people can switch this too: the last switch stands. `changed: false` means the hotel already held
     * this rule. Scope ari:write. A switch to closed is accepted while your updates are paused; a switch
     * back to for sale waits (429) like any other open.
     *
     * @example
     * const rule = await zs.newDates.set(true);
     * if (rule.changed) console.log("every new date now opens closed, from", rule.closedThrough);
     */
    set: (closed: boolean, options?: WriteOptions): Promise<NewDatesSwitched> => this.request("PUT /new-dates", { body: { closed }, ...options }),
    /**
     * Choose how far ahead this hotel's dates run, from the hotel's own `opensDaysAheadChoices`
     * (`zs.newDates.get()`). Any other number is 400 VALIDATION (`details.opensDaysAheadChoices` lists
     * them), and an empty list (a sandbox or test hotel, a hotel that is not live for your software yet)
     * is 409 PMS_NOT_AVAILABLE.
     *
     * A hotel whose room count the channel manager keeps chooses the length of its calendar: 500 days,
     * or 730 (two years). With 730 the calendar is lengthened at the next nightly run: dates 501 to 730
     * come onto it closed, at each rate plan's standing price, and stay closed until you send a count for
     * them (`zs.availability.set`). `opensDaysAheadPending` reads 730 until then; after it,
     * `opensDaysAhead` and the `horizonDays` of `zs.property.get()` read 730. Back to 500 closes every
     * date past day 500 at once, and a nightly run then shortens the calendar and drops the counts,
     * prices and stay rules written for those dates; it is refused with 409 BOOKINGS_PAST_THE_CALENDAR
     * while a booking holds a night past day 500 (`details.bookings`, `details.lastNight`).
     *
     * A hotel that runs the ZimmerStack PMS chooses how far ahead its dates open: 365 days, or 500. With
     * 500, the dates between a year and 500 days ahead are priced first, at each rate plan's standing
     * price, and open at the next nightly run (closed, where the hotel's new dates open closed);
     * `opensDaysAheadPending` reads 500 until then. With 365, the dates more than a year ahead that nobody
     * gave a count are closed again; bookings already taken there stay.
     *
     * The larger number is refused with 409 CATALOG_CONFLICT while a rate plan has no price of its own
     * (`details.ratePlanIds`), and with 409 ARI_NOT_AUTHORITATIVE when the call says the hotel is not
     * live yet (`beforeGoLive`): it puts more dates on the calendar, so it waits for go-live. The smaller
     * number only closes, and is never held by that. Scope ari:write.
     *
     * @example
     * const rule = await zs.newDates.get();
     * if (rule.opensDaysAheadChoices.includes(730) && rule.opensDaysAhead !== 730) {
     *   const asked = await zs.newDates.setDaysAhead(730);
     *   if (asked.opensDaysAheadPending === 730) console.log("two years from the next nightly run");
     * }
     */
    setDaysAhead: (opensDaysAhead: 365 | 500 | 730, options?: WriteOptions): Promise<NewDatesSwitched> =>
      this.request("PUT /new-dates", { body: { opensDaysAhead }, ...options }),
  };

  /* ── has it reached the channels? ── */

  readonly sync = {
    /** How far what you sent has travelled: cells still on their way, the last error, where the integration stands. */
    get: (options?: ReadOptions) => this.request("GET /sync", options),
  };

  readonly batches = {
    /** One write, by the `batchId` its answer carried. */
    get: (batchId: string, options?: ReadOptions) => this.request("GET /batches/{batchId}", { path: { batchId }, ...options }),
    /**
     * Wait for a write to reach the channels, asking no more often than every 15 seconds, for at most
     * five minutes. Returns the last status: if it is still "pending", say "still syncing" and let the
     * person look again later. Availability lands in seconds; a full calendar of prices takes minutes.
     */
    wait: async (batchId: string, options: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}): Promise<BatchStatus> => {
      const interval = Math.max(15_000, options.intervalMs ?? 15_000);
      const deadline = Date.now() + (options.timeoutMs ?? 5 * 60_000);
      for (;;) {
        const batch = await this.batches.get(batchId, { signal: options.signal });
        if (batch.status !== "pending" || Date.now() + interval > deadline) return batch;
        await sleep(interval, options.signal);
      }
    },
  };

  /* ── channels and what each is sent ── */

  readonly channels = {
    /**
     * The connected channels (Booking.com, MakeMyTrip, …), each with the price modifier it holds:
     * `[]` = prices go as they are; `null` = a rule set by hand that this API cannot express.
     */
    list: (options?: ReadOptions) => this.request("GET /channels", options),
    /**
     * Replace a channel's modifier with these steps (`[]` removes it). Needs the scope
     * channel-modifiers:write.
     *
     * ONE CALL MOVES EVERY PRICE ON THAT CHANNEL. Call it when a person saved the setting; never from
     * a loop, a timer or a test against a live key. The channel manager then sends that channel every
     * date again, so prices already on sale move within minutes; no `rates.resend` is needed.
     */
    setModifier: (channelId: string, steps: ModifierStep[], options?: WriteOptions): Promise<ModifierResult> =>
      this.request("PUT /channels/{channelId}/modifier", { path: { channelId }, body: { steps }, ...options }),
    /**
     * The room limits one channel holds. A room limit is for one channel and one room type. `at-most`:
     * the booking site is shown no more than `rooms` rooms at a time (after a booking it is shown the next
     * free room, if there is one; 0 closes the room type there). `hold-back`: it is shown the rooms free
     * less `rooms`. A limit holds from `from`, to `to` or with no end. `held: true` means the channel
     * manager was read holding exactly this limit. From ZimmerStack's record, so ask freely; `channels.list()`
     * carries the same list for every channel. Scope ari:read.
     *
     * @example
     * const { limits } = await zs.channels.limits(channelId);
     * for (const l of limits) console.log(l.roomTypeName, l.kind, l.rooms, l.held ? "held" : "not held yet");
     */
    limits: (channelId: string, options?: ReadOptions): Promise<ChannelLimits> => this.request("GET /channels/{channelId}/limits", { path: { channelId }, ...options }),
    /**
     * Set a channel's room limits. Needs the scope ari:write.
     *
     * YOU SEND THE CHANNEL'S WHOLE LIST. A limit you leave out is REMOVED, and `[]` removes them all, so
     * read the list first (`zs.channels.limits`) and send back what should stay. A limit is known by its
     * room type, its kind and its start date: one sent as it is held is kept, one sent with another number
     * or end is changed. So the same call twice changes nothing the second time (`changed: false`).
     * Leave `from` out and a new limit starts today on the hotel's clock.
     *
     * It changes what ONE booking site is shown: no room count of the hotel and no other channel moves.
     * Each limit is applied to the channel manager while the call runs and read back, so `held: true` in
     * the answer means it is in force. A list that only lowers what the site sees is taken while your
     * updates are paused; one that lets it see more waits (429) like any other open, and before go-live it
     * is refused whole (ARI_NOT_AUTHORITATIVE). Call it when a person saved the setting, never from a loop
     * or a timer.
     *
     * @example
     * // Booking.com is shown at most 1 Deluxe room at a time; every other limit of the channel stays.
     * const { limits } = await zs.channels.limits(channelId);
     * const others = limits.filter((l) => l.roomTypeId !== 412).map(({ roomTypeId, kind, rooms, from, to }) => ({ roomTypeId, kind, rooms, from, to }));
     * const saved = await zs.channels.setLimits(channelId, [...others, { roomTypeId: 412, kind: "at-most", rooms: 1 }]);
     * console.log(saved.applied, saved.limits.every((l) => l.held));
     */
    setLimits: (channelId: string, limits: ChannelLimitsWrite["limits"], options?: WriteOptions): Promise<ChannelLimitsSet> =>
      this.request("PUT /channels/{channelId}/limits", { path: { channelId }, body: { limits }, ...options }),
    /**
     * A full sync of ONE channel: the channel manager sends that channel everything it holds again, room
     * counts, prices and stay rules, for every date. Nothing of your own numbers is sent and none of them
     * changes. Use it when one channel shows something the channel manager does not hold. It is not
     * `rates.resend`, which sends YOUR prices to the channel manager again. Needs the scope ari:write.
     *
     * A channel takes one full sync an hour, whoever started the last one: one the hotel's owner started in
     * ZimmerStack counts too. Inside the hour this throws a ZimmerStackError with code RATE_LIMITED and scope
     * "full-sync-hour"; `retryAfterSeconds` says how long to wait. A paused channel is CHANNEL_PAUSED. On a
     * sandbox nothing is sent: `started` is false and `notice` says why. Make it a deliberate button, never
     * automatic and never on a timer.
     *
     * @example
     * const sync = await zs.channels.fullSync(channelId);
     * if (sync.started) console.log("Sent. The next full sync of this channel is taken at", sync.nextAt);
     */
    fullSync: (channelId: string, options?: WriteOptions): Promise<FullSyncResult> => this.request("POST /channels/{channelId}/full-sync", { path: { channelId }, ...options }),
    /**
     * The same full sync on EVERY channel of the hotel, one after another. The answer has one line for each
     * channel: `started: true`, or a `code` that says why not (RATE_LIMITED with `retryAt` when that channel
     * had one within the last hour, CHANNEL_PAUSED, CHANNEL_NOT_FOUND, CHANNEL_MANAGER_ERROR). One channel
     * that cannot go never stops the others, and none of this throws: read `channels`. `started` counts the
     * ones that began. On a sandbox nothing is sent: `channels` is empty and `notice` says why.
     *
     * @example
     * const sync = await zs.channels.fullSyncAll();
     * for (const line of sync.channels) if (!line.started) console.log(line.channelId, line.code, line.retryAt ?? "");
     */
    fullSyncAll: (options?: WriteOptions): Promise<PropertyFullSyncResult> => this.request("POST /full-sync", options),
  };

  /* ── bookings from your own booking engine ── */

  readonly bookings = {
    /** Bookings this integration created, newest first. */
    list: (query?: Op<"GET /bookings">["query"], options?: ReadOptions) => this.request("GET /bookings", { query, ...options }),
    /**
     * Create a booking in the hotel's PMS. Always send `externalReference` (your own reservation id):
     * the same value returns the same booking, which makes every retry safe.
     */
    create: (body: BookingCreate | LiveSearchBookingCreate, options?: WriteOptions): Promise<Booking> => this.request("POST /bookings", { body, ...options }),
    get: (bookingId: number, options?: ReadOptions) => this.request("GET /bookings/{bookingId}", { path: { bookingId }, ...options }),
    /** Cancel a booking this integration created; its nights open again on the channels. */
    cancel: (bookingId: number, body: BookingCancel = {}, options?: WriteOptions) => this.request("POST /bookings/{bookingId}/cancel", { path: { bookingId }, body, ...options }),
    /**
     * Change a booking you made: its dates, rooms, party, guest or price, all at once. Send its NEW STATE: every room it
     * should have now (a room with its `bookingRoomId` is changed, one without is added, a room left out is
     * cancelled). `expectedVersion` is the `version` you last read: if the hotel changed the booking since, this throws
     * 409 `BOOKING_CHANGED` with the booking as it is now in `details.booking`, and nothing is changed. Scope bookings:write.
     *
     * @example
     * const booking = await zs.bookings.get(48213);
     * await zs.bookings.modify(48213, { ...newStay, expectedVersion: booking.version });
     */
    modify: (bookingId: number, body: BookingModify | LiveSearchBookingModify, options?: WriteOptions): Promise<Booking> => this.request("POST /bookings/{bookingId}/modify", { path: { bookingId }, body, ...options }),
    /**
     * Record money you took after the booking: a deposit or the balance, at most its `balanceDue`. Never a refund.
     * `reference` is your gateway's id: the same reference again on this booking is the same payment (written once).
     * Scope bookings:payments.
     *
     * @example
     * await zs.bookings.pay(booking.bookingId, { amount: "2000.00", method: "ONLINE", reference: "pay_Q8xY2bL0" });
     */
    pay: (bookingId: number, body: BookingLaterPayment, options?: WriteOptions): Promise<Booking> => this.request("POST /bookings/{bookingId}/payments", { path: { bookingId }, body, ...options }),
  };

  /* ── bookings the OTAs sent ── */

  readonly channelBookings = {
    /** OTA bookings the channel manager delivered, in the webhook's shape. Follow `nextCursor`, or use `all`. */
    list: (query?: Op<"GET /channel-bookings">["query"], options?: ReadOptions) => this.request("GET /channel-bookings", { query, ...options }),
    get: (bookingId: number, options?: ReadOptions) => this.request("GET /channel-bookings/{bookingId}", { path: { bookingId }, ...options }),
    /**
     * Every OTA booking changed since `since`, page by page, for reconciling what your webhook missed.
     *
     * @example
     * for await (const booking of zs.channelBookings.all({ since: lastSeen })) save(booking);
     */
    all: (query?: Omit<NonNullable<Op<"GET /channel-bookings">["query"]>, "cursor">, options?: ReadOptions): AsyncGenerator<ChannelBooking, void, undefined> =>
      this.#allPages((cursor) => this.channelBookings.list({ limit: 100, ...query, cursor }, options)),
    /**
     * The guest of an OTA's booking did not arrive. For a hotel run by your software, from the arrival day
     * on the hotel's own clock, while the booking is UPCOMING. Scopes `ari:write` and
     * `channel-bookings:read`, both.
     *
     * The stay decides what a no-show is, by the rules of the hotel's own screens, and `noShow` says which:
     * - Booking.com, inside 48 hours of the start of the arrival day: Booking.com is told with the no-show
     *   fee waived, so it bills no commission (`outcome: "REPORTED"`). The booking stays UPCOMING until
     *   Booking.com cancels it, usually within minutes; `channel.booking.cancelled` then arrives as for any
     *   cancellation. Unreported, Booking.com bills its commission on a guest who never came.
     * - Where the booking site collected the guest's money, the default keeps it and tells nobody
     *   (`outcome: "CLOSED"`, `how: "FEE_KEPT"`). Pass `waiveFees: true` to tell Booking.com and waive it.
     * - Anything else (Booking.com after its 48 hours, or a booking site that takes no report) is recorded in
     *   ZimmerStack only (`outcome: "CLOSED"`): the stay and its rooms go NOSHOW, what was paid stays, the
     *   nights go back on sale on every channel and no event follows. Free the room in your own calendar and
     *   do not add it a second time.
     *
     * A no-show already reported or recorded answers `replay: true` and does nothing again. Before the
     * arrival day it is refused (NO_SHOW_NOT_AVAILABLE, `details.reason: "TOO_EARLY"`); that refusal is kept
     * under its idempotency key like every 4xx, so on the arrival day send a new call, not a retry of the old.
     *
     * @example
     * const { noShow } = await zs.channelBookings.noShow(bookingId, { reason: "No arrival by midnight" });
     * if (noShow.outcome === "CLOSED") freeTheRoomInMyCalendar(bookingId);
     */
    noShow: (bookingId: number, body: ChannelBookingNoShow = {}, options?: WriteOptions): Promise<ChannelBookingNoShowResult> =>
      this.request("POST /channel-bookings/{bookingId}/no-show", { path: { bookingId }, body, ...options }),
  };

  /* ── bookings guests made on the hotel's own website (our booking engine) ── */

  readonly directBookings = {
    /**
     * Website bookings, in the webhook's shape (`direct.booking.*`), cancellations and no-shows included. Scope
     * `direct-bookings:read`. Follow `nextCursor`, or use `all`.
     */
    list: (query?: Op<"GET /direct-bookings">["query"], options?: ReadOptions) => this.request("GET /direct-bookings", { query, ...options }),
    get: (bookingId: number, options?: ReadOptions) => this.request("GET /direct-bookings/{bookingId}", { path: { bookingId }, ...options }),
    /**
     * Every website booking changed since `since`, page by page. A PMS that pushes room counts reads this
     * before a full push, so the sold rooms are in its own calendar first.
     *
     * @example
     * for await (const booking of zs.directBookings.all({ since: lastSeen })) applyToMyCalendar(booking);
     */
    all: (query?: Omit<NonNullable<Op<"GET /direct-bookings">["query"]>, "cursor">, options?: ReadOptions): AsyncGenerator<ChannelBooking, void, undefined> =>
      this.#allPages((cursor) => this.directBookings.list({ limit: 100, ...query, cursor }, options)),
    /**
     * Cancel a whole website booking that is still UPCOMING, and say what the guest gets back. Scope
     * `direct-bookings:cancel`, granted on its own and never by default.
     *
     * `refund`: `"policy"` (the default) is what the booking's own cancellation policy gives back now, as
     * if the guest cancelled on the booking page; `"full"` is everything the guest paid online (the hotel
     * is at fault: an overbooking); `"none"` moves no money (the hotel settles it another way). The refund
     * goes back to the guest's online payment and never exceeds it. The answer's `refund` says how much
     * and where it stands (NONE, PENDING, PROCESSED, MANUAL).
     *
     * IT MOVES A GUEST'S MONEY. Call it from a person's own cancel button, with the refund they chose;
     * never from a loop, a sync job or a test against a live key. A booking already cancelled answers
     * `replay: true` and moves no money; checked in, checked out or a no-show is BOOKING_NOT_CANCELLABLE.
     * Your own cancel comes back as `direct.booking.cancelled` ("Cancelled by the hotel"): treat it as
     * already applied. The call carries an idempotency key (yours, or one the client makes) and a retry
     * after a network failure reuses it, so a cancel never lands twice; pass your own `idempotencyKey`
     * when a retry may come from another process.
     *
     * @example
     * const { refund } = await zs.directBookings.cancel(bookingId, { refund: "full", reason: "Overbooked" });
     */
    cancel: (bookingId: number, body: DirectBookingCancel = {}, options?: WriteOptions): Promise<DirectBookingCancelResult> =>
      this.request("POST /direct-bookings/{bookingId}/cancel", { path: { bookingId }, body, ...options }),
    /**
     * The guest of a website booking did not arrive: exactly what the hotel's desk does. From the arrival
     * day on the hotel's own clock, while the booking is UPCOMING. Scopes `ari:write` and
     * `direct-bookings:read`, both.
     *
     * The booking is not cancelled (`status` stays CONFIRMED): the stay and each room go NOSHOW, what the
     * guest paid online stays on the booking and no money moves, and the nights go back on sale on every
     * channel. Your own no-show comes back as `direct.booking.modified`: treat it as already applied, and
     * do not add the room a second time. An undo is the hotel's, in ZimmerStack. A booking that is already a
     * no-show answers `replay: true`.
     *
     * @example
     * await zs.directBookings.noShow(bookingId, { reason: "No arrival by midnight" });
     */
    noShow: (bookingId: number, body: DirectBookingNoShow = {}, options?: WriteOptions): Promise<DirectBookingNoShowResult> =>
      this.request("POST /direct-bookings/{bookingId}/no-show", { path: { bookingId }, body, ...options }),
  };

  /* ── our own two doors for sellers outside the channel manager: a booking site, and a Rate Shopping partner ── */

  /**
   * A booking site's four calls to ZimmerStack (the programme "Open Channels"), with its COMPANY key of
   * that programme. Every call speaks in the site's own codes: the hotel's code at the site (`hotelCode`), its
   * room and rate codes, its own reservation number. No hotel is named with `forProperty`: a hotel is reached
   * only once its own person connected the site and typed that code. The three calls ZimmerStack makes to the
   * site's own address are checked with `verifySiteCall`.
   */
  readonly site = {
    /**
     * Send a booking, its change or its cancellation: one message shape for a booking's whole life, under your
     * own `reservationNumber`. `status: "new"` writes the booking into the hotel's PMS under your name, and a
     * night that has just sold out is still taken (`oversold: true`). `"changed"` is the reservation as it
     * now stands; once the guest has arrived it waits for the hotel's desk (`outcome: "HELD"`, nothing
     * changed). `"cancelled"` needs only `hotelCode` and `reservationNumber`, and is never refused for a budget.
     * The guest pays at the hotel: no field takes a card or a payment.
     *
     * SENDING THE SAME MESSAGE AGAIN IS SAFE: one we already took answers `outcome: "REPEAT"` and changes
     * nothing. The route keeps no idempotency key, so the client itself sends a message again only after a 429
     * (it was refused before anything ran). After a network failure or a 5xx it hands the error back with
     * `retryable: true`: send the SAME message again, unchanged. Messages for one hotel go one after another,
     * in the order you sent them, so a cancellation never overtakes the booking it cancels.
     *
     * @example
     * const held = await zs.site.sendBooking({ hotelCode: "SF-LANTERN", reservationNumber: "SF-884213", status: "cancelled" });
     * held.outcome; // "APPLIED", or "REPEAT" when we already had it
     */
    sendBooking: async (message: SiteBookingMessage, options?: DoorOptions): Promise<SiteBooking> => {
      try {
        return await this.request("POST /site/bookings", { body: message, ...options });
      } catch (err) {
        // The one write whose outcome can be unknown and which is still safe to send again: say so, in place
        // of the client's general "read the current state first". The client itself does not send it again.
        if (!(err instanceof ZimmerStackError) || err.status !== 0 || (err.code !== "NETWORK_ERROR" && err.code !== "TIMEOUT")) throw err;
        throw new ZimmerStackError({
          status: 0,
          code: err.code,
          message: "POST /site/bookings could not reach ZimmerStack, so it is not known whether the message was taken. Send the same message again, unchanged: one we already took answers outcome REPEAT and changes nothing.",
          operation: err.operation,
          retryable: true,
          cause: err.cause,
        });
      }
    },
    /** What ZimmerStack holds for one of your reservations, in your own codes, with its `version`. It still answers for a hotel that disconnected you. */
    readBooking: (hotelCode: string, reservationNumber: string, options?: DoorOptions): Promise<SiteBooking> =>
      this.request("GET /site/bookings/{reservationNumber}", { path: { reservationNumber }, query: { hotelCode }, ...options }),
    /**
     * Would this stay be bookable now? Advice from ZimmerStack's record at this moment: for each room and rate,
     * whether a room is free on every night and the stay rules allow it, and the first reason when not. Nothing
     * is held and no price is checked. A booking you then send is still taken when a night is full or a stay
     * rule says no; it is refused when a rate is not matched or the party is too large for the room. Never in
     * place of taking the changes ZimmerStack sends you.
     */
    bookable: (stay: SiteBookable, options?: DoorOptions): Promise<SiteBookableAnswer> => this.request("POST /site/bookable", { body: stay, ...options }),
    /**
     * Ask for a hotel's whole calendar again, for a copy you lost or doubt. The answer only says the ask is on
     * record: the calendar itself is sent to your address as `changes` calls, the first with `full: true`. One
     * an hour for one hotel. Call it when a person decided to, or after you lost data; never on a timer: what
     * changes is sent as it changes.
     */
    fullSend: (hotelCode: string, options?: DoorOptions): Promise<SiteFullSendAccepted> => this.request("POST /site/full-send", { body: { hotelCode }, ...options }),
  };

  /**
   * The three reads of a partner in the programme "Rate Shopping", with its COMPANY key of that programme:
   * ask at the moment a traveller searches, and keep no price or room count beyond that search. A
   * hotel is named by its id, never with `forProperty`. The hotel's content and the booking itself are the
   * API's own routes for one hotel: `zs.forProperty(propertyId).content.get()` and
   * `zs.forProperty(propertyId).bookings.create(body)`, then `.bookings.modify` and `.bookings.cancel`.
   */
  readonly search = {
    /**
     * The hotels that switched you on and are ready to sell, with the version of each one's content. With
     * `checkIn` and `checkOut`, each also says whether anything can be booked for that stay and its cheapest
     * offer. Follow `next` with `after` for the next page.
     *
     * @example
     * const { hotels } = await zs.search.hotels({ checkIn: "YYYY-MM-DD", checkOut: "YYYY-MM-DD", adults: 2, city: "Panaji" });
     */
    hotels: (query?: Op<"GET /search/hotels">["query"], options?: DoorOptions): Promise<SearchHotels> => this.request("GET /search/hotels", { query, ...options }),
    /**
     * Price a stay at one hotel: every room type and rate plan that fits the party and the stay rules, cheapest
     * first, with each night's price, the total for one room (tax inside), the rooms free, the meal plan and
     * the cancellation rules. Read at this moment and held nowhere: book at the `total` it gives.
     *
     * @example
     * const { offers } = await zs.search.rooms(61, { checkIn: "YYYY-MM-DD", checkOut: "YYYY-MM-DD", adults: 2 });
     */
    rooms: (propertyId: number, stay: NonNullable<Op<"GET /search/hotels/{propertyId}/rooms">["query"]>, options?: DoorOptions): Promise<SearchRooms> =>
      this.request("GET /search/hotels/{propertyId}/rooms", { path: { propertyId }, query: stay, ...options }),
    /** The nights a traveller cannot pick at one hotel, for a calendar: no room free, not sold, closed to arrival or departure, and the minimum stays. From today, 90 nights unless `to` says otherwise. */
    closedDates: (propertyId: number, range?: Op<"GET /search/hotels/{propertyId}/closed-dates">["query"], options?: DoorOptions): Promise<SearchClosedDates> =>
      this.request("GET /search/hotels/{propertyId}/closed-dates", { path: { propertyId }, query: range, ...options }),
  };

  /** Follow a booking list's `nextCursor` to its last page. */
  #allPages(read: (cursor: string | undefined) => Promise<{ items: ChannelBooking[]; nextCursor?: string | null }>): AsyncGenerator<ChannelBooking, void, undefined> {
    return this.#pages(read);
  }

  /** Follow any list's `nextCursor` to its last page. A list that says `more: false` is at its end, whatever cursor it hands back. */
  async *#pages<T>(read: (cursor: string | undefined) => Promise<{ items: T[]; more?: boolean; nextCursor?: string | null }>): AsyncGenerator<T, void, undefined> {
    let cursor: string | undefined;
    do {
      const page = await read(cursor);
      yield* page.items;
      cursor = page.more === false ? undefined : (page.nextCursor ?? undefined);
    } while (cursor);
  }

  /* ── the sandbox (zsk_test_ keys only) ── */

  readonly sandbox = {
    bookings: {
      list: (options?: ReadOptions) => this.request("GET /sandbox/bookings", options),
      /**
       * Pretend an OTA booked: the booking, the availability moved down, and the real webhook to your endpoint.
       * With `otaName: "Website"` it pretends a guest booked on the hotel's own website instead, and the webhook
       * is `direct.booking.created`.
       */
      create: (body: SandboxBookingCreate, options?: WriteOptions) => this.request("POST /sandbox/bookings", { body, ...options }),
      cancel: (bookingId: number, options?: WriteOptions) => this.request("POST /sandbox/bookings/{bookingId}/cancel", { path: { bookingId }, ...options }),
      modify: (bookingId: number, body: SandboxBookingModify, options?: WriteOptions) => this.request("POST /sandbox/bookings/{bookingId}/modify", { path: { bookingId }, body, ...options }),
      /**
       * Pretend the hotel recorded that a WEBSITE booking's guest did not arrive (one made with
       * `otaName: "Website"`): the stay and its rooms go NOSHOW, the nights come back on the sandbox's
       * availability, and your endpoint receives the real `direct.booking.modified`. `{ undo: true }` takes
       * it back. The booking is not cancelled.
       */
      noShow: (bookingId: number, body: SandboxNoShow = {}, options?: WriteOptions): Promise<SandboxBooking> =>
        this.request("POST /sandbox/bookings/{bookingId}/no-show", { path: { bookingId }, body, ...options }),
    },
    syncEvents: {
      /**
       * Pretend a channel problem, or its end: the real `channel.sync.alert` or `channel.sync.recovered`
       * to your endpoint, and a line in the event log. `event` says which problem (rate_error when left
       * out); the problem sits on one of the sandbox's pretend channels and `zs.channels.list()` shows it
       * until a recovered clears it.
       *
       * @example
       * await zs.sandbox.syncEvents.create({ type: "channel.sync.alert", event: "disconnect_channel" });
       * await zs.sandbox.syncEvents.create({ type: "channel.sync.recovered" });
       */
      create: (body: SandboxSyncEvent, options?: WriteOptions): Promise<SandboxSyncEventView> => this.request("POST /sandbox/sync-events", { body, ...options }),
    },
    faults: {
      /** The fault in force on this sandbox's pretend channel; `active: false` when there is none. */
      get: (options?: ReadOptions): Promise<SandboxFaultView> => this.request("GET /sandbox/faults", options),
      /**
       * Make the sandbox's pretend channel misbehave, to watch your software meet a bad day: `refuse` (the
       * next `values` nights of prices or stay rules are refused, with your `message` as the channel
       * manager's words), `throttle` ("too many requests" for `minutes`) or `outage` (no answer for
       * `minutes`). One fault at a time: a new one replaces it. Prices and stay rules only: room counts land
       * as before. The answer's `watch` says what to do next and what you should then see, step by step.
       *
       * @example
       * const fault = await zs.sandbox.faults.set({ kind: "refuse", values: 2, message: "Rate is below the channel's minimum" });
       * for (const step of fault.watch) console.log(step);
       */
      set: (body: SandboxFault, options?: WriteOptions): Promise<SandboxFaultView> => this.request("POST /sandbox/faults", { body, ...options }),
      /** End the fault: the pretend channel answers normally from the next push. Values already held stay held until a different value is sent. */
      clear: (options?: ReadOptions): Promise<SandboxFaultView> => this.request("DELETE /sandbox/faults", options),
    },
    /**
     * Certification, for a partner of "Open Channels" or "Rate Shopping", with that programme's TEST
     * company key only (any other key is refused by the API). It is the partner portal's Certification page by
     * API: judged from ZimmerStack's own record of your test hotel, with no form and no meeting.
     */
    certification: {
      /**
       * Where your certification stands, judged now: every check of your programme (`WAITING`, `PASSED` or
       * `FAILED`, with what we saw), and the test buttons you can press. When every check has passed, the run
       * is your certificate (`certified: true`).
       *
       * @example
       * const { checks } = await zs.sandbox.certification.get();
       * for (const check of checks) if (check.state !== "PASSED") console.log(check.id, check.state, check.saw);
       */
      get: (options?: DoorOptions): Promise<Certification> => this.request("GET /sandbox/certification", options),
      /**
       * Press one test button by its id (`buttons[].id` of `get()`). For a booking site, ZimmerStack sends a
       * real, signed `changes` call to the address you REGISTERED for your test hotel: no call can name an
       * address or a hotel. For a Rate Shopping partner the one button closes a night on your test hotel, so your
       * next search must not offer it. `ok: false` is an answer, not an error: `said` tells what happened. A
       * button pressed twice is two presses, so the client never sends it again by itself.
       *
       * @example
       * const pressed = await zs.sandbox.certification.press("price");
       * if (!pressed.ok) console.log(pressed.said);
       */
      press: (event: string, options?: DoorOptions): Promise<CertificationEventResult> => this.request("POST /sandbox/certification/events", { body: { event }, ...options }),
    },
  };

  /* ── the rate grid ── */

  readonly grid = {
    /**
     * The whole grid for a window, ready for a screen: rows are room types with their rate plans,
     * columns are nights. Three reads (four the first time). A window may span 500 days; a screen
     * needs 14 to 60.
     */
    load: async (from: string, to: string, options?: ReadOptions): Promise<Grid> => {
      const query = { from, to };
      const [catalog, availability, rates, restrictions] = await Promise.all([
        this.#cachedCatalog(options?.signal),
        this.availability.get(query, options),
        this.rates.get(query, options),
        this.restrictions.get(query, options),
      ]);
      return buildGrid({ from, to, catalog, availability, rates, restrictions });
    },
    /**
     * Save what a person changed: single nights in, the fewest ranges out, one request per resource,
     * one after another. Each answer carries a `batchId`: the values are in ZimmerStack's record and
     * on their way to the channels.
     */
    save: async (edits: GridEdits, options?: { signal?: AbortSignal; beforeGoLive?: boolean }): Promise<WriteAccepted[]> => {
      const accepted: WriteAccepted[] = [];
      if (edits.availability?.length) {
        const ranges = toRanges(edits.availability.map((e) => ({ id: e.roomTypeId, date: e.date, value: e.available })));
        accepted.push(...(await this.availability.set(ranges.map((r) => ({ roomTypeId: r.id, dateFrom: r.dateFrom, dateTo: r.dateTo, available: r.value })), options)));
      }
      if (edits.rates?.length) {
        const ranges = toRanges(edits.rates.map((e) => ({ id: e.ratePlanId, date: e.date, value: e.rate })));
        accepted.push(...(await this.rates.set(ranges.map((r) => ({ ratePlanId: r.id, dateFrom: r.dateFrom, dateTo: r.dateTo, rate: r.value })), options)));
      }
      if (edits.restrictions?.length) {
        const ranges = toRanges(edits.restrictions.map(({ ratePlanId, date, ...rules }) => ({ id: ratePlanId, date, value: rules })));
        accepted.push(...(await this.restrictions.set(ranges.map((r) => ({ ratePlanId: r.id, dateFrom: r.dateFrom, dateTo: r.dateTo, ...r.value })), options)));
      }
      return accepted;
    },
  };
}
