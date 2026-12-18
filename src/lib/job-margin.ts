export type MarginInput = {
  revenueNet: number;
  receipts: { amount_net?: number | null; amount_total?: number | null }[];
  shifts: { minutes: number; hourlyRate: number | null }[];
  stock: { direction: string; quantity: number; unitCost: number | null }[];
};

/** Gross margin on one job. `missing` counts costs that could not be priced. */
export function jobMargin(input: MarginInput) {
  let missing = 0;
  const materials = input.receipts.reduce((s, r) => s + Number(r.amount_net ?? r.amount_total ?? 0), 0);
  let labour = 0;
  for (const shift of input.shifts) {
    if (shift.hourlyRate == null) missing++;
    else labour += (shift.minutes / 60) * shift.hourlyRate;
  }
  let stock = 0;
  for (const m of input.stock) {
    if (m.unitCost == null) missing++;
    else stock += (m.direction === "in" ? -1 : 1) * m.quantity * m.unitCost;
  }
  const costs = materials + labour + stock;
  const margin = input.revenueNet - costs;
  const percent = input.revenueNet > 0 ? (margin / input.revenueNet) * 100 : null;
  return { materials, labour, stock, costs, margin, percent, missing };
}
