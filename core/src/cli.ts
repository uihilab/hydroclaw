import { listSkills, runSkill } from './HydroClient.js';

// Usage (requires the HydroClaw server running; see HYDROCLAW_SERVER_URL):
//   tsx core/src/cli.ts list
//   tsx core/src/cli.ts run <skill-id> '<params json>' [projectPath]

const [cmd, skillId, paramsJson, projectPath] = process.argv.slice(2);

if (cmd === 'list') {
  for (const s of await listSkills()) console.log(`${s.id.padEnd(28)} ${s.name}`);
} else if (cmd === 'run' && skillId) {
  const result = await runSkill(skillId, JSON.parse(paramsJson || '{}'), projectPath || process.cwd());
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
} else {
  console.error("Usage: tsx core/src/cli.ts list | run <skill-id> '<params json>' [projectPath]");
  process.exit(2);
}
