import { cn } from 'cn';
import Image from 'next/image';
import { BRAND } from '@/lib/brand';

/**
 * The official Avon Fitness logo. Give it a height class (h-8, h-10...); the width follows the
 * logo's own proportions, so it is never stretched. "on" is the background it sits on.
 */
export function BrandLogo({
  on = 'light',
  className,
  priority,
}: {
  /** "theme" follows light/dark mode: red logo on light pages, white logo on dark ones. */
  on?: 'light' | 'dark' | 'theme';
  className?: string;
  priority?: boolean;
}) {
  if (on === 'theme') {
    return (
      <>
        <BrandLogo on="light" priority={priority} className={cn(className, 'dark:hidden')} />
        <BrandLogo on="dark" priority={priority} className={cn(className, 'hidden dark:block')} />
      </>
    );
  }
  return (
    <Image
      src={on === 'dark' ? BRAND.logo.dark : BRAND.logo.light}
      alt={BRAND.shortName}
      width={BRAND.logo.width}
      height={BRAND.logo.height}
      priority={priority}
      // The official files are small; serve them as they are (no re-encoding that could drop transparency).
      unoptimized
      className={cn('h-8 w-auto select-none', className)}
      draggable={false}
    />
  );
}
