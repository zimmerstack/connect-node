/**
 * "A newer version of this package is out."
 *
 * The API names the newest version of the package in one answer header, X-ZS-Client-Latest. The client
 * reads it on every answer (src/client.ts), and three places say so, each once: a warning to the program,
 * a finding of the doctor, a closing line of the MCP server a developer runs on their own machine.
 *
 * Nothing here refuses anything. Every version of v1 keeps working, so this is a note and never a gate.
 */

/** A released version as we write them: three numbers, no leading zero, nothing before or after. */
const PLAIN = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

function numbersOf(version: unknown): [number, number, number] | null {
  if (typeof version !== "string") return null;
  const found = PLAIN.exec(version.trim());
  return found ? [Number(found[1]), Number(found[2]), Number(found[3])] : null;
}

/**
 * `named`, when it is a higher version than `current`; otherwise null.
 *
 * Both must be a plain x.y.z. A pre-release, a range, a word, two values in one header or anything else
 * is not a version to send a person to, so it says nothing. It never throws, and what it hands back is
 * always a plain x.y.z, whatever it was given.
 */
export function newerThan(current: string, named: string | null): string | null {
  const have = numbersOf(current);
  const told = numbersOf(named);
  if (!have || !told) return null;
  const [major, minor, patch] = told;
  const higher = major !== have[0] ? major > have[0] : minor !== have[1] ? minor > have[1] : patch > have[2];
  return higher ? told.join(".") : null;
}

/** The news in one line. Each place that says it adds its own way to take the newer version. */
export function newerVersionLine(current: string, newer: string): string {
  return `Version ${newer} of @zimmerstack/connect is out; this is ${current}, which keeps working.`;
}
