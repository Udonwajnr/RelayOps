'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { FormField, Input, Textarea } from '@/components/ui/form-field';
import { ErrorMessage } from '@/components/ui/states';
import { toast, toastError } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { useApiForm } from '@/hooks/use-api-form';
import { createWorkflow, deleteWorkflow, duplicateWorkflow, setWorkflowActive, updateWorkflow } from '@/lib/api/workflows';
import { useWorkflowMutation } from './use-workflows';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100, 'Use at most 100 characters'),
  description: z.string().trim().max(1000, 'Use at most 1000 characters'),
});

/** Creates a workflow, or changes name and description when `workflow` is given. */
function WorkflowForm({ workflow, onClose }) {
  const router = useRouter();
  const { path } = useOrganization();
  const save = useWorkflowMutation((organizationId, { name, description }) =>
    workflow
      ? updateWorkflow(organizationId, workflow.id, {
          revision: workflow.revision,
          name,
          description: description || null,
        })
      : createWorkflow(organizationId, { name, ...(description && { description }) }),
  );
  const form = useApiForm({
    schema,
    defaultValues: { name: workflow?.name ?? '', description: workflow?.description ?? '' },
    onSubmit: async (values) => {
      const saved = await save.mutateAsync(values);
      onClose();
      if (!workflow) router.push(path(`/workflows/${saved.id}/edit`));
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input autoFocus placeholder="Sync new customers" {...field} {...form.register('name')} />}
      </FormField>
      <FormField label="Description" isOptional error={form.errorOf('description')}>
        {(field) => <Textarea {...field} {...form.register('description')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" isPending={form.isSubmitting}>
          {workflow ? 'Save changes' : 'Create workflow'}
        </Button>
      </DialogActions>
    </form>
  );
}

export const WorkflowFormDialog = ({ isOpen, onClose, workflow }) => (
  <Dialog
    isOpen={isOpen}
    onClose={onClose}
    title={workflow ? 'Edit name and description' : 'Create workflow'}
    description={workflow ? undefined : 'You add the trigger and steps next.'}
  >
    <WorkflowForm workflow={workflow} onClose={onClose} />
  </Dialog>
);

/** What can be done with a workflow from outside the editor, and the dialogs it needs. */
export function useWorkflowActions({ onDeleted } = {}) {
  const router = useRouter();
  const { path } = useOrganization();
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);

  const toggle = useWorkflowMutation(
    (organizationId, { id, status }) => setWorkflowActive(organizationId, id, status !== 'ACTIVE'),
    {
      onSuccess: ({ name, status }) =>
        toast(status === 'ACTIVE' ? `“${name}” is active` : `“${name}” is inactive. Running executions continue.`),
      onError: toastError,
    },
  );
  const duplicate = useWorkflowMutation((organizationId, { id }) => duplicateWorkflow(organizationId, id), {
    onSuccess: ({ id, name }) => {
      toast(`Created “${name}”`);
      router.push(path(`/workflows/${id}`));
    },
    onError: toastError,
  });
  const remove = useWorkflowMutation((organizationId, { id }) => deleteWorkflow(organizationId, id));

  const target = dialog?.workflow;
  return {
    toggle,
    duplicate,
    edit: (workflow) => setDialog({ kind: 'edit', workflow }),
    remove: (workflow) => setDialog({ kind: 'delete', workflow }),
    dialogs: (
      <>
        <WorkflowFormDialog isOpen={dialog?.kind === 'edit'} onClose={close} workflow={target} />
        <ConfirmDialog
          isOpen={dialog?.kind === 'delete'}
          onClose={close}
          title={`Delete “${target?.name}”?`}
          confirmLabel="Delete workflow"
          onConfirm={async () => {
            await remove.mutateAsync(target);
            toast(`Deleted “${target.name}”`);
            onDeleted?.();
          }}
        >
          Its trigger stops, and executions that are still running are cancelled. This cannot be undone.
        </ConfirmDialog>
      </>
    ),
  };
}
