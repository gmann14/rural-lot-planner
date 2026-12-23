/**
 * Things that cannot share the same ground, whatever any regulation says. Also kept as data, so a
 * pair that is missing (a building on a well, say) is a missing line in this table and easy to see.
 */
import type { Level } from "./rules";

export interface Clash {
  readonly over: string;
  readonly under: string;
  readonly level: Level;
  readonly verb: string;
  readonly why?: string;
  /** A pipe or driveway that ends at a building is a connection, not a clash. */
  readonly endsAllowed?: boolean;
  /** Test against the tree's crown instead of its trunk. */
  readonly crown?: boolean;
}

export const CLASHES: readonly Clash[] = [
  { over: "structure", under: "structure", level: "fail", verb: "overlaps" },
  { over: "structure", under: "well", level: "fail", verb: "sits on" },
  { over: "structure", under: "cistern", level: "fail", verb: "sits on" },
  { over: "structure", under: "septic-open", level: "fail", verb: "sits on" },
  { over: "structure", under: "septic-tank", level: "fail", verb: "sits on" },
  { over: "structure", under: "surface-water", level: "fail", verb: "sits in" },
  { over: "structure", under: "driven", level: "fail", verb: "blocks", endsAllowed: true },
  { over: "structure", under: "buried-pipe", level: "warn", verb: "sits over", why: "The pipe could not be dug up for repair.", endsAllowed: true },
  { over: "structure", under: "power-line", level: "warn", verb: "is under", why: "Ask the power company for its clearance.", endsAllowed: true },
  { over: "structure", under: "tree", level: "fail", verb: "sits on" },
  { over: "structure", under: "tree", level: "warn", verb: "is under the crown of", why: "Digging here cuts roots.", crown: true },
  { over: "driven", under: "well", level: "fail", verb: "runs over" },
  { over: "driven", under: "septic-open", level: "warn", verb: "runs over", why: "Vehicles pack the soil a septic bed drains into." },
  { over: "driven", under: "septic-tank", level: "warn", verb: "runs over", why: "A tank needs a lid rated for vehicles." },
  { over: "driven", under: "tree", level: "warn", verb: "runs into" },
  { over: "septic-open", under: "septic-open", level: "fail", verb: "overlaps" },
  { over: "septic-open", under: "septic-tank", level: "fail", verb: "overlaps" },
  { over: "septic-tank", under: "septic-tank", level: "fail", verb: "overlaps" },
  { over: "septic-open", under: "tree", level: "warn", verb: "sits on", why: "Roots block the pipes." },
];
