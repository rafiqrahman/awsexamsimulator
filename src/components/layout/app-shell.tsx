"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Compass,
  Cpu,
  Database,
  GraduationCap,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Library,
  Moon,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/exam/setup", label: "Mock Exam", icon: ClipboardCheck },
  { href: "/study", label: "Study", icon: GraduationCap },
  { href: "/study/guided", label: "Guided", icon: Compass },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/admin/questions", label: "Bank", icon: Library },
  { href: "/admin/generate", label: "Generate", icon: Cpu },
  { href: "/settings/providers", label: "AI Keys", icon: KeyRound },
  { href: "/settings/data", label: "Data", icon: Database },
  { href: "/help", label: "Help", icon: HelpCircle },
];

const THEME_KEY = "saa-sim-theme";
const themeListeners = new Set<() => void>();

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function getThemeSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(THEME_KEY) === "dark";
}

function getThemeServerSnapshot(): boolean {
  return false;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const dark = React.useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot
  );

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  function toggleTheme() {
    const next = !dark;
    window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
    for (const listener of themeListeners) {
      listener();
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"
            >
              <BookOpen className="h-5 w-5 text-[#1e3a5f] dark:text-blue-400" aria-hidden="true" />
              <span>SAA-C03 Simulator</span>
              <span className="hidden rounded border border-slate-300 px-1.5 py-0.5 text-[11px] font-normal text-slate-600 sm:inline dark:border-slate-700 dark:text-slate-400">
                Independent Practice
              </span>
            </Link>

            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  (item.href !== "/dashboard" &&
                    item.href !== "/study" &&
                    pathname?.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors lg:text-sm lg:px-2.5",
                      active
                        ? "bg-slate-100 text-[#1e3a5f] dark:bg-slate-800 dark:text-blue-300"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden xl:inline">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>

      <footer className="border-t border-slate-200 bg-white py-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            AWS-style independent practice simulator (SAA-C03 Exam Guide Rev 1.1). Not affiliated
            with or endorsed by Amazon Web Services or Pearson VUE.
          </p>
          <p>
            Official AWS passing score 720 is a scaled score, not 72% raw. Localhost only
            (127.0.0.1).
          </p>
        </div>
      </footer>
    </div>
  );
}
