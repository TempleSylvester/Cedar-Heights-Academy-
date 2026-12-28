import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  deleteDoc,
  arrayUnion,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AcademicSession,
  AdmissionEnquiry,
  Announcement,
  AssignmentCheck,
  AttendanceRecord,
  CalendarEvent,
  FeePayment,
  SchoolClass,
  SchoolSettings,
  StaffProfile,
  StudentProfile,
  Subject,
  SubjectScore,
  TeacherCard,
  Term,
  TermReportComment,
  TimetableSlot,
  UserAccount,
} from '../types/school';

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  name: 'Cedar Heights Academy',
  motto: 'Knowledge, Character, Purpose',
  tagline:
    'A welcoming school from Nursery through Senior Secondary where students, teachers, parents, and school leaders stay connected every day.',
  address: '14 Admiralty Boulevard, Lekki Phase 1',
  city: 'Lagos',
  state: 'Lagos State',
  phone: '+234 (0) 800 000 4120',
  email: 'admissions@cedarheightsacademy.ng',
  whatsappUrl: 'https://wa.me/2347078412854',
  tiktokUrl: '',
  instagramUrl: '',
  foundedYear: 2016,
  principalName: 'Mrs. Folake Ogunleye',
  currentSessionId: 'ses-2025-2026',
  currentTermId: 'trm-2025-2',
  // Default grading structure: CA (40) + Exam (60). Admins can add more!
  assessments: [
    { id: 'ca', label: 'CA', maxScore: 40 },
    { id: 'exam', label: 'Exam', maxScore: 60 },
  ],
  gradingScale: [
    { min: 75, max: 100, grade: 'A', remark: 'Excellent' },
    { min: 65, max: 74, grade: 'B', remark: 'Very Good' },
    { min: 50, max: 64, grade: 'C', remark: 'Good' },
    { min: 40, max: 49, grade: 'D', remark: 'Fair' },
    { min: 0, max: 39, grade: 'F', remark: 'Needs Support' },
  ],
  parentsCanViewFees: true,
  mission:
    'To nurture confident, curious learners through caring teaching, strong character, and clear communication with every family.',
};

// Initializes ONLY empty school structure on first real Admin login (zero fake students/parents/scores!)
export async function ensureInitialSchoolStructure(): Promise<void> {
  const settingsRef = doc(db, 'settings', 'school');
  try {
    const snap = await getDoc(settingsRef);
    if (snap.exists()) return;

    await setDoc(settingsRef, {
      ...DEFAULT_SCHOOL_SETTINGS,
      updatedAt: new Date().toISOString(),
    });

    // Default academic session & 3 terms
    const session: AcademicSession = {
      id: 'ses-2025-2026',
      name: '2025/2026',
      startDate: '2025-09-08',
      endDate: '2026-07-24',
      status: 'active',
    };
    await setDoc(doc(db, 'sessions', session.id), session);

    const terms: Term[] = [
      {
        id: 'trm-2025-1',
        sessionId: session.id,
        name: 'Term 1',
        resumptionDate: '2025-09-08',
        closingDate: '2025-12-19',
        status: 'locked',
      },
      {
        id: 'trm-2025-2',
        sessionId: session.id,
        name: 'Term 2',
        resumptionDate: '2026-01-12',
        closingDate: '2027-04-02',
        status: 'open',
      },
      {
        id: 'trm-2025-3',
        sessionId: session.id,
        name: 'Term 3',
        resumptionDate: '2027-04-26',
        closingDate: '2027-07-23',
        status: 'open',
      },
    ];
    for (const t of terms) {
      await setDoc(doc(db, 'terms', t.id), t);
    }

    // Standard empty school class arms (no fake teachers assigned)
    const defaultClasses: SchoolClass[] = [
      { id: 'cls-nur-1', name: 'Nursery 1', section: 'Nursery', order: 1, room: 'Block A · 101', classTeacherId: '', nextClassId: 'cls-nur-2' },
      { id: 'cls-nur-2', name: 'Nursery 2', section: 'Nursery', order: 2, room: 'Block A · 102', classTeacherId: '', nextClassId: 'cls-pri-1' },
      { id: 'cls-pri-1', name: 'Primary 1', section: 'Primary', order: 3, room: 'Block B · 201', classTeacherId: '', nextClassId: 'cls-pri-2' },
      { id: 'cls-pri-2', name: 'Primary 2', section: 'Primary', order: 4, room: 'Block B · 202', classTeacherId: '', nextClassId: 'cls-pri-3' },
      { id: 'cls-pri-3', name: 'Primary 3', section: 'Primary', order: 5, room: 'Block B · 203', classTeacherId: '', nextClassId: 'cls-pri-4' },
      { id: 'cls-pri-4', name: 'Primary 4', section: 'Primary', order: 6, room: 'Block B · 204', classTeacherId: '', nextClassId: 'cls-pri-5' },
      { id: 'cls-pri-5', name: 'Primary 5', section: 'Primary', order: 7, room: 'Block B · 205', classTeacherId: '', nextClassId: 'cls-pri-6' },
      { id: 'cls-pri-6', name: 'Primary 6', section: 'Primary', order: 8, room: 'Block B · 206', classTeacherId: '', nextClassId: 'cls-jss-1' },
      { id: 'cls-jss-1', name: 'JSS 1', section: 'Secondary', order: 9, room: 'Block C · 301', classTeacherId: '', nextClassId: 'cls-jss-2' },
      { id: 'cls-jss-2', name: 'JSS 2', section: 'Secondary', order: 10, room: 'Block C · 302', classTeacherId: '', nextClassId: 'cls-jss-3' },
      { id: 'cls-jss-3', name: 'JSS 3', section: 'Secondary', order: 11, room: 'Block C · 303', classTeacherId: '', nextClassId: 'cls-ss-1' },
      { id: 'cls-ss-1', name: 'SS 1', section: 'Secondary', order: 12, room: 'Block D · 401', classTeacherId: '', nextClassId: 'cls-ss-2' },
      { id: 'cls-ss-2', name: 'SS 2', section: 'Secondary', order: 13, room: 'Block D · 402', classTeacherId: '', nextClassId: 'cls-ss-3' },
      { id: 'cls-ss-3', name: 'SS 3', section: 'Secondary', order: 14, room: 'Block D · 403', classTeacherId: '' },
    ];
    for (const c of defaultClasses) {
      await setDoc(doc(db, 'classes', c.id), c);
    }

    // Standard core subjects (Admins can add/edit/remove anytime)
    const defaultSubjects: Subject[] = [
      { id: 'sub-mth', name: 'Mathematics', code: 'MTH', sections: ['Nursery', 'Primary', 'Secondary'], active: true },
      { id: 'sub-eng', name: 'English Studies', code: 'ENG', sections: ['Nursery', 'Primary', 'Secondary'], active: true },
      { id: 'sub-bsc', name: 'Basic Science', code: 'BSC', sections: ['Primary', 'Secondary'], active: true },
      { id: 'sub-ict', name: 'Digital Literacy & ICT', code: 'ICT', sections: ['Primary', 'Secondary'], active: true },
      { id: 'sub-civ', name: 'Civic Education', code: 'CIV', sections: ['Primary', 'Secondary'], active: true },
      { id: 'sub-art', name: 'Creative Arts', code: 'ART', sections: ['Nursery', 'Primary'], active: true },
    ];
    for (const s of defaultSubjects) {
      await setDoc(doc(db, 'subjects', s.id), s);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/school');
  }
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function normalizeClassToken(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!lower) return '';
  return lower
    .replace(/^primary/, 'primary')
    .replace(/^pry/, 'primary')
    .replace(/^p(?=[1-6](?:[a-z])?$)/, 'primary')
    .replace(/^nursery/, 'nursery')
    .replace(/^nur/, 'nursery')
    .replace(/^n(?=[1-3](?:[a-z])?$)/, 'nursery')
    .replace(/^juniorsecondary/, 'jss')
    .replace(/^js(?=[1-3](?:[a-z])?$)/, 'jss')
    .replace(/^seniorsecondary/, 'ss')
    .replace(/^sss(?=[1-3](?:[a-z])?$)/, 'ss');
}

export function inferSectionFromClassLabel(label?: string): 'Nursery' | 'Primary' | 'Secondary' {
  const norm = normalizeClassToken(label || '');
  if (norm.startsWith('nursery') || norm.startsWith('kg') || norm.startsWith('pre')) return 'Nursery';
  if (norm.startsWith('jss') || norm.startsWith('ss') || norm.startsWith('grade7') || norm.startsWith('grade8') || norm.startsWith('grade9')) {
    return 'Secondary';
  }
  return 'Primary';
}

export function matchClassByLabel(
  label: string | undefined,
  classes: SchoolClass[],
): SchoolClass | undefined {
  const raw = label?.trim() || '';
  if (!raw || classes.length === 0) return undefined;

  const target = normalizeClassToken(raw);
  if (!target) return undefined;

  // 1. Exact normalized match (e.g., "Primary 1" / "primary1" / "Pry 1" -> "Primary 1")
  const exact = classes.find((c) => normalizeClassToken(c.name) === target);
  if (exact) return exact;

  // 2. Match base class name ignoring arm suffix (e.g., "Primary 1A" -> "Primary 1")
  const withoutArm = target.replace(/[a-z]+$/, '');
  if (withoutArm && withoutArm !== target) {
    const baseMatch = classes.find((c) => normalizeClassToken(c.name) === withoutArm);
    if (baseMatch) return baseMatch;
  }

  // 3. Longest prefix match
  const sortedByLen = [...classes].sort((a, b) => b.name.length - a.name.length);
  return sortedByLen.find((c) => {
    const clsNorm = normalizeClassToken(c.name);
    return clsNorm.length > 0 && (target.startsWith(clsNorm) || clsNorm.startsWith(target));
  });
}

export function getStudentClassDisplay(
  student: Pick<StudentProfile, 'currentClassId' | 'desiredClassLabel'>,
  classes: SchoolClass[],
  accountDesiredLabel?: string,
): string {
  const cls = classes.find((c) => c.id === student.currentClassId);
  if (cls?.name) return cls.name;
  const fallback = student.desiredClassLabel?.trim() || accountDesiredLabel?.trim();
  return fallback || 'Unassigned';
}

export function subscribeSchoolSettings(cb: (s: SchoolSettings) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'settings', 'school'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SchoolSettings>;
        cb({
          ...DEFAULT_SCHOOL_SETTINGS,
          ...data,
          assessments:
            Array.isArray(data.assessments) && data.assessments.length > 0
              ? data.assessments
              : DEFAULT_SCHOOL_SETTINGS.assessments,
          gradingScale:
            Array.isArray(data.gradingScale) && data.gradingScale.length > 0
              ? data.gradingScale
              : DEFAULT_SCHOOL_SETTINGS.gradingScale,
        });
      } else {
        cb(DEFAULT_SCHOOL_SETTINGS);
      }
    },
    (err) => {
      console.warn('Settings fallback active:', err.message);
      cb(DEFAULT_SCHOOL_SETTINGS);
    },
  );
}

export function subscribeCollection<T>(
  path: string,
  cb: (items: T[]) => void,
  constraints: Array<ReturnType<typeof where> | ReturnType<typeof limit>> = [limit(200)],
): Unsubscribe {
  const q = query(collection(db, path), ...constraints);
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
      cb(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function markAnnouncementRead(annId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'announcements', annId), {
      readByUids: arrayUnion(uid),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${annId}`);
  }
}

export async function saveDocument<T extends object>(path: string, id: string, data: T): Promise<void> {
  try {
    await setDoc(doc(db, path, id), data, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${path}/${id}`);
  }
}

export async function updateDocument(path: string, id: string, data: Record<string, unknown>): Promise<void> {
  try {
    await updateDoc(doc(db, path, id), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${path}/${id}`);
  }
}

export async function deleteDocument(path: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, path, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${path}/${id}`);
  }
}

export async function fetchPublicEvents(): Promise<CalendarEvent[]> {
  try {
    const snap = await getDocs(query(collection(db, 'events'), limit(12)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CalendarEvent);
  } catch {
    return [];
  }
}

export async function fetchPublicAnnouncements(): Promise<Announcement[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'announcements'), where('audience', '==', 'all'), limit(6)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Announcement);
  } catch {
    return [];
  }
}

export async function submitAdmissionEnquiry(enquiry: Omit<AdmissionEnquiry, 'id'>): Promise<string> {
  const id = makeSafeId('adm');
  try {
    await setDoc(doc(db, 'admissions', id), enquiry);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admissions/${id}`);
  }
}

export async function logAuditEvent(input: {
  actorUid: string;
  actorEmail?: string;
  actorRole: 'admin' | 'teacher';
  category: 'admin' | 'grade' | 'security' | 'id_card' | 'account';
  action: string;
  targetId?: string;
  summary: string;
}): Promise<void> {
  const id = makeSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: input.actorUid,
      ...(input.actorEmail ? { actorEmail: input.actorEmail.trim().toLowerCase().slice(0, 160) } : {}),
      actorRole: input.actorRole,
      category: input.category,
      action: input.action.slice(0, 100),
      ...(input.targetId ? { targetId: input.targetId.slice(0, 128) } : {}),
      summary: input.summary.slice(0, 300),
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking: audit log failure must not interrupt primary workflow
  }
}

export type {
  AcademicSession,
  Announcement,
  AssignmentCheck,
  AttendanceRecord,
  FeePayment,
  SchoolClass,
  StaffProfile,
  StudentProfile,
  Subject,
  SubjectScore,
  TeacherCard,
  Term,
  TermReportComment,
  TimetableSlot,
  UserAccount,
};
