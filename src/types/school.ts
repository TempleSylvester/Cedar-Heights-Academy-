export type UserRole = 'admin' | 'teacher' | 'student' | 'parent';

export type ApprovalStatus = 'pending' | 'approved' | 'declined' | 'suspended';

export type SchoolSection = 'Nursery' | 'Primary' | 'Secondary';

export type DayOfWeek = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';

export type AssignmentStatus = 'completed' | 'not_completed' | 'pending' | 'missing';

export interface AssessmentConfig {
  id: string;
  label: string;
  maxScore: number;
}

export interface GradingRule {
  min: number;
  max: number;
  grade: string;
  remark: string;
}

export interface SchoolSettings {
  name: string;
  motto: string;
  tagline: string;
  address: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  whatsappUrl?: string;
  tiktokUrl?: string;
  instagramUrl?: string;
  foundedYear: number;
  principalName: string;
  currentSessionId: string;
  currentTermId: string;
  assessments: AssessmentConfig[];
  gradingScale: GradingRule[];
  parentsCanViewFees: boolean;
  mission: string;
  updatedAt?: unknown;
}

export interface UserAccount {
  uid: string;
  email: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  fullName: string;
  phone?: string;
  photoUrl?: string;
  linkedStudentId?: string;
  linkedStaffId?: string;
  linkedParentId?: string;
  linkedChildIds?: string[]; // convenience mirror for parent quick lookup
  desiredClassLabel?: string; // optional note provided during signup
  guardianName?: string; // required for student sign-up
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminAllowlistEntry {
  id: string;
  email: string;
  label: string;
  role: 'primary' | 'backup_admin' | 'moderator';
  addedBy: string;
  addedAt: string;
}

export interface AcademicSession {
  id: string;
  name: string; // e.g., "2025/2026"
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: 'upcoming' | 'active' | 'completed';
}

export interface Term {
  id: string;
  sessionId: string;
  name: string; // "Term 1", "Term 2", "Term 3"
  resumptionDate: string; // YYYY-MM-DD
  closingDate: string; // YYYY-MM-DD
  status: 'open' | 'closed' | 'locked';
}

export interface SchoolClass {
  id: string;
  name: string; // e.g., "Primary 3A"
  section: SchoolSection;
  order: number;
  room: string;
  classTeacherId: string;
  nextClassId?: string;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  sections: SchoolSection[];
  active: boolean;
}

export interface TeacherHistoryEntry {
  id: string;
  sessionId: string;
  sessionName: string;
  termName?: string;
  classId: string;
  className: string;
  roleTitle: string;
  recordedAt: string;
  note?: string;
}

export interface StaffProfile {
  id: string;
  staffCode: string;
  fullName: string;
  title: string;
  email: string;
  phone: string;
  assignedClassId: string;
  qualification: string;
  photoUrl?: string;
  authUid?: string;
  status: 'active' | 'suspended';
  joinedDate: string;
  history: TeacherHistoryEntry[];
}

export interface TeacherCard {
  staffId: string;
  fullName: string;
  phone: string;
  photoUrl?: string;
  assignedClassId: string;
}

export interface EnrollmentHistoryEntry {
  id: string;
  sessionId: string;
  sessionName: string;
  classId: string;
  className: string;
  teacherName: string;
  status: 'active' | 'promoted' | 'retained' | 'completed' | 'transferred';
  recordedAt: string;
  note?: string;
}

export interface StudentProfile {
  id: string;
  studentCode: string; // e.g. CH-2026-001
  fullName: string;
  gender: 'Female' | 'Male';
  dateOfBirth: string;
  currentClassId: string;
  section: SchoolSection;
  desiredClassLabel?: string;
  admissionDate: string;
  house: string;
  bloodGroup: string;
  allergies?: string;
  photoUrl?: string;
  authUid?: string;
  parentUids: string[];
  parentNames?: string[];
  guardianName?: string;
  status: 'active' | 'transferred' | 'withdrawn' | 'graduated';
  enrollmentHistory: EnrollmentHistoryEntry[];
}

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  classId: string;
  sessionId: string;
  termId: string;
  studentId: string;
  status: 'present' | 'absent' | 'late' | 'excused';
  recordedByStaffId: string;
  recordedByName: string;
}

export interface AssignmentCheck {
  id: string;
  date: string; // YYYY-MM-DD
  classId: string;
  sessionId: string;
  termId: string;
  subjectId?: string;
  subjectName?: string;
  studentId: string;
  status: AssignmentStatus;
  markedByStaffId: string;
  markedByName: string;
  note?: string;
}

export interface SubjectScore {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  className: string;
  sessionId: string;
  sessionName: string;
  termId: string;
  termName: string;
  subjectId: string;
  subjectName: string;
  values: Record<string, number>; // keyed by AssessmentConfig.id e.g. { ca: 34, exam: 52 }
  total: number;
  grade: string;
  remark: string;
  teacherId: string;
  teacherUid?: string;
  teacherName: string;
  status: 'draft' | 'submitted' | 'returned' | 'published' | 'locked';
  adminNote?: string;
  updatedAt: string;
}

export interface TermReportComment {
  id: string; // `${studentId}_${termId}`
  studentId: string;
  classId: string;
  sessionId: string;
  termId: string;
  teacherId: string;
  teacherName: string;
  teacherComment: string;
  principalRemark: string;
  nextTermBegins: string;
  updatedAt: string;
}

export interface TimetableSlot {
  id: string;
  classId: string;
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  subjectId: string;
  subjectName: string;
  teacherName: string;
  room: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  date: string; // ISO string
  audience: 'all' | 'students' | 'parents' | 'teachers' | 'students_parents';
  category: 'Notice' | 'Academic' | 'Event' | 'Urgent';
  authorName: string;
  authorUid: string;
  authorRole: 'admin' | 'teacher';
  authorClassName?: string;
  updatedAt?: string;
  readByUids: string[];
  pinned?: boolean;
}

export interface FeePayment {
  id: string;
  receiptNumber: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  className: string;
  sessionId: string;
  termId: string;
  termName: string;
  feeLabel: string; // e.g. "Term 2 School Fees"
  amountPaid: number;
  paymentDate: string; // YYYY-MM-DD
  method: 'Bank Transfer' | 'Cash' | 'POS Terminal' | 'Cheque';
  reference: string;
  recordedBy: string;
  notes?: string;
}

export interface AdmissionEnquiry {
  id: string;
  referenceCode: string;
  childName: string;
  dateOfBirth: string;
  gender: 'Female' | 'Male';
  desiredSection: SchoolSection;
  desiredClass: string;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  previousSchool?: string;
  notes?: string;
  submittedAt: string;
  status: 'pending' | 'reviewing' | 'approved' | 'declined';
  adminNote?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  time: string;
  location: string;
  description: string;
}

export interface AdminSecurityInfo {
  recoveryEmail: string;
  passcodeEnvOverride: boolean;
  backupAdmins: Array<{
    email: string;
    label: string;
    role: 'backup_admin' | 'moderator';
    addedAt: string;
  }>;
  primaryAdminEmail: string;
  sessionExpiresAt: string;
  trustedDevices?: Array<{
    id: string;
    deviceLabel: string;
    email: string;
    createdAt: string;
    lastUsedAt: string;
    expiresAt: string;
    isCurrent: boolean;
  }>;
  auditLog?: Array<{
    at: string;
    action: string;
    actorEmail: string;
    detail?: string;
  }>;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: 'admin' | 'teacher';
  category: 'admin' | 'grade' | 'security' | 'id_card' | 'account';
  action: string;
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface IdCardUpdateFields {
  fullName?: string;
  desiredClassLabel?: string;
  title?: string;
  phone?: string;
  house?: string;
  bloodGroup?: string;
  gender?: 'Female' | 'Male';
  photoUrl?: string;
}

export interface IdCardChangeRequest {
  id: string;
  requesterUid: string;
  requesterEmail: string;
  requesterRole: 'student' | 'teacher';
  targetId: string;
  idCode: string;
  currentSnapshot: IdCardUpdateFields;
  proposedChanges: IdCardUpdateFields;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewedByUid?: string;
}

