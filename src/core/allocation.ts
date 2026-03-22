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

export function allocate(line: OrderLine, batches: Batch[]): Batch[] {
  return batches.map(batch => {
    const alreadyAllocated = batch.allocations.some(a => a.orderId === line.orderId);
    if (alreadyAllocated) return batch;
    if (availableQuantity(batch) < line.quantity) return batch;
    return { ...batch, allocations: [...batch.allocations, line] };
  });
}
