export type OrderLine = {
  orderId: string;
  sku: string;
  quantity: number;
};

export type Batch = {
  reference: string;
  sku: string;
  quantity: number;
  eta: Date | null;
  allocations: OrderLine[];
};

export function availableQuantity(batch: Batch): number {
  const allocated = batch.allocations.reduce((sum, line) => sum + line.quantity, 0);
  return batch.quantity - allocated;
}

function canAllocate(line: OrderLine, batch: Batch): boolean {
  const alreadyAllocated = batch.allocations.some(a => a.orderId === line.orderId);
  return !alreadyAllocated && availableQuantity(batch) >= line.quantity;
}

function sortKey(batch: Batch): number {
  return batch.eta === null ? -Infinity : batch.eta.getTime();
}

export class OutOfStock extends Error {}

export function allocate(line: OrderLine, batches: Batch[]): Batch[] {
  const alreadyAllocated = batches.some(b => b.allocations.some(a => a.orderId === line.orderId));
  if (alreadyAllocated) return batches;
  const allocatable = batches.filter(b => canAllocate(line, b));
  const chosen = allocatable.length > 0
    ? allocatable.reduce((best, b) => sortKey(b) < sortKey(best) ? b : best)
    : undefined;
  if (!chosen) throw new OutOfStock(`Out of stock for SKU ${line.sku}`);
  return batches.map(b =>
    b.reference === chosen.reference
      ? { ...b, allocations: [...b.allocations, line] }
      : b
  );
}
