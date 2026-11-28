import { describe, expect, it } from "vitest";
import { countryName, formatAddress, validateAddress } from "./address.ts";

describe("formatAddress — what gets printed on the card", () => {
  it("writes a US address as city, state and ZIP on one line", () => {
    expect(formatAddress("Carol Bennett", { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" })).toEqual([
      "Carol Bennett",
      "1425 Seagrape Lane",
      "Sarasota, FL 34236",
      "UNITED STATES",
    ]);
  });

  it("writes a Danish address as postal code then city", () => {
    expect(formatAddress("Inge og Søren Madsen", { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" })).toEqual(["Inge og Søren Madsen", "Birkevej 12", "8000 Aarhus C", "DENMARK"]);
  });

  it("keeps a Portuguese second line (floor and door) on its own line", () => {
    expect(formatAddress("Marta Reis", { line1: "Rua das Flores 18", line2: "2.º Esq.", city: "Lisboa", postalCode: "1200-195", country: "PT" })).toEqual([
      "Marta Reis",
      "Rua das Flores 18",
      "2.º Esq.",
      "1200-195 Lisboa",
      "PORTUGAL",
    ]);
  });

  it("puts a British postcode on its own line after the town", () => {
    const lines = formatAddress("A. Reader", { line1: "4 Mill Lane", city: "Bath", postalCode: "BA1 1AA", country: "GB" });
    expect(lines.slice(-3)).toEqual(["Bath", "BA1 1AA", "UNITED KINGDOM"]);
  });

  it("always ends with the destination country in capitals, even for a lower-case code", () => {
    const lines = formatAddress("X", { line1: "Y 1", city: "Z", postalCode: "1000", country: "dk" });
    expect(lines.at(-1)).toBe("DENMARK");
  });

  it("drops blank lines instead of printing gaps", () => {
    const lines = formatAddress("  Carol  ", { line1: " 1 Main St ", line2: "   ", city: "Tampa", region: "FL", postalCode: "33601", country: "US" });
    expect(lines).toEqual(["Carol", "1 Main St", "Tampa, FL 33601", "UNITED STATES"]);
  });

  it("falls back to the code for a country it has no name for", () => {
    expect(countryName("ZZ")).toBe("ZZ");
  });
});

describe("validateAddress — catching a card that could not be delivered", () => {
  const us = { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" };

  it("accepts good US, Danish and Portuguese addresses", () => {
    expect(validateAddress(us)).toEqual([]);
    expect(validateAddress({ ...us, postalCode: "34236-1234" })).toEqual([]);
    expect(validateAddress({ line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" })).toEqual([]);
    expect(validateAddress({ line1: "Rua das Flores 18", city: "Lisboa", postalCode: "1200-195", country: "PT" })).toEqual([]);
  });

  it("rejects a US ZIP that is not five (or nine) digits, and a missing state", () => {
    expect(validateAddress({ ...us, postalCode: "3423" }).join(" ")).toMatch(/ZIP/);
    expect(validateAddress({ ...us, region: "" }).join(" ")).toMatch(/state/i);
    expect(validateAddress({ ...us, region: "Florida" }).join(" ")).toMatch(/two-letter state/i);
  });

  it("rejects a Danish postal code that is not four digits", () => {
    expect(validateAddress({ line1: "Birkevej 12", city: "Aarhus", postalCode: "80000", country: "DK" })).toHaveLength(1);
  });

  it("rejects a Portuguese postal code without the 4-3 pattern", () => {
    expect(validateAddress({ line1: "Rua das Flores 18", city: "Lisboa", postalCode: "1200195", country: "PT" })).toHaveLength(1);
  });

  it("names every missing part rather than only the first", () => {
    const problems = validateAddress({ line1: "", city: "", postalCode: "", country: "" });
    expect(problems.join(" ")).toMatch(/Street/);
    expect(problems.join(" ")).toMatch(/City/);
    expect(problems.join(" ")).toMatch(/Postal code/);
    expect(problems.join(" ")).toMatch(/Country/);
  });
});
