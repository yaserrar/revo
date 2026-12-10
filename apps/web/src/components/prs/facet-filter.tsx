'use client';

import type { Icon } from 'iconsax-react';
import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '~/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { cn } from '~/lib/utils';

export type FacetOption = { value: string; label: string; icon?: ReactNode };

/** Plain substring match on the label (item values are ids, which must never match by accident). */
function matchLabel(value: string, search: string, keywords?: string[]): number {
  const text = (keywords?.length ? keywords.join(' ') : value).toLowerCase();
  return text.includes(search.trim().toLowerCase()) ? 1 : 0;
}

/**
 * Multi-select filter in a popover. Focus lands in the filter input, so the
 * arrows move through the options and Enter toggles one (spec F11). Items are
 * keyed by id (two repos may share a name) and matched by label.
 */
export function FacetFilter({
  title,
  icon: TitleIcon,
  placeholder,
  options,
  selected,
  onChange,
}: {
  title: string;
  icon: Icon;
  /** Filter input placeholder, e.g. "Filter repos". */
  placeholder: string;
  options: FacetOption[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const set = new Set(selected);
  const toggle = (value: string) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(options.filter((o) => next.has(o.value)).map((o) => o.value));
  };
  const chosen = options.filter((o) => set.has(o.value));
  const name = title.toLowerCase();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={chosen.length > 0 ? `${title} filter, ${chosen.length} selected` : `${title} filter`}
          className={cn(
            'h-9 max-w-full gap-1.5 border-dashed',
            chosen.length > 0 && 'border-solid border-foreground/30',
          )}
        >
          <TitleIcon className="icon-crisp size-4" />
          {title}
          {chosen[0] ? (
            <span className="flex min-w-0 items-center gap-1 text-ink-soft">
              <span aria-hidden="true">·</span>
              <span className="max-w-28 truncate text-foreground">{chosen[0].label}</span>
              {chosen.length > 1 ? <span className="tabular">+{chosen.length - 1}</span> : null}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start" aria-label={`Filter by ${name}`}>
        <Command filter={matchLabel}>
          <CommandInput placeholder={placeholder} aria-label={placeholder} />
          <CommandList>
            <CommandEmpty>No {name} matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.value}
                  keywords={[o.label]}
                  onSelect={() => toggle(o.value)}
                  data-checked={set.has(o.value)}
                >
                  {o.icon}
                  <span className="truncate">{o.label}</span>
                  {set.has(o.value) ? <span className="sr-only">(selected)</span> : null}
                </CommandItem>
              ))}
            </CommandGroup>
            {chosen.length > 0 ? (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem
                    value={`clear ${name}`}
                    onSelect={() => onChange([])}
                    className="justify-center text-muted-foreground"
                  >
                    Clear {name}
                  </CommandItem>
                </CommandGroup>
              </>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
