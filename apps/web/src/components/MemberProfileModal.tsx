import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Briefcase,
  Check,
  Clock,
  Copy,
  Globe2,
  Layers,
  Mail,
  MapPin,
  MessageSquare,
  Network,
  Send,
  Sparkles,
  User as UserIcon,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { useProfileModalStore } from '@/stores/profileModalStore';
import { Avatar, Badge, Button, useToast } from '@/components/ui/Primitives';

export interface ProfileMemberSummary {
  id: string;
  userId: string;
  department?: string | null;
  role: { name: string };
  user: {
    id: string;
    email: string;
    fullName: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    jobTitle?: string | null;
    department?: string | null;
    location?: string | null;
    timezone?: string | null;
    aboutMe?: string | null;
    presence?: { status: string } | null;
    statuses?: Array<{ id: string; text: string; emoji?: string | null }>;
  };
}

export interface ProfileUserGroupSummary {
  id: string;
  name: string;
  handle: string;
  members: Array<{ userId: string }>;
}

interface DetailedUserProfile {
  id: string;
  email: string | null;
  fullName: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  location?: string | null;
  timezone?: string | null;
  aboutMe?: string | null;
  presence?: { status: string; customText?: string | null; customEmoji?: string | null } | null;
  statuses?: Array<{ id: string; text: string; emoji?: string | null }>;
}

type ProfileTab = 'overview' | 'profile' | 'organization';

const PRESENCE_META: Record<string, { label: string; dotClass: string; pillClass: string }> = {
  active: {
    label: 'Active & available',
    dotClass: 'bg-emerald-500',
    pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  away: {
    label: 'Away from desk',
    dotClass: 'bg-amber-400',
    pillClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  dnd: {
    label: 'In focus / Do not disturb',
    dotClass: 'bg-rose-500',
    pillClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-slate-400',
    pillClass: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

function formatLocalTimeForZone(timezone?: string | null): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone || undefined,
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date());
  }
}

export function MemberProfileModal({
  members = [],
  userGroups = [],
  refreshSidebar,
}: {
  members?: ProfileMemberSummary[];
  userGroups?: ProfileUserGroupSummary[];
  refreshSidebar?: () => Promise<void>;
}) {
  const { selectedUserId, openProfile, closeProfile } = useProfileModalStore();
  const { workspaces, activeWorkspaceId, user: currentUser } = useAuthStore();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState<ProfileTab>('overview');
  const [profile, setProfile] = useState<DetailedUserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [quickMessage, setQuickMessage] = useState('');
  const [sendingQuick, setSendingQuick] = useState(false);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const memberRecord = useMemo(
    () => members.find((m) => m.userId === selectedUserId || m.user.id === selectedUserId),
    [members, selectedUserId]
  );

  useEffect(() => {
    if (!selectedUserId) {
      setProfile(null);
      return;
    }
    setTab('overview');
    setCopiedEmail(false);
    setQuickMessage('');

    if (memberRecord) {
      setProfile({
        id: memberRecord.user.id,
        email: memberRecord.user.email,
        fullName: memberRecord.user.fullName,
        displayName: memberRecord.user.displayName,
        avatarUrl: memberRecord.user.avatarUrl,
        jobTitle: memberRecord.user.jobTitle,
        department: memberRecord.department || memberRecord.user.department,
        location: memberRecord.user.location,
        timezone: memberRecord.user.timezone,
        aboutMe: memberRecord.user.aboutMe,
        presence: memberRecord.user.presence,
        statuses: memberRecord.user.statuses,
      });
    }

    let cancelled = false;
    setLoading(true);
    apiRequest<DetailedUserProfile>(`/users/${selectedUserId}`, { workspaceId: null })
      .then((res) => {
        if (!cancelled) setProfile(res);
      })
      .catch(() => {
        // Fallback to cached memberRecord or currentUser if self
        if (!cancelled && !memberRecord && currentUser?.id === selectedUserId) {
          setProfile({
            id: currentUser.id,
            email: currentUser.email,
            fullName: currentUser.fullName,
            displayName: currentUser.displayName,
            avatarUrl: currentUser.avatarUrl,
            jobTitle: currentUser.jobTitle,
            department: currentUser.department,
            location: currentUser.location,
            timezone: currentUser.timezone,
            aboutMe: currentUser.aboutMe,
            presence: currentUser.presence,
            statuses: currentUser.statuses,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedUserId, memberRecord, currentUser]);

  useEffect(() => {
    if (!selectedUserId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') closeProfile();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedUserId, closeProfile]);

  if (!selectedUserId) return null;

  const displayName = profile?.fullName || memberRecord?.user.fullName || 'Workspace Member';
  const rawRoleName = memberRecord?.role?.name || 'Member';
  const roleName = rawRoleName.charAt(0).toUpperCase() + rawRoleName.slice(1);
  const jobTitle = profile?.jobTitle || 'Team Member';
  const department = profile?.department || memberRecord?.department || 'Core Workspace';
  const company = activeWorkspace?.name || 'OllySpace';
  const workLocation = profile?.location || 'Hybrid / Remote';
  const timezone = profile?.timezone || 'UTC';
  const localTime = formatLocalTimeForZone(timezone);
  const presenceKey = profile?.presence?.status || 'offline';
  const presenceInfo = PRESENCE_META[presenceKey] || PRESENCE_META.offline;
  const statusBanner =
    profile?.statuses?.[0]?.text ||
    profile?.presence?.customText ||
    presenceInfo.label;
  const statusEmoji = profile?.statuses?.[0]?.emoji || profile?.presence?.customEmoji;

  const memberGroups = userGroups.filter((g) =>
    g.members.some((m) => m.userId === selectedUserId)
  );
  const leaders = members.filter(
    (m) =>
      (m.role.name === 'Owner' || m.role.name === 'Admin') &&
      m.userId !== selectedUserId
  );
  const peers = members.filter(
    (m) =>
      m.userId !== selectedUserId &&
      !(m.role.name === 'Owner' || m.role.name === 'Admin')
  );

  async function openDirectChat(initialText?: string) {
    if (!selectedUserId) return;
    try {
      const conv = await apiRequest<{ id: string }>('/conversations', {
        method: 'POST',
        body: JSON.stringify({
          isGroup: false,
          participantIds: [selectedUserId],
        }),
      });
      if (initialText?.trim()) {
        await apiRequest('/messages', {
          method: 'POST',
          body: JSON.stringify({
            conversationId: conv.id,
            content: initialText.trim(),
          }),
        });
        toast(`Message sent to ${displayName}`, 'success');
        setQuickMessage('');
      }
      if (refreshSidebar) await refreshSidebar();
      closeProfile();
      navigate(`/app/dm/${conv.id}`);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to open direct chat', 'error');
    }
  }

  async function startVideoHuddle() {
    const meeting = await apiRequest<{ id: string }>('/meetings', {
      method: 'POST',
      body: JSON.stringify({ title: `1:1 Huddle with ${displayName}` }),
    });
    closeProfile();
    navigate(`/app/huddles?join=${meeting.id}`);
  }

  function copyEmailAddress() {
    if (!profile?.email) return;
    navigator.clipboard?.writeText(profile.email);
    setCopiedEmail(true);
    toast('Email copied to clipboard', 'success');
    setTimeout(() => setCopiedEmail(false), 1800);
  }

  const tabs: Array<{ id: ProfileTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'profile', label: 'Profile', icon: <UserIcon className="h-3.5 w-3.5" /> },
    { id: 'organization', label: 'Organization', icon: <Network className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={closeProfile}
      role="dialog"
      aria-modal="true"
      aria-label={`${displayName} profile spotlight`}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Spotlight Hero */}
        <div
          className="relative h-24 px-6 pt-4 flex items-start justify-between overflow-hidden"
          style={{
            background:
              'linear-gradient(135deg, rgb(var(--olly-brand-700)) 0%, rgb(var(--olly-brand-500)) 55%, rgb(var(--olly-brand-400)) 100%)',
          }}
        >
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.85) 1px, transparent 0)',
              backgroundSize: '18px 18px',
            }}
          />
          <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-xs text-white text-[11px] font-semibold border border-white/20">
            <Building2 className="h-3 w-3" />
            {company}
          </span>
          <button
            type="button"
            onClick={closeProfile}
            aria-label="Close member profile"
            className="relative z-10 p-1.5 rounded-full bg-black/20 hover:bg-black/35 text-white transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Identity Row Cleanly Below Banner (only Avatar overlaps banner) */}
        <div className="px-6 pb-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pt-3.5">
            <div className="flex items-start gap-4 min-w-0 flex-1">
              <div className="relative -mt-12 rounded-2xl p-1.5 bg-white dark:bg-slate-900 shadow-lg ring-1 ring-slate-200/80 dark:ring-slate-800 shrink-0">
                <Avatar
                  name={displayName}
                  src={profile?.avatarUrl}
                  size="xl"
                  presence={presenceKey}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white leading-tight truncate">
                    {displayName}
                  </h2>
                  <Badge variant="brand">{roleName}</Badge>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {profile?.displayName && (
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      @{profile.displayName}
                    </span>
                  )}
                  {profile?.displayName && <span className="text-slate-300 dark:text-slate-600">·</span>}
                  <span className="truncate">{jobTitle} · {department}</span>
                </div>
              </div>
            </div>

            {/* Quick Action Buttons (No phone action) */}
            <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
              <Button
                size="sm"
                onClick={() => void openDirectChat()}
                title="Message in OllySpace"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chat</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void startVideoHuddle()}
                title="Start Video Huddle"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Huddle</span>
              </Button>
              <Button
                size="icon"
                variant="outline"
                onClick={() => setTab('organization')}
                title="View Organization"
                aria-label="View organization chart"
              >
                <Network className="h-3.5 w-3.5" />
              </Button>
              {profile?.email && (
                <Button
                  size="icon"
                  variant="outline"
                  onClick={copyEmailAddress}
                  title={`Copy ${profile.email}`}
                  aria-label="Copy email address"
                >
                  {copiedEmail ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Mail className="h-3.5 w-3.5" />
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Floating OllySpace Pill Tabs */}
          <div
            role="tablist"
            aria-label="Member profile sections"
            className="mt-5 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700"
          >
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Content */}
          <div className="mt-5 space-y-4">
            {tab === 'overview' && (
              <>
                {/* Availability & Local Time Rhythm Strip */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl p-4 border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${presenceInfo.pillClass}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${presenceInfo.dotClass}`} />
                        {statusEmoji ? `${statusEmoji} ` : ''}
                        {statusBanner}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Work hours: <strong className="text-slate-700 dark:text-slate-200">9:00 AM – 6:00 PM</strong>
                    </div>
                  </div>

                  <div className="rounded-2xl p-4 border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Local Time
                      </div>
                      <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                        {localTime}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{timezone}</div>
                    </div>
                    <span className="h-10 w-10 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center shrink-0">
                      <Clock className="h-5 w-5" />
                    </span>
                  </div>
                </div>

                {/* About & Bio */}
                <div className="rounded-2xl p-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    About {displayName.split(' ')[0]}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {loading && !profile?.aboutMe
                      ? 'Loading profile bio...'
                      : profile?.aboutMe ||
                        `${displayName} collaborates in ${company} (${department}).`}
                  </p>
                </div>

                {/* Quick Direct Ping */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!quickMessage.trim()) return;
                    setSendingQuick(true);
                    void openDirectChat(quickMessage).finally(() => setSendingQuick(false));
                  }}
                  className="rounded-2xl p-3 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center gap-2"
                >
                  <input
                    value={quickMessage}
                    onChange={(e) => setQuickMessage(e.target.value)}
                    placeholder={`Send a quick direct message to ${displayName}...`}
                    className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-brand-500"
                  />
                  <Button type="submit" size="sm" loading={sendingQuick} disabled={!quickMessage.trim()}>
                    <Send className="h-3.5 w-3.5" />
                    <span>Send</span>
                  </Button>
                </form>
              </>
            )}

            {tab === 'profile' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Contact &amp; Workspace Details
                  </h3>
                  <span className="text-[11px] text-slate-400">Direct workspace directory</span>
                </div>

                {/* Unique Bento Grid with Everything Added Except Work Phone */}
                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Email */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center shrink-0">
                        <Mail className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-slate-400">Email</div>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                          {profile?.email || 'Hidden by privacy settings'}
                        </div>
                      </div>
                    </div>
                    {profile?.email && (
                      <button
                        type="button"
                        onClick={copyEmailAddress}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-white dark:hover:bg-slate-800"
                        title="Copy email"
                      >
                        {copiedEmail ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>

                  {/* Direct Chat */}
                  <button
                    type="button"
                    onClick={() => void openDirectChat()}
                    className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-brand-400 transition flex items-start gap-2.5 text-left cursor-pointer"
                  >
                    <span className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center shrink-0">
                      <MessageSquare className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">OllySpace Chat</div>
                      <div className="text-xs font-semibold text-brand-600 dark:text-brand-300 truncate mt-0.5">
                        {profile?.email || `@${profile?.displayName || displayName}`}
                      </div>
                    </div>
                  </button>

                  {/* Work Location */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Work location</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {workLocation}
                      </div>
                    </div>
                  </div>

                  {/* Company */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Building2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Company</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {company}
                      </div>
                    </div>
                  </div>

                  {/* Job Title */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Briefcase className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Job title</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {jobTitle}
                      </div>
                    </div>
                  </div>

                  {/* Department */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Layers className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Department</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {department}
                      </div>
                    </div>
                  </div>

                  {/* Business Office / Workspace Hub */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Globe2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Office &amp; Workspace Hub</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                        {profile?.location || company} · {activeWorkspace?.slug || 'ollyspace'}
                      </div>
                    </div>
                  </div>

                  {/* Local Time & Work Hours */}
                  <div className="rounded-2xl p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-2.5">
                    <span className="h-8 w-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Clock className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">Local time &amp; Hours</div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {localTime} ({timezone}) · 9 AM–6 PM
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'organization' && (
              <div className="space-y-4">
                {leaders.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Workspace Leadership
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {leaders.slice(0, 4).map((l) => (
                        <button
                          key={l.userId}
                          type="button"
                          onClick={() => openProfile(l.userId)}
                          className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-brand-400 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-2.5 text-left transition cursor-pointer"
                        >
                          <Avatar name={l.user.fullName} src={l.user.avatarUrl} size="sm" presence={l.user.presence?.status} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{l.user.fullName}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {l.user.jobTitle || l.role.name}
                            </div>
                          </div>
                          <Badge variant="neutral">{l.role.name}</Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Highlighted Selected Member Node */}
                <div className="rounded-2xl p-4 border-2 border-brand-500 bg-brand-50/40 dark:bg-brand-950/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={displayName} src={profile?.avatarUrl} size="md" presence={presenceKey} />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {displayName}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {jobTitle} · {department}
                      </div>
                    </div>
                  </div>
                  <Badge variant="brand">Selected</Badge>
                </div>

                {/* User Groups (@mentions) */}
                {memberGroups.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      @Mention Teams
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {memberGroups.map((g) => (
                        <span
                          key={g.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          <Users className="h-3 w-3 text-brand-500" />@{g.handle}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Workspace Teammates */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Teammates in {company} ({peers.length})
                  </div>
                  {peers.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No other teammates in this view yet.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {peers.slice(0, 6).map((p) => (
                        <button
                          key={p.userId}
                          type="button"
                          onClick={() => openProfile(p.userId)}
                          className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-brand-400 bg-white dark:bg-slate-900/60 flex items-center gap-2.5 text-left transition cursor-pointer"
                        >
                          <Avatar name={p.user.fullName} src={p.user.avatarUrl} size="sm" presence={p.user.presence?.status} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{p.user.fullName}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {p.user.jobTitle || p.department || p.role.name}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
