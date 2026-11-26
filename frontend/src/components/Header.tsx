import type { Theme } from "../theme";

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-9 w-9 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-marque-600" />
      <rect x="7" y="17" width="4" height="8" rx="1" fill="white" />
      <rect x="14" y="11" width="4" height="14" rx="1" fill="white" />
      <rect x="21" y="6" width="4" height="19" rx="1" fill="white" />
    </svg>
  );
}

export default function Header({ theme, basculer }: { theme: Theme; basculer: () => void }) {
  const sombre = theme === "dark";
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/85 backdrop-blur dark:border-slate-800 dark:bg-slate-950/85">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
        <Logo />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold leading-tight tracking-tight sm:text-lg">
            OlistBI <span className="font-normal text-slate-500 dark:text-slate-400">· Tableau de bord e-commerce</span>
          </h1>
          <p className="hidden truncate text-xs text-slate-500 dark:text-slate-400 sm:block">
            Pipeline conteneurisé : ETL → entrepôt PostgreSQL → prévision → API
          </p>
        </div>
        <button
          type="button"
          onClick={basculer}
          aria-label={sombre ? "Activer le mode clair" : "Activer le mode sombre"}
          title={sombre ? "Mode clair" : "Mode sombre"}
          className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-marque-500/40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {sombre ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}
