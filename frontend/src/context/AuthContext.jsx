import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { getOwnProfile, updateOwnDisplayName } from '../services/profileService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const authEventReceivedRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      authEventReceivedRef.current = true;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      setInitializing(false);
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted || authEventReceivedRef.current) return;
        setSession(data?.session ?? null);
        setUser(data?.session?.user ?? null);
        setInitializing(false);
      })
      .catch(() => {
        if (!mounted || authEventReceivedRef.current) return;
        setSession(null);
        setUser(null);
        setInitializing(false);
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setProfile(null);
      return undefined;
    }

    getOwnProfile(user.id)
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch(() => {
        if (active) setProfile(null);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  async function signIn(email, password) {
    return supabase.auth.signInWithPassword({ email, password });
  }

  async function signUp({ email, password, displayName }) {
    return supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: `${window.location.origin}/auth/confirm`,
      },
    });
  }

  async function signOut() {
    const result = await supabase.auth.signOut();
    if (!result.error) {
      setSession(null);
      setUser(null);
      setProfile(null);
    }
    return result;
  }

  async function updateDisplayName(nextName) {
    if (!user?.id) throw new Error('Authentication required.');
    const updated = await updateOwnDisplayName(user.id, nextName);
    setProfile(updated);
    return updated;
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        initializing,
        signIn,
        signUp,
        signOut,
        updateDisplayName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
