import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";

function themeInitial(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(themeInitial);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* stockage indisponible : le choix n'est simplement pas memorise */
    }
  }, [theme]);

  const basculer = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return [theme, basculer];
}

/** Couleurs des graphiques (Recharts ne lit pas les classes Tailwind). */
export interface Couleurs {
  principal: string;
  secondaire: string;
  accent: string;
  neutre: string;
  grille: string;
  texte: string;
  fondInfobulle: string;
  bonne: string;
  mauvaise: string;
  notes: string[]; // 1 etoile -> 5 etoiles
}

export const COULEURS: Record<Theme, Couleurs> = {
  light: {
    principal: "#4f46e5",
    secondaire: "#0d9488",
    accent: "#d97706",
    neutre: "#94a3b8",
    grille: "#e2e8f0",
    texte: "#475569",
    fondInfobulle: "#ffffff",
    bonne: "#059669",
    mauvaise: "#dc2626",
    notes: ["#dc2626", "#ea580c", "#ca8a04", "#65a30d", "#059669"],
  },
  dark: {
    principal: "#818cf8",
    secondaire: "#2dd4bf",
    accent: "#fbbf24",
    neutre: "#64748b",
    grille: "#1e293b",
    texte: "#94a3b8",
    fondInfobulle: "#0f172a",
    bonne: "#34d399",
    mauvaise: "#f87171",
    notes: ["#f87171", "#fb923c", "#facc15", "#a3e635", "#34d399"],
  },
};
