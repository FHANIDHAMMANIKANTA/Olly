import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import {
  Headphones,
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Calendar,
  Copy,
  Share2,
  UserPlus,
  Maximize2,
  Minimize2,
  MessageSquare,
  Send,
  FileEdit,
  Pin,
  History,
  CheckSquare,
  Code,
  Heading,
  AlignLeft,
  Trash2,
} from 'lucide-react';
import { SOCKET_EVENTS } from '@olly/shared';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';
import { Avatar, Badge, Button, Card, EmptyState, Input, Modal, useToast } from '@/components/ui/Primitives';

interface MeetingItem {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  isHuddle: boolean;
  roomCode: string;
  scheduledStart?: string | null;
  channel?: { id: string; name: string } | null;
  host: { id: string; fullName: string };
  participants: Array<{ userId: string; isMuted: boolean; isVideoOn: boolean; user: { id: string; fullName: string } }>;
}

interface MeetingChatMsg {
  id: string;
  content: string;
  createdAt: string;
  sender: { id: string; fullName: string; avatarUrl?: string | null };
}

export function HuddlesPage() {
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const currentUser = useAuthStore((s) => s.user);
  const outletCtx = useOutletContext<{
    members?: Array<{ userId: string; user: { id: string; fullName: string; email: string } }>;
    channels?: Array<{ id: string; name: string }>;
  } | null>();
  const wsMembers = outletCtx?.members || [];
  const wsChannels = outletCtx?.channels || [];

  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [activeMeeting, setActiveMeeting] = useState<MeetingItem | null>(null);
  const [participants, setParticipants] = useState<Array<{ userId: string; user: { id: string; fullName: string } }>>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  // Fullscreen & In-meeting Chat & Add People
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [chatMessages, setChatMessages] = useState<MeetingChatMsg[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [selectedCallInvitees, setSelectedCallInvitees] = useState<string[]>([]);
  const [shareChannelId, setShareChannelId] = useState('');

  // Create / Schedule Meeting modal
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [scheduledStart, setScheduledStart] = useState('');
  const [scheduleChannelId, setScheduleChannelId] = useState('');
  const [scheduleInvitees, setScheduleInvitees] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const meetingStageRef = useRef<HTMLDivElement | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceConfigRef = useRef<RTCConfiguration>({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });

  const loadMeetings = useCallback(async () => {
    const [mtgs, ice] = await Promise.all([
      apiRequest<MeetingItem[]>('/meetings'),
      apiRequest<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/meetings/ice-config'),
    ]);
    setMeetings(mtgs);
    iceConfigRef.current = { iceServers: ice.iceServers };
    setTurnConfigured(ice.turnConfigured);
    return mtgs;
  }, []);

  useEffect(() => {
    void loadMeetings().then((mtgs) => {
      const joinId = searchParams.get('join');
      if (joinId) {
        const target = mtgs.find((m) => m.id === joinId);
        if (target && target.status !== 'ended') {
          void joinMeeting(target);
        }
      }
    });
  }, []);

  // Listen for newly scheduled/started meetings across workspace
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    const onStarted = () => {
      void loadMeetings();
    };
    sock.on(SOCKET_EVENTS.HUDDLE_STARTED, onStarted);
    return () => {
      sock.off(SOCKET_EVENTS.HUDDLE_STARTED, onStarted);
    };
  }, [loadMeetings]);

  function copyJoinLink(meetingId: string) {
    const url = `${window.location.origin}/app/huddles?join=${meetingId}`;
    void navigator.clipboard?.writeText(url);
    toast('Meeting join link copied to clipboard', 'success');
  }

  async function shareMeetingToChannel(meetingId: string, channelId: string) {
    if (!channelId) return;
    await apiRequest(`/meetings/${meetingId}/invite`, {
      method: 'POST',
      body: JSON.stringify({ channelId }),
    });
    toast('Meeting link shared in channel', 'success');
  }

  function createPeer(targetUserId: string, meetingId: string, initiator: boolean) {
    const existing = peersRef.current.get(targetUserId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(iceConfigRef.current);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        getSocket()?.emit(SOCKET_EVENTS.HUDDLE_SIGNAL, {
          meetingId,
          targetUserId,
          signal: { type: 'ice', candidate: e.candidate },
        });
      }
    };

    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (stream) {
        setRemoteStreams((prev) => ({ ...prev, [targetUserId]: stream }));
      }
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          getSocket()?.emit(SOCKET_EVENTS.HUDDLE_SIGNAL, {
            meetingId,
            targetUserId,
            signal: { type: 'offer', sdp: pc.localDescription },
          });
        })
        .catch(() => {});
    }

    peersRef.current.set(targetUserId, pc);
    return pc;
  }

  async function joinMeeting(meeting: MeetingItem) {
    try {
      const stream = await navigator.mediaDevices
        .getUserMedia({ audio: true, video: camOn })
        .catch(() => new MediaStream());
      localStreamRef.current = stream;

      const [res, chatHistory] = await Promise.all([
        apiRequest<{
          meeting: MeetingItem;
          participants: Array<{ userId: string; user: { id: string; fullName: string } }>;
        }>(`/meetings/${meeting.id}/join`, { method: 'POST' }),
        apiRequest<MeetingChatMsg[]>(`/meetings/${meeting.id}/chat`).catch(() => []),
      ]);

      setActiveMeeting(res.meeting);
      setParticipants(res.participants);
      setChatMessages(chatHistory);

      requestAnimationFrame(() => {
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      });

      const sock = getSocket();
      sock?.emit(SOCKET_EVENTS.ROOM_JOIN, { type: 'huddle', id: meeting.id });

      for (const p of res.participants) {
        if (p.userId !== currentUser?.id) {
          createPeer(p.userId, meeting.id, true);
        }
      }
      void loadMeetings();
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to join huddle', 'error');
    }
  }

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [isFullscreen, activeMeeting]);

  useEffect(() => {
    const sock = getSocket();
    if (!sock || !activeMeeting) return;

    const onJoined = (p: { meetingId: string; participant: { userId: string; user: { id: string; fullName: string } } }) => {
      if (p.meetingId !== activeMeeting.id) return;
      setParticipants((prev) =>
        prev.some((x) => x.userId === p.participant.userId) ? prev : [...prev, p.participant]
      );
      if (p.participant.userId !== currentUser?.id) {
        createPeer(p.participant.userId, activeMeeting.id, true);
      }
    };

    const onLeft = (p: { meetingId: string; userId: string }) => {
      if (p.meetingId !== activeMeeting.id) return;
      setParticipants((prev) => prev.filter((x) => x.userId !== p.userId));
      peersRef.current.get(p.userId)?.close();
      peersRef.current.delete(p.userId);
      setRemoteStreams((prev) => {
        const next = { ...prev };
        delete next[p.userId];
        return next;
      });
    };

    const onChat = (p: { meetingId: string; message: MeetingChatMsg }) => {
      if (p.meetingId !== activeMeeting.id) return;
      setChatMessages((prev) =>
        prev.some((m) => m.id === p.message.id) ? prev : [...prev, p.message]
      );
    };

    const onSignal = async (p: {
      meetingId: string;
      fromUserId: string;
      signal: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    }) => {
      if (p.meetingId !== activeMeeting.id) return;
      const pc = createPeer(p.fromUserId, activeMeeting.id, false);
      if (p.signal.type === 'offer' && p.signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(p.signal.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sock.emit(SOCKET_EVENTS.HUDDLE_SIGNAL, {
          meetingId: activeMeeting.id,
          targetUserId: p.fromUserId,
          signal: { type: 'answer', sdp: pc.localDescription },
        });
      } else if (p.signal.type === 'answer' && p.signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(p.signal.sdp));
      } else if (p.signal.type === 'ice' && p.signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(p.signal.candidate));
      }
    };

    sock.on(SOCKET_EVENTS.HUDDLE_JOINED, onJoined);
    sock.on(SOCKET_EVENTS.HUDDLE_LEFT, onLeft);
    sock.on('huddle:chat', onChat);
    sock.on(SOCKET_EVENTS.HUDDLE_SIGNAL, onSignal);
    return () => {
      sock.off(SOCKET_EVENTS.HUDDLE_JOINED, onJoined);
      sock.off(SOCKET_EVENTS.HUDDLE_LEFT, onLeft);
      sock.off('huddle:chat', onChat);
      sock.off(SOCKET_EVENTS.HUDDLE_SIGNAL, onSignal);
    };
  }, [activeMeeting, currentUser?.id]);

  async function leaveMeeting() {
    if (!activeMeeting) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    await apiRequest(`/meetings/${activeMeeting.id}/leave`, { method: 'POST' });
    getSocket()?.emit(SOCKET_EVENTS.ROOM_LEAVE, { type: 'huddle', id: activeMeeting.id });
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    setRemoteStreams({});
    setChatMessages([]);
    setActiveMeeting(null);
    void loadMeetings();
  }

  async function toggleFullscreen() {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next && meetingStageRef.current?.requestFullscreen) {
        await meetingStageRef.current.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // CSS fixed inset-0 fullscreen still works even if browser blocks native fullscreen API
    }
  }

  async function toggleMic() {
    const next = !micOn;
    setMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    if (activeMeeting) {
      await apiRequest(`/meetings/${activeMeeting.id}/state`, {
        method: 'PATCH',
        body: JSON.stringify({ isMuted: !next }),
      });
    }
  }

  async function toggleCam() {
    const next = !camOn;
    setCamOn(next);
    if (next && localStreamRef.current) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const track = vidStream.getVideoTracks()[0];
        if (track) {
          localStreamRef.current.addTrack(track);
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
          peersRef.current.forEach((pc) => pc.addTrack(track, localStreamRef.current!));
        }
      } catch {
        toast('Camera permission unavailable', 'error');
        setCamOn(false);
      }
    } else {
      localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = false));
    }
  }

  async function toggleScreenShare() {
    if (!activeMeeting) return;
    if (sharingScreen) {
      setSharingScreen(false);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = displayStream.getVideoTracks()[0];
      if (track) {
        peersRef.current.forEach((pc) => pc.addTrack(track, displayStream));
        if (localVideoRef.current) localVideoRef.current.srcObject = displayStream;
        setSharingScreen(true);
        track.onended = () => {
          setSharingScreen(false);
          if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
        };
      }
    } catch {
      toast('Screen sharing cancelled or unavailable', 'info');
    }
  }

  async function sendMeetingChat(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMeeting || !chatDraft.trim()) return;
    const text = chatDraft.trim();
    setChatDraft('');
    const sent = await apiRequest<MeetingChatMsg>(`/meetings/${activeMeeting.id}/chat`, {
      method: 'POST',
      body: JSON.stringify({ content: text }),
    });
    setChatMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
  }

  async function createMeeting(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const hasFutureSchedule = Boolean(scheduledStart);
      const created = await apiRequest<MeetingItem>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle || 'Quick Team Huddle',
          isHuddle: !hasFutureSchedule,
          scheduledStart: scheduledStart ? new Date(scheduledStart).toISOString() : null,
          channelId: scheduleChannelId || null,
          inviteeIds: scheduleInvitees,
        }),
      });
      setShowScheduleModal(false);
      setNewTitle('');
      setScheduledStart('');
      setScheduleChannelId('');
      setScheduleInvitees([]);
      await loadMeetings();
      if (!hasFutureSchedule) {
        void joinMeeting(created);
      } else {
        toast(`Meeting "${created.title}" scheduled! Share link or click Join when ready.`, 'success');
      }
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to create meeting', 'error');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Huddles &amp; Video Meetings</h1>
          <p className="text-xs text-slate-500">
            WebRTC peer-to-peer audio, video, screen sharing &amp; meeting chat ({turnConfigured ? 'STUN + TURN ready' : 'STUN active; set TURN_URL for strict corporate NATs'})
          </p>
        </div>
        <Button
          onClick={() => {
            setScheduleChannelId(wsChannels[0]?.id || '');
            setShowScheduleModal(true);
          }}
        >
          <Plus className="h-4 w-4" /> New Huddle / Schedule Meeting
        </Button>
      </div>

      {activeMeeting && (
        <div
          ref={meetingStageRef}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 bg-slate-950 text-white flex flex-col p-4 sm:p-6'
              : 'rounded-2xl bg-slate-950 text-white border border-brand-700 p-5 flex flex-col gap-4 shadow-2xl'
          }
        >
          {/* Meeting Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800 shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="success">LIVE</Badge>
                <h2 className="text-lg font-bold">{activeMeeting.title}</h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Room code: <code>{activeMeeting.roomCode}</code> · {participants.length} active participant(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => copyJoinLink(activeMeeting.id)}>
                <Copy className="h-3.5 w-3.5" /> Copy Link
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedCallInvitees([]);
                  setShareChannelId(wsChannels[0]?.id || '');
                  setShowAddMembersModal(true);
                }}
              >
                <UserPlus className="h-3.5 w-3.5" /> Add People
              </Button>
              <Button size="sm" variant={showChat ? 'primary' : 'outline'} onClick={() => setShowChat((v) => !v)}>
                <MessageSquare className="h-3.5 w-3.5" /> Chat ({chatMessages.length})
              </Button>
              <Button size="sm" variant="outline" onClick={() => void toggleFullscreen()} title="Toggle fullscreen">
                {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* Stage + In-Meeting Chat */}
          <div className={`flex-1 flex flex-col lg:flex-row gap-4 min-h-0 ${isFullscreen ? 'py-4' : ''}`}>
            {/* Video Grid */}
            <div className="flex-1 grid sm:grid-cols-2 gap-3 content-start overflow-y-auto">
              <div className="rounded-xl bg-slate-900 border border-slate-800 aspect-video relative overflow-hidden flex items-center justify-center">
                <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
                {!camOn && !sharingScreen && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <Avatar name={currentUser?.fullName || 'You'} size="lg" />
                  </div>
                )}
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 text-xs">
                  You ({currentUser?.fullName}) {micOn ? '' : '· Muted'}
                </div>
              </div>

              {participants
                .filter((p) => p.userId !== currentUser?.id)
                .map((p) => (
                  <div
                    key={p.userId}
                    className="rounded-xl bg-slate-900 border border-slate-800 aspect-video relative overflow-hidden flex items-center justify-center"
                  >
                    {remoteStreams[p.userId] ? (
                      <video
                        autoPlay
                        playsInline
                        ref={(el) => {
                          if (el && el.srcObject !== remoteStreams[p.userId]) {
                            el.srcObject = remoteStreams[p.userId];
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Avatar name={p.user.fullName} size="lg" />
                    )}
                    <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 text-xs">
                      {p.user.fullName}
                    </div>
                  </div>
                ))}
            </div>

            {/* In-Meeting Chat Sidebar */}
            {showChat && (
              <div className="w-full lg:w-80 rounded-xl bg-slate-900 border border-slate-800 flex flex-col h-72 lg:h-auto lg:max-h-[520px] shrink-0">
                <div className="px-3.5 py-2.5 border-b border-slate-800 text-xs font-semibold flex items-center justify-between">
                  <span>Meeting Chat</span>
                  <span className="text-slate-400">{chatMessages.length}</span>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                  {chatMessages.length === 0 ? (
                    <p className="text-slate-500 text-center py-6">
                      Send links, notes, or questions during this meeting.
                    </p>
                  ) : (
                    chatMessages.map((m) => (
                      <div key={m.id} className="p-2 rounded-lg bg-slate-950/70 border border-slate-800">
                        <div className="flex justify-between text-[11px] text-slate-400">
                          <span className="font-semibold text-brand-300">{m.sender.fullName}</span>
                          <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <p className="mt-1 text-slate-100 whitespace-pre-wrap">{m.content}</p>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={sendMeetingChat} className="p-2.5 border-t border-slate-800 flex gap-2">
                  <input
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder="Message in call..."
                    className="flex-1 h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white outline-none focus:border-brand-500"
                  />
                  <Button type="submit" size="sm">
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </div>
            )}
          </div>

          {/* Bottom Control Bar */}
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-center gap-3 shrink-0">
            <Button size="sm" variant={micOn ? 'secondary' : 'danger'} onClick={() => void toggleMic()}>
              {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
              <span>{micOn ? 'Mute' : 'Unmute'}</span>
            </Button>
            <Button size="sm" variant={camOn ? 'secondary' : 'outline'} onClick={() => void toggleCam()}>
              {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
              <span>{camOn ? 'Stop Video' : 'Start Video'}</span>
            </Button>
            <Button size="sm" variant={sharingScreen ? 'primary' : 'outline'} onClick={() => void toggleScreenShare()}>
              <MonitorUp className="h-4 w-4" /> <span>{sharingScreen ? 'Stop Share' : 'Share Screen'}</span>
            </Button>
            <Button size="sm" variant="danger" onClick={() => void leaveMeeting()}>
              <PhoneOff className="h-4 w-4" /> Leave Call
            </Button>
          </div>
        </div>
      )}

      {/* Scheduled & Active Meetings List */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {meetings.length === 0 ? (
          <div className="col-span-full">
            <EmptyState
              icon={<Headphones className="h-6 w-6" />}
              title="No meetings or huddles yet"
              description="Start an instant audio/video huddle or schedule a team meeting."
            />
          </div>
        ) : (
          meetings.map((mt) => (
            <Card key={mt.id} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={mt.status === 'live' ? 'success' : mt.status === 'scheduled' ? 'brand' : 'neutral'}>
                    {mt.status}
                  </Badge>
                  <span className="text-xs text-slate-400">Host: {mt.host.fullName}</span>
                </div>
                <h3 className="font-semibold text-sm mt-2">{mt.title}</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Room code: <code>{mt.roomCode}</code></p>
                {mt.scheduledStart && (
                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" /> {new Date(mt.scheduledStart).toLocaleString()}
                  </p>
                )}
                {mt.channel && (
                  <p className="text-[11px] text-brand-600 mt-1">Shared in #{mt.channel.name}</p>
                )}
              </div>

              {mt.status !== 'ended' && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {activeMeeting?.id !== mt.id && (
                    <Button size="sm" onClick={() => void joinMeeting(mt)}>
                      {mt.status === 'scheduled' ? 'Start / Join' : 'Join Call'}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => copyJoinLink(mt.id)}>
                    <Copy className="h-3.5 w-3.5" /> Copy Link
                  </Button>
                  {wsChannels[0] && (
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Share join link in #general"
                      onClick={() => void shareMeetingToChannel(mt.id, wsChannels[0].id)}
                    >
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Create / Schedule Meeting Modal */}
      <Modal open={showScheduleModal} onClose={() => setShowScheduleModal(false)} title="Start Huddle or Schedule Meeting">
        <form onSubmit={createMeeting} className="space-y-4">
          <Input
            label="Meeting title"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Daily Team Standup"
          />
          <Input
            label="Schedule start time (leave blank to start immediately)"
            type="datetime-local"
            value={scheduledStart}
            onChange={(e) => setScheduledStart(e.target.value)}
          />
          <div>
            <label className="block text-xs font-medium mb-1">Post join link to channel (optional)</label>
            <select
              value={scheduleChannelId}
              onChange={(e) => setScheduleChannelId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="">Do not post to channel</option>
              {wsChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>#{ch.name}</option>
              ))}
            </select>
          </div>
          {wsMembers.filter((m) => m.userId !== currentUser?.id).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium">Invite teammates (sends Activity notification):</div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {wsMembers
                  .filter((m) => m.userId !== currentUser?.id)
                  .map((m) => (
                    <label
                      key={m.userId}
                      className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                    >
                      <span>{m.user.fullName} ({m.user.email})</span>
                      <input
                        type="checkbox"
                        checked={scheduleInvitees.includes(m.userId)}
                        onChange={(e) =>
                          setScheduleInvitees((prev) =>
                            e.target.checked ? [...prev, m.userId] : prev.filter((id) => id !== m.userId)
                          )
                        }
                      />
                    </label>
                  ))}
              </div>
            </div>
          )}
          <Button type="submit" loading={creating} className="w-full">
            {scheduledStart ? 'Schedule Meeting & Notify Team' : 'Start Instant Huddle'}
          </Button>
        </form>
      </Modal>

      {/* Add Members to Active Call Modal */}
      <Modal open={showAddMembersModal} onClose={() => setShowAddMembersModal(false)} title="Add People to Call">
        {activeMeeting && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs flex items-center justify-between gap-2">
              <span className="truncate">{`${window.location.origin}/app/huddles?join=${activeMeeting.id}`}</span>
              <Button size="sm" variant="outline" onClick={() => copyJoinLink(activeMeeting.id)}>
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </div>

            {wsMembers.filter((m) => m.userId !== currentUser?.id).length > 0 ? (
              <div className="space-y-2">
                <div className="text-xs font-semibold">Notify teammates to join now:</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {wsMembers
                    .filter((m) => m.userId !== currentUser?.id)
                    .map((m) => (
                      <label
                        key={m.userId}
                        className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                      >
                        <span>{m.user.fullName} ({m.user.email})</span>
                        <input
                          type="checkbox"
                          checked={selectedCallInvitees.includes(m.userId)}
                          onChange={(e) =>
                            setSelectedCallInvitees((prev) =>
                              e.target.checked ? [...prev, m.userId] : prev.filter((id) => id !== m.userId)
                            )
                          }
                        />
                      </label>
                    ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No other teammates in workspace yet. Add teammates from the sidebar first.</p>
            )}

            {wsChannels.length > 0 && (
              <div>
                <label className="block text-xs font-medium mb-1">Also post join link in channel (optional):</label>
                <select
                  value={shareChannelId}
                  onChange={(e) => setShareChannelId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">Do not post to channel</option>
                  {wsChannels.map((c) => (
                    <option key={c.id} value={c.id}>#{c.name}</option>
                  ))}
                </select>
              </div>
            )}

            <Button
              className="w-full"
              disabled={selectedCallInvitees.length === 0 && !shareChannelId}
              onClick={async () => {
                await apiRequest(`/meetings/${activeMeeting.id}/invite`, {
                  method: 'POST',
                  body: JSON.stringify({
                    userIds: selectedCallInvitees,
                    channelId: shareChannelId || undefined,
                  }),
                });
                setShowAddMembersModal(false);
                toast('Call invitation sent!', 'success');
              }}
            >
              Send Call Invite
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface CanvasBlock {
  id: string;
  type: 'heading' | 'paragraph' | 'checklist' | 'code';
  text: string;
  checked?: boolean;
}

export function CanvasesPage() {
  const { canvasId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [canvases, setCanvases] = useState<Array<{ id: string; title: string; version: number; isPinned: boolean; updatedAt: string; createdBy: { fullName: string } }>>([]);
  const [activeCanvas, setActiveCanvas] = useState<{
    id: string;
    title: string;
    version: number;
    isPinned: boolean;
    contentJson: string;
    versions: Array<{ id: string; version: number; createdAt: string }>;
  } | null>(null);
  const [blocks, setBlocks] = useState<CanvasBlock[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  async function loadList() {
    const list = await apiRequest<typeof canvases>('/canvases');
    setCanvases(list);
  }

  async function loadDetail(id: string) {
    const detail = await apiRequest<NonNullable<typeof activeCanvas>>(`/canvases/${id}`);
    setActiveCanvas(detail);
    try {
      const parsed = JSON.parse(detail.contentJson) as { blocks: CanvasBlock[] };
      setBlocks(parsed.blocks || []);
    } catch {
      setBlocks([]);
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  useEffect(() => {
    if (canvasId) void loadDetail(canvasId);
    else setActiveCanvas(null);
  }, [canvasId]);

  useEffect(() => {
    const sock = getSocket();
    if (!sock || !canvasId) return;
    sock.emit(SOCKET_EVENTS.ROOM_JOIN, { type: 'canvas', id: canvasId });
    const onOp = (payload: { canvasId: string; version: number; contentJson?: string; blocks?: CanvasBlock[] }) => {
      if (payload.canvasId !== canvasId) return;
      if (payload.blocks) setBlocks(payload.blocks);
      else if (payload.contentJson) {
        try {
          setBlocks((JSON.parse(payload.contentJson) as { blocks: CanvasBlock[] }).blocks);
        } catch {
          // ignore
        }
      }
    };
    sock.on(SOCKET_EVENTS.CANVAS_OP, onOp);
    return () => {
      sock.emit(SOCKET_EVENTS.ROOM_LEAVE, { type: 'canvas', id: canvasId });
      sock.off(SOCKET_EVENTS.CANVAS_OP, onOp);
    };
  }, [canvasId]);

  async function saveBlocks(nextBlocks: CanvasBlock[], saveSnapshot = false) {
    setBlocks(nextBlocks);
    if (!activeCanvas) return;
    getSocket()?.emit(SOCKET_EVENTS.CANVAS_OP, {
      canvasId: activeCanvas.id,
      blocks: nextBlocks,
      version: activeCanvas.version,
    });
    const updated = await apiRequest<{ version: number }>(`/canvases/${activeCanvas.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        contentJson: JSON.stringify({ blocks: nextBlocks }),
        baseVersion: activeCanvas.version,
        saveVersionSnapshot: saveSnapshot,
      }),
    });
    setActiveCanvas((prev) => (prev ? { ...prev, version: updated.version } : prev));
  }

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      <div className="w-72 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 shrink-0 overflow-y-auto">
        <div className="flex items-center justify-between">
          <h1 className="font-bold text-sm">Canvases & Docs</h1>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-3.5 w-3.5" /> New
          </Button>
        </div>
        <div className="space-y-1.5">
          {canvases.map((c) => (
            <Link
              key={c.id}
              to={`/app/canvases/${c.id}`}
              className={`block p-2.5 rounded-lg border text-xs transition ${
                c.id === canvasId
                  ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:border-brand-300'
              }`}
            >
              <div className="font-semibold flex items-center justify-between">
                <span className="truncate">{c.title}</span>
                {c.isPinned && <Pin className="h-3 w-3 text-amber-500 shrink-0" />}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                v{c.version} · {c.createdBy.fullName}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
        {!activeCanvas ? (
          <EmptyState
            icon={<FileEdit className="h-6 w-6" />}
            title="Select or create a Canvas"
            description="Collaborate on team specs, meeting notes, and checklists in real time."
            action={<Button onClick={() => setShowCreate(true)}>Create Canvas</Button>}
          />
        ) : (
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold">{activeCanvas.title}</h2>
                <span className="text-xs text-slate-500">Version {activeCanvas.version} · Real-time OT sync</span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void saveBlocks(blocks, true)}>
                  <History className="h-3.5 w-3.5" /> Save Snapshot
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await apiRequest(`/canvases/${activeCanvas.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isPinned: !activeCanvas.isPinned }),
                    });
                    toast('Updated pin state', 'info');
                    void loadList();
                    void loadDetail(activeCanvas.id);
                  }}
                >
                  <Pin className="h-3.5 w-3.5" /> {activeCanvas.isPinned ? 'Unpin' : 'Pin'}
                </Button>
              </div>
            </div>

            <Card className="p-5 space-y-3">
              {blocks.map((b, idx) => (
                <div key={b.id} className="flex items-start gap-2 group">
                  {b.type === 'checklist' && (
                    <input
                      type="checkbox"
                      checked={Boolean(b.checked)}
                      onChange={(e) => {
                        const next = [...blocks];
                        next[idx] = { ...b, checked: e.target.checked };
                        void saveBlocks(next);
                      }}
                      className="mt-2"
                    />
                  )}
                  <textarea
                    rows={b.type === 'code' ? 3 : 1}
                    value={b.text}
                    onChange={(e) => {
                      const next = [...blocks];
                      next[idx] = { ...b, text: e.target.value };
                      setBlocks(next);
                    }}
                    onBlur={() => void saveBlocks(blocks)}
                    className={`flex-1 bg-transparent outline-none resize-none rounded-lg px-2 py-1 focus:bg-slate-100 dark:focus:bg-slate-900 ${
                      b.type === 'heading'
                        ? 'text-xl font-bold'
                        : b.type === 'code'
                          ? 'font-mono text-xs bg-slate-900 text-emerald-400 p-3'
                          : 'text-sm'
                    } ${b.checked ? 'line-through text-slate-400' : ''}`}
                  />
                  <button
                    onClick={() => void saveBlocks(blocks.filter((_, i) => i !== idx))}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500"
                    title="Remove block"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                {(
                  [
                    ['heading', 'Heading', <Heading className="h-3.5 w-3.5" />],
                    ['paragraph', 'Paragraph', <AlignLeft className="h-3.5 w-3.5" />],
                    ['checklist', 'Checklist', <CheckSquare className="h-3.5 w-3.5" />],
                    ['code', 'Code Block', <Code className="h-3.5 w-3.5" />],
                  ] as const
                ).map(([type, label, icon]) => (
                  <Button
                    key={type}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void saveBlocks([
                        ...blocks,
                        { id: `b-${Date.now()}`, type, text: `New ${label}`, checked: false },
                      ])
                    }
                  >
                    {icon} + {label}
                  </Button>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Canvas">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const created = await apiRequest<{ id: string }>('/canvases', {
              method: 'POST',
              body: JSON.stringify({ title: newTitle }),
            });
            setShowCreate(false);
            setNewTitle('');
            await loadList();
            navigate(`/app/canvases/${created.id}`);
          }}
          className="space-y-4"
        >
          <Input label="Document title" required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          <Button type="submit" className="w-full">Create Canvas</Button>
        </form>
      </Modal>
    </div>
  );
}
