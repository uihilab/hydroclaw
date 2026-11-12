import { useEffect, useState } from 'react';
import { authenticatedFetch } from '../../utils/api';
import AddCapability from './AddCapability';
import AgentSkills from './AgentSkills';
import MethodGraphView from './MethodGraphView';
import RunnableSkills from './RunnableSkills';

// The global library. The method graph is what HydroClaw can compute (typed
// capabilities, their methods and package implementations); runnable skills
// wrap single implementations; agent procedures are instructions the agent
// reads to choose and report methods. Capabilities can be added here.
type Tab = 'graph' | 'add' | 'runnable' | 'procedures';
const TABS: [Tab, string, string][] = [
  ['graph', 'Method graph', 'What HydroClaw can compute: capabilities, their methods and implementations, and how data reaches them.'],
  ['add', 'Add a capability', 'Add what the graph lacks, on this instance or in one study, by hand or with the agent.'],
  ['runnable', 'Runnable methods', 'What a plan step runs without agent-written code: package calls, library scripts and skills, with what each was tested on.'],
  ['procedures', 'Agent procedures', 'Instructions the agent reads to choose methods, check assumptions and report; they compute nothing.'],
];

export default function MethodsAndSkills() {
  const [tab, setTab] = useState<Tab>('graph');
  const [focus, setFocus] = useState<string | undefined>();
  // Built-in and instance capabilities always show; a study adds its own layer.
  const [studies, setStudies] = useState<{ name: string; displayName: string; fullPath: string }[]>([]);
  const [study, setStudy] = useState('');
  useEffect(() => {
    authenticatedFetch('/api/projects').then((r) => r.json()).then((d) => setStudies(Array.isArray(d) ? d : d.projects || [])).catch(() => {});
  }, []);
  const projectPath = studies.find((s) => s.name === study)?.fullPath;
  const tabClass = (on: boolean) => `hc-link ${on ? 'font-semibold !text-foreground' : ''}`;
  const open = (id: string) => { setFocus(id); setTab('graph'); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="hc-caps flex flex-wrap items-baseline gap-x-5 gap-y-2 border-b border-border px-4 py-2.5 text-[13px] md:flex-nowrap md:px-6">
        {TABS.map(([id, name]) => <button key={id} className={`whitespace-nowrap ${tabClass(tab === id)}`} onClick={() => setTab(id)}>{name}</button>)}
        <span className="ml-2 hidden min-w-0 flex-1 truncate normal-case text-[12.5px] text-muted-foreground md:block">{TABS.find(([id]) => id === tab)?.[2]}</span>
        {(tab === 'graph' || tab === 'runnable') && (
          <select value={study} onChange={(e) => setStudy(e.target.value)} title="Also show what one study added"
            className="w-full rounded-sm border border-border bg-background px-2 py-0.5 normal-case text-[12px] text-foreground md:w-auto md:max-w-56">
            <option value="">Built in and this instance</option>
            {studies.map((s) => <option key={s.name} value={s.name}>+ {s.displayName || s.name}</option>)}
          </select>
        )}
      </div>
      <div className="hc-flat min-h-0 flex-1 overflow-hidden">
        {tab === 'graph' && <MethodGraphView focus={focus} projectPath={projectPath} />}
        {tab === 'add' && <AddCapability />}
        {tab === 'runnable' && <RunnableSkills onCapability={open} projectPath={projectPath} />}
        {tab === 'procedures' && <AgentSkills onCapability={open} />}
      </div>
    </div>
  );
}
