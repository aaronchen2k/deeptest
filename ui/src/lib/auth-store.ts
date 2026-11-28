'use client';
import {create} from 'zustand';
import {describeApiError, getCurrentUser, login as loginRequest, type UserView} from './api';
import {clearAuthToken, readAuthToken, writeAuthToken} from './token-storage';

type AuthStatus = 'idle' | 'checking' | 'authenticated' | 'anonymous';

type AuthState = {
  token: string | null;
  user: UserView | null;
  status: AuthStatus;
  error: string | null;
  hydrate(): Promise<void>;
  login(identifier: string, password: string): Promise<void>;
  logout(): void;
};

let hydration: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  user: null,
  status: 'idle',
  error: null,

  hydrate: () => {
    const status = get().status;
    if (status === 'authenticated' || status === 'checking') return Promise.resolve();
    if (hydration) return hydration;

    hydration = (async () => {
      const token = readAuthToken();
      if (!token) {
        set({token: null, user: null, status: 'anonymous', error: null});
        return;
      }
      set({token, status: 'checking', error: null});
      try {
        const user = await getCurrentUser();
        set({user, status: 'authenticated', error: null});
      } catch (error) {
        clearAuthToken();
        set({
          token: null,
          user: null,
          status: 'anonymous',
          error: describeApiError(error).message,
        });
      } finally {
        hydration = null;
      }
    })();

    return hydration;
  },

  login: async (identifier: string, password: string) => {
    set({error: null});
    try {
      const result = await loginRequest(identifier, password);
      writeAuthToken(result.accessToken);
      set({token: result.accessToken, user: result.user, status: 'authenticated', error: null});
    } catch (error) {
      set({error: describeApiError(error).message});
      throw error;
    }
  },

  logout: () => {
    clearAuthToken();
    set({token: null, user: null, status: 'anonymous', error: null});
  },
}));
