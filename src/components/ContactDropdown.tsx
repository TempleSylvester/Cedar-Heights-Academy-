import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ExternalLink, Mail, MessageCircle, Phone } from 'lucide-react';

export const DEFAULT_WHATSAPP_URL = 'https://wa.me/2347078412854';

interface ContactDropdownProps {
  whatsappUrl?: string;
  tiktokUrl?: string;
  instagramUrl?: string;
  phone?: string;
  email?: string;
  schoolName?: string;
}

interface ContactLinkItem {
  id: string;
  label: string;
  subtext: string;
  href: string;
  external: boolean;
  primary?: boolean;
  badgeText?: string;
  icon: ReactNode;
  iconContainerClass: string;
  rowAccentClass: string;
}

function isSafeExternalUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatWhatsAppSubtitle(url: string): string {
  try {
    const parsed = new URL(url);
    const digits = parsed.pathname.replace(/\D/g, '');
    if (digits.startsWith('234') && digits.length >= 12) {
      return `+234 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
    }
    if (digits.length >= 7) {
      return `+${digits}`;
    }
  } catch {
    // Fallback below
  }
  return 'Chat with us instantly';
}

function formatSocialHandle(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (cleanPath) {
      return cleanPath.startsWith('@') ? cleanPath : `@${cleanPath.split('/')[0]}`;
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.1z" />
    </svg>
  );
}

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export function ContactDropdown({
  whatsappUrl,
  tiktokUrl,
  instagramUrl,
  phone,
  email,
  schoolName = 'our school',
}: ContactDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const items = useMemo<ContactLinkItem[]>(() => {
    const resolvedItems: ContactLinkItem[] = [];

    // Use the configured default WhatsApp link unless an admin explicitly clears the field to "".
    const effectiveWhatsapp =
      whatsappUrl === undefined ? DEFAULT_WHATSAPP_URL : whatsappUrl.trim();
    if (effectiveWhatsapp && isSafeExternalUrl(effectiveWhatsapp)) {
      resolvedItems.push({
        id: 'whatsapp',
        label: 'WhatsApp',
        subtext: formatWhatsAppSubtitle(effectiveWhatsapp),
        href: effectiveWhatsapp,
        external: true,
        primary: true,
        badgeText: 'Fastest Reply',
        icon: <MessageCircle className="w-5 h-5" />,
        iconContainerClass:
          'bg-[#2DD487]/15 text-[#2DD487] border border-[#2DD487]/35 group-hover:bg-[#2DD487]/25',
        rowAccentClass:
          'border-[#2DD487]/30 bg-[#2DD487]/[0.06] hover:border-[#F5B71A]/70 hover:bg-[#271556]',
      });
    }

    const trimmedPhone = phone?.trim() || '';
    const dialNumber = trimmedPhone.replace(/[^+\d]/g, '');
    if (trimmedPhone && dialNumber.length >= 6) {
      resolvedItems.push({
        id: 'phone',
        label: 'Phone Call',
        subtext: trimmedPhone,
        href: `tel:${dialNumber}`,
        external: false,
        icon: <Phone className="w-5 h-5" />,
        iconContainerClass:
          'bg-[#F5B71A]/15 text-[#F5B71A] border border-[#F5B71A]/30 group-hover:bg-[#F5B71A]/25',
        rowAccentClass:
          'border-[#2F1D63] bg-[#0D0620]/70 hover:border-[#F5B71A]/60 hover:bg-[#271556]',
      });
    }

    const trimmedEmail = email?.trim() || '';
    if (trimmedEmail && trimmedEmail.includes('@') && !/\s/.test(trimmedEmail)) {
      resolvedItems.push({
        id: 'email',
        label: 'Email',
        subtext: trimmedEmail,
        href: `mailto:${trimmedEmail}`,
        external: false,
        icon: <Mail className="w-5 h-5" />,
        iconContainerClass:
          'bg-[#5E2FD6]/25 text-[#C8B8FF] border border-[#5E2FD6]/45 group-hover:bg-[#5E2FD6]/35',
        rowAccentClass:
          'border-[#2F1D63] bg-[#0D0620]/70 hover:border-[#F5B71A]/60 hover:bg-[#271556]',
      });
    }

    const trimmedInstagram = instagramUrl?.trim() || '';
    if (trimmedInstagram && isSafeExternalUrl(trimmedInstagram)) {
      resolvedItems.push({
        id: 'instagram',
        label: 'Instagram',
        subtext: formatSocialHandle(trimmedInstagram, 'Follow us on Instagram'),
        href: trimmedInstagram,
        external: true,
        icon: <InstagramIcon className="w-5 h-5" />,
        iconContainerClass:
          'bg-[#E02E8C]/15 text-[#F472B6] border border-[#E02E8C]/35 group-hover:bg-[#E02E8C]/25',
        rowAccentClass:
          'border-[#2F1D63] bg-[#0D0620]/70 hover:border-[#F5B71A]/60 hover:bg-[#271556]',
      });
    }

    const trimmedTiktok = tiktokUrl?.trim() || '';
    if (trimmedTiktok && isSafeExternalUrl(trimmedTiktok)) {
      resolvedItems.push({
        id: 'tiktok',
        label: 'TikTok',
        subtext: formatSocialHandle(trimmedTiktok, 'Watch us on TikTok'),
        href: trimmedTiktok,
        external: true,
        icon: <TikTokIcon className="w-5 h-5" />,
        iconContainerClass:
          'bg-[#38BDF8]/15 text-[#7DD3FC] border border-[#38BDF8]/35 group-hover:bg-[#38BDF8]/25',
        rowAccentClass:
          'border-[#2F1D63] bg-[#0D0620]/70 hover:border-[#F5B71A]/60 hover:bg-[#271556]',
      });
    }

    return resolvedItems;
  }, [whatsappUrl, tiktokUrl, instagramUrl, phone, email]);

  return (
    <div ref={containerRef} className="w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={panelId}
        className={`w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 rounded-3xl border text-left transition-all duration-300 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B71A] ${
          open
            ? 'bg-[#23134B] border-[#F5B71A]/80 shadow-[0_12px_36px_rgba(245,183,26,0.14)]'
            : 'bg-[#1D1040] border-[#2F1D63] hover:border-[#F5B71A]/65 hover:bg-[#23134B] shadow-xl'
        }`}
      >
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-12 h-12 rounded-2xl bg-[#F5B71A]/15 border border-[#F5B71A]/35 text-[#F5B71A] flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <span className="block text-base sm:text-lg font-extrabold text-white leading-tight">
              Contact Us
            </span>
            <span className="block text-xs sm:text-sm text-[#B6ADD4] mt-0.5 truncate">
              Message {schoolName} on WhatsApp, phone, email &amp; more
            </span>
          </div>
        </div>

        <span
          className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition-all duration-300 ${
            open
              ? 'bg-[#F5B71A] border-[#F5B71A] text-[#1D0B44]'
              : 'bg-[#140A2E] border-[#2F1D63] text-[#F5B71A]'
          }`}
          aria-hidden="true"
        >
          <ChevronDown
            className={`w-5 h-5 transition-transform duration-300 ease-out ${
              open ? 'rotate-180' : 'rotate-0'
            }`}
          />
        </span>
      </button>

      {/* Smooth animated height + fade + slide container */}
      <div
        id={panelId}
        role="region"
        aria-label="Contact options"
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out ${
          open
            ? 'grid-rows-[1fr] opacity-100 translate-y-0 mt-3'
            : 'grid-rows-[0fr] opacity-0 -translate-y-2 mt-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-3 sm:p-4 shadow-2xl space-y-2.5">
            {items.length === 0 ? (
              <p className="text-sm text-[#B6ADD4] text-center py-4 px-3">
                No direct contact channels are currently listed.
              </p>
            ) : (
              items.map((item) => (
                <a
                  key={item.id}
                  href={item.href}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noopener noreferrer' : undefined}
                  tabIndex={open ? 0 : -1}
                  onClick={() => setOpen(false)}
                  className={`group flex items-center justify-between gap-3 min-h-[58px] px-4 py-3 rounded-2xl border transition-all duration-200 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B71A] ${item.rowAccentClass}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${item.iconContainerClass}`}
                    >
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base font-bold text-white group-hover:text-[#F5B71A] transition-colors">
                          {item.label}
                        </span>
                        {item.primary && item.badgeText && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#2DD487]/20 text-[#86EFAC] border border-[#2DD487]/35 whitespace-nowrap">
                            {item.badgeText}
                          </span>
                        )}
                      </div>
                      <span className="block text-xs text-[#B6ADD4] truncate mt-0.5">
                        {item.subtext}
                      </span>
                    </div>
                  </div>

                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#B6ADD4] group-hover:text-[#F5B71A] shrink-0 transition-colors">
                    <span className="hidden sm:inline">
                      {item.external ? 'Open' : 'Connect'}
                    </span>
                    <ExternalLink className="w-4 h-4" />
                  </span>
                </a>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
