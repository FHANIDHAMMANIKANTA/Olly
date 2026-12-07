import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Shield, Sparkles, Workflow, Video, MessageSquare, Send } from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '@olly/shared';
import { PublicFooter, PublicNavbar } from '@/components/PublicChrome';
import { Button, Card, Input, useToast } from '@/components/ui/Primitives';

export function FeaturesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />
      <main className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-16">
        <div className="text-center max-w-2xl mx-auto">
          <h1 className="text-4xl font-bold text-slate-900 dark:text-white">
            Built for high-trust collaboration
          </h1>
          <p className="mt-4 text-slate-600 dark:text-slate-400">
            Explore OllySpace’s unified communication, project management, AI, and enterprise security capabilities.
          </p>
        </div>

        <div id="solutions" className="grid md:grid-cols-2 gap-8">
          {[
            {
              icon: <MessageSquare className="h-6 w-6" />,
              title: 'Channels, Direct Messages & Threads',
              points: [
                'Public, private, announcement, project, team, temporary, and read-only channels',
                'Rich composer with formatting, drafts, scheduled messages, voice recording, and files',
                'Threaded replies with follow/unfollow, resolution tracking, and @mentions',
              ],
            },
            {
              icon: <Video className="h-6 w-6" />,
              title: 'Real-Time WebRTC Huddles & Meetings',
              points: [
                'Instant channel huddles and scheduled team video meetings',
                'Peer-to-peer WebRTC audio, video grid, and screen sharing',
                'Configurable STUN/TURN infrastructure and participant controls',
              ],
            },
            {
              icon: <Workflow className="h-6 w-6" />,
              title: 'Workflow Automation & Integrations',
              points: [
                'Visual trigger-condition-action workflow builder with execution logs',
                'Loop protection and permission checks on every automated run',
                'Signed outbound webhooks and OAuth-ready app directory',
              ],
            },
            {
              icon: <Sparkles className="h-6 w-6" />,
              title: 'Permission-Aware AI & Enterprise Security',
              points: [
                'Summarize channels/threads, extract tasks, draft replies, and search naturally',
                'Strict workspace & channel isolation — never exposes private messages',
                'RBAC roles, MFA, session revocation, audit logs, and data export',
              ],
            },
          ].map((sec) => (
            <Card key={sec.title} className="p-6">
              <div className="h-11 w-11 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center mb-4">
                {sec.icon}
              </div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{sec.title}</h2>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                {sec.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function PricingPage() {
  const [annual, setAnnual] = useState(true);
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h1 className="text-4xl font-bold text-slate-900 dark:text-white">Pricing built to scale</h1>
          <p className="mt-3 text-slate-600 dark:text-slate-400">
            Start free with up to 15 teammates. Upgrade anytime as your organization grows.
          </p>
          <div className="mt-6 inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setAnnual(false)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium ${
                !annual ? 'bg-white dark:bg-slate-800 shadow-xs text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setAnnual(true)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium ${
                annual ? 'bg-white dark:bg-slate-800 shadow-xs text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              Annual (Save 18%)
            </button>
          </div>
        </div>
        <div className="grid md:grid-cols-3 lg:grid-cols-5 gap-5">
          {Object.values(SUBSCRIPTION_PLANS).map((plan) => {
            const cents = annual ? plan.annualPriceCents : plan.monthlyPriceCents;
            return (
              <Card key={plan.id} className="p-6 flex flex-col justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{plan.name}</h3>
                  <div className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                    ${(cents / 100).toFixed(2)}
                    <span className="text-xs font-normal text-slate-500">/seat/mo</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {plan.maxMembers === -1 ? 'Unlimited seats' : `Up to ${plan.maxMembers} seats`} ·{' '}
                    {plan.maxStorageMb === -1
                      ? 'Unlimited storage'
                      : `${Math.round(plan.maxStorageMb / 1024)} GB storage`}
                  </p>
                  <ul className="mt-5 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Link to="/register" className="mt-6 block">
                  <Button variant={plan.id === 'professional' ? 'primary' : 'outline'} className="w-full">
                    Choose {plan.name}
                  </Button>
                </Link>
              </Card>
            );
          })}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function AboutPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />
      <main className="flex-1 max-w-4xl mx-auto px-4 py-16 space-y-8">
        <h1 className="text-4xl font-bold text-slate-900 dark:text-white">About OllySpace</h1>
        <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
          OllySpace was built to give engineering, product, HR, and operations teams a fast, secure, and unified digital headquarters.
        </p>
        <Card className="p-6 space-y-3" >
          <div className="flex items-center gap-2 text-brand-600 font-semibold">
            <Shield className="h-5 w-5" /> Security & Privacy First
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Every workspace in OllySpace is strictly isolated with role-based permissions, hashed credentials, session management, and comprehensive audit logging.
          </p>
        </Card>
        <div id="careers" className="pt-4">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Careers</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            We are a distributed team building the future of workplace collaboration. Reach out via our Contact page to connect with our hiring team.
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function ContactPage() {
  const { toast } = useToast();
  const [sent, setSent] = useState(false);
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />
      <main className="flex-1 max-w-xl mx-auto px-4 py-16 w-full">
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white">Contact Sales & Support</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Have questions about Enterprise deployment or custom onboarding? Send us a note.
        </p>
        <Card className="p-6 mt-6">
          {sent ? (
            <div className="text-center py-8 space-y-2">
              <p className="font-semibold text-emerald-600">Message received!</p>
              <p className="text-sm text-slate-500">Our team will reply to your work email shortly.</p>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setSent(true);
                toast('Inquiry submitted successfully', 'success');
              }}
            >
              <Input label="Full name" required placeholder="Alex Rivera" />
              <Input label="Work email" type="email" required placeholder="alex@company.com" />
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Message</label>
                <textarea
                  required
                  rows={4}
                  placeholder="Tell us about your team..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm outline-none focus:border-brand-500"
                />
              </div>
              <Button type="submit" className="w-full">
                <Send className="h-4 w-4" /> Send message
              </Button>
            </form>
          )}
        </Card>
      </main>
      <PublicFooter />
    </div>
  );
}

export function LegalPage({ type }: { type: 'privacy' | 'terms' }) {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950">
      <PublicNavbar />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-16 space-y-5 text-sm text-slate-600 dark:text-slate-300">
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
          {type === 'privacy' ? 'Privacy Policy' : 'Terms and Conditions'}
        </h1>
        <p>Last updated: {new Date().toISOString().slice(0, 10)}</p>
        <p>
          {type === 'privacy'
            ? 'OllySpace protects customer workspace data with tenant isolation, TLS transport encryption, hashed passwords, and administrator-controlled retention and export policies. Customer data is never shared across workspaces.'
            : 'By creating an OllySpace workspace, you agree to maintain accurate account security, respect workspace permissions, and abide by applicable data protection laws.'}
        </p>
      </main>
      <PublicFooter />
    </div>
  );
}
