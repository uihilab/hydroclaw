import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Image as ImageIcon, MessageSquare, Pencil, Send, X } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// Writing the manuscript with the user, one section at a time: the paper as it
// changes (refreshed every few seconds, with the agent's edits marked), the
// sections editable in place, and notes on any section or figure that the
// agent addresses and answers (Reporting/paper/notes.json). The agent drafts
// the study area and data, methods and results from the facts sheet when the
// user asks; the rest is the author's. A section counts once the user approves
// it, and approval lapses when its text changes.

type Section = {
  id: string; title: string; editable: boolean; open: boolean; text: string; placeholder: string | null;
  owner: 'agent' | 'author' | 'records'; approved: boolean; stale?: boolean; unchecked: string[] | null;
  style?: { rule: string; excerpt: string; fix: string }[];
  words?: number; targetWords?: number | null;
};
type Figure = { id: string; caption: string; path: string; modified: number };
type Note = { id: string; target: string; text: string; status: 'open' | 'addressed' | 'dismissed'; reply: string | null; at: string };
type Paper = { exists: boolean; modified?: number; sections?: Section[]; figures?: Figure[]; notes?: Note[]; facts?: boolean; targetWords?: number | null };

const POLL_MS = 4000;

// House-style rules the server checks (server/utils/manuscriptStyle.js).
const STYLE_RULES: Record<string, string> = {
  A: 'Abstract', B: 'Section pointer', C: 'Colon or run-in label', D: 'Verdict then reason', E: 'Short sentence',
  F: 'List', W: 'Word to avoid', S: 'Software in the text', N: 'Number or unit', R: 'Repeats another section', P: 'Figure-first opening',
};

/** Word-level diff (LCS) of two texts, as runs of kept, added and removed words. */
function diffWords(a: string, b: string) {
  const x = a.split(/(\s+)/);
  const y = b.split(/(\s+)/);
  if (x.length * y.length > 4_000_000) return [{ kind: 'add' as const, text: b }];
  const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { kind: 'same' | 'add' | 'del'; text: string }[] = [];
  const push = (kind: 'same' | 'add' | 'del', text: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text; else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { push('same', x[i]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) push('del', x[i++]); else push('add', y[j++]);
  }
  while (i < x.length) push('del', x[i++]);
  while (j < y.length) push('add', y[j++]);
  return out;
}

export default function ManuscriptWorkspace({ projectPath, askAgent, fileUrl }: {
  projectPath: string; askAgent: (prompt: string) => void; fileUrl: (p: string) => string;
}) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  // Text of each section before its latest change, to show what changed.
  const [before, setBefore] = useState<Record<string, string>>({});
  const [showChanges, setShowChanges] = useState(true);
  const last = useRef<Record<string, string> | null>(null);

  const load = useCallback(async () => {
    try {
      const d: Paper = await authenticatedFetch(`/api/hydro-plan/manuscript?projectPath=${encodeURIComponent(projectPath)}`).then((r) => r.json());
      setPaper(d);
      const now = Object.fromEntries((d.sections || []).map((s) => [s.id, s.text]));
      if (last.current) {
        const prev = last.current;
        const changed = Object.keys(now).filter((id) => prev[id] !== undefined && prev[id] !== now[id]);
        if (changed.length) setBefore((b) => ({ ...b, ...Object.fromEntries(changed.map((id) => [id, prev[id]])) }));
      }
      last.current = now;
      setSelected((s) => s || d.sections?.find((x) => x.open)?.id || d.sections?.[0]?.id || null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectPath]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const section = paper?.sections?.find((s) => s.id === selected) || null;
  const figure = paper?.figures?.find((f) => `fig:${f.id}` === selected) || null;
  const target = section?.id || (figure ? `fig:${figure.id}` : '');
  const notes = useMemo(() => (paper?.notes || []).filter((n) => n.target === target), [paper, target]);
  const openNotes = notes.filter((n) => n.status === 'open');
  const count = (t: string) => (paper?.notes || []).filter((n) => n.target === t && n.status === 'open').length;

  const saveSection = async () => {
    if (!section) return;
    const r = await authenticatedFetch('/api/hydro-plan/manuscript/section', { method: 'PUT', body: JSON.stringify({ projectPath, id: section.id, text: draft }) }).then((x) => x.json());
    if (r.error) { setError(r.error); return; }
    last.current = Object.fromEntries((r.sections || []).map((s: Section) => [s.id, s.text]));
    setPaper(r);
    setEditing(null);
  };

  const approve = async (approved: boolean) => {
    if (!section) return;
    const r = await authenticatedFetch('/api/hydro-plan/manuscript/approve', { method: 'PUT', body: JSON.stringify({ projectPath, id: section.id, approved }) }).then((x) => x.json());
    if (r.error) { setError(r.error); return; }
    setPaper(r);
  };

  const addNote = async () => {
    if (!note.trim() || !target) return;
    const r = await authenticatedFetch('/api/hydro-plan/manuscript/notes', { method: 'POST', body: JSON.stringify({ projectPath, target, text: note }) }).then((x) => x.json());
    if (r.error) { setError(r.error); return; }
    setNote('');
    load();
  };

  const setStatus = async (id: string, status: Note['status']) => {
    await authenticatedFetch('/api/hydro-plan/manuscript/notes', { method: 'POST', body: JSON.stringify({ projectPath, id, status }) });
    load();
  };

  const notesFile = 'Reporting/paper/notes.json';
  const listNotes = openNotes.map((n) => `- [${n.id}] ${n.text}`).join('\n');
  const draftPrompt = (s: Section) => [
    // The agent's sections read only their part of the facts (hydro get_facts), not all of facts.md.
    ['data', 'methods', 'results'].includes(s.id)
      ? `Draft only the ${s.title} section from the facts hydro get_facts {section: "${s.id}"} returns (not the whole facts.md) and save it with hydro write_section (section ${s.id}).`
      : `Draft only the ${s.title} section from the facts hydro get_facts {section: "all"} returns and save it with hydro write_section (section ${s.id}).`,
    `Follow the hydro-paper-writing skill: its guide for this section and its writing rules. Aim for about ${s.targetWords ? s.targetWords.toLocaleString() : 'the target number of'} words.`,
    'Cite with the keys the facts give (the paper is formatted in APA 7), and do not mention HydroClaw, scripts, run records or file paths (the availability sections cover them).',
    'Use only numbers in those facts, in the study\'s units; embed figures with the snippets it gives and write each caption. Do not change any other section.',
    'Then stop and tell me in two or three lines what you wrote and what you are unsure about, so I can review and approve it.',
  ].join('\n');
  const stylePrompt = (s: Section) => [
    `Fix the house-style issues in the ${s.title} section (hydro write_section returns them as styleIssues; the Manuscript page lists ${s.style?.length || 0}).`,
    'Follow the writing rules of the hydro-paper-writing skill. Rewrite only the sentences concerned, keep every number and citation, and change no other section.',
    'Save with hydro write_section and repeat until no issues remain, then tell me in one or two lines what changed.',
  ].join('\n');
  const revisePrompt = (label: string) => [
    `Revise ${label} following my open notes (target "${target}" in ${notesFile}):`,
    listNotes,
    figure
      ? `Regenerate the figure with the same file name (${figure.path}) so the manuscript picks it up; change nothing else.`
      : `Change only the ${section?.title} section (between its SLOT markers).`,
    `For each note, set "status": "addressed" and a one-line "reply" in ${notesFile} saying what you changed, or why not.`,
    'Then stop for my review.',
  ].join('\n');

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!paper) return <p className="text-sm text-muted-foreground">Loading the manuscript…</p>;
  if (!paper.exists) return null;

  return (
    <div className="grid min-h-[30rem] grid-cols-1 border-t border-border cq-lg:grid-cols-[13rem_minmax(0,1fr)_18rem]">
      <nav className="max-h-56 space-y-0.5 overflow-y-auto border-b border-border py-3 pr-3 cq-lg:max-h-none cq-lg:overflow-visible cq-lg:border-b-0 cq-lg:border-r">
        <div className="hc-caps mb-1 flex items-baseline justify-between text-[11px] text-muted-foreground/80">
          <span>Sections</span>
          {paper.targetWords ? <span className="normal-case" title="Words written in the sections, against the target length">{(paper.sections || []).reduce((n, x) => n + (x.words || 0), 0).toLocaleString()} / {paper.targetWords.toLocaleString()} words</span> : null}
        </div>
        {paper.sections!.map((s) => (
          <button key={s.id} onClick={() => { setSelected(s.id); setEditing(null); }}
            className={`flex w-full items-center gap-2 border-l-2 py-1 pl-2 text-left text-[13px] ${selected === s.id ? 'border-primary font-semibold text-foreground' : 'border-transparent text-foreground/85 hover:border-border'}`}>
            <span className="min-w-0 flex-1 truncate">{s.title}</span>
            {s.targetWords && !s.open ? <span className="text-[10.5px] tabular-nums text-muted-foreground" title="Words written, against the section's target">{(s.words || 0).toLocaleString()}/{s.targetWords.toLocaleString()}</span> : null}
            {s.open && <span className="rounded-sm bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">{s.owner === 'agent' ? 'to draft' : 'yours'}</span>}
            {!s.open && s.owner !== 'records' && (s.approved
              ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Approved" />
              : <span className="rounded-sm bg-muted px-1 text-[10px] text-muted-foreground">to review</span>)}
            {before[s.id] !== undefined && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Changed since you opened this page" />}
            {count(s.id) > 0 && <span className="text-[10.5px] text-muted-foreground">{count(s.id)}</span>}
          </button>
        ))}
        {paper.figures!.length > 0 && <div className="hc-caps mb-1 mt-4 text-[11px] text-muted-foreground/80">Figures</div>}
        {paper.figures!.map((f, i) => (
          <button key={f.id} onClick={() => { setSelected(`fig:${f.id}`); setEditing(null); }}
            className={`flex w-full items-center gap-2 border-l-2 py-1 pl-2 text-left text-[13px] ${selected === `fig:${f.id}` ? 'border-primary font-semibold text-foreground' : 'border-transparent text-foreground/85 hover:border-border'}`}>
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">Figure {i + 1}</span>
            {count(`fig:${f.id}`) > 0 && <span className="text-[10.5px] text-muted-foreground">{count(`fig:${f.id}`)}</span>}
          </button>
        ))}
      </nav>

      <main className="min-w-0 px-0 py-3 cq-lg:px-6">
        {section && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-base font-semibold text-foreground">{section.title}</h3>
              {before[section.id] !== undefined && editing !== section.id && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} />Show changes
                </label>
              )}
              {section.editable && editing !== section.id && (
                <button onClick={() => { setEditing(section.id); setDraft(section.text); }} className="flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-xs hover:bg-muted"><Pencil className="h-3.5 w-3.5" />Edit</button>
              )}
              {section.open && section.owner === 'agent' && (
                <button onClick={() => askAgent(draftPrompt(section))} className="flex items-center gap-1 rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground"><Send className="h-3.5 w-3.5" />Draft with the agent</button>
              )}
              {!section.open && section.owner !== 'records' && editing !== section.id && (
                <button onClick={() => approve(!section.approved)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-xs ${section.approved ? 'border border-border hover:bg-muted' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}>
                  <Check className="h-3.5 w-3.5" />{section.approved ? 'Approved · withdraw' : 'Approve'}
                </button>
              )}
              {openNotes.length > 0 && (
                <button onClick={() => askAgent(revisePrompt(`the ${section.title} section`))} className="flex items-center gap-1 rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground"><Send className="h-3.5 w-3.5" />Revise with my {openNotes.length} note{openNotes.length > 1 ? 's' : ''}</button>
              )}
            </div>
            {!section.editable && <p className="mb-3 text-xs text-muted-foreground">Built from the run records and rebuilt when the manuscript is re-assembled. Leave a note to change it.</p>}
            {section.owner === 'author' && section.open && <p className="mb-3 text-xs text-muted-foreground">Your section. Write it here; the agent can help when you ask in the chat.</p>}
            {!section.open && section.stale && (
              <p className="mb-3 rounded-sm border border-amber-500/60 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                Written before the latest results. Check it against the facts sheet; saving it, or approving it again, marks it current.
              </p>
            )}
            {!section.open && section.unchecked && section.unchecked.length > 0 && (
              <p className="mb-3 rounded-sm border border-amber-500/60 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                Numbers not found in the run records: {section.unchecked.join(', ')}. Check them before approving.
              </p>
            )}
            {!section.open && section.style && section.style.length > 0 && (
              <details className="mb-3 rounded-sm border border-border bg-muted/40 px-2 py-1.5 text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  {section.style.length} house-style issue{section.style.length > 1 ? 's' : ''} (short sentences, software in the text, over-precise numbers, repetition…)
                </summary>
                <ul className="mt-1.5 space-y-1">
                  {section.style.slice(0, 25).map((x, i) => (
                    <li key={i}><span className="font-medium text-foreground">{STYLE_RULES[x.rule] || x.rule}</span>: {x.excerpt} <span className="text-muted-foreground">({x.fix})</span></li>
                  ))}
                </ul>
                <button onClick={() => askAgent(stylePrompt(section))} className="mt-2 flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-xs hover:bg-muted"><Send className="h-3.5 w-3.5" />Ask the agent to fix them</button>
              </details>
            )}
            {editing === section.id ? (
              <div className="space-y-2">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="h-[26rem] w-full rounded-sm border border-border bg-background p-3 font-mono text-[12.5px] leading-relaxed outline-none focus:border-primary" />
                <div className="flex gap-2">
                  <button onClick={saveSection} className="flex items-center gap-1 rounded-sm bg-primary px-2.5 py-1 text-xs text-primary-foreground"><Check className="h-3.5 w-3.5" />Save</button>
                  <button onClick={() => setEditing(null)} className="flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 text-xs"><X className="h-3.5 w-3.5" />Cancel</button>
                </div>
              </div>
            ) : section.open ? (
              <p className="text-sm italic text-muted-foreground">Not written yet{section.placeholder ? `: ${section.placeholder}` : ''}.</p>
            ) : before[section.id] !== undefined && showChanges ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {diffWords(before[section.id], section.text).map((d, k) => (
                  <span key={k} className={d.kind === 'add' ? 'bg-emerald-100 dark:bg-emerald-900/40' : d.kind === 'del' ? 'bg-rose-100 text-rose-700 line-through dark:bg-rose-900/40 dark:text-rose-300' : ''}>{d.text}</span>
                ))}
              </p>
            ) : (
              <article className="prose prose-sm max-w-none dark:prose-invert prose-code:before:content-none prose-code:after:content-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{section.text}</ReactMarkdown>
              </article>
            )}
          </>
        )}
        {figure && (
          <>
            <div className="mb-3 flex items-center gap-2">
              <h3 className="mr-auto text-base font-semibold text-foreground">{figure.caption || figure.id}</h3>
              {openNotes.length > 0 && (
                <button onClick={() => askAgent(revisePrompt(`figure ${figure.id}`))} className="flex items-center gap-1 rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground"><Send className="h-3.5 w-3.5" />New version with my {openNotes.length} note{openNotes.length > 1 ? 's' : ''}</button>
              )}
            </div>
            {/* The file's modified time busts the browser cache when the agent regenerates it. */}
            <img src={`${fileUrl(figure.path)}&v=${figure.modified}`} alt={figure.caption} className="max-h-[32rem] w-auto border border-border bg-white" />
            <p className="mt-2 font-mono text-[11px] text-muted-foreground">{figure.path}</p>
          </>
        )}
      </main>

      <aside className="border-t border-border py-3 cq-lg:border-l cq-lg:border-t-0 cq-lg:pl-4">
        <div className="hc-caps mb-2 text-[11px] text-muted-foreground/80">Notes</div>
        <div className="space-y-2">
          {notes.map((n) => (
            <div key={n.id} className={`rounded-sm border p-2 text-[12.5px] ${n.status === 'open' ? 'border-amber-500/60' : 'border-border opacity-75'}`}>
              <p className="text-foreground">{n.text}</p>
              {n.reply && <p className="mt-1 border-l-2 border-primary pl-2 text-muted-foreground">{n.reply}</p>}
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>{n.status}</span>
                {n.status === 'open' && <button className="hover:text-foreground" onClick={() => setStatus(n.id, 'dismissed')}>Dismiss</button>}
                {n.status !== 'open' && <button className="hover:text-foreground" onClick={() => setStatus(n.id, 'open')}>Reopen</button>}
              </div>
            </div>
          ))}
          {!notes.length && <p className="text-[12px] text-muted-foreground">No notes on this {figure ? 'figure' : 'section'} yet.</p>}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={figure ? 'e.g. log scale on the x axis, larger labels' : 'e.g. cite the Bulletin 17C comparison here; shorten the second paragraph'}
          className="mt-3 h-24 w-full rounded-sm border border-border bg-background p-2 text-[12.5px] outline-none focus:border-primary" />
        <button onClick={addNote} disabled={!note.trim()} className="mt-1 flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 text-xs hover:bg-muted disabled:opacity-40"><MessageSquare className="h-3.5 w-3.5" />Add note</button>
      </aside>
    </div>
  );
}
