/**
 * server/utils/turnWatch.js
 * ─────────────────────────
 * Stops a turn that is looping rather than working, whatever the provider. Each model call re-sends the whole
 * conversation, so a loop costs far more than the work it does (a Codex turn polled stuck downloads and searched
 * for workarounds for ten million tokens). The bridges feed every tool call and result; the watch stops the turn on:
 *
 *   repeat     the same call (tool and arguments) a third time
 *   errors     the same error a third time (ids and numbers aside)
 *   polling    six status checks or waits in a row
 *   no work    40 calls in a row that start no run, plan, section or file change
 *
 * Reading, searching and planning between runs are normal and count as calls; anything that changes the study
 * (running a plan, step or script, building a plan, writing a section or a file, recording a decision) resets the
 * no-work count. HYDROCLAW_TURN_WATCH=0 turns it off.
 */
import crypto from 'crypto';

const PROGRESS = /^(run_plan|run_hydro_skill|run_hydro_pipeline|run_method|plan_study|write_section|set_scope|set_question|register_dataset|register_skills|register_source|record_decision|set_references|save_recipe|propose_capability|validate_skill|notify_user|write_file|write|edit|edit_file|multiedit|apply_patch|create_file|replace_file_content|write_to_file)$/i;
const POLL = /^(wait|sleep|.*status|.*poll|check_.*job|get_job.*|list_jobs)$/i;
const LIMITS = { repeat: 3, errors: 3, polling: 6, noWork: 40 };

const signature = (e) => String(e || '').replace(/[A-Za-z]:\\[^\s'"]+|\/[\w./-]+/g, '<path>').replace(/\d+(\.\d+)?/g, '#').slice(0, 200);
const hash = (v) => crypto.createHash('sha1').update(typeof v === 'string' ? v : JSON.stringify(v ?? null)).digest('hex').slice(0, 16);

/** HydroClaw's advanced tools arrive wrapped in `hydro {tool, args}`; the watch looks at the tool inside. */
function unwrap(name, args) {
  const n = String(name || '').replace(/^mcp__\w+__/, '').replace(/^hydroclaw[._]/, '');
  if (n === 'hydro' && args && typeof args === 'object' && args.tool) return { name: String(args.tool), args: args.args ?? {} };
  return { name: n, args };
}

export function startTurnWatch() {
  if (process.env.HYDROCLAW_TURN_WATCH === '0') return null;
  const seen = new Map();
  const errors = new Map();
  let calls = 0;
  let sinceWork = 0;
  let polls = 0;
  let stopped = false;
  const stop = (msg) => {
    stopped = true;
    return `Stopped: ${msg} HydroClaw stops loops so tokens go to the work; tell the agent how to proceed, or send any message to continue.`;
  };
  return {
    /** A tool call. Returns the message to stop the turn with, or null. */
    call(rawName, rawArgs) {
      if (stopped) return null;
      const { name, args } = unwrap(rawName, rawArgs);
      calls += 1;
      const key = `${name}:${hash(args)}`;
      const n = (seen.get(key) || 0) + 1;
      seen.set(key, n);
      // Work changes the study, so reading it again afterwards (get_study after run_plan) is not a repeat:
      // repeats count since the last call that did work.
      if (PROGRESS.test(name)) { sinceWork = 0; seen.clear(); seen.set(key, 1); } else sinceWork += 1;
      polls = POLL.test(name) ? polls + 1 : 0;
      // a plan run or a step re-run with the same arguments is how a fix is tried again: only reads repeat idly
      if (n >= LIMITS.repeat && !PROGRESS.test(name)) return stop(`the agent made the same ${name} call ${n} times.`);
      if (polls >= LIMITS.polling) return stop(`${polls} status checks or waits in a row; HydroClaw's run_plan returns when the run is done, so there is nothing to poll.`);
      if (sinceWork >= LIMITS.noWork) return stop(`${sinceWork} calls in a row without running anything, planning, or writing a section or file.`);
      return null;
    },
    /** A tool result. Returns the message to stop the turn with, or null. */
    result(rawName, text, isError) {
      if (stopped) return null;
      const body = typeof text === 'string' ? text : JSON.stringify(text ?? '');
      const failed = isError || /"ok"\s*:\s*false|^\s*\{\s*"error"/.test(body.slice(0, 400));
      if (!failed) return null;
      const sig = signature(body.slice(0, 600));
      const n = (errors.get(sig) || 0) + 1;
      errors.set(sig, n);
      if (n >= LIMITS.errors) return stop(`the same error came back ${n} times (${body.slice(0, 160).replace(/\s+/g, ' ')}).`);
      return null;
    },
    stats: () => ({ calls, sinceWork, polls }),
  };
}
