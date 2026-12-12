import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuthenticator } from '@aws-amplify/ui-react';
import { api, ApiError } from './api';
import type { Me } from './types';

export interface Session {
  status: 'configuring' | 'authenticated' | 'unauthenticated';
  email: string | null;
  signOut: () => void;
  me: Me | null;
  meError: ApiError | null;
}

let fixedSession: Omit<Session, 'me' | 'meError'> | null = null;
/** Mock mode only: pin a fake signed-in session. */
export function setFixedSession(s: Omit<Session, 'me' | 'meError'>) { fixedSession = s; }

const Ctx = createContext<Session | null>(null);

function useAmplifyBase(): Omit<Session, 'me' | 'meError'> {
  const { authStatus, user, signOut } = useAuthenticator((c) => [c.authStatus, c.user]);
  const email = user?.signInDetails?.loginId ?? user?.username ?? null;
  return { status: authStatus, email, signOut };
}

function useFixedBase(): Omit<Session, 'me' | 'meError'> {
  return fixedSession!;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  // The choice is made once at module load and never changes, so hook order is stable.
  const base = (fixedSession ? useFixedBase : useAmplifyBase)();
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (base.status !== 'authenticated') { setMe(null); return; }
    let live = true;
    api.me().then((m) => live && setMe(m)).catch((e) => live && setMeError(e as ApiError));
    return () => { live = false; };
  }, [base.status, base.email]);

  return <Ctx.Provider value={{ ...base, me, meError }}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

/** Like useSession but returns null outside the provider (used by leaf widgets like the map). */
export function useOptionalSession(): Session | null {
  return useContext(Ctx);
}
