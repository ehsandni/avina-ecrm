// Percentages shared by the browser sheet and the A4 PDF renderer.
// Give names and stay dates more space than the service flags.
export const supplierPassengerWidths = [
  4, 27, 6, 9, 8, 8, 12, 12, 7, 7,
] as const;
export const supplierRoomPriceWidths = [13, 32, 18, 10, 9, 18] as const;

export function supplierPriceWidths(columns: number) {
  if (columns === 4) return [15, 45, 12, 28];
  return columns === supplierRoomPriceWidths.length
    ? supplierRoomPriceWidths
    : [];
}
