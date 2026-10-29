import { useEffect, useMemo, useState } from 'react';
import { authenticatedFetch } from '../../utils/api';
import { queueWorkspaceQaDraft } from '../../utils/workspaceQa';

// Add a capability the method graph lacks, on this instance: written to the
// user layer (~/.hydroclaw/graph, every study) or one study's layer, after the
// graph lint and the contribution rules pass (POST /api/hydro-plan/graph/propose).
// The study's agent can draft it instead: the request goes to its chat, and it
// uses describe_capability and propose_capability.

type CapRow = { id: string; family: string; familyLabel: string };
type Domain = { id: string; label: string; capabilities: CapRow[] };
type Study = { name: string; displayName: string; fullPath: string };
type Finding = { where?: string; file?: string; error?: string; warning?: string };
type Result = { ok: boolean; written?: string | null; error?: string; errors?: Finding[]; warnings?: Finding[]; next?: string };

const VALIDATION = [
  ['published', 'Published table or product'], ['check_values', 'Published check values'],
  ['package_tests', 'Package test fixtures'], ['cross_implementation', 'Two independent implementations'],
] as const;

/** "name: signature" per line; "(optional)" at the end marks an optional input. */
function ports(text: string) {
  const out: Record<string, string | { type: string; optional: true }> = {};
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^([A-Za-z_]\w*)\s*:\s*(.+?)(\s*\(optional\))?$/);
    if (m) out[m[1]] = m[3] ? { type: m[2], optional: true } : m[2];
  }
  return out;
}

const field = 'w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-[13px] outline-none focus:border-primary';
const label = 'hc-caps mb-1 block text-[11px] text-muted-foreground';

export default function AddCapability() {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [studies, setStudies] = useState<Study[]>([]);
  const [where, setWhere] = useState<'user' | 'project'>('user');
  const [study, setStudy] = useState('');
  const [f, setF] = useState({
    domain: '', newDomain: '', family: '', newFamily: '', newFamilyLabel: '',
    id: '', name: '', inputs: '', outputs: '', needsData: '',
    methodId: '', methodLabel: '', procedure: '', refKey: '', refDoi: '', refCite: '',
    runtime: 'python', pkg: '', fn: '', valKind: 'published', valSource: '', variables: '',
  });
  const [describe, setDescribe] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  useEffect(() => {
    authenticatedFetch('/api/hydro-plan/graph?index=1').then((r) => r.json()).then((d) => setDomains(d.domains || [])).catch(() => {});
    authenticatedFetch('/api/projects').then((r) => r.json()).then((d) => setStudies(Array.isArray(d) ? d : d.projects || [])).catch(() => {});
  }, []);

  const domain = f.domain === '__new' ? f.newDomain.trim() : f.domain;
  const families = useMemo(() => {
    const d = domains.find((x) => x.id === f.domain);
    return [...new Map((d?.capabilities || []).map((c) => [c.family, c.familyLabel])).entries()];
  }, [domains, f.domain]);
  const family = f.family === '__new' ? f.newFamily.trim() : f.family;
  const studyPath = studies.find((s) => s.name === study)?.fullPath;

  const proposal = () => {
    const variables = Object.fromEntries(f.variables.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0])
      .map(([id, l, units, cf]) => [id, { label: l, units, ...(cf ? { cf } : {}) }]));
    return {
      layer: where, ...(where === 'project' ? { projectPath: studyPath } : {}),
      domain, ...(f.domain === '__new' ? { label: f.newDomain } : {}),
      ...(f.family === '__new' ? { families: { [family]: f.newFamilyLabel || family } } : {}),
      ...(Object.keys(variables).length ? { variables } : {}),
      capabilities: { [f.id.trim()]: { label: f.name, family, in: ports(f.inputs), out: ports(f.outputs), ...(f.needsData ? { needs_data: f.needsData } : {}) } },
      methods: { [f.methodId.trim()]: {
        capability: f.id.trim(), label: f.methodLabel, procedure: f.procedure, references: f.refKey ? [f.refKey.trim()] : [],
        implementations: f.pkg && f.fn ? [{ runtime: f.runtime, package: f.pkg, function: f.fn }] : [],
        validation: f.valSource ? [{ kind: f.valKind, source: f.valSource }] : [],
      } },
      ...(f.refKey ? { references: { [f.refKey.trim()]: { ...(/^10\./.test(f.refDoi) ? { doi: f.refDoi.trim() } : { url: f.refDoi.trim() }), cite: f.refCite } } } : {}),
    };
  };

  const submit = async (dryRun: boolean) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await authenticatedFetch('/api/hydro-plan/graph/propose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...proposal(), dryRun }) });
      setResult(await r.json());
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const askAgent = () => {
    const s = studies.find((x) => x.name === study);
    if (!s || !describe.trim()) return;
    queueWorkspaceQaDraft(s.name, [
      `Add a capability to HydroClaw's method graph${where === 'user' ? ' for every study on this instance (propose_capability layer "user")' : ' for this study'}: ${describe.trim()}`,
      '',
      '1. Check it is not there already (find_tools, describe_capability on the closest capabilities).',
      '2. Draft the capability and at least one method as CONTRIBUTING.md asks: inputs that name their variables, a procedure in a few sentences, a reference you have looked up (DOI), a source of reference values, and package functions if any exist.',
      '3. Call propose_capability with dry_run true, fix every error, then call it without dry_run.',
      '4. Tell me what was added and what is still missing (a data source, an implementation).',
    ].join('\n'));
    window.dispatchEvent(new CustomEvent('hydroclaw:open-study', { detail: { name: s.name } }));
  };

  const ready = domain && family && f.id && f.name && f.inputs && f.outputs && f.methodId && f.methodLabel && (where === 'user' || studyPath);
  const findings = [...(result?.errors || []).map((e) => ({ ...e, bad: true })), ...(result?.warnings || []).map((w) => ({ ...w, bad: false }))];

  return (
    <div className="h-full overflow-y-auto px-8 py-5">
      <div className="max-w-4xl space-y-6">
        <p className="text-[13px] text-muted-foreground">
          Add a capability the graph does not have. It is checked against the same rules as a contribution to HydroClaw
          (CONTRIBUTING.md) and saved only when it passes; the planner can use it at once. To share it with everyone, open a pull request
          with the saved entries.
        </p>

        <section className="grid gap-4 md:grid-cols-2">
          <div>
            <span className={label}>Save to</span>
            <div className="flex gap-4 text-[13px]">
              <label className="flex items-center gap-1.5"><input type="radio" checked={where === 'user'} onChange={() => setWhere('user')} />This instance (every study)</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={where === 'project'} onChange={() => setWhere('project')} />One study</label>
            </div>
            <p className="mt-1 font-mono text-[10.5px] text-muted-foreground">{where === 'user' ? '~/.hydroclaw/graph/domains/' : '<study>/.hydroclaw/graph/domains/'}{domain || '<domain>'}.json</p>
          </div>
          <div>
            <span className={label}>Study {where === 'user' ? '(only for drafting with its agent)' : ''}</span>
            <select className={field} value={study} onChange={(e) => setStudy(e.target.value)}>
              <option value="">Choose a study</option>
              {studies.map((s) => <option key={s.name} value={s.name}>{s.displayName || s.name}</option>)}
            </select>
          </div>
        </section>

        <section className="rounded-sm border border-border p-4">
          <h3 className="mb-1 text-sm font-semibold">Draft it with the agent</h3>
          <p className="mb-2 text-[12px] text-muted-foreground">Describe what you need. The request opens in the study's agent, which checks the graph, looks up references, drafts the entries and saves them when the checks pass.</p>
          <textarea className={`${field} h-20`} value={describe} onChange={(e) => setDescribe(e.target.value)}
            placeholder="Marine cold-spell detection from daily sea surface temperature (Schlegel et al. 2021), with duration and intensity per event." />
          <button disabled={!study || !describe.trim()} onClick={askAgent}
            className="mt-2 rounded-sm bg-primary px-3 py-1.5 text-[12.5px] text-primary-foreground disabled:opacity-40">Send to the study's agent</button>
          {!study && <span className="ml-3 text-[11.5px] text-muted-foreground">Choose a study first.</span>}
        </section>

        <h3 className="text-sm font-semibold">Or write it here</h3>
        <section className="grid gap-4 md:grid-cols-2">
          <div>
            <span className={label}>Domain</span>
            <select className={field} value={f.domain} onChange={set('domain')}>
              <option value="">Choose</option>
              {domains.map((d) => <option key={d.id} value={d.id}>{d.label.split(':')[0]}</option>)}
              <option value="__new">New domain…</option>
            </select>
            {f.domain === '__new' && <input className={`${field} mt-1.5`} placeholder="domain id, e.g. groundwater" value={f.newDomain} onChange={set('newDomain')} />}
          </div>
          <div>
            <span className={label}>Family</span>
            <select className={field} value={f.family} onChange={set('family')} disabled={!f.domain}>
              <option value="">Choose</option>
              {families.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
              <option value="__new">New family…</option>
            </select>
            {f.family === '__new' && (
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <input className={field} placeholder="id, e.g. sst" value={f.newFamily} onChange={set('newFamily')} />
                <input className={field} placeholder="label" value={f.newFamilyLabel} onChange={set('newFamilyLabel')} />
              </div>
            )}
          </div>
          <div><span className={label}>Capability id</span><input className={`${field} font-mono`} placeholder="sst.marine_coldspells" value={f.id} onChange={set('id')} /></div>
          <div><span className={label}>Label</span><input className={field} placeholder="Marine cold-spell detection and metrics" value={f.name} onChange={set('name')} /></div>
          <div>
            <span className={label}>Inputs (one per line: name: signature)</span>
            <textarea className={`${field} h-20 font-mono text-[12px]`} placeholder="file: series<daily,$s>[sea_surface_temperature]" value={f.inputs} onChange={set('inputs')} />
          </div>
          <div>
            <span className={label}>Outputs</span>
            <textarea className={`${field} h-20 font-mono text-[12px]`} placeholder="events: events<event,$s>[sea_surface_temperature]" value={f.outputs} onChange={set('outputs')} />
          </div>
          <div className="md:col-span-2">
            <span className={label}>Missing data source (only if no dataset in the catalog provides an input)</span>
            <input className={field} placeholder="daily SST at the site, e.g. NOAA OISST v2.1" value={f.needsData} onChange={set('needsData')} />
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div><span className={label}>Method id</span><input className={`${field} font-mono`} placeholder="coldspell.hobday" value={f.methodId} onChange={set('methodId')} /></div>
          <div><span className={label}>Method label</span><input className={field} value={f.methodLabel} onChange={set('methodLabel')} /></div>
          <div className="md:col-span-2">
            <span className={label}>Procedure (the rules the method follows, in a few sentences)</span>
            <textarea className={`${field} h-24`} value={f.procedure} onChange={set('procedure')} />
          </div>
          <div><span className={label}>Reference key</span><input className={`${field} font-mono`} placeholder="schlegel2021coldspells" value={f.refKey} onChange={set('refKey')} /></div>
          <div><span className={label}>DOI or URL</span><input className={field} placeholder="10.1016/j.pocean.2021.102684" value={f.refDoi} onChange={set('refDoi')} /></div>
          <div className="md:col-span-2"><span className={label}>Citation</span><input className={field} value={f.refCite} onChange={set('refCite')} /></div>
          <div>
            <span className={label}>Implementation (optional)</span>
            <div className="grid gap-1.5 sm:grid-cols-[6rem_1fr_1.4fr]">
              <select className={field} value={f.runtime} onChange={set('runtime')}><option value="python">Python</option><option value="r">R</option><option value="node">JavaScript</option></select>
              <input className={field} placeholder="package" value={f.pkg} onChange={set('pkg')} />
              <input className={`${field} font-mono`} placeholder="function" value={f.fn} onChange={set('fn')} />
            </div>
          </div>
          <div>
            <span className={label}>Reference values come from</span>
            <div className="grid gap-1.5 sm:grid-cols-[11rem_1fr]">
              <select className={field} value={f.valKind} onChange={set('valKind')}>{VALIDATION.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input className={field} placeholder="source" value={f.valSource} onChange={set('valSource')} />
            </div>
          </div>
          <div className="md:col-span-2">
            <span className={label}>New variables (optional; one per line: id | label | units | CF standard name)</span>
            <textarea className={`${field} h-14 font-mono text-[12px]`} placeholder="coldspell_intensity | Cold-spell intensity below threshold | K" value={f.variables} onChange={set('variables')} />
          </div>
        </section>

        <div className="flex items-center gap-2">
          <button disabled={!ready || busy} onClick={() => submit(true)} className="rounded-sm border border-border px-3 py-1.5 text-[12.5px] disabled:opacity-40">Check</button>
          <button disabled={!ready || busy} onClick={() => submit(false)} className="rounded-sm bg-primary px-3 py-1.5 text-[12.5px] text-primary-foreground disabled:opacity-40">Save</button>
          {!ready && <span className="text-[11.5px] text-muted-foreground">Fill in the domain, family, capability, inputs, outputs and method{where === 'project' ? ', and choose a study' : ''}.</span>}
        </div>

        {result && (
          <section className={`rounded-sm border p-3 text-[12.5px] ${result.ok ? 'border-emerald-500/60' : 'border-rose-500/60'}`}>
            <p className="font-medium text-foreground">{result.ok ? (result.written ? `Saved to ${result.written}` : 'All checks pass.') : result.error || 'Not saved: fix these first.'}</p>
            {findings.length > 0 && (
              <ul className="mt-2 space-y-1">
                {findings.map((x, i) => (
                  <li key={i} className={x.bad ? 'text-rose-700 dark:text-rose-300' : 'text-muted-foreground'}>
                    {x.bad ? '✗' : '!'} <span className="font-mono text-[11px]">{x.where || x.file}</span>: {x.error || x.warning}
                  </li>
                ))}
              </ul>
            )}
            {result.next && <p className="mt-2 text-muted-foreground">{result.next}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
