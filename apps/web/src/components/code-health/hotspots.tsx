'use client';

import { ArrowDown2, DocumentCode } from 'iconsax-react';
import Link from 'next/link';
import { useState } from 'react';
import { HOTSPOT_QUADRANT_DESCRIPTIONS, HOTSPOT_QUADRANT_LABELS, type HotspotQuadrant } from '@revo/shared';
import { EmptyState } from '~/components/shared/empty-state';
import { Button } from '~/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { cn } from '~/lib/utils';
import type { CodeScanViewDto, HotspotDto } from '~/types/code-health';
import { HotspotScatter } from './hotspot-scatter';
import { basename, churnText, dirname, findingsText } from './hotspot-text';

/** Rows shown first, and added by each "Show more". */
const PAGE = 20;

const QUADRANT_CLASSES: Record<HotspotQuadrant, string> = {
  hotspot: 'border-warn/30 bg-warn-soft text-warn-ink',
  busy: 'border-border text-ink-soft',
  complex: 'border-border text-ink-soft',
  calm: 'border-border text-muted-foreground',
};

/** The quadrant in words, never colour alone. */
function QuadrantChip({ quadrant }: { quadrant: HotspotQuadrant }) {
  return (
    <span
      title={HOTSPOT_QUADRANT_DESCRIPTIONS[quadrant]}
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs whitespace-nowrap',
        QUADRANT_CLASSES[quadrant],
      )}
    >
      {HOTSPOT_QUADRANT_LABELS[quadrant]}
    </span>
  );
}

/** Revo findings on the file; a popover lists up to 3 pull requests with them. */
function FindingsLink({ file }: { file: HotspotDto }) {
  const { count, prs } = file.findings;
  if (count === 0) return <span className="text-xs text-muted-foreground">{findingsText(0)}</span>;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="-ml-2.5 font-medium text-accent-brand-ink"
          aria-label={`${findingsText(count)} on ${file.path}`}
        >
          {findingsText(count)}
          <ArrowDown2 className="size-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] gap-2 rounded-2xl">
        <p className="text-xs text-muted-foreground">Pull requests where Revo raised them</p>
        <ul className="space-y-1">
          {prs.map((pr) => (
            <li key={pr.id}>
              <Link
                href={`/prs/${pr.id}`}
                className="flex min-w-0 gap-2 rounded-md px-1.5 py-1 text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="tabular shrink-0 font-mono text-muted-foreground">#{pr.number}</span>
                <span className="truncate">{pr.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** A path cut in the middle: the folders shrink, the file name stays whole. */
function MiddlePath({ path }: { path: string }) {
  return (
    <span className="flex min-w-0 font-mono text-[13px]" title={path}>
      <span className="truncate text-muted-foreground">{dirname(path)}</span>
      <span className="shrink-0 text-foreground">{basename(path)}</span>
    </span>
  );
}

function HotspotRow({ file, rank }: { file: HotspotDto; rank: number }) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-5 py-3 sm:grid-cols-[2rem_minmax(0,1fr)_10rem_6rem] sm:px-6">
      <span className="tabular font-mono text-xs text-muted-foreground">{rank}</span>
      <span className="min-w-0">
        <MiddlePath path={file.path} />
        <span className="tabular mt-0.5 block font-mono text-xs text-muted-foreground">
          {churnText(file.commits, file.complexity)}
        </span>
      </span>
      <span className="col-start-2 sm:col-start-auto">
        <FindingsLink file={file} />
      </span>
      <span className="col-start-2 sm:col-start-auto sm:justify-self-end">
        <QuadrantChip quadrant={file.quadrant} />
      </span>
    </li>
  );
}

/** Ranked list (the phone view and the accessible fallback of the chart): top 20, then 20 more per click. */
function HotspotList({ files }: { files: HotspotDto[] }) {
  const [shown, setShown] = useState(PAGE);
  const left = files.length - shown;
  return (
    <div>
      <ol
        aria-label="Files by hotspot rank"
        className="-mx-5 divide-y divide-border border-y border-border sm:-mx-6"
      >
        {files.slice(0, shown).map((file, i) => (
          <HotspotRow key={file.path} file={file} rank={i + 1} />
        ))}
      </ol>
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
  );
}

/** Hotspots of the last code scan: the scatter (from 640 px) and the ranked list. */
export function HotspotsView({ scan }: { scan: CodeScanViewDto }) {
  if (scan.hotspots.length === 0)
    return (
      <EmptyState
        icon={DocumentCode}
        title="No hotspots"
        description="No source files changed in the last 90 days."
        headingLevel={3}
      />
    );
  return (
    <div className="space-y-6">
      <HotspotScatter scan={scan} />
      <HotspotList files={scan.hotspots} />
    </div>
  );
}
