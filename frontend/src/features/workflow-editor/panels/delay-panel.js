'use client';

import { DurationFields } from './duration-fields';
import { usePanel } from './use-field';

export function DelayPanel() {
  const { form, change, errorOf } = usePanel();
  return (
    <DurationFields
      label="Wait for"
      hint="At most 30 days, and less than the time limit in the trigger."
      value={form}
      onChange={({ amount, unit }) => change({ amount, unit })}
      error={errorOf('seconds')}
    />
  );
}
