'use client';

import { Eye } from 'iconsax-react';
import { useState } from 'react';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '~/components/ui/dialog';
import { Skeleton } from '~/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { useDigestPreview } from '~/hooks/digest';

type View = 'email' | 'text';

/**
 * "Preview this week's digest" (spec 4.9): the subject, then the email as sent
 * in a sandboxed frame (no scripts, no forms, no navigation), or its text part.
 */
export function DigestPreviewDialog({ repoId }: { repoId: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('email');
  const preview = useDigestPreview(repoId, open);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <Eye className="size-4" />
          Preview this week&rsquo;s digest
        </Button>
      </DialogTrigger>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="display text-3xl font-normal">This week&rsquo;s digest</DialogTitle>
          <DialogDescription>
            What the next digest would say if it went out now: the 7 full days that ended yesterday.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading the preview">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-80 rounded-2xl" />
          </div>
        ) : preview.isError ? (
          <ErrorState
            title="The preview did not load"
            error={preview.error}
            onRetry={() => void preview.refetch()}
            headingLevel={3}
          />
        ) : (
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-sm">
                <span className="text-muted-foreground">Subject </span>
                <span className="font-medium break-words">{preview.data.subject}</span>
              </p>
              <ToggleGroup
                type="single"
                value={view}
                onValueChange={(v) => (v === 'email' || v === 'text' ? setView(v) : undefined)}
                size="sm"
                spacing={0.5}
                aria-label="Preview as"
                className="rounded-full border border-border bg-card p-0.5"
              >
                {(['email', 'text'] as const).map((v) => (
                  <ToggleGroupItem
                    key={v}
                    value={v}
                    className="h-7 rounded-full px-3 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
                  >
                    {v === 'email' ? 'Email' : 'Text'}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            {view === 'email' ? (
              <iframe
                title="Digest preview"
                srcDoc={preview.data.html}
                sandbox=""
                className="h-[min(28rem,55dvh)] w-full rounded-2xl border border-border bg-background"
              />
            ) : (
              <pre
                tabIndex={0}
                aria-label="Digest text"
                className="h-[min(28rem,55dvh)] overflow-auto rounded-2xl border border-border bg-paper-sunken p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-ink-soft"
              >
                {preview.data.text}
              </pre>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
