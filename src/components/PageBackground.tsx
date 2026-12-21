export type BackgroundVariant =
  | 'chat'
  | 'restaurants'
  | 'cart'
  | 'orders'
  | 'trustshield'
  | 'lab'
  | 'account'
  | 'auth';

const VARIANT_CONFIG: Record<
  BackgroundVariant,
  {
    base: string;
    orbA: string;
    orbB: string;
    orbC: string;
    showGrid?: boolean;
    gridOpacity?: string;
  }
> = {
  chat: {
    base: 'bg-gradient-to-br from-[#f8fafc] via-[#fffaf5] to-[#f0fdfa]',
    orbA: 'bg-amber-300/20',
    orbB: 'bg-teal-300/20',
    orbC: 'bg-orange-200/20',
  },
  restaurants: {
    base: 'bg-gradient-to-br from-[#fffcf7] via-[#f8fafc] to-[#fff5ec]',
    orbA: 'bg-orange-300/20',
    orbB: 'bg-amber-200/25',
    orbC: 'bg-rose-200/15',
  },
  cart: {
    base: 'bg-gradient-to-br from-[#f8fafc] via-[#fffbf6] to-[#f1f5f9]',
    orbA: 'bg-amber-300/15',
    orbB: 'bg-teal-300/15',
    orbC: 'bg-slate-300/20',
  },
  orders: {
    base: 'bg-gradient-to-br from-[#f8fafc] via-[#f4f8ff] to-[#f0fdfa]',
    orbA: 'bg-blue-200/25',
    orbB: 'bg-teal-200/20',
    orbC: 'bg-indigo-200/15',
    showGrid: true,
    gridOpacity: 'opacity-[0.22]',
  },
  trustshield: {
    base: 'bg-gradient-to-br from-[#f0fdfa] via-[#f8fafc] to-[#eff6ff]',
    orbA: 'bg-teal-300/20',
    orbB: 'bg-sky-200/25',
    orbC: 'bg-emerald-200/15',
    showGrid: true,
    gridOpacity: 'opacity-[0.3]',
  },
  lab: {
    base: 'bg-gradient-to-br from-[#f1f5f9] via-[#f8fafc] to-[#eef2ff]',
    orbA: 'bg-indigo-300/20',
    orbB: 'bg-teal-300/15',
    orbC: 'bg-amber-200/15',
    showGrid: true,
    gridOpacity: 'opacity-[0.35]',
  },
  account: {
    base: 'bg-gradient-to-br from-[#f8fafc] via-[#f9fafb] to-[#f0f9ff]',
    orbA: 'bg-sky-200/20',
    orbB: 'bg-amber-200/15',
    orbC: 'bg-slate-300/20',
  },
  auth: {
    base: 'bg-gradient-to-br from-[#070d1a] via-[#0f172a] to-[#1b1929]',
    orbA: 'bg-amber-500/20',
    orbB: 'bg-teal-500/20',
    orbC: 'bg-orange-500/15',
    showGrid: true,
    gridOpacity: 'opacity-[0.14]',
  },
};

/**
 * Reusable, GPU-friendly, low-opacity animated ambient background.
 * Always sits behind content with pointer-events-none and honors prefers-reduced-motion.
 */
export function PageBackground({ variant }: { variant: BackgroundVariant }) {
  const cfg = VARIANT_CONFIG[variant];
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 overflow-hidden -z-10 ${cfg.base}`}
    >
      {cfg.showGrid && (
        <div
          className={`absolute inset-0 bg-ambient-grid animate-grid-drift ${cfg.gridOpacity ?? 'opacity-20'}`}
        />
      )}
      <div
        className={`absolute -top-24 -left-24 h-96 w-96 rounded-full blur-3xl animate-orb-a ${cfg.orbA}`}
      />
      <div
        className={`absolute top-1/3 -right-28 h-[26rem] w-[26rem] rounded-full blur-3xl animate-orb-b ${cfg.orbB}`}
      />
      <div
        className={`absolute -bottom-32 left-1/3 h-80 w-80 rounded-full blur-3xl animate-orb-c ${cfg.orbC}`}
      />
    </div>
  );
}
