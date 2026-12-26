import { Printer, X } from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import { PrintPortal, triggerPrint } from './PrintPortal';
import type {
  AssessmentConfig,
  SchoolSettings,
  StudentProfile,
  SubjectScore,
  TermReportComment,
} from '../types/school';

interface ReportCardModalProps {
  settings: SchoolSettings;
  student: StudentProfile;
  classNameLabel: string;
  sessionName: string;
  termName: string;
  scores: SubjectScore[];
  comment?: TermReportComment;
  daysPresent: number;
  daysTotal: number;
  onClose: () => void;
}

export function ReportCardModal({
  settings,
  student,
  classNameLabel,
  sessionName,
  termName,
  scores,
  comment,
  daysPresent,
  daysTotal,
  onClose,
}: ReportCardModalProps) {
  const assessments: AssessmentConfig[] = settings.assessments;
  const maxPerSubject = assessments.reduce((sum, a) => sum + Number(a.maxScore || 0), 0) || 100;
  const avgPct =
    scores.length > 0
      ? (
          scores.reduce((acc, s) => acc + (s.total / maxPerSubject) * 100, 0) / scores.length
        ).toFixed(1)
      : '—';

  const safePdfName = `${settings.name}-${student.fullName}-${termName}-Report-Card`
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
          className="print-modal-shell w-full max-w-3xl bg-[#1D1040] border border-[#2F1D63] rounded-3xl shadow-2xl overflow-hidden my-auto"
        >
          <div className="no-print px-6 py-4 bg-[#140A2E] border-b border-[#2F1D63] flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-white">End-of-Term Report Card</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => triggerPrint(safePdfName)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Report
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-full text-[#B6ADD4] hover:text-white hover:bg-white/10"
                aria-label="Close report card"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Printable white report sheet */}
          <div className="print-sheet bg-white text-[#1F1635] p-6 sm:p-8 space-y-6">
            <div className="print-keep-together flex items-start justify-between gap-4 pb-4 border-b-2 border-[#4B1FA6]">
              <div className="flex items-center gap-3">
                <SchoolCrest size={42} />
                <div>
                  <h2 className="text-xl font-extrabold text-[#28115B]">{settings.name}</h2>
                  <p className="text-xs text-[#5E547A]">{settings.address}, {settings.city}</p>
                  <p className="text-[11px] font-semibold text-[#5E2FD6] mt-0.5">{settings.motto}</p>
                </div>
              </div>
              <div className="text-right text-xs">
                <p className="font-bold text-[#28115B]">{sessionName}</p>
                <p className="font-semibold text-[#5E2FD6]">{termName} Report Sheet</p>
              </div>
            </div>

            <div className="print-keep-together grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F6F3FD] rounded-xl p-4 text-xs border border-[#E4DCF8]">
              <div>
                <p className="text-[#5E547A]">Student Name</p>
                <p className="font-bold text-[#28115B] mt-0.5">{student.fullName}</p>
              </div>
              <div>
                <p className="text-[#5E547A]">Student ID</p>
                <p className="font-mono font-bold text-[#28115B] mt-0.5">{student.studentCode}</p>
              </div>
              <div>
                <p className="text-[#5E547A]">Class</p>
                <p className="font-bold text-[#28115B] mt-0.5">{classNameLabel}</p>
              </div>
              <div>
                <p className="text-[#5E547A]">Attendance</p>
                <p className="font-bold text-[#28115B] mt-0.5">
                  {daysTotal > 0 ? `${daysPresent} / ${daysTotal} days` : '—'}
                </p>
              </div>
            </div>

            {scores.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#5E547A] border border-dashed border-[#D8CEEE] rounded-xl">
                No published results for this term yet.
              </div>
            ) : (
              <div className="print-scroll-reset overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#28115B] text-white">
                      <th className="text-left py-2.5 px-3 font-semibold rounded-tl-lg">Subject</th>
                      {assessments.map((a) => (
                        <th key={a.id} className="text-center py-2.5 px-2 font-semibold whitespace-nowrap">
                          {a.label} ({a.maxScore})
                        </th>
                      ))}
                      <th className="text-center py-2.5 px-2 font-semibold whitespace-nowrap">
                        Total ({maxPerSubject})
                      </th>
                      <th className="text-center py-2.5 px-2 font-semibold">Grade</th>
                      <th className="text-left py-2.5 px-3 font-semibold rounded-tr-lg">Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scores.map((sc, i) => (
                      <tr
                        key={sc.id}
                        className={i % 2 === 0 ? 'bg-white' : 'bg-[#F6F3FD]'}
                      >
                        <td className="py-2.5 px-3 font-semibold text-[#28115B] border-b border-[#EFEAFC]">
                          {sc.subjectName}
                        </td>
                        {assessments.map((a) => (
                          <td
                            key={a.id}
                            className="text-center py-2.5 px-2 font-mono text-[#1F1635] border-b border-[#EFEAFC]"
                          >
                            {sc.values?.[a.id] ?? 0}
                          </td>
                        ))}
                        <td className="text-center py-2.5 px-2 font-mono font-bold text-[#4B1FA6] border-b border-[#EFEAFC]">
                          {sc.total}
                        </td>
                        <td className="text-center py-2.5 px-2 font-bold text-[#1F1635] border-b border-[#EFEAFC]">
                          {sc.grade}
                        </td>
                        <td className="py-2.5 px-3 text-[#5E547A] border-b border-[#EFEAFC]">
                          {sc.remark}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="print-keep-together grid sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#EFEAFC] rounded-xl p-3.5 border border-[#E4DCF8]">
                <p className="text-[#5E547A]">Average Score</p>
                <p className="text-xl font-extrabold text-[#28115B] mt-0.5">{avgPct === '—' ? '—' : `${avgPct}%`}</p>
              </div>
              <div className="sm:col-span-2 bg-[#F6F3FD] rounded-xl p-3.5 border border-[#E4DCF8] space-y-2">
                <p>
                  <span className="font-bold text-[#28115B]">Class Teacher&apos;s Remark:</span>{' '}
                  {comment?.teacherComment || '—'}
                </p>
                <p>
                  <span className="font-bold text-[#28115B]">Principal&apos;s Remark:</span>{' '}
                  {comment?.principalRemark || '—'}
                </p>
                {comment?.nextTermBegins && (
                  <p className="text-[#5E2FD6] font-semibold">
                    Next Term Begins: {comment.nextTermBegins}
                  </p>
                )}
              </div>
            </div>

            <div className="print-only-flex hidden print-keep-together pt-4 border-t border-[#E4DCF8] items-center justify-between text-[10px] text-[#5E547A]">
              <span>Official Student Report · {settings.name}</span>
              <span>Printed {new Date().toLocaleDateString('en-GB')}</span>
            </div>
          </div>
        </div>
      </div>
    </PrintPortal>
  );
}
