import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileText,
  FolderOpen,
  LogIn,
  LogOut,
  Mic,
  Scissors,
  Upload,
} from 'lucide-react';
import { AuthUser } from '../types';

export type WorkspaceTab = 'library' | 'studio' | 'podcast' | 'transcript' | 'exports';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  hasActiveProject: boolean;
  exportCount: number;
  clipCount: number;
  onUploadClick: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export function TopBar({
  activeTab,
  onTabChange,
  hasActiveProject,
  exportCount,
  clipCount,
  onUploadClick,
  user,
  onOpenAuth,
  onSignOut,
}: TopBarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [accountMenuOpen]);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    shortLabel: string;
    icon: typeof FolderOpen;
    disabled?: boolean;
  }> = [
    { id: 'library', label: 'Library', shortLabel: 'Library', icon: FolderOpen },
    {
      id: 'studio',
      label: clipCount > 0 ? `Studio (${clipCount})` : 'Studio',
      shortLabel: clipCount > 0 ? `Studio (${clipCount})` : 'Studio',
      icon: Scissors,
      disabled: !hasActiveProject,
    },
    {
      id: 'podcast',
      label: 'Podcast Studio',
      shortLabel: 'Podcast',
      icon: Mic,
    },
    {
      id: 'transcript',
      label: 'Transcript',
      shortLabel: 'Transcript',
      icon: FileText,
      disabled: !hasActiveProject,
    },
    {
      id: 'exports',
      label: exportCount > 0 ? `Exports (${exportCount})` : 'Exports',
      shortLabel: exportCount > 0 ? `Exports (${exportCount})` : 'Exports',
      icon: Download,
    },
  ];

  const userInitial = (user?.name?.trim()?.[0] || user?.email?.[0] || 'U').toUpperCase();

  return (
    <>
      <header className="h-12 md:h-14 border-b border-zinc-200 bg-white px-4 md:px-6 flex items-center justify-between gap-3 md:gap-8 shrink-0">
        {/* Zone 1: Monochrome Wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('library')}
          className="flex items-center gap-2.5 text-base md:text-lg font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 rounded-md px-1 cursor-pointer"
        >
          <span className="w-7 h-7 rounded-md bg-zinc-950 text-white flex items-center justify-center shrink-0">
            <Scissors className="w-3.5 h-3.5 stroke-[2.4]" aria-hidden="true" />
          </span>
          <span className="font-display">KlipCut</span>
        </button>

        {/* Zone 2: Clean single-line text nav links (Desktop) */}
        <nav aria-label="Primary Workspace" className="hidden md:flex items-center gap-7 overflow-x-auto">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                onClick={() => onTabChange(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 tabular-nums ${
                  item.disabled
                    ? 'text-zinc-300 cursor-not-allowed'
                    : isActive
                    ? 'text-zinc-950 font-semibold cursor-pointer'
                    : 'text-zinc-500 hover:text-zinc-950 cursor-pointer'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-zinc-950"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Account Sign-In / Profile + Primary Upload CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-900 transition-colors cursor-pointer min-h-[36px] md:min-h-0"
              >
                <span className="w-5 h-5 rounded-md bg-zinc-950 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {userInitial}
                </span>
                <span className="hidden sm:inline max-w-[110px] truncate">{user.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-zinc-200 bg-white shadow-lg p-3 z-50 space-y-2.5">
                  <div className="space-y-0.5 border-b border-zinc-100 pb-2">
                    <p className="text-xs font-semibold text-zinc-950 truncate">{user.name}</p>
                    <p className="text-[11px] text-zinc-500 truncate">{user.email}</p>
                    <p className="text-[10px] font-medium text-emerald-700 pt-0.5">
                      Presets &amp; settings saved to account
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-700 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] md:min-h-0"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}

          <button
            type="button"
            onClick={onUploadClick}
            className="inline-flex items-center gap-1.5 md:gap-2 px-3.5 md:px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 active:scale-[0.98] text-white text-xs font-semibold transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 cursor-pointer min-h-[36px] md:min-h-0"
          >
            <Upload className="w-3.5 h-3.5 stroke-[2.3]" aria-hidden="true" />
            <span>Upload Video</span>
          </button>
        </div>
      </header>

      {/* Mobile Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile Workspace Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-zinc-200 grid grid-cols-5 items-center px-1"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => onTabChange(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                item.disabled
                  ? 'text-zinc-300 cursor-not-allowed'
                  : isActive
                  ? 'text-zinc-950 font-semibold bg-zinc-100'
                  : 'text-zinc-500 active:bg-zinc-100'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] leading-none tracking-tight">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
