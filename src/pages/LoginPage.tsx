import { useState, type FormEvent } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Shield,
  GraduationCap,
  Briefcase,
  Users,
  KeyRound,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { SchoolCrest } from '../components/SchoolCrest';
import { auth, db, googleProvider } from '../lib/firebase';
import { apiRequest } from '../lib/api';
import { ensureInitialSchoolStructure } from '../lib/firestore';
import type { UserAccount, UserRole } from '../types/school';

interface LoginPageProps {
  role: UserRole;
  onAuthComplete: (role: UserRole) => void;
  onBackHome: () => void;
  adminPasscodeOnly?: boolean;
  initialAdminStep?: 'passcode' | 'setup';
}

const ROLE_INFO: Record<
  UserRole,
  { title: string; subtitle: string; icon: typeof GraduationCap }
> = {
  student: {
    title: 'Student Portal',
    subtitle: 'Access your daily timetable, subjects, physical assignment ticks, digital ID card, and reports.',
    icon: GraduationCap,
  },
  teacher: {
    title: 'Staff Portal',
    subtitle: 'Manage class attendance, physical assignment tracking, results, notices, and your teaching history.',
    icon: Briefcase,
  },
  parent: {
    title: 'Parent Portal',
    subtitle: 'Follow your child’s timetable, daily assignment completion, teacher contact card, report cards, and receipts.',
    icon: Users,
  },
  admin: {
    title: 'Admin Sign In',
    subtitle: 'Sign in to continue.',
    icon: Shield,
  },
};

export function LoginPage({
  role,
  onAuthComplete,
  onBackHome,
  adminPasscodeOnly = false,
  initialAdminStep = 'passcode',
}: LoginPageProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [step, setStep] = useState<'google' | 'passcode' | 'setup' | 'forgot'>(
    adminPasscodeOnly && role === 'admin' ? initialAdminStep : 'google',
  );
  const [signupName, setSignupName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupNote, setSignupNote] = useState('');
  const [signupGuardianName, setSignupGuardianName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [signupAttempted, setSignupAttempted] = useState(false);

  const info = ROLE_INFO[role];
  const RoleIcon = info.icon;

  const isSignUpMode = role !== 'admin' && mode === 'signup';
  const noteFieldLabel =
    role === 'student'
      ? 'Your Class'
      : role === 'parent'
        ? 'Your Child’s Name(s)'
        : 'Subject or Class You Teach';

  const missingSignupFields: string[] = [];
  if (isSignUpMode) {
    if (!signupName.trim()) missingSignupFields.push('Full Name');
    if (!signupPhone.trim()) missingSignupFields.push('Phone Number');
    if (!signupNote.trim()) missingSignupFields.push(noteFieldLabel);
    if (role === 'student' && !signupGuardianName.trim()) {
      missingSignupFields.push('Guardian Name');
    }
  }
  const signupBlocked = isSignUpMode && missingSignupFields.length > 0;

  async function handleGoogleAuth() {
    if (isSignUpMode && missingSignupFields.length > 0) {
      setSignupAttempted(true);
      setInfoMsg(null);
      setError(
        `Please complete all required fields before signing up: ${missingSignupFields.join(', ')}.`,
      );
      return;
    }

    setLoading(true);
    setError(null);
    setInfoMsg(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const idToken = await user.getIdToken(true);

      // Establish cookie session (strictly checks Admin allowlist and 30-day Admin trusted device cookie on server!)
      let sessionRes: {
        adminUnlocked?: boolean;
        trustedDeviceUsed?: boolean;
        passcodeSetupRequired?: boolean;
      } | null = null;
      try {
        sessionRes = await apiRequest<{
          adminUnlocked?: boolean;
          trustedDeviceUsed?: boolean;
          passcodeSetupRequired?: boolean;
        }>(
          '/api/session/establish',
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ role }),
          },
        );
      } catch (err) {
        await signOut(auth);
        throw err;
      }

      if (role === 'admin') {
        // Initialize clean school structure on first real Admin login (no fake data)
        await ensureInitialSchoolStructure().catch(() => {});
        if (sessionRes?.passcodeSetupRequired) {
          setStep('setup');
          setLoading(false);
          return;
        }
        if (sessionRes?.adminUnlocked) {
          onAuthComplete('admin');
          return;
        }
        setStep('passcode');
        setLoading(false);
        return;
      }

      // Check existing user record for strict role isolation
      const userRef = doc(db, 'users', user.uid);
      const existingSnap = await getDoc(userRef);

      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as UserAccount;
        if (existingData.role !== role) {
          await apiRequest('/api/session/logout', { method: 'POST' }).catch(() => {});
          await signOut(auth);
          throw new Error(
            'Unable to sign in to this portal with that account. Please return to the homepage and choose the right portal.',
          );
        }
        onAuthComplete(role);
        return;
      }

      if (mode === 'signin') {
        await apiRequest('/api/session/logout', { method: 'POST' }).catch(() => {});
        await signOut(auth);
        throw new Error(
          'No account found for this Google email yet. Please switch to "Sign Up" to request access.',
        );
      }

      // Create PENDING account waiting for Admin approval
      const newAccount: UserAccount = {
        uid: user.uid,
        email: (user.email || '').toLowerCase(),
        role,
        approvalStatus: 'pending',
        fullName: signupName.trim(),
        phone: signupPhone.trim(),
        photoUrl: user.photoURL || '',
        desiredClassLabel: signupNote.trim(),
        ...(role === 'student' ? { guardianName: signupGuardianName.trim() } : {}),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(userRef, newAccount);
      onAuthComplete(role);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to sign in with Google right now. Please try again.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in was cancelled before finishing.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSetupPasscode(e: FormEvent) {
    e.preventDefault();
    if (newPasscode.trim().length < 8) {
      setError('Please choose a passcode of at least 8 characters.');
      return;
    }
    if (newPasscode.trim() !== confirmPasscode.trim()) {
      setError('Passcodes do not match.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      await apiRequest('/api/admin-security/setup-passcode', {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
        body: JSON.stringify({ newPasscode: newPasscode.trim(), rememberDevice }),
      });
      setNewPasscode('');
      setConfirmPasscode('');
      setRememberDevice(false);
      onAuthComplete('admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save initial passcode.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyPasscode(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      await apiRequest('/api/admin-security/verify-passcode', {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
        body: JSON.stringify({ passcode, rememberDevice }),
      });
      setPasscode('');
      setRememberDevice(false);
      onAuthComplete('admin');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Incorrect passcode.';
      if (msg.toLowerCase().includes('setup is required')) {
        setStep('setup');
        setError(null);
        return;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPasscode(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/security/passcode/request-reset', {
        method: 'POST',
        body: JSON.stringify({ email: recoveryEmail.trim() }),
      });
      setInfoMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send recovery request.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0D0620] text-[#F5F2FF] flex flex-col">
      <header className="max-w-[1160px] w-full mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
        <button
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#B6ADD4] hover:text-[#F5B71A] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
        <div className="flex items-center gap-2">
          <SchoolCrest light size={26} />
          <span className="text-sm font-bold text-white">Cedar Heights Academy</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-7 sm:p-9 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-[#5E2FD6]/30 border border-[#7C4DFF]/50 text-[#F5B71A] flex items-center justify-center mb-5">
            {step === 'passcode' || step === 'setup' ? (
              <KeyRound className="w-6 h-6" />
            ) : (
              <RoleIcon className="w-6 h-6" />
            )}
          </div>

          <h1 className="text-2xl font-extrabold text-white">
            {step === 'setup'
              ? 'Set Admin Passcode'
              : step === 'passcode'
                ? 'Enter Admin Passcode'
                : step === 'forgot'
                  ? 'Passcode Recovery'
                  : info.title}
          </h1>
          <p className="text-sm text-[#B6ADD4] mt-2 leading-relaxed">
            {step === 'setup'
              ? 'Create an admin passcode (8+ characters) to finish securing your portal.'
              : step === 'passcode'
                ? 'Enter your passcode to continue.'
                : step === 'forgot'
                  ? 'Enter your recovery email to request a reset.'
                  : info.subtitle}
          </p>

          {/* Sign In / Sign Up toggle ONLY for non-Admin portals */}
          {role !== 'admin' && step === 'google' && (
            <div className="mt-6 flex items-center gap-1 p-1 bg-[#0D0620] border border-[#2F1D63] rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setSignupAttempted(false);
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors ${
                  mode === 'signin'
                    ? 'bg-[#5E2FD6] text-white'
                    : 'text-[#B6ADD4] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setSignupAttempted(false);
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors ${
                  mode === 'signup'
                    ? 'bg-[#F5B71A] text-[#1D0B44]'
                    : 'text-[#B6ADD4] hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {error && (
            <div className="mt-5 p-3.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FECACA] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mt-5 p-3.5 rounded-xl bg-[#2DD487]/15 border border-[#2DD487]/40 text-xs text-[#86EFAC] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {step === 'google' && (
            <div className="mt-6 space-y-4">
              {isSignUpMode && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                      Full Name <span className="text-[#EF4444]">*</span>
                    </label>
                    <input
                      required
                      aria-required="true"
                      value={signupName}
                      onChange={(e) => {
                        setSignupName(e.target.value);
                        if (signupAttempted && error) setError(null);
                      }}
                      maxLength={120}
                      placeholder="Your full name"
                      className={`w-full px-3.5 py-2.5 text-sm bg-[#0D0620] border rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A] ${
                        signupAttempted && !signupName.trim()
                          ? 'border-[#EF4444]/80'
                          : 'border-[#2F1D63]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                      Phone Number <span className="text-[#EF4444]">*</span>
                    </label>
                    <input
                      required
                      aria-required="true"
                      value={signupPhone}
                      onChange={(e) => {
                        setSignupPhone(e.target.value);
                        if (signupAttempted && error) setError(null);
                      }}
                      maxLength={40}
                      placeholder="+234 800 000 0000"
                      className={`w-full px-3.5 py-2.5 text-sm bg-[#0D0620] border rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A] ${
                        signupAttempted && !signupPhone.trim()
                          ? 'border-[#EF4444]/80'
                          : 'border-[#2F1D63]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                      {noteFieldLabel} <span className="text-[#EF4444]">*</span>
                    </label>
                    <input
                      required
                      aria-required="true"
                      value={signupNote}
                      onChange={(e) => {
                        setSignupNote(e.target.value);
                        if (signupAttempted && error) setError(null);
                      }}
                      maxLength={120}
                      placeholder={
                        role === 'student'
                          ? 'e.g. Primary 4'
                          : role === 'parent'
                            ? 'e.g. Ada & David'
                            : 'e.g. Primary 3 / Mathematics'
                      }
                      className={`w-full px-3.5 py-2.5 text-sm bg-[#0D0620] border rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A] ${
                        signupAttempted && !signupNote.trim()
                          ? 'border-[#EF4444]/80'
                          : 'border-[#2F1D63]'
                      }`}
                    />
                  </div>
                  {role === 'student' && (
                    <div>
                      <label
                        htmlFor="student-signup-guardian-name"
                        className="block text-xs font-semibold text-[#E5E0F7] mb-1"
                      >
                        Guardian Name <span className="text-[#EF4444]">*</span>
                      </label>
                      <input
                        id="student-signup-guardian-name"
                        required
                        aria-required="true"
                        aria-invalid={signupAttempted && !signupGuardianName.trim()}
                        aria-describedby={
                          signupAttempted && !signupGuardianName.trim()
                            ? 'student-signup-guardian-error'
                            : undefined
                        }
                        value={signupGuardianName}
                        onChange={(e) => {
                          setSignupGuardianName(e.target.value);
                          if (signupAttempted && error) setError(null);
                        }}
                        maxLength={120}
                        placeholder="Parent or guardian's full name"
                        className={`w-full px-3.5 py-2.5 text-sm bg-[#0D0620] border rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A] ${
                          signupAttempted && !signupGuardianName.trim()
                            ? 'border-[#EF4444]/80'
                            : 'border-[#2F1D63]'
                        }`}
                      />
                      {signupAttempted && !signupGuardianName.trim() && (
                        <p
                          id="student-signup-guardian-error"
                          role="alert"
                          className="mt-1 text-[11px] text-[#FCA5A5]"
                        >
                          Please enter a parent or guardian’s full name.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                aria-disabled={loading || signupBlocked}
                onClick={handleGoogleAuth}
                className={`w-full py-3 px-5 rounded-full bg-white text-[#1D0B44] font-bold text-sm inline-flex items-center justify-center gap-3 transition-colors shadow-lg ${
                  signupBlocked
                    ? 'opacity-55 cursor-not-allowed'
                    : 'hover:bg-[#EDE9FE] disabled:opacity-60'
                }`}
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                )}
                {loading
                  ? 'Connecting...'
                  : role === 'admin'
                    ? 'Continue with Google'
                    : mode === 'signup'
                      ? 'Sign Up with Google'
                      : 'Sign In with Google'}
              </button>

              {role !== 'admin' && (
                <p className="text-xs text-[#8E82B8] text-center leading-relaxed">
                  New accounts require school approval before access.
                </p>
              )}
            </div>
          )}

          {step === 'setup' && (
            <form onSubmit={handleSetupPasscode} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                  New Admin Passcode
                </label>
                <input
                  required
                  minLength={8}
                  maxLength={64}
                  type="password"
                  value={newPasscode}
                  onChange={(e) => setNewPasscode(e.target.value)}
                  placeholder="Minimum 8 characters"
                  autoFocus
                  className="w-full px-4 py-2.5 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                  Confirm Passcode
                </label>
                <input
                  required
                  minLength={8}
                  maxLength={64}
                  type="password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Re-enter passcode"
                  className="w-full px-4 py-2.5 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#2F1D63] bg-[#0D0620] text-[#F5B71A] accent-[#F5B71A] focus:ring-[#F5B71A]"
                />
                <span className="text-xs leading-relaxed text-[#E5E0F7]">
                  <span className="font-semibold text-white">Remember this device for 30 days</span>
                  <span className="block text-[11px] text-[#9D93BF]">
                    Only use on a private device. Automatically clears on sign-out or passcode change.
                  </span>
                </span>
              </label>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-full bg-[#F5B71A] text-[#1D0B44] hover:bg-[#F8C42F] font-bold text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Saving...' : 'Save Passcode & Continue'}
              </button>
            </form>
          )}

          {step === 'passcode' && (
            <form onSubmit={handleVerifyPasscode} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                  Admin Passcode
                </label>
                <input
                  required
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter your passcode"
                  autoFocus
                  className="w-full px-4 py-2.5 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#2F1D63] bg-[#0D0620] text-[#F5B71A] accent-[#F5B71A] focus:ring-[#F5B71A]"
                />
                <span className="text-xs leading-relaxed text-[#E5E0F7]">
                  <span className="font-semibold text-white">Remember this device for 30 days</span>
                  <span className="block text-[11px] text-[#9D93BF]">
                    Only use on a private device. Automatically clears on sign-out or passcode change.
                  </span>
                </span>
              </label>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-full bg-[#F5B71A] text-[#1D0B44] hover:bg-[#F8C42F] font-bold text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Checking...' : 'Unlock Admin Portal'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('forgot');
                    setError(null);
                  }}
                  className="text-[#F5B71A] hover:underline"
                >
                  Forgot Passcode?
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest('/api/session/logout', { method: 'POST' }).catch(() => {});
                    await signOut(auth);
                    setStep('google');
                    setError(null);
                  }}
                  className="text-[#B6ADD4] hover:text-white"
                >
                  Use another account
                </button>
              </div>
            </form>
          )}

          {step === 'forgot' && (
            <form onSubmit={handleForgotPasscode} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">
                  Recovery Email Address
                </label>
                <input
                  required
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="admin@email.com"
                  className="w-full px-4 py-2.5 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white focus:border-[#F5B71A]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-full bg-[#5E2FD6] text-white hover:bg-[#7C4DFF] font-bold text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Sending...' : 'Request Recovery'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('passcode');
                  setError(null);
                  setInfoMsg(null);
                }}
                className="w-full text-xs text-[#B6ADD4] hover:text-white py-1"
              >
                Back to Passcode
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
