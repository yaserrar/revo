'use client';

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown2, ArrowUp2 } from 'iconsax-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { SEVERITIES, SKIP_REASON_LABELS, type PullRequestSummaryDto } from '@revo/shared';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { CheckMark, PrStateChip, ReviewStatusChip, severityCountsText } from '~/components/revo/chips';
import { ScoreBadge } from '~/components/revo/score-badge';
import { SEVERITY_CLASSES } from '~/components/revo/tone';
import { UserAvatar } from '~/components/shared/user-avatar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatRelative } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { PR_SORTS } from './use-pr-query';

type Sort = (typeof PR_SORTS)[number];

type Meta = { headClass?: string; cellClass?: string; sortKey?: Sort };

/** The first click on a column: lowest scores first (the ones to look at), newest otherwise. */
const FIRST_DIR: Record<Sort, 'asc' | 'desc'> = { score: 'asc', lastReviewed: 'desc', number: 'desc' };

const repoName = (fullName: string) => fullName.split('/')[1] ?? fullName;

/** Whole-row link: the title's `::after` covers the row, so other links sit above it (`relative z-10`). */
const ROW_LINK =
  "font-medium outline-none after:absolute after:inset-0 after:content-[''] hover:underline hover:decoration-border hover:underline-offset-4 focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";

function RepoLink({ repo, className }: { repo: PullRequestSummaryDto['repo']; className?: string }) {
  return (
    <Link
      href={repoPageHref(repo.id)}
      title={repo.fullName}
      className={cn(
        'hit-area relative z-10 rounded-sm font-mono text-xs text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        className,
      )}
    >
      {repoName(repo.fullName)}
    </Link>
  );
}

/** Score in the check's colour (a failed check is red, spec D3) and the pass/fail mark. */
function ScoreCell({ row }: { row: PullRequestSummaryDto }) {
  const r = row.latestReview;
  const done = r?.status === 'done';
  return (
    <span className="inline-flex items-center gap-1.5">
      <ScoreBadge
        score={done ? r.score : null}
        passed={done ? r.passed : undefined}
        checkPassed={done ? r.checkPassed : undefined}
        blockers={done ? row.severityCounts.blocker : undefined}
      />
      {done ? <CheckMark passed={r.checkPassed} /> : null}
    </span>
  );
}

function columns(now: Date): ColumnDef<PullRequestSummaryDto>[] {
  return [
    {
      id: 'score',
      header: 'Score',
      meta: { headClass: 'w-28 pl-5', cellClass: 'pl-5', sortKey: 'score' } satisfies Meta,
      cell: ({ row }) => <ScoreCell row={row.original} />,
    },
    {
      id: 'title',
      header: 'Pull request',
      meta: { cellClass: 'whitespace-normal', sortKey: 'number' } satisfies Meta,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="min-w-0">
            <Link href={`/prs/${p.id}`} className={cn('block truncate', ROW_LINK)}>
              {p.title}
            </Link>
            <p className="mt-1 truncate font-mono text-xs text-ink-soft">
              #{p.number}
              <span className="xl:hidden"> · {p.author}</span>
            </p>
          </div>
        );
      },
    },
    {
      id: 'repo',
      header: 'Repo',
      meta: { headClass: 'w-32', cellClass: 'truncate' } satisfies Meta,
      cell: ({ row }) => <RepoLink repo={row.original.repo} />,
    },
    {
      id: 'author',
      header: 'Author',
      meta: { headClass: 'hidden w-40 xl:table-cell', cellClass: 'hidden xl:table-cell' } satisfies Meta,
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-2 font-mono text-xs text-ink-soft">
          <UserAvatar
            login={row.original.author}
            src={row.original.authorAvatarUrl}
            size="sm"
            className="size-5"
          />
          <span className="truncate">{row.original.author}</span>
        </span>
      ),
    },
    {
      id: 'findings',
      header: 'Findings',
      meta: { headClass: 'w-44', cellClass: 'whitespace-normal' } satisfies Meta,
      cell: ({ row }) => <FindingsSummary row={row.original} />,
    },
    {
      id: 'state',
      header: 'State',
      meta: { headClass: 'w-24' } satisfies Meta,
      cell: ({ row }) => <PrStateChip state={row.original.state} draft={row.original.draft} />,
    },
    {
      id: 'lastReviewed',
      header: 'Reviewed',
      meta: {
        headClass: 'w-28 pr-5 text-right',
        cellClass: 'tabular pr-5 text-right font-mono text-xs whitespace-nowrap text-ink-soft',
        sortKey: 'lastReviewed',
      } satisfies Meta,
      cell: ({ row }) => <ReviewedAt at={row.original.lastReviewedAt} now={now} />,
    },
  ];
}

function ReviewedAt({ at, now }: { at: string | null; now: Date }) {
  return at ? <time dateTime={at}>{formatRelative(at, now)}</time> : <>—</>;
}

/** Confirmed findings per severity; a zero is a dash for the eye, the sentence says it in full. */
function FindingsTally({ counts }: { counts: PullRequestSummaryDto['severityCounts'] }) {
  if (counts.blocker + counts.major + counts.minor === 0)
    return <span className="font-mono text-xs text-ink-soft">No findings</span>;
  return (
    <span className="tabular inline-flex items-center gap-3 font-mono text-xs">
      <span className="sr-only">{severityCountsText(counts)}</span>
      {SEVERITIES.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5" aria-hidden="true">
          <span
            className={cn('size-2 rounded-[2px]', SEVERITY_CLASSES[s].dot, counts[s] === 0 && 'opacity-35')}
          />
          <span className={counts[s] === 0 ? 'text-muted-foreground' : 'text-foreground'}>
            {counts[s] === 0 ? '–' : counts[s]}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * The latest review's findings, or why there is no score. A skip shows a short
 * chip and its reason as wrapping text; a draft skip leaves the reason to the
 * state's single "Draft" chip.
 */
function FindingsSummary({ row }: { row: PullRequestSummaryDto }) {
  const r = row.latestReview;
  if (!r) return <span className="font-mono text-xs text-ink-soft">Not reviewed</span>;
  if (r.status === 'done') return <FindingsTally counts={row.severityCounts} />;
  if (r.status !== 'skipped') return <ReviewStatusChip status={r.status} stale={r.stale} />;
  const reason = r.skipReason && !(r.skipReason === 'draft' && row.draft) ? r.skipReason : null;
  return (
    <span className="flex flex-col items-start gap-1">
      <ReviewStatusChip status="skipped" />
      {reason ? <span className="text-xs text-ink-soft">{SKIP_REASON_LABELS[reason]}</span> : null}
    </span>
  );
}

/** Phones and tablets (below 900 px): one card per PR with the same facts as a table row. */
function PrCards({ rows, now }: { rows: PullRequestSummaryDto[]; now: Date }) {
  return (
    <ul className="divide-y divide-border tablet:hidden" aria-label="Pull requests">
      {rows.map((p) => (
        <li key={p.id} className="relative flex items-start gap-3 px-4 py-4 sm:px-5">
          {/* One width for "—" and "100 ✓", so every title starts on the same line. */}
          <span className="w-21 shrink-0 pt-0.5">
            <ScoreCell row={p} />
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Link href={`/prs/${p.id}`} className={cn('block break-words', ROW_LINK)}>
              {p.title}
            </Link>
            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-xs text-ink-soft">
              <RepoLink repo={p.repo} />
              <span aria-hidden="true">·</span>
              <span>#{p.number}</span>
              <span aria-hidden="true">·</span>
              <span className="max-w-full truncate">{p.author}</span>
              {p.lastReviewedAt ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    <span className="sr-only">Reviewed </span>
                    <ReviewedAt at={p.lastReviewedAt} now={now} />
                  </span>
                </>
              ) : null}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5">
              <PrStateChip state={p.state} draft={p.draft} />
              <FindingsSummary row={p} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Server-sorted, server-paginated PR list: a table from 900 px (TanStack Table, manual mode), cards below. */
export function PrTable({
  rows,
  sort,
  dir,
  onSort,
  busy,
}: {
  rows: PullRequestSummaryDto[];
  sort: Sort;
  dir: 'asc' | 'desc';
  onSort: (sort: Sort, dir: 'asc' | 'desc') => void;
  busy: boolean;
}) {
  const now = useMemo(() => new Date(), []);
  const cols = useMemo(() => columns(now), [now]);
  const sorting: SortingState = [{ id: sort, desc: dir === 'desc' }];
  // TanStack Table returns fresh functions each render, so the React Compiler skips this component (expected).
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns: cols,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    state: { sorting },
    getRowId: (r) => r.id,
  });

  return (
    <div
      className={cn(
        'overflow-hidden rounded-3xl border border-border bg-card shadow-card transition-opacity',
        busy && 'opacity-70',
      )}
      aria-busy={busy}
    >
      <PrCards rows={rows} now={now} />
      <div className="max-tablet:hidden">
        <Table fade label="Pull requests" className="table-fixed">
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const meta = header.column.columnDef.meta as Meta | undefined;
                  const key = meta?.sortKey;
                  const active = key === sort;
                  return (
                    <TableHead
                      key={header.id}
                      className={cn('h-11', meta?.headClass)}
                      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {key ? (
                        <button
                          type="button"
                          aria-label={`${String(header.column.columnDef.header)}, sort`}
                          onClick={() =>
                            onSort(key, active ? (dir === 'desc' ? 'asc' : 'desc') : FIRST_DIR[key])
                          }
                          className={cn(
                            'hit-area inline-flex items-center gap-1 rounded-md transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                            active && 'text-foreground',
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {active ? (
                            dir === 'asc' ? (
                              <ArrowUp2 className="size-3" />
                            ) : (
                              <ArrowDown2 className="size-3" />
                            )
                          ) : null}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id} className="relative">
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as Meta | undefined;
                  return (
                    <TableCell key={cell.id} className={cn('py-4', meta?.cellClass)}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
