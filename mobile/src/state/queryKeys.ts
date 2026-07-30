/** Every query key comes from here. Never inline a key array at a call site. */
export const queryKeys = {
  sessions: ['sessions'] as const,
  session: (id: string) => ['sessions', id] as const,
  sessionItems: (id: string) => ['sessions', id, 'items'] as const,
  actionItems: ['action-items'] as const,
  metrics: ['metrics'] as const,
  integrationStatus: ['integrations', 'status'] as const,
};
