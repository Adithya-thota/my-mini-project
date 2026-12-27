
import { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, getIdTokenResult } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';

import { auth, db, firebaseConfigured } from '../firebase/client';

import {
  loginAccount,
  logoutAccount,
  registerAccount
} from '../services/authService';

const Context = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    if (!firebaseConfigured) {
      setLoading(false);
      return undefined;
    }

    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async current => {
      if (!current) {
        if (active) {
          setUser(null);
          setAuthError('');
          setLoading(false);
        }
        return;
      }

      if (active) {
        setLoading(true);
        setAuthError('');
      }

      try {
        const token = await getIdTokenResult(current, true);

        const snapshot = await getDoc(
          doc(db, 'users', current.uid)
        );

        if (!active || auth.currentUser?.uid !== current.uid) return;

        if (!snapshot.exists()) {
          throw new Error(
            'Your account profile is missing. Contact your administrator.'
          );
        }

        const profile = {
          uid: current.uid,
          ...snapshot.data()
        };

        const adminAuthorized = token.claims.admin === true;

        if ((profile.role === 'admin') !== adminAuthorized) {
          throw new Error(
            'Your profile and Firebase admin claim do not match.'
          );
        }

        setUser({
          ...profile,
          adminAuthorized
        });

        setLoading(false);

      } catch (error) {
        if (!active || auth.currentUser?.uid !== current.uid) return;

        if (import.meta.env.DEV) {
          console.error(
            '[AssignTrack] Authentication profile check failed',
            {
              code: error?.code,
              message: error?.message
            }
          );
        }

        setUser(null);
        setAuthError(
          error?.message ||
          'Could not verify your account. Please sign in again.'
        );
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refreshUser = async () => {
    const current = auth?.currentUser;

    if (!current) {
      setUser(null);
      return null;
    }

    setLoading(true);
    setAuthError('');

    try {
      const token = await getIdTokenResult(current, true);

      const snapshot = await getDoc(
        doc(db, 'users', current.uid)
      );

      if (!snapshot.exists()) {
        throw new Error(
          'Your user profile could not be found.'
        );
      }

      const profile = {
        uid: current.uid,
        ...snapshot.data()
      };

      const adminAuthorized = token.claims.admin === true;

      if ((profile.role === 'admin') !== adminAuthorized) {
        throw new Error(
          'Your profile and Firebase admin claim do not match.'
        );
      }

      const refreshed = {
        ...profile,
        adminAuthorized
      };

      setUser(refreshed);

      return refreshed;

    } catch (error) {
      setAuthError(
        error?.message ||
        'Could not refresh your account.'
      );

      throw error;

    } finally {
      setLoading(false);
    }
  };

  const value = {
    user,
    loading,
    authError,
    configured: firebaseConfigured,

    login: async (email, password) => {
      setAuthError('');
      return loginAccount(email, password);
    },

    register: async (values, role) => {
      setAuthError('');

      const account = await registerAccount(values, role);
      setUser(account);

      return account;
    },

    refreshUser,

    logout: async () => {
      await logoutAccount();

      setAuthError('');
      setUser(null);
    }
  };

  return (
    <Context.Provider value={value}>
      {children}
    </Context.Provider>
  );
}

export const useAuth = () => useContext(Context);
