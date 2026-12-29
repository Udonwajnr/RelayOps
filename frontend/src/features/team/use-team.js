'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/features/organizations/organization-context';
import { listInvitations, listMembers } from '@/lib/api/organizations';
import { keys } from '@/lib/query-keys';

function usePages(key, load, options) {
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined,
    queryFn: ({ pageParam: cursor, signal }) => load({ cursor }, { signal }),
    getNextPageParam: ({ meta }) => meta.nextCursor,
    ...options,
  });
  return { ...query, rows: query.data?.pages.flatMap(({ data }) => data) ?? [] };
}

export function useMembers() {
  const { id } = useOrganization();
  return usePages(keys.members(id), (query, options) => listMembers(id, query, options));
}
export function useInvitations() {
  const { id, can } = useOrganization();
  return usePages(keys.invitations(id), (query, options) => listInvitations(id, query, options), {
    enabled: can('member:invite'),
  });
}

export function useTeamMutation(mutationFn, options = {}) {
  const { id } = useOrganization();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) => mutationFn(id, input),
    ...options,
    // Roles may also have changed for the person who is looking.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.members(id) }),
        client.invalidateQueries({ queryKey: keys.invitations(id) }),
        client.invalidateQueries({ queryKey: keys.organizations }),
      ]),
  });
}
