import { create } from 'zustand';
import { apiRequest, setAccessToken, setActiveWorkspaceId, getActiveWorkspaceId } from '@/lib/api';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { applyOllyTheme, type ThemeMode } from '@/lib/theme';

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

interface AuthState {
  user: UserProfile | null;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  isLoading: boolean;
  isInitialized: boolean;
  theme: ThemeMode;
  colorTheme: string;
  customColorHex: string;
  compactMode: boolean;
  setTheme: (theme: ThemeMode) => void;
  setColorTheme: (colorTheme: string) => void;
  setCustomColorHex: (hex: string) => void;
  setCompactMode: (compact: boolean) => void;
  setSession: (user: UserProfile, workspaces: WorkspaceSummary[], accessToken: string) => void;
  selectWorkspace: (workspaceId: string) => void;
  loadMe: () => Promise<void>;
  logout: () => Promise<void>;
}

const initialTheme = (localStorage.getItem('olly_theme') as ThemeMode) || 'light';
const initialColorTheme = localStorage.getItem('olly_color_theme') || 'indigo-aurora';
const initialCustomHex = localStorage.getItem('olly_custom_hex') || '#4f46e5';

if (typeof document !== 'undefined') {
  applyOllyTheme(initialTheme, initialColorTheme, initialCustomHex);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const state = useAuthStore.getState();
    if (state.theme === 'system') {
      applyOllyTheme('system', state.colorTheme, state.customColorHex);
    }
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  workspaces: [],
  activeWorkspaceId: getActiveWorkspaceId(),
  isLoading: false,
  isInitialized: false,
  theme: initialTheme,
  colorTheme: initialColorTheme,
  customColorHex: initialCustomHex,
  compactMode: localStorage.getItem('olly_compact') === 'true',

  setTheme: (theme) => {
    const { colorTheme, customColorHex } = get();
    applyOllyTheme(theme, colorTheme, customColorHex);
    set({ theme });
  },

  setColorTheme: (colorTheme) => {
    const { theme, customColorHex } = get();
    applyOllyTheme(theme, colorTheme, customColorHex);
    set({ colorTheme });
  },

  setCustomColorHex: (customColorHex) => {
    const { theme } = get();
    applyOllyTheme(theme, 'custom', customColorHex);
    set({ colorTheme: 'custom', customColorHex });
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
