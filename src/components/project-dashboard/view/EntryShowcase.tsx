import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutDashboard, Library, Blocks } from 'lucide-react';

const STORAGE_KEY = 'hydroclaw_seen_entry_showcase';
const BEAT_DURATION_MS = 2800;

// One beat per main sidebar destination — same icons as the nav (Library/
// Blocks/LayoutDashboard) so the showcase and the sidebar visually agree, and
// copy pulled from what those pages already say about themselves rather than
// invented marketing text.
const BEATS = [
  {
    icon: LayoutDashboard,
    color: '#0284c7',
    title: 'Auto-Research Workflows',
    description: 'Each workflow scaffolds a dedicated project, loads the required datasets, runs the analysis, and produces publication-ready outputs.',
  },
  {
    icon: Library,
    color: '#7c3aed',
    title: 'Hydro Literature',
    description: 'Peer-reviewed publications and a curated data-platform directory for hydrology research.',
  },
  {
    icon: Blocks,
    color: '#d97706',
    title: 'Skills Library',
    description: 'Every project shares the same installed skills — manage and inspect them once, globally.',
  },
];

interface EntryShowcaseProps {
  onDone: () => void;
}

/**
 * A short, skippable, once-per-browser walkthrough of what HydroClaw's 3 main
 * destinations do — shown above the normal Hero+workflow grid the very first
 * time someone lands on the dashboard. Stays out of the way after that (a
 * localStorage flag, not a recurring nag) — the point is a strong first
 * impression, not a permanent fixture.
 */
export const EntryShowcase: React.FC<EntryShowcaseProps> = ({ onDone }) => {
  const [beatIndex, setBeatIndex] = useState(0);

  useEffect(() => {
    if (beatIndex >= BEATS.length) {
      localStorage.setItem(STORAGE_KEY, '1');
      onDone();
      return;
    }
    const t = setTimeout(() => setBeatIndex(i => i + 1), BEAT_DURATION_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatIndex]);

  const skip = () => {
    localStorage.setItem(STORAGE_KEY, '1');
    onDone();
  };

  const beat = BEATS[Math.min(beatIndex, BEATS.length - 1)];
  const Icon = beat.icon;

  return (
    <div className="relative overflow-hidden bg-white border-b border-slate-200">
      <div className="absolute inset-0 bg-gradient-to-br from-sky-50 to-emerald-50 opacity-50" />
      <div className="relative z-10 px-8 py-14 max-w-7xl mx-auto flex flex-col items-center text-center">
        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-4xl font-extrabold tracking-tight text-slate-800 mb-8"
        >
          HydroClaw <span className="text-sky-600 font-light">Workspaces</span>
        </motion.h1>

        <AnimatePresence mode="wait">
          <motion.div
            key={beat.title}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.4 }}
            className="flex flex-col items-center gap-4 max-w-xl"
          >
            <div className="relative h-16 w-16 flex items-center justify-center">
              <motion.div
                className="absolute inset-0 rounded-2xl"
                style={{ background: beat.color }}
                animate={{ scale: [1, 1.25, 1], opacity: [0.35, 0.08, 0.35] }}
                transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
              />
              <div
                className="relative h-14 w-14 rounded-2xl flex items-center justify-center"
                style={{ background: beat.color, boxShadow: `0 4px 14px ${beat.color}55` }}
              >
                <Icon className="h-7 w-7 text-white" />
              </div>
            </div>
            <h2 className="text-lg font-bold text-slate-800">{beat.title}</h2>
            <p className="text-sm text-slate-500 leading-relaxed">{beat.description}</p>
          </motion.div>
        </AnimatePresence>

        <div className="flex items-center gap-2 mt-9">
          {BEATS.map((b, i) => (
            <span
              key={b.title}
              className="h-1.5 rounded-full transition-all"
              style={{
                width: i === beatIndex ? 20 : 6,
                background: i === beatIndex ? beat.color : '#cbd5e1',
              }}
            />
          ))}
        </div>

        <button
          onClick={skip}
          className="mt-6 text-xs font-semibold text-slate-400 hover:text-slate-600 transition-colors"
        >
          Skip
        </button>
      </div>
    </div>
  );
};
