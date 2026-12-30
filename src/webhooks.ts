import type { Booking, ChannelBooking, ChannelConnectEvent, ChannelDriftEvent, ChannelSyncEvent, DataState, Status, SupportTicket } from "./generated.ts";

/**
 * Verifying a webhook ZimmerStack sent you (Standard Webhooks: the `webhook-id`, `webhook-timestamp` and
 * `webhook-signature` headers). Uses Web Crypto, so it runs on Node and on edge runtimes alike.
 */

/** An OTA booking arrived, changed or was cancelled (through the channel manager). */
export const OTA_BOOKING_EVENT_TYPES = ["channel.booking.created", "channel.booking.modified", "channel.booking.cancelled"] as const;
/**
 * A booking on the hotel's own website through ZimmerStack's booking engine: the guest booked, the hotel
 * recorded that the guest did not arrive (or undid that), or the booking was cancelled. The same booking
 * object as the OTA events, in a family of its own: an endpoint receives each of these only when it lists
 * that type.
 *
 * `direct.booking.modified` (from 0.6.0; the API sends it since 21 Nov 2026) is a no-show and its undo.
 * The booking is not cancelled: `status` stays CONFIRMED and the payment is untouched. Read
 * `data.booking.stayStatus`: NOSHOW means the nights are on sale again (free the room), UPCOMING again
 * means the no-show was undone (hold the room). Nothing else sends it yet.
 */
export const WEBSITE_BOOKING_EVENT_TYPES = ["direct.booking.created", "direct.booking.modified", "direct.booking.cancelled"] as const;
/** Every event whose `data.booking` is a booking, of either family. */
export const BOOKING_EVENT_TYPES = [...OTA_BOOKING_EVENT_TYPES, ...WEBSITE_BOOKING_EVENT_TYPES] as const;

export type OtaBookingEventType = (typeof OTA_BOOKING_EVENT_TYPES)[number];
export type WebsiteBookingEventType = (typeof WEBSITE_BOOKING_EVENT_TYPES)[number];
export type BookingEventType = (typeof BOOKING_EVENT_TYPES)[number];
/**
 * A channel problem and its end: a refused value, a disconnect, room counts or prices that stopped going
 * out, a setting changed (`data.sync.event` says which), then `recovered` when it is over.
 */
export const SYNC_EVENT_TYPES = ["channel.sync.alert", "channel.sync.recovered"] as const;
/**
 * The nightly read of the channel manager found it holding something other than what you sent
 * (`detected`: the nights, and which were sent again), then found them agreeing again (`healed`).
 * A family of its own: an endpoint receives it only when it lists the type.
 */
export const DRIFT_EVENT_TYPES = ["channel.drift.detected", "channel.drift.healed"] as const;
/**
 * What became of a one-time connect link (`zs.connectLinks.create`): the connection it carries started selling,
 * from the hosted page or any other screen (`completed`), the link ran out first (`expired`), or its page stopped
 * on something the hotel's person cannot get past there (`stuck`, since 16 Dec 2026: the link stays open and you
 * finish from your side). A family of its own: an endpoint receives it only when it lists the type. It names its
 * hotel, so it is in the hotel's event log with a sequence.
 */
export const CONNECT_EVENT_TYPES = ["channel.connect.completed", "channel.connect.expired", "channel.connect.stuck"] as const;
/**
 * ZimmerStack's staff recorded an incident that touches one of your hotels, said where it stands, or
 * ended it. Sent ONCE PER ENDPOINT, not once per hotel: `data.incident.properties` names your hotels it
 * touches. It carries no top-level `property` and no `sequence`, is not in the event log, and Recover
 * since does not replay it: `zs.status.get()` is the read. Only for an endpoint that lists the types.
 */
export const INCIDENT_EVENT_TYPES = ["platform.incident.opened", "platform.incident.updated", "platform.incident.resolved"] as const;
/**
 * ZimmerStack answered one of your support tickets (`replied`, with the message) or closed it. Sent to
 * your COMPANY endpoints of the ticket's mode that list the type. No top-level `property`, no `sequence`,
 * not in the event log: `zs.supportTickets.get(id)` is the read.
 */
export const SUPPORT_TICKET_EVENT_TYPES = ["support.ticket.replied", "support.ticket.closed"] as const;
/**
 * A hotel came into your company key's reach (`added`: you enrolled it, its owner allowed you, or our support let
 * you in) or left it (`removed`: its owner took the access back, or its service ended). Start or stop syncing it.
 * Sent to your LIVE company endpoints that list the type. No top-level `property` (the hotel is in `data.property`),
 * no `sequence`, not in the event log: `zs.properties.list()` is the read.
 */
export const PROPERTY_EVENT_TYPES = ["property.added", "property.removed"] as const;
/**
 * The data of a hotel you had added was erased (from 1.3.0): the hold after its removal ended, or somebody who may ask
 * had it erased sooner. Sent for a hotel that ran on our channel manager alone and that you still had when its service
 * ended. It comes long after `property.removed`, and there is nothing left to stop or to read: it is for your own
 * records. `data.property` names the hotel, the client it was under and its deletion record, which you open in the
 * partner portal, or ask us for where the portal does not show it. Sent to your LIVE company endpoints that list the
 * type. No top-level `property`, no `sequence`, not in the event log: `zs.properties.delete(id, { confirm })` sent
 * again answers the same `dataState`.
 */
export const PROPERTY_DATA_EVENT_TYPES = ["property.data.erased"] as const;
/**
 * A hotel's room counts (`availability`), prices (`rates`) or stay rules (`restrictions`) changed, whatever changed
 * them. A NOTICE, never the values: `data.ari.changes` names the room types or rate plans and the nights, and you
 * read them back with `zs.forProperty(id).availability.get`, `.rates.get` or `.restrictions.get`. At most one per hotel and kind
 * a minute. It names its hotel, so it has a `sequence` and is in the event log.
 */
export const ARI_CHANGE_EVENT_TYPES = ["ari.availability.changed", "ari.rates.changed", "ari.restrictions.changed"] as const;
/**
 * The hotel's content changed (`content.updated`): its description, photos, amenities, a room type's or a rate
 * plan's words. `data.content.version` is the new version; read it all back with `zs.content.get`. Told within
 * about fifteen minutes of the change, with the hotel's `sequence`, in the event log with scope ari:read.
 */
export const CONTENT_EVENT_TYPES = ["content.updated"] as const;
/**
 * The hotel changed a booking you made with `zs.bookings.create`: cancelled it, checked the guest in, marked a no-show,
 * or changed anything else (dates, rooms, guest, price, a payment at the desk: `modified`). Never your own change
 * through the API. `data.booking` is the booking as `zs.bookings.get` reads it, with its `version`. Sent only to you
 * (your company endpoints, or the hotel's endpoints for a hotel's own key). It names its hotel but has no `sequence`
 * and is not in the event log: `zs.bookings.get(id)` is the read.
 */
export const API_BOOKING_EVENT_TYPES = ["api.booking.modified", "api.booking.cancelled", "api.booking.checked_in", "api.booking.no_show"] as const;
export type SyncEventType = (typeof SYNC_EVENT_TYPES)[number];
export type DriftEventType = (typeof DRIFT_EVENT_TYPES)[number];
export type ConnectEventType = (typeof CONNECT_EVENT_TYPES)[number];
export type IncidentEventType = (typeof INCIDENT_EVENT_TYPES)[number];
export type SupportTicketEventType = (typeof SUPPORT_TICKET_EVENT_TYPES)[number];
export type PropertyEventType = (typeof PROPERTY_EVENT_TYPES)[number];
export type PropertyDataEventType = (typeof PROPERTY_DATA_EVENT_TYPES)[number];
export type AriChangeEventType = (typeof ARI_CHANGE_EVENT_TYPES)[number];
export type ContentEventType = (typeof CONTENT_EVENT_TYPES)[number];
export type ApiBookingEventType = (typeof API_BOOKING_EVENT_TYPES)[number];
/** Every type an endpoint can receive. A newer API may add more: `WebhookEvent.type` stays a string. */
export type WebhookEventType = BookingEventType | SyncEventType | DriftEventType | ConnectEventType | IncidentEventType | SupportTicketEventType | PropertyEventType | PropertyDataEventType | AriChangeEventType | ContentEventType | ApiBookingEventType | "zimmerstack.ping";

/** What every delivery carries. Deliveries are at-least-once: dedupe on `id`, order on `occurredAt`. */
export interface WebhookEvent {
  /** "evt_<uuid>", the same on every retry and on every endpoint. */
  id: string;
  /**
   * channel.booking.created · channel.booking.modified · channel.booking.cancelled (an OTA booking) ·
   * direct.booking.created · direct.booking.modified · direct.booking.cancelled (a booking on the hotel's own website) ·
   * channel.sync.* · channel.drift.* · channel.connect.* · ari.*.changed · platform.incident.* · support.ticket.* · property.* ·
   * zimmerstack.ping. Narrow it with `isOtaBookingEvent`, `isWebsiteBookingEvent`, `isSyncEvent`, `isDriftEvent`,
   * `isConnectEvent`, `isAriChangeEvent`, `isIncidentEvent`, `isSupportTicketEvent`, `isPropertyEvent` and
   * `isPropertyDataEvent`.
   */
  type: string;
  apiVersion: string;
  occurredAt: string;
  /** "test" for events from a sandbox or the "send test" button. */
  mode: "live" | "test";
  /**
   * The event's place in its hotel's ordered log: one higher than the hotel's last event, across every
   * type. When it is not the one after the last you applied, read what you missed with
   * `zs.events.all({ after })`. Absent on a Test button's sample and on events from before 22 Nov 2026.
   */
  sequence?: number;
  /**
   * The hotel the event is about. NOT THERE on `platform.incident.*`, `support.ticket.*` and `property.*`: those
   * are about your account, not one hotel's log. If your endpoint lists them, check `isIncidentEvent`,
   * `isSupportTicketEvent`, `isPropertyEvent` and `isPropertyDataEvent` before you read it.
   */
  property: { id: number; name: string; currency: string; timezone: string; [key: string]: unknown };
  data: { booking?: ChannelBooking; [key: string]: unknown };
  /** Dotted paths that changed, on a modification ("stay.checkOut"; on a website booking's no-show, "stayStatus" and "rooms[0].status"). */
  changes?: string[] | null;
  /** What those fields held before, on a modification. A website booking's carries `stayStatus` too. */
  previous?: Record<string, unknown> | null;
  truncated?: boolean;
}

/** An event whose `data.booking` is there: of either booking family. */
export type BookingEvent = WebhookEvent & { type: BookingEventType; data: { booking: ChannelBooking; [key: string]: unknown } };
/**
 * A booking a guest made on the hotel's own website. `finance` is always null; `changes` and `previous`
 * are set on `direct.booking.modified` (a no-show, or its undo) and null on the other two.
 */
export type WebsiteBookingEvent = BookingEvent & { type: WebsiteBookingEventType };
/** A booking an OTA sent. */
export type OtaBookingEvent = BookingEvent & { type: OtaBookingEventType };

const isType = (list: readonly string[], event: { type?: unknown } | null | undefined): boolean => typeof event?.type === "string" && list.includes(event.type);

/**
 * True for `direct.booking.created`, `direct.booking.modified` and `direct.booking.cancelled`: a booking
 * made on the hotel's own website. A PMS that pushes room counts must put it in its own calendar before its
 * next push, and give the nights back when the booking is cancelled or reads `stayStatus` NOSHOW.
 */
export function isWebsiteBookingEvent(event: WebhookEvent): event is WebsiteBookingEvent {
  return isType(WEBSITE_BOOKING_EVENT_TYPES, event) && Boolean(event.data?.booking);
}

/** True for `channel.booking.created`, `.modified` and `.cancelled`: a booking an OTA sent. */
export function isOtaBookingEvent(event: WebhookEvent): event is OtaBookingEvent {
  return isType(OTA_BOOKING_EVENT_TYPES, event) && Boolean(event.data?.booking);
}

/** A channel problem or its end, with `data.sync`. */
export type SyncEvent = WebhookEvent & { type: SyncEventType; data: { sync: ChannelSyncEvent["data"]["sync"]; [key: string]: unknown } };
/** What a nightly read found changed on the channel manager's side, with `data.drift`. */
export type DriftEvent = WebhookEvent & { type: DriftEventType; data: { drift: ChannelDriftEvent["data"]["drift"]; [key: string]: unknown } };

/** True for `channel.sync.alert` and `channel.sync.recovered`: `event.data.sync` says which problem, on which channel. */
export function isSyncEvent(event: WebhookEvent): event is SyncEvent {
  return isType(SYNC_EVENT_TYPES, event) && Boolean(event.data?.sync);
}

/** True for `channel.drift.detected` and `channel.drift.healed`: `event.data.drift.cells` names the nights. */
export function isDriftEvent(event: WebhookEvent): event is DriftEvent {
  return isType(DRIFT_EVENT_TYPES, event) && Boolean(event.data?.drift);
}

/** What became of a one-time connect link, with `data.connect`. It names its hotel (`property`) and has a `sequence`. */
export type ConnectEvent = WebhookEvent & { type: ConnectEventType; data: { connect: ChannelConnectEvent["data"]["connect"]; [key: string]: unknown } };

/**
 * True for `channel.connect.completed`, `channel.connect.expired` and `channel.connect.stuck`. Match it to your link by
 * `data.connect.linkId` (the id `zs.connectLinks.create` answered; the event never carries the link's
 * address or your `reference`, because the hotel's own endpoints hear it too).
 *
 * `completed`: `selling` is true, `channelId` is the connection (`zs.channels.list()`), and
 * `futureBookings` says what became of the booking site's upcoming bookings: "pulled" (they arrive as
 * `channel.booking.created`), "failed" (the pull did not run; selling is on all the same) or "none"
 * (that booking site offers no such pull). `expired`: `opened` says whether anyone opened the link, and
 * `channelId` is set when the page saved a connection nobody started: it exists, paused.
 *
 * `stuck`: the page stopped, and `stuck` says where (`step`: details, mapping or start_selling), why (`code`,
 * one of the contract's `x-zimmerstack.connectLinks.stuck`, which says how to finish from your side) and when
 * (`at`). Sent once for each stop; the link stays open, and `zs.connectLinks.get(linkId)` reads the same `stuck`
 * until the page goes on. An `expired` event carries `stuck` too when the link ran out while stopped.
 */
export function isConnectEvent(event: WebhookEvent): event is ConnectEvent {
  return isType(CONNECT_EVENT_TYPES, event) && Boolean(event.data?.connect);
}

/** An incident, as its events carry it: where it stands now, what we said with this change, and which of YOUR hotels it touches. */
export interface IncidentInEvent {
  /** The same on opened, every updated and resolved, and on `zs.status.get()`: group on it. */
  id: number;
  /** api · bookings_in · ari_out · ota:<booking site>. */
  component: string;
  componentName: string;
  severity: Status["incidents"]["open"][number]["severity"];
  status: Status["incidents"]["open"][number]["status"];
  title: string;
  /** What ZimmerStack said with this change, in plain words. */
  message: string;
  startedAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  /** Your hotels it touches: `all` when it touches every hotel, else their ids (at most 200; `count` has the real number). */
  properties: { all: boolean; count: number; ids: number[]; truncated: boolean };
}

/**
 * A `platform.incident.*` delivery. It is about your account, so it has NO `property` and NO `sequence`:
 * it is not in any hotel's event log. `zs.status.get()` reads the same incident at any time.
 */
export interface IncidentEvent {
  /** "evt_<uuid>", the same on every retry. */
  id: string;
  type: IncidentEventType;
  apiVersion: string;
  occurredAt: string;
  mode: "live" | "test";
  data: { incident: IncidentInEvent };
}

/** A support ticket, as its events carry it: where it stands, never the whole thread. */
export interface TicketInEvent {
  id: number;
  subject: string;
  severity: SupportTicket["severity"];
  status: SupportTicket["status"];
  properties: { all: boolean; ids: number[] };
  openedAt: string;
  lastMessageAt: string;
  closedAt: string | null;
}

/**
 * A `support.ticket.*` delivery. `data.message` is ZimmerStack's reply on `replied`, and the closing
 * note on `closed` when there was one (null otherwise). A long message is cut (`truncated`):
 * `zs.supportTickets.get(id)` has it whole. NO `property` and NO `sequence`.
 */
export interface SupportTicketEvent {
  id: string;
  type: SupportTicketEventType;
  apiVersion: string;
  occurredAt: string;
  mode: "live" | "test";
  data: { ticket: TicketInEvent; message: { id: number; author: "zimmerstack"; body: string; truncated: boolean; createdAt: string } | null };
}

/**
 * A `property.added` or `property.removed` delivery: a hotel came into your company key's reach or left it.
 * `data.property` is the hotel as `GET /properties` lists it, with whether it has the PMS (`pms`: the booking routes
 * take bookings for it). On `property.removed`, `dataState` says what happens to the hotel's data once its service has
 * ended; it is absent when the hotel goes on without you. NO top-level `property` and NO `sequence`.
 */
export interface PropertyEvent {
  id: string;
  type: PropertyEventType;
  apiVersion: string;
  occurredAt: string;
  mode: "live" | "test";
  data: {
    property: { id: number; name: string; currency: string; timezone: string; channelManager: boolean; pms: boolean; dataState?: DataState };
    reason: "enrolled" | "owner_allowed" | "support_granted" | "owner_revoked" | "service_ended";
  };
}

/**
 * A `property.data.erased` delivery: the data of a hotel you had added is gone. `dataState` has the instant and the
 * deletion record's id. NO top-level `property` and NO `sequence`.
 */
export interface PropertyDataEvent {
  id: string;
  type: PropertyDataEventType;
  apiVersion: string;
  occurredAt: string;
  mode: "live" | "test";
  data: { property: { id: number; name: string; organisationId: number | null; dataState: DataState } };
}

/** Anything a guard can look at: a verified delivery, or a body you parsed yourself. */
type Typed = { type?: unknown; data?: unknown } | null | undefined;
const dataOf = (event: Typed): Record<string, unknown> => (event && typeof event.data === "object" && event.data !== null ? (event.data as Record<string, unknown>) : {});

/**
 * True for `platform.incident.opened`, `.updated` and `.resolved`. Check it BEFORE reading
 * `event.property`: an incident event has none.
 *
 * @example
 * const event = await verifyWebhook(rawBody, headers, secret);
 * if (isIncidentEvent(event)) return showBanner(event.data.incident.title, event.data.incident.status, event.data.incident.properties.ids);
 */
export function isIncidentEvent(event: Typed): event is IncidentEvent {
  return isType(INCIDENT_EVENT_TYPES, event) && Boolean(dataOf(event).incident);
}

/** True for `support.ticket.replied` and `support.ticket.closed`. Check it BEFORE reading `event.property`: it has none. */
export function isSupportTicketEvent(event: Typed): event is SupportTicketEvent {
  return isType(SUPPORT_TICKET_EVENT_TYPES, event) && Boolean(dataOf(event).ticket);
}

/**
 * True for `property.added` and `property.removed`. Check it BEFORE reading `event.property`: the hotel is in
 * `event.data.property`.
 *
 * @example
 * if (isPropertyEvent(event)) return event.type === "property.added" ? startSync(event.data.property.id) : stopSync(event.data.property.id);
 */
export function isPropertyEvent(event: Typed): event is PropertyEvent {
  return isType(PROPERTY_EVENT_TYPES, event) && Boolean(dataOf(event).property);
}

/**
 * True for `property.data.erased`, and never for the two events above. Check it BEFORE reading `event.property`: the
 * hotel is in `event.data.property`.
 *
 * @example
 * if (isPropertyDataEvent(event)) return noteErased(event.data.property.id, event.data.property.dataState.deletionRecordId);
 */
export function isPropertyDataEvent(event: Typed): event is PropertyDataEvent {
  return isType(PROPERTY_DATA_EVENT_TYPES, event) && Boolean(dataOf(event).property);
}

/**
 * A hotel's prices, room counts or stay rules changed (`ari.availability.changed`, `ari.rates.changed`,
 * `ari.restrictions.changed`): which room types or rate plans, on which nights (`from` and `to` inclusive). When
 * `truncated`, read the whole `data.ari.from`–`data.ari.to` window.
 */
export type AriChangeEvent = WebhookEvent & {
  type: AriChangeEventType;
  data: { ari: { from: string; to: string; changes: Array<{ roomTypeId?: number; ratePlanId?: number; from: string; to: string }>; truncated: boolean } };
};

/**
 * True for `ari.availability.changed`, `ari.rates.changed` and `ari.restrictions.changed`.
 *
 * @example
 * if (isAriChangeEvent(event) && event.type === "ari.rates.changed") {
 *   const { from, to } = event.data.ari;
 *   await refreshRates(event.property.id, await zs.forProperty(event.property.id).rates.get({ from, to }));
 * }
 */
export function isAriChangeEvent(event: Typed): event is AriChangeEvent {
  return isType(ARI_CHANGE_EVENT_TYPES, event) && Boolean(dataOf(event).ari);
}

/** The hotel's content changed (`content.updated`): its new `version` and when it last changed. */
export type ContentEvent = WebhookEvent & {
  type: ContentEventType;
  data: { content: { version: string; updatedAt: string | null } };
};

/**
 * True for `content.updated`.
 *
 * @example
 * if (isContentEvent(event)) await savePages(await zs.forProperty(event.property.id).content.get());
 */
export function isContentEvent(event: Typed): event is ContentEvent {
  return isType(CONTENT_EVENT_TYPES, event) && Boolean(dataOf(event).content);
}

/** The hotel changed a booking you made (`api.booking.*`): the booking as `zs.bookings.get` reads it. */
export interface ApiBookingEvent {
  id: string;
  type: ApiBookingEventType;
  apiVersion: string;
  occurredAt: string;
  mode: "live" | "test";
  property: { id: number; name: string; currency: string; timezone: string };
  data: { booking: Booking };
}

/**
 * True for `api.booking.modified`, `.cancelled`, `.checked_in` and `.no_show`.
 *
 * @example
 * if (isApiBookingEvent(event)) await mirrorBooking(event.data.booking); // keep its version for your next modify
 */
export function isApiBookingEvent(event: Typed): event is ApiBookingEvent {
  return isType(API_BOOKING_EVENT_TYPES, event) && Boolean(dataOf(event).booking);
}

export class ZimmerStackWebhookError extends Error {
  /** Why the delivery was refused. Answer 400 and do not act on the body. */
  readonly reason: "missing_headers" | "stale_timestamp" | "bad_signature" | "bad_body";
  constructor(reason: ZimmerStackWebhookError["reason"], message: string) {
    super(message);
    this.name = "ZimmerStackWebhookError";
    this.reason = reason;
  }
}

/** A request's headers: the `Headers` of a fetch-style request, or a plain record as Node and Express give it. */
export type HeaderBag = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

/** One header by its lower-case name, whichever way the headers were handed in. Not exported from the package. */
export function header(headers: HeaderBag, name: string): string | undefined {
  if (typeof (headers as { get?: unknown }).get === "function") return (headers as { get(n: string): string | null }).get(name) ?? undefined;
  const bag = headers as Record<string, string | string[] | undefined>;
  const value = bag[name] ?? bag[Object.keys(bag).find((key) => key.toLowerCase() === name) ?? ""];
  return Array.isArray(value) ? value[0] : value;
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Compares every byte whatever the first difference, so the time taken says nothing about the signature. */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/**
 * Check a delivery and return its event. Throws `ZimmerStackWebhookError` when the delivery is not
 * ZimmerStack's, is older than five minutes, or does not parse.
 *
 * `rawBody` must be the request body exactly as it arrived (the bytes, or the text before any JSON
 * parsing): a body that was parsed and written out again will not match its signature.
 *
 * @example
 * // Next.js route handler
 * export async function POST(req: Request) {
 *   const event = await verifyWebhook(await req.text(), req.headers, process.env.ZIMMERSTACK_WEBHOOK_SECRET!);
 *   // … dedupe on event.id, then act on event.type
 *   return new Response(null, { status: 204 });
 * }
 */
export async function verifyWebhook(
  rawBody: string | Uint8Array,
  headers: HeaderBag,
  secret: string,
  options: { toleranceSeconds?: number; now?: number } = {}
): Promise<WebhookEvent> {
  const { text } = await verifySigned(rawBody, headers, [secret], options);
  try {
    const event = JSON.parse(text) as WebhookEvent;
    if (!event || typeof event !== "object" || typeof event.id !== "string" || typeof event.type !== "string") throw new Error("not an event");
    return event;
  } catch {
    throw new ZimmerStackWebhookError("bad_body", "The delivery is signed correctly but its body is not an event");
  }
}

/**
 * The one check of a Standard Webhooks signature in this package: the three headers are there, the timestamp is
 * inside the window, and one of the header's signatures is the HMAC of `id.timestamp.body` under one of the
 * secrets. A webhook is checked with it (`verifyWebhook`), and so is a call ZimmerStack makes to a booking
 * site's own address (`verifySiteCall`, src/site.ts), which is signed the same way. Returns the message's id and
 * its body as text; what the body must hold is the caller's to say. Not exported from the package.
 *
 * More than one secret is for the receiver's side of a rotation: a message signed with any of them is taken.
 * A secret that is empty or not a `whsec_` secret is refused, never skipped: a typing slip must not pass as
 * "the other secret matched".
 */
export async function verifySigned(
  rawBody: string | Uint8Array,
  headers: HeaderBag,
  secrets: readonly string[],
  options: { toleranceSeconds?: number; now?: number } = {}
): Promise<{ id: string; text: string }> {
  const id = header(headers, "webhook-id");
  const timestamp = header(headers, "webhook-timestamp");
  const signature = header(headers, "webhook-signature");
  if (!id || !timestamp || !signature) throw new ZimmerStackWebhookError("missing_headers", "The webhook-id, webhook-timestamp and webhook-signature headers are required");
  if (secrets.length === 0 || secrets.some((secret) => !secret)) throw new ZimmerStackWebhookError("bad_signature", "No webhook secret was given to verify against");

  const sent = Number(timestamp);
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(sent) || Math.abs(now - sent) > (options.toleranceSeconds ?? 300)) {
    throw new ZimmerStackWebhookError("stale_timestamp", "The delivery's timestamp is outside the allowed window");
  }

  const encoder = new TextEncoder();
  const body = typeof rawBody === "string" ? encoder.encode(rawBody) : rawBody;
  const prefix = encoder.encode(`${id}.${timestamp}.`);
  const content = new Uint8Array(prefix.length + body.length);
  content.set(prefix, 0);
  content.set(body, prefix.length);

  const expected: Uint8Array[] = [];
  try {
    for (const secret of secrets) {
      const key = await crypto.subtle.importKey("raw", fromBase64(secret.trim().replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      expected.push(new Uint8Array(await crypto.subtle.sign("HMAC", key, content)));
    }
  } catch {
    throw new ZimmerStackWebhookError("bad_signature", "The webhook secret is not a valid whsec_ secret");
  }

  // During a secret rotation the header carries one signature per secret, space-separated.
  const matches = signature.split(/\s+/).some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    try {
      const given = fromBase64(value);
      // Every secret is compared, whichever matched first: the time taken does not say which one did.
      let hit = false;
      for (const one of expected) if (equalBytes(given, one)) hit = true;
      return hit;
    } catch {
      return false;
    }
  });
  if (!matches) throw new ZimmerStackWebhookError("bad_signature", "The delivery's signature does not match");

  return { id, text: typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody) };
}
