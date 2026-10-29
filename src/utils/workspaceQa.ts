const WORKSPACE_QA_DRAFT_PREFIX = 'hydroclaw-workspace-qa-draft:';
const WORKFLOW_PENDING_PREFIX = 'hydroclaw_workflow_pending:';

export const WORKSPACE_QA_DRAFT_EVENT = 'hydroclaw:workspace-qa-draft';

const getDraftKey = (projectName: string) => `${WORKSPACE_QA_DRAFT_PREFIX}${projectName}`;
const getPendingKey = (projectName: string) => `${WORKFLOW_PENDING_PREFIX}${projectName}`;

export const queueWorkspaceQaDraft = (projectName: string, prompt: string) => {
  if (typeof window === 'undefined') {
    return;
  }

  window.sessionStorage.setItem(getDraftKey(projectName), prompt);
  // Set a separate flag that is NOT removed when the draft is consumed.
  // ProviderSelectionEmptyState checks this flag to skip the session-type chooser.
  window.sessionStorage.setItem(getPendingKey(projectName), '1');
  window.dispatchEvent(new CustomEvent(WORKSPACE_QA_DRAFT_EVENT, {
    detail: { projectName },
  }));
};

export const consumeWorkspaceQaDraft = (projectName: string): string | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  const key = getDraftKey(projectName);
  const draft = window.sessionStorage.getItem(key);
  if (!draft) {
    return null;
  }

  window.sessionStorage.removeItem(key);
  return draft;
};

/** Clear the workflow-pending flag once the session has actually started. */
export const clearWorkflowPending = (projectName: string) => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(getPendingKey(projectName));
};

/** Returns true if a workflow was launched from the dashboard for this project. */
export const hasWorkflowPending = (projectName: string): boolean => {
  if (typeof window === 'undefined') return false;
  return window.sessionStorage.getItem(getPendingKey(projectName)) === '1';
};
