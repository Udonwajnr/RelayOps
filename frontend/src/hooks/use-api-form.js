'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

/**
 * React Hook Form with a Zod schema and API errors. Messages from the API are
 * shown at their fields, and anything else in `formError`. `toField` turns the
 * API's field name into the form's.
 */
export function useApiForm({ schema, defaultValues, onSubmit, toField = (field) => field }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues, mode: 'onTouched' });
  const [formError, setFormError] = useState(null);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values, form);
    } catch (err) {
      if (err.code !== 'VALIDATION_ERROR') {
        setFormError(err);
        return;
      }
      const isKnown = ({ field }) => Object.hasOwn(defaultValues, toField(field));
      const known = err.details.filter(isKnown);
      known.forEach(({ field, message }, index) =>
        form.setError(toField(field), { type: 'api', message }, { shouldFocus: index === 0 }),
      );
      const rest = err.details.filter((detail) => !isKnown(detail));
      if (rest.length > 0 || known.length === 0) {
        setFormError({ message: 'Some values are not valid.', details: rest });
      }
    }
  });

  return {
    ...form,
    submit,
    formError,
    setFormError,
    errorOf: (name) => form.getFieldState(name, form.formState).error?.message,
    isSubmitting: form.formState.isSubmitting,
  };
}
