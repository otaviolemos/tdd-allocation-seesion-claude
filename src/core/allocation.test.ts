import { describe, it, expect } from 'vitest';
import { Batch, OrderLine, allocate, availableQuantity, OutOfStock } from './allocation';

// Test List: Batch Allocation
// [x] allocating to a batch reduces its available quantity
// [x] cannot allocate if available quantity < order line quantity
// [x] cannot allocate the same order line twice
// [x] allocate prefers warehouse batches (no ETA) over shipment batches
// [x] allocate prefers earlier ETA among shipment batches
// [x] throws OutOfStock when no batch can fulfill the order line

const makeBatch = (overrides?: Partial<Batch>): Batch => ({
  reference: 'batch-001',
  sku: 'SMALL-TABLE',
  quantity: 20,
  eta: null,
  allocations: [],
  ...overrides,
});

const makeOrderLine = (overrides?: Partial<OrderLine>): OrderLine => ({
  orderId: 'order-001',
  sku: 'SMALL-TABLE',
  quantity: 2,
  ...overrides,
});

describe('Batch allocation', () => {
  it('throws OutOfStock if available quantity is less than the order line quantity', () => {
    const batch = makeBatch({ quantity: 1 });
    const line = makeOrderLine({ quantity: 2 });

    expect(() => allocate(line, [batch])).toThrow(OutOfStock);
  });

  it('prefers the shipment batch with earlier ETA when no warehouse stock', () => {
    const laterBatch = makeBatch({ reference: 'later', eta: new Date('2026-06-01') });
    const earlierBatch = makeBatch({ reference: 'earlier', eta: new Date('2026-04-01') });
    const line = makeOrderLine({ quantity: 2 });

    const updatedBatches = allocate(line, [laterBatch, earlierBatch]);

    const earlier = updatedBatches.find(b => b.reference === 'earlier')!;
    const later = updatedBatches.find(b => b.reference === 'later')!;
    expect(availableQuantity(earlier)).toBe(18);
    expect(availableQuantity(later)).toBe(20);
  });

  it('prefers warehouse batch (no ETA) over shipment batch when allocating', () => {
    const warehouseBatch = makeBatch({ reference: 'warehouse', eta: null });
    const shipmentBatch = makeBatch({ reference: 'shipment', eta: new Date('2026-05-01') });
    const line = makeOrderLine({ quantity: 2 });

    const updatedBatches = allocate(line, [shipmentBatch, warehouseBatch]);

    const warehouse = updatedBatches.find(b => b.reference === 'warehouse')!;
    const shipment = updatedBatches.find(b => b.reference === 'shipment')!;
    expect(availableQuantity(warehouse)).toBe(18);
    expect(availableQuantity(shipment)).toBe(20);
  });

  it('cannot allocate the same order line twice to the same batch', () => {
    const batch = makeBatch({ quantity: 10 });
    const line = makeOrderLine({ quantity: 2 });

    const afterFirst = allocate(line, [batch]);
    const afterSecond = allocate(line, afterFirst);

    expect(availableQuantity(afterSecond[0]!)).toBe(8);
  });

  it('throws OutOfStock when no batch can fulfill the order line', () => {
    const batch = makeBatch({ quantity: 1 });
    const line = makeOrderLine({ quantity: 10 });

    expect(() => allocate(line, [batch])).toThrow(OutOfStock);
  });

  it('allocating to a batch reduces its available quantity', () => {
    const batch = makeBatch({ quantity: 20 });
    const line = makeOrderLine({ quantity: 2 });

    const updatedBatches = allocate(line, [batch]);

    expect(availableQuantity(updatedBatches[0]!)).toBe(18);
  });
});
