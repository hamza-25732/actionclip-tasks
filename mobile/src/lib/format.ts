import type { ItemCategory, ItemPriority, SessionStatus } from '../types/domain';

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatRelative(epochMs: number): string {
  const diff = Date.now() - epochMs;
  const minutes = Math.round(diff / 60_000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;

  return new Date(epochMs).toLocaleDateString();
}

/** Tailwind classes, not hex — see CLAUDE.md on design tokens. */
export const PRIORITY_STYLE: Record<ItemPriority, string> = {
  high: 'bg-danger/15 text-danger border-danger/30',
  medium: 'bg-warn/15 text-warn border-warn/30',
  low: 'bg-muted/15 text-muted border-line',
};

export const CATEGORY_STYLE: Record<ItemCategory, string> = {
  bug: 'bg-danger/15 text-danger border-danger/30',
  feature: 'bg-accent/15 text-accent border-accent/30',
  task: 'bg-info/15 text-info border-info/30',
  note: 'bg-muted/15 text-muted border-line',
};

export const STATUS_LABEL: Record<SessionStatus, string> = {
  queued: 'Waiting to upload',
  uploading: 'Uploading',
  processing: 'Processing',
  parsed: 'Ready',
  failed: 'Upload failed',
  error: 'Could not process',
};

export const STATUS_STYLE: Record<SessionStatus, string> = {
  queued: 'text-muted',
  uploading: 'text-info',
  processing: 'text-info',
  parsed: 'text-accent',
  failed: 'text-warn',
  error: 'text-danger',
};

/** RFC 4122 v4 without pulling in a dependency for one function. */
export function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
