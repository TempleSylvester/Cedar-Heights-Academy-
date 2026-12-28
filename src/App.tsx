import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { StudentPortal } from './pages/StudentPortal';
import { StaffPortal } from './pages/StaffPortal';
import { ParentPortal } from './pages/ParentPortal';
import { AdminPortal } from './pages/AdminPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SchoolCrest } from './components/SchoolCrest';
import { auth, db, testConnection } from './lib/firebase';
import { apiRequest } from './lib/api';
import type { UserAccount, UserRole } from './types/school';

interface SessionStatus {
  active: boolean;
  uid?: string;
  email?: string;
  role?: UserRole;
  adminUnlocked?: boolean;
  passcodeSetupRequired?: boolean;
  expiresAt?: string;
}

type ViewState =
  | { kind: 'landing' }
  | { kind: 'login'; role: UserRole; passcodeOnly?: boolean; initialAdminStep?: 'passcode' | 'setup' }
  | { kind: 'portal' };

function AppContent() {
  const [view, setView] = useState<ViewState>({ kind: 'landing' });
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [userDoc, setUserDoc] = useState<UserAccount | null>(null);
  const [booting, setBooting] = useState(true);

  async function refreshSession(): Promise<SessionStatus> {
    try {
      const s = await apiRequest<SessionStatus>('/api/session/check');
      setSession(s);
      return s;
    } catch {
      const empty = { active: false };
      setSession(empty);
      return empty;
    }
  }

  useEffect(() => {
    testConnection().catch(() => {});

    const unsub = onAuthStateChanged(auth, async (u) => {
      setFbUser(u);
      const s = await refreshSession();

      // Auto-logout if 30-day cookie expired
      if (u && !s.active) {
        setUserDoc(null);
        setBooting(false);
        return;
      }

      if (u && s.active && s.role) {
        if (s.role === 'admin' && !s.adminUnlocked) {
          setView({
            kind: 'login',
            role: 'admin',
            passcodeOnly: true,
            initialAdminStep: s.passcodeSetupRequired ? 'setup' : 'passcode',
          });
        } else {
          setView({ kind: 'portal' });
        }
      }
      setBooting(false);
    });

    return unsub;
  }, []);

  // Real-time subscription to own /users/{uid} approval status for Student / Teacher / Parent
  useEffect(() => {
    if (!fbUser || !session?.active || session.role === 'admin') {
      setUserDoc(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'users', fbUser.uid),
      (snap) => {
        if (snap.exists()) {
          setUserDoc(snap.data() as UserAccount);
        } else {
          setUserDoc(null);
        }
      },
      (err) => {
        console.error('Unable to read account status:', err.message);
      },
    );
    return unsub;
  }, [fbUser, session?.active, session?.role]);

  async function handleLogout() {
    await apiRequest('/api/session/logout', { method: 'POST' }).catch(() => {});
    await signOut(auth).catch(() => {});
    setSession({ active: false });
    setUserDoc(null);
    setView({ kind: 'landing' });
  }

  function handleOpenLogin(requestedRole: UserRole) {
    // Strict role isolation: if already signed in to a DIFFERENT portal, do NOT switch portals!
    if (fbUser && session?.active && session.role) {
      if (session.role === requestedRole) {
        if (requestedRole === 'admin' && !session.adminUnlocked) {
          setView({
            kind: 'login',
            role: 'admin',
            passcodeOnly: true,
            initialAdminStep: session.passcodeSetupRequired ? 'setup' : 'passcode',
          });
        } else {
          setView({ kind: 'portal' });
        }
      } else {
        // Take them strictly back to their own assigned portal login/dashboard
        setView({ kind: 'portal' });
      }
      window.scrollTo({ top: 0 });
      return;
    }

    setView({ kind: 'login', role: requestedRole });
    window.scrollTo({ top: 0 });
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#0D0620] flex flex-col items-center justify-center gap-3 text-sm text-[#B6ADD4]">
        <SchoolCrest light size={36} />
        <span>Loading Cedar Heights Academy...</span>
      </div>
    );
  }

  if (view.kind === 'login') {
    return (
      <LoginPage
        role={view.role}
        adminPasscodeOnly={view.passcodeOnly}
        initialAdminStep={view.initialAdminStep}
        onBackHome={() => setView({ kind: 'landing' })}
        onAuthComplete={async (completedRole) => {
          const s = await refreshSession();
          if (completedRole === 'admin' && !s.adminUnlocked) {
            setView({
              kind: 'login',
              role: 'admin',
              passcodeOnly: true,
              initialAdminStep: s.passcodeSetupRequired ? 'setup' : 'passcode',
            });
          } else {
            setView({ kind: 'portal' });
          }
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  if (view.kind === 'portal' && fbUser && session?.active && session.role) {
    // Admin requires Layer 2 passcode unlock
    if (session.role === 'admin') {
      if (!session.adminUnlocked) {
        return (
          <LoginPage
            role="admin"
            adminPasscodeOnly
            initialAdminStep={session.passcodeSetupRequired ? 'setup' : 'passcode'}
            onBackHome={() => setView({ kind: 'landing' })}
            onAuthComplete={async () => {
              await refreshSession();
              setView({ kind: 'portal' });
            }}
          />
        );
      }
      return (
        <AdminPortal
          fbUser={fbUser}
          onLogout={handleLogout}
          onBackHome={() => setView({ kind: 'landing' })}
        />
      );
    }

    // Non-admin approval gate (live Firestore update!)
    if (!userDoc || userDoc.approvalStatus !== 'approved') {
      const declined = userDoc?.approvalStatus === 'declined' || userDoc?.approvalStatus === 'suspended';
      return (
        <div className="min-h-screen bg-[#0D0620] text-[#F5F2FF] flex items-center justify-center p-5">
          <div className="max-w-md w-full bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-8 text-center shadow-2xl space-y-4">
            <div
              className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
                declined
                  ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                  : 'bg-[#F5B71A]/15 text-[#F5B71A]'
              }`}
            >
              {declined ? <ShieldAlert className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
            </div>
            <h1 className="text-2xl font-extrabold text-white">
              {declined ? 'Account Not Active' : 'Waiting for School Approval'}
            </h1>
            <p className="text-sm text-[#B6ADD4] leading-relaxed">
              {declined
                ? 'Your account access has been paused or declined. Please contact the school administrator for assistance.'
                : `Thank you for signing up, ${userDoc?.fullName || fbUser.displayName || 'friend'}. Your ${session.role === 'teacher' ? 'Staff' : session.role} account is waiting for the school administrator to approve it. This page will open automatically once approved.`}
            </p>
            <div className="bg-[#0D0620] border border-[#2F1D63] rounded-xl px-4 py-3 text-center">
              <p className="text-sm font-bold text-white truncate">
                {userDoc?.fullName?.trim() || fbUser.displayName || 'Account'}
              </p>
              <p className="text-xs font-normal text-[#9D93BF] truncate mt-0.5">
                {fbUser.email}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setView({ kind: 'landing' })}
                className="px-5 py-2 rounded-full bg-[#271556] text-white text-xs font-bold hover:bg-[#5E2FD6] transition-colors"
              >
                Home Page
              </button>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#EF4444]/20 text-[#FECACA] text-xs font-bold hover:bg-[#EF4444]/35 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (userDoc.role === 'student') {
      return (
        <StudentPortal
          fbUser={fbUser}
          userAccount={userDoc}
          onLogout={handleLogout}
          onBackHome={() => setView({ kind: 'landing' })}
        />
      );
    }

    if (userDoc.role === 'teacher') {
      return (
        <StaffPortal
          fbUser={fbUser}
          userAccount={userDoc}
          onLogout={handleLogout}
          onBackHome={() => setView({ kind: 'landing' })}
        />
      );
    }

    return (
      <ParentPortal
        fbUser={fbUser}
        userAccount={userDoc}
        onLogout={handleLogout}
        onBackHome={() => setView({ kind: 'landing' })}
      />
    );
  }

  return <LandingPage onOpenLogin={handleOpenLogin} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
