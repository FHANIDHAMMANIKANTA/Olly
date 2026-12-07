import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  MessageSquare,
  Video,
  CheckSquare,
  Sparkles,
  Workflow,
  ShieldCheck,
  FolderLock,
  Layers,
  ArrowRight,
  Check,
  ChevronDown,
  Hash,
} from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '@olly/shared';
import { PublicFooter, PublicNavbar } from '@/components/PublicChrome';
import { Badge, Button, Card } from '@/components/ui/Primitives';

const PREVIEW_TABS = [
  {
    id: 'chat',
    label: 'Channels & Threads',
    title: '#engineering — Live Release Sync',
    items: [
      { sender: 'Alex Rivera', time: '10:14 AM', text: 'WebRTC Huddle mesh is live in staging. Ready for QA!' },
      { sender: 'Maya Chen', time: '10:15 AM', text: 'Reviewed dark-mode contrast — all WCAG AA checks passing 🚀' },
      { sender: 'Liam Patel', time: '10:16 AM', text: 'Automated outage workflow triggered & created task #42.' },
    ],
  },
  {
    id: 'tasks',
    label: 'Projects & Kanban',
    title: 'OllySpace 1.0 Launch — Sprint Board',
    items: [
      { sender: 'In Progress', time: 'High', text: 'Configure TURN/STUN WebRTC relay for production' },
      { sender: 'In Review', time: 'Medium', text: 'Audit WCAG 2.2 AA contrast across workspace views' },
      { sender: 'Completed', time: 'Done', text: 'Enforce strict multi-tenant workspace isolation' },
    ],
  },
  {
    id: 'ai',
    label: 'AI Assistant',
    title: 'OllySpace AI — Channel Digest',
    items: [
      { sender: 'OllySpace AI', time: 'Summary', text: '3 key decisions made in #engineering; 2 action items extracted.' },
      { sender: 'Action Item', time: 'Auto', text: 'Verify Redis Socket.IO adapter before Friday release.' },
    ],
  },
];

const FAQS = [
  {
    q: 'How does OllySpace isolate data between companies?',
    a: 'Every workspace is strictly tenant-isolated at the database, REST API, WebSocket room, and file-storage layers with RBAC permission verification on every request.',
  },
  {
    q: 'Are audio/video Huddles real peer-to-peer calls?',
    a: 'Yes. OllySpace uses WebRTC with authenticated Socket.IO signaling and configurable STUN/TURN servers for real-time audio, video, and screen sharing.',
  },
  {
    q: 'Can we self-host OllySpace with Docker?',
    a: 'Yes. OllySpace includes Dockerfiles, Docker Compose (PostgreSQL, Redis, API, Web, Nginx), and GitHub Actions CI/CD workflows.',
  },
  {
    q: 'Does OllySpace support workflow automation without external tools?',
    a: 'Yes. OllySpace includes a built-in trigger-condition-action workflow engine with loop protection, execution logs, and signed outbound webhooks.',
  },
];

export function LandingPage() {
  const [previewTab, setPreviewTab] = useState('chat');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const currentPreview = PREVIEW_TABS.find((t) => t.id === previewTab) || PREVIEW_TABS[0];

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />

      {/* Hero */}
      <section className="relative overflow-hidden pt-16 pb-20 sm:pt-24 sm:pb-28 bg-gradient-to-b from-brand-50/70 via-white to-white dark:from-brand-950/30 dark:via-slate-950 dark:to-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <Badge variant="brand" className="mb-5 px-3 py-1">
            Workspace Collaboration Reinvented
          </Badge>
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-4xl sm:text-6xl font-extrabold tracking-tight text-slate-900 dark:text-white max-w-4xl mx-auto leading-[1.1]"
          >
            Everything Your Team Needs to Work Better Together.
          </motion.h1>
          <p className="mt-6 text-lg sm:text-xl text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
            Bring conversations, projects, files, meetings, and workflows together in one powerful collaboration platform.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link to="/register">
              <Button size="lg">
                Get Started Free <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link to="/features">
              <Button variant="outline" size="lg">
                Explore Features
              </Button>
            </Link>
          </div>

          {/* Interactive Application Preview */}
          <div className="mt-14 max-w-5xl mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-left">
            <div className="px-4 py-3 bg-slate-900 text-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium">
                <span className="h-3 w-3 rounded-full bg-rose-500" />
                <span className="h-3 w-3 rounded-full bg-amber-500" />
                <span className="h-3 w-3 rounded-full bg-emerald-500" />
                <span className="ml-2 text-slate-400">Acme Corp — OllySpace Workspace</span>
              </div>
              <div className="flex gap-1.5">
                {PREVIEW_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setPreviewTab(tab.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                      previewTab === tab.id
                        ? 'bg-brand-600 text-white'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid md:grid-cols-4 min-h-[290px]">
              <div className="bg-slate-950 text-slate-300 p-4 border-r border-slate-800 hidden md:block">
                <div className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-3">Channels</div>
                <ul className="space-y-1.5 text-sm">
                  <li className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-brand-600/20 text-brand-300 font-medium">
                    <Hash className="h-3.5 w-3.5" /> engineering
                  </li>
                  <li className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-400">
                    <Hash className="h-3.5 w-3.5" /> general
                  </li>
                  <li className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-400">
                    <Hash className="h-3.5 w-3.5" /> design-system
                  </li>
                </ul>
              </div>
              <div className="md:col-span-3 p-6">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-semibold text-slate-900 dark:text-white">{currentPreview.title}</h3>
                  <Badge variant="success">Live Sync</Badge>
                </div>
                <div className="mt-4 space-y-3">
                  {currentPreview.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4"
                    >
                      <div>
                        <span className="text-xs font-semibold text-brand-600 dark:text-brand-400">
                          {item.sender}
                        </span>
                        <p className="text-sm text-slate-700 dark:text-slate-200 mt-0.5">{item.text}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{item.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Pillars */}
      <section className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white">
            One unified operating system for teamwork
          </h2>
          <p className="mt-3 text-slate-600 dark:text-slate-400">
            Replace fragmented chat apps, task trackers, wiki tools, and meeting links with a single cohesive workspace.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              icon: <MessageSquare className="h-5 w-5" />,
              title: 'Channels, DMs & Threads',
              desc: 'Real-time Socket.IO messaging, rich formatting, reactions, read receipts, and focused threads.',
            },
            {
              icon: <Video className="h-5 w-5" />,
              title: 'WebRTC Huddles & Video',
              desc: 'Instant audio/video meetings and screen sharing directly inside channels and DMs.',
            },
            {
              icon: <CheckSquare className="h-5 w-5" />,
              title: 'Tasks, Projects & Canvases',
              desc: 'Kanban boards, calendars, timelines, and real-time collaborative Canvases.',
            },
            {
              icon: <Workflow className="h-5 w-5" />,
              title: 'Workflows & AI Assistant',
              desc: 'No-code trigger-action automation and permission-aware AI conversation digests.',
            },
            {
              icon: <FolderLock className="h-5 w-5" />,
              title: 'Secure File Management',
              desc: 'MIME-verified uploads, version history, S3-compatible storage, and global instant search.',
            },
            {
              icon: <Layers className="h-5 w-5" />,
              title: 'Integrations & Webhooks',
              desc: 'Signed outbound webhooks plus OAuth connectors for GitHub, Jira, Drive, and Notion.',
            },
            {
              icon: <ShieldCheck className="h-5 w-5" />,
              title: 'Enterprise RBAC & Audits',
              desc: 'Custom roles, MFA, session revocation, retention policies, and complete audit trails.',
            },
            {
              icon: <Sparkles className="h-5 w-5" />,
              title: 'Mobile-First Experience',
              desc: 'Dedicated bottom-tab mobile navigation, touch-ready composer, and adaptive views.',
            },
          ].map((feat) => (
            <Card key={feat.title} className="p-6 hover:border-brand-300 dark:hover:border-brand-700 transition">
              <div className="h-10 w-10 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 flex items-center justify-center mb-4">
                {feat.icon}
              </div>
              <h3 className="font-semibold text-slate-900 dark:text-white">{feat.title}</h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{feat.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Testimonials */}
      <section className="py-16 bg-slate-50 dark:bg-slate-900/40 border-y border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-bold text-center text-slate-900 dark:text-white mb-10">
            Trusted by high-velocity teams
          </h2>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                quote: 'Moving our engineering channels, sprint boards, and huddles into OllySpace cut context switching in half.',
                author: 'Elena Rostova, CTO at Meridian',
              },
              {
                quote: 'Granular workspace isolation and audit logs let our compliance team approve OllySpace in days.',
                author: 'Marcus Vance, Head of IT at Northstar',
              },
              {
                quote: 'Workflow automations turn urgent support messages into assigned tasks automatically.',
                author: 'Priya Nair, VP Operations at Kinetix',
              },
            ].map((t, i) => (
              <Card key={i} className="p-6">
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">“{t.quote}”</p>
                <p className="mt-4 text-xs font-semibold text-brand-600 dark:text-brand-400">{t.author}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Summary */}
      <section className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white">Simple, transparent plans</h2>
          <p className="mt-2 text-slate-600 dark:text-slate-400">Start free and scale with your company.</p>
        </div>
        <div className="grid md:grid-cols-3 lg:grid-cols-5 gap-5">
          {Object.values(SUBSCRIPTION_PLANS).map((plan) => (
            <Card key={plan.id} className="p-5 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">{plan.name}</h3>
                <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
                  ${(plan.monthlyPriceCents / 100).toFixed(0)}
                  <span className="text-xs font-normal text-slate-500">/seat/mo</span>
                </div>
                <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link to="/register" className="mt-6 block">
                <Button variant={plan.id === 'professional' ? 'primary' : 'outline'} className="w-full" size="sm">
                  Get started
                </Button>
              </Link>
            </Card>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <h2 className="text-2xl font-bold text-center text-slate-900 dark:text-white mb-8">
          Frequently asked questions
        </h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => (
            <Card key={idx} className="overflow-hidden">
              <button
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full px-5 py-4 text-left flex items-center justify-between font-medium text-sm text-slate-900 dark:text-white"
              >
                {item.q}
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`}
                />
              </button>
              {openFaq === idx && (
                <div className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-400">{item.a}</div>
              )}
            </Card>
          ))}
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
