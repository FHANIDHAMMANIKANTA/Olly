import { create } from 'zustand';
import { apiRequest, setAccessToken, setActiveWorkspaceId, getActiveWorkspaceId } from '@/lib/api';
import { connectSocket, disconnectSocket } from '@/lib/socket';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  phone?: string | null;
  location?: string | null;
  timezone: string;
  aboutMe?: string | null;
  emailVerified: boolean;
  mfaEnabled: boolean;
  isSystemAdmin: boolean;
  presence?: { status: string; lastSeenAt: string } | null;
  statuses?: Array<{ id: string; text: string; emoji?: string | null }>;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  description?: string | null;
  role: string;
  permissions?: string[];
  securityPolicyJson?: string;
}

type ThemeMode = 'light' | 'dark' | 'system';

interface AuthState {
  user: UserProfile | null;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  isLoading: boolean;
  isInitialized: boolean;
  theme: ThemeMode;
  compactMode: boolean;
  setTheme: (theme: ThemeMode) => void;
  setCompactMode: (compact: boolean) => void;
  setSession: (user: UserProfile, workspaces: WorkspaceSummary[], accessToken: string) => void;
  selectWorkspace: (workspaceId: string) => void;
  loadMe: () => Promise<void>;
  logout: () => Promise<void>;
}

function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
  localStorage.setItem('olly_theme', theme);
}

const initialTheme = (localStorage.getItem('olly_theme') as ThemeMode) || 'light';
if (typeof document !== 'undefined') {
  applyTheme(initialTheme);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  workspaces: [],
  activeWorkspaceId: getActiveWorkspaceId(),
  isLoading: false,
  isInitialized: false,
  theme: initialTheme,
  compactMode: localStorage.getItem('olly_compact') === 'true',

  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },

  setCompactMode: (compactMode) => {
    localStorage.setItem('olly_compact', String(compactMode));
    set({ compactMode });
  },

  setSession: (user, workspaces, accessToken) => {
    setAccessToken(accessToken);
    const currentWs = get().activeWorkspaceId;
    const chosenWs =
      workspaces.find((w) => w.id === currentWs)?.id || workspaces[0]?.id || null;
    setActiveWorkspaceId(chosenWs);
    set({ user, workspaces, activeWorkspaceId: chosenWs, isInitialized: true });
    connectSocket();
  },

  selectWorkspace: (workspaceId) => {
    setActiveWorkspaceId(workspaceId);
    set({ activeWorkspaceId: workspaceId });
  },

  loadMe: async () => {
    set({ isLoading: true });
    try {
      const data = await apiRequest<{ user: UserProfile; workspaces: WorkspaceSummary[] }>(
        '/auth/me',
        { workspaceId: null }
      );
      const currentWs = get().activeWorkspaceId;
      const chosenWs =
        data.workspaces.find((w) => w.id === currentWs)?.id ||
        data.workspaces[0]?.id ||
        null;
      setActiveWorkspaceId(chosenWs);
      set({
        user: data.user,
        workspaces: data.workspaces,
        activeWorkspaceId: chosenWs,
        isLoading: false,
        isInitialized: true,
      });
      connectSocket();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setAccessToken(null);
        set({ user: null, workspaces: [], isLoading: false, isInitialized: true });
      } else {
        set({ isLoading: false, isInitialized: true });
      }
    }
  },

  logout: async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST', workspaceId: null });
    } catch {
      // ignore network error during logout
    }
    disconnectSocket();
    setAccessToken(null);
    setActiveWorkspaceId(null);
    set({ user: null, workspaces: [], activeWorkspaceId: null });
  },
}));
