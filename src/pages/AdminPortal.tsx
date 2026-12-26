import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { limit } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  UserCheck,
  GraduationCap,
  Briefcase,
  BookOpen,
  CalendarDays,
  FileCheck2,
  ArrowUpRight,
  Banknote,
  Megaphone,
  Inbox,
  Settings,
  ShieldCheck,
  Plus,
  Trash2,
  CheckCircle2,
  RotateCcw,
  Lock,
  Download,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Link2,
  Pencil,
} from 'lucide-react';
import {
  PortalLayout,
  type NavItem,
  type PortalNotificationItem,
} from '../components/PortalLayout';
import { Avatar } from '../components/Avatar';
import { EditGuardBar } from '../components/EditGuard';
import { InteractiveTimetable } from '../components/InteractiveTimetable';
import { ReceiptModal } from '../components/ReceiptModal';
import { auth } from '../lib/firebase';
import { apiRequest, formatNaira, formatNigerianDate, isTermAutoLocked, todayIsoDate } from '../lib/api';
import {
  DEFAULT_SCHOOL_SETTINGS,
  deleteDocument,
  ensureInitialSchoolStructure,
  getStudentClassDisplay,
  inferSectionFromClassLabel,
  makeSafeId,
  matchClassByLabel,
  saveDocument,
  subscribeCollection,
  subscribeSchoolSettings,
  updateDocument,
} from '../lib/firestore';
import type {
  AcademicSession,
  AdminSecurityInfo,
  AdmissionEnquiry,
  Announcement,
  AssessmentConfig,
  FeePayment,
  SchoolClass,
  SchoolSection,
  SchoolSettings,
  StaffProfile,
  StudentProfile,
  Subject,
  SubjectScore,
  Term,
  TimetableSlot,
  UserAccount,
} from '../types/school';

interface AdminPortalProps {
  fbUser: User;
  onLogout: () => void;
  onBackHome: () => void;
}

type TabId =
  | 'dashboard'
  | 'approvals'
  | 'students'
  | 'teachers'
  | 'subjects'
  | 'timetable'
  | 'results'
  | 'promotions'
  | 'fees'
  | 'notices'
  | 'admissions'
  | 'settings'
  | 'security';

export function AdminPortal({ fbUser, onLogout, onBackHome }: AdminPortalProps) {
  const [navStack, setNavStack] = useState<TabId[]>(['dashboard']);
  const activeTab = navStack[navStack.length - 1];

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [scores, setScores] = useState<SubjectScore[]>([]);
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionEnquiry[]>([]);
  const [securityInfo, setSecurityInfo] = useState<AdminSecurityInfo | null>(null);

  // Explicit Edit / Pencil guards
  const [editingStudents, setEditingStudents] = useState(false);
  const [editingTeachers, setEditingTeachers] = useState(false);
  const [editingSubjects, setEditingSubjects] = useState(false);
  const [editingTimetable, setEditingTimetable] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [editingSecurity, setEditingSecurity] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal / Form States
  const [newStudent, setNewStudent] = useState({
    fullName: '',
    gender: 'Female' as 'Female' | 'Male',
    dateOfBirth: '2016-01-01',
    currentClassId: '',
    house: '',
    bloodGroup: '',
  });
  const [newSubject, setNewSubject] = useState({
    name: '',
    code: '',
    sections: ['Nursery', 'Primary', 'Secondary'] as SchoolSection[],
  });
  const [timetableClassId, setTimetableClassId] = useState('');
  const [promoMode, setPromoMode] = useState<'students' | 'teachers'>('students');
  const [promoClassId, setPromoClassId] = useState('');
  const [promoTargetClassId, setPromoTargetClassId] = useState('');
  const [selectedPromoIds, setSelectedPromoIds] = useState<string[]>([]);
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [feeForm, setFeeForm] = useState({
    studentId: '',
    feeLabel: 'Term School Fees',
    amountPaid: '',
    method: 'Bank Transfer' as FeePayment['method'],
    reference: '',
    paymentDate: todayIsoDate(),
    notes: '',
  });
  const [activeReceipt, setActiveReceipt] = useState<FeePayment | null>(null);
  const [noticeForm, setNoticeForm] = useState({
    title: '',
    body: '',
    audience: 'all' as Announcement['audience'],
    category: 'Notice' as Announcement['category'],
  });
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const healedLinksRef = useRef<Set<string>>(new Set());
  const [newAssessment, setNewAssessment] = useState({ label: '', maxScore: '20' });
  const [newTerm, setNewTerm] = useState({
    name: '',
    resumptionDate: todayIsoDate(),
    closingDate: '',
  });
  const [settingsDraft, setSettingsDraft] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [passcodeForm, setPasscodeForm] = useState({ currentPasscode: '', newPasscode: '' });
  const [recoveryEmailDraft, setRecoveryEmailDraft] = useState('');
  const [backupAdminForm, setBackupAdminForm] = useState({
    email: '',
    label: '',
    role: 'backup_admin' as 'backup_admin' | 'moderator',
  });
  const [parentLinkPick, setParentLinkPick] = useState<Record<string, string>>({});
  const [teacherClassPick, setTeacherClassPick] = useState<Record<string, string>>({});
  const [studentClassPick, setStudentClassPick] = useState<Record<string, string>>({});

  function notify(msg: string) {
    setErrorMsg(null);
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  function showErr(err: unknown) {
    setErrorMsg(err instanceof Error ? err.message : 'Something went wrong.');
  }

  function goToTab(tab: string) {
    const next = tab as TabId;
    setNavStack((prev) => (prev[prev.length - 1] === next ? prev : [...prev, next]));
  }

  function goBack() {
    setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  async function loadSecuritySettings() {
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const info = await apiRequest<AdminSecurityInfo>('/api/security/settings', {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      setSecurityInfo(info);
      setRecoveryEmailDraft(info.recoveryEmail);
    } catch {
      // handled gracefully
    }
  }

  useEffect(() => {
    ensureInitialSchoolStructure().catch(() => {});
    loadSecuritySettings();
    const unsubs = [
      subscribeSchoolSettings((s) => {
        setSettings(s);
        setSettingsDraft(s);
      }),
      subscribeCollection<UserAccount>('users', setUsers, [limit(250)]),
      subscribeCollection<SchoolClass>('classes', setClasses, [limit(60)]),
      subscribeCollection<Subject>('subjects', setSubjects, [limit(80)]),
      subscribeCollection<AcademicSession>('sessions', setSessions, [limit(20)]),
      subscribeCollection<Term>('terms', setTerms, [limit(60)]),
      subscribeCollection<StudentProfile>('students', setStudents, [limit(300)]),
      subscribeCollection<StaffProfile>('staff', setStaffList, [limit(150)]),
      subscribeCollection<TimetableSlot>('timetable', setTimetable, [limit(300)]),
      subscribeCollection<SubjectScore>('scores', setScores, [limit(400)]),
      subscribeCollection<FeePayment>('payments', setPayments, [limit(250)]),
      subscribeCollection<Announcement>('announcements', setAnnouncements, [limit(120)]),
      subscribeCollection<AdmissionEnquiry>('admissions', setAdmissions, [limit(120)]),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.order - b.order),
    [classes],
  );

  useEffect(() => {
    if (sortedClasses.length > 0) {
      if (!timetableClassId) setTimetableClassId(sortedClasses[0].id);
      if (!promoClassId) setPromoClassId(sortedClasses[0].id);
      if (!promoTargetClassId && sortedClasses[1]) setPromoTargetClassId(sortedClasses[1].id);
    }
  }, [sortedClasses, timetableClassId, promoClassId, promoTargetClassId]);

  const pendingAccounts = users.filter((u) => u.approvalStatus === 'pending');
  const pendingResults = scores.filter((s) => s.status === 'submitted');
  const pendingAdmissions = admissions.filter((a) => a.status === 'pending');
  const activeSession = sessions.find((s) => s.id === settings.currentSessionId);
  const activeTerm = terms.find((t) => t.id === settings.currentTermId);
  const parents = users.filter((u) => u.role === 'parent' && u.approvalStatus === 'approved');

  function formatAccountDisplayName(acc: UserAccount): string {
    const customName = acc.fullName?.trim();
    const googleName = (acc as UserAccount & { displayName?: string }).displayName?.trim();
    const email = acc.email?.trim() || '';
    const isJustEmail = customName && email && customName.toLowerCase() === email.toLowerCase();
    if (customName && !isJustEmail) return customName;
    if (googleName) return googleName;
    return acc.role === 'parent'
      ? 'Parent Account'
      : acc.role === 'teacher'
        ? 'Teacher Account'
        : 'Student Account';
  }

  function formatParentOptionLabel(parent: UserAccount): string {
    const name = formatAccountDisplayName(parent);
    const email = parent.email?.trim();
    return email ? `${name} (${email})` : name;
  }

  const adminNotifications: PortalNotificationItem[] = useMemo(() => {
    const list: PortalNotificationItem[] = [];

    for (const acc of pendingAccounts) {
      const roleLabel =
        acc.role === 'teacher' ? 'Staff / Teacher' : acc.role === 'parent' ? 'Parent' : 'Student';
      const detailParts = [`${roleLabel} registration`];
      if (acc.desiredClassLabel) detailParts.push(acc.desiredClassLabel);
      list.push({
        id: `approval-${acc.uid}`,
        title: formatAccountDisplayName(acc),
        secondaryText: acc.email || undefined,
        subtitle: detailParts.join(' · '),
        category: 'Approval',
        targetTab: 'approvals',
        tone: 'red',
        timeLabel: acc.createdAt ? formatNigerianDate(acc.createdAt) : undefined,
      });
    }

    for (const adm of pendingAdmissions) {
      const desired = adm.desiredClass || adm.desiredSection;
      list.push({
        id: `inquiry-${adm.id}`,
        title: adm.parentName?.trim() || adm.childName,
        secondaryText: adm.parentEmail || undefined,
        subtitle: `Admissions inquiry for ${adm.childName} · ${desired}`,
        category: 'Inquiry',
        targetTab: 'admissions',
        tone: 'amber',
        timeLabel: adm.submittedAt ? formatNigerianDate(adm.submittedAt) : undefined,
      });
    }

    for (const sc of pendingResults) {
      list.push({
        id: `result-${sc.id}`,
        title: `Result awaiting approval`,
        subtitle: `${sc.studentName} · ${sc.subjectName}`,
        category: 'Result',
        targetTab: 'results',
        tone: 'purple',
        timeLabel: sc.updatedAt ? formatNigerianDate(sc.updatedAt) : undefined,
      });
    }

    return list;
  }, [pendingAccounts, pendingAdmissions, pendingResults]);

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'approvals', label: 'Account Approvals', icon: UserCheck, alertCount: pendingAccounts.length },
    { id: 'students', label: 'Students & Linking', icon: GraduationCap, count: students.length },
    { id: 'teachers', label: 'Teachers & Classes', icon: Briefcase, count: staffList.length },
    { id: 'subjects', label: 'Subjects', icon: BookOpen, count: subjects.length },
    { id: 'timetable', label: 'Timetable', icon: CalendarDays },
    { id: 'results', label: 'Result Approvals', icon: FileCheck2, alertCount: pendingResults.length },
    { id: 'promotions', label: 'Promotions', icon: ArrowUpRight },
    { id: 'fees', label: 'Fee Receipts', icon: Banknote },
    { id: 'notices', label: 'Notices', icon: Megaphone },
    { id: 'admissions', label: 'Admissions', icon: Inbox, alertCount: pendingAdmissions.length },
    { id: 'settings', label: 'School Settings', icon: Settings },
    { id: 'security', label: 'Admin Security', icon: ShieldCheck },
  ];

  // Approve newly registered account
  async function handleApproveAccount(acc: UserAccount) {
    try {
      const updates: Record<string, unknown> = {
        approvalStatus: 'approved',
        updatedAt: new Date().toISOString(),
      };

      if (acc.role === 'student' && !acc.linkedStudentId) {
        const enteredClass = acc.desiredClassLabel?.trim() || '';
        const matchedClass = matchClassByLabel(enteredClass, sortedClasses);
        const stuId = makeSafeId('stu');
        const stuCode = `CH-${new Date().getFullYear()}-${String(students.length + 1).padStart(3, '0')}`;
        const studentDoc: StudentProfile = {
          id: stuId,
          studentCode: stuCode,
          fullName: acc.fullName,
          gender: 'Female',
          dateOfBirth: '',
          currentClassId: matchedClass?.id || '',
          section: matchedClass?.section || inferSectionFromClassLabel(enteredClass),
          desiredClassLabel: enteredClass || matchedClass?.name || '',
          admissionDate: todayIsoDate(),
          house: '',
          bloodGroup: '',
          photoUrl: acc.photoUrl || '',
          authUid: acc.uid,
          parentUids: [],
          status: 'active',
          enrollmentHistory: matchedClass
            ? [
                {
                  id: makeSafeId('hist'),
                  sessionId: settings.currentSessionId,
                  sessionName: activeSession?.name || '2025/2026',
                  classId: matchedClass.id,
                  className: matchedClass.name,
                  teacherName: '',
                  status: 'active',
                  recordedAt: new Date().toISOString(),
                },
              ]
            : [],
        };
        await saveDocument('students', stuId, studentDoc);
        updates.linkedStudentId = stuId;
      }

      if (acc.role === 'teacher' && !acc.linkedStaffId) {
        const stfId = makeSafeId('stf');
        const stfCode = `STF-${String(staffList.length + 1).padStart(3, '0')}`;
        await saveDocument<StaffProfile>('staff', stfId, {
          id: stfId,
          staffCode: stfCode,
          fullName: acc.fullName,
          title: 'Class Teacher',
          email: acc.email,
          phone: acc.phone || '',
          assignedClassId: '',
          qualification: '',
          photoUrl: acc.photoUrl || '',
          authUid: acc.uid,
          status: 'active',
          joinedDate: todayIsoDate(),
          history: [],
        });
        await saveDocument('teacherCards', stfId, {
          staffId: stfId,
          fullName: acc.fullName,
          phone: acc.phone || '',
          photoUrl: acc.photoUrl || '',
          assignedClassId: '',
        });
        updates.linkedStaffId = stfId;
      }

      if (acc.role === 'parent') {
        updates.linkedChildIds = acc.linkedChildIds || [];
      }

      await updateDocument('users', acc.uid, updates);
      notify(`${acc.fullName}'s account has been approved!`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleDeclineAccount(acc: UserAccount) {
    try {
      await updateDocument('users', acc.uid, {
        approvalStatus: 'declined',
        updatedAt: new Date().toISOString(),
      });
      notify(`${acc.fullName}'s account request was declined.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRegisterStudent(e: FormEvent) {
    e.preventDefault();
    if (!newStudent.fullName.trim() || !newStudent.currentClassId) return;
    try {
      const cls = sortedClasses.find((c) => c.id === newStudent.currentClassId);
      const stuId = makeSafeId('stu');
      const stuCode = `CH-${new Date().getFullYear()}-${String(students.length + 1).padStart(3, '0')}`;
      await saveDocument<StudentProfile>('students', stuId, {
        id: stuId,
        studentCode: stuCode,
        fullName: newStudent.fullName.trim(),
        gender: newStudent.gender,
        dateOfBirth: newStudent.dateOfBirth,
        currentClassId: newStudent.currentClassId,
        section: cls?.section || 'Primary',
        desiredClassLabel: cls?.name || '',
        admissionDate: todayIsoDate(),
        house: newStudent.house.trim(),
        bloodGroup: newStudent.bloodGroup.trim(),
        parentUids: [],
        status: 'active',
        enrollmentHistory: cls
          ? [
              {
                id: makeSafeId('hist'),
                sessionId: settings.currentSessionId,
                sessionName: activeSession?.name || '2025/2026',
                classId: cls.id,
                className: cls.name,
                teacherName: '',
                status: 'active',
                recordedAt: new Date().toISOString(),
              },
            ]
          : [],
      });
      setNewStudent({
        fullName: '',
        gender: 'Female',
        dateOfBirth: '2016-01-01',
        currentClassId: '',
        house: '',
        bloodGroup: '',
      });
      notify(`Registered new student (${stuCode}).`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleUpdateStudentClass(student: StudentProfile, nextClassId: string) {
    if (!nextClassId) {
      showErr('Please select a class first.');
      return;
    }
    const targetCls = sortedClasses.find((c) => c.id === nextClassId);
    if (!targetCls) return;
    try {
      const updatedHistory = [
        ...(student.enrollmentHistory || []),
        {
          id: makeSafeId('hist'),
          sessionId: settings.currentSessionId,
          sessionName: activeSession?.name || '2025/2026',
          classId: targetCls.id,
          className: targetCls.name,
          teacherName: '',
          status: 'active' as const,
          recordedAt: new Date().toISOString(),
          note: 'Class updated by Admin',
        },
      ];
      await updateDocument('students', student.id, {
        currentClassId: targetCls.id,
        section: targetCls.section,
        desiredClassLabel: targetCls.name,
        enrollmentHistory: updatedHistory,
      });

      const linkedUser = users.find(
        (u) => (student.authUid && u.uid === student.authUid) || u.linkedStudentId === student.id,
      );
      if (linkedUser) {
        await updateDocument('users', linkedUser.uid, {
          desiredClassLabel: targetCls.name,
          updatedAt: new Date().toISOString(),
        });
      }

      setStudentClassPick((prev) => {
        const next = { ...prev };
        delete next[student.id];
        return next;
      });
      notify(`Updated ${student.fullName}'s class to ${targetCls.name}.`);
    } catch (err) {
      showErr(err);
    }
  }

  // Retroactively heal any mismatched or one-sided student-parent links (including email-based legacy entries)
  useEffect(() => {
    if (students.length === 0 || users.length === 0) return;

    const parentUsers = users.filter((u) => u.role === 'parent');
    if (parentUsers.length === 0) return;

    for (const student of students) {
      const currentParentUids = Array.isArray(student.parentUids) ? student.parentUids : [];
      const matchedParents = new Map<string, UserAccount>();

      for (const pu of parentUsers) {
        const hasUid = currentParentUids.includes(pu.uid);
        const hasEmail = Boolean(
          pu.email &&
            currentParentUids.some((entry) => entry.toLowerCase() === pu.email.toLowerCase()),
        );
        const hasStudentInUser = Array.isArray(pu.linkedChildIds) && pu.linkedChildIds.includes(student.id);
        if (hasUid || hasEmail || hasStudentInUser) {
          matchedParents.set(pu.uid, pu);
        }
      }

      if (matchedParents.size === 0) continue;

      const missingOnStudent = Array.from(matchedParents.keys()).filter(
        (uid) => !currentParentUids.includes(uid),
      );
      if (missingOnStudent.length > 0) {
        const key = `stu:${student.id}:${missingOnStudent.sort().join(',')}`;
        if (!healedLinksRef.current.has(key)) {
          healedLinksRef.current.add(key);
          const merged = Array.from(new Set([...currentParentUids, ...missingOnStudent]));
          updateDocument('students', student.id, { parentUids: merged }).catch(() => {
            healedLinksRef.current.delete(key);
          });
        }
      }

      for (const pu of matchedParents.values()) {
        const currentChildIds = Array.isArray(pu.linkedChildIds) ? pu.linkedChildIds : [];
        if (!currentChildIds.includes(student.id)) {
          const key = `usr:${pu.uid}:${student.id}`;
          if (!healedLinksRef.current.has(key)) {
            healedLinksRef.current.add(key);
            updateDocument('users', pu.uid, {
              linkedChildIds: Array.from(new Set([...currentChildIds, student.id])),
              updatedAt: new Date().toISOString(),
            }).catch(() => {
              healedLinksRef.current.delete(key);
            });
          }
        }
      }
    }
  }, [students, users]);

  async function handleLinkParentToStudent(student: StudentProfile, parentUid: string) {
    if (!parentUid) return;
    try {
      const parent = users.find((u) => u.uid === parentUid);
      const nextParentUids = Array.from(new Set([...(student.parentUids || []), parentUid]));
      await updateDocument('students', student.id, { parentUids: nextParentUids });
      if (parent) {
        const nextChildIds = Array.from(new Set([...(parent.linkedChildIds || []), student.id]));
        await updateDocument('users', parent.uid, {
          linkedChildIds: nextChildIds,
          updatedAt: new Date().toISOString(),
        });
      }
      setParentLinkPick((prev) => {
        const next = { ...prev };
        delete next[student.id];
        return next;
      });
      notify(`Linked parent to ${student.fullName}.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleAssignTeacherClass(stf: StaffProfile, newClassId: string) {
    try {
      const oldClass = classes.find((c) => c.id === stf.assignedClassId);
      const nextClass = classes.find((c) => c.id === newClassId);

      // Clear previous class link if needed
      if (oldClass && oldClass.classTeacherId === stf.id && oldClass.id !== newClassId) {
        await updateDocument('classes', oldClass.id, { classTeacherId: '' });
      }
      if (nextClass) {
        await updateDocument('classes', nextClass.id, { classTeacherId: stf.id });
      }

      const historyEntry = oldClass
        ? [
            ...(stf.history || []),
            {
              id: makeSafeId('th'),
              sessionId: settings.currentSessionId,
              sessionName: activeSession?.name || '2025/2026',
              termName: activeTerm?.name || '',
              classId: oldClass.id,
              className: oldClass.name,
              roleTitle: stf.title || 'Class Teacher',
              recordedAt: new Date().toISOString(),
            },
          ]
        : stf.history || [];

      await updateDocument('staff', stf.id, {
        assignedClassId: newClassId,
        history: historyEntry,
      });
      await updateDocument('teacherCards', stf.id, {
        assignedClassId: newClassId,
      });
      notify(`Assigned ${stf.fullName} to ${nextClass?.name || 'Unassigned'}.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleAddSubject(e: FormEvent) {
    e.preventDefault();
    if (!newSubject.name.trim() || !newSubject.code.trim()) return;
    const id = makeSafeId('sub');
    await saveDocument<Subject>('subjects', id, {
      id,
      name: newSubject.name.trim(),
      code: newSubject.code.trim().toUpperCase(),
      sections: newSubject.sections,
      active: true,
    });
    setNewSubject({ name: '', code: '', sections: ['Nursery', 'Primary', 'Secondary'] });
    notify('Subject added across all portals.');
  }

  // Admin can ONLY Approve or Send Back results — NEVER edit scores!
  async function handleApproveScore(sc: SubjectScore) {
    await updateDocument('scores', sc.id, {
      status: 'published',
      adminNote: '',
      updatedAt: new Date().toISOString(),
    });
    notify(`Published ${sc.studentName}'s ${sc.subjectName} result.`);
  }

  async function handleReturnScore(sc: SubjectScore) {
    const note = returnNotes[sc.id]?.trim() || 'Please review and resubmit this score.';
    await updateDocument('scores', sc.id, {
      status: 'returned',
      adminNote: note,
      updatedAt: new Date().toISOString(),
    });
    notify(`Sent ${sc.subjectName} score back to teacher.`);
  }

  async function handlePromoteSelectedStudents() {
    if (selectedPromoIds.length === 0 || !promoTargetClassId) return;
    const targetCls = sortedClasses.find((c) => c.id === promoTargetClassId);
    if (!targetCls) return;
    for (const sid of selectedPromoIds) {
      const stu = students.find((s) => s.id === sid);
      if (!stu) continue;
      const oldCls = sortedClasses.find((c) => c.id === stu.currentClassId);
      const updatedHistory = [
        ...(stu.enrollmentHistory || []),
        {
          id: makeSafeId('hist'),
          sessionId: settings.currentSessionId,
          sessionName: activeSession?.name || '2025/2026',
          classId: oldCls?.id || stu.currentClassId,
          className: oldCls?.name || '',
          teacherName: '',
          status: 'promoted' as const,
          recordedAt: new Date().toISOString(),
        },
      ];
      await updateDocument('students', stu.id, {
        currentClassId: targetCls.id,
        section: targetCls.section,
        enrollmentHistory: updatedHistory,
      });
    }
    setSelectedPromoIds([]);
    notify(`Promoted ${selectedPromoIds.length} student(s) to ${targetCls.name}.`);
  }

  async function handleRecordManualFee(e: FormEvent) {
    e.preventDefault();
    const stu = students.find((s) => s.id === feeForm.studentId);
    const amount = Number(feeForm.amountPaid);
    if (!stu || !Number.isFinite(amount) || amount <= 0) {
      showErr(new Error('Please select a student and enter a valid amount.'));
      return;
    }
    const cls = sortedClasses.find((c) => c.id === stu.currentClassId);
    const id = makeSafeId('pay');
    const payment: FeePayment = {
      id,
      receiptNumber: `RCP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`,
      studentId: stu.id,
      studentCode: stu.studentCode,
      studentName: stu.fullName,
      className: cls?.name || stu.section,
      sessionId: settings.currentSessionId,
      termId: settings.currentTermId,
      termName: activeTerm?.name || 'Term',
      feeLabel: feeForm.feeLabel.trim() || 'School Fees',
      amountPaid: amount,
      paymentDate: feeForm.paymentDate,
      method: feeForm.method,
      reference: feeForm.reference.trim(),
      recordedBy: fbUser.displayName || fbUser.email || 'Admin',
      notes: feeForm.notes.trim(),
    };
    await saveDocument('payments', id, payment);
    setActiveReceipt(payment);
    setFeeForm({ ...feeForm, amountPaid: '', reference: '', notes: '' });
    notify('Manual fee payment recorded.');
  }

  async function handlePostNotice(e: FormEvent) {
    e.preventDefault();
    if (!noticeForm.title.trim() || !noticeForm.body.trim()) return;
    const now = new Date().toISOString();
    if (editingNoticeId) {
      await updateDocument('announcements', editingNoticeId, {
        title: noticeForm.title.trim(),
        body: noticeForm.body.trim(),
        audience: noticeForm.audience,
        category: noticeForm.category,
        date: now,
        updatedAt: now,
        readByUids: [fbUser.uid],
      });
      setEditingNoticeId(null);
      setNoticeForm({ title: '', body: '', audience: 'all', category: 'Notice' });
      notify('Notice updated and resent to selected portals!');
      return;
    }

    const id = makeSafeId('ann');
    await saveDocument<Announcement>('announcements', id, {
      id,
      title: noticeForm.title.trim(),
      body: noticeForm.body.trim(),
      date: now,
      audience: noticeForm.audience,
      category: noticeForm.category,
      authorName: fbUser.displayName || 'School Administration',
      authorUid: fbUser.uid,
      authorRole: 'admin',
      readByUids: [fbUser.uid],
    });
    setNoticeForm({ title: '', body: '', audience: 'all', category: 'Notice' });
    notify('Notice published to selected portals!');
  }

  function startEditNotice(ann: Announcement) {
    setEditingNoticeId(ann.id);
    setNoticeForm({
      title: ann.title,
      body: ann.body,
      audience: ann.audience,
      category: ann.category,
    });
  }

  async function handleSaveSettings() {
    await saveDocument('settings', 'school', {
      ...settingsDraft,
      updatedAt: new Date().toISOString(),
    });
    setEditingSettings(false);
    notify('School settings saved.');
  }

  async function handleAddAssessment() {
    if (!newAssessment.label.trim()) return;
    const maxScore = Math.max(1, Number(newAssessment.maxScore) || 20);
    const entry: AssessmentConfig = {
      id: `a-${Date.now().toString(36)}`,
      label: newAssessment.label.trim(),
      maxScore,
    };
    const updated = [...settingsDraft.assessments, entry];
    setSettingsDraft({ ...settingsDraft, assessments: updated });
    await updateDocument('settings', 'school', { assessments: updated });
    setNewAssessment({ label: '', maxScore: '20' });
    notify('Added assessment column across portals.');
  }

  function handleUpdateAssessmentField(id: string, field: 'label' | 'maxScore', value: string) {
    const updated = settingsDraft.assessments.map((item) => {
      if (item.id !== id) return item;
      if (field === 'label') {
        return { ...item, label: value };
      }
      if (value === '') {
        return { ...item, maxScore: 0 };
      }
      const parsed = Math.floor(Number(value));
      return {
        ...item,
        maxScore: Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : item.maxScore,
      };
    });
    setSettingsDraft({ ...settingsDraft, assessments: updated });
  }

  async function handleSaveAssessments() {
    const sanitized: AssessmentConfig[] = settingsDraft.assessments.map((item) => ({
      ...item,
      label: item.label.trim(),
      maxScore: Math.floor(Number(item.maxScore)),
    }));
    const invalid = sanitized.some(
      (item) => !item.label || !Number.isFinite(item.maxScore) || item.maxScore < 1 || item.maxScore > 100,
    );
    if (invalid) {
      showErr('Each assessment needs a name and a mark between 1 and 100.');
      return;
    }
    setSettingsDraft({ ...settingsDraft, assessments: sanitized });
    await updateDocument('settings', 'school', {
      assessments: sanitized,
      updatedAt: new Date().toISOString(),
    });
    notify('Grading assessment values updated across all portals.');
  }

  async function handleRemoveAssessment(id: string) {
    if (settingsDraft.assessments.length <= 1) return;
    const updated = settingsDraft.assessments.filter((a) => a.id !== id);
    setSettingsDraft({ ...settingsDraft, assessments: updated });
    await updateDocument('settings', 'school', { assessments: updated });
  }

  async function handleAddBackupAdmin(e: FormEvent) {
    e.preventDefault();
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const email = backupAdminForm.email.trim().toLowerCase();
      await apiRequest('/api/security/backup-admins', {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
        body: JSON.stringify(backupAdminForm),
      });
      // Mirror in Firestore adminAllowlist for security rules
      await saveDocument('adminAllowlist', email, {
        email,
        label: backupAdminForm.label.trim() || 'Backup Admin',
        role: backupAdminForm.role,
        addedBy: fbUser.uid,
        addedAt: new Date().toISOString(),
      });
      setBackupAdminForm({ email: '', label: '', role: 'backup_admin' });
      await loadSecuritySettings();
      notify('Authorized backup admin added.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRemoveBackupAdmin(email: string) {
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      await apiRequest(`/api/security/backup-admins/${encodeURIComponent(email)}`, {
        method: 'DELETE',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      await deleteDocument('adminAllowlist', email.toLowerCase());
      await loadSecuritySettings();
      notify('Removed backup admin access.');
    } catch (err) {
      showErr(err);
    }
  }

  function handleExportBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings,
      sessions,
      terms,
      classes,
      subjects,
      students,
      staff: staffList,
      timetable,
      scores,
      payments,
      announcements,
      admissions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cedar-heights-backup-${todayIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Backup file downloaded.');
  }

  const classStudentsForPromo = students.filter((s) => s.currentClassId === promoClassId);

  return (
    <PortalLayout
      portalName="Admin Console"
      userName={fbUser.displayName || 'Administrator'}
      userEmail={fbUser.email || undefined}
      userRoleLabel="School Admin"
      userPhotoUrl={fbUser.photoURL || undefined}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={goToTab}
      onLogout={onLogout}
      onBackHome={onBackHome}
      canGoBack={navStack.length > 1}
      onGoBack={goBack}
      unreadNoticesCount={adminNotifications.length}
      notifications={adminNotifications}
      notificationBannerNoun={{ singular: 'notification', plural: 'notifications' }}
      sidebarCard={{
        title: 'Register New Student',
        subtitle: 'Add a pupil and assign a permanent ID.',
        actionLabel: 'Add Student',
        onAction: () => goToTab('students'),
      }}
    >
      {toast && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#2DD487]/15 border border-[#2DD487]/40 text-xs font-semibold text-[#86EFAC]">
          {toast}
        </div>
      )}
      {errorMsg && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs font-semibold text-[#FECACA]">
          {errorMsg}
        </div>
      )}

      {/* DASHBOARD — Updated priority buttons: Register New Student + Assign Class to Teacher! */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="brand-hero-gradient rounded-3xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-xl">
            <div>
              <p className="text-xs font-semibold text-[#F8C42F]">
                {activeSession?.name || '2025/2026'} · {activeTerm?.name || 'Term'}
                {isTermAutoLocked(activeTerm) ? ' (Locked)' : ' (Open)'}
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
                Welcome back, {fbUser.displayName?.split(' ')[0] || 'Admin'}
              </h1>
              <p className="text-sm text-white/85 mt-1">
                Manage approvals, student links, classes, subjects, timetables, and notices from one place.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => goToTab('students')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
              >
                <UserPlus className="w-4 h-4" />
                Register New Student
              </button>
              <button
                type="button"
                onClick={() => goToTab('teachers')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#1D0B44] text-xs font-bold hover:bg-[#EDE9FE]"
              >
                <Briefcase className="w-4 h-4" />
                Assign Class to Teacher
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              onClick={() => goToTab('approvals')}
              className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#EF4444] rounded-2xl p-5"
            >
              <p className="text-xs text-[#B6ADD4]">Pending Account Approvals</p>
              <p className="text-3xl font-extrabold text-white mt-1">{pendingAccounts.length}</p>
            </button>
            <button
              onClick={() => goToTab('results')}
              className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#F5B71A] rounded-2xl p-5"
            >
              <p className="text-xs text-[#B6ADD4]">Results Awaiting Approval</p>
              <p className="text-3xl font-extrabold text-white mt-1">{pendingResults.length}</p>
            </button>
            <button
              onClick={() => goToTab('students')}
              className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#7C4DFF] rounded-2xl p-5"
            >
              <p className="text-xs text-[#B6ADD4]">Enrolled Students</p>
              <p className="text-3xl font-extrabold text-white mt-1">{students.length}</p>
            </button>
            <button
              onClick={() => goToTab('admissions')}
              className="text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#2DD487] rounded-2xl p-5"
            >
              <p className="text-xs text-[#B6ADD4]">New Admissions Enquiries</p>
              <p className="text-3xl font-extrabold text-white mt-1">{pendingAdmissions.length}</p>
            </button>
          </div>
        </div>
      )}

      {/* ACCOUNT APPROVALS */}
      {activeTab === 'approvals' && (
        <div className="space-y-4">
          <h2 className="text-2xl font-extrabold text-white">Account Approvals</h2>
          <p className="text-sm text-[#B6ADD4]">
            Approve new Student, Staff, and Parent Google accounts before they can access their portals.
          </p>
          {pendingAccounts.length === 0 ? (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
              No pending account requests right now.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingAccounts.map((acc) => (
                <div
                  key={acc.uid}
                  className="bg-[#1D1040] border border-[#F5B71A]/40 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar name={formatAccountDisplayName(acc)} src={acc.photoUrl} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {formatAccountDisplayName(acc)}
                      </p>
                      <p className="text-xs font-normal text-[#9D93BF] truncate">{acc.email}</p>
                      <p className="text-[11px] text-[#F5B71A] capitalize font-semibold mt-0.5">
                        {acc.role === 'teacher' ? 'Staff / Teacher' : acc.role}
                      </p>
                      {acc.desiredClassLabel && (
                        <p className="text-xs text-[#B6ADD4] mt-0.5">
                          {acc.role === 'student'
                            ? 'Class'
                            : acc.role === 'parent'
                              ? 'Child(ren)'
                              : 'Subject / Class'}
                          : <span className="font-semibold text-white">{acc.desiredClassLabel}</span>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApproveAccount(acc)}
                      className="px-4 py-2 rounded-full bg-[#2DD487] text-[#052E1C] text-xs font-bold hover:bg-[#4ADE80]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeclineAccount(acc)}
                      className="px-4 py-2 rounded-full bg-[#EF4444]/20 text-[#FECACA] text-xs font-bold hover:bg-[#EF4444]/35"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STUDENTS & PARENT LINKING */}
      {activeTab === 'students' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">Students &amp; Parent Linking</h2>
            <EditGuardBar isEditing={editingStudents} onToggleEdit={setEditingStudents} label="Edit Links" />
          </div>

          <form
            onSubmit={handleRegisterStudent}
            className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 grid sm:grid-cols-3 gap-4"
          >
            <div className="sm:col-span-3">
              <h3 className="text-base font-bold text-white">Register New Student</h3>
            </div>
            <input
              required
              value={newStudent.fullName}
              onChange={(e) => setNewStudent({ ...newStudent, fullName: e.target.value })}
              placeholder="Student full name"
              className="px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <select
              required
              value={newStudent.currentClassId}
              onChange={(e) => setNewStudent({ ...newStudent, currentClassId: e.target.value })}
              className="px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="">Select class...</option>
              {sortedClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              value={newStudent.gender}
              onChange={(e) => setNewStudent({ ...newStudent, gender: e.target.value as 'Female' | 'Male' })}
              className="px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </select>
            <input
              type="date"
              value={newStudent.dateOfBirth}
              onChange={(e) => setNewStudent({ ...newStudent, dateOfBirth: e.target.value })}
              className="px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <input
              value={newStudent.house}
              onChange={(e) => setNewStudent({ ...newStudent, house: e.target.value })}
              placeholder="House (optional)"
              className="px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
            >
              <UserPlus className="w-4 h-4" /> Register Student
            </button>
          </form>

          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
            {students.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#B6ADD4]">No students registered yet.</p>
            ) : (
              students.map((st) => {
                const cls = sortedClasses.find((c) => c.id === st.currentClassId);
                const studentAccount = users.find(
                  (u) => (st.authUid && u.uid === st.authUid) || u.linkedStudentId === st.id,
                );
                const linkedParents = (st.parentUids || [])
                  .map((pUid) => users.find((u) => u.uid === pUid))
                  .filter((p): p is UserAccount => Boolean(p));
                const studentPrimaryName =
                  st.fullName?.trim() ||
                  (studentAccount ? formatAccountDisplayName(studentAccount) : 'Student');
                const displayedClass = getStudentClassDisplay(
                  st,
                  sortedClasses,
                  studentAccount?.desiredClassLabel,
                );
                const enteredSignupClass =
                  studentAccount?.desiredClassLabel?.trim() || st.desiredClassLabel?.trim() || '';
                const hasClassMismatch = Boolean(
                  cls &&
                    enteredSignupClass &&
                    matchClassByLabel(enteredSignupClass, sortedClasses)?.id !== cls.id &&
                    enteredSignupClass.toLowerCase() !== cls.name.toLowerCase(),
                );
                const pickedClassId = studentClassPick[st.id] ?? st.currentClassId ?? '';
                const classChanged = Boolean(pickedClassId && pickedClassId !== st.currentClassId);
                return (
                  <div key={st.id} className="p-4 sm:px-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={studentPrimaryName} src={st.photoUrl} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{studentPrimaryName}</p>
                          {studentAccount?.email && (
                            <p className="text-xs font-normal text-[#9D93BF] truncate">
                              {studentAccount.email}
                            </p>
                          )}
                          <p className="text-[11px] text-[#F5B71A] font-mono mt-0.5">
                            {st.studentCode} · {displayedClass}
                          </p>
                          {hasClassMismatch && (
                            <p className="text-[11px] text-[#FDE68A] mt-0.5">
                              Entered at sign-up: {enteredSignupClass}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {editingStudents && (
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label={`Change class for ${studentPrimaryName}`}
                              value={pickedClassId}
                              onChange={(e) =>
                                setStudentClassPick({ ...studentClassPick, [st.id]: e.target.value })
                              }
                              className="px-3 py-1.5 rounded-xl bg-[#0D0620] border border-[#F5B71A]/60 text-xs text-white"
                            >
                              <option value="">Select class...</option>
                              {sortedClasses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!classChanged}
                              onClick={() => handleUpdateStudentClass(st, pickedClassId)}
                              className="px-3 py-1.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold disabled:opacity-40"
                            >
                              Save Class
                            </button>
                          </div>
                        )}
                        <select
                          disabled={!editingStudents}
                          value={parentLinkPick[st.id] || ''}
                          onChange={(e) => setParentLinkPick({ ...parentLinkPick, [st.id]: e.target.value })}
                          className="px-3 py-1.5 rounded-xl bg-[#0D0620] border border-[#2F1D63] text-xs text-white disabled:opacity-50"
                        >
                          <option value="">Link parent account...</option>
                          {parents.map((p) => (
                            <option key={p.uid} value={p.uid}>
                              {formatParentOptionLabel(p)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!editingStudents || !parentLinkPick[st.id]}
                          onClick={() => handleLinkParentToStudent(st, parentLinkPick[st.id])}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#5E2FD6] text-white text-xs font-bold disabled:opacity-40"
                        >
                          <Link2 className="w-3 h-3" /> Link
                        </button>
                      </div>
                    </div>

                    {linkedParents.length > 0 && (
                      <div className="pl-11 flex flex-wrap gap-2">
                        {linkedParents.map((lp) => (
                          <div
                            key={lp.uid}
                            className="px-3 py-1.5 rounded-xl bg-[#140A2E] border border-[#2F1D63] max-w-full"
                          >
                            <p className="text-xs font-bold text-white truncate">
                              {formatAccountDisplayName(lp)}
                            </p>
                            {lp.email && (
                              <p className="text-[11px] font-normal text-[#9D93BF] truncate">
                                {lp.email}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TEACHERS & CLASS ASSIGNMENTS */}
      {activeTab === 'teachers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-extrabold text-white">Teachers &amp; Class Assignments</h2>
              <p className="text-xs text-[#B6ADD4] mt-0.5">
                Assign or update each teacher&apos;s class anytime. Previous classes are saved automatically in Teaching History.
              </p>
            </div>
            <EditGuardBar isEditing={editingTeachers} onToggleEdit={setEditingTeachers} label="Edit Assignments" />
          </div>

          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl divide-y divide-[#2F1D63]">
            {staffList.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#B6ADD4]">
                No approved staff accounts yet. Approve new teachers in Account Approvals first.
              </p>
            ) : (
              staffList.map((stf) => {
                const picked = teacherClassPick[stf.id] ?? stf.assignedClassId;
                const staffAccount = users.find(
                  (u) => (stf.authUid && u.uid === stf.authUid) || u.linkedStaffId === stf.id,
                );
                const teacherPrimaryName =
                  stf.fullName?.trim() ||
                  (staffAccount ? formatAccountDisplayName(staffAccount) : 'Teacher');
                return (
                  <div key={stf.id} className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={teacherPrimaryName} src={stf.photoUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{teacherPrimaryName}</p>
                        {stf.email && (
                          <p className="text-xs font-normal text-[#9D93BF] truncate">{stf.email}</p>
                        )}
                        <p className="text-[11px] font-mono text-[#F5B71A] mt-0.5">{stf.staffCode}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        disabled={!editingTeachers}
                        value={picked}
                        onChange={(e) => setTeacherClassPick({ ...teacherClassPick, [stf.id]: e.target.value })}
                        className="px-3 py-1.5 rounded-xl bg-[#0D0620] border border-[#2F1D63] text-xs text-white disabled:opacity-50"
                      >
                        <option value="">Unassigned</option>
                        {sortedClasses.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!editingTeachers}
                        onClick={() => handleAssignTeacherClass(stf, picked)}
                        className="px-4 py-1.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold disabled:opacity-40"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* DYNAMIC SUBJECTS */}
      {activeTab === 'subjects' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">Subjects</h2>
            <EditGuardBar isEditing={editingSubjects} onToggleEdit={setEditingSubjects} label="Edit Subjects" />
          </div>

          {editingSubjects && (
            <form
              onSubmit={handleAddSubject}
              className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex flex-wrap gap-3 items-center"
            >
              <input
                required
                value={newSubject.name}
                onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })}
                placeholder="Subject name"
                className="flex-1 min-w-[180px] px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
              />
              <input
                required
                maxLength={12}
                value={newSubject.code}
                onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })}
                placeholder="Code (e.g. PHY)"
                className="w-32 px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white uppercase"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Add Subject
              </button>
            </form>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {subjects.map((sub) => (
              <div
                key={sub.id}
                className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-xs font-mono font-bold text-[#F5B71A]">{sub.code}</p>
                  <p className="text-sm font-bold text-white">{sub.name}</p>
                </div>
                {editingSubjects && (
                  <button
                    type="button"
                    onClick={() => deleteDocument('subjects', sub.id)}
                    aria-label="Delete subject"
                    className="p-2 rounded-lg text-[#FCA5A5] hover:bg-[#EF4444]/20"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EXCLUSIVE ADMIN TIMETABLE */}
      {activeTab === 'timetable' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={timetableClassId}
              onChange={(e) => setTimetableClassId(e.target.value)}
              className="px-4 py-2 rounded-full bg-[#1D1040] border border-[#2F1D63] text-xs font-bold text-white"
            >
              {sortedClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <EditGuardBar isEditing={editingTimetable} onToggleEdit={setEditingTimetable} label="Edit Timetable" />
          </div>

          <div className="bg-[#140A2E] border border-[#2F1D63] rounded-3xl p-5 sm:p-6">
            <InteractiveTimetable
              slots={timetable.filter((t) => t.classId === timetableClassId)}
              subjects={subjects.filter((s) => s.active)}
              classId={timetableClassId}
              classLabel={sortedClasses.find((c) => c.id === timetableClassId)?.name}
              adminEditMode={editingTimetable}
              onAddSlot={async (slot) => {
                const id = makeSafeId('tt');
                await saveDocument('timetable', id, { id, ...slot });
                notify('Timetable lesson added.');
              }}
              onUpdateSlot={async (slotId, patch) => {
                await updateDocument('timetable', slotId, patch);
                notify('Timetable lesson updated.');
              }}
              onDeleteSlot={async (slotId) => {
                await deleteDocument('timetable', slotId);
                notify('Timetable lesson removed.');
              }}
            />
          </div>
        </div>
      )}

      {/* RESULT APPROVALS (ADMIN APPROVES OR RETURNS ONLY — NEVER EDITS SCORES!) */}
      {activeTab === 'results' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-2xl font-extrabold text-white">Result Approvals</h2>
            <p className="text-sm text-[#B6ADD4] mt-1">
              Review scores uploaded by teachers. You can approve to publish or send back with a note—score edits are handled strictly by teachers.
            </p>
          </div>
          {pendingResults.length === 0 ? (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
              No submitted results waiting for approval.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingResults.map((sc) => (
                <div
                  key={sc.id}
                  className="bg-[#1D1040] border border-[#F5B71A]/40 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#F5B71A]">
                      {sc.className} · {sc.subjectName} · By {sc.teacherName}
                    </p>
                    <p className="text-base font-bold text-white mt-0.5">{sc.studentName}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-[#E5E0F7] font-mono">
                      {settings.assessments.map((a) => (
                        <span key={a.id} className="px-2.5 py-1 rounded-lg bg-[#0D0620] border border-[#2F1D63]">
                          {a.label}: {sc.values?.[a.id] ?? 0}/{a.maxScore}
                        </span>
                      ))}
                      <span className="px-2.5 py-1 rounded-lg bg-[#5E2FD6]/30 text-[#F5B71A] font-bold">
                        Total: {sc.total} ({sc.grade})
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={returnNotes[sc.id] || ''}
                      onChange={(e) => setReturnNotes({ ...returnNotes, [sc.id]: e.target.value })}
                      placeholder="Optional note if returning..."
                      className="px-3 py-1.5 rounded-xl bg-[#0D0620] border border-[#2F1D63] text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleReturnScore(sc)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#EF4444]/20 text-[#FECACA] text-xs font-bold hover:bg-[#EF4444]/35"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Return
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveScore(sc)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2DD487] text-[#052E1C] text-xs font-bold hover:bg-[#4ADE80]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Publish
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PROMOTIONS (Grouped by Class + Dedicated Teacher Promotions section) */}
      {activeTab === 'promotions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">Promotions</h2>
            <div className="flex gap-1 p-1 bg-[#140A2E] border border-[#2F1D63] rounded-full">
              <button
                type="button"
                onClick={() => setPromoMode('students')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold ${
                  promoMode === 'students' ? 'bg-[#F5B71A] text-[#1D0B44]' : 'text-[#B6ADD4]'
                }`}
              >
                Student Promotions
              </button>
              <button
                type="button"
                onClick={() => setPromoMode('teachers')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold ${
                  promoMode === 'teachers' ? 'bg-[#F5B71A] text-[#1D0B44]' : 'text-[#B6ADD4]'
                }`}
              >
                Teacher Promotions
              </button>
            </div>
          </div>

          {promoMode === 'students' ? (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-5">
              <div className="grid sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">1. Select Class</label>
                  <select
                    value={promoClassId}
                    onChange={(e) => {
                      setPromoClassId(e.target.value);
                      setSelectedPromoIds([]);
                    }}
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  >
                    {sortedClasses.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">2. Promote To</label>
                  <select
                    value={promoTargetClassId}
                    onChange={(e) => setPromoTargetClassId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  >
                    {sortedClasses.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={selectedPromoIds.length === 0}
                  onClick={handlePromoteSelectedStudents}
                  className="px-5 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold disabled:opacity-40"
                >
                  Promote Selected ({selectedPromoIds.length})
                </button>
              </div>

              <div className="divide-y divide-[#2F1D63] border border-[#2F1D63] rounded-2xl overflow-hidden">
                {classStudentsForPromo.length === 0 ? (
                  <p className="p-6 text-center text-sm text-[#B6ADD4]">No students in this class.</p>
                ) : (
                  classStudentsForPromo.map((st) => {
                    const checked = selectedPromoIds.includes(st.id);
                    return (
                      <label
                        key={st.id}
                        className="flex items-center justify-between p-4 bg-[#140A2E] hover:bg-[#271556] cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedPromoIds((prev) =>
                                checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                              )
                            }
                            className="w-4 h-4 accent-[#F5B71A]"
                          />
                          <Avatar name={st.fullName} src={st.photoUrl} size="sm" />
                          <div>
                            <p className="text-sm font-bold text-white">{st.fullName}</p>
                            <p className="text-[11px] font-mono text-[#8E82B8]">{st.studentCode}</p>
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4">
              <p className="text-sm text-[#B6ADD4]">
                Move teachers to a new class or role. Their previous class is automatically saved to their Teaching History.
              </p>
              <div className="divide-y divide-[#2F1D63]">
                {staffList.map((stf) => {
                  const picked = teacherClassPick[stf.id] ?? stf.assignedClassId;
                  return (
                    <div key={stf.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-white">{stf.fullName}</p>
                        <p className="text-xs text-[#B6ADD4]">
                          Currently: {sortedClasses.find((c) => c.id === stf.assignedClassId)?.name || 'Unassigned'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={picked}
                          onChange={(e) => setTeacherClassPick({ ...teacherClassPick, [stf.id]: e.target.value })}
                          className="px-3 py-1.5 rounded-xl bg-[#0D0620] border border-[#2F1D63] text-xs text-white"
                        >
                          <option value="">Unassigned</option>
                          {sortedClasses.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAssignTeacherClass(stf, picked)}
                          className="px-4 py-1.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold"
                        >
                          Move / Promote
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MANUAL FEE RECEIPTS (Free-form manual amount entry!) */}
      {activeTab === 'fees' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRecordManualFee}
            className="lg:col-span-5 bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4 h-fit"
          >
            <h2 className="text-lg font-extrabold text-white">Record Manual Payment</h2>
            <select
              required
              value={feeForm.studentId}
              onChange={(e) => setFeeForm({ ...feeForm, studentId: e.target.value })}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="">Select student...</option>
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName} ({st.studentCode})
                </option>
              ))}
            </select>
            <input
              required
              value={feeForm.feeLabel}
              onChange={(e) => setFeeForm({ ...feeForm, feeLabel: e.target.value })}
              placeholder="Fee description (e.g. Term 2 School Fees)"
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <input
              required
              type="number"
              min={1}
              step="any"
              value={feeForm.amountPaid}
              onChange={(e) => setFeeForm({ ...feeForm, amountPaid: e.target.value })}
              placeholder="Enter amount (₦)"
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white font-mono"
            />
            <select
              value={feeForm.method}
              onChange={(e) => setFeeForm({ ...feeForm, method: e.target.value as FeePayment['method'] })}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cash">Cash</option>
              <option value="POS Terminal">POS Terminal</option>
              <option value="Cheque">Cheque</option>
            </select>
            <input
              value={feeForm.reference}
              onChange={(e) => setFeeForm({ ...feeForm, reference: e.target.value })}
              placeholder="Payment reference (optional)"
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
            >
              Save &amp; Create Receipt
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-lg font-extrabold text-white">Recorded Receipts</h3>
            {payments.length === 0 ? (
              <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
                No payments recorded yet.
              </div>
            ) : (
              payments
                .slice()
                .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveReceipt(p)}
                    className="w-full text-left bg-[#1D1040] border border-[#2F1D63] hover:border-[#F5B71A] rounded-2xl p-4 flex items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-bold text-white">{p.studentName}</p>
                      <p className="text-xs text-[#B6ADD4]">
                        {p.feeLabel} · {formatNigerianDate(p.paymentDate)}
                      </p>
                    </div>
                    <p className="text-base font-extrabold text-[#F5B71A] font-mono">
                      {formatNaira(p.amountPaid)}
                    </p>
                  </button>
                ))
            )}
          </div>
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
                {editingNoticeId ? 'Edit Notice' : 'Broadcast Notice'}
              </h2>
              {editingNoticeId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoticeId(null);
                    setNoticeForm({ title: '', body: '', audience: 'all', category: 'Notice' });
                  }}
                  className="text-xs font-semibold text-[#B6ADD4] hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>
            <select
              value={noticeForm.audience}
              onChange={(e) => setNoticeForm({ ...noticeForm, audience: e.target.value as Announcement['audience'] })}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="all">Everyone (All Portals &amp; Website)</option>
              <option value="teachers">Teachers / Staff Only</option>
              <option value="students">Students Only</option>
              <option value="parents">Parents Only</option>
              <option value="students_parents">Students &amp; Parents</option>
            </select>
            <select
              value={noticeForm.category}
              onChange={(e) => setNoticeForm({ ...noticeForm, category: e.target.value as Announcement['category'] })}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            >
              <option value="Notice">Notice</option>
              <option value="Academic">Academic</option>
              <option value="Event">Event</option>
              <option value="Urgent">Urgent</option>
            </select>
            <input
              required
              value={noticeForm.title}
              onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
              placeholder="Notice title"
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <textarea
              required
              rows={4}
              value={noticeForm.body}
              onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })}
              placeholder="Write your notice..."
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F]"
            >
              {editingNoticeId ? 'Save & Resend Notice' : 'Publish Notice'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {announcements
              .slice()
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((ann) => (
                <div
                  key={ann.id}
                  className={`rounded-2xl p-5 flex items-start justify-between gap-4 border ${
                    editingNoticeId === ann.id
                      ? 'bg-[#271556] border-[#F5B71A]'
                      : 'bg-[#1D1040] border-[#2F1D63]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F5B71A]">
                      To: {ann.audience.replace('_', ' & ')} · {formatNigerianDate(ann.date)}
                      {ann.updatedAt ? ' · Edited' : ''}
                    </p>
                    <h4 className="text-sm font-bold text-white mt-1">{ann.title}</h4>
                    <p className="text-xs text-[#E5E0F7] mt-1 leading-relaxed">{ann.body}</p>
                    <p className="text-[11px] text-[#8E82B8] mt-1.5">
                      Posted by {ann.authorName}
                      {ann.authorClassName ? ` · ${ann.authorClassName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditNotice(ann)}
                      aria-label="Edit notice"
                      className="p-2 rounded-lg text-[#F5B71A] hover:bg-[#F5B71A]/15 transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingNoticeId === ann.id) {
                          setEditingNoticeId(null);
                          setNoticeForm({ title: '', body: '', audience: 'all', category: 'Notice' });
                        }
                        deleteDocument('announcements', ann.id);
                      }}
                      aria-label="Delete notice"
                      className="p-2 rounded-lg text-[#FCA5A5] hover:bg-[#EF4444]/20 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ADMISSIONS ENQUIRIES */}
      {activeTab === 'admissions' && (
        <div className="space-y-4">
          <h2 className="text-2xl font-extrabold text-white">Admissions Enquiries</h2>
          {admissions.length === 0 ? (
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-8 text-center text-sm text-[#B6ADD4]">
              No admissions enquiries submitted yet.
            </div>
          ) : (
            <div className="space-y-3">
              {admissions.map((adm) => (
                <div
                  key={adm.id}
                  className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[#F5B71A]">
                      {adm.referenceCode} · {adm.desiredSection} ({adm.desiredClass})
                    </p>
                    <p className="text-base font-bold text-white mt-0.5">{adm.childName}</p>
                    <div className="mt-1.5">
                      <p className="text-xs font-bold text-[#E5E0F7]">{adm.parentName}</p>
                      {adm.parentEmail && (
                        <p className="text-[11px] font-normal text-[#9D93BF] truncate">
                          {adm.parentEmail}
                        </p>
                      )}
                      {adm.parentPhone && (
                        <p className="text-[11px] text-[#B6ADD4] mt-0.5">{adm.parentPhone}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(['reviewing', 'approved', 'declined'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateDocument('admissions', adm.id, { status: st })}
                        className={`px-3 py-1 rounded-full text-xs font-bold capitalize ${
                          adm.status === st
                            ? 'bg-[#F5B71A] text-[#1D0B44]'
                            : 'bg-[#0D0620] text-[#B6ADD4] border border-[#2F1D63]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SCHOOL SETTINGS: Assessments (default CA + Exam), Sessions/Terms auto-lock, tucked Advanced Backup */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">School Settings</h2>
            <EditGuardBar isEditing={editingSettings} onToggleEdit={setEditingSettings} label="Edit Settings" />
          </div>

          {/* Assessment Structure */}
          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4">
            {(() => {
              const totalMax = settingsDraft.assessments.reduce(
                (sum, item) => sum + (Number(item.maxScore) || 0),
                0,
              );
              const isDirty =
                JSON.stringify(settingsDraft.assessments) !== JSON.stringify(settings.assessments);
              return (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-white">Grading Assessments</h3>
                      <p className="text-xs text-[#B6ADD4] mt-1">
                        Default is CA (40) and Exam (60). Edit values directly or add extra assessments like CA 1, CA 2, or Project anytime.
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold font-mono shrink-0 ${
                        totalMax === 100
                          ? 'bg-[#2DD487]/15 text-[#2DD487] border border-[#2DD487]/35'
                          : 'bg-[#F5B71A]/15 text-[#F5B71A] border border-[#F5B71A]/35'
                      }`}
                    >
                      Total: {totalMax}
                    </span>
                  </div>

                  {!editingSettings ? (
                    <div className="flex flex-wrap gap-3">
                      {settingsDraft.assessments.map((a) => (
                        <div
                          key={a.id}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#140A2E] border border-[#2F1D63] text-xs font-bold text-white"
                        >
                          <span>{a.label}</span>
                          <span className="font-mono text-[#F5B71A]">({a.maxScore})</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid sm:grid-cols-2 gap-3">
                        {settingsDraft.assessments.map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center gap-2 p-2.5 rounded-2xl bg-[#140A2E] border border-[#2F1D63]"
                          >
                            <input
                              aria-label={`${a.label || 'Assessment'} label`}
                              value={a.label}
                              maxLength={40}
                              onChange={(e) => handleUpdateAssessmentField(a.id, 'label', e.target.value)}
                              placeholder="Name"
                              className="flex-1 min-w-0 px-3 py-2 text-xs font-semibold rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white focus:border-[#F5B71A] focus:outline-none"
                            />
                            <div className="relative w-24 shrink-0">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={100}
                                aria-label={`${a.label || 'Assessment'} max marks`}
                                value={a.maxScore === 0 ? '' : a.maxScore}
                                onChange={(e) => handleUpdateAssessmentField(a.id, 'maxScore', e.target.value)}
                                placeholder="Max"
                                className="w-full px-3 py-2 text-xs font-bold font-mono rounded-xl bg-[#0D0620] border border-[#2F1D63] text-[#F5B71A] focus:border-[#F5B71A] focus:outline-none"
                              />
                            </div>
                            {settingsDraft.assessments.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveAssessment(a.id)}
                                aria-label={`Remove ${a.label}`}
                                className="p-2 rounded-xl text-[#FCA5A5] hover:bg-[#EF4444]/15 hover:text-white transition-colors shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={handleSaveAssessments}
                          disabled={!isDirty}
                          className="px-5 py-2 rounded-full bg-[#2DD487] text-[#0D0620] text-xs font-bold hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                        >
                          Save Assessment Values
                        </button>
                        {totalMax !== 100 && (
                          <span className="text-[11px] text-[#F5B71A]">
                            Tip: Your assessments add up to {totalMax} marks instead of 100.
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-3 border-t border-[#2F1D63]/70">
                        <input
                          value={newAssessment.label}
                          onChange={(e) => setNewAssessment({ ...newAssessment, label: e.target.value })}
                          placeholder="Label (e.g. CA 2)"
                          className="flex-1 min-w-[160px] px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                        />
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100}
                          value={newAssessment.maxScore}
                          onChange={(e) => setNewAssessment({ ...newAssessment, maxScore: e.target.value })}
                          placeholder="Max marks"
                          className="w-28 px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                        />
                        <button
                          type="button"
                          onClick={handleAddAssessment}
                          className="px-4 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold"
                        >
                          + Add Assessment
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* Academic Terms with Automatic End-Date Lock */}
          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Academic Terms (Auto-Lock on End Date)</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              {terms.map((t) => {
                const locked = isTermAutoLocked(t);
                return (
                  <div
                    key={t.id}
                    className="p-4 rounded-2xl bg-[#140A2E] border border-[#2F1D63] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-bold text-white">{t.name}</p>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          locked ? 'bg-[#EF4444]/15 text-[#FCA5A5]' : 'bg-[#2DD487]/15 text-[#2DD487]'
                        }`}
                      >
                        {locked && <Lock className="w-2.5 h-2.5" />}
                        {locked ? 'Locked' : 'Open'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#B6ADD4]">
                      Ends: {t.closingDate ? formatNigerianDate(t.closingDate) : '—'}
                    </p>
                    {editingSettings && (
                      <input
                        type="date"
                        value={t.closingDate}
                        onChange={(e) => updateDocument('terms', t.id, { closingDate: e.target.value })}
                        className="w-full px-2.5 py-1 rounded-lg bg-[#0D0620] border border-[#2F1D63] text-xs text-white"
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {editingSettings && (
              <div className="flex flex-wrap gap-2 pt-2">
                <input
                  value={newTerm.name}
                  onChange={(e) => setNewTerm({ ...newTerm, name: e.target.value })}
                  placeholder="New term name"
                  className="px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
                <input
                  type="date"
                  value={newTerm.closingDate}
                  onChange={(e) => setNewTerm({ ...newTerm, closingDate: e.target.value })}
                  className="px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!newTerm.name.trim() || !newTerm.closingDate) return;
                    const id = makeSafeId('trm');
                    await saveDocument('terms', id, {
                      id,
                      sessionId: settings.currentSessionId,
                      name: newTerm.name.trim(),
                      resumptionDate: newTerm.resumptionDate,
                      closingDate: newTerm.closingDate,
                      status: 'open',
                    });
                    setNewTerm({ name: '', resumptionDate: todayIsoDate(), closingDate: '' });
                    notify('New term added.');
                  }}
                  className="px-4 py-2 rounded-full bg-[#5E2FD6] text-white text-xs font-bold"
                >
                  + Add Term
                </button>
              </div>
            )}
          </div>

          {/* School Name / Contact */}
          <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 grid sm:grid-cols-2 gap-4">
            <h3 className="sm:col-span-2 text-base font-bold text-white">School Details</h3>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">School Name</label>
              <input
                disabled={!editingSettings}
                value={settingsDraft.name}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, name: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Phone Number</label>
              <input
                disabled={!editingSettings}
                value={settingsDraft.phone}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, phone: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Email Address</label>
              <input
                disabled={!editingSettings}
                value={settingsDraft.email}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, email: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Street Address</label>
              <input
                disabled={!editingSettings}
                value={settingsDraft.address}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, address: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
            </div>

            <div className="sm:col-span-2 pt-3 mt-1 border-t border-[#2F1D63]/70">
              <p className="text-xs font-bold text-[#F5B71A]">Contact &amp; Social Links</p>
              <p className="text-[11px] text-[#8E82B8] mt-0.5">
                Leave any link empty to hide it from the Contact menu on the website.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">WhatsApp Link</label>
              <input
                disabled={!editingSettings}
                type="url"
                value={settingsDraft.whatsappUrl ?? ''}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, whatsappUrl: e.target.value })}
                placeholder="https://wa.me/2347078412854"
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white placeholder:text-[#7E72A8] disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Instagram Link</label>
              <input
                disabled={!editingSettings}
                type="url"
                value={settingsDraft.instagramUrl ?? ''}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, instagramUrl: e.target.value })}
                placeholder="https://www.instagram.com/yourhandle"
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white placeholder:text-[#7E72A8] disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">TikTok Link</label>
              <input
                disabled={!editingSettings}
                type="url"
                value={settingsDraft.tiktokUrl ?? ''}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, tiktokUrl: e.target.value })}
                placeholder="https://www.tiktok.com/@yourhandle"
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white placeholder:text-[#7E72A8] disabled:opacity-50"
              />
            </div>

            {editingSettings && (
              <div className="sm:col-span-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  className="px-6 py-2.5 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold"
                >
                  Save School Details
                </button>
              </div>
            )}
          </div>

          {/* Tucked-away Advanced Section (Backup hidden neatly so non-technical Admins don't click by mistake) */}
          <div className="bg-[#140A2E] border border-[#2F1D63] rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-[#8E82B8] hover:text-white"
            >
              <span>Advanced Options</span>
              {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showAdvanced && (
              <div className="px-5 pb-5 border-t border-[#2F1D63] pt-4 flex items-center justify-between gap-4">
                <p className="text-xs text-[#B6ADD4]">
                  Download a personal copy of your school records for safekeeping.
                </p>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#271556] text-white text-xs font-bold hover:bg-[#5E2FD6] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" /> Download Backup
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ADMIN TWO-LAYER SECURITY & RECOVERY */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">Admin Security</h2>
            <EditGuardBar isEditing={editingSecurity} onToggleEdit={setEditingSecurity} label="Edit Security" />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4">
              <h3 className="text-base font-bold text-white">Change Admin Passcode</h3>
              {securityInfo?.passcodeEnvOverride && (
                <p className="text-xs text-[#F5B71A]">
                  Passcode is managed in your hosting settings (`ADMIN_PASSCODE`).
                </p>
              )}
              <input
                type="password"
                disabled={!editingSecurity || securityInfo?.passcodeEnvOverride}
                value={passcodeForm.currentPasscode}
                onChange={(e) => setPasscodeForm({ ...passcodeForm, currentPasscode: e.target.value })}
                placeholder="Current passcode"
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
              <input
                type="password"
                disabled={!editingSecurity || securityInfo?.passcodeEnvOverride}
                value={passcodeForm.newPasscode}
                onChange={(e) => setPasscodeForm({ ...passcodeForm, newPasscode: e.target.value })}
                placeholder="New passcode (min 6 characters)"
                className="w-full px-3.5 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
              />
              <button
                type="button"
                disabled={!editingSecurity || securityInfo?.passcodeEnvOverride}
                onClick={async () => {
                  try {
                    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
                    await apiRequest('/api/security/passcode/change', {
                      method: 'POST',
                      headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
                      body: JSON.stringify(passcodeForm),
                    });
                    setPasscodeForm({ currentPasscode: '', newPasscode: '' });
                    notify('Passcode updated successfully.');
                  } catch (err) {
                    showErr(err);
                  }
                }}
                className="px-5 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold disabled:opacity-40"
              >
                Update Passcode
              </button>

              <div className="pt-4 border-t border-[#2F1D63] space-y-3">
                <h4 className="text-sm font-bold text-white">Recovery Email</h4>
                <div className="flex gap-2">
                  <input
                    type="email"
                    disabled={!editingSecurity}
                    value={recoveryEmailDraft}
                    onChange={(e) => setRecoveryEmailDraft(e.target.value)}
                    className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={!editingSecurity}
                    onClick={async () => {
                      try {
                        const idToken = await auth.currentUser?.getIdToken().catch(() => '');
                        await apiRequest('/api/security/recovery-email', {
                          method: 'POST',
                          headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
                          body: JSON.stringify({ email: recoveryEmailDraft }),
                        });
                        notify('Recovery email saved.');
                      } catch (err) {
                        showErr(err);
                      }
                    }}
                    className="px-4 py-2 rounded-full bg-[#5E2FD6] text-white text-xs font-bold disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 space-y-4">
              <h3 className="text-base font-bold text-white">Authorized Backup Admins &amp; Moderators</h3>
              <div className="p-3 rounded-xl bg-[#140A2E] border border-[#F5B71A]/35 text-xs">
                <p className="font-bold text-[#F5B71A]">Primary Administrator</p>
                <p className="font-mono text-white mt-0.5">{securityInfo?.primaryAdminEmail || fbUser.email}</p>
              </div>
              {editingSecurity && (
                <form onSubmit={handleAddBackupAdmin} className="space-y-2.5">
                  <input
                    required
                    type="email"
                    value={backupAdminForm.email}
                    onChange={(e) => setBackupAdminForm({ ...backupAdminForm, email: e.target.value })}
                    placeholder="Google email address"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      value={backupAdminForm.label}
                      onChange={(e) => setBackupAdminForm({ ...backupAdminForm, label: e.target.value })}
                      placeholder="Name / label"
                      className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                    />
                    <select
                      value={backupAdminForm.role}
                      onChange={(e) =>
                        setBackupAdminForm({
                          ...backupAdminForm,
                          role: e.target.value as 'backup_admin' | 'moderator',
                        })
                      }
                      className="px-3 py-2 text-xs rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                    >
                      <option value="backup_admin">Backup Admin</option>
                      <option value="moderator">Moderator</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold"
                  >
                    + Authorize Account
                  </button>
                </form>
              )}
              <div className="space-y-2">
                {(securityInfo?.backupAdmins || []).map((b) => (
                  <div
                    key={b.email}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#140A2E] border border-[#2F1D63] text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{b.label || 'Authorized Admin'}</p>
                      <p className="text-[11px] font-normal text-[#9D93BF] truncate">{b.email}</p>
                      <p className="text-[10px] font-semibold text-[#F5B71A] capitalize mt-0.5">
                        {b.role.replace('_', ' ')}
                      </p>
                    </div>
                    {editingSecurity && (
                      <button
                        type="button"
                        onClick={() => handleRemoveBackupAdmin(b.email)}
                        className="p-1.5 text-[#FCA5A5] hover:bg-[#EF4444]/20 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeReceipt && (
        <ReceiptModal
          settings={settings}
          payment={activeReceipt}
          onClose={() => setActiveReceipt(null)}
        />
      )}
    </PortalLayout>
  );
}
