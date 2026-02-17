import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KIT_ROOT = path.resolve(__dirname, '..');

const ensureDir = async (dirPath) => {
  await fs.mkdir(dirPath, { recursive: true });
};

const copyFile = async (src, dst) => {
  await ensureDir(path.dirname(dst));
  await fs.copyFile(src, dst);
};

const copyTree = async (srcDir, dstDir) => {
  await ensureDir(dstDir);
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      await copyTree(srcPath, dstPath);
      continue;
    }
    await copyFile(srcPath, dstPath);
  }
};

const upsertProjectPackageScripts = async (targetRoot) => {
  const pkgPath = path.join(targetRoot, 'package.json');
  let pkg;
  try {
    const raw = await fs.readFile(pkgPath, 'utf8');
    pkg = JSON.parse(raw);
  } catch {
    return false;
  }

  if (!pkg.scripts || typeof pkg.scripts !== 'object') {
    pkg.scripts = {};
  }

  const scriptEntries = {
    'vibe:check': 'node scripts/vibe-task-ops.js check',
    'vibe:claim-next': 'node scripts/vibe-task-ops.js claim-next',
    'vibe:presence': 'node scripts/vibe-task-ops.js agent-presence',
    'vibe:feature-precheck': 'node scripts/vibe-task-ops.js feature-precheck',
    'vibe:plan-review-request': 'node scripts/vibe-task-ops.js plan-review-request',
    'vibe:plan-review-submit': 'node scripts/vibe-task-ops.js plan-review-submit',
    'vibe:plan-review-accept': 'node scripts/vibe-task-ops.js plan-review-accept',
    'vibe:runtime-verify': 'node scripts/vibe-task-ops.js runtime-verify',
    'vibe:peer-confirm': 'node scripts/vibe-task-ops.js peer-confirm',
    'vibe:mark-review': 'node scripts/vibe-task-ops.js mark-review',
    'vibe:comment': 'node scripts/vibe-task-ops.js comment',
    'vibe:serve': 'node scripts/vibe-task-ops.js serve'
  };

  Object.assign(pkg.scripts, scriptEntries);

  await fs.writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  return true;
};

const main = async () => {
  const targetRoot = path.resolve(process.argv[2] || process.cwd());

  const copyJobs = [
    ['scripts/vibe-task-ops.js', 'scripts/vibe-task-ops.js'],
    ['scripts/launch-vibe.cmd', 'scripts/launch-vibe.cmd'],
    ['scripts/launch-vibe.ps1', 'scripts/launch-vibe.ps1'],
    ['src/shared/reviewProtocolGate.js', 'src/shared/reviewProtocolGate.js'],
    ['src/shared/taskInstructionRouter.js', 'src/shared/taskInstructionRouter.js'],
    ['src/shared/vibe-todo-core/index.js', 'src/shared/vibe-todo-core/index.js'],
    ['web/vibe-to-do.html', 'web/vibe-to-do.html'],
    ['vibe-tasks.json', 'vibe-tasks.json'],
    ['bug_reason_ledger.md', 'bug_reason_ledger.md'],
    ['.agent/instructions/debug-protocol.json', '.agent/instructions/debug-protocol.json'],
    ['.agent/instructions/new-feature-protocol.json', '.agent/instructions/new-feature-protocol.json'],
    ['.agent/instructions/new-feature-protocol-flow.md', '.agent/instructions/new-feature-protocol-flow.md'],
    ['.agent/instructions/automated_tests_rule.json', '.agent/instructions/automated_tests_rule.json'],
    ['.agent/instructions/doubt-protocol.json', '.agent/instructions/doubt-protocol.json'],
    ['.agent/instructions/TASK_EXECUTION_FLOW.md', '.agent/instructions/TASK_EXECUTION_FLOW.md'],
    ['.agent/instructions/instruction-index.json', '.agent/instructions/instruction-index.json'],
    ['.agent/instructions/ux-principles.json', '.agent/instructions/ux-principles.json'],
    ['.agent/instructions/change-history.json', '.agent/instructions/change-history.json'],
    ['.agent/instructions/refactor-rule.json', '.agent/instructions/refactor-rule.json'],
    ['.agent/instructions/PROJECT-meta.json', '.agent/instructions/PROJECT-meta.json'],
    ['.agent/workflows/swarm.md', '.agent/workflows/swarm.md'],
    ['.agent/workflows/swarm-debug-flow.md', '.agent/workflows/swarm-debug-flow.md'],
    ['.agent/workflows/swarm-new-feature-flow.md', '.agent/workflows/swarm-new-feature-flow.md'],
    ['.agent/workflows/swarm-automated-tests-flow.md', '.agent/workflows/swarm-automated-tests-flow.md'],
    ['.agent/swarm/swarm-queue.json', '.agent/swarm/swarm-queue.json'],
    ['.agent/swarm/agent-capabilities.json', '.agent/swarm/agent-capabilities.json'],
    ['.agent/swarm/swarm-intel.json', '.agent/swarm/swarm-intel.json'],
    ['.agent/swarm/swarm-config.json', '.agent/swarm/swarm-config.json'],
    ['.agent/swarm/README.md', '.agent/swarm/README.md'],
    ['.agent/swarm/handoff-template.md', '.agent/swarm/handoff-template.md'],
    ['.agent/swarm/report-template.md', '.agent/swarm/report-template.md']
  ];

  for (const [srcRel, dstRel] of copyJobs) {
    const src = path.join(KIT_ROOT, srcRel);
    const dst = path.join(targetRoot, dstRel);
    await copyFile(src, dst);
  }

  await ensureDir(path.join(targetRoot, '.attachments', 'vibe-to-do'));
  await copyTree(path.join(KIT_ROOT, 'docs'), path.join(targetRoot, 'docs', 'vibe-swarm'));

  const packageUpdated = await upsertProjectPackageScripts(targetRoot);

  console.log(`Installed Vibe Swarm Kit into: ${targetRoot}`);
  console.log('Next steps:');
  console.log('1) npm run vibe:serve');
  console.log('2) Open http://localhost:3001/ (or web/vibe-to-do.html)');
  if (packageUpdated) {
    console.log('Project package.json was updated with vibe:* scripts.');
  } else {
    console.log('No package.json found in target root. Use commands directly with node scripts/vibe-task-ops.js.');
  }
};

main().catch((error) => {
  console.error('vibe-swarm install failed:', error.message || error);
  process.exit(1);
});
