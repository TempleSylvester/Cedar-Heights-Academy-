import { useRef } from 'react';
import { Printer, ShieldCheck } from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import { Avatar } from './Avatar';
import { triggerPrint } from './PrintPortal';

interface DigitalIdCardProps {
  schoolName: string;
  roleTitle: 'Student ID Card' | 'Staff ID Card';
  fullName: string;
  idCode: string;
  photoUrl?: string;
  details: Array<{ label: string; value: string; fullWidth?: boolean }>;
  status?: string;
}

export function DigitalIdCard({
  schoolName,
  roleTitle,
  fullName,
  idCode,
  photoUrl,
  details,
  status = 'Active',
}: DigitalIdCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  function handlePrintCard() {
    if (cardRef.current) {
      cardRef.current.setAttribute('data-printing-card', 'true');
    }
    document.body.classList.add('has-print-card');
    const safeName = `${schoolName}-${roleTitle}-${fullName}`
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerPrint(safeName);
  }

  return (
    <div className="space-y-3">
      <div
        ref={cardRef}
        className="relative overflow-hidden rounded-3xl border border-[#F5B71A]/35 bg-gradient-to-br from-[#28115B] via-[#1D1040] to-[#12082A] p-6 shadow-2xl max-w-[440px] w-full print-keep-together"
      >
        {/* Decorative gold accent bar */}
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#F5B71A] via-[#F8C42F] to-[#E02E8C]" />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <SchoolCrest light size={34} />
            <div>
              <p className="text-sm font-extrabold text-white leading-tight">{schoolName}</p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#F5B71A]">
                {roleTitle}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2DD487]/15 text-[#2DD487] text-[10px] font-bold border border-[#2DD487]/30">
            <ShieldCheck className="w-3 h-3" />
            {status}
          </span>
        </div>

        {/* Body */}
        <div className="mt-5 flex items-center gap-5">
          <div className="rounded-2xl p-1 bg-gradient-to-br from-[#F5B71A] to-[#7C4DFF] shrink-0">
            <div className="rounded-xl overflow-hidden w-20 h-24 bg-[#0D0620]">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={fullName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Avatar name={fullName} size="lg" />
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-lg font-extrabold text-white leading-tight truncate">{fullName}</h3>
            <p className="text-xs font-mono font-bold text-[#F5B71A]">{idCode}</p>
            <div className="pt-2 grid grid-cols-2 gap-x-3 gap-y-2">
              {details.map((d) => (
                <div key={d.label} className={`min-w-0 ${d.fullWidth ? 'col-span-2' : ''}`}>
                  <p className="text-[10px] uppercase tracking-wide text-[#B6ADD4]">{d.label}</p>
                  <p className="text-xs font-semibold text-white truncate">{d.value || '—'}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Strip */}
        <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-[#B6ADD4]">
          <span>Property of {schoolName}</span>
          <span className="font-mono text-[#F5B71A]">Official Digital Pass</span>
        </div>
      </div>

      <button
        type="button"
        onClick={handlePrintCard}
        className="no-print inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-semibold text-white hover:border-[#F5B71A] transition-colors"
      >
        <Printer className="w-3.5 h-3.5 text-[#F5B71A]" />
        Print ID Card
      </button>
    </div>
  );
}
