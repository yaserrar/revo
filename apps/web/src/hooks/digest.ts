import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DigestSettingsBody, DigestTestBody, UnsubscribeBody } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { digestApi } from '~/services/api/digest';
import type { DigestSettingsDto } from '~/types/digest';

export const useDigestSettings = (repoId: string) =>
  useQuery({ queryKey: qk.digest(repoId), queryFn: () => digestApi.get(repoId) });

/** This week's digest; fetched when the preview dialog opens. */
export const useDigestPreview = (repoId: string, enabled: boolean) =>
  useQuery({ queryKey: qk.digestPreview(repoId), queryFn: () => digestApi.preview(repoId), enabled });

/** Puts the saved settings in the cache instead of refetching onto a form being edited again. */
function useSettingsUpdate(repoId: string) {
  const qc = useQueryClient();
  return {
    meta: { silent: true },
    onSuccess: (settings: DigestSettingsDto) => qc.setQueryData(qk.digest(repoId), settings),
  };
}

/** Silent: the form shows the error beside its button. */
export const useSaveDigest = (repoId: string) =>
  useMutation({
    mutationFn: (body: DigestSettingsBody) => digestApi.update(repoId, body),
    ...useSettingsUpdate(repoId),
  });

export const useRemoveSlackWebhook = (repoId: string) =>
  useMutation({ mutationFn: () => digestApi.removeSlackWebhook(repoId), ...useSettingsUpdate(repoId) });

/** Silent: the test dialog shows the error (and the wait after 3 tests in an hour). */
export const useSendDigestTest = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DigestTestBody) => digestApi.sendTest(repoId, body),
    meta: { silent: true },
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.digest(repoId), exact: true }),
  });
};

/** The public unsubscribe page's button. */
export const useUnsubscribe = () =>
  useMutation({ mutationFn: (body: UnsubscribeBody) => digestApi.unsubscribe(body), meta: { silent: true } });
