/** Money maths for part payments, done in pence to avoid float drift. */
export function balanceDue(total: number | null | undefined, paid: number[]): number {
  const owed = Math.round(Number(total ?? 0) * 100);
  const got = paid.reduce((s, p) => s + Math.round(Number(p) * 100), 0);
  return Math.max(0, owed - got) / 100;
}
