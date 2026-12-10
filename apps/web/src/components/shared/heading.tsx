import type { ReactNode } from 'react';

export type HeadingLevel = 1 | 2 | 3 | 4;

const TAGS = { 1: 'h1', 2: 'h2', 3: 'h3', 4: 'h4' } as const;

/** A heading whose level comes from where it sits on the page (EmptyState, ErrorState, NotFoundView). */
export function Heading({
  level,
  className,
  children,
}: {
  level: HeadingLevel;
  className?: string;
  children: ReactNode;
}) {
  const Tag = TAGS[level];
  return <Tag className={className}>{children}</Tag>;
}
