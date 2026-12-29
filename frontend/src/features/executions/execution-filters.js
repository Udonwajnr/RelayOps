import { statusOf } from '@/components/ui/status-badge';
import { RANGES } from './execution-feed';

export const STATUS_FILTER = [
  { value: '', label: 'All statuses' },
  ...['QUEUED', 'RUNNING', 'WAITING', 'SUCCEEDED', 'FAILED', 'CANCELLED'].map((value) => ({
    value,
    label: statusOf(value).label,
  })),
];
export const RANGE_FILTER = [{ value: '', label: 'Any time' }, ...RANGES];
