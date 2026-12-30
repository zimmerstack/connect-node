import { SITE_CALLS, SITE_CALL_SIGNING, type SiteCallBodies, type SiteCallName } from "./generated.ts";
import { ZimmerStackWebhookError, header, verifySigned, type HeaderBag } from "./webhooks.ts";

/**
 * For a booking site's own server (the programme "For booking sites"): checking one of the three calls
 * ZimmerStack makes to the address the site registered.
 *
 *   POST {your address}/zimmerstack/test      is this hotel code yours?
 *   POST {your address}/zimmerstack/rooms     your rooms and rates for this hotel
 *   POST {your address}/zimmerstack/changes   room counts, prices and stay rules that changed
 *
 * Each is signed exactly as ZimmerStack's webhooks are (Standard Webhooks), so the check is the one
 * `verifyWebhook` makes, and the shapes are the contract's own (`SiteHotelCall`, `SiteChangesCall`). Uses Web
 * Crypto, so it runs on Node and on edge runtimes alike. Your four calls to ZimmerStack are on the client:
 * `zs.site.sendBooking`, `.readBooking`, `.bookable` and `.fullSend`.
 */

/** One of ZimmerStack's three calls, checked: which call it is, its `messageId`, and its body, typed for that call. */
export type SiteCall = { [Name in SiteCallName]: { call: Name; messageId: string; body: SiteCallBodies[Name] } }[SiteCallName];

const CALL_NAMES: readonly string[] = SITE_CALLS.map((entry) => entry.call);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Check one of ZimmerStack's calls to your server and return it. Throws `ZimmerStackWebhookError` when the
 * call is not ZimmerStack's, is older than five minutes, or is not one of the three calls: answer 400 and do
 * not act on the body.
 *
 * `rawBody` must be the request body exactly as it arrived (the bytes, or the text before any JSON parsing):
 * a body that was parsed and written out again will not match its signature.
 *
 * `secret` is the signing secret the partner portal showed once when you saved your address (`whsec_…`). After
 * you rotate it, the old secret signs beside the new one for 24 hours: pass both for that day,
 * `[newSecret, oldSecret]`, and a call signed with either is taken. Your test address and your live address
 * never share a secret. Keep a secret in your server's settings, never in code or a log.
 *
 * Which call it is comes from the header `x-zimmerstack-call`. A server with a route for each path says which
 * one it serves in `options.call`, and a call that names another is refused: `test` and `rooms` carry the same
 * body, so a `rooms` route must not answer a message sent as `test`.
 *
 * The same `messageId` twice is the same message: taking it twice must be safe. Answer `{ "ok": true }` with
 * a 2xx status once you have stored it; anything else is not a yes, and what our record holds is sent again.
 *
 * @example
 * // One handler for the three paths (a Next.js route handler)
 * export async function POST(req: Request) {
 *   const call = await verifySiteCall(await req.text(), req.headers, process.env.ZIMMERSTACK_SITE_SECRET!);
 *   if (call.call === "rooms") return Response.json({ ok: true, rooms: await myRooms(call.body.hotelCode) });
 *   if (call.call === "changes") await storeOnce(call.messageId, call.body);
 *   return Response.json({ ok: true });
 * }
 */
export async function verifySiteCall(
  rawBody: string | Uint8Array,
  headers: HeaderBag,
  secret: string | readonly string[],
  options: { toleranceSeconds?: number; now?: number; call?: SiteCallName } = {}
): Promise<SiteCall> {
  const secrets = typeof secret === "string" ? [secret] : [...secret];
  const { id, text } = await verifySigned(rawBody, headers, secrets, { toleranceSeconds: options.toleranceSeconds ?? SITE_CALL_SIGNING.toleranceSeconds, now: options.now });

  const named = header(headers, SITE_CALL_SIGNING.headers.call)?.trim();
  if (!named || !CALL_NAMES.includes(named)) {
    throw new ZimmerStackWebhookError("bad_body", `The call is signed correctly but its ${SITE_CALL_SIGNING.headers.call} header names none of the three calls (${CALL_NAMES.join(", ")})`);
  }
  if (options.call !== undefined && options.call !== named) {
    throw new ZimmerStackWebhookError("bad_body", `The call is signed correctly but it is a ${named} call, and this route takes ${options.call} calls`);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  // What every one of the three carries; the signed id is the message's own.
  if (!isRecord(body) || typeof body.hotelCode !== "string" || body.messageId !== id || (named === "changes" && !Array.isArray(body.changes))) {
    throw new ZimmerStackWebhookError("bad_body", `The call is signed correctly but its body is not a ${named} call`);
  }
  // The header named one of the three, and the body is that call's own shape as far as a receiver needs to
  // know before it reads it: the type follows the name.
  return { call: named, messageId: id, body } as unknown as SiteCall;
}
