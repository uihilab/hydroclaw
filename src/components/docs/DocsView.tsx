import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { authenticatedFetch } from '../../utils/api';

// The user guide (docs/guide/*.md in the repository), read in the app. Links
// between guide pages stay on this page; other links open in a new tab.

type Page = { name: string; title: string };

export default function DocsView() {
  const [pages, setPages] = useState<Page[]>([]);
  const [current, setCurrent] = useState(() => (window as Window & { __hcGuidePage?: string }).__hcGuidePage || 'index');
  useEffect(() => {
    delete (window as Window & { __hcGuidePage?: string }).__hcGuidePage;
    const on = (e: Event) => { const page = (e as CustomEvent<{ page?: string }>).detail?.page; if (page) setCurrent(page); };
    window.addEventListener('hydroclaw:open-guide', on);
    return () => window.removeEventListener('hydroclaw:open-guide', on);
  }, []);
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    authenticatedFetch('/api/docs').then((r) => r.json()).then((list) => {
      if (!Array.isArray(list)) throw new Error(list?.error || 'Could not list the guide');
      setPages(list);
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setMarkdown('');
    authenticatedFetch(`/api/docs/${current}`).then((r) => r.json())
      .then((d) => { if (d.error) throw new Error(d.error); setMarkdown(d.markdown); })
      .catch((e) => setError(e.message));
    document.getElementById('hc-docs-main')?.scrollTo(0, 0);
  }, [current]);

  if (error) return <p className="p-6 text-[13px] text-destructive">{error}</p>;
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className="border-b border-border px-4 py-2 md:hidden">
        <select value={current} onChange={(e) => setCurrent(e.target.value)} aria-label="Guide page"
          className="w-full rounded-sm border border-border bg-background px-2 py-1.5 text-[13px] text-foreground">
          {pages.map((p) => <option key={p.name} value={p.name}>{p.name === 'index' ? 'Overview' : p.title}</option>)}
        </select>
      </div>
      <nav className="hidden w-64 shrink-0 overflow-y-auto border-r border-border px-5 py-4 md:block">
        <div className="hc-caps mb-2 text-[11px] text-muted-foreground/80">Guide</div>
        {pages.map((p) => (
          <button key={p.name} onClick={() => setCurrent(p.name)}
            className={`block w-full border-l-2 py-1.5 pl-2.5 text-left text-[13px] ${current === p.name ? 'border-primary font-semibold text-foreground' : 'border-transparent text-foreground/85 hover:border-border'}`}>
            {p.name === 'index' ? 'Overview' : p.title}
          </button>
        ))}
        <p className="mt-6 text-[11.5px] text-muted-foreground">
          These pages are <code>docs/guide/</code> in the repository. Contributing: <code>CONTRIBUTING.md</code>.
        </p>
      </nav>
      <main id="hc-docs-main" className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 md:px-10 md:py-6">
        <article className="prose prose-sm mx-auto max-w-3xl dark:prose-invert prose-headings:font-semibold prose-a:text-primary prose-code:before:content-none prose-code:after:content-none prose-pre:rounded-sm prose-table:block prose-table:overflow-x-auto">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
            a: ({ href = '', children }) => {
              const page = href.match(/^([a-z0-9-]+)\.md(#.*)?$/)?.[1];
              if (page) return <a href={`#${page}`} onClick={(e) => { e.preventDefault(); setCurrent(page); }}>{children}</a>;
              return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            },
          }}>{markdown}</ReactMarkdown>
        </article>
      </main>
    </div>
  );
}
