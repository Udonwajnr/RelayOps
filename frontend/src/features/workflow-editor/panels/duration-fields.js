import { FormField, Input, Select } from '@/components/ui/form-field';
import { UNITS } from '../model/step-forms';

export const DurationFields = ({ label, hint, error, value: { amount, unit }, onChange }) => (
  <FormField label={label} hint={hint} error={error}>
    {(field) => (
      <div className="flex gap-2">
        <Input {...field} inputMode="decimal" value={amount} onChange={(event) => onChange({ amount: event.target.value, unit })} className="min-w-0 flex-1" />
        <Select aria-label={`${label}, unit`} value={unit} onChange={(event) => onChange({ amount, unit: event.target.value })} className="min-w-0 flex-1">
          {UNITS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>
    )}
  </FormField>
);
