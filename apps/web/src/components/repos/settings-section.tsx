import type { ReactNode } from 'react';

/**
 * A numbered section of the Settings tab: index, serif title and a short
 * description on the left, the controls on the right (stacked on phones).
 * `id` is the anchor (`#budget`, `#digest`).
 */
export function SettingsSection({
  id,
  index,
  title,
  description,
  children,
}: {
  id?: string;
  index: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id ?? index}-title`}
      className="grid scroll-mt-28 gap-5 border-t border-border py-9 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12"
    >
      <div className="space-y-2">
        <p className="eyebrow">{index}</p>
        <h2 id={`${id ?? index}-title`} className="display text-3xl">
          {title}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
