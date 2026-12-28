import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, where, limit } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Bell,
  FileText,
  IdCard,
  CheckCircle2,
  Clock,
  XCircle,
  MinusCircle,
  History,
  Sparkles,
  AlertCircle,
  Send,
} from 'lucide-react';
import { PortalLayout, type NavItem, type PortalNotificationItem } from '../components/PortalLayout';
import { Avatar } from '../components/Avatar';
import { DigitalIdCard } from '../components/DigitalIdCard';
import { InteractiveTimetable } from '../components/InteractiveTimetable';
import { ReportCardModal } from '../components/ReportCardModal';
import { PhotoUploader } from '../components/PhotoUploader';
import { EditGuardBar } from '../components/EditGuard';
import { db } from '../lib/firebase';
import { formatNigerianDate } from '../lib/api';
import {
  DEFAULT_SCHOOL_SETTINGS,
  makeSafeId,
  markAnnouncementRead,
  saveDocument,
  subscribeCollection,
  subscribeSchoolSettings,
  updateDocument,
} from '../lib/firestore';
import type {
  AcademicSession,
  Announcement,
  AssignmentCheck,
  AttendanceRecord,
  IdCardChangeRequest,
  IdCardUpdateFields,
  SchoolClass,
  SchoolSettings,
  StudentProfile,
  Subject,
  SubjectScore,
  Term,
  TermReportComment,
  TimetableSlot,
  UserAccount,
} from '../types/school';

interface StudentPortalProps {
  fbUser: User;
  userAccount: UserAccount;
  onLogout: () => void;
  onBackHome: () => void;
}

type TabId = 'workspace' | 'timetable' | 'subjects' | 'assignments' | 'notices' | 'profile' | 'results';

export function StudentPortal({ fbUser, userAccount, onLogout, onBackHome }: StudentPortalProps) {
  const [navStack, setNavStack] = useState<TabId[]>(['workspace']);
  const activeTab = navStack[navStack.length - 1];

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [assignments, setAssignments] = useState<AssignmentCheck[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [scores, setScores] = useState<SubjectScore[]>([]);
  const [comments, setComments] = useState<TermReportComment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [idCardRequests, setIdCardRequests] = useState<IdCardChangeRequest[]>([]);
  const [reportTermId, setReportTermId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [submittingIdReq, setSubmittingIdReq] = useState(false);
  const [idToast, setIdToast] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);
  const [idDraft, setIdDraft] = useState<{
    fullName: string;
    desiredClassLabel: string;
    house: string;
    bloodGroup: string;
    gender: 'Female' | 'Male';
    photoUrl: string;
  }>({
    fullName: '',
    desiredClassLabel: '',
    house: '',
    bloodGroup: '',
    gender: 'Female',
    photoUrl: '',
  });

  function goToTab(tab: string) {
    const next = tab as TabId;
    setNavStack((prev) => (prev[prev.length - 1] === next ? prev : [...prev, next]));
  }

  function goBack() {
    setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  useEffect(() => {
    const unsubs = [
      subscribeSchoolSettings(setSettings),
      subscribeCollection<SchoolClass>('classes', setClasses, [limit(60)]),
      subscribeCollection<Subject>('subjects', setSubjects, [limit(80)]),
      subscribeCollection<AcademicSession>('sessions', setSessions, [limit(20)]),
      subscribeCollection<Term>('terms', setTerms, [limit(60)]),
      subscribeCollection<Announcement>('announcements', setAnnouncements, [
        where('audience', 'in', ['all', 'students', 'students_parents']),
        limit(50),
      ]),
      subscribeCollection<IdCardChangeRequest>('idCardRequests', setIdCardRequests, [
        where('requesterUid', '==', fbUser.uid),
        limit(20),
      ]),
    ];
    return () => unsubs.forEach((u) => u());
  }, [fbUser.uid]);

  useEffect(() => {
    const studentId = userAccount.linkedStudentId;
    if (!studentId) {
      setStudent(null);
      return;
    }
    const unsubStu = onSnapshot(
      doc(db, 'students', studentId),
      (snap) => {
        if (snap.exists()) {
          setStudent({ id: snap.id, ...snap.data() } as StudentProfile);
        } else {
          setStudent(null);
        }
      },
      () => {
        setStudent(null);
      },
    );
    const unsubs = [
      unsubStu,
      subscribeCollection<AssignmentCheck>('assignmentChecks', setAssignments, [
        where('studentId', '==', studentId),
        limit(120),
      ]),
      subscribeCollection<AttendanceRecord>('attendance', setAttendance, [
        where('studentId', '==', studentId),
        limit(120),
      ]),
      subscribeCollection<SubjectScore>('scores', setScores, [
        where('studentId', '==', studentId),
        where('status', 'in', ['published', 'locked']),
        limit(150),
      ]),
      subscribeCollection<TermReportComment>('reportComments', setComments, [
        where('studentId', '==', studentId),
        limit(30),
      ]),
    ];
    return () => unsubs.forEach((u) => u());
  }, [userAccount.linkedStudentId]);

  useEffect(() => {
    if (!student?.currentClassId) {
      setTimetable([]);
      return;
    }
    return subscribeCollection<TimetableSlot>('timetable', setTimetable, [
      where('classId', '==', student.currentClassId),
      limit(80),
    ]);
  }, [student?.currentClassId]);

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.order - b.order),
    [classes],
  );
  const currentClass = classes.find((c) => c.id === student?.currentClassId);
  const liveClassLabel =
    currentClass?.name || student?.desiredClassLabel || userAccount.desiredClassLabel || '';
  const guardianName = student?.guardianName?.trim() || userAccount.guardianName?.trim() || '';
  const activeTerm = terms.find((t) => t.id === settings.currentTermId);
  const activeSession = sessions.find((s) => s.id === settings.currentSessionId);
  const classSubjects = useMemo(
    () =>
      subjects.filter(
        (s) => s.active && (!student?.section || s.sections.includes(student.section)),
      ),
    [subjects, student?.section],
  );

  const sortedIdRequests = useMemo(
    () => [...idCardRequests].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [idCardRequests],
  );
  const pendingIdRequest = useMemo(
    () => sortedIdRequests.find((r) => r.status === 'pending') || null,
    [sortedIdRequests],
  );
  const latestIdRequest = sortedIdRequests[0] || null;
  const rejectedIdRequest =
    !pendingIdRequest && latestIdRequest?.status === 'rejected' ? latestIdRequest : null;

  useEffect(() => {
    if (!student || editingProfile) return;
    setIdDraft({
      fullName: student.fullName || '',
      desiredClassLabel: liveClassLabel,
      house: student.house || '',
      bloodGroup: student.bloodGroup || '',
      gender: student.gender || 'Female',
      photoUrl: student.photoUrl || '',
    });
  }, [student, liveClassLabel, editingProfile]);

  const unreadNotices = useMemo(
    () =>
      announcements
        .filter((a) => !(a.readByUids || []).includes(fbUser.uid))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [announcements, fbUser.uid],
  );
  const unreadCount = unreadNotices.length;

  const studentNotifications: PortalNotificationItem[] = useMemo(() => {
    const items: PortalNotificationItem[] = [];
    if (rejectedIdRequest) {
      items.push({
        id: `idreq-rej-${rejectedIdRequest.id}`,
        title: 'ID Card Update Rejected',
        subtitle: rejectedIdRequest.adminNote
          ? `Admin note: ${rejectedIdRequest.adminNote}`
          : 'Your requested ID card changes were not approved. Review and resubmit.',
        category: 'ID Card',
        timeLabel: rejectedIdRequest.reviewedAt
          ? formatNigerianDate(rejectedIdRequest.reviewedAt)
          : undefined,
        targetTab: 'profile',
        tone: 'red',
      });
    }
    for (const ann of unreadNotices) {
      items.push({
        id: `ann-${ann.id}`,
        title: ann.title,
        subtitle: ann.body,
        category: ann.category || 'Notice',
        timeLabel: ann.date ? formatNigerianDate(ann.date) : undefined,
        targetTab: 'notices',
        tone: ann.category === 'Urgent' ? 'red' : ann.category === 'Academic' ? 'purple' : 'amber',
      });
    }
    return items;
  }, [rejectedIdRequest, unreadNotices]);

  const sortedAssignments = useMemo(
    () => [...assignments].sort((a, b) => b.date.localeCompare(a.date)),
    [assignments],
  );
  const completedCount = assignments.filter((a) => a.status === 'completed').length;
  const currentTermAttendance = attendance.filter((a) => a.termId === settings.currentTermId);
  const presentDays = currentTermAttendance.filter(
    (a) => a.status === 'present' || a.status === 'late',
  ).length;

  const currentTermScores = scores.filter((s) => s.termId === settings.currentTermId);

  // Navigation prioritized per user request: Active Workspace, Timetable, Subjects first; Results & Reports lower!
  const navItems: NavItem[] = [
    { id: 'workspace', label: 'Active Workspace', icon: LayoutDashboard },
    { id: 'timetable', label: 'Timetable', icon: CalendarDays, count: timetable.length },
    { id: 'subjects', label: 'Subjects', icon: BookOpen, count: classSubjects.length },
    { id: 'assignments', label: 'Assignment Checks', icon: CheckSquare, count: sortedAssignments.length },
    { id: 'notices', label: 'Notices', icon: Bell, alertCount: unreadCount },
    { id: 'profile', label: 'Profile & ID Card', icon: IdCard, alertCount: rejectedIdRequest ? 1 : 0 },
    { id: 'results', label: 'Results & Reports', icon: FileText },
  ];

  const reportScores = reportTermId
    ? scores.filter((s) => s.termId === reportTermId)
    : [];
  const reportTerm = terms.find((t) => t.id === reportTermId);
  const reportSession = sessions.find((s) => s.id === reportTerm?.sessionId);
  const reportComment = comments.find((c) => c.termId === reportTermId);

  function toggleProfileEdit(next: boolean) {
    setIdError(null);
    if (next && student) {
      const base = pendingIdRequest?.proposedChanges || {};
      setIdDraft({
        fullName: base.fullName ?? student.fullName ?? '',
        desiredClassLabel: base.desiredClassLabel ?? liveClassLabel,
        house: base.house ?? student.house ?? '',
        bloodGroup: base.bloodGroup ?? student.bloodGroup ?? '',
        gender: base.gender ?? student.gender ?? 'Female',
        photoUrl: base.photoUrl ?? student.photoUrl ?? '',
      });
    }
    setEditingProfile(next);
  }

  function formatChangedFieldLabels(changes: IdCardUpdateFields): string {
    const labels: string[] = [];
    if (changes.fullName !== undefined) labels.push('Full Name');
    if (changes.desiredClassLabel !== undefined) labels.push('Class');
    if (changes.house !== undefined) labels.push('House');
    if (changes.bloodGroup !== undefined) labels.push('Blood Group');
    if (changes.gender !== undefined) labels.push('Gender');
    if (changes.photoUrl !== undefined) labels.push('Profile Photo');
    return labels.join(', ');
  }

  async function handlePhotoUploaded(url: string) {
    setIdDraft((prev) => ({ ...prev, photoUrl: url }));
    setIdError(null);
    setIdToast('New photo ready. Click "Submit for Admin Approval" to send it for review.');
  }

  async function handleSubmitIdRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!student || !editingProfile) return;
    setIdError(null);
    setIdToast(null);

    const nextName = idDraft.fullName.trim();
    const nextClass = idDraft.desiredClassLabel.trim();
    const nextHouse = idDraft.house.trim();
    const nextBlood = idDraft.bloodGroup.trim();
    const nextGender = idDraft.gender;
    const nextPhoto = idDraft.photoUrl.trim();

    if (!nextName) {
      setIdError('Full Name cannot be empty.');
      return;
    }

    const currentSnapshot: IdCardUpdateFields = {
      fullName: student.fullName || '',
      desiredClassLabel: liveClassLabel,
      house: student.house || '',
      bloodGroup: student.bloodGroup || '',
      gender: student.gender || 'Female',
      photoUrl: student.photoUrl || '',
    };

    const proposedChanges: IdCardUpdateFields = {};
    if (nextName !== (student.fullName || '').trim()) proposedChanges.fullName = nextName;
    if (nextClass !== liveClassLabel.trim()) proposedChanges.desiredClassLabel = nextClass;
    if (nextHouse !== (student.house || '').trim()) proposedChanges.house = nextHouse;
    if (nextBlood !== (student.bloodGroup || '').trim()) proposedChanges.bloodGroup = nextBlood;
    if (nextGender !== (student.gender || 'Female')) proposedChanges.gender = nextGender;
    if (nextPhoto !== (student.photoUrl || '').trim()) proposedChanges.photoUrl = nextPhoto;

    if (Object.keys(proposedChanges).length === 0) {
      setIdError('No changes detected. Update at least one field or photo before submitting.');
      return;
    }

    setSubmittingIdReq(true);
    try {
      const nowIso = new Date().toISOString();
      if (pendingIdRequest) {
        await updateDocument('idCardRequests', pendingIdRequest.id, {
          currentSnapshot,
          proposedChanges,
          submittedAt: nowIso,
        });
      } else {
        const reqId = makeSafeId('idreq');
        const payload: IdCardChangeRequest = {
          id: reqId,
          requesterUid: fbUser.uid,
          requesterEmail: userAccount.email || fbUser.email || '',
          requesterRole: 'student',
          targetId: student.id,
          idCode: student.studentCode,
          currentSnapshot,
          proposedChanges,
          status: 'pending',
          submittedAt: nowIso,
        };
        await saveDocument<IdCardChangeRequest>('idCardRequests', reqId, payload);
      }
      setEditingProfile(false);
      setIdToast('Your ID card edits have been submitted and are pending Admin approval.');
      setTimeout(() => setIdToast(null), 5000);
    } catch (err) {
      setIdError(err instanceof Error ? err.message : 'Unable to submit ID card changes.');
    } finally {
      setSubmittingIdReq(false);
    }
  }

  return (
    <PortalLayout
      portalName="Student Portal"
      userName={student?.fullName?.trim() || userAccount.fullName?.trim() || fbUser.displayName || 'Student'}
      userEmail={userAccount.email || fbUser.email || undefined}
      userRoleLabel={
        currentClass?.name || student?.desiredClassLabel || userAccount.desiredClassLabel || 'Student'
      }
      userPhotoUrl={student?.photoUrl || userAccount.photoUrl}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={goToTab}
      onLogout={onLogout}
      onBackHome={onBackHome}
      canGoBack={navStack.length > 1}
      onGoBack={goBack}
      unreadNoticesCount={studentNotifications.length}
      notifications={studentNotifications}
      notificationBannerNoun={{ singular: 'notification', plural: 'notifications' }}
      onOpenNotification={(item) => goToTab(item.targetTab)}
      sidebarCard={{
        title: 'My Timetable',
        subtitle: 'Check your color-coded lessons for today.',
        actionLabel: 'Open Timetable',
        onAction: () => goToTab('timetable'),
      }}
    >
      {!student ? (
        <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-8 text-center max-w-lg mx-auto">
          <Sparkles className="w-8 h-8 text-[#F5B71A] mx-auto mb-3" />
          <h2 className="text-xl font-bold text-white">Almost Ready!</h2>
          <p className="text-sm text-[#B6ADD4] mt-2 leading-relaxed">
            Your account is approved, and the school office is finishing your class assignment and Student ID card. Check back shortly.
          </p>
        </div>
      ) : (
        <>
          {/* ACTIVE WORKSPACE (Top Priority!) */}
          {activeTab === 'workspace' && (
            <div className="grid xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 space-y-6">
                {/* Welcome Banner with View Report Card button right alongside Student Name & Info! */}
                <div className="brand-hero-gradient rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-xl">
                  <div className="flex items-center gap-4 min-w-0">
                    <Avatar name={student.fullName} src={student.photoUrl} size="lg" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F8C42F]">
                        {activeSession?.name || '2025/2026'} · {activeTerm?.name || 'Current Term'}
                      </p>
                      <h1 className="text-2xl font-extrabold text-white truncate">
                        {student.fullName}
                      </h1>
                      <p className="text-xs text-white/85 font-mono mt-0.5">
                        {student.studentCode} ·{' '}
                        {currentClass?.name ||
                          student.desiredClassLabel ||
                          userAccount.desiredClassLabel ||
                          'Unassigned'}
                      </p>
                      {guardianName && (
                        <p className="text-xs text-white/80 mt-1 truncate">
                          Guardian: <span className="font-semibold text-white">{guardianName}</span>
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReportTermId(settings.currentTermId)}
                    className="self-start sm:self-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-4 h-4" />
                    View Report Card
                  </button>
                </div>

                {/* High-Priority Workspace Tiles */}
                <div className="grid sm:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => goToTab('timetable')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#7C4DFF] rounded-2xl p-5 transition-all hover:-translate-y-0.5"
                  >
                    <CalendarDays className="w-6 h-6 text-[#F5B71A]" />
                    <h3 className="text-sm font-bold text-white mt-3">Timetable</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {timetable.length} lessons scheduled this week
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('subjects')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#7C4DFF] rounded-2xl p-5 transition-all hover:-translate-y-0.5"
                  >
                    <BookOpen className="w-6 h-6 text-[#A78BFA]" />
                    <h3 className="text-sm font-bold text-white mt-3">My Subjects</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {classSubjects.length} active subjects
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('assignments')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#2DD487] rounded-2xl p-5 transition-all hover:-translate-y-0.5"
                  >
                    <CheckSquare className="w-6 h-6 text-[#2DD487]" />
                    <h3 className="text-sm font-bold text-white mt-3">Assignment Checks</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {completedCount} of {sortedAssignments.length} completed
                    </p>
                  </button>
                </div>

                {/* Compact Color-Coded Timetable Preview */}
                <div className="bg-[#140A2E] border border-[#2F1D63] rounded-3xl p-5 sm:p-6">
                  <InteractiveTimetable
                    slots={timetable}
                    classLabel={currentClass?.name}
                  />
                </div>
              </div>

              {/* Right Companion Rail */}
              <div className="xl:col-span-4 space-y-5">
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-white">Term Progress</h3>
                  <div>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-[#B6ADD4]">Attendance</span>
                      <span className="font-mono font-bold text-[#2DD487]">
                        {currentTermAttendance.length > 0
                          ? `${Math.round((presentDays / currentTermAttendance.length) * 100)}%`
                          : '—'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#0D0620] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2DD487]"
                        style={{
                          width: `${
                            currentTermAttendance.length > 0
                              ? Math.round((presentDays / currentTermAttendance.length) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-[#B6ADD4]">Physical Assignments Done</span>
                      <span className="font-mono font-bold text-[#F5B71A]">
                        {sortedAssignments.length > 0
                          ? `${Math.round((completedCount / sortedAssignments.length) * 100)}%`
                          : '—'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#0D0620] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#F5B71A]"
                        style={{
                          width: `${
                            sortedAssignments.length > 0
                              ? Math.round((completedCount / sortedAssignments.length) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Recent Physical Assignment Checks */}
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-white">Recent Assignments</h3>
                    <button
                      type="button"
                      onClick={() => goToTab('assignments')}
                      className="text-xs font-semibold text-[#F5B71A] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {sortedAssignments.length === 0 ? (
                    <p className="text-xs text-[#8E82B8] py-4">
                      No physical assignment checks recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {sortedAssignments.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#140A2E] border border-[#2F1D63]"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">Daily Assignment</p>
                            <p className="text-[11px] text-[#8E82B8]">{formatNigerianDate(item.date)}</p>
                          </div>
                          {item.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2DD487]">
                              <CheckCircle2 className="w-4 h-4" /> Completed
                            </span>
                          ) : item.status === 'not_completed' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FB923C]">
                              <MinusCircle className="w-4 h-4" /> Not Completed
                            </span>
                          ) : item.status === 'missing' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FCA5A5]">
                              <XCircle className="w-4 h-4" /> Missing
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F5B71A]">
                              <Clock className="w-4 h-4" /> Pending
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Lower-priority quick link to End-of-Term Results */}
                <button
                  type="button"
                  onClick={() => goToTab('results')}
                  className="w-full text-left bg-[#140A2E] border border-[#2F1D63] hover:border-[#F5B71A]/50 rounded-2xl p-4 flex items-center justify-between transition-colors"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#B6ADD4]">End of Term</p>
                    <p className="text-sm font-bold text-white mt-0.5">Results &amp; Past Reports</p>
                  </div>
                  <FileText className="w-5 h-5 text-[#F5B71A]" />
                </button>
              </div>
            </div>
          )}

          {/* TIMETABLE */}
          {activeTab === 'timetable' && (
            <div className="bg-[#140A2E] border border-[#2F1D63] rounded-3xl p-5 sm:p-7">
              <InteractiveTimetable slots={timetable} classLabel={currentClass?.name} />
            </div>
          )}

          {/* SUBJECTS */}
          {activeTab === 'subjects' && (
            <div className="space-y-4">
              <h2 className="text-2xl font-extrabold text-white">My Subjects</h2>
              {classSubjects.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No subjects have been added yet.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {classSubjects.map((sub) => (
                    <div
                      key={sub.id}
                      className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex items-center gap-4"
                    >
                      <div className="w-11 h-11 rounded-xl bg-[#5E2FD6]/30 text-[#F5B71A] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                        {sub.code}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{sub.name}</p>
                        <p className="text-xs text-[#B6ADD4] mt-0.5">{currentClass?.name || student.section}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PHYSICAL ASSIGNMENT CHECKS (No online publishing!) */}
          {activeTab === 'assignments' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-2xl font-extrabold text-white">Assignment Completion Tracker</h2>
                <p className="text-sm text-[#B6ADD4] mt-1">
                  Assignments are given in class. This list shows whether your teacher marked each one done.
                </p>
              </div>
              {sortedAssignments.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No assignment checks have been marked yet.
                </div>
              ) : (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl overflow-hidden">
                  <div className="divide-y divide-[#2F1D63]">
                    {sortedAssignments.map((item) => (
                      <div
                        key={item.id}
                        className="p-4 sm:px-6 flex items-center justify-between gap-4"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">Daily Assignment</p>
                          <p className="text-xs text-[#B6ADD4] mt-0.5">
                            {formatNigerianDate(item.date)} · Checked by {item.markedByName}
                            {item.note ? ` · ${item.note}` : ''}
                          </p>
                        </div>
                        {item.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2DD487]/15 text-[#2DD487] text-xs font-bold shrink-0">
                            <CheckCircle2 className="w-4 h-4" /> Completed
                          </span>
                        ) : item.status === 'not_completed' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F97316]/15 text-[#FB923C] text-xs font-bold shrink-0">
                            <MinusCircle className="w-4 h-4" /> Not Completed
                          </span>
                        ) : item.status === 'missing' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EF4444]/15 text-[#FCA5A5] text-xs font-bold shrink-0">
                            <XCircle className="w-4 h-4" /> Missing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5B71A]/15 text-[#F5B71A] text-xs font-bold shrink-0">
                            <Clock className="w-4 h-4" /> Pending
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* NOTICES */}
          {activeTab === 'notices' && (
            <div className="space-y-4">
              <h2 className="text-2xl font-extrabold text-white">School Notices</h2>
              {announcements.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No announcements yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {announcements
                    .slice()
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((ann) => {
                      const isUnread = !(ann.readByUids || []).includes(fbUser.uid);
                      return (
                        <article
                          key={ann.id}
                          className={`rounded-2xl p-5 border ${
                            isUnread
                              ? 'bg-[#271556] border-[#EF4444]/60'
                              : 'bg-[#1D1040] border-[#2F1D63]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                {isUnread && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#EF4444] text-white text-[10px] font-bold">
                                    NEW
                                  </span>
                                )}
                                <span className="text-xs font-semibold text-[#F5B71A]">
                                  {ann.category} · {formatNigerianDate(ann.date)}
                                </span>
                              </div>
                              <h3 className="text-base font-bold text-white mt-1">{ann.title}</h3>
                              <p className="text-sm text-[#E5E0F7] mt-1.5 leading-relaxed">
                                {ann.body}
                              </p>
                              <p className="text-xs text-[#8E82B8] mt-2">
                                Posted by {ann.authorName}
                                {ann.authorClassName ? ` · ${ann.authorClassName}` : ''}
                                {ann.updatedAt ? ' · Edited' : ''}
                              </p>
                            </div>
                            {isUnread && (
                              <button
                                type="button"
                                onClick={() => markAnnouncementRead(ann.id, fbUser.uid)}
                                className="px-3.5 py-1.5 rounded-full bg-[#5E2FD6] text-white text-xs font-bold hover:bg-[#7C4DFF] whitespace-nowrap shrink-0"
                              >
                                Mark Read
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* PROFILE & DIGITAL ID CARD */}
          {activeTab === 'profile' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">Profile &amp; Student ID Card</h2>
                  <p className="text-xs text-[#B6ADD4] mt-1">
                    Changes to your ID card details or photo require Admin approval before going live.
                  </p>
                </div>
                <EditGuardBar
                  isEditing={editingProfile}
                  onToggleEdit={toggleProfileEdit}
                  label="Edit ID Card"
                />
              </div>

              {idToast && (
                <div className="px-4 py-3 rounded-2xl bg-[#2DD487]/15 border border-[#2DD487]/40 text-xs font-semibold text-[#86EFAC] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {idToast}
                </div>
              )}

              {idError && (
                <div className="px-4 py-3 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs font-semibold text-[#FECACA] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {idError}
                </div>
              )}

              {pendingIdRequest && (
                <div className="rounded-2xl bg-[#F5B71A]/12 border border-[#F5B71A]/45 p-4 flex items-start gap-3">
                  <Clock className="w-5 h-5 text-[#F5B71A] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#F8C42F]">Pending Admin Approval</span>
                      <span className="text-[11px] font-mono text-[#E5E0F7]/80">
                        Submitted {formatNigerianDate(pendingIdRequest.submittedAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#E5E0F7] mt-1">
                      Requested updates:{' '}
                      <span className="font-semibold text-white">
                        {formatChangedFieldLabels(pendingIdRequest.proposedChanges)}
                      </span>
                      . Your live ID card below keeps showing your previously approved details until reviewed.
                    </p>
                  </div>
                </div>
              )}

              {rejectedIdRequest && (
                <div className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/45 p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[#FCA5A5] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#FCA5A5]">ID Card Update Rejected</span>
                      {rejectedIdRequest.reviewedAt && (
                        <span className="text-[11px] font-mono text-[#FECACA]/80">
                          Reviewed {formatNigerianDate(rejectedIdRequest.reviewedAt)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#FECACA] mt-1">
                      {rejectedIdRequest.adminNote
                        ? `Reason: ${rejectedIdRequest.adminNote}`
                        : 'Your last ID card update request was declined. Unlock editing to submit a corrected update.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 space-y-3">
                  <DigitalIdCard
                    schoolName={settings.name}
                    roleTitle="Student ID Card"
                    fullName={student.fullName}
                    idCode={student.studentCode}
                    photoUrl={student.photoUrl}
                    status={student.status === 'active' ? 'Active' : student.status}
                    details={[
                      {
                        label: 'Class',
                        value:
                          currentClass?.name ||
                          student.desiredClassLabel ||
                          userAccount.desiredClassLabel ||
                          'Unassigned',
                      },
                      { label: 'House', value: student.house || '—' },
                      { label: 'Blood Group', value: student.bloodGroup || '—' },
                      { label: 'Gender', value: student.gender },
                      ...(guardianName
                        ? [{ label: 'Guardian', value: guardianName, fullWidth: true }]
                        : []),
                    ]}
                  />
                  {pendingIdRequest && (
                    <p className="text-[11px] text-[#F5B71A] px-1">
                      Currently showing approved live ID card. Pending changes apply after Admin approval.
                    </p>
                  )}
                </div>

                <form
                  onSubmit={handleSubmitIdRequest}
                  className="lg:col-span-6 bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-5"
                >
                  <div>
                    <h3 className="text-base font-bold text-white">Edit ID Card Details &amp; Photo</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {editingProfile
                        ? 'Update any fields below and click Submit for Admin Approval.'
                        : 'Click "Edit ID Card" above to unlock editing.'}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <Avatar
                        name={idDraft.fullName || student.fullName}
                        src={idDraft.photoUrl || student.photoUrl}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <PhotoUploader
                          currentUrl={idDraft.photoUrl || student.photoUrl}
                          disabled={!editingProfile || submittingIdReq}
                          onUploaded={handlePhotoUploaded}
                        />
                        {idDraft.photoUrl && idDraft.photoUrl !== (student.photoUrl || '') && (
                          <p className="text-[11px] text-[#F5B71A] mt-1 font-semibold">
                            New photo staged (awaiting submission &amp; approval)
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#2F1D63]">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                          Full Name
                        </label>
                        <input
                          disabled={!editingProfile || submittingIdReq}
                          value={idDraft.fullName}
                          onChange={(e) => setIdDraft((prev) => ({ ...prev, fullName: e.target.value }))}
                          placeholder="Enter your full name"
                          className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                          Class
                        </label>
                        <select
                          disabled={!editingProfile || submittingIdReq}
                          value={idDraft.desiredClassLabel}
                          onChange={(e) =>
                            setIdDraft((prev) => ({ ...prev, desiredClassLabel: e.target.value }))
                          }
                          className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                        >
                          <option value="">Select class...</option>
                          {sortedClasses.map((cls) => (
                            <option key={cls.id} value={cls.name}>
                              {cls.name}
                            </option>
                          ))}
                          {idDraft.desiredClassLabel &&
                            !sortedClasses.some((c) => c.name === idDraft.desiredClassLabel) && (
                              <option value={idDraft.desiredClassLabel}>
                                {idDraft.desiredClassLabel}
                              </option>
                            )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                          Gender
                        </label>
                        <select
                          disabled={!editingProfile || submittingIdReq}
                          value={idDraft.gender}
                          onChange={(e) =>
                            setIdDraft((prev) => ({
                              ...prev,
                              gender: e.target.value as 'Female' | 'Male',
                            }))
                          }
                          className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                        >
                          <option value="Female">Female</option>
                          <option value="Male">Male</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                          House
                        </label>
                        <input
                          disabled={!editingProfile || submittingIdReq}
                          value={idDraft.house}
                          onChange={(e) => setIdDraft((prev) => ({ ...prev, house: e.target.value }))}
                          placeholder="e.g. Emerald House"
                          className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                          Blood Group
                        </label>
                        <input
                          disabled={!editingProfile || submittingIdReq}
                          value={idDraft.bloodGroup}
                          onChange={(e) =>
                            setIdDraft((prev) => ({ ...prev, bloodGroup: e.target.value }))
                          }
                          placeholder="e.g. O+"
                          className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                        />
                      </div>

                      {guardianName && (
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                            Guardian Name
                          </label>
                          <div className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620]/70 border border-[#2F1D63] text-white">
                            {guardianName}
                          </div>
                        </div>
                      )}
                    </div>

                    {editingProfile && (
                      <div className="flex items-center gap-3 pt-2 flex-wrap">
                        <button
                          type="submit"
                          disabled={submittingIdReq}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {submittingIdReq
                            ? 'Submitting...'
                            : pendingIdRequest
                              ? 'Update Pending Request'
                              : 'Submit for Admin Approval'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProfileEdit(false)}
                          className="px-4 py-2.5 rounded-full bg-[#140A2E] border border-[#2F1D63] text-xs font-semibold text-[#E5E0F7] hover:border-[#7C4DFF]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-[#2F1D63]">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <History className="w-4 h-4 text-[#F5B71A]" />
                      Past Classes &amp; History
                    </h4>
                    {(student.enrollmentHistory || []).length === 0 ? (
                      <p className="text-xs text-[#8E82B8] mt-2">
                        Your class promotion history will appear here across terms.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2">
                        {student.enrollmentHistory.map((h) => (
                          <div
                            key={h.id}
                            className="p-3 rounded-xl bg-[#140A2E] border border-[#2F1D63] text-xs flex justify-between"
                          >
                            <div>
                              <p className="font-bold text-white">{h.className}</p>
                              <p className="text-[#B6ADD4]">{h.sessionName}</p>
                            </div>
                            <span className="capitalize text-[#F5B71A] font-semibold">{h.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* RESULTS & REPORTS (Lower priority, viewed mostly at end of term) */}
          {activeTab === 'results' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">Results &amp; Report Cards</h2>
                  <p className="text-sm text-[#B6ADD4] mt-1">
                    Only approved end-of-term results appear here.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReportTermId(settings.currentTermId)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] self-start"
                >
                  <FileText className="w-4 h-4" />
                  Open Current Report Card
                </button>
              </div>

              {currentTermScores.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No published results for the current term yet.
                </div>
              ) : (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#140A2E] text-[#B6ADD4] border-b border-[#2F1D63]">
                        <th className="text-left py-3 px-4">Subject</th>
                        {settings.assessments.map((a) => (
                          <th key={a.id} className="text-center py-3 px-3">
                            {a.label} ({a.maxScore})
                          </th>
                        ))}
                        <th className="text-center py-3 px-3">Total</th>
                        <th className="text-center py-3 px-3">Grade</th>
                        <th className="text-left py-3 px-4">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2F1D63]">
                      {currentTermScores.map((sc) => (
                        <tr key={sc.id}>
                          <td className="py-3 px-4 font-bold text-white">{sc.subjectName}</td>
                          {settings.assessments.map((a) => (
                            <td key={a.id} className="text-center py-3 px-3 font-mono text-[#E5E0F7]">
                              {sc.values?.[a.id] ?? 0}
                            </td>
                          ))}
                          <td className="text-center py-3 px-3 font-mono font-bold text-[#F5B71A]">
                            {sc.total}
                          </td>
                          <td className="text-center py-3 px-3 font-bold text-[#2DD487]">
                            {sc.grade}
                          </td>
                          <td className="py-3 px-4 text-[#B6ADD4]">{sc.remark}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Past Terms Reports */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                {terms.map((t) => {
                  const ses = sessions.find((s) => s.id === t.sessionId);
                  const count = scores.filter((sc) => sc.termId === t.id).length;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setReportTermId(t.id)}
                      className="text-left bg-[#140A2E] border border-[#2F1D63] hover:border-[#F5B71A]/60 rounded-2xl p-4 transition-colors"
                    >
                      <p className="text-xs font-semibold text-[#F5B71A]">{ses?.name || 'Session'}</p>
                      <p className="text-sm font-bold text-white mt-0.5">{t.name}</p>
                      <p className="text-xs text-[#8E82B8] mt-1">{count} published subject(s)</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {reportTermId && (
            <ReportCardModal
              settings={settings}
              student={student}
              classNameLabel={
                currentClass?.name ||
                student.desiredClassLabel ||
                userAccount.desiredClassLabel ||
                'Unassigned'
              }
              sessionName={reportSession?.name || activeSession?.name || '—'}
              termName={reportTerm?.name || activeTerm?.name || 'Term'}
              scores={reportScores}
              comment={reportComment}
              daysPresent={
                attendance.filter(
                  (a) => a.termId === reportTermId && (a.status === 'present' || a.status === 'late'),
                ).length
              }
              daysTotal={attendance.filter((a) => a.termId === reportTermId).length}
              onClose={() => setReportTermId(null)}
            />
          )}
        </>
      )}
    </PortalLayout>
  );
}
