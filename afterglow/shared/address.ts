import type { PostalAddress } from "./types.ts";

export const COUNTRIES: { code: string; name: string }[] = [
  { code: "US", name: "United States" },
  { code: "DK", name: "Denmark" },
  { code: "PT", name: "Portugal" },
  { code: "GB", name: "United Kingdom" },
  { code: "DE", name: "Germany" },
  { code: "ES", name: "Spain" },
  { code: "FR", name: "France" },
  { code: "NL", name: "Netherlands" },
  { code: "SE", name: "Sweden" },
  { code: "NO", name: "Norway" },
  { code: "IT", name: "Italy" },
  { code: "IE", name: "Ireland" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "BR", name: "Brazil" },
];

export function countryName(code: string): string {
  return COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

/** Lines as they should appear on the card, following each country's convention. Last line is the country, in capitals. */
export function formatAddress(addressee: string, a: PostalAddress): string[] {
  const lines = [addressee.trim(), a.line1.trim()];
  if (a.line2?.trim()) lines.push(a.line2.trim());
  const cc = a.country.toUpperCase();
  if (cc === "US" || cc === "CA" || cc === "AU") {
    lines.push([a.city.trim(), [a.region?.trim(), a.postalCode.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", "));
  } else if (cc === "GB" || cc === "IE") {
    lines.push(a.city.trim());
    lines.push(a.postalCode.trim());
  } else {
    lines.push(`${a.postalCode.trim()} ${a.city.trim()}`.trim());
  }
  lines.push(countryName(cc).toUpperCase());
  return lines.filter(Boolean);
}

export function validateAddress(a: PostalAddress): string[] {
  const problems: string[] = [];
  if (!a.line1?.trim()) problems.push("Street address is missing.");
  if (!a.city?.trim()) problems.push("City is missing.");
  if (!a.postalCode?.trim()) problems.push("Postal code is missing.");
  if (!/^[A-Za-z]{2}$/.test(a.country ?? "")) problems.push("Country must be a two-letter code.");
  const cc = (a.country ?? "").toUpperCase();
  const pc = (a.postalCode ?? "").trim();
  if (cc === "US") {
    if (!/^\d{5}(-\d{4})?$/.test(pc)) problems.push("US ZIP codes look like 33101 or 33101-1234.");
    if (!/^[A-Za-z]{2}$/.test((a.region ?? "").trim())) problems.push("US addresses need a two-letter state.");
  }
  if (cc === "DK" && !/^\d{4}$/.test(pc)) problems.push("Danish postal codes have four digits.");
  if (cc === "PT" && !/^\d{4}-\d{3}$/.test(pc)) problems.push("Portuguese postal codes look like 1200-109.");
  return problems;
}
