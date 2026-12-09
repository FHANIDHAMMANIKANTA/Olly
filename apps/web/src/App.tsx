import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Primitives';
import { APP_BASE_PATH } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { LandingPage } from '@/pages/LandingPage';
import {
  AboutPage,
  ContactPage,
  FeaturesPage,
  LegalPage,
  PricingPage,
} from '@/pages/PublicSubPages';
import {
  ForgotPasswordPage,
  LoginPage,
  OAuthCallbackPage,
  RegisterPage,
  VerifyEmailPage,
} from '@/pages/AuthPages';
import { AppShell } from '@/components/AppShell';
import { HomePage } from '@/pages/app/HomePage';
import { ChannelPage } from '@/pages/app/ChannelPage';
import { DirectMessagePage } from '@/pages/app/DirectMessagePage';
import { ActivityPage, ThreadsPage } from '@/pages/app/ActivityAndThreadsPages';
import { FilesPage, SearchPage } from '@/pages/app/FilesAndSearchPages';
import { CanvasesPage, HuddlesPage } from '@/pages/app/HuddlesAndCanvasesPages';
import { TasksPage } from '@/pages/app/TasksAndCalendarPages';
import {
  AnalyticsPage,
  IntegrationsPage,
  WorkflowsPage,
} from '@/pages/app/WorkflowsIntegrationsAnalyticsPages';
import { ProfilePage, SettingsPage } from '@/pages/app/ProfileAndSettingsPages';
import { HelpPage } from '@/pages/app/HelpPage';
import {
  AdminAuditLogsPage,
  AdminBillingPage,
  AdminChannelsPage,
  AdminLayout,
  AdminMembersPage,
  AdminOverviewPage,
  AdminRolesPage,
  AdminSecurityPage,
  AdminWorkspacePage,
} from '@/pages/admin/AdminPages';

const queryClient = new QueryClient();

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isInitialized, isLoading, loadMe } = useAuthStore();
  useEffect(() => {
    if (!isInitialized && !isLoading) {
      void loadMe();
    }
  }, [isInitialized, isLoading, loadMe]);
  if (!isInitialized || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading OllySpace workspace...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { workspaces, activeWorkspaceId } = useAuthStore();
  const active = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  if (active && active.role !== 'owner' && active.role !== 'admin') {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const loadMe = useAuthStore((s) => s.loadMe);

  useEffect(() => {
    if (sessionStorage.getItem('olly_token')) {
      void loadMe();
    }
  }, [loadMe]);

  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/pricing" element={<PricingPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/create-workspace" element={<RegisterPage />} />
      <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/privacy" element={<LegalPage type="privacy" />} />
      <Route path="/terms" element={<LegalPage type="terms" />} />

      {/* Authenticated App Routes */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="channels" element={<ChannelPage />} />
        <Route path="channels/:channelId" element={<ChannelPage />} />
        <Route path="dm" element={<DirectMessagePage />} />
        <Route path="dm/:conversationId" element={<DirectMessagePage />} />
        <Route path="threads" element={<ThreadsPage />} />
        <Route path="files" element={<FilesPage />} />
        <Route path="canvases" element={<CanvasesPage />} />
        <Route path="canvases/:canvasId" element={<CanvasesPage />} />
        <Route path="tasks" element={<TasksPage initialView="kanban" />} />
        <Route path="projects" element={<TasksPage initialView="list" />} />
        <Route path="calendar" element={<TasksPage initialView="calendar" />} />
        <Route path="huddles" element={<HuddlesPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="workflows" element={<WorkflowsPage />} />
        <Route path="integrations" element={<IntegrationsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="help" element={<HelpPage />} />
      </Route>

      {/* Admin Console Routes */}
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          </RequireAuth>
        }
      >
        <Route index element={<AdminOverviewPage />} />
        <Route path="members" element={<AdminMembersPage />} />
        <Route path="workspaces" element={<AdminWorkspacePage />} />
        <Route path="channels" element={<AdminChannelsPage />} />
        <Route path="roles" element={<AdminRolesPage />} />
        <Route path="security" element={<AdminSecurityPage />} />
        <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        <Route path="billing" element={<AdminBillingPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter basename={APP_BASE_PATH || undefined}>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
