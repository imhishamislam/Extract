import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from '../lib/firebase';

export interface MemberProfile {
  uid: string;
  displayName: string;
  email: string;
}

interface AuthContextValue {
  user: User | null;
  profile: MemberProfile | null;
  loading: boolean;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function ensureUserProfileDocument(user: User, fallbackName?: string): Promise<MemberProfile> {
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  const cleanName = (fallbackName || user.displayName || user.email?.split('@')[0] || 'Member')
    .trim()
    .slice(0, 100);
  const cleanEmail = (user.email || 'member@inkextract.app').trim().slice(0, 254);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: cleanName,
        email: cleanEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { uid: user.uid, displayName: cleanName, email: cleanEmail };
    }
    const existing = snap.data();
    const currentName = typeof existing.displayName === 'string' ? existing.displayName : cleanName;
    if (fallbackName && fallbackName.trim() && fallbackName.trim() !== currentName) {
      await updateDoc(userRef, {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
      return { uid: user.uid, displayName: cleanName, email: cleanEmail };
    }
    return {
      uid: user.uid,
      displayName: currentName,
      email: typeof existing.email === 'string' ? existing.email : cleanEmail,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Enable it there or use Continue with Google below.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please verify your credentials and try again.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Console → Authentication → Settings → Authorized domains.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const synced = await ensureUserProfileDocument(firebaseUser);
          setProfile(synced);
        } catch {
          setProfile({
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Member',
            email: firebaseUser.email || '',
          });
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const signUpWithEmail = async (name: string, email: string, password: string) => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      throw new Error('Please enter your full name (at least 2 characters).');
    }
    const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
    await updateProfile(cred.user, { displayName: trimmedName });
    const synced = await ensureUserProfileDocument(cred.user, trimmedName);
    setProfile(synced);
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const synced = await ensureUserProfileDocument(cred.user);
    setProfile(synced);
  };

  const signInWithGoogle = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    const synced = await ensureUserProfileDocument(cred.user);
    setProfile(synced);
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        signUpWithEmail,
        signInWithEmail,
        signInWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
