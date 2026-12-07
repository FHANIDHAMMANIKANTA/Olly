import React from 'react';
import { Link } from 'react-router-dom';
import {
  HelpCircle,
  Hash,
  MessageSquare,
  Bell,
  MessageSquareReply,
  Shield,
  Video,
  Users,
} from 'lucide-react';
import { Card } from '@/components/ui/Primitives';

export function HelpPage() {
  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <HelpCircle className="h-6 w-6 text-brand-500" /> Help &amp; Team Guide
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Everything your team needs to use OllySpace Workspace and Admin Console effectively.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <Hash className="h-4 w-4 text-brand-500" /> Channels vs Direct Messages
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Use <strong>Channels</strong> (like <code>#general</code> or <code>#daily-updates</code>) for team-wide topics. Use <strong>Direct Messages</strong> (<code>+</code> button) for 1-on-1 private chats or small group conversations.
          </p>
          <Link to="/app/channels" className="text-xs text-brand-600 hover:underline inline-block">
            Open Channels →
          </Link>
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <Bell className="h-4 w-4 text-brand-500" /> How Activity Works
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            <strong>Activity</strong> collects every <code>@mention</code>, DM notification, thread reply, task assignment, workflow alert, and meeting reminder in real time, plus your Saved items and Drafts.
          </p>
          <Link to="/app/activity" className="text-xs text-brand-600 hover:underline inline-block">
            Open Activity →
          </Link>
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <MessageSquareReply className="h-4 w-4 text-brand-500" /> How Threads Work
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Hover any message and click <strong>Reply in thread</strong> to keep side discussions organized under the original message. You can follow/unfollow threads and mark discussions Resolved.
          </p>
          <Link to="/app/threads" className="text-xs text-brand-600 hover:underline inline-block">
            Open Threads →
          </Link>
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <Users className="h-4 w-4 text-brand-500" /> User Groups (@mentions)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            User Groups create shortcuts like <code>@developers</code> so one mention notifies everyone in that group. Click any group in the left sidebar to check/uncheck members or start a Group Chat.
          </p>
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <Video className="h-4 w-4 text-brand-500" /> Huddles &amp; Screen Sharing
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Click <strong>Huddle</strong> inside any channel or DM (or visit Huddles &amp; Meetings) to start real-time peer-to-peer WebRTC audio, video, and screen sharing.
          </p>
          <Link to="/app/huddles" className="text-xs text-brand-600 hover:underline inline-block">
            Open Huddles →
          </Link>
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="font-semibold flex items-center gap-2 text-sm">
            <Shield className="h-4 w-4 text-amber-500" /> Separate Admin Console
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Workspace Owners &amp; Admins have access to <code>/admin</code> to add members, manage roles/RBAC, enforce security policies, view audit logs, export workspace data, and review analytics.
          </p>
          <Link to="/admin" className="text-xs text-brand-600 hover:underline inline-block">
            Open Admin Console →
          </Link>
        </Card>
      </div>

      <Card className="p-5 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between flex-wrap gap-3">
        <span>Need to contact support or report an issue?</span>
        <Link to="/contact" className="text-brand-600 font-semibold hover:underline inline-flex items-center gap-1">
          <MessageSquare className="h-3.5 w-3.5" /> Open Support Form
        </Link>
      </Card>
    </div>
  );
}
