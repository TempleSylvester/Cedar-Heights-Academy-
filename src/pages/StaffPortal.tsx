import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { doc, onSnapshot, where, limit } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  ClipboardCheck,
  CheckSquare,
  FileSpreadsheet,
  Bell,
  History,
  IdCard,
  Send,
  Lock,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Sparkles,
  Pencil,
  ArrowLeft,
  ArrowRight,
  Save,
  X,
  MinusCircle,
  Search,
  ChevronRight,
} from 'lucide-react';
import { PortalLayout, type NavItem, type PortalNotificationItem } from '../components/PortalLayout';
import { Avatar } from '../components/Avatar';
import { DigitalIdCard } from '../components/DigitalIdCard';
import { PhotoUploader } from '../components/PhotoUploader';
import { EditGuardBar } from '../components/EditGuard';
import { db } from '../lib/firebase';
import { calculateGrade, formatNigerianDate, isTermAutoLocked, todayIsoDate } from '../lib/api';
import {
  DEFAULT_SCHOOL_SETTINGS,
  logAuditEvent,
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
  AssignmentStatus,
  AttendanceRecord,
  IdCardChangeRequest,
  IdCardUpdateFields,
  SchoolClass,
  SchoolSettings,
  StaffProfile,
  StudentProfile,
  Subject,
  SubjectScore,
  Term,
  UserAccount,
} from '../types/school';

interface StaffPortalProps {
  fbUser: User;
  userAccount: UserAccount;
  onLogout: () => void;
  onBackHome: () => void;
}

type TabId = 'dashboard' | 'attendance' | 'assignments' | 'results' | 'notices' | 'history' | 'profile';

function getScoreFieldError(raw: string, label: string, maxScore: number): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return 'Enter a valid number';
  if (num < 0) return 'Cannot be negative';
  if (num > maxScore) return `${label} max is ${maxScore}`;
  return null;
}

export function StaffPortal({ fbUser, userAccount, onLogout, onBackHome }: StaffPortalProps) {
  const [navStack, setNavStack] = useState<TabId[]>(['dashboard']);
  const activeTab = navStack[navStack.length - 1];

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [assignments, setAssignments] = useState<AssignmentCheck[]>([]);
  const [scores, setScores] = useState<SubjectScore[]>([]);
  const [inboxAnnouncements, setInboxAnnouncements] = useState<Announcement[]>([]);
  const [sentAnnouncements, setSentAnnouncements] = useState<Announcement[]>([]);
  const [idCardRequests, setIdCardRequests] = useState<IdCardChangeRequest[]>([]);

  // Explicit Edit Protection toggles
  const [editingAttendance, setEditingAttendance] = useState(false);
  const [editingAssignments, setEditingAssignments] = useState(false);
  const [editingScores, setEditingScores] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);

  // Filters & Results batch entry state
  const [attDate, setAttDate] = useState(todayIsoDate());
  const [assignDate, setAssignDate] = useState(todayIsoDate());
  const [studentSearch, setStudentSearch] = useState('');
  const [batchStudentId, setBatchStudentId] = useState<string | null>(null);
  const [batchScoreDrafts, setBatchScoreDrafts] = useState<Record<string, Record<string, string>>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [submittingIdReq, setSubmittingIdReq] = useState(false);
  const [staffIdDraft, setStaffIdDraft] = useState({
    fullName: '',
    title: '',
    phone: '',
    photoUrl: '',
  });

  // Notice composer (targeted to Students, Parents, or Both!)
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeAudience, setNoticeAudience] = useState<'students' | 'parents' | 'students_parents'>('students_parents');
  const [noticeCategory, setNoticeCategory] = useState<'Notice' | 'Academic' | 'Event' | 'Urgent'>('Notice');
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function notify(msg: string) {
    setErrorMsg(null);
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  function showError(msg: string) {
    setToast(null);
    setErrorMsg(msg);
  }

  function goToTab(tab: string) {
    const next = tab as TabId;
    setErrorMsg(null);
    setNavStack((prev) => (prev[prev.length - 1] === next ? prev : [...prev, next]));
  }

  function goBack() {
    setErrorMsg(null);
    setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  useEffect(() => {
    const unsubs = [
      subscribeSchoolSettings(setSettings),
      subscribeCollection<SchoolClass>('classes', setClasses, [limit(60)]),
      subscribeCollection<Subject>('subjects', setSubjects, [limit(80)]),
      subscribeCollection<AcademicSession>('sessions', setSessions, [limit(20)]),
      subscribeCollection<Term>('terms', setTerms, [limit(60)]),
      subscribeCollection<Announcement>('announcements', setInboxAnnouncements, [
        where('audience', 'in', ['all', 'teachers']),
        limit(50),
      ]),
      subscribeCollection<Announcement>('announcements', setSentAnnouncements, [
        where('authorUid', '==', fbUser.uid),
        limit(50),
      ]),
      subscribeCollection<IdCardChangeRequest>('idCardRequests', setIdCardRequests, [
        where('requesterUid', '==', fbUser.uid),
        limit(20),
      ]),
    ];
    return () => unsubs.forEach((u) => u());
  }, [fbUser.uid]);

  const announcements = useMemo(() => {
    const map = new Map<string, Announcement>();
    for (const a of inboxAnnouncements) map.set(a.id, a);
    for (const a of sentAnnouncements) map.set(a.id, a);
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [inboxAnnouncements, sentAnnouncements]);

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
    if (!userAccount.linkedStaffId) {
      setStaff(null);
      return;
    }
    return onSnapshot(
      doc(db, 'staff', userAccount.linkedStaffId),
      (snap) => {
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() } as StaffProfile;
          setStaff(data);
        } else {
          setStaff(null);
        }
      },
      () => {
        setStaff(null);
      },
    );
  }, [userAccount.linkedStaffId]);

  useEffect(() => {
    if (!staff || editingProfile) return;
    setStaffIdDraft({
      fullName: staff.fullName || '',
      title: staff.title || 'Teacher',
      phone: staff.phone || '',
      photoUrl: staff.photoUrl || '',
    });
  }, [staff, editingProfile]);

  const assignedClass = classes.find((c) => c.id === staff?.assignedClassId);
  const activeTerm = terms.find((t) => t.id === settings.currentTermId);
  const activeSession = sessions.find((s) => s.id === settings.currentSessionId);
  const termLocked = isTermAutoLocked(activeTerm);

  useEffect(() => {
    if (!assignedClass) {
      setStudents([]);
      setAttendance([]);
      setAssignments([]);
      setScores([]);
      return;
    }
    const unsubs = [
      subscribeCollection<StudentProfile>('students', setStudents, [
        where('currentClassId', '==', assignedClass.id),
        limit(200),
      ]),
      subscribeCollection<AttendanceRecord>('attendance', setAttendance, [
        where('classId', '==', assignedClass.id),
        limit(200),
      ]),
      subscribeCollection<AssignmentCheck>('assignmentChecks', setAssignments, [
        where('classId', '==', assignedClass.id),
        limit(200),
      ]),
      subscribeCollection<SubjectScore>('scores', setScores, [
        where('classId', '==', assignedClass.id),
        where('termId', '==', settings.currentTermId),
        limit(1000),
      ]),
    ];
    return () => unsubs.forEach((u) => u());
  }, [assignedClass?.id, settings.currentTermId]);

  const activeSubjects = useMemo(
    () =>
      subjects.filter(
        (s) => s.active && (!assignedClass || s.sections.includes(assignedClass.section)),
      ),
    [subjects, assignedClass],
  );

  const sortedStudents = useMemo(
    () => [...students].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [students],
  );

  const filteredResultStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return sortedStudents;
    return sortedStudents.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        (s.studentCode || '').toLowerCase().includes(q),
    );
  }, [sortedStudents, studentSearch]);

  const teacherRelevantNotices = announcements.filter(
    (a) => a.audience === 'all' || a.audience === 'teachers',
  );
  const unreadNotices = teacherRelevantNotices.filter(
    (a) => !(a.readByUids || []).includes(fbUser.uid),
  );
  const unreadCount = unreadNotices.length;

  const returnedScores = scores.filter((s) => s.status === 'returned');
  const returnedCount = returnedScores.length;

  const staffNotifications = useMemo<PortalNotificationItem[]>(() => {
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
    for (const sc of returnedScores) {
      items.push({
        id: `ret-${sc.id}`,
        title: sc.studentName,
        secondaryText: sc.subjectName,
        subtitle: sc.adminNote ? `Returned: ${sc.adminNote}` : 'Returned for correction by Admin.',
        category: 'Result',
        timeLabel: sc.updatedAt ? formatNigerianDate(sc.updatedAt) : undefined,
        targetTab: 'results',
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
  }, [rejectedIdRequest, returnedScores, unreadNotices]);

  const batchStudentIndex = useMemo(
    () => (batchStudentId ? sortedStudents.findIndex((s) => s.id === batchStudentId) : -1),
    [batchStudentId, sortedStudents],
  );
  const batchStudent = batchStudentIndex >= 0 ? sortedStudents[batchStudentIndex] : null;

  function focusNextScoreInput(currentIdx: number) {
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[data-score-index]'),
    );
    const next = inputs.find((el) => {
      const idx = Number(el.dataset.scoreIndex);
      return idx > currentIdx && !el.disabled;
    });
    if (next) {
      next.focus();
      next.select();
    }
  }

  function openStudentBatch(studentId: string) {
    const initial: Record<string, Record<string, string>> = {};
    for (const sub of activeSubjects) {
      const existing = scores.find((s) => s.studentId === studentId && s.subjectId === sub.id);
      const subjDraft: Record<string, string> = {};
      for (const a of settings.assessments) {
        subjDraft[a.id] = existing?.values?.[a.id] !== undefined ? String(existing.values[a.id]) : '';
      }
      initial[sub.id] = subjDraft;
    }
    setBatchScoreDrafts(initial);
    setErrorMsg(null);
    setBatchStudentId(studentId);
  }

  function closeStudentBatch() {
    setErrorMsg(null);
    setBatchStudentId(null);
  }

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
    { id: 'assignments', label: 'Assignment Checks', icon: CheckSquare },
    { id: 'results', label: 'Upload Results', icon: FileSpreadsheet, alertCount: returnedCount },
    { id: 'notices', label: 'Notices', icon: Bell, alertCount: unreadCount },
    { id: 'history', label: 'Teaching History', icon: History },
    { id: 'profile', label: 'Profile & ID Card', icon: IdCard, alertCount: rejectedIdRequest ? 1 : 0 },
  ];

  async function markAttendance(studentId: string, status: AttendanceRecord['status']) {
    if (!staff || !assignedClass || !editingAttendance || termLocked) return;
    const recId = `att-${assignedClass.id}-${attDate}-${studentId}`;
    await saveDocument<AttendanceRecord>('attendance', recId, {
      id: recId,
      date: attDate,
      classId: assignedClass.id,
      sessionId: settings.currentSessionId,
      termId: settings.currentTermId,
      studentId,
      status,
      recordedByStaffId: staff.id,
      recordedByName: staff.fullName,
    });
  }

  async function markAssignmentCheck(studentId: string, status: AssignmentStatus) {
    if (!staff || !assignedClass || !editingAssignments || termLocked) return;
    const checkId = `chk-${assignedClass.id}-${assignDate}-${studentId}`;
    await saveDocument<AssignmentCheck>('assignmentChecks', checkId, {
      id: checkId,
      date: assignDate,
      classId: assignedClass.id,
      sessionId: settings.currentSessionId,
      termId: settings.currentTermId,
      studentId,
      status,
      markedByStaffId: staff.id,
      markedByName: staff.fullName,
    });
  }

  async function saveStudentBatch(
    student: StudentProfile,
    submitForApproval: boolean,
    returnToList = true,
  ) {
    if (!staff || !assignedClass || !editingScores || termLocked) return;

    const prepared: Array<{ scoreId: string; payload: SubjectScore }> = [];
    const invalidSummaries: string[] = [];
    const now = new Date().toISOString();

    for (const sub of activeSubjects) {
      const scoreId = `scr-${settings.currentTermId}-${sub.id}-${student.id}`;
      const existing = scores.find((s) => s.id === scoreId);
      if (existing && (existing.status === 'published' || existing.status === 'locked')) {
        continue;
      }

      const subDraft = batchScoreDrafts[sub.id] || {};
      const hasAnyInput = settings.assessments.some((a) => {
        const raw = subDraft[a.id] ?? (existing?.values?.[a.id] !== undefined ? String(existing.values[a.id]) : '');
        return raw.trim() !== '';
      });
      if (!existing && !hasAnyInput) continue;

      const values: Record<string, number> = {};
      let total = 0;
      let maxPossible = 0;
      const subjErrors: string[] = [];

      for (const a of settings.assessments) {
        const raw = subDraft[a.id] ?? (existing?.values?.[a.id] !== undefined ? String(existing.values[a.id]) : '');
        const err = getScoreFieldError(raw, a.label, a.maxScore);
        if (err) {
          subjErrors.push(err);
          continue;
        }
        const num = raw.trim() === '' ? 0 : Number(raw.trim());
        values[a.id] = num;
        total += num;
        maxPossible += a.maxScore;
      }

      if (subjErrors.length > 0) {
        invalidSummaries.push(`${sub.name} (${subjErrors.join(', ')})`);
        continue;
      }

      const { grade, remark } = calculateGrade(total, maxPossible, settings.gradingScale);
      prepared.push({
        scoreId,
        payload: {
          id: scoreId,
          studentId: student.id,
          studentName: student.fullName,
          classId: assignedClass.id,
          className: assignedClass.name,
          sessionId: settings.currentSessionId,
          sessionName: activeSession?.name || '—',
          termId: settings.currentTermId,
          termName: activeTerm?.name || '—',
          subjectId: sub.id,
          subjectName: sub.name,
          values,
          total,
          grade,
          remark,
          teacherId: staff.id,
          teacherUid: fbUser.uid,
          teacherName: staff.fullName,
          status: submitForApproval ? 'submitted' : 'draft',
          updatedAt: now,
        },
      });
    }

    if (invalidSummaries.length > 0) {
      showError(`Fix invalid marks before saving: ${invalidSummaries.join(' · ')}.`);
      return;
    }
    if (prepared.length === 0) {
      showError('Enter at least one mark in an unlocked subject before saving.');
      return;
    }

    setSavingBatch(true);
    try {
      await Promise.all(
        prepared.map((item) => saveDocument<SubjectScore>('scores', item.scoreId, item.payload)),
      );
      void logAuditEvent({
        actorUid: fbUser.uid,
        actorEmail: fbUser.email || undefined,
        actorRole: 'teacher',
        category: 'grade',
        action: submitForApproval ? 'scores_submitted' : 'scores_saved_draft',
        targetId: student.id,
        summary: `${submitForApproval ? 'Submitted' : 'Saved draft'} ${prepared.length} subject score(s) for ${student.fullName} (${assignedClass.name}).`,
      });
      if (returnToList) {
        setBatchStudentId(null);
      }
      notify(
        submitForApproval
          ? `Submitted ${prepared.length} subject${prepared.length === 1 ? '' : 's'} for ${student.fullName} for Admin approval.`
          : `Saved ${prepared.length} subject draft${prepared.length === 1 ? '' : 's'} for ${student.fullName}.`,
      );
    } finally {
      setSavingBatch(false);
    }
  }

  function startEditNotice(ann: Announcement) {
    setEditingNoticeId(ann.id);
    setNoticeTitle(ann.title);
    setNoticeBody(ann.body);
    if (
      ann.audience === 'students' ||
      ann.audience === 'parents' ||
      ann.audience === 'students_parents'
    ) {
      setNoticeAudience(ann.audience);
    }
    setNoticeCategory(ann.category || 'Notice');
    setErrorMsg(null);
  }

  function cancelEditNotice() {
    setEditingNoticeId(null);
    setNoticeTitle('');
    setNoticeBody('');
    setNoticeAudience('students_parents');
    setNoticeCategory('Notice');
  }

  async function handlePostNotice(e: FormEvent) {
    e.preventDefault();
    if (!staff || !noticeTitle.trim() || !noticeBody.trim()) return;
    const now = new Date().toISOString();
    const authorClassName = assignedClass?.name || '';
    if (editingNoticeId) {
      await updateDocument('announcements', editingNoticeId, {
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        audience: noticeAudience,
        category: noticeCategory,
        authorClassName,
        date: now,
        updatedAt: now,
        readByUids: [fbUser.uid],
      });
      cancelEditNotice();
      notify('Notice updated and resent to selected portals!');
      return;
    }
    const id = makeSafeId('ann');
    await saveDocument<Announcement>('announcements', id, {
      id,
      title: noticeTitle.trim(),
      body: noticeBody.trim(),
      date: now,
      audience: noticeAudience,
      category: noticeCategory,
      authorName: staff.fullName,
      authorClassName,
      authorUid: fbUser.uid,
      authorRole: 'teacher',
      readByUids: [fbUser.uid],
    });
    setNoticeTitle('');
    setNoticeBody('');
    notify('Notice posted and sent to selected portals!');
  }

  function toggleProfileEdit(next: boolean) {
    setErrorMsg(null);
    if (next && staff) {
      const base = pendingIdRequest?.proposedChanges || {};
      setStaffIdDraft({
        fullName: base.fullName ?? staff.fullName ?? '',
        title: base.title ?? staff.title ?? 'Teacher',
        phone: base.phone ?? staff.phone ?? '',
        photoUrl: base.photoUrl ?? staff.photoUrl ?? '',
      });
    }
    setEditingProfile(next);
  }

  function formatChangedFieldLabels(changes: IdCardUpdateFields): string {
    const labels: string[] = [];
    if (changes.fullName !== undefined) labels.push('Full Name');
    if (changes.title !== undefined) labels.push('Role / Title');
    if (changes.phone !== undefined) labels.push('Phone Number');
    if (changes.photoUrl !== undefined) labels.push('Profile Photo');
    return labels.join(', ');
  }

  async function handleProfilePhoto(url: string) {
    setStaffIdDraft((prev) => ({ ...prev, photoUrl: url }));
    notify('New photo ready. Click "Submit for Admin Approval" to send it for review.');
  }

  async function handleSubmitStaffIdRequest(e: FormEvent) {
    e.preventDefault();
    if (!staff || !editingProfile) return;
    setErrorMsg(null);

    const nextName = staffIdDraft.fullName.trim();
    const nextTitle = staffIdDraft.title.trim();
    const nextPhone = staffIdDraft.phone.trim();
    const nextPhoto = staffIdDraft.photoUrl.trim();

    if (!nextName) {
      showError('Full Name cannot be empty.');
      return;
    }

    const currentSnapshot: IdCardUpdateFields = {
      fullName: staff.fullName || '',
      title: staff.title || 'Teacher',
      phone: staff.phone || '',
      photoUrl: staff.photoUrl || '',
    };

    const proposedChanges: IdCardUpdateFields = {};
    if (nextName !== (staff.fullName || '').trim()) proposedChanges.fullName = nextName;
    if (nextTitle !== (staff.title || 'Teacher').trim()) proposedChanges.title = nextTitle;
    if (nextPhone !== (staff.phone || '').trim()) proposedChanges.phone = nextPhone;
    if (nextPhoto !== (staff.photoUrl || '').trim()) proposedChanges.photoUrl = nextPhoto;

    if (Object.keys(proposedChanges).length === 0) {
      showError('No changes detected. Update at least one field or photo before submitting.');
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
          requesterEmail: staff.email || userAccount.email || fbUser.email || '',
          requesterRole: 'teacher',
          targetId: staff.id,
          idCode: staff.staffCode,
          currentSnapshot,
          proposedChanges,
          status: 'pending',
          submittedAt: nowIso,
        };
        await saveDocument<IdCardChangeRequest>('idCardRequests', reqId, payload);
      }
      setEditingProfile(false);
      notify('Your ID card edits have been submitted and are pending Admin approval.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to submit ID card changes.');
    } finally {
      setSubmittingIdReq(false);
    }
  }

  return (
    <PortalLayout
      portalName="Staff Portal"
      userName={staff?.fullName?.trim() || userAccount.fullName?.trim() || fbUser.displayName || 'Teacher'}
      userEmail={staff?.email || userAccount.email || fbUser.email || undefined}
      userRoleLabel={assignedClass ? `${assignedClass.name} Teacher` : 'Teacher'}
      userPhotoUrl={staff?.photoUrl || userAccount.photoUrl}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={goToTab}
      onLogout={onLogout}
      onBackHome={onBackHome}
      canGoBack={navStack.length > 1}
      onGoBack={goBack}
      unreadNoticesCount={staffNotifications.length}
      notifications={staffNotifications}
      notificationBannerNoun={{ singular: 'notification', plural: 'notifications' }}
      onOpenNotification={(item) => {
        if (item.targetTab === 'results') setBatchStudentId(null);
        goToTab(item.targetTab);
      }}
      sidebarCard={{
        title: 'Daily Assignment Check',
        subtitle: 'Mark completed classwork — parents see it live.',
        actionLabel: 'Open Checklist',
        onAction: () => goToTab('assignments'),
      }}
    >
      {toast && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#2DD487]/15 border border-[#2DD487]/40 text-xs font-semibold text-[#86EFAC]">
          {toast}
        </div>
      )}
      {errorMsg && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/50 text-xs font-semibold text-[#FCA5A5] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="text-[#FCA5A5] hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!staff ? (
        <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-8 text-center max-w-lg mx-auto">
          <Sparkles className="w-8 h-8 text-[#F5B71A] mx-auto mb-3" />
          <h2 className="text-xl font-bold text-white">Waiting for Class Assignment</h2>
          <p className="text-sm text-[#B6ADD4] mt-2 leading-relaxed">
            Your staff account is approved. The school administrator will link your Staff ID and assign your class shortly.
          </p>
        </div>
      ) : (
        <>
          {termLocked && (
            <div className="mb-5 p-3.5 rounded-2xl bg-[#F5B71A]/15 border border-[#F5B71A]/40 text-xs text-[#FDE047] flex items-center gap-2 font-semibold">
              <Lock className="w-4 h-4 shrink-0" />
              This term ({activeTerm?.name}) has reached its closing date and is now locked for editing.
            </div>
          )}

          {/* DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="grid xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 space-y-6">
                <div className="brand-hero-gradient rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
                  <div className="flex items-center gap-4 min-w-0">
                    <Avatar name={staff.fullName} src={staff.photoUrl} size="lg" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F8C42F]">
                        {activeSession?.name || '2025/2026'} · {activeTerm?.name || 'Current Term'}
                      </p>
                      <h1 className="text-2xl font-extrabold text-white truncate">{staff.fullName}</h1>
                      <p className="text-xs text-white/85 mt-0.5">
                        {assignedClass ? `Assigned Class: ${assignedClass.name}` : 'No class assigned yet'} · {staff.staffCode}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => goToTab('assignments')}
                    className="self-start sm:self-auto px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] whitespace-nowrap"
                  >
                    Mark Assignments
                  </button>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => goToTab('attendance')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#2DD487] rounded-2xl p-5"
                  >
                    <ClipboardCheck className="w-6 h-6 text-[#2DD487]" />
                    <h3 className="text-sm font-bold text-white mt-3">Attendance</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">{students.length} students in class</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('results')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#F5B71A] rounded-2xl p-5"
                  >
                    <FileSpreadsheet className="w-6 h-6 text-[#F5B71A]" />
                    <h3 className="text-sm font-bold text-white mt-3">Upload Results</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {returnedCount > 0 ? `${returnedCount} returned for review` : 'Submit for Admin approval'}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToTab('notices')}
                    className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#7C4DFF] rounded-2xl p-5"
                  >
                    <Bell className="w-6 h-6 text-[#C4B5FD]" />
                    <h3 className="text-sm font-bold text-white mt-3">Post Notice</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">Students, Parents, or Both</p>
                  </button>
                </div>

                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6">
                  <h3 className="text-base font-bold text-white mb-4">
                    Class Roster {assignedClass ? `· ${assignedClass.name}` : ''}
                  </h3>
                  {students.length === 0 ? (
                    <p className="text-xs text-[#8E82B8] py-4">
                      No students are enrolled in your assigned class yet. Only Admins can register new students.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {students.map((st) => (
                        <div
                          key={st.id}
                          className="flex items-center gap-3 p-3 rounded-xl bg-[#140A2E] border border-[#2F1D63]"
                        >
                          <Avatar name={st.fullName} src={st.photoUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">{st.fullName}</p>
                            <p className="text-[11px] font-mono text-[#F5B71A]">{st.studentCode}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="xl:col-span-4 space-y-5">
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white">Results Status</h3>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#B6ADD4]">Draft</span>
                    <span className="font-mono font-bold text-white">
                      {scores.filter((s) => s.status === 'draft').length}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#B6ADD4]">Waiting Admin Approval</span>
                    <span className="font-mono font-bold text-[#F5B71A]">
                      {scores.filter((s) => s.status === 'submitted').length}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#B6ADD4]">Published</span>
                    <span className="font-mono font-bold text-[#2DD487]">
                      {scores.filter((s) => s.status === 'published' || s.status === 'locked').length}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#B6ADD4]">Returned for Correction</span>
                    <span className="font-mono font-bold text-[#FCA5A5]">{returnedCount}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ATTENDANCE */}
          {activeTab === 'attendance' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">Daily Attendance</h2>
                  <p className="text-xs text-[#B6ADD4] mt-0.5">
                    Click Unlock Editing before tapping attendance status.
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <input
                    type="date"
                    value={attDate}
                    onChange={(e) => setAttDate(e.target.value)}
                    className="px-3.5 py-1.5 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs text-white"
                  />
                  <EditGuardBar
                    isEditing={editingAttendance}
                    onToggleEdit={setEditingAttendance}
                    locked={termLocked}
                    lockedReason="Term is locked"
                  />
                </div>
              </div>

              <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
                {students.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#B6ADD4]">No students in this class yet.</p>
                ) : (
                  students.map((st) => {
                    const rec = attendance.find((a) => a.studentId === st.id && a.date === attDate);
                    return (
                      <div key={st.id} className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={st.fullName} src={st.photoUrl} size="sm" />
                          <div>
                            <p className="text-sm font-bold text-white">{st.fullName}</p>
                            <p className="text-[11px] font-mono text-[#8E82B8]">{st.studentCode}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(['present', 'late', 'absent', 'excused'] as const).map((status) => {
                            const active = rec?.status === status;
                            return (
                              <button
                                key={status}
                                type="button"
                                disabled={!editingAttendance || termLocked}
                                onClick={() => markAttendance(st.id, status)}
                                className={`px-3 py-1 rounded-full text-xs font-bold capitalize transition-colors disabled:opacity-50 ${
                                  active
                                    ? status === 'present'
                                      ? 'bg-[#2DD487] text-[#052E1C]'
                                      : status === 'absent'
                                        ? 'bg-[#EF4444] text-white'
                                        : 'bg-[#F5B71A] text-[#1D0B44]'
                                    : 'bg-[#0D0620] text-[#B6ADD4] border border-[#2F1D63] hover:text-white'
                                }`}
                              >
                                {status}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* DAILY ASSIGNMENT CHECKLIST (Overall per student for selected date) */}
          {activeTab === 'assignments' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">Assignment Checks</h2>
                  <p className="text-xs text-[#B6ADD4] mt-0.5">
                    Mark each student&apos;s overall daily assignment status for the selected date. Syncs live to Student and Parent portals.
                  </p>
                </div>
                <EditGuardBar
                  isEditing={editingAssignments}
                  onToggleEdit={setEditingAssignments}
                  locked={termLocked}
                  lockedReason="Term is locked"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  value={assignDate}
                  onChange={(e) => setAssignDate(e.target.value)}
                  className="px-3.5 py-2 rounded-xl bg-[#1D1040] border border-[#2F1D63] text-xs text-white"
                />
              </div>

              <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
                {students.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#B6ADD4]">No students in this class yet.</p>
                ) : (
                  students.map((st) => {
                    const dailyId = assignedClass
                      ? `chk-${assignedClass.id}-${assignDate}-${st.id}`
                      : '';
                    const chk =
                      assignments.find((a) => a.id === dailyId) ||
                      assignments.find(
                        (a) => a.studentId === st.id && a.date === assignDate && !a.subjectId,
                      ) ||
                      assignments.find((a) => a.studentId === st.id && a.date === assignDate);
                    const statusOptions: Array<{
                      value: AssignmentStatus;
                      label: string;
                      icon: typeof CheckCircle2;
                      activeClass: string;
                    }> = [
                      {
                        value: 'completed',
                        label: 'Completed',
                        icon: CheckCircle2,
                        activeClass: 'bg-[#2DD487] text-[#052E1C]',
                      },
                      {
                        value: 'not_completed',
                        label: 'Not Completed',
                        icon: MinusCircle,
                        activeClass: 'bg-[#F97316] text-white',
                      },
                      {
                        value: 'pending',
                        label: 'Pending',
                        icon: Clock,
                        activeClass: 'bg-[#F5B71A] text-[#1D0B44]',
                      },
                      {
                        value: 'missing',
                        label: 'Missing',
                        icon: XCircle,
                        activeClass: 'bg-[#EF4444] text-white',
                      },
                    ];
                    return (
                      <div key={st.id} className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={st.fullName} src={st.photoUrl} size="sm" />
                          <div>
                            <p className="text-sm font-bold text-white">{st.fullName}</p>
                            <p className="text-[11px] font-mono text-[#8E82B8]">{st.studentCode}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {statusOptions.map((opt) => {
                            const active = chk?.status === opt.value;
                            const Icon = opt.icon;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={!editingAssignments || termLocked}
                                onClick={() => markAssignmentCheck(st.id, opt.value)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-colors disabled:opacity-50 ${
                                  active
                                    ? opt.activeClass
                                    : 'bg-[#0D0620] text-[#B6ADD4] border border-[#2F1D63] hover:text-white'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* UPLOAD RESULTS (Student-Only List -> Dedicated All-Subjects Sheet with Tab/Enter flow) */}
          {activeTab === 'results' && (
            <div className="space-y-4">
              {batchStudent ? (
                (() => {
                  const hasBatchErrors = activeSubjects.some((sub) => {
                    const existing = scores.find(
                      (s) => s.studentId === batchStudent.id && s.subjectId === sub.id,
                    );
                    if (existing && (existing.status === 'published' || existing.status === 'locked')) {
                      return false;
                    }
                    const subDraft = batchScoreDrafts[sub.id] || {};
                    return settings.assessments.some((a) => {
                      const raw =
                        subDraft[a.id] ??
                        (existing?.values?.[a.id] !== undefined ? String(existing.values[a.id]) : '');
                      return getScoreFieldError(raw, a.label, a.maxScore) !== null;
                    });
                  });
                  const nextStudent =
                    batchStudentIndex >= 0 && batchStudentIndex < sortedStudents.length - 1
                      ? sortedStudents[batchStudentIndex + 1]
                      : null;
                  const maxPossibleTotal = settings.assessments.reduce((sum, a) => sum + a.maxScore, 0);
                  const totalInputsCount = activeSubjects.length * settings.assessments.length;

                  return (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <button
                            type="button"
                            onClick={closeStudentBatch}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-bold text-[#E5E0F7] hover:border-[#F5B71A] hover:text-white"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Back to Student List
                          </button>
                          {nextStudent && (
                            <button
                              type="button"
                              onClick={() => openStudentBatch(nextStudent.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#271556] border border-[#5E2FD6]/50 text-xs font-bold text-[#E5E0F7] hover:border-[#F5B71A] hover:text-white"
                            >
                              Next: {nextStudent.fullName}
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <EditGuardBar
                          isEditing={editingScores}
                          onToggleEdit={setEditingScores}
                          locked={termLocked}
                          lockedReason="Term is locked"
                        />
                      </div>

                      <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={batchStudent.fullName} src={batchStudent.photoUrl} size="md" />
                          <div className="min-w-0">
                            <h2 className="text-xl font-extrabold text-white truncate">
                              {batchStudent.fullName}
                            </h2>
                            <p className="text-xs text-[#B6ADD4] mt-0.5">
                              <span className="font-mono text-[#F5B71A]">{batchStudent.studentCode}</span>
                              {assignedClass ? ` · ${assignedClass.name}` : ''}
                              {` · ${activeSubjects.length} subjects`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={!editingScores || termLocked || savingBatch || hasBatchErrors}
                            onClick={() => saveStudentBatch(batchStudent, false, true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#271556] border border-[#5E2FD6]/60 text-white text-xs font-bold hover:bg-[#5E2FD6] disabled:opacity-40"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingBatch ? 'Saving...' : 'Save & Return'}
                          </button>
                          <button
                            type="button"
                            disabled={!editingScores || termLocked || savingBatch || hasBatchErrors}
                            onClick={() => saveStudentBatch(batchStudent, true, true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] disabled:opacity-40"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {savingBatch ? 'Submitting...' : 'Submit & Return'}
                          </button>
                        </div>
                      </div>

                      {editingScores && !termLocked && (
                        <p className="text-[11px] text-[#B6ADD4] px-1">
                          Press <span className="font-semibold text-white">Tab</span> or{' '}
                          <span className="font-semibold text-white">Enter / Next</span> on your keyboard to move smoothly from one mark to the next.
                        </p>
                      )}

                      {hasBatchErrors && (
                        <div className="px-4 py-3 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/50 text-xs font-semibold text-[#FCA5A5] flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          One or more marks exceed the allowed limit or are invalid. Fix the red highlighted fields before saving or submitting.
                        </div>
                      )}

                      <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl overflow-hidden divide-y divide-[#2F1D63]">
                        {activeSubjects.length === 0 ? (
                          <div className="p-8 text-center text-xs text-[#B6ADD4]">
                            No active subjects found for this class.
                          </div>
                        ) : (
                          activeSubjects.map((sub, subIdx) => {
                            const existing = scores.find(
                              (s) => s.studentId === batchStudent.id && s.subjectId === sub.id,
                            );
                            const lockedSub =
                              !editingScores ||
                              termLocked ||
                              existing?.status === 'published' ||
                              existing?.status === 'locked';
                            const subDraft = batchScoreDrafts[sub.id] || {};
                            let liveTotal = 0;
                            let anySubValue = false;
                            let subHasError = false;
                            const cellStates = settings.assessments.map((a, assessIdx) => {
                              const raw =
                                subDraft[a.id] ??
                                (existing?.values?.[a.id] !== undefined
                                  ? String(existing.values[a.id])
                                  : '');
                              const err = getScoreFieldError(raw, a.label, a.maxScore);
                              if (err) subHasError = true;
                              if (raw.trim() !== '') {
                                anySubValue = true;
                                const num = Number(raw.trim());
                                if (Number.isFinite(num) && !err) liveTotal += num;
                              }
                              const seqIndex = subIdx * settings.assessments.length + assessIdx;
                              return { assessment: a, raw, err, seqIndex };
                            });
                            const liveGrade =
                              anySubValue && !subHasError
                                ? calculateGrade(liveTotal, maxPossibleTotal, settings.gradingScale).grade
                                : existing?.grade || '—';

                            return (
                              <div
                                key={sub.id}
                                className={`p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                                  subHasError ? 'bg-[#EF4444]/5' : ''
                                }`}
                              >
                                <div className="min-w-0 lg:w-56 shrink-0">
                                  <div className="flex items-center justify-between lg:justify-start gap-2">
                                    <p className="text-sm font-bold text-white truncate">{sub.name}</p>
                                    <span
                                      className={`lg:hidden inline-block px-2 py-0.5 rounded-full text-[10px] font-bold capitalize shrink-0 ${
                                        existing?.status === 'published' || existing?.status === 'locked'
                                          ? 'bg-[#2DD487]/15 text-[#2DD487]'
                                          : existing?.status === 'submitted'
                                            ? 'bg-[#F5B71A]/15 text-[#F5B71A]'
                                            : existing?.status === 'returned'
                                              ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                              : 'bg-white/10 text-[#B6ADD4]'
                                      }`}
                                    >
                                      {existing?.status || 'new'}
                                    </span>
                                  </div>
                                  {existing?.status === 'returned' && existing.adminNote && (
                                    <p className="inline-flex items-center gap-1 text-[11px] text-[#FCA5A5] mt-0.5">
                                      <AlertCircle className="w-3 h-3 shrink-0" /> {existing.adminNote}
                                    </p>
                                  )}
                                </div>

                                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-start gap-2.5 flex-1">
                                  {cellStates.map(({ assessment: a, raw, err, seqIndex }) => (
                                    <div key={a.id} className="min-w-0 sm:w-28">
                                      <label
                                        htmlFor={`score-${sub.id}-${a.id}`}
                                        className="block text-[10px] font-semibold text-[#B6ADD4] mb-1 truncate"
                                      >
                                        {a.label} (max {a.maxScore})
                                      </label>
                                      <input
                                        id={`score-${sub.id}-${a.id}`}
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        tabIndex={lockedSub ? -1 : seqIndex + 1}
                                        enterKeyHint={seqIndex === totalInputsCount - 1 ? 'done' : 'next'}
                                        data-score-index={seqIndex}
                                        disabled={lockedSub}
                                        value={raw}
                                        placeholder="0"
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            focusNextScoreInput(seqIndex);
                                          }
                                        }}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setBatchScoreDrafts((prev) => ({
                                            ...prev,
                                            [sub.id]: { ...(prev[sub.id] || {}), [a.id]: val },
                                          }));
                                        }}
                                        className={`w-full text-center px-2.5 py-2 rounded-xl border text-sm font-mono disabled:opacity-50 focus:outline-none ${
                                          err
                                            ? 'bg-[#EF4444]/15 border-[#EF4444] text-[#FCA5A5] focus:border-[#EF4444]'
                                            : 'bg-[#0D0620] border-[#2F1D63] text-white focus:border-[#F5B71A]'
                                        }`}
                                      />
                                      {err && (
                                        <p className="text-[10px] font-semibold text-[#FCA5A5] mt-1">
                                          {err}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>

                                <div className="flex items-center justify-between lg:justify-end gap-4 pt-1 lg:pt-0 lg:w-48 shrink-0 text-xs">
                                  <div className="flex items-center gap-3">
                                    <div>
                                      <span className="text-[10px] text-[#8E82B8] block">Total</span>
                                      <span className="font-mono font-bold text-white">
                                        {subHasError
                                          ? '—'
                                          : anySubValue
                                            ? `${liveTotal}/${maxPossibleTotal}`
                                            : '—'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-[#8E82B8] block">Grade</span>
                                      <span className="font-bold text-[#F5B71A]">
                                        {subHasError ? '—' : liveGrade}
                                      </span>
                                    </div>
                                  </div>
                                  <span
                                    className={`hidden lg:inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold capitalize shrink-0 ${
                                      existing?.status === 'published' || existing?.status === 'locked'
                                        ? 'bg-[#2DD487]/15 text-[#2DD487]'
                                        : existing?.status === 'submitted'
                                          ? 'bg-[#F5B71A]/15 text-[#F5B71A]'
                                          : existing?.status === 'returned'
                                            ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                            : 'bg-white/10 text-[#B6ADD4]'
                                    }`}
                                  >
                                    {existing?.status || 'new'}
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <button
                          type="button"
                          onClick={closeStudentBatch}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-bold text-[#E5E0F7] hover:border-[#F5B71A] hover:text-white"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Back to Student List
                        </button>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={!editingScores || termLocked || savingBatch || hasBatchErrors}
                            onClick={() => saveStudentBatch(batchStudent, false, true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#271556] border border-[#5E2FD6]/60 text-white text-xs font-bold hover:bg-[#5E2FD6] disabled:opacity-40"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingBatch ? 'Saving...' : 'Save & Return'}
                          </button>
                          <button
                            type="button"
                            disabled={!editingScores || termLocked || savingBatch || hasBatchErrors}
                            onClick={() => saveStudentBatch(batchStudent, true, true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] disabled:opacity-40"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {savingBatch ? 'Submitting...' : 'Submit & Return'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-extrabold text-white">Upload Results</h2>
                      <p className="text-xs text-[#B6ADD4] mt-0.5">
                        Select a student to open their full subject sheet and enter marks. Submitted results go to the Admin for approval.
                      </p>
                    </div>
                    <EditGuardBar
                      isEditing={editingScores}
                      onToggleEdit={setEditingScores}
                      locked={termLocked}
                      lockedReason="Term is locked"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                      <Search className="w-4 h-4 text-[#8E82B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        placeholder="Search by student name or ID..."
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1D1040] border border-[#2F1D63] text-xs text-white placeholder:text-[#8E82B8] focus:outline-none focus:border-[#F5B71A]"
                      />
                    </div>
                    <span className="text-xs font-semibold text-[#B6ADD4]">
                      {filteredResultStudents.length} student{filteredResultStudents.length === 1 ? '' : 's'}
                      {activeSubjects.length > 0 ? ` · ${activeSubjects.length} subjects` : ''}
                    </span>
                  </div>

                  <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
                    {filteredResultStudents.length === 0 ? (
                      <p className="p-8 text-center text-sm text-[#B6ADD4]">
                        {students.length === 0
                          ? 'No students in your class yet.'
                          : 'No students match your search.'}
                      </p>
                    ) : (
                      filteredResultStudents.map((st) => {
                        const studentScores = scores.filter((s) => s.studentId === st.id);
                        const totalSubjects = activeSubjects.length;
                        const enteredCount = studentScores.filter((s) =>
                          activeSubjects.some((sub) => sub.id === s.subjectId),
                        ).length;
                        const returnedCnt = studentScores.filter((s) => s.status === 'returned').length;
                        const publishedCnt = studentScores.filter(
                          (s) => s.status === 'published' || s.status === 'locked',
                        ).length;
                        const submittedCnt = studentScores.filter((s) => s.status === 'submitted').length;
                        const draftCnt = studentScores.filter((s) => s.status === 'draft').length;

                        let statusLabel = 'Not Started';
                        let statusClass = 'bg-white/10 text-[#B6ADD4]';
                        if (returnedCnt > 0) {
                          statusLabel = `${returnedCnt} Returned`;
                          statusClass = 'bg-[#EF4444]/15 text-[#FCA5A5]';
                        } else if (totalSubjects > 0 && publishedCnt >= totalSubjects) {
                          statusLabel = 'All Published';
                          statusClass = 'bg-[#2DD487]/15 text-[#2DD487]';
                        } else if (totalSubjects > 0 && submittedCnt + publishedCnt >= totalSubjects) {
                          statusLabel = 'Submitted';
                          statusClass = 'bg-[#F5B71A]/15 text-[#F5B71A]';
                        } else if (publishedCnt > 0) {
                          statusLabel = `Published ${publishedCnt}/${totalSubjects}`;
                          statusClass = 'bg-[#2DD487]/15 text-[#2DD487]';
                        } else if (submittedCnt > 0) {
                          statusLabel = `Submitted ${submittedCnt}/${totalSubjects}`;
                          statusClass = 'bg-[#F5B71A]/15 text-[#F5B71A]';
                        } else if (draftCnt > 0 || enteredCount > 0) {
                          statusLabel = `Draft ${enteredCount}/${totalSubjects}`;
                          statusClass = 'bg-[#5E2FD6]/30 text-[#C4B5FD]';
                        }

                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => openStudentBatch(st.id)}
                            className="w-full p-4 sm:px-6 flex items-center justify-between gap-3 text-left hover:bg-[#271556]/60 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar name={st.fullName} src={st.photoUrl} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">{st.fullName}</p>
                                <p className="text-[11px] text-[#8E82B8] mt-0.5 truncate">
                                  <span className="font-mono text-[#F5B71A]">{st.studentCode}</span>
                                  {assignedClass ? ` · ${assignedClass.name}` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${statusClass}`}
                              >
                                {statusLabel}
                              </span>
                              <span className="hidden sm:inline text-xs font-semibold text-[#B6ADD4]">
                                {enteredCount}/{totalSubjects}
                              </span>
                              <ChevronRight className="w-4 h-4 text-[#8E82B8]" />
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TARGETED NOTICES */}
          {activeTab === 'notices' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <form
                onSubmit={handlePostNotice}
                className="lg:col-span-5 bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4 h-fit"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-extrabold text-white">
                    {editingNoticeId ? 'Edit Notice' : 'Send a Notice'}
                  </h2>
                  {editingNoticeId && (
                    <button
                      type="button"
                      onClick={cancelEditNotice}
                      className="text-xs font-semibold text-[#B6ADD4] hover:text-white inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" /> Cancel
                    </button>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Send To</label>
                  <select
                    value={noticeAudience}
                    onChange={(e) =>
                      setNoticeAudience(e.target.value as 'students' | 'parents' | 'students_parents')
                    }
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  >
                    <option value="students_parents">Both Students &amp; Parents</option>
                    <option value="students">Student Portal Only</option>
                    <option value="parents">Parent Portal Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Type</label>
                  <select
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as typeof noticeCategory)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  >
                    <option value="Notice">Notice</option>
                    <option value="Academic">Academic</option>
                    <option value="Event">Event</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Title</label>
                  <input
                    required
                    maxLength={160}
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                    placeholder="e.g. Bring Art Supplies Tomorrow"
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Message</label>
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    value={noticeBody}
                    onChange={(e) => setNoticeBody(e.target.value)}
                    placeholder="Write a clear message..."
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {editingNoticeId ? 'Save & Resend Notice' : 'Post Notice'}
                  </button>
                  {editingNoticeId && (
                    <button
                      type="button"
                      onClick={cancelEditNotice}
                      className="px-4 py-2.5 rounded-full bg-[#271556] text-white text-xs font-semibold hover:bg-[#3A217A]"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="lg:col-span-7 space-y-3">
                <h3 className="text-lg font-extrabold text-white">Staff Inbox &amp; Posted Notices</h3>
                {announcements.length === 0 ? (
                  <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                    No notices yet.
                  </div>
                ) : (
                  announcements.map((ann) => {
                    const isUnread =
                      (ann.audience === 'all' || ann.audience === 'teachers') &&
                      !(ann.readByUids || []).includes(fbUser.uid);
                    const isAuthor = ann.authorUid === fbUser.uid;
                    const isEditingThis = editingNoticeId === ann.id;
                    return (
                      <article
                        key={ann.id}
                        className={`rounded-2xl p-5 border ${
                          isEditingThis
                            ? 'bg-[#271556] border-[#F5B71A]'
                            : isUnread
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
                              <span className="text-[11px] font-semibold text-[#F5B71A]">
                                {ann.category} · To: {ann.audience.replace('_', ' & ')} · {formatNigerianDate(ann.date)}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-white mt-1">{ann.title}</h4>
                            <p className="text-xs text-[#E5E0F7] mt-1 leading-relaxed">{ann.body}</p>
                            <p className="text-[11px] text-[#8E82B8] mt-2">
                              Posted by {ann.authorName}
                              {ann.authorClassName ? ` · ${ann.authorClassName}` : ''}
                              {ann.updatedAt ? ' · Edited' : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isAuthor && (
                              <button
                                type="button"
                                onClick={() => startEditNotice(ann)}
                                title="Edit & Resend Notice"
                                aria-label="Edit Notice"
                                className="p-2 rounded-full bg-[#271556] text-[#F5B71A] hover:bg-[#5E2FD6] hover:text-white transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isUnread && (
                              <button
                                type="button"
                                onClick={() => markAnnouncementRead(ann.id, fbUser.uid)}
                                className="px-3 py-1 rounded-full bg-[#5E2FD6] text-white text-xs font-bold shrink-0"
                              >
                                Mark Read
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TEACHER HISTORY */}
          {activeTab === 'history' && (
            <div className="space-y-4">
              <h2 className="text-2xl font-extrabold text-white">Teaching History</h2>
              <p className="text-sm text-[#B6ADD4]">
                Past terms and classes you have taught are saved here as you receive new assignments or promotions.
              </p>
              {(staff.history || []).length === 0 ? (
                <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                  No past class history recorded yet.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-4">
                  {staff.history.map((h) => (
                    <div
                      key={h.id}
                      className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-base font-bold text-white">{h.className}</p>
                        <p className="text-xs text-[#F5B71A] mt-0.5">{h.roleTitle}</p>
                        <p className="text-xs text-[#B6ADD4] mt-1">
                          {h.sessionName} {h.termName ? `· ${h.termName}` : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-[#8E82B8]">
                        {formatNigerianDate(h.recordedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PROFILE & DIGITAL ID CARD */}
          {activeTab === 'profile' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">Profile &amp; Staff ID Card</h2>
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
                    roleTitle="Staff ID Card"
                    fullName={staff.fullName}
                    idCode={staff.staffCode}
                    photoUrl={staff.photoUrl}
                    status={staff.status === 'active' ? 'Active' : 'Suspended'}
                    details={[
                      { label: 'Role', value: staff.title || 'Teacher' },
                      { label: 'Class', value: assignedClass?.name || 'Unassigned' },
                      { label: 'Phone', value: staff.phone || '—' },
                      { label: 'Email', value: staff.email || '—' },
                    ]}
                  />
                  {pendingIdRequest && (
                    <p className="text-[11px] text-[#F5B71A] px-1">
                      Currently showing approved live ID card. Pending changes apply after Admin approval.
                    </p>
                  )}
                </div>

                <form
                  onSubmit={handleSubmitStaffIdRequest}
                  className="lg:col-span-6 bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-5"
                >
                  <div>
                    <h3 className="text-base font-bold text-white">Edit ID Card Details &amp; Photo</h3>
                    <p className="text-xs text-[#B6ADD4] mt-1">
                      {editingProfile
                        ? 'Update any fields below and click Submit for Admin Approval. Parents see only your approved photo, name, and phone number.'
                        : 'Click "Edit ID Card" above to unlock editing.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Avatar
                      name={staffIdDraft.fullName || staff.fullName}
                      src={staffIdDraft.photoUrl || staff.photoUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <PhotoUploader
                        currentUrl={staffIdDraft.photoUrl || staff.photoUrl}
                        disabled={!editingProfile || submittingIdReq}
                        onUploaded={handleProfilePhoto}
                      />
                      {staffIdDraft.photoUrl && staffIdDraft.photoUrl !== (staff.photoUrl || '') && (
                        <p className="text-[11px] text-[#F5B71A] mt-1 font-semibold">
                          New photo staged (awaiting submission &amp; approval)
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#2F1D63] space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                        Full Name
                      </label>
                      <input
                        disabled={!editingProfile || submittingIdReq}
                        value={staffIdDraft.fullName}
                        onChange={(e) =>
                          setStaffIdDraft((prev) => ({ ...prev, fullName: e.target.value }))
                        }
                        placeholder="Enter your full name"
                        className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                        Role / Title
                      </label>
                      <input
                        disabled={!editingProfile || submittingIdReq}
                        value={staffIdDraft.title}
                        onChange={(e) =>
                          setStaffIdDraft((prev) => ({ ...prev, title: e.target.value }))
                        }
                        placeholder="e.g. Class Teacher"
                        className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">
                        Phone Number
                      </label>
                      <input
                        disabled={!editingProfile || submittingIdReq}
                        value={staffIdDraft.phone}
                        onChange={(e) =>
                          setStaffIdDraft((prev) => ({ ...prev, phone: e.target.value }))
                        }
                        placeholder="+234 800 000 0000"
                        className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                      />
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
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </PortalLayout>
  );
}
