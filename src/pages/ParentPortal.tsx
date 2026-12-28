import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, where, limit } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  CalendarDays,
  CheckSquare,
  FileText,
  Receipt,
  History,
  Bell,
  Phone,
  CheckCircle2,
  Clock,
  XCircle,
  MinusCircle,
  Users,
} from 'lucide-react';
import {
  PortalLayout,
  type NavItem,
  type PortalNotificationItem,
} from '../components/PortalLayout';
import { Avatar } from '../components/Avatar';
import { InteractiveTimetable } from '../components/InteractiveTimetable';
import { ReportCardModal } from '../components/ReportCardModal';
import { ReceiptModal } from '../components/ReceiptModal';
import { db } from '../lib/firebase';
import { formatNaira, formatNigerianDate } from '../lib/api';
import {
  DEFAULT_SCHOOL_SETTINGS,
  markAnnouncementRead,
  subscribeCollection,
  subscribeSchoolSettings,
} from '../lib/firestore';
import type {
  AcademicSession,
  Announcement,
  AssignmentCheck,
  AttendanceRecord,
  FeePayment,
  SchoolClass,
  SchoolSettings,
  StudentProfile,
  SubjectScore,
  TeacherCard,
  Term,
  TermReportComment,
  TimetableSlot,
  UserAccount,
} from '../types/school';

interface ParentPortalProps {
  fbUser: User;
  userAccount: UserAccount;
  onLogout: () => void;
  onBackHome: () => void;
}

type TabId = 'overview' | 'timetable' | 'assignments' | 'results' | 'receipts' | 'history' | 'notices';

export function ParentPortal({ fbUser, userAccount, onLogout, onBackHome }: ParentPortalProps) {
  const [navStack, setNavStack] = useState<TabId[]>(['overview']);
  const activeTab = navStack[navStack.length - 1];

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [queryChildren, setQueryChildren] = useState<StudentProfile[]>([]);
  const [linkedDocChildren, setLinkedDocChildren] = useState<Record<string, StudentProfile>>({});
  const [liveLinkedChildIds, setLiveLinkedChildIds] = useState<string[]>(
    userAccount.linkedChildIds || [],
  );
  const [activeChildId, setActiveChildId] = useState<string>('');
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [teacherCard, setTeacherCard] = useState<TeacherCard | null>(null);
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [assignments, setAssignments] = useState<AssignmentCheck[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [scores, setScores] = useState<SubjectScore[]>([]);
  const [comments, setComments] = useState<TermReportComment[]>([]);
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [reportTermId, setReportTermId] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<FeePayment | null>(null);

  function goToTab(tab: string) {
    const next = tab as TabId;
    setNavStack((prev) => (prev[prev.length - 1] === next ? prev : [...prev, next]));
  }

  function goBack() {
    setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  // Subscribe to core school collections, parent user doc (live linkedChildIds), and children by parentUids
  useEffect(() => {
    const unsubs = [
      subscribeSchoolSettings(setSettings),
      subscribeCollection<SchoolClass>('classes', setClasses, [limit(60)]),
      subscribeCollection<AcademicSession>('sessions', setSessions, [limit(20)]),
      subscribeCollection<Term>('terms', setTerms, [limit(60)]),
      onSnapshot(
        doc(db, 'users', fbUser.uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<UserAccount>;
            setLiveLinkedChildIds(Array.isArray(data.linkedChildIds) ? data.linkedChildIds : []);
          }
        },
        () => {
          setLiveLinkedChildIds([]);
        },
      ),
      subscribeCollection<StudentProfile>('students', setQueryChildren, [
        where('parentUids', 'array-contains', fbUser.uid),
        limit(12),
      ]),
      subscribeCollection<Announcement>('announcements', setAnnouncements, [
        where('audience', 'in', ['all', 'parents', 'students_parents']),
        limit(50),
      ]),
    ];
    return () => unsubs.forEach((u) => u());
  }, [fbUser.uid]);

  // Also subscribe directly to each child ID in linkedChildIds so retroactive or one-sided links appear immediately
  const linkedChildIdsKey = useMemo(() => {
    const merged = Array.from(
      new Set([...(userAccount.linkedChildIds || []), ...liveLinkedChildIds].filter(Boolean)),
    );
    merged.sort();
    return merged.join('|');
  }, [userAccount.linkedChildIds, liveLinkedChildIds]);

  useEffect(() => {
    const ids = linkedChildIdsKey ? linkedChildIdsKey.split('|') : [];
    if (ids.length === 0) {
      setLinkedDocChildren({});
      return;
    }
    const unsubs = ids.map((childId) =>
      onSnapshot(
        doc(db, 'students', childId),
        (snap) => {
          setLinkedDocChildren((prev) => {
            if (!snap.exists()) {
              if (!(childId in prev)) return prev;
              const next = { ...prev };
              delete next[childId];
              return next;
            }
            return {
              ...prev,
              [childId]: { id: snap.id, ...snap.data() } as StudentProfile,
            };
          });
        },
        () => {
          // Ignore individual missing/revoked link cleanly
        },
      ),
    );
    return () => unsubs.forEach((u) => u());
  }, [linkedChildIdsKey]);

  const children = useMemo(() => {
    const byId = new Map<string, StudentProfile>();
    for (const c of queryChildren) byId.set(c.id, c);
    for (const c of Object.values(linkedDocChildren)) byId.set(c.id, c);
    return Array.from(byId.values());
  }, [queryChildren, linkedDocChildren]);

  useEffect(() => {
    if (children.length > 0 && !children.some((c) => c.id === activeChildId)) {
      setActiveChildId(children[0].id);
    }
  }, [children, activeChildId]);

  const activeChild = children.find((c) => c.id === activeChildId) || null;
  const activeClass = classes.find((c) => c.id === activeChild?.currentClassId);

  // Load ONLY minimal teacher contact card (photo, name, phone) — never full private staff profile!
  useEffect(() => {
    const teacherId = activeClass?.classTeacherId;
    if (!teacherId) {
      setTeacherCard(null);
      return;
    }
    return onSnapshot(
      doc(db, 'teacherCards', teacherId),
      (snap) => {
        if (snap.exists()) {
          setTeacherCard(snap.data() as TeacherCard);
        } else {
          setTeacherCard(null);
        }
      },
      () => {
        setTeacherCard(null);
      },
    );
  }, [activeClass?.classTeacherId]);

  useEffect(() => {
    if (!activeChild) {
      setAssignments([]);
      setAttendance([]);
      setScores([]);
      setComments([]);
      setPayments([]);
      setTimetable([]);
      return;
    }
    const unsubs = [
      ...(activeChild.currentClassId
        ? [
            subscribeCollection<TimetableSlot>('timetable', setTimetable, [
              where('classId', '==', activeChild.currentClassId),
              limit(80),
            ]),
          ]
        : []),
      subscribeCollection<AssignmentCheck>('assignmentChecks', setAssignments, [
        where('studentId', '==', activeChild.id),
        limit(120),
      ]),
      subscribeCollection<AttendanceRecord>('attendance', setAttendance, [
        where('studentId', '==', activeChild.id),
        limit(120),
      ]),
      subscribeCollection<SubjectScore>('scores', setScores, [
        where('studentId', '==', activeChild.id),
        where('status', 'in', ['published', 'locked']),
        limit(150),
      ]),
      subscribeCollection<TermReportComment>('reportComments', setComments, [
        where('studentId', '==', activeChild.id),
        limit(30),
      ]),
      subscribeCollection<FeePayment>('payments', setPayments, [
        where('studentId', '==', activeChild.id),
        limit(60),
      ]),
    ];
    if (!activeChild.currentClassId) setTimetable([]);
    return () => unsubs.forEach((u) => u());
  }, [activeChild?.id, activeChild?.currentClassId]);

  function getNoticeAuthorLabel(ann: Announcement): string {
    const explicitClass = ann.authorClassName?.trim();
    const inferredClass =
      !explicitClass &&
      ann.authorRole === 'teacher' &&
      teacherCard &&
      teacherCard.fullName === ann.authorName
        ? activeClass?.name
        : '';
    const clsLabel = explicitClass || inferredClass;
    return clsLabel ? `${ann.authorName} · ${clsLabel}` : ann.authorName;
  }

  const unreadNotices = useMemo(
    () =>
      announcements
        .filter((a) => !(a.readByUids || []).includes(fbUser.uid))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [announcements, fbUser.uid],
  );
  const unreadCount = unreadNotices.length;

  const parentNotifications: PortalNotificationItem[] = useMemo(
    () =>
      unreadNotices.map((ann) => ({
        id: `notice-${ann.id}`,
        title: ann.title,
        secondaryText: `Posted by ${getNoticeAuthorLabel(ann)}`,
        subtitle: ann.body,
        category: 'Notice',
        targetTab: 'notices',
        tone: ann.category === 'Urgent' ? 'red' : ann.category === 'Event' ? 'amber' : 'purple',
        timeLabel: formatNigerianDate(ann.date),
      })),
    [unreadNotices, activeClass?.name, teacherCard?.fullName],
  );

  const sortedAssignments = useMemo(
    () => [...assignments].sort((a, b) => b.date.localeCompare(a.date)),
    [assignments],
  );
  const currentTermScores = scores.filter((s) => s.termId === settings.currentTermId);
  const activeSession = sessions.find((s) => s.id === settings.currentSessionId);
  const activeTerm = terms.find((t) => t.id === settings.currentTermId);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Family Overview', icon: LayoutDashboard },
    { id: 'timetable', label: 'Child Timetable', icon: CalendarDays, count: timetable.length },
    { id: 'assignments', label: 'Assignment Checks', icon: CheckSquare, count: sortedAssignments.length },
    { id: 'results', label: 'Assessments & Reports', icon: FileText },
    { id: 'receipts', label: 'Fee Receipts', icon: Receipt, count: payments.length },
    { id: 'history', label: 'Past Records', icon: History },
    { id: 'notices', label: 'Notices', icon: Bell, alertCount: unreadCount },
  ];

  const reportScores = reportTermId ? scores.filter((s) => s.termId === reportTermId) : [];
  const reportTerm = terms.find((t) => t.id === reportTermId);
  const reportSession = sessions.find((s) => s.id === reportTerm?.sessionId);
  const reportComment = comments.find((c) => c.termId === reportTermId);

  return (
    <PortalLayout
      portalName="Parent Portal"
      userName={userAccount.fullName?.trim() || fbUser.displayName || 'Parent'}
      userEmail={userAccount.email || fbUser.email || undefined}
      userRoleLabel={`Parent · ${children.length} ${children.length === 1 ? 'Child' : 'Children'}`}
      userPhotoUrl={userAccount.photoUrl}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={goToTab}
      onLogout={onLogout}
      onBackHome={onBackHome}
      canGoBack={navStack.length > 1}
      onGoBack={goBack}
      unreadNoticesCount={unreadCount}
      notifications={parentNotifications}
      notificationBannerNoun={{ singular: 'notification', plural: 'notifications' }}
      onOpenNotification={() => goToTab('notices')}
      sidebarCard={{
        title: 'Fee Receipts',
        subtitle: 'Download and print your child’s fee receipts anytime.',
        actionLabel: 'View Receipts',
        onAction: () => goToTab('receipts'),
      }}
      headerRight={
        children.length > 1 ? (
          <select
            value={activeChildId}
            onChange={(e) => setActiveChildId(e.target.value)}
            aria-label="Select child"
            className="px-3 py-1.5 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-bold text-white focus:border-[#F5B71A]"
          >
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
              </option>
            ))}
          </select>
        ) : null
      }
    >
      {activeTab === 'notices' ? (
        <div className="space-y-4">
          <h2 className="text-2xl font-extrabold text-white">School &amp; Class Notices</h2>
          {announcements.length === 0 ? (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
              No notices yet.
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
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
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
                            Posted by {getNoticeAuthorLabel(ann)}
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
      ) : children.length === 0 || !activeChild ? (
        <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-8 text-center max-w-lg mx-auto">
          <Users className="w-8 h-8 text-[#F5B71A] mx-auto mb-3" />
          <h2 className="text-xl font-bold text-white">No Child Linked Yet</h2>
          <p className="text-sm text-[#B6ADD4] mt-2 leading-relaxed">
            Your parent account is approved. The school administrator will link your child&apos;s student record shortly so you can track attendance, assignments, teachers, receipts, and reports.
          </p>
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <div className="grid xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 space-y-6">
                {/* Welcome Banner */}
                <div className="brand-hero-gradient rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-xl">
                  <div className="flex items-center gap-4 min-w-0">
                    <Avatar name={activeChild.fullName} src={activeChild.photoUrl} size="lg" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F8C42F]">
                        {activeSession?.name || '2025/2026'} · {activeTerm?.name || 'Current Term'}
                      </p>
                      <h1 className="text-2xl font-extrabold text-white truncate">
                        {activeChild.fullName}
                      </h1>
                      <p className="text-xs text-white/85 font-mono mt-0.5">
                        {activeChild.studentCode} ·{' '}
                        {activeClass?.name || activeChild.desiredClassLabel || 'Unassigned'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReportTermId(settings.currentTermId)}
                    className="self-start sm:self-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] whitespace-nowrap"
                  >
                    <FileText className="w-4 h-4" />
                    View Report Card
                  </button>
                </div>

                {/* Quick Switch Cards */}
                <div className="grid sm:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => goToTab('assignments')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#2DD487] rounded-2xl p-5 transition-all"
                  >
                    <CheckSquare className="w-6 h-6 text-[#2DD487]" />
                    <h3 className="text-sm font-bold text-white mt-3">Daily Assignments</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {assignments.filter((a) => a.status === 'completed').length} completed
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('timetable')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#7C4DFF] rounded-2xl p-5 transition-all"
                  >
                    <CalendarDays className="w-6 h-6 text-[#F5B71A]" />
                    <h3 className="text-sm font-bold text-white mt-3">Timetable</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">{timetable.length} lessons / week</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('receipts')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#F5B71A] rounded-2xl p-5 transition-all"
                  >
                    <Receipt className="w-6 h-6 text-[#C4B5FD]" />
                    <h3 className="text-sm font-bold text-white mt-3">Fee Receipts</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">{payments.length} receipt(s)</p>
                  </button>
                </div>

                {/* Recent Assignments Preview */}
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-bold text-white">Recent Assignment Checks</h3>
                    <button
                      type="button"
                      onClick={() => goToTab('assignments')}
                      className="text-xs font-semibold text-[#F5B71A] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {sortedAssignments.length === 0 ? (
                    <p className="text-xs text-[#8E82B8] py-4">No assignment checks recorded yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {sortedAssignments.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between p-3.5 rounded-xl bg-[#140A2E] border border-[#2F1D63]"
                        >
                          <div>
                            <p className="text-sm font-bold text-white">Daily Assignment</p>
                            <p className="text-xs text-[#B6ADD4]">{formatNigerianDate(item.date)}</p>
                          </div>
                          {item.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#2DD487]">
                              <CheckCircle2 className="w-4 h-4" /> Completed
                            </span>
                          ) : item.status === 'not_completed' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#FB923C]">
                              <MinusCircle className="w-4 h-4" /> Not Completed
                            </span>
                          ) : item.status === 'missing' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#FCA5A5]">
                              <XCircle className="w-4 h-4" /> Missing
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#F5B71A]">
                              <Clock className="w-4 h-4" /> Pending
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Rail: Linked Teacher Basic Card (photo, name, phone ONLY!) */}
              <div className="xl:col-span-4 space-y-5">
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5">
                  <p className="text-xs font-bold text-[#F5B71A] mb-3">
                    Child&apos;s Class Teacher
                  </p>
                  {teacherCard ? (
                    <div className="flex items-center gap-3.5">
                      <Avatar name={teacherCard.fullName} src={teacherCard.photoUrl} size="lg" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {teacherCard.fullName}
                        </p>
                        <p className="text-xs text-[#B6ADD4] mt-0.5">{activeClass?.name}</p>
                        <a
                          href={teacherCard.phone ? `tel:${teacherCard.phone}` : undefined}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5B71A] mt-2 hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {teacherCard.phone || 'Phone not added'}
                        </a>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#8E82B8]">
                      A class teacher has not been assigned yet.
                    </p>
                  )}
                </div>

                {/* Attendance Summary */}
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white">Attendance This Term</h3>
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="bg-[#140A2E] rounded-xl p-3 border border-[#2F1D63]">
                      <p className="text-xl font-extrabold text-[#2DD487]">
                        {
                          attendance.filter(
                            (a) =>
                              a.termId === settings.currentTermId &&
                              (a.status === 'present' || a.status === 'late'),
                          ).length
                        }
                      </p>
                      <p className="text-[11px] text-[#B6ADD4]">Days Present</p>
                    </div>
                    <div className="bg-[#140A2E] rounded-xl p-3 border border-[#2F1D63]">
                      <p className="text-xl font-extrabold text-[#FCA5A5]">
                        {
                          attendance.filter(
                            (a) => a.termId === settings.currentTermId && a.status === 'absent',
                          ).length
                        }
                      </p>
                      <p className="text-[11px] text-[#B6ADD4]">Days Absent</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'timetable' && (
            <div className="bg-[#140A2E] border border-[#2F1D63] rounded-3xl p-5 sm:p-7">
              <InteractiveTimetable slots={timetable} classLabel={activeClass?.name} />
            </div>
          )}

          {activeTab === 'assignments' && (
            <div className="space-y-4">
              <h2 className="text-2xl font-extrabold text-white">
                Daily Assignment Checks · {activeChild.fullName}
              </h2>
              {sortedAssignments.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No assignment checks have been marked yet.
                </div>
              ) : (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
                  {sortedAssignments.map((item) => (
                    <div key={item.id} className="p-4 sm:px-6 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-white">Daily Assignment</p>
                        <p className="text-xs text-[#B6ADD4] mt-0.5">
                          {formatNigerianDate(item.date)} · {item.markedByName}
                        </p>
                      </div>
                      {item.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#2DD487]/15 text-[#2DD487] text-xs font-bold shrink-0">
                          <CheckCircle2 className="w-4 h-4" /> Completed
                        </span>
                      ) : item.status === 'not_completed' ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F97316]/15 text-[#FB923C] text-xs font-bold shrink-0">
                          <MinusCircle className="w-4 h-4" /> Not Completed
                        </span>
                      ) : item.status === 'missing' ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#EF4444]/15 text-[#FCA5A5] text-xs font-bold shrink-0">
                          <XCircle className="w-4 h-4" /> Missing
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F5B71A]/15 text-[#F5B71A] text-xs font-bold shrink-0">
                          <Clock className="w-4 h-4" /> Pending
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'results' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-2xl font-extrabold text-white">Assessments &amp; Report Cards</h2>
                <button
                  type="button"
                  onClick={() => setReportTermId(settings.currentTermId)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] self-start"
                >
                  <FileText className="w-4 h-4" /> Open Report Card
                </button>
              </div>
              {currentTermScores.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No approved results have been published for the current term yet.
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'receipts' && (
            <div className="space-y-4">
              <h2 className="text-2xl font-extrabold text-white">Fee Payment Receipts</h2>
              {payments.length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No payment receipts recorded yet.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {payments
                    .slice()
                    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveReceipt(p)}
                        className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#F5B71A] rounded-2xl p-5 transition-colors"
                      >
                        <p className="text-xs font-mono text-[#F5B71A]">{p.receiptNumber}</p>
                        <p className="text-xl font-extrabold text-white mt-1">
                          {formatNaira(p.amountPaid)}
                        </p>
                        <p className="text-xs font-semibold text-[#E5E0F7] mt-1">{p.feeLabel}</p>
                        <p className="text-[11px] text-[#8E82B8] mt-1">
                          {formatNigerianDate(p.paymentDate)} · {p.method}
                        </p>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-5">
              <h2 className="text-2xl font-extrabold text-white">
                Past Terms &amp; Classes · {activeChild.fullName}
              </h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {(activeChild.enrollmentHistory || []).length === 0 ? (
                  <div className="sm:col-span-2 bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                    Past class records will appear here as your child moves through terms and classes.
                  </div>
                ) : (
                  activeChild.enrollmentHistory.map((h) => (
                    <div
                      key={h.id}
                      className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{h.className}</p>
                        <p className="text-xs text-[#B6ADD4] mt-0.5">
                          {h.sessionName} · {h.teacherName}
                        </p>
                      </div>
                      <span className="capitalize text-xs font-bold text-[#F5B71A]">{h.status}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                {terms.map((t) => {
                  const ses = sessions.find((s) => s.id === t.sessionId);
                  const count = scores.filter((sc) => sc.termId === t.id).length;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setReportTermId(t.id)}
                      className="text-left bg-[#140A2E] border border-[#2F1D63] hover:border-[#F5B71A]/60 rounded-2xl p-4"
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
              student={activeChild}
              classNameLabel={activeClass?.name || activeChild.desiredClassLabel || 'Unassigned'}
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

          {activeReceipt && (
            <ReceiptModal
              settings={settings}
              payment={activeReceipt}
              onClose={() => setActiveReceipt(null)}
            />
          )}
        </>
      )}
    </PortalLayout>
  );
}
