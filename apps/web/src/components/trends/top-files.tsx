import Link from 'next/link';
import { splitFullName, type InsightRange } from '@revo/shared';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { formatInt } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { TrendsDto } from '~/types/trends';

const plural = (n: number, word: string) => `${formatInt(n)} ${word}${n === 1 ? '' : 's'}`;

/**
 * "Most flagged files": the 10 files with the most confirmed findings, ranked,
 * with a severity-split rule; the file links to the repo's hotspots (Code health
 * is not windowed), the repo name to its page (same window).
 */
export function TopFiles({ files, range }: { files: TrendsDto['topFiles']; range: InsightRange }) {
  const max = Math.max(1, ...files.map((f) => f.findings));
  return (
    <ol className="grid lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5 lg:gap-x-12">
      {files.map((f, i) => {
        const minors = f.findings - f.blockers - f.majors;
        return (
          <li
            key={`${f.repoId}:${f.file}`}
            className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-border py-3 last:border-0 lg:[&:nth-child(5)]:border-0"
          >
            <span
              className={cn(
                'display tabular text-2xl leading-none',
                i < 3 ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="truncate font-mono text-[13px]">
                <Link
                  href={`${repoPageHref(f.repoId, { tab: 'health' })}#hotspots`}
                  title={`${f.file}: see it among the hotspots of ${splitFullName(f.repoFullName).name}`}
                  className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {f.file}
                </Link>
              </p>
              <div
                className="mt-2 flex h-1.5 gap-px overflow-hidden rounded-full"
                aria-hidden="true"
                style={{ width: `${(f.findings / max) * 100}%` }}
              >
                {f.blockers > 0 ? <span className="bg-sev-blocker" style={{ flexGrow: f.blockers }} /> : null}
                {f.majors > 0 ? <span className="bg-sev-major" style={{ flexGrow: f.majors }} /> : null}
                {minors > 0 ? <span className="bg-sev-minor" style={{ flexGrow: minors }} /> : null}
              </div>
              <p className="mt-1.5 flex min-w-0 flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                <Link
                  href={repoPageHref(f.repoId, { range })}
                  className="hit-area rounded-sm font-mono text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {splitFullName(f.repoFullName).name}
                </Link>
                {f.blockers > 0 ? <span>· {plural(f.blockers, 'blocker')}</span> : null}
                {f.majors > 0 ? <span>· {plural(f.majors, 'major')}</span> : null}
                {minors > 0 ? <span>· {plural(minors, 'minor')}</span> : null}
              </p>
            </div>
            <span
              className="display tabular text-[1.75rem] leading-none"
              aria-label={plural(f.findings, 'finding')}
            >
              {f.findings}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
