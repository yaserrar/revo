'use client';

import { FolderOpen } from 'iconsax-react';
import { useState } from 'react';
import { OWNERSHIP_DEPTHS, type OwnershipDepth, type OwnershipFolder } from '@revo/shared';
import { EmptyState } from '~/components/shared/empty-state';
import { UserAvatar } from '~/components/shared/user-avatar';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { formatRelative } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { CodeScanViewDto, ReviewBalanceDto } from '~/types/code-health';
import { Disclosure } from './disclosure';

const PAGE = 10;
const SHOWN_AVATARS = 3;

/** "Known by 1 person" (a risk: warn) or "Known by 3 people". */
function KnownBy({ count }: { count: number }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center justify-self-end rounded-full border px-2.5 text-xs whitespace-nowrap sm:justify-self-start',
        count === 1 ? 'border-warn/30 bg-warn-soft text-warn-ink' : 'border-border text-ink-soft',
      )}
    >
      Known by {count} {count === 1 ? 'person' : 'people'}
    </span>
  );
}

/** Up to 3 small avatars (initials without a GitHub login), then "+2". No shares, no ranking. */
function Owners({ folder, avatars }: { folder: OwnershipFolder; avatars: Record<string, string> }) {
  const names = folder.owners.map((o) => o.login ?? o.name);
  const extra = folder.owners.length - SHOWN_AVATARS;
  return (
    <span className="flex items-center">
      <span className="sr-only">Changed most by {names.join(', ')}</span>
      <span className="flex -space-x-1.5" aria-hidden="true">
        {folder.owners.slice(0, SHOWN_AVATARS).map((o) => (
          <span key={o.key} title={o.login ?? o.name} className="rounded-full ring-2 ring-card">
            <UserAvatar
              login={o.login ?? o.name}
              name={o.login ? null : o.name}
              src={o.login ? avatars[o.login.toLowerCase()] : null}
              size="sm"
              className="size-6"
            />
          </span>
        ))}
      </span>
      {extra > 0 ? (
        <span className="ml-1.5 font-mono text-xs text-muted-foreground" aria-hidden="true">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function FolderRow({ folder, avatars }: { folder: OwnershipFolder; avatars: Record<string, string> }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto_6rem_12rem] sm:px-6">
      <span className="truncate font-mono text-[13px]" title={folder.path}>
        {folder.path}
      </span>
      <KnownBy count={folder.knownBy} />
      <Owners folder={folder} avatars={avatars} />
      <span className="text-right font-mono text-xs whitespace-nowrap text-muted-foreground">
        last touched {formatRelative(folder.lastTouched)}
      </span>
    </li>
  );
}

/** Who reviews whom in the last 30 days: secondary, alphabetical, no colours. */
function ReviewBalance({ rows }: { rows: ReviewBalanceDto[] }) {
  return (
    <Disclosure summary="Review balance">
      <p className="text-sm text-muted-foreground">
        Who reviews whom in the last 30 days. Not a performance measure.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No pull requests were opened in the last 30 days.</p>
      ) : (
        <Table fade label="Review balance">
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Reviews given</TableHead>
              <TableHead className="text-right">Reviews received</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.login}>
                <TableCell className="font-mono text-[13px]">{r.login}</TableCell>
                <TableCell className="tabular text-right">{r.given}</TableCell>
                <TableCell className="tabular text-right">{r.received}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Disclosure>
  );
}

/** Depth 1, 2 or 3 of the folder tree (`?depth=`). */
export function DepthToggle({
  value,
  onChange,
}: {
  value: OwnershipDepth;
  onChange: (depth: OwnershipDepth) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      value={String(value)}
      onValueChange={(v) => {
        const next = OWNERSHIP_DEPTHS.find((d) => String(d) === v);
        if (next) onChange(next);
      }}
      size="sm"
      spacing={0.5}
      aria-label="Folder depth"
      className="rounded-full border border-border bg-card p-0.5"
    >
      {OWNERSHIP_DEPTHS.map((d) => (
        <ToggleGroupItem
          key={d}
          value={String(d)}
          aria-label={`Depth ${d}`}
          className="h-7 rounded-full px-3 font-mono text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
        >
          {d}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * Ownership as folder risk (spec 4.4): folders known by the fewest people
 * first, then the busiest. No per-person totals, no ranking of people.
 */
export function OwnershipView({
  scan,
  reviewBalance,
}: {
  scan: CodeScanViewDto;
  reviewBalance: ReviewBalanceDto[];
}) {
  const [shown, setShown] = useState(PAGE);
  const left = scan.folders.length - shown;
  return (
    <div className="space-y-5">
      {scan.folders.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No ownership yet"
          description="No commits in the last 90 days."
          headingLevel={3}
        />
      ) : (
        <div>
          <ul
            aria-label="Folders by risk"
            className="-mx-5 divide-y divide-border border-y border-border sm:-mx-6"
          >
            {scan.folders.slice(0, shown).map((f) => (
              <FolderRow key={f.path} folder={f} avatars={scan.avatars} />
            ))}
          </ul>
          {left > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-3"
              onClick={() => setShown((n) => n + PAGE)}
            >
              Show more ({left} left)
            </Button>
          ) : null}
        </div>
      )}
      <ReviewBalance rows={reviewBalance} />
    </div>
  );
}
