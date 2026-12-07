export function formatMoney(minorUnits: number, currency: string): string {
  if (!Number.isSafeInteger(minorUnits))
    throw new Error("Money must use safe integer minor units.");
  const amount = BigInt(minorUnits);
  const magnitude = amount < 0n ? -amount : amount;
  const fraction = String(magnitude % 100n).padStart(2, "0");
  const parts = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).formatToParts(magnitude / 100n);
  return `${amount < 0n ? "-" : ""}${parts.map((part) => (part.type === "fraction" ? fraction : part.value)).join("")}`;
}
