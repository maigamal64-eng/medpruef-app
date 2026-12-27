/** a-home-lines-1224, spec test 3: the switches and the age of the source read. */
import { describe, expect, it } from "vitest";
import { enabledHomeLines } from "@/lib/home-lines/flag";

const NOW = new Date("2027-01-05T10:00:00Z");
const ALL = { HOME_LINE_G1_ENABLED: "true", HOME_LINE_G2_ENABLED: "true", HOME_LINE_H1_ENABLED: "true", HOME_LINE_H3_ENABLED: "true" };
const on = (read: string | undefined, now = NOW) => enabledHomeLines({ ...ALL, HOME_LINES_READ_ON: read }, now);

describe("enabledHomeLines", () => {
  it("is empty without env", () => expect(enabledHomeLines({}, NOW)).toEqual([]));
  it("counts only the literal true", () => {
    for (const value of ["TRUE", "1", "yes", " true", "false", ""]) {
      expect(enabledHomeLines({ HOME_LINE_G1_ENABLED: value, HOME_LINES_READ_ON: "2027-01-04" }, NOW)).toEqual([]);
    }
  });
  it("lists exactly the enabled ids, in precedence order", () => {
    expect(on("2027-01-04")).toEqual(["g1", "g2", "h1", "h3"]);
    expect(enabledHomeLines({ HOME_LINE_H3_ENABLED: "true", HOME_LINE_G2_ENABLED: "true", HOME_LINES_READ_ON: "2027-01-04" }, NOW)).toEqual(["g2", "h3"]);
  });
  it("needs a well-formed read date", () => {
    for (const read of [undefined, "", "4 Jan 2027", "2027-1-4", "2027-02-31", "2026-12-32", "2027-01-04T10:00:00Z", " 2027-01-04"]) expect(on(read)).toEqual([]);
  });
  it("refuses a read date in the future", () => {
    expect(on("2027-01-05")).toHaveLength(4);
    expect(on("2027-01-06")).toEqual([]);
  });
  it("lasts 31 Vienna days", () => {
    expect(on("2026-12-05")).toHaveLength(4); // 31 days
    expect(on("2026-12-04")).toEqual([]); // 32 days
    expect(on("2026-12-05", new Date("2027-01-05T22:59:00Z"))).toHaveLength(4);
    expect(on("2026-12-05", new Date("2027-01-05T23:00:00Z"))).toEqual([]); // Vienna is already in 6 Jan
  });
});
