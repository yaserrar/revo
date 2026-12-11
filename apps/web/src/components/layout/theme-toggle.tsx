'use client';

import { Moon, Sun1 } from 'iconsax-react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';

/** Switches between light and dark. Both icons render; CSS shows the right one, so no hydration flash. */
export function ThemeToggle({ withTooltip = true }: { withTooltip?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  // Controlled so the tooltip closes as soon as focus or the pointer leaves the button.
  const [tipOpen, setTipOpen] = useState(false);
  const next = resolvedTheme === 'dark' ? 'light' : 'dark';
  const button = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Toggle colour theme"
      onClick={() => setTheme(next)}
      onBlur={() => setTipOpen(false)}
    >
      <Sun1 className="size-[18px] dark:hidden" />
      <Moon className="hidden size-[18px] dark:block" />
    </Button>
  );
  if (!withTooltip) return button;
  return (
    <Tooltip open={tipOpen} onOpenChange={setTipOpen} disableHoverableContent>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>Light or dark</TooltipContent>
    </Tooltip>
  );
}
