import { Prisma } from '@prisma/client';

export const DEFAULT_STAGES: { name: string; kind: 'OPEN' | 'WON' | 'LOST'; probability: number }[] = [
  { name: 'New lead', kind: 'OPEN', probability: 10 },
  { name: 'Contacted', kind: 'OPEN', probability: 20 },
  { name: 'Qualified', kind: 'OPEN', probability: 40 },
  { name: 'Meeting scheduled', kind: 'OPEN', probability: 50 },
  { name: 'Proposal sent', kind: 'OPEN', probability: 60 },
  { name: 'Negotiation', kind: 'OPEN', probability: 80 },
  { name: 'Won', kind: 'WON', probability: 100 },
  { name: 'Lost', kind: 'LOST', probability: 0 },
];

export function createDefaultPipeline(tx: Prisma.TransactionClient, companyId: string) {
  return tx.pipeline.create({
    data: {
      companyId,
      name: 'Sales pipeline',
      isDefault: true,
      stages: { create: DEFAULT_STAGES.map((s, i) => ({ ...s, position: i })) },
    },
  });
}
