// src/store/useAuthStore.js
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

let logoutInProgress = false;

export const useAuthStore = create(
  persist(
    (set) => ({
      user: null,
      token: null,
      role: null,
      isAuthenticated: false,

      // Set user session after login or registration
      setAuth: ({ user, token }) => {
        // Complete wipe of all storage to ensure zero leftover data from previous user
        localStorage.clear();
        sessionStorage.clear();
        
        localStorage.setItem('token', token);
        set({
          user,
          token,
          role: user?.role || 'user',
          isAuthenticated: true,
        });
      },

      // Update cached user or wallet details dynamically
      updateUser: (userData) =>
        set((state) => ({
          user: state.user ? { ...state.user, ...userData } : null,
        })),

      // Logout and force window reload to wipe React component memory
      logout: async () => {
        if (logoutInProgress) return;
        logoutInProgress = true;
        const token = useAuthStore.getState().token || localStorage.getItem('token');
        const apiUrl = import.meta.env.VITE_API_URL || 'https://monexafx.com/api';
        const revoke = token ? Promise.resolve().then(() => fetch(`${apiUrl.replace(/\/$/, '')}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          keepalive: true,
          signal: AbortSignal.timeout(4000),
        })).then((response) => {
          if (!response.ok && response.status !== 401) throw new Error(`Logout returned HTTP ${response.status}`);
        }) : Promise.resolve();
        localStorage.clear();
        sessionStorage.clear();
        useAuthStore.persist.clearStorage();

        set({
          user: null,
          token: null,
          role: null,
          isAuthenticated: false,
        });

        try {
          await revoke;
          window.location.replace('/login?expired=true');
        } catch (error) {
          console.error('Could not revoke the server session:', error);
          window.location.replace('/login?expired=true&revokeFailed=true');
        }
      },
    }),
    {
      name: 'monexafx-auth-storage',
    }
  )
);