/**
 * Brand of this installation: Avon Fitness Maharashtra. Logos are the official files from
 * avonfitnessmaharashtra.in (apps/web/public/brand); colours live in app/globals.css.
 */
export const BRAND = {
  name: 'Avon Fitness Maharashtra',
  shortName: 'Avon Fitness',
  region: 'Maharashtra',
  subtitle: 'CRM & Business Management System',
  logo: {
    /** Red logo, for white and light backgrounds. */
    light: '/brand/avon-fitness-logo.webp',
    /** White logo, for black and dark backgrounds. */
    dark: '/brand/avon-fitness-logo-white.webp',
    width: 600,
    height: 284,
  },
} as const;
