import React from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeMenuButton } from '@/components/ThemeCustomizer';
import { Button } from '@/components/ui/Primitives';

export function PublicNavbar() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center">
          <BrandLogo />
        </Link>
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
          <Link to="/" className="hover:text-brand-600 transition-colors">Workspace</Link>
          <Link to="/features" className="hover:text-brand-600 transition-colors">Features</Link>
          <Link to="/features#solutions" className="hover:text-brand-600 transition-colors">Solutions</Link>
          <Link to="/about" className="hover:text-brand-600 transition-colors">Resources</Link>
          <Link to="/pricing" className="hover:text-brand-600 transition-colors">Pricing</Link>
        </nav>
        <div className="flex items-center gap-2.5">
          <ThemeMenuButton variant="nav" />
          <Link to="/login">
            <Button variant="ghost" size="sm">Sign in</Button>
          </Link>
          <Link to="/register">
            <Button size="sm">Get started</Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-5 gap-8 text-sm">
        <div className="col-span-2">
          <BrandLogo />
          <p className="mt-3 text-slate-500 dark:text-slate-400 max-w-xs">
            Bring conversations, projects, files, meetings, and workflows together in one powerful collaboration platform.
          </p>
        </div>
        <div>
          <h4 className="font-semibold text-slate-900 dark:text-white mb-3">Company</h4>
          <ul className="space-y-2 text-slate-600 dark:text-slate-400">
            <li><Link to="/about" className="hover:text-brand-600">About</Link></li>
            <li><Link to="/about#careers" className="hover:text-brand-600">Careers</Link></li>
            <li><Link to="/contact" className="hover:text-brand-600">Contact</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-semibold text-slate-900 dark:text-white mb-3">Product</h4>
          <ul className="space-y-2 text-slate-600 dark:text-slate-400">
            <li><Link to="/features" className="hover:text-brand-600">Documentation</Link></li>
            <li><Link to="/pricing" className="hover:text-brand-600">Pricing Plans</Link></li>
            <li><Link to="/privacy" className="hover:text-brand-600">Privacy Policy</Link></li>
            <li><Link to="/terms" className="hover:text-brand-600">Terms & Conditions</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-semibold text-slate-900 dark:text-white mb-3">Connect</h4>
          <ul className="space-y-2 text-slate-600 dark:text-slate-400">
            <li><a href="https://github.com" target="_blank" rel="noreferrer" className="hover:text-brand-600">GitHub</a></li>
            <li><a href="https://x.com" target="_blank" rel="noreferrer" className="hover:text-brand-600">X / Twitter</a></li>
            <li><a href="https://linkedin.com" target="_blank" rel="noreferrer" className="hover:text-brand-600">LinkedIn</a></li>
          </ul>
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between text-xs text-slate-500">
        <span>© {new Date().getFullYear()} OllySpace. All rights reserved.</span>
        <span>Built for modern distributed teams.</span>
      </div>
    </footer>
  );
}
