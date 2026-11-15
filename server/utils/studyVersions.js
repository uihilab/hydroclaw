// Study version history: the .gitignore a study starts with, and the GitHub helpers
// behind Settings -> Versions and the Versions tab. Git alone is enough: GitHub sign-in
// goes through git's credential helper (Git Credential Manager opens the browser), and
// the token it returns is used only in memory for GitHub API calls. It is never
// logged, stored by HydroClaw, or sent to the client. Every command is spawned with an
// argument array (never a shell string).
import { spawn } from 'child_process';
import path from 'path';
import { promises as fs } from 'fs';

export const LARGE_FILE_BYTES = 50 * 1024 * 1024;
export const GITIGNORE_MARKER = '# HydroClaw study version history';
const LARGE_MARKER = '# Files over 50 MB, left out of version history by size:';
export const GCM_URL = 'https://github.com/git-ecosystem/git-credential-manager';

export const STUDY_GITIGNORE = [
  GITIGNORE_MARKER,
  '# Downloaded data stays out; data requests (dataset.json) stay in.',
  'Data/**',
  '!Data/**/',
  '!Data/**/dataset.json',
  '# Caches, staging, the rebuilt graph, and per-machine settings',
  '/cache/',
  '.hydroclaw/cache/',
  '.hydroclaw/staging/',
  '.hydroclaw/graph/',
  '.hydroclaw/settings.json',
  '# Partial downloads and Python bytecode',
  '*.part',
  '__pycache__/',
  ''
].join('\n');

// No terminal prompts from a server process: a missing credential fails instead of hanging.
export const NO_PROMPT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

export function run(command, args, options = {}) {
  const { input, timeout, ...spawnOptions } = options;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { ...spawnOptions, shell: false, windowsHide: true });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = '';
    let stderr = '';
    let timer = null;
    if (timeout) timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeout);
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve({ stdout, stderr });
      const error = new Error((stderr || `${command} ${args[0] || ''} exited with ${code}`).trim());
      error.code = code;
      error.stderr = stderr;
      reject(error);
    });
    if (input != null) child.stdin.end(input);
  });
}

function escapeIgnorePath(p) {
  return '/' + p.replace(/[\\[\]*?]/g, (m) => '\\' + m);
}

// Write (or extend) the study .gitignore. Returns the files over 50 MB that git would
// otherwise pick up; they are listed in a comment block and ignored by path.
export async function writeStudyGitignore(studyPath) {
  const file = path.join(studyPath, '.gitignore');
  let existing = '';
  try { existing = await fs.readFile(file, 'utf8'); } catch { /* none yet */ }
  let text = existing;
  if (!existing.includes(GITIGNORE_MARKER)) {
    text = (existing && !existing.endsWith('\n') ? existing + '\n' : existing) + (existing ? '\n' : '') + STUDY_GITIGNORE;
  }
  await fs.writeFile(file, text, 'utf8');

  const { stdout } = await run('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: studyPath });
  const large = [];
  for (const rel of stdout.split('\0').filter(Boolean)) {
    try {
      const st = await fs.stat(path.join(studyPath, rel));
      if (st.size > LARGE_FILE_BYTES) large.push({ path: rel, size: st.size });
    } catch { /* vanished */ }
  }
  if (large.length) {
    const block = ['', LARGE_MARKER, ...large.map((f) => `# ${f.path} (${(f.size / 1048576).toFixed(0)} MB)`), ...large.map((f) => escapeIgnorePath(f.path)), ''];
    await fs.appendFile(file, block.join('\n'), 'utf8');
  }
  return large;
}

// ---- Remotes and names -----------------------------------------------------------

const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function isValidRepoPart(value) {
  return typeof value === 'string' && NAME_RE.test(value) && !/^[-.]/.test(value) && value !== '..';
}

export function slugifyStudyName(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 100);
  return slug || 'study';
}

// A remote is an https/ssh/file URL, scp-style git@host:path, or an absolute local path.
export function isValidRemoteUrl(url) {
  if (typeof url !== 'string' || !url || url.length > 500) return false;
  if (/\s/.test(url) || url.startsWith('-')) return false;
  return /^(https:\/\/|ssh:\/\/|file:\/\/)/.test(url)
    || /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:/.test(url)
    || path.isAbsolute(url);
}

export function githubRemoteUrl(owner, name) {
  return `https://github.com/${owner}/${name}.git`;
}

// ---- Git credential helper -------------------------------------------------------

// Git Credential Manager, when installed, signs in to GitHub in the browser. Git for Windows ships
// it; a user's config may still list an older helper (wincred) after it, so it is called by name.
async function gcmInstalled() {
  try { await run('git', ['credential-manager', '--version'], { env: NO_PROMPT_ENV, timeout: 20000 }); return true; } catch { return false; }
}

export async function credentialHelper() {
  const gcm = await gcmInstalled();
  let helpers = [];
  try {
    const { stdout } = await run('git', ['config', '--get-all', 'credential.helper']);
    helpers = stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  } catch { /* no helper configured */ }
  const helper = gcm ? 'Git Credential Manager' : (helpers[helpers.length - 1] || null);
  return { helper, browserSignIn: gcm || helpers.some((h) => /manager/i.test(h)), gcm };
}

const GITHUB_CRED_QUERY = 'protocol=https\nhost=github.com\n\n';

export function parseCredential(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

export function credentialInput(cred) {
  return `protocol=https\nhost=github.com\nusername=${cred.username}\npassword=${cred.password}\n\n`;
}

// Ask git's credential helper for github.com. Git Credential Manager opens the browser
// sign-in the first time; afterwards it answers from its store.
export async function fillGithubCredential({ interactive = true } = {}) {
  let stdout;
  if (!interactive) {
    // Only what Credential Manager already holds: no browser, no prompt.
    try {
      const viaGcm = (await gcmInstalled()) ? ['-c', 'credential.helper=', '-c', 'credential.helper=manager'] : [];
      ({ stdout } = await run('git', [...viaGcm, 'credential', 'fill'], { input: GITHUB_CRED_QUERY, env: { ...NO_PROMPT_ENV, GCM_INTERACTIVE: 'never' }, timeout: 20000 }));
      const cred = parseCredential(stdout);
      return cred.password ? { username: cred.username || '', password: cred.password } : null;
    } catch {
      return null;
    }
  }
  try {
    // With Credential Manager installed, ask it alone (-c credential.helper= clears the others).
    const viaGcm = (await gcmInstalled()) ? ['-c', 'credential.helper=', '-c', 'credential.helper=manager'] : [];
    ({ stdout } = await run('git', [...viaGcm, 'credential', 'fill'], { input: GITHUB_CRED_QUERY, env: NO_PROMPT_ENV, timeout: 5 * 60 * 1000 }));
  } catch {
    const { browserSignIn } = await credentialHelper();
    const error = new Error(browserSignIn
      ? 'The GitHub sign-in did not finish.'
      : 'Git has no browser sign-in for GitHub.');
    error.details = browserSignIn ? '' : `The first push asks for a GitHub sign-in or token. For browser sign-in, install Git Credential Manager: ${GCM_URL}`;
    error.noCredential = true;
    throw error;
  }
  const cred = parseCredential(stdout);
  if (!cred.password) throw new Error('Git returned no GitHub credential.');
  return { username: cred.username || '', password: cred.password };
}

export async function approveGithubCredential(cred) {
  try { await run('git', [...((await gcmInstalled()) ? ['-c', 'credential.helper=', '-c', 'credential.helper=manager'] : []), 'credential', 'approve'], { input: credentialInput(cred), env: NO_PROMPT_ENV }); } catch { /* helper may not store */ }
}

export async function rejectGithubCredential(cred) {
  try { await run('git', [...((await gcmInstalled()) ? ['-c', 'credential.helper=', '-c', 'credential.helper=manager'] : []), 'credential', 'reject'], { input: credentialInput(cred), env: NO_PROMPT_ENV }); } catch { /* ignore */ }
}

// ---- GitHub REST API (token only in memory) --------------------------------------

export function buildGithubRequest(apiPath, token, { method = 'GET', body } = {}) {
  const init = {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'HydroClaw'
    }
  };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return { url: `https://api.github.com${apiPath}`, init };
}

export function buildCreateRepoRequest({ owner, account, name, visibility, description }, token) {
  if (!isValidRepoPart(owner)) throw new Error('Owner may use only letters, digits, ".", "_" and "-".');
  if (!isValidRepoPart(name)) throw new Error('Repository name may use only letters, digits, ".", "_" and "-".');
  const apiPath = owner === account ? '/user/repos' : `/orgs/${owner}/repos`;
  const body = { name, private: visibility !== 'public' };
  if (description) body.description = String(description).slice(0, 350);
  return buildGithubRequest(apiPath, token, { method: 'POST', body });
}

async function githubFetch({ url, init }) {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || `GitHub API ${response.status}`);
    error.status = response.status;
    error.details = Array.isArray(data.errors) ? data.errors.map((e) => e.message || e.code).join('; ') : '';
    throw error;
  }
  return data;
}

// The GitHub account behind Credential Manager's sign-in (never the token). Worked out again,
// silently, after a server restart, so Settings shows the real state.
let connected = null; // { account, name, avatarUrl, htmlUrl, noreplyEmail, owners }
let lastSilentCheck = 0;

async function accountFor(cred) {
  const user = await githubFetch(buildGithubRequest('/user', cred.password));
  let orgs = [];
  try { orgs = await githubFetch(buildGithubRequest('/user/orgs', cred.password)); } catch { /* no org scope */ }
  return {
    account: user.login,
    name: user.name || user.login,
    avatarUrl: user.avatar_url || null,
    htmlUrl: user.html_url || `https://github.com/${user.login}`,
    // GitHub's private address for commits, so a public history does not show a personal email
    noreplyEmail: `${user.id}+${user.login}@users.noreply.github.com`,
    owners: [user.login, ...orgs.map((o) => o.login).filter(Boolean)],
  };
}

async function silentlyConnected() {
  if (connected) return connected;
  if (Date.now() - lastSilentCheck < 60000) return null;
  lastSilentCheck = Date.now();
  const cred = await fillGithubCredential({ interactive: false });
  if (!cred) return null;
  try { connected = await accountFor(cred); } catch { return null; }
  return connected;
}

export async function githubStatus() {
  const who = await silentlyConnected().catch(() => null);
  return { ...(await credentialHelper()), gcmUrl: GCM_URL, connected: !!who, ...(who || { account: null, owners: [] }) };
}

export async function connectGithub() {
  const cred = await fillGithubCredential();
  try {
    connected = await accountFor(cred);
  } catch (error) {
    if (error.status === 401) await rejectGithubCredential(cred);
    throw error;
  }
  await approveGithubCredential(cred);
  return connected;
}

// The repositories the signed-in account can push to, most recently updated first.
export async function listGithubRepos() {
  const cred = (await fillGithubCredential({ interactive: false })) || (await fillGithubCredential());
  const repos = await githubFetch(buildGithubRequest('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', cred.password));
  return repos.filter((r) => r.permissions?.push !== false).map((r) => ({
    fullName: r.full_name, htmlUrl: r.html_url, cloneUrl: r.clone_url, private: !!r.private,
    description: r.description || '', updatedAt: r.updated_at,
  }));
}

// https://github.com/<owner>/<repo> for a GitHub remote URL (https or ssh); null otherwise.
export function githubWebUrl(remoteUrl) {
  const m = String(remoteUrl || '').trim().match(/github\.com[/:]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

export async function createGithubRepo({ owner, name, visibility, description }) {
  const cred = await fillGithubCredential();
  const account = connected?.account || (await githubFetch(buildGithubRequest('/user', cred.password))).login;
  const repo = await githubFetch(buildCreateRepoRequest({ owner, account, name, visibility, description }, cred.password));
  await approveGithubCredential(cred);
  return { fullName: repo.full_name, htmlUrl: repo.html_url, cloneUrl: githubRemoteUrl(owner, name) };
}

// Clone arguments that authenticate one command only: the token goes in an HTTP
// header for this invocation and is never written to the URL or .git/config.
export function buildAuthenticatedCloneArgs(url, token, dir, extra = ['--depth', '1']) {
  const args = [];
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    args.push('-c', `http.extraheader=AUTHORIZATION: basic ${basic}`);
  }
  args.push('clone', ...extra, url, dir);
  return args;
}
