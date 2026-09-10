import { useEffect, useState, useCallback } from 'react';
import { api } from '../../../utils/api';
import type { Project } from '../../../types/app';

type ProjectFileNode = {
  name: string;
  type: 'file' | 'directory';
  path?: string;
  children?: ProjectFileNode[];
};

export type ClaimRecord = {
  relativePath: string;
  skillId: string;
  ranAt: string;
  claimResult: Record<string, unknown>;
};

export type SwarmTaskClaim = {
  taskId: string | number;
  skill: string;
  status: string;
  claims: { passed: string[]; failed: string[]; valid: boolean } | null;
};

export type SwarmSessionSummary = {
  swarmId: string;
  objective: string;
  status: string;
  tasks: SwarmTaskClaim[];
};

export type ManuscriptReview = {
  reviewedAt?: string;
  manuscriptPath?: string;
  sections?: { name: string; present: boolean }[];
  citationIssues?: { citation: string; issue: string }[];
  claimsBacked?: { checked: number; backed: number; unbacked: { claim: string; reason: string }[] };
  overallReady?: boolean;
  notes?: string;
};

type UseEvaluationDataResult = {
  claims: ClaimRecord[];
  swarmSessions: SwarmSessionSummary[];
  manuscriptReview: ManuscriptReview | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
};

function toRelativePath(absolutePath: string, projectRoot: string) {
  const normalizedPath = absolutePath.replace(/\\/g, '/').trim();
  const normalizedRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '');

  if (normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return normalizedPath.slice(normalizedRoot.length + 1);
  }

  return normalizedPath.replace(/^\/+/, '');
}

// Matches Simulation/analysis/claims/<skillId>_<timestamp>.json (see
// _persistClaimResult in server/routes/hydro-fetch.js).
const CLAIMS_FILE_PATTERN = /^Simulation\/analysis\/claims\/.+\.json$/;
const REVIEW_RESULT_PATH = 'Reporting/paper/review_result.json';

function findFiles(nodes: ProjectFileNode[], projectRoot: string, pattern: RegExp): string[] {
  const matches: string[] = [];

  const visit = (items: ProjectFileNode[]) => {
    items.forEach((item) => {
      if (item.type === 'directory' && Array.isArray(item.children)) {
        visit(item.children);
        return;
      }
      if (item.type !== 'file' || !item.path) {
        return;
      }
      const relativePath = toRelativePath(item.path, projectRoot).replace(/\\/g, '/');
      if (pattern.test(relativePath)) {
        matches.push(relativePath);
      }
    });
  };

  visit(nodes);
  return matches;
}

async function readJsonFile<T>(projectName: string, relativePath: string): Promise<T | null> {
  try {
    const res = await api.readFile(projectName, relativePath);
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.content !== 'string') return null;
    return JSON.parse(data.content) as T;
  } catch {
    return null;
  }
}

export function useEvaluationData(selectedProject: Project | null): UseEvaluationDataResult {
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [swarmSessions, setSwarmSessions] = useState<SwarmSessionSummary[]>([]);
  const [manuscriptReview, setManuscriptReview] = useState<ManuscriptReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => setRefreshToken((t) => t + 1), []);

  useEffect(() => {
    const projectName = selectedProject?.name;
    const projectRoot = selectedProject?.path || selectedProject?.fullPath;

    if (!projectName || !projectRoot) {
      setClaims([]);
      setSwarmSessions([]);
      setManuscriptReview(null);
      setLoading(false);
      setError(null);
      return;
    }

    const abortController = new AbortController();

    const load = async () => {
      setLoading(true);
      setError(null);

      try {
        const filesResponse = await api.getFiles(projectName, { signal: abortController.signal });
        if (!filesResponse.ok) {
          throw new Error(`files:${filesResponse.status}`);
        }
        const projectTree = (await filesResponse.json()) as ProjectFileNode[];

        // ── Persisted claim results (single ad-hoc execute_hydro_task runs) ──
        const claimFilePaths = findFiles(projectTree, projectRoot, CLAIMS_FILE_PATTERN);
        const claimRecords = (
          await Promise.all(
            claimFilePaths.map(async (relativePath) => {
              const parsed = await readJsonFile<{ skillId: string; ranAt: string; claimResult: Record<string, unknown> }>(
                projectName,
                relativePath,
              );
              if (!parsed) return null;
              return { relativePath, ...parsed } as ClaimRecord;
            }),
          )
        ).filter((r): r is ClaimRecord => r !== null);
        claimRecords.sort((a, b) => (a.ranAt < b.ranAt ? 1 : -1));
        setClaims(claimRecords);

        // ── Swarm pipeline sessions (multi-task runs) ──
        try {
          const sessionsRes = await api.get(`/hydro-swarm/sessions?projectPath=${encodeURIComponent(projectRoot)}`);
          if (sessionsRes.ok) {
            const sessions = (await sessionsRes.json()) as { swarmId: string; objective: string; status: string }[];
            const detailed = await Promise.all(
              sessions.slice(0, 10).map(async (session) => {
                try {
                  const statusRes = await api.get(`/hydro-swarm/${session.swarmId}/status`);
                  if (!statusRes.ok) return { swarmId: session.swarmId, objective: session.objective, status: session.status, tasks: [] };
                  const detail = await statusRes.json();
                  const tasks: SwarmTaskClaim[] = Array.isArray(detail.tasks)
                    ? detail.tasks.map((t: any) => ({ taskId: t.id, skill: t.skill, status: t.status, claims: t.claims || null }))
                    : [];
                  return { swarmId: session.swarmId, objective: session.objective, status: session.status, tasks };
                } catch {
                  return { swarmId: session.swarmId, objective: session.objective, status: session.status, tasks: [] };
                }
              }),
            );
            setSwarmSessions(detailed);
          } else {
            setSwarmSessions([]);
          }
        } catch {
          setSwarmSessions([]);
        }

        // ── Manuscript review result ──
        const hasReviewFile = findFiles(projectTree, projectRoot, new RegExp(`^${REVIEW_RESULT_PATH}$`)).length > 0;
        if (hasReviewFile) {
          const review = await readJsonFile<ManuscriptReview>(projectName, REVIEW_RESULT_PATH);
          setManuscriptReview(review);
        } else {
          setManuscriptReview(null);
        }
      } catch (loadError) {
        if ((loadError as { name?: string }).name === 'AbortError') {
          return;
        }
        console.error('Failed to load evaluation data:', loadError);
        setError('load-failed');
        setClaims([]);
        setSwarmSessions([]);
        setManuscriptReview(null);
      } finally {
        setLoading(false);
      }
    };

    load();

    return () => abortController.abort();
  }, [selectedProject?.name, selectedProject?.path, selectedProject?.fullPath, refreshToken]);

  return { claims, swarmSessions, manuscriptReview, loading, error, refresh };
}
