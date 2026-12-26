import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LogOut,
  Menu,
  X,
  Home,
  Search,
  Bell,
  ArrowLeft,
  ChevronRight,
  UserCheck,
  Inbox,
  FileCheck2,
  Megaphone,
  type LucideIcon,
} from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import { Avatar } from './Avatar';

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  alertCount?: number; // Red notification badge for new announcements/pending approvals
}

export interface PortalNotificationItem {
  id: string;
  title: string;
  secondaryText?: string;
  subtitle: string;
  category: 'Approval' | 'Inquiry' | 'Result' | 'Notice' | string;
  targetTab: string;
  tone?: 'red' | 'amber' | 'purple' | 'green' | 'blue';
  timeLabel?: string;
}

interface PortalLayoutProps {
  portalName: string;
  userName: string;
  userEmail?: string;
  userRoleLabel: string;
  userPhotoUrl?: string;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onLogout: () => void;
  onBackHome: () => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
  unreadNoticesCount?: number;
  notifications?: PortalNotificationItem[];
  notificationBannerNoun?: { singular: string; plural: string };
  onOpenNotification?: (item: PortalNotificationItem) => void;
  headerRight?: ReactNode;
  sidebarCard?: {
    title: string;
    subtitle: string;
    actionLabel: string;
    onAction: () => void;
  };
  children: ReactNode;
}

export function PortalLayout({
  portalName,
  userName,
  userEmail,
  userRoleLabel,
  userPhotoUrl,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  onBackHome,
  canGoBack,
  onGoBack,
  unreadNoticesCount = 0,
  notifications,
  notificationBannerNoun,
  onOpenNotification,
  headerRight,
  sidebarCard,
  children,
}: PortalLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notifPanelRef = useRef<HTMLDivElement>(null);

  const hasNotificationPanel = Array.isArray(notifications);
  const badgeCount = hasNotificationPanel ? notifications.length : unreadNoticesCount;
  const resolvedNoun =
    notificationBannerNoun ??
    (hasNotificationPanel
      ? { singular: 'notification', plural: 'notifications' }
      : { singular: 'announcement', plural: 'announcements' });

  useEffect(() => {
    if (!notificationsOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (notifPanelRef.current && !notifPanelRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationsOpen]);

  function handleBellOrBannerAction() {
    if (hasNotificationPanel) {
      setNotificationsOpen((prev) => !prev);
      return;
    }
    const noticeTab = navItems.find((n) => n.id === 'notices' || n.id === 'announcements')?.id;
    if (noticeTab) onSelectTab(noticeTab);
  }

  function handleOpenNotificationPanel() {
    if (hasNotificationPanel) {
      setNotificationsOpen(true);
      return;
    }
    const noticeTab = navItems.find((n) => n.id === 'notices' || n.id === 'announcements')?.id;
    if (noticeTab) onSelectTab(noticeTab);
  }

  function handleNotificationItemClick(item: PortalNotificationItem) {
    setNotificationsOpen(false);
    if (onOpenNotification) {
      onOpenNotification(item);
    } else {
      onSelectTab(item.targetTab);
    }
  }

  function renderNotificationIcon(item: PortalNotificationItem) {
    const key = item.category.toLowerCase();
    if (key.includes('approval')) return <UserCheck className="w-4 h-4" />;
    if (key.includes('inquir') || key.includes('enquir')) return <Inbox className="w-4 h-4" />;
    if (key.includes('result')) return <FileCheck2 className="w-4 h-4" />;
    if (key.includes('notice') || key.includes('announce')) return <Megaphone className="w-4 h-4" />;
    return <Bell className="w-4 h-4" />;
  }

  function notificationToneClasses(tone?: PortalNotificationItem['tone']) {
    switch (tone) {
      case 'red':
        return {
          icon: 'bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/35',
          chip: 'bg-[#EF4444]/15 text-[#FECACA]',
        };
      case 'amber':
        return {
          icon: 'bg-[#F5B71A]/15 text-[#F5B71A] border border-[#F5B71A]/35',
          chip: 'bg-[#F5B71A]/15 text-[#FDE68A]',
        };
      case 'green':
        return {
          icon: 'bg-[#2DD487]/15 text-[#2DD487] border border-[#2DD487]/35',
          chip: 'bg-[#2DD487]/15 text-[#86EFAC]',
        };
      case 'blue':
        return {
          icon: 'bg-[#38BDF8]/15 text-[#7DD3FC] border border-[#38BDF8]/35',
          chip: 'bg-[#38BDF8]/15 text-[#BAE6FD]',
        };
      default:
        return {
          icon: 'bg-[#5E2FD6]/25 text-[#C8B8FF] border border-[#5E2FD6]/45',
          chip: 'bg-[#5E2FD6]/25 text-[#DDD6FE]',
        };
    }
  }

  const trimmed = searchQuery.trim().toLowerCase();
  const matchingNavItems = trimmed
    ? navItems.filter((item) => item.label.toLowerCase().includes(trimmed))
    : [];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || portalName;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#140A2E] text-[#F5F2FF] border-r border-[#2F1D63]">
      {/* Brand Lockup */}
      <div className="px-5 h-16 flex items-center justify-between border-b border-[#2F1D63]/70">
        <button
          onClick={onBackHome}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
        >
          <SchoolCrest light size={28} />
          <div className="leading-tight">
            <p className="text-sm font-bold text-white">Cedar Heights</p>
            <p className="text-[11px] font-medium text-[#F5B71A]">{portalName}</p>
          </div>
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#B6ADD4] hover:text-white"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Rows */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectTab(item.id);
                setMobileOpen(false);
              }}
              className={`relative w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm transition-all whitespace-nowrap ${
                active
                  ? 'bg-[#5E2FD6] text-white font-semibold shadow-md shadow-[#5E2FD6]/30'
                  : 'text-[#B6ADD4] hover:bg-[#1D1040] hover:text-white font-medium'
              }`}
            >
              <span className="flex items-center gap-3 truncate">
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#F8C42F]' : 'text-[#8E82B8]'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>

              {typeof item.alertCount === 'number' && item.alertCount > 0 ? (
                <span className="badge-pulse inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#EF4444] text-white text-[10px] font-bold tabular-nums shrink-0">
                  {item.alertCount > 9 ? '9+' : item.alertCount}
                </span>
              ) : typeof item.count === 'number' && item.count > 0 ? (
                <span
                  className={`text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                    active ? 'text-[#F8C42F]' : 'text-[#B6ADD4]'
                  }`}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Bottom Featured Card */}
      <div className="p-4 border-t border-[#2F1D63]/70 space-y-3">
        {sidebarCard && (
          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-4 text-center">
            <p className="text-xs font-bold text-white">{sidebarCard.title}</p>
            <p className="text-[11px] text-[#B6ADD4] mt-1 leading-snug">{sidebarCard.subtitle}</p>
            <button
              onClick={() => {
                sidebarCard.onAction();
                setMobileOpen(false);
              }}
              className="mt-3 w-full py-2 text-xs font-bold bg-[#F5B71A] text-[#1D0B44] rounded-xl hover:bg-[#F8C42F] transition-colors whitespace-nowrap"
            >
              {sidebarCard.actionLabel}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-1 pt-1">
          <button
            onClick={onBackHome}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#B6ADD4] hover:bg-[#1D1040] hover:text-white transition-colors whitespace-nowrap"
          >
            <Home className="w-3.5 h-3.5" />
            Home
          </button>
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#B6ADD4] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#0D0620] text-[#F5F2FF]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 bg-[#140A2E]/95 backdrop-blur-md border-b border-[#2F1D63] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#F5F2FF] hover:bg-[#1D1040] rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative hidden sm:flex items-center max-w-xs w-full">
              <Search className="w-4 h-4 text-[#8E82B8] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchingNavItems.length > 0) {
                    onSelectTab(matchingNavItems[0].id);
                    setSearchQuery('');
                    setSearchFocused(false);
                  } else if (e.key === 'Escape') {
                    setSearchQuery('');
                    setSearchFocused(false);
                  }
                }}
                placeholder={`Search ${portalName.toLowerCase()}...`}
                aria-label={`Search ${portalName}`}
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#0D0620] border border-[#2F1D63] rounded-full text-white placeholder:text-[#8E82B8] focus:border-[#F5B71A] transition-colors"
              />
              {searchFocused && trimmed.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-[#1D1040] border border-[#2F1D63] rounded-2xl shadow-2xl overflow-hidden z-40">
                  {matchingNavItems.length > 0 ? (
                    <div className="py-1.5">
                      <p className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#B6ADD4]">
                        Jump to section
                      </p>
                      {matchingNavItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              onSelectTab(item.id);
                              setSearchQuery('');
                              setSearchFocused(false);
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#F5F2FF] hover:bg-[#5E2FD6] text-left"
                          >
                            <Icon className="w-3.5 h-3.5 text-[#F5B71A]" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="px-3.5 py-3 text-xs text-[#B6ADD4]">
                      No section matches &ldquo;{searchQuery}&rdquo;.
                    </p>
                  )}
                </div>
              )}
            </div>

            <span className="sm:hidden text-sm font-semibold text-white truncate">{activeLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {headerRight}
            <div ref={notifPanelRef} className="relative">
              <button
                type="button"
                onClick={handleBellOrBannerAction}
                className={`relative p-2 rounded-full transition-colors ${
                  notificationsOpen
                    ? 'bg-[#271556] text-[#F5B71A]'
                    : 'text-[#B6ADD4] hover:bg-[#1D1040] hover:text-white'
                }`}
                aria-label={hasNotificationPanel ? 'Open notifications' : 'Open notices'}
                aria-expanded={hasNotificationPanel ? notificationsOpen : undefined}
              >
                <Bell className="w-4.5 h-4.5" />
                {badgeCount > 0 && (
                  <span className="badge-pulse absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center border-2 border-[#140A2E]">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>

              {hasNotificationPanel && notificationsOpen && (
                <>
                  <div
                    className="fixed inset-0 bg-black/50 sm:bg-transparent z-40"
                    onClick={() => setNotificationsOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="dialog"
                    aria-label="Notifications"
                    className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-[70px] sm:top-full sm:mt-2.5 sm:w-[390px] max-h-[75vh] flex flex-col bg-[#1D1040] border border-[#2F1D63] rounded-3xl shadow-2xl overflow-hidden z-50"
                  >
                    <div className="px-4 py-3.5 border-b border-[#2F1D63] flex items-center justify-between gap-3 bg-[#140A2E]/90">
                      <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-[#F5B71A]" />
                        <h3 className="text-sm font-extrabold text-white">Notifications</h3>
                        {badgeCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#EF4444] text-white text-[10px] font-bold tabular-nums">
                            {badgeCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="p-1.5 rounded-lg text-[#B6ADD4] hover:bg-[#271556] hover:text-white transition-colors"
                        aria-label="Close notifications"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="overflow-y-auto flex-1 divide-y divide-[#2F1D63]/70">
                      {notifications.length === 0 ? (
                        <div className="px-5 py-10 text-center">
                          <Bell className="w-7 h-7 text-[#8E82B8] mx-auto mb-2 opacity-60" />
                          <p className="text-sm font-semibold text-white">All caught up</p>
                          <p className="text-xs text-[#B6ADD4] mt-1">
                            No unread notifications waiting right now.
                          </p>
                        </div>
                      ) : (
                        notifications.map((item) => {
                          const tone = notificationToneClasses(item.tone);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleNotificationItemClick(item)}
                              className="w-full px-4 py-3.5 flex items-start gap-3 text-left hover:bg-[#271556] active:bg-[#2E1A66] transition-colors group"
                            >
                              <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${tone.icon}`}
                              >
                                {renderNotificationIcon(item)}
                              </span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${tone.chip}`}
                                  >
                                    {item.category}
                                  </span>
                                  {item.timeLabel && (
                                    <span className="text-[10px] text-[#8E82B8] whitespace-nowrap">
                                      {item.timeLabel}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs sm:text-sm font-bold text-white group-hover:text-[#F5B71A] transition-colors mt-1 truncate">
                                  {item.title}
                                </p>
                                {item.secondaryText && (
                                  <p className="text-[11px] font-normal text-[#9D93BF] truncate">
                                    {item.secondaryText}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#B6ADD4] mt-0.5 line-clamp-2 leading-snug">
                                  {item.subtitle}
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 text-[#8E82B8] group-hover:text-[#F5B71A] shrink-0 self-center transition-colors" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="flex items-center gap-2.5 pl-2 border-l border-[#2F1D63]">
              <Avatar name={userName} src={userPhotoUrl} size="sm" />
              <div className="hidden md:block text-left leading-tight max-w-[180px]">
                <p className="text-xs font-bold text-white truncate">{userName}</p>
                {userEmail ? (
                  <p className="text-[11px] font-normal text-[#9D93BF] truncate">{userEmail}</p>
                ) : (
                  <p className="text-[11px] text-[#B6ADD4] truncate">{userRoleLabel}</p>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Unread Notification / Announcement Banner */}
        {badgeCount > 0 &&
          (hasNotificationPanel || (activeTab !== 'notices' && activeTab !== 'announcements')) && (
            <div className="no-print bg-[#EF4444]/15 border-b border-[#EF4444]/35 px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-[#FECACA] font-medium">
                <span className="w-2 h-2 rounded-full bg-[#EF4444] badge-pulse shrink-0" />
                <span>
                  You have <strong className="text-white">{badgeCount}</strong> new{' '}
                  {badgeCount === 1 ? resolvedNoun.singular : resolvedNoun.plural}{' '}
                  {hasNotificationPanel ? 'waiting to be reviewed.' : 'waiting to be read.'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenNotificationPanel}
                className="text-xs font-bold text-white bg-[#EF4444] hover:bg-[#DC2626] px-3 py-1 rounded-full transition-colors whitespace-nowrap shrink-0"
              >
                Read Now
              </button>
            </div>
          )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1340px] w-full mx-auto">
          {/* Persistent Back Arrow inside every section (except root dashboard) */}
          {canGoBack && onGoBack && (
            <div className="no-print mb-5">
              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-semibold text-[#F5F2FF] hover:bg-[#271556] hover:border-[#F5B71A]/60 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#F5B71A]" />
                Back
              </button>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
}
