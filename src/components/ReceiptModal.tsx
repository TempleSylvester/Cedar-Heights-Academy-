import { Printer, X, CheckCircle2 } from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import { PrintPortal, triggerPrint } from './PrintPortal';
import { formatNaira, formatNigerianDate } from '../lib/api';
import type { FeePayment, SchoolSettings } from '../types/school';

interface ReceiptModalProps {
  settings: SchoolSettings;
  payment: FeePayment;
  onClose: () => void;
}

export function ReceiptModal({ settings, payment, onClose }: ReceiptModalProps) {
  const safePdfName = `${settings.name}-Receipt-${payment.receiptNumber}`
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return (
    <PrintPortal>
      <div
        className="print-modal-backdrop fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="print-modal-shell w-full max-w-lg bg-[#1D1040] border border-[#2F1D63] rounded-3xl overflow-hidden shadow-2xl my-auto"
        >
          <div className="no-print px-6 py-4 bg-[#140A2E] border-b border-[#2F1D63] flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Payment Receipt</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => triggerPrint(safePdfName)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt"
                className="p-1.5 rounded-full text-[#B6ADD4] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="print-sheet print-sheet-receipt print-keep-together bg-white text-[#1F1635] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between border-b-2 border-[#4B1FA6] pb-4">
              <div className="flex items-center gap-3">
                <SchoolCrest size={38} />
                <div>
                  <h2 className="text-lg font-extrabold text-[#28115B]">{settings.name}</h2>
                  <p className="text-xs text-[#5E547A]">{settings.phone}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-[#5E547A]">Receipt No.</p>
                <p className="font-mono text-xs font-bold text-[#4B1FA6]">{payment.receiptNumber}</p>
              </div>
            </div>

            <div className="bg-[#EFEAFC] border border-[#E4DCF8] rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-[#5E547A]">Amount Received</p>
                <p className="text-2xl font-extrabold text-[#28115B]">{formatNaira(payment.amountPaid)}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E6F8EE] text-[#14653B] text-xs font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Paid
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-[#5E547A]">Student Name</dt>
                <dd className="font-bold text-[#28115B] mt-0.5">{payment.studentName}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Student ID</dt>
                <dd className="font-mono font-bold text-[#28115B] mt-0.5">{payment.studentCode}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Class</dt>
                <dd className="font-semibold text-[#28115B] mt-0.5">{payment.className}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Fee Description</dt>
                <dd className="font-semibold text-[#28115B] mt-0.5">{payment.feeLabel}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Payment Method</dt>
                <dd className="font-semibold text-[#28115B] mt-0.5">{payment.method}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Date Recorded</dt>
                <dd className="font-semibold text-[#28115B] mt-0.5">{formatNigerianDate(payment.paymentDate)}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Reference</dt>
                <dd className="font-mono text-[#28115B] mt-0.5">{payment.reference || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#5E547A]">Recorded By</dt>
                <dd className="font-semibold text-[#28115B] mt-0.5">{payment.recordedBy}</dd>
              </div>
            </dl>

            {payment.notes && (
              <p className="text-xs text-[#5E547A] bg-[#F6F3FD] rounded-xl p-3 border border-[#E4DCF8]">
                {payment.notes}
              </p>
            )}

            <div className="print-only-flex hidden pt-3 border-t border-[#E4DCF8] items-center justify-between text-[10px] text-[#5E547A]">
              <span>Official Payment Receipt · {settings.name}</span>
              <span>Printed {new Date().toLocaleDateString('en-GB')}</span>
            </div>
          </div>
        </div>
      </div>
    </PrintPortal>
  );
}
