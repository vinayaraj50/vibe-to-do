import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import util from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const execAsync = util.promisify(exec);
import { buildInstructionMappingForTask } from '../src/shared/taskInstructionRouter.js';
import {
    REVIEW_PROTOCOLS,
    inferReviewProtocol,
    validateReviewSummary
} from '../src/shared/reviewProtocolGate.js';

const arrayUnion = (data) => ({ arrayUnion: true, data });
const serverTimestamp = () => new Date().toISOString();

const DONE_STATUSES = new Set(['done', 'completed', 'approved']);
const RESOLVED_DEPENDENCY_STATUSES = new Set(['done', 'completed', 'approved', 'review', 'for_review']);
const BROWSER_RUNTIME_CAPABILITY = 'browser_runtime';
const UI_CONSOLE_RUNTIME_CAPABILITY = 'ui_console_runtime';
const ANTIGRAVITY_AGENT_ID = 'antigravity';
const RUNTIME_VERIFIER_AGENT_ID = ANTIGRAVITY_AGENT_ID;
const BROWSER_HINT_PATTERN = /\b(ui|ux|browser|console|dom|render|layout|visual|playwright|real\s*ui|click|viewport|login|sign[\s-]?in|auth|oauth|purchase|payment|checkout)\b/i;
const BASE_AGENT_CAPABILITIES = ['task_execution', 'code_edit', 'analysis'];
const DEFAULT_AGENT_PRESENCE_TTL_SECONDS = 900;
const CLAIM_WAIT_POLL_SECONDS = 15;
const SWARM_PENDING_STATUSES = new Set(['pending', 'todo', 'open']);
const SWARM_IN_PROGRESS_STATUSES = new Set(['in_progress', 'started', 'active']);
const AI_COMMENT_MIN_WORDS = 5;
const AI_COMMENT_MAX_WORDS = 20;
const RUNTIME_VERIFICATION_EVIDENCE_MIN_LENGTH = 80;
const PEER_CONFIRMATION_EVIDENCE_MIN_LENGTH = 80;
const RUNTIME_VERIFICATION_TEXT_PATTERN = /\bruntime verification\b/i;
const HIGH_RISK_CONFIRMATION_PATTERN = /\b(auth|oauth|login|sign[\s-]?in|purchase|payment|checkout|billing|coin|entitlement)\b/i;
const RUNTIME_EVIDENCE_URL_LABEL_PATTERN = /\b(?:url|page|route)\s*:\s*([\s\S]*?)(?=\b(?:artifact|screenshot|trace|video|har|log|console|network|dom|selector|error|result)\s*:|$)/i;
const RUNTIME_EVIDENCE_ARTIFACT_LABEL_PATTERN = /\b(?:artifact|screenshot|trace|video|har|log)\s*:\s*([\s\S]*?)(?=\b(?:console|network|dom|selector|error|result)\s*:|$)/i;
const RUNTIME_EVIDENCE_CONTEXT_LABEL_PATTERN = /\b(?:console|network|dom|selector|error|result)\s*:\s*([\s\S]*?)$/i;
const ARTIFACT_FILE_EXTENSION_PATTERN = /\.(?:png|jpe?g|webp|gif|har|json|txt|log)$/i;
const WEAK_VERIFY_COMMAND_PATTERN = /^(?:echo(?:\s+.+)?|true|exit\s+0|:|node\s+-e\s+["']?\s*process\.exit\(\s*0\s*\)\s*["']?)$/i;
const STRONG_RUNTIME_VERIFY_COMMAND_PATTERN = /\b(?:playwright|cypress|puppeteer|selenium|test:e2e|npm\s+run\s+test(?::e2e)?|vitest|jest|newman|curl|node\s+scripts\/.+verify)/i;
const BROWSER_VERIFY_COMMAND_PATTERN = /\b(?:playwright|cypress|puppeteer|selenium|chrome|chromium|test:e2e)\b/i;
const NON_EXECUTING_VERIFY_FLAG_PATTERN = /(?:^|\s)(?:--version|-v|--help|--list)(?:\s|$)/i;
const BARE_BROWSER_BINARY_PATTERN = /^(?:npx\s+)?(?:playwright|cypress|puppeteer|selenium|chrome|chromium)(?:\.cmd|\.exe)?$/i;
const TASK_VERIFY_RELEVANCE_RULES = [
    {
        label: 'auth_login',
        taskPattern: /\b(login|log in|sign[\s-]?in|signin|auth|oauth|credential|admin)\b/i,
        evidencePattern: /\b(login|sign[\s-]?in|signin|auth|oauth|credential|popup|redirect|adminprovider|admin)\b/i
    },
    {
        label: 'purchase_billing',
        taskPattern: /\b(buy|purchase|coin|coins|checkout|billing|payment|entitlement|lesson content|storage|bindlesson|lessons?)\b/i,
        evidencePattern: /\b(buy|purchase|coin|coins|checkout|billing|payment|entitlement|lesson|storage|catalog|bindlesson|proxy)\b/i
    }
];
const RUNTIME_ARTIFACT_DISALLOWED_PATH_PATTERN = /^\.?\/?\.attachments\/vibe-to-do\//i;
// MINIMUM_WORK_SECONDS removed (deprecated by strict protocol)
// MINIMUM_RUNTIME_VERIFY_SECONDS removed (deprecated by strict protocol)
const WORK_EVIDENCE_MIN_LENGTH = 50;
const BOILERPLATE_EVIDENCE_PATTERNS = [
    /^runtime verification completed/i,
    /^verified? (?:via|through|in) (?:browser|controlled|queue)/i,
    /^queue.?(?:drain|governance|item)/i,
    /^task (?:is |was )?(?:done|complete|fixed|resolved)/i,
    /behavior matched expected/i,
    /no (?:further |additional )?(?:pending|action|issues?)/i,
    /runtime.?gate satisfaction/i,
    /queue.?(?:state|transition) (?:normali[sz]ed|integrity)/i,
    /reviewed? (?:existing|prior|attached) (?:evidence|traces?|runtime)/i
];
const WORK_EVIDENCE_SIGNAL_PATTERN = /(?:\/[\w.-]+\.[\w]+|\b(?:npm|vitest|jest|node|python)\s|\b(?:error|fix(?:ed)?|bug|issue|patch|update|add|remov|chang|creat|delet|refactor|implement)\b|https?:\/\/|localhost:|:\d{3,5}|\.[jt]sx?\b|\.(?:css|html|json|md)\b|console\.(?:log|error|warn)|querySelector|getElementById|screenshot|\bDOM\b)/i;
const REVIEW_VALIDATION_VERSION = '2026-02-16';
const REVIEW_VALIDATION_METHOD_PROTOCOL = 'protocol_gate_v1';
const REVIEW_VALIDATION_METHOD_HUMAN_UI = 'human_ui_submit_review';
const REVIEW_VALIDATION_METHOD_AUTO_PLACEHOLDER = 'auto_placeholder_route';
const AUTO_PLACEHOLDER_TASK_PATTERN = /^(?:crash-fix|quota-guard|auto-task|auto-fix|swarm-guard)-\d{6,}$/i;
const PLAN_REVIEW_GATE_VERSION = '2026-02-17';
const PLAN_REVIEW_TASK_TYPE_REQUEST = 'review-implementation-plan';
const PLAN_REVIEW_TASK_TYPE_REVIEWED = 'reviewed-implementation-plan';
const PLAN_REVIEW_REQUIRED_ROUTES = new Set(['debug', 'new_feature', 'automated_tests']);
const PLAN_VERSION_PATTERN = /^p\d+$/i;
const PLAN_V1_REQUIRED_FIELDS = ['Goal:', 'Route:', 'Steps:', 'Files:', 'Verify:', 'Risks:'];
const PLAN_REVIEW_V1_REQUIRED_FIELDS = ['Pros:', 'Cons:', 'Improvements:', 'Recommendation:'];
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SWARM_ROOT_PATH = path.resolve(__dirname, '..');
const SWARM_QUEUE_PATH = path.resolve(SWARM_ROOT_PATH, '.agent/swarm/swarm-queue.json');
const AGENT_CAPABILITIES_PATH = path.resolve(SWARM_ROOT_PATH, '.agent/swarm/agent-capabilities.json');
const DEFAULT_SYNC_PORT = 3001;
const BUG_REASON_LEDGER_PATH = path.resolve(SWARM_ROOT_PATH, 'bug_reason_ledger.md');
const SOURCE_OF_TRUTH_PATH_RULES = [
    /app-identity\.md$/i,
    /project_structure\.md$/i,
    /workspace_identity\.md$/i,
    /meta\.json$/i
];
const LOCAL_VIBE_FILE = path.resolve(SWARM_ROOT_PATH, 'vibe-tasks.json');
const LOCAL_VIBE_LOCK = path.resolve(SWARM_ROOT_PATH, 'vibe-tasks.lock');
const CLAIM_LEDGER_STUB_CAUSE_HEADER = '## Cause: Claim-time ledger stubs awaiting root-cause consolidation';
const DUPLICATE_TEXT_MIN_LENGTH = 12;
const ATTACHMENTS_DIR = path.resolve(SWARM_ROOT_PATH, '.attachments/vibe-to-do');
const VIBE_HTML_CANDIDATE_PATHS = [
    path.resolve(SWARM_ROOT_PATH, 'web/vibe-to-do.html'),
    path.resolve(SWARM_ROOT_PATH, 'vibe-to-do.html')
];
const BEADS_CLI_CMD = 'bd';
const BEADS_CMD_TIMEOUT_MS = 15000;
const BEADS_NO_WORK_PATTERN = /\b(no\s+(?:open|pending|claimable|next|available)\s+(?:tasks?|items?|issues?)|nothing to claim|empty queue)\b/i;
const BEADS_UNKNOWN_COMMAND_PATTERN = /\bunknown command\b/i;
const BEADS_ALREADY_CLAIMED_PATTERN = /\balready claimed\b/i;
let beadsAvailabilityCache = null;

// --- Locking Mechanism ---
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isProcessAlive = (pid) => {
    const parsed = Number.parseInt(String(pid || '').trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return false;
    try {
        process.kill(parsed, 0);
        return true;
    } catch {
        return false;
    }
};

const acquireLocalLock = async (lockPath, retries = 50, delay = 100) => {
    for (let i = 0; i < retries; i++) {
        try {
            await fs.writeFile(lockPath, process.pid.toString(), { flag: 'wx' });
            return true;
        } catch (err) {
            if (err.code !== 'EEXIST') throw err;
            try {
                const holderPidRaw = await fs.readFile(lockPath, 'utf8');
                if (!isProcessAlive(holderPidRaw)) {
                    await fs.unlink(lockPath).catch(() => { });
                    continue;
                }
            } catch {
                // If lock inspection fails, fall through to retry.
            }
            await sleep(delay + Math.random() * 50);
        }
    }
    throw new Error(`Failed to acquire lock after ${retries} retries: ${lockPath}`);
};

const releaseLocalLock = async (lockPath) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
            await fs.unlink(lockPath);
            return;
        } catch (err) {
            if (err.code === 'ENOENT') return;
            if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 7) {
                await sleep(40 * (attempt + 1));
                continue;
            }
            console.warn(`Failed to release lock: ${lockPath}`, err.message);
            return;
        }
    }
};

// --- Data Provider Abstraction ---
const dataProvider = {
    useLocal: false,

    async init({ silent = false } = {}) {
        this.useLocal = true;
        await fs.mkdir(path.dirname(LOCAL_VIBE_FILE), { recursive: true });
        await fs.mkdir(path.dirname(SWARM_QUEUE_PATH), { recursive: true });
        await fs.mkdir(path.dirname(AGENT_CAPABILITIES_PATH), { recursive: true });
        await fs.mkdir(ATTACHMENTS_DIR, { recursive: true });
        try {
            await fs.access(LOCAL_VIBE_FILE);
        } catch {
            const payload = {
                version: '2026-02-17-vibe-swarm-kit',
                exportedAt: new Date().toISOString(),
                tasks: []
            };
            await fs.writeFile(LOCAL_VIBE_FILE, JSON.stringify(payload, null, 2), 'utf8');
        }
        if (!silent) {
            console.log(`\x1b[36m[VIBE] Running in OFFLINE mode. Using local file: ${LOCAL_VIBE_FILE}\x1b[0m`);
        }
        await this.repairLocalGovernance();
    },

    async repairLocalGovernance() {
        if (!this.useLocal) return;

        await acquireLocalLock(LOCAL_VIBE_LOCK);
        try {
            const raw = await fs.readFile(LOCAL_VIBE_FILE, 'utf8').catch(() => '{}');
            const data = JSON.parse(raw);
            const tasks = Array.isArray(data.tasks) ? data.tasks : (Array.isArray(data) ? data : []);

            let mutated = false;
            const repairedTasks = tasks.map((task) => {
                const base = { ...task, id: task.id || `local-${Date.now()}` };
                const repaired = applyTaskGovernance(base, task, { auditExistingReview: true });
                if (JSON.stringify(repaired) !== JSON.stringify(task)) {
                    mutated = true;
                }
                return repaired;
            });
            const compactedTasks = repairedTasks.filter((task) => !(task && task.deleted === true));
            if (compactedTasks.length !== repairedTasks.length) {
                mutated = true;
            }

            if (!mutated) return;

            const payload = Array.isArray(data.tasks)
                ? {
                    ...data,
                    exportedAt: new Date().toISOString(),
                    tasks: compactedTasks
                }
                : {
                    version: '2026-02-14-offline-bridge',
                    exportedAt: new Date().toISOString(),
                    tasks: compactedTasks
                };
            await fs.writeFile(LOCAL_VIBE_FILE, JSON.stringify(payload, null, 2), 'utf8');
            console.log(`[GOVERNANCE] Repaired offline task statuses: AI-managed tasks forced to review.`);
        } finally {
            await releaseLocalLock(LOCAL_VIBE_LOCK);
        }
    },

    async getTasks() {
        try {
            const raw = await fs.readFile(LOCAL_VIBE_FILE, 'utf8');
            const data = JSON.parse(raw);
            const tasks = Array.isArray(data.tasks) ? data.tasks : (Array.isArray(data) ? data : []);
            return tasks.map(t => ({ ...t, id: t.id || `local-${Date.now()}` }));
        } catch (err) {
            console.error(`Failed to read local tasks: ${err.message}`);
            return [];
        }
    },

    async getTask(taskId) {
        const tasks = await this.getTasks();
        const task = tasks.find(t => t.id === taskId);
        return task || null;
    },

    async updateTask(taskId, updates) {
        await acquireLocalLock(LOCAL_VIBE_LOCK);
        try {
            const tasks = await this.getTasks();
            const index = tasks.findIndex(t => t.id === taskId);
            if (index === -1) throw new Error(`Task not found: ${taskId}`);

            // Apply updates
            const current = tasks[index];
            const updated = { ...current };

            for (const [key, value] of Object.entries(updates)) {
                if (key.includes('.')) {
                    // Handle nested updates (e.g. 'aiContributions.agent.status')
                    const parts = key.split('.');
                    let target = updated;
                    for (let i = 0; i < parts.length - 1; i++) {
                        if (!target[parts[i]]) target[parts[i]] = {};
                        target = target[parts[i]];
                    }
                    target[parts[parts.length - 1]] = value;
                } else if (value && typeof value === 'object' && value.arrayUnion) {
                    // Handle arrayUnion simulation
                    if (!Array.isArray(updated[key])) updated[key] = [];
                    updated[key].push(value.data);
                } else {
                    updated[key] = value;
                }
            }

            tasks[index] = applyTaskGovernance(updated, current);

            // Save headers
            const payload = {
                version: '2026-02-14-offline-bridge',
                exportedAt: new Date().toISOString(),
                tasks: tasks
            };

            await fs.writeFile(LOCAL_VIBE_FILE, JSON.stringify(payload, null, 2), 'utf8');
            console.log(`\x1b[33m[VIBE] Local file updated. PLEASE RE-IMPORT vibe-tasks.json IN THE BROWSER TO SEE CHANGES.\x1b[0m`);
        } finally {
            await releaseLocalLock(LOCAL_VIBE_LOCK);
        }
    }
};

const escapeRegExp = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalizeFilePath = (value = '') => String(value).trim().replace(/\\/g, '/');
const isSourceOfTruthPath = (value = '') => {
    const normalized = normalizeFilePath(value);
    return SOURCE_OF_TRUTH_PATH_RULES.some((pattern) => pattern.test(normalized));
};

const parseCsvList = (value = '') => String(value)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

const normalizeTaskTextForHash = (value = '') => String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const computeTaskTextHash = (text = '') => {
    const normalized = normalizeTaskTextForHash(text);
    if (!normalized || normalized.length < DUPLICATE_TEXT_MIN_LENGTH) {
        return '';
    }
    return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 12);
};

const buildDuplicateTaskGroups = (tasks = [], statuses = new Set(['open', 'pending', 'suspended'])) => {
    const byHash = new Map();
    tasks.forEach((task) => {
        const status = normalizeStatus(task.status, task.completed);
        if (!statuses.has(status)) return;
        const hash = computeTaskTextHash(task.text || '');
        if (!hash) return;
        if (!byHash.has(hash)) byHash.set(hash, []);
        byHash.get(hash).push(task);
    });

    return [...byHash.entries()]
        .filter(([, group]) => group.length > 1)
        .map(([hash, group]) => ({
            hash,
            taskIds: group.map((entry) => entry.id),
            tasks: group
        }));
};

const compareTaskSortPriority = (a = {}, b = {}) => {
    const statusRank = (task) => {
        const status = normalizeStatus(task.status, task.completed);
        if (status === 'open' || status === 'pending') return 0;
        if (status === 'suspended') return 1;
        return 2;
    };
    const rankA = statusRank(a);
    const rankB = statusRank(b);
    if (rankA !== rankB) return rankA - rankB;

    const hasOrderA = Number.isFinite(Number(a.order));
    const hasOrderB = Number.isFinite(Number(b.order));
    if (hasOrderA && hasOrderB && Number(a.order) !== Number(b.order)) {
        return Number(a.order) - Number(b.order);
    }
    if (hasOrderA && !hasOrderB) return -1;
    if (!hasOrderA && hasOrderB) return 1;

    const createdA = Date.parse(a.createdAt || a.updatedAt || 0) || 0;
    const createdB = Date.parse(b.createdAt || b.updatedAt || 0) || 0;
    if (createdA !== createdB) return createdA - createdB;

    return String(a.id || '').localeCompare(String(b.id || ''));
};

const coalesceTaskCandidatesByHash = (tasks = [], statuses = new Set(['open', 'pending', 'suspended'])) => {
    const duplicateGroups = buildDuplicateTaskGroups(tasks, statuses);
    if (duplicateGroups.length === 0) {
        return {
            tasks,
            groups: [],
            suppressedTaskIds: []
        };
    }

    const suppressedTaskIds = new Set();
    const groups = duplicateGroups.map((group) => {
        const sorted = [...group.tasks].sort(compareTaskSortPriority);
        const canonical = sorted[0] || null;
        const suppressed = sorted.slice(1).filter((task) => task && task.id);
        suppressed.forEach((task) => suppressedTaskIds.add(task.id));
        return {
            hash: group.hash,
            canonicalTaskId: canonical ? canonical.id : null,
            taskIds: sorted.map((task) => task.id),
            suppressedTaskIds: suppressed.map((task) => task.id)
        };
    });

    return {
        tasks: tasks.filter((task) => !suppressedTaskIds.has(task.id)),
        groups,
        suppressedTaskIds: [...suppressedTaskIds]
    };
};

const normalizeCapabilityList = (raw = []) => {
    const list = Array.isArray(raw) ? raw : [raw];
    return [...new Set(
        list
            .map((entry) => String(entry || '').trim().toLowerCase())
            .filter(Boolean)
    )];
};

const parseCapabilitiesOption = (value = '') => normalizeCapabilityList(parseCsvList(value));
const normalizeAgentId = (value = '') => String(value || '').trim().toLowerCase();
const isRuntimeVerifierAgent = (agentId = '') => normalizeAgentId(agentId) === RUNTIME_VERIFIER_AGENT_ID;

const toArray = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') return parseCsvList(value);
    return [];
};

const ensureCapabilityRegistryShape = (raw = {}) => {
    if (!raw || typeof raw !== 'object') {
        return { version: '2026-02-15', updatedAt: null, agents: {} };
    }
    return {
        version: raw.version || '2026-02-15',
        updatedAt: raw.updatedAt || null,
        agents: raw.agents && typeof raw.agents === 'object' ? raw.agents : {}
    };
};

const loadAgentCapabilityRegistry = async () => {
    try {
        const raw = await fs.readFile(AGENT_CAPABILITIES_PATH, 'utf8');
        return ensureCapabilityRegistryShape(JSON.parse(raw));
    } catch {
        return ensureCapabilityRegistryShape();
    }
};

const saveAgentCapabilityRegistry = async (registryDoc) => {
    const lockPath = `${AGENT_CAPABILITIES_PATH}.lock`;
    await acquireLocalLock(lockPath);
    try {
        const normalized = ensureCapabilityRegistryShape(registryDoc);
        const serialized = `${JSON.stringify(normalized, null, 2)}\n`;
        await fs.writeFile(AGENT_CAPABILITIES_PATH, serialized, 'utf8');
    } finally {
        await releaseLocalLock(lockPath);
    }
};

const getDefaultCapabilitiesForAgent = (agentId = '') => {
    const normalizedId = String(agentId || '').trim().toLowerCase();
    const capabilities = [...BASE_AGENT_CAPABILITIES];
    if (normalizedId.includes('antigravity')) {
        capabilities.push(BROWSER_RUNTIME_CAPABILITY, UI_CONSOLE_RUNTIME_CAPABILITY);
    }
    return normalizeCapabilityList(capabilities);
};

const toIsoOrNull = (value) => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
};

const isPresenceFresh = (entry = {}, now = Date.now()) => {
    if (!entry || entry.online === false) return false;
    const lastSeenMs = new Date(entry.lastSeenAt || 0).getTime();
    if (!Number.isFinite(lastSeenMs) || lastSeenMs <= 0) return false;
    const ttlSeconds = Number(entry.ttlSeconds) > 0 ? Number(entry.ttlSeconds) : DEFAULT_AGENT_PRESENCE_TTL_SECONDS;
    return (now - lastSeenMs) <= ttlSeconds * 1000;
};

const upsertAgentPresence = async ({
    agentId,
    capabilities = [],
    status = 'online',
    ttlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS
}) => {
    const normalizedAgentId = String(agentId || '').trim();
    if (!normalizedAgentId) throw new Error('Missing --agent <agent-id>');

    const nowIso = new Date().toISOString();
    const registry = await loadAgentCapabilityRegistry();
    const existing = registry.agents[normalizedAgentId] || {};
    const nextCapabilities = normalizeCapabilityList(
        capabilities.length > 0
            ? capabilities
            : (Array.isArray(existing.capabilities) && existing.capabilities.length > 0
                ? existing.capabilities
                : getDefaultCapabilitiesForAgent(normalizedAgentId))
    );
    const normalizedTtl = Number(ttlSeconds) > 0 ? Number(ttlSeconds) : DEFAULT_AGENT_PRESENCE_TTL_SECONDS;
    const online = String(status || 'online').toLowerCase() !== 'offline';

    registry.agents[normalizedAgentId] = {
        capabilities: nextCapabilities,
        online,
        ttlSeconds: normalizedTtl,
        joinedAt: toIsoOrNull(existing.joinedAt) || nowIso,
        lastSeenAt: nowIso,
        updatedAt: nowIso
    };
    registry.updatedAt = nowIso;
    await saveAgentCapabilityRegistry(registry);
    return {
        registry,
        entry: registry.agents[normalizedAgentId],
        capabilities: nextCapabilities
    };
};

const resolveAgentCapabilities = async ({
    agentId,
    capabilitiesOption = '',
    ttlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS
}) => {
    const requestedCapabilities = parseCapabilitiesOption(capabilitiesOption);
    const { registry, entry, capabilities } = await upsertAgentPresence({
        agentId,
        capabilities: requestedCapabilities,
        status: 'online',
        ttlSeconds
    });
    return { registry, entry, capabilities };
};

const isStatusResolvedForDependency = (statusValue, completedValue) => {
    const normalized = normalizeStatus(statusValue, completedValue);
    return RESOLVED_DEPENDENCY_STATUSES.has(normalized);
};

const getTaskTextForHints = (task = {}) => String(task.text || task.title || task.taskText || '').trim();

const getTaskDependencies = (task = {}) => {
    const dependencyCandidates = [
        task.dependsOn,
        task.dependencies,
        task.blockedBy,
        task.prerequisiteTaskIds,
        task.swarm_intel && task.swarm_intel.dependsOn
    ];
    const flattened = dependencyCandidates.flatMap((entry) => toArray(entry));
    return [...new Set(
        flattened
            .map((entry) => {
                if (entry && typeof entry === 'object') {
                    return entry.id || entry.taskId || entry.subtaskId || '';
                }
                return String(entry || '').trim();
            })
            .filter(Boolean)
    )];
};

const getTaskRequiredCapabilities = (task = {}) => {
    const explicitCapabilities = [
        ...toArray(task.requiredCapabilities),
        ...toArray(task.capabilitiesRequired),
        ...toArray(task.swarm_intel && task.swarm_intel.requiredCapabilities),
        ...toArray(task.runtimeRequirements && task.runtimeRequirements.capabilities)
    ];
    const inferred = [];
    const hasBrowserFlag = Boolean(
        task.requires_browser
        || task.requiresBrowser
        || task.realBrowserRequired
        || task.needsBrowserVerification
    );
    if (hasBrowserFlag || BROWSER_HINT_PATTERN.test(getTaskTextForHints(task))) {
        inferred.push(BROWSER_RUNTIME_CAPABILITY);
    }
    return normalizeCapabilityList([...explicitCapabilities, ...inferred]);
};

const getDependencyMap = ({ vibeTasks = [], swarmTasks = [] }) => {
    const map = new Map();
    vibeTasks.forEach((task) => {
        if (task && task.id) {
            map.set(task.id, {
                status: normalizeStatus(task.status, task.completed),
                completed: Boolean(task.completed)
            });
        }
    });
    swarmTasks.forEach((task) => {
        if (task && task.id) {
            map.set(task.id, {
                status: getSwarmTaskStatus(task),
                completed: false
            });
        }
    });
    return map;
};

const evaluateTaskEligibility = ({
    task,
    dependencyMap,
    agentCapabilities = [],
    allowCapabilityOverride = false,
    agentId = ''
}) => {
    const requiredCapabilities = getTaskRequiredCapabilities(task);
    const dependencyIds = getTaskDependencies(task);
    const capabilitySet = new Set(normalizeCapabilityList(agentCapabilities));
    const missingCapabilities = allowCapabilityOverride
        ? []
        : requiredCapabilities.filter((capability) => !capabilitySet.has(capability));
    const ownershipGate = enforceRuntimeVerifierOwnershipGate({ task, agentId });
    const planOwnerGate = enforcePlanOwnerClaimGate({ task, agentId });
    const ownershipBlockers = ownershipGate.allowed
        ? []
        : [`runtime_verifier_reserved:${ownershipGate.requiredAgentId || RUNTIME_VERIFIER_AGENT_ID}`];
    if (!planOwnerGate.allowed) {
        ownershipBlockers.push(`plan_owner_locked:${planOwnerGate.lockedAgentId || 'unknown'}`);
    }
    const unresolvedDependencies = dependencyIds.filter((dependencyId) => {
        const state = dependencyMap.get(dependencyId);
        if (!state) return true;
        return !isStatusResolvedForDependency(state.status, state.completed);
    });

    return {
        requiredCapabilities,
        dependencyIds,
        missingCapabilities,
        ownershipBlockers,
        runtimeVerifierAgentId: ownershipGate.requiredAgentId || '',
        planOwnerAgentId: planOwnerGate.lockedAgentId || '',
        runtimeVerifierOwnershipBlocked: !ownershipGate.allowed,
        planOwnershipBlocked: !planOwnerGate.allowed,
        unresolvedDependencies,
        eligible: (
            missingCapabilities.length === 0
            && ownershipBlockers.length === 0
            && unresolvedDependencies.length === 0
        )
    };
};

const hasLedgerEntryForTaskId = async (taskId) => {
    const ledgerRaw = await fs.readFile(BUG_REASON_LEDGER_PATH, 'utf8');
    const taskIdPattern = new RegExp(`\\|\\s*${escapeRegExp(taskId)}\\s*\\|`);
    return taskIdPattern.test(ledgerRaw);
};

const buildSummaryTemplate = (protocol) => {
    if (protocol === REVIEW_PROTOCOLS.DEBUG) {
        return [
            'FAILURE_LAYER: AUTH',
            'ROOT_CAUSE: <one sentence>',
            'FIX: <one sentence>',
            'VALIDATION: <commands/runtime proof>',
            'NON_REGRESSION: <tests or checks>',
            'LEDGER: updated (task_id=<task-id>)'
        ].join('\n');
    }
    if (protocol === REVIEW_PROTOCOLS.NEW_FEATURE) {
        return [
            'FEATURE_NAME: <short label>',
            'IDENTITY_PRECHECK: completed (files=<comma-separated source-of-truth files>)',
            'INTENT: <behaviour delivered>',
            'VALIDATION: <commands/runtime proof>',
            'NON_REGRESSION: <tests or checks>',
            'APP_IDENTITY_UPDATES: <file path + what changed>',
            'PROJECT_STRUCTURE_UPDATES: <file path + what changed>',
            'META_UPDATES: <file path + what changed>'
        ].join('\n');
    }
    return '';
};

const instructionFileMatches = (instructionFiles = [], pattern) => (
    Array.isArray(instructionFiles)
    && instructionFiles.some((entry) => typeof entry === 'string' && pattern.test(entry))
);

const inferPlanReviewRoute = ({ instructionFiles = [], taskLane = '' } = {}) => {
    if (instructionFileMatches(instructionFiles, /new-feature-protocol\.json$/i)) return 'new_feature';
    if (instructionFileMatches(instructionFiles, /debug-protocol\.json$/i)) return 'debug';
    if (instructionFileMatches(instructionFiles, /automated_tests_rule\.json$/i)) return 'automated_tests';
    const lane = String(taskLane || '').toLowerCase();
    if (lane === 'add_feature') return 'new_feature';
    if (lane === 'debug') return 'debug';
    return 'others';
};

const normalizePlanVersion = (value = '') => {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized) return '';
    return PLAN_VERSION_PATTERN.test(normalized) ? normalized : '';
};

const getNextPlanVersion = (planReview = {}) => {
    const current = normalizePlanVersion(planReview.currentVersion || '');
    if (!current) return 'p1';
    const number = Number.parseInt(current.slice(1), 10);
    if (!Number.isFinite(number) || number < 1) return 'p1';
    return `p${number + 1}`;
};

const normalizePlanReviewDecision = (value = '') => {
    const normalized = String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (normalized === 'approve') return 'approve';
    if (normalized === 'approve_with_changes') return 'approve_with_changes';
    if (normalized === 'reject') return 'reject';
    return '';
};

const validateImplementationPlanText = (plan = '', expectedRoute = '') => {
    const normalized = String(plan || '').trim();
    if (!normalized) {
        return {
            allowed: false,
            reason: 'Missing --plan "<PLAN_V1 ...>" text.'
        };
    }
    const missingFields = PLAN_V1_REQUIRED_FIELDS.filter((field) => {
        const regex = new RegExp(`(?:^|\\n)\\s*${escapeRegExp(field)}\\s*`, 'i');
        return !regex.test(normalized);
    });
    if (missingFields.length > 0) {
        return {
            allowed: false,
            reason: `PLAN_V1 is missing required fields: ${missingFields.join(', ')}`
        };
    }
    const routeMatch = /(?:^|\n)\s*Route:\s*(.+)$/im.exec(normalized);
    const planRoute = String(routeMatch?.[1] || '').trim().toLowerCase();
    if (!PLAN_REVIEW_REQUIRED_ROUTES.has(planRoute)) {
        return {
            allowed: false,
            reason: `PLAN_V1 Route must be one of: ${[...PLAN_REVIEW_REQUIRED_ROUTES].join(', ')}.`
        };
    }
    if (expectedRoute && planRoute !== expectedRoute) {
        return {
            allowed: false,
            reason: `PLAN_V1 Route mismatch: expected "${expectedRoute}", got "${planRoute}".`
        };
    }
    return { allowed: true, reason: '' };
};

const validatePlanReviewSummaryText = (summary = '') => {
    const normalized = String(summary || '').trim();
    if (!normalized) {
        return {
            allowed: false,
            reason: 'Missing --review "<PLAN_REVIEW_V1 ...>" text.'
        };
    }
    const missingFields = PLAN_REVIEW_V1_REQUIRED_FIELDS.filter((field) => {
        const regex = new RegExp(`(?:^|\\n)\\s*${escapeRegExp(field)}\\s*`, 'i');
        return !regex.test(normalized);
    });
    if (missingFields.length > 0) {
        return {
            allowed: false,
            reason: `PLAN_REVIEW_V1 is missing required fields: ${missingFields.join(', ')}`
        };
    }
    const recommendationMatch = /(?:^|\n)\s*Recommendation:\s*(.+)$/im.exec(normalized);
    const recommendation = normalizePlanReviewDecision(recommendationMatch?.[1] || '');
    if (!recommendation) {
        return {
            allowed: false,
            reason: 'PLAN_REVIEW_V1 Recommendation must be: approve | approve_with_changes | reject.'
        };
    }
    return {
        allowed: true,
        reason: '',
        recommendation
    };
};

const buildPlanReviewRequestTaskId = ({
    taskId = '',
    ownerAgentId = '',
    planVersion = ''
}) => `${PLAN_REVIEW_TASK_TYPE_REQUEST}::${taskId}::${ownerAgentId}::${planVersion}`;

const buildPlanReviewedTaskId = ({
    taskId = '',
    ownerAgentId = '',
    planVersion = ''
}) => `${PLAN_REVIEW_TASK_TYPE_REVIEWED}::${taskId}::${ownerAgentId}::${planVersion}`;

const getPlanReviewStateFromTask = (task = {}) => {
    const swarmIntel = task.swarm_intel && typeof task.swarm_intel === 'object'
        ? task.swarm_intel
        : {};
    const planReview = swarmIntel.planReview && typeof swarmIntel.planReview === 'object'
        ? swarmIntel.planReview
        : null;
    return planReview;
};

const enforcePlanOwnerClaimGate = ({
    task = {},
    agentId = ''
}) => {
    const normalizedAgentId = normalizeAgentId(agentId);
    if (!normalizedAgentId) {
        return { allowed: true, reason: '', lockedAgentId: '' };
    }
    const planReview = getPlanReviewStateFromTask(task);
    if (!planReview) {
        return { allowed: true, reason: '', lockedAgentId: '' };
    }
    const lockedAgentId = normalizeAgentId(planReview.lockedToAgent || '');
    if (!lockedAgentId) {
        return { allowed: true, reason: '', lockedAgentId: '' };
    }
    if (lockedAgentId === normalizedAgentId) {
        return { allowed: true, reason: '', lockedAgentId };
    }
    return {
        allowed: false,
        lockedAgentId,
        reason: (
            `Plan review ownership gate: task is locked to "${lockedAgentId}" `
            + `until reviewed implementation plan is acknowledged by that owner.`
        )
    };
};

const enforceImplementationPlanReviewGate = ({
    task = {},
    agentId = ''
}) => {
    const mapping = getEffectiveMapping(task);
    const route = inferPlanReviewRoute({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (!PLAN_REVIEW_REQUIRED_ROUTES.has(route)) {
        return { allowed: true, reason: '', route, required: false };
    }

    const normalizedAgentId = normalizeAgentId(agentId);
    const planReview = getPlanReviewStateFromTask(task);
    if (!planReview || planReview.required !== true) {
        return {
            allowed: false,
            required: true,
            route,
            reason: (
                `Implementation plan review gate failed for route "${route}": missing plan review record. `
                + 'Run plan-review-request first, then wait for reviewed plan and owner acceptance.'
            )
        };
    }

    const state = String(planReview.state || '').trim().toLowerCase();
    const requestedBy = normalizeAgentId(planReview.requestedBy || '');
    const approvedBy = normalizeAgentId(planReview.approvedBy || '');
    const currentVersion = normalizePlanVersion(planReview.currentVersion || '');
    const approvedVersion = normalizePlanVersion(planReview.approvedVersion || '');

    if (!currentVersion) {
        return {
            allowed: false,
            required: true,
            route,
            reason: 'Implementation plan review gate failed: plan version is missing or invalid.'
        };
    }
    if (!requestedBy) {
        return {
            allowed: false,
            required: true,
            route,
            reason: 'Implementation plan review gate failed: requestedBy is missing.'
        };
    }
    if (requestedBy !== normalizedAgentId) {
        return {
            allowed: false,
            required: true,
            route,
            reason: (
                `Implementation plan review gate failed: task is owned by "${requestedBy}", `
                + `but action attempted by "${normalizedAgentId || 'unknown'}". Start a new plan review cycle for your agent.`
            )
        };
    }
    if (state !== 'approved') {
        return {
            allowed: false,
            required: true,
            route,
            reason: (
                `Implementation plan review gate failed: state is "${state || 'none'}". `
                + 'Owner must accept reviewed plan before runtime verification or mark-review.'
            )
        };
    }
    if (approvedBy !== requestedBy) {
        return {
            allowed: false,
            required: true,
            route,
            reason: 'Implementation plan review gate failed: approvedBy must match requestedBy (owner acceptance missing).'
        };
    }
    if (approvedVersion !== currentVersion) {
        return {
            allowed: false,
            required: true,
            route,
            reason: (
                `Implementation plan review gate failed: approvedVersion (${approvedVersion || 'none'}) `
                + `does not match currentVersion (${currentVersion}).`
            )
        };
    }

    return {
        allowed: true,
        reason: '',
        required: true,
        route,
        version: currentVersion
    };
};

const parseArgs = () => {
    const [, , command, ...rest] = process.argv;
    const options = {};
    const positionals = [];
    for (let i = 0; i < rest.length; i += 1) {
        const token = rest[i];
        if (!token.startsWith('--')) {
            positionals.push(token);
            continue;
        }
        const eqIndex = token.indexOf('=');
        if (eqIndex > 2) {
            const key = token.slice(2, eqIndex);
            options[key] = token.slice(eqIndex + 1);
            continue;
        }
        const key = token.slice(2);
        const next = rest[i + 1];
        if (!next || next.startsWith('--')) {
            options[key] = true;
            continue;
        }
        options[key] = next;
        i += 1;
    }
    return { command, options, positionals };
};

const extractTrailingPlanVersion = (parts = []) => {
    const list = Array.isArray(parts) ? [...parts] : [];
    if (list.length === 0) {
        return { text: '', planVersion: '' };
    }
    const last = String(list[list.length - 1] || '').trim().toLowerCase();
    if (PLAN_VERSION_PATTERN.test(last)) {
        return {
            text: list.slice(0, -1).join(' '),
            planVersion: last
        };
    }
    return {
        text: list.join(' '),
        planVersion: ''
    };
};

const normalizeStatus = (statusValue, completedValue) => {
    let status = typeof statusValue === 'string' ? statusValue.toLowerCase() : '';
    if (status === 'pending') status = 'open';
    if (status === 'review') status = 'for_review';
    if (status) return status;
    return completedValue ? 'completed' : 'open';
};

const readSummaryFile = async (summaryFilePath = '') => {
    const normalized = String(summaryFilePath || '').trim();
    if (!normalized) return '';
    const resolved = path.resolve(process.cwd(), normalized);
    return fs.readFile(resolved, 'utf8');
};

const buildMarkReviewRetryCommand = ({
    taskId,
    agentId,
    summaryFilePath = ''
}) => {
    const summaryFlag = String(summaryFilePath || '').trim()
        ? ` --summary-file "${String(summaryFilePath).trim()}"`
        : ` --summary-file ".agent/artifacts/review-${taskId}.txt"`;
    return (
        `node scripts/vibe-task-ops.js mark-review --task ${taskId} --agent ${agentId} `
        + `--verify "<verification command>"${summaryFlag}`
    );
};

const buildClaimWriteHint = ({
    agentId,
    capabilitiesOption = '',
    allowPreferredOverride = false,
    takeSuspended = false
}) => {
    const capabilityFlag = String(capabilitiesOption || '').trim()
        ? ` --capabilities "${String(capabilitiesOption).trim()}"`
        : '';
    const overrideFlag = allowPreferredOverride ? ' --allow-preferred-override' : '';
    const suspendedFlag = takeSuspended ? ' --take-suspended' : '';
    return `npm run vibe:claim-next -- --agent ${agentId} --allow-claim-write${overrideFlag}${suspendedFlag}${capabilityFlag}`;
};

const runShellCommand = async (command, cwd = process.cwd(), timeoutMs = 45000) => {
    try {
        const { stdout, stderr } = await execAsync(command, { cwd, timeout: timeoutMs });
        return {
            ok: true,
            stdout: stdout || '',
            stderr: stderr || '',
            error: '',
            code: 0
        };
    } catch (error) {
        const numericCode = Number.isFinite(Number(error && error.code)) ? Number(error.code) : null;
        return {
            ok: false,
            stdout: String((error && error.stdout) || ''),
            stderr: String((error && error.stderr) || ''),
            error: String((error && error.message) || 'Unknown error'),
            code: Number.isFinite(numericCode) ? numericCode : null
        };
    }
};

const summarizeCliOutput = (value = '', maxLength = 220) => {
    const normalized = normalizeCommentMessage(value);
    if (!normalized) return '';
    if (normalized.length <= maxLength) return normalized;
    return `${normalized.slice(0, maxLength - 3)}...`;
};

const isCommandNotFound = (result = {}) => {
    const haystack = [
        result.stderr,
        result.error
    ].join(' ').toLowerCase();
    return (
        haystack.includes('not recognized as an internal or external command')
        || haystack.includes('command not found')
        || haystack.includes('enoent')
    );
};

const isUnknownSubcommand = (result = {}) => {
    const haystack = [
        result.stdout,
        result.stderr,
        result.error
    ].join(' ');
    return BEADS_UNKNOWN_COMMAND_PATTERN.test(haystack);
};

const extractBeadsTaskId = (value = '') => {
    const text = String(value || '');
    const patterns = [
        /\b([A-Z]+-\d+)\b/,
        /\b(?:task|issue|item)\s*[#:]\s*([A-Za-z0-9_-]+)\b/i,
        /\bid\s*[=:]\s*([A-Za-z0-9_-]+)\b/i,
        /^\s*([0-9]+)\b/m
    ];
    for (const pattern of patterns) {
        const match = pattern.exec(text);
        if (match && match[1]) {
            return String(match[1]).trim();
        }
    }
    return '';
};

const findFirstIssueIdInJson = (value) => {
    if (!value) return '';
    if (Array.isArray(value)) {
        for (const entry of value) {
            const nested = findFirstIssueIdInJson(entry);
            if (nested) return nested;
        }
        return '';
    }
    if (typeof value !== 'object') return '';

    const directKeys = ['id', 'issue_id', 'issueId', 'bead_id', 'beadId'];
    for (const key of directKeys) {
        const candidate = value[key];
        if (typeof candidate === 'string' || typeof candidate === 'number') {
            return String(candidate).trim();
        }
    }

    const nestedKeys = ['issues', 'items', 'rows', 'data', 'results'];
    for (const key of nestedKeys) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
            const nested = findFirstIssueIdInJson(value[key]);
            if (nested) return nested;
        }
    }
    return '';
};

const inspectBeadsNextCommand = async (command) => {
    const result = await runShellCommand(command, SWARM_ROOT_PATH, BEADS_CMD_TIMEOUT_MS);
    const preview = summarizeCliOutput(result.stdout || result.stderr || result.error);
    if (isUnknownSubcommand(result)) {
        return {
            ok: false,
            unknownCommand: true,
            available: true,
            claimable: false,
            taskId: '',
            preview,
            reason: ''
        };
    }
    if (!result.ok && BEADS_NO_WORK_PATTERN.test(preview)) {
        return {
            ok: true,
            unknownCommand: false,
            available: true,
            claimable: false,
            taskId: '',
            preview,
            reason: 'No claimable Beads task found.'
        };
    }

    let parsedTaskId = extractBeadsTaskId(result.stdout || result.stderr);
    if (command.includes('--json')) {
        const rawJson = String(result.stdout || '').trim();
        if (rawJson) {
            try {
                const parsed = JSON.parse(rawJson);
                const jsonId = findFirstIssueIdInJson(parsed);
                if (jsonId) parsedTaskId = jsonId;
                if (!jsonId && Array.isArray(parsed) && parsed.length === 0) {
                    return {
                        ok: true,
                        unknownCommand: false,
                        available: true,
                        claimable: false,
                        taskId: '',
                        preview: preview || '[]',
                        reason: 'No claimable Beads task found.'
                    };
                }
            } catch {
                // Fall back to text parsing.
            }
        }
    }

    if (!result.ok) {
        return {
            ok: false,
            unknownCommand: false,
            available: true,
            claimable: false,
            taskId: '',
            preview,
            reason: preview || `Beads returned a non-zero result for \`${command}\`.`
        };
    }

    return {
        ok: true,
        unknownCommand: false,
        available: true,
        claimable: true,
        taskId: parsedTaskId || '',
        preview,
        reason: ''
    };
};

const getBeadsAvailability = async () => {
    if (beadsAvailabilityCache && typeof beadsAvailabilityCache === 'object') {
        return beadsAvailabilityCache;
    }
    const probe = await runShellCommand(`${BEADS_CLI_CMD} --help`, SWARM_ROOT_PATH, BEADS_CMD_TIMEOUT_MS);
    const available = probe.ok || !isCommandNotFound(probe);
    const result = {
        available,
        command: BEADS_CLI_CMD,
        message: available ? '' : 'Beads CLI (`bd`) is not installed or not in PATH.'
    };
    beadsAvailabilityCache = result;
    return result;
};

const inspectBeadsNext = async () => {
    const availability = await getBeadsAvailability();
    if (!availability.available) {
        return {
            available: false,
            claimable: false,
            preview: '',
            taskId: '',
            reason: availability.message
        };
    }

    const nextCommandCandidates = [
        `${BEADS_CLI_CMD} next`,
        `${BEADS_CLI_CMD} ready --limit 1 --json`,
        `${BEADS_CLI_CMD} ready --limit 1`
    ];
    let lastFailure = null;
    for (const command of nextCommandCandidates) {
        const inspected = await inspectBeadsNextCommand(command);
        if (inspected.unknownCommand) {
            lastFailure = inspected;
            continue;
        }
        return {
            available: inspected.available,
            claimable: inspected.claimable,
            preview: inspected.preview,
            taskId: inspected.taskId,
            reason: inspected.reason
        };
    }
    return {
        available: true,
        claimable: false,
        preview: lastFailure && lastFailure.preview ? lastFailure.preview : '',
        taskId: '',
        reason: 'Beads command set not supported by this version (no compatible next/ready command found).'
    };
};

const claimNextBeadsTask = async ({
    allowClaimWrite = false
} = {}) => {
    const next = await inspectBeadsNext();
    if (!next.available) {
        return {
            claimed: false,
            source: 'beads_unavailable',
            reason: next.reason || 'Beads CLI unavailable.'
        };
    }
    if (!next.claimable) {
        return {
            claimed: false,
            source: 'beads_none',
            reason: next.reason || 'No claimable Beads task found.',
            beadsPreview: next.preview || ''
        };
    }
    if (!allowClaimWrite) {
        return {
            claimed: false,
            source: 'beads_candidate',
            reason: 'Claim-write disabled by policy.',
            taskId: next.taskId || null,
            beadsPreview: next.preview || ''
        };
    }

    const claimCommands = [];
    claimCommands.push(`${BEADS_CLI_CMD} claim`);
    if (next.taskId) {
        claimCommands.push(`${BEADS_CLI_CMD} claim ${next.taskId}`);
        claimCommands.push(`${BEADS_CLI_CMD} update ${next.taskId} --claim`);
    }

    let lastErrorPreview = '';
    for (const command of claimCommands) {
        const claimResult = await runShellCommand(command, SWARM_ROOT_PATH, BEADS_CMD_TIMEOUT_MS);
        if (claimResult.ok) {
            const output = claimResult.stdout || claimResult.stderr;
            return {
                claimed: true,
                source: 'beads',
                taskId: extractBeadsTaskId(output) || next.taskId || null,
                beadsOutput: summarizeCliOutput(output)
            };
        }
        const errorPreview = summarizeCliOutput(claimResult.stderr || claimResult.error || claimResult.stdout);
        if (isUnknownSubcommand(claimResult)) {
            lastErrorPreview = errorPreview;
            continue;
        }
        if (BEADS_ALREADY_CLAIMED_PATTERN.test(errorPreview)) {
            return {
                claimed: false,
                source: 'beads_none',
                reason: errorPreview,
                taskId: next.taskId || null,
                beadsPreview: next.preview || ''
            };
        }
        lastErrorPreview = errorPreview;
    }

    return {
        claimed: false,
        source: 'beads_error',
        reason: lastErrorPreview || 'Failed to claim Beads task.',
        taskId: next.taskId || null,
        beadsPreview: next.preview || ''
    };
};

const buildRuntimeVerifyHint = ({
    taskId,
    agentId
}) => (
    `node scripts/vibe-task-ops.js runtime-verify --task ${taskId} --agent ${agentId} --verify "<browser command>" --evidence "URL: <route> ARTIFACT: <path/to/file.png> CONSOLE: <observed runtime result>"`
);

const appendProtocolRetryHint = ({
    message,
    taskId,
    agentId,
    summaryFilePath = ''
}) => {
    const retryCommand = buildMarkReviewRetryCommand({ taskId, agentId, summaryFilePath });
    return `${message}\n\nRetry command:\n${retryCommand}`;
};

const buildPlanReviewGateHints = ({
    taskId,
    agentId,
    task = {}
}) => {
    const planReview = getPlanReviewStateFromTask(task) || {};
    const ownerAgentId = normalizeAgentId(planReview.requestedBy || '') || normalizeAgentId(agentId) || '<owner-agent-id>';
    const reviewerAgentId = normalizeAgentId(planReview.reviewerAgent || '') || '<reviewer-agent-id>';
    const currentVersion = normalizePlanVersion(planReview.currentVersion || '') || 'p1';
    return [
        `node scripts/vibe-task-ops.js plan-review-request --task ${taskId} --agent ${ownerAgentId} --reviewer ${reviewerAgentId} --plan "<PLAN_V1 ...>" --plan-version ${currentVersion}`,
        `node scripts/vibe-task-ops.js plan-review-submit --task ${taskId} --agent ${reviewerAgentId} --for-agent ${ownerAgentId} --review "<PLAN_REVIEW_V1 ...>" --plan-version ${currentVersion}`,
        `node scripts/vibe-task-ops.js plan-review-accept --task ${taskId} --agent ${ownerAgentId} --decision approve_with_changes --notes "<accepted/rejected suggestions>" --plan-version ${currentVersion}`
    ].join('\n');
};

const enforceClaimStatusRule = ({
    targetStatus,
    takeSuspended = false
}) => {
    if (targetStatus === 'open' || targetStatus === 'pending') return { allowed: true, reason: '' };
    if (targetStatus === 'suspended' && takeSuspended) return { allowed: true, reason: '' };
    if (targetStatus === 'suspended') {
        return {
            allowed: false,
            reason: 'Task is suspended. Re-run claim-next with --take-suspended to resume parked work.'
        };
    }
    return {
        allowed: false,
        reason: `Task status "${targetStatus}" cannot transition to in_progress. Allowed claim source statuses: open/pending${takeSuspended ? ', suspended' : ''}.`
    };
};

const enforceReviewStatusRule = ({
    targetStatus
}) => {
    if (targetStatus === 'for_review' || targetStatus === 'review') {
        return {
            allowed: false,
            reason: 'Task is already in review. mark-review is terminal; only human reopen can resume AI work.'
        };
    }
    if (DONE_STATUSES.has(targetStatus)) {
        return {
            allowed: false,
            reason: `Task is already "${targetStatus}". AI review handoff is only valid for active work items.`
        };
    }
    return { allowed: true, reason: '' };
};

const isReviewTerminalStatus = (task = {}) => {
    const status = normalizeStatus(task.status, task.completed);
    return status === 'for_review' || status === 'review';
};

const enforceAiTerminalReviewLock = ({
    task = {},
    action = 'perform this action'
}) => {
    if (!isReviewTerminalStatus(task)) {
        return { allowed: true, reason: '' };
    }
    return {
        allowed: false,
        reason: `Terminal review lock: task is already in review. AI cannot ${action}. Human must reopen the task first.`
    };
};

const enforceReviewHandoffRule = ({
    task = {},
    agentId = '',
    requireActiveContribution = false
}) => {
    const normalizedAgentId = String(agentId || '').trim();
    if (!normalizedAgentId) {
        return {
            allowed: false,
            reason: 'Missing agent context for review handoff.'
        };
    }

    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const contributorRecord = contributions[normalizedAgentId];
    if (!contributorRecord) {
        return {
            allowed: false,
            reason: `Review handoff blocked: agent "${normalizedAgentId}" has no claim/contribution record on this task.`
        };
    }

    const contributorStatus = String(contributorRecord.status || '').toLowerCase();
    if (requireActiveContribution && contributorStatus !== 'in_progress') {
        return {
            allowed: false,
            reason: (
                `Review handoff blocked: agent "${normalizedAgentId}" is not actively in progress `
                + `(current status: ${contributorStatus || 'none'}). Claim the task first.`
            )
        };
    }

    const activeContributors = getActiveContributorIds(task);
    const otherActiveContributors = activeContributors.filter((id) => id !== normalizedAgentId);
    if (otherActiveContributors.length > 0) {
        return {
            allowed: false,
            reason: `Review handoff blocked: other contributors are still in progress (${otherActiveContributors.join(', ')}).`
        };
    }

    return { allowed: true, reason: '' };
};

const taskRequiresRuntimeVerification = (task = {}) => {
    const capabilities = getTaskRequiredCapabilities(task);
    if (capabilities.includes(BROWSER_RUNTIME_CAPABILITY) || capabilities.includes(UI_CONSOLE_RUNTIME_CAPABILITY)) {
        return true;
    }
    const taskText = String(task.text || '');
    return RUNTIME_VERIFICATION_TEXT_PATTERN.test(taskText);
};

const getRuntimeVerifierAgentId = (task = {}) => {
    const runtimeRequirements = task.runtimeRequirements && typeof task.runtimeRequirements === 'object'
        ? task.runtimeRequirements
        : {};
    const swarmIntel = task.swarm_intel && typeof task.swarm_intel === 'object'
        ? task.swarm_intel
        : {};
    const candidate = runtimeRequirements.runtimeVerifierAgent
        || task.runtimeVerifierAgent
        || swarmIntel.runtimeVerifierAgent
        || RUNTIME_VERIFIER_AGENT_ID;
    return normalizeAgentId(candidate) || RUNTIME_VERIFIER_AGENT_ID;
};

const enforceRuntimeVerifierOwnershipGate = ({
    task = {},
    agentId = ''
}) => {
    if (!taskRequiresRuntimeVerification(task)) {
        return { allowed: true, reason: '', requiredAgentId: '' };
    }
    const requiredAgentId = getRuntimeVerifierAgentId(task);
    if (!agentId) {
        return { allowed: true, reason: '', requiredAgentId };
    }
    if (normalizeAgentId(agentId) === requiredAgentId) {
        return { allowed: true, reason: '', requiredAgentId };
    }
    return {
        allowed: false,
        requiredAgentId,
        reason: (
            `Runtime verification ownership gate: this task is reserved for ${requiredAgentId}. `
            + `Agent "${agentId}" cannot claim/runtime-verify/mark-review this task.`
        )
    };
};

const getContributionByNormalizedAgentId = (contributions = {}, agentId = '') => {
    const normalized = normalizeAgentId(agentId);
    const hit = Object.entries(contributions || {}).find(([entryAgentId]) => normalizeAgentId(entryAgentId) === normalized);
    if (!hit) return { key: null, value: null };
    return { key: hit[0], value: hit[1] };
};

const hasRuntimeVerificationEvidenceFromVerifier = (task = {}) => {
    const requiredAgentId = getRuntimeVerifierAgentId(task);
    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { value } = getContributionByNormalizedAgentId(contributions, requiredAgentId);
    const runtimeVerification = value && typeof value.runtimeVerification === 'object'
        ? value.runtimeVerification
        : null;
    return Boolean(runtimeVerification && runtimeVerification.completedAt);
};

const enforceRuntimeOwnershipGovernance = (task = {}, previousTask = null) => {
    if (!task || typeof task !== 'object') return task;
    if (!taskRequiresRuntimeVerification(task)) return task;

    const requiredAgentId = getRuntimeVerifierAgentId(task);
    const nowIso = new Date().toISOString();
    let mutated = false;
    const next = { ...task };
    next.runtimeVerifierAgent = requiredAgentId;

    const runtimeRequirements = next.runtimeRequirements && typeof next.runtimeRequirements === 'object'
        ? { ...next.runtimeRequirements }
        : {};
    if (runtimeRequirements.runtimeVerifierAgent !== requiredAgentId) {
        runtimeRequirements.runtimeVerifierAgent = requiredAgentId;
        mutated = true;
    }
    next.runtimeRequirements = runtimeRequirements;

    const swarmIntel = next.swarm_intel && typeof next.swarm_intel === 'object'
        ? { ...next.swarm_intel }
        : {};
    if (swarmIntel.runtimeVerifierAgent !== requiredAgentId) {
        swarmIntel.runtimeVerifierAgent = requiredAgentId;
        mutated = true;
    }

    const contributions = next.aiContributions && typeof next.aiContributions === 'object'
        ? { ...next.aiContributions }
        : {};
    Object.entries(contributions).forEach(([contributorId, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        if (normalizeAgentId(contributorId) === requiredAgentId) return;
        const status = String(entry.status || '').toLowerCase();
        if (status === 'in_progress') {
            contributions[contributorId] = {
                ...entry,
                status: 'handoff_required',
                updatedAt: nowIso,
                handoffTo: requiredAgentId,
                handoffReason: 'runtime_verification_reserved'
            };
            mutated = true;
        }
    });
    next.aiContributions = contributions;

    const activeContributor = normalizeAgentId(swarmIntel.activeContributor || '');
    if (activeContributor && activeContributor !== requiredAgentId) {
        swarmIntel.activeContributor = null;
        mutated = true;
    }
    next.swarm_intel = swarmIntel;

    const currentStatus = normalizeStatus(next.status, next.completed);
    const previousStatus = normalizeStatus(previousTask?.status, previousTask?.completed);
    const requiresReopen = (
        (currentStatus === 'for_review' || currentStatus === 'review')
        && !hasRuntimeVerificationEvidenceFromVerifier(next)
    );
    if (requiresReopen) {
        next.status = currentStatus === 'review' ? 'review' : 'for_review';
        next.completed = false;
        next.aiComment = `Review blocked: runtime evidence missing for ${requiredAgentId}. Human must reopen to continue AI work.`;
        next.reviewValidationFailure = {
            at: nowIso,
            reasons: [
                `Runtime verification gate failed: missing ${requiredAgentId} runtime verification evidence for browser-required task.`
            ]
        };
        swarmIntel.activeContributor = null;
        mutated = true;
    }

    if (previousStatus !== normalizeStatus(next.status, next.completed)) {
        next.updatedAt = nowIso;
    }

    return mutated ? next : task;
};

const getRuntimeVerificationRecord = ({
    task = {},
    agentId = ''
}) => {
    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { value: normalizedEntry } = getContributionByNormalizedAgentId(contributions, agentId);
    const entry = normalizedEntry || contributions[String(agentId || '').trim()];
    const runtimeVerification = entry && typeof entry.runtimeVerification === 'object'
        ? entry.runtimeVerification
        : null;
    return runtimeVerification;
};

const enforceRuntimeVerificationGate = ({
    task = {},
    agentId = ''
}) => {
    if (!taskRequiresRuntimeVerification(task)) {
        return { allowed: true, reason: '' };
    }
    const ownershipGate = enforceRuntimeVerifierOwnershipGate({ task, agentId });
    if (!ownershipGate.allowed) {
        return {
            allowed: false,
            reason: ownershipGate.reason
        };
    }

    const requiredAgentId = ownershipGate.requiredAgentId || getRuntimeVerifierAgentId(task);
    const runtimeVerification = getRuntimeVerificationRecord({ task, agentId: requiredAgentId });
    if (!runtimeVerification || !runtimeVerification.completedAt) {
        return {
            allowed: false,
            reason: (
                `Runtime verification gate failed: missing ${requiredAgentId} runtime verification evidence `
                + 'for browser-required task. Run runtime-verify before mark-review.'
            )
        };
    }
    const evidence = normalizeCommentMessage(runtimeVerification.evidence || '');
    if (evidence.length < RUNTIME_VERIFICATION_EVIDENCE_MIN_LENGTH) {
        return {
            allowed: false,
            reason: (
                `Runtime verification gate failed: evidence must be at least `
                + `${RUNTIME_VERIFICATION_EVIDENCE_MIN_LENGTH} characters.`
            )
        };
    }
    const evidenceShape = validateRuntimeEvidenceShape(evidence);
    if (!evidenceShape.allowed) {
        return {
            allowed: false,
            reason: `Runtime verification gate failed: ${evidenceShape.reason}`
        };
    }

    const runtimeOracleEvidence = runtimeVerification
        && typeof runtimeVerification.oracleEvidence === 'object'
        ? runtimeVerification.oracleEvidence
        : null;
    if (!runtimeOracleEvidence || !runtimeOracleEvidence.command) {
        return {
            allowed: false,
            reason: 'Runtime verification gate failed: missing runtime oracle command evidence. Re-run runtime-verify with --verify.'
        };
    }
    const runtimeOracleCommand = String(runtimeOracleEvidence.command || '').trim();
    const runtimeCmdGate = enforceBrowserRuntimeVerifyCommand(runtimeOracleCommand);
    if (!runtimeCmdGate.allowed) {
        return {
            allowed: false,
            reason: `Runtime verification gate failed: ${runtimeCmdGate.reason}`
        };
    }

    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { key: runtimeVerifierKey, value: runtimeVerifierRecord } = getContributionByNormalizedAgentId(
        contributions,
        requiredAgentId
    );
    const contributorRecord = runtimeVerifierRecord || contributions[String(requiredAgentId || '').trim()] || {};
    const claimedAtMs = Date.parse(String(contributorRecord.claimedAt || ''));
    const verifiedAtMs = Date.parse(String(runtimeVerification.completedAt || ''));
    if (Number.isFinite(claimedAtMs) && Number.isFinite(verifiedAtMs) && verifiedAtMs < claimedAtMs) {
        return {
            allowed: false,
            reason: 'Runtime verification gate failed: runtime verification must be recorded after latest claim.'
        };
    }
    const oracleVerifiedAtMs = Date.parse(String(runtimeOracleEvidence.verifiedAt || ''));
    if (Number.isFinite(claimedAtMs) && Number.isFinite(oracleVerifiedAtMs) && oracleVerifiedAtMs < claimedAtMs) {
        return {
            allowed: false,
            reason: 'Runtime verification gate failed: runtime oracle verification predates latest claim.'
        };
    }

    if (!runtimeVerifierKey) {
        return {
            allowed: false,
            reason: `Runtime verification gate failed: missing ${requiredAgentId} contribution record.`
        };
    }

    return { allowed: true, reason: '' };
};

const isBoilerplateEvidence = (text = '') => {
    const normalized = String(text || '').trim();
    if (!normalized) return true;
    return BOILERPLATE_EVIDENCE_PATTERNS.some((pattern) => pattern.test(normalized));
};

const extractLabeledEvidenceValue = (text = '', pattern) => {
    const match = pattern.exec(String(text || ''));
    return match && match[1] ? normalizeCommentMessage(match[1]) : '';
};

const extractRuntimeEvidenceFields = (evidence = '') => {
    const normalized = normalizeCommentMessage(evidence);
    return {
        url: extractLabeledEvidenceValue(normalized, RUNTIME_EVIDENCE_URL_LABEL_PATTERN),
        artifact: extractLabeledEvidenceValue(normalized, RUNTIME_EVIDENCE_ARTIFACT_LABEL_PATTERN),
        context: extractLabeledEvidenceValue(normalized, RUNTIME_EVIDENCE_CONTEXT_LABEL_PATTERN)
    };
};

const validateRuntimeEvidenceShape = (evidence = '') => {
    const normalized = normalizeCommentMessage(evidence);
    if (normalized.length < RUNTIME_VERIFICATION_EVIDENCE_MIN_LENGTH) {
        return {
            allowed: false,
            reason: `Runtime verification evidence must be at least ${RUNTIME_VERIFICATION_EVIDENCE_MIN_LENGTH} characters.`,
            fields: null
        };
    }

    if (isBoilerplateEvidence(normalized)) {
        return {
            allowed: false,
            reason: (
                'Runtime verification failed: evidence appears to be boilerplate/generic text. '
                + 'Provide specific details: URLs visited, elements clicked, error content observed, network status.'
            ),
            fields: null
        };
    }

    if (!WORK_EVIDENCE_SIGNAL_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: (
                'Runtime verification failed: evidence must contain at least one specific technical reference '
                + '(URL, file path, error code, DOM selector, or test command). Generic claims are rejected.'
            ),
            fields: null
        };
    }

    const fields = extractRuntimeEvidenceFields(normalized);
    if (!fields.url) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: evidence must include "URL:" (or PAGE:/ROUTE:) with the verified route.',
            fields
        };
    }
    if (!fields.artifact) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: evidence must include "ARTIFACT:" (screenshot/har/log path).',
            fields
        };
    }
    if (!fields.context) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: evidence must include one labeled context field (CONSOLE:/NETWORK:/DOM:/SELECTOR:/ERROR:/RESULT:).',
            fields
        };
    }

    return { allowed: true, reason: '', fields };
};

const resolveArtifactPathCandidates = (rawArtifact = '') => {
    const raw = String(rawArtifact || '').trim();
    if (!raw) return [];
    if (/^https?:\/\//i.test(raw)) return [];

    const normalized = raw.replace(/^["']|["']$/g, '').replace(/\\/g, '/');
    const candidates = [
        path.resolve(process.cwd(), normalized),
        path.resolve(SWARM_ROOT_PATH, normalized)
    ];
    return [...new Set(candidates)];
};

const verifyRuntimeArtifactExists = async ({
    rawArtifact = '',
    claimedAt = ''
} = {}) => {
    const artifact = String(rawArtifact || '').trim();
    if (!ARTIFACT_FILE_EXTENSION_PATTERN.test(artifact)) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: ARTIFACT must reference a screenshot/har/log file path (e.g. .png/.har/.log/.json/.txt).'
        };
    }

    const normalizedArtifact = artifact.replace(/\\/g, '/');
    if (RUNTIME_ARTIFACT_DISALLOWED_PATH_PATTERN.test(normalizedArtifact)) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: ARTIFACT cannot use task attachment files. Capture a fresh runtime artifact after claim.'
        };
    }
    const candidates = resolveArtifactPathCandidates(artifact);
    if (candidates.length === 0) {
        return {
            allowed: false,
            reason: 'Runtime verification failed: ARTIFACT must be a local file path, not only a URL.'
        };
    }

    const claimedAtMs = Date.parse(String(claimedAt || ''));
    for (const candidate of candidates) {
        try {
            await fs.access(candidate);
            const stat = await fs.stat(candidate);
            const artifactMtimeMs = Number(stat?.mtimeMs || 0);
            if (Number.isFinite(claimedAtMs) && claimedAtMs > 0 && artifactMtimeMs < claimedAtMs) {
                return {
                    allowed: false,
                    reason: 'Runtime verification failed: ARTIFACT timestamp predates task claim. Capture a new artifact after claiming the task.'
                };
            }
            return { allowed: true, reason: '', path: candidate };
        } catch {
            // try next candidate
        }
    }

    return {
        allowed: false,
        reason: `Runtime verification failed: ARTIFACT file was not found (${artifact}).`
    };
};

const getFreshOnlineAgentEntries = (registryDoc = {}, now = Date.now()) => {
    const registry = ensureCapabilityRegistryShape(registryDoc);
    return Object.entries(registry.agents || {})
        .filter(([, entry]) => isPresenceFresh(entry, now))
        .map(([agentId, entry]) => ({
            agentId: normalizeAgentId(agentId),
            capabilities: normalizeCapabilityList(entry.capabilities || [])
        }))
        .filter((entry) => entry.agentId);
};

const getEligiblePeerAgentsForTask = ({
    task = {},
    forAgentId = '',
    registryDoc = {}
}) => {
    const normalizedForAgentId = normalizeAgentId(forAgentId);
    const onlineAgents = getFreshOnlineAgentEntries(registryDoc);
    const runtimeTask = taskRequiresRuntimeVerification(task);

    return onlineAgents.filter((entry) => {
        if (entry.agentId === normalizedForAgentId) return false;
        if (!runtimeTask) return true;
        return entry.capabilities.includes(BROWSER_RUNTIME_CAPABILITY);
    });
};

const taskRequiresPeerConfirmation = (task = {}) => {
    if (taskRequiresRuntimeVerification(task)) return true;
    const text = getTaskTextForHints(task);
    return HIGH_RISK_CONFIRMATION_PATTERN.test(text);
};

const validatePeerConfirmationEvidence = ({ task = {}, evidence = '' } = {}) => {
    const normalized = normalizeCommentMessage(evidence);
    if (normalized.length < PEER_CONFIRMATION_EVIDENCE_MIN_LENGTH) {
        return {
            allowed: false,
            reason: (
                `Peer confirmation failed: evidence must be at least `
                + `${PEER_CONFIRMATION_EVIDENCE_MIN_LENGTH} characters.`
            )
        };
    }
    if (isBoilerplateEvidence(normalized)) {
        return {
            allowed: false,
            reason: 'Peer confirmation failed: evidence appears to be boilerplate/generic text.'
        };
    }
    if (!WORK_EVIDENCE_SIGNAL_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: 'Peer confirmation failed: evidence must include technical references (URL, path, error, selector, or command).'
        };
    }

    if (taskRequiresRuntimeVerification(task)) {
        const runtimeShape = validateRuntimeEvidenceShape(normalized);
        if (!runtimeShape.allowed) {
            return {
                allowed: false,
                reason: `Peer confirmation failed: ${runtimeShape.reason}`
            };
        }
    }

    return { allowed: true, reason: '' };
};

const getPeerReviewConfirmationRecord = (task = {}) => (
    task && typeof task.peerReviewConfirmation === 'object' && task.peerReviewConfirmation
        ? task.peerReviewConfirmation
        : null
);

const enforcePeerReviewConfirmationGate = ({
    task = {},
    reviewAgentId = '',
    registryDoc = {}
}) => {
    if (!taskRequiresPeerConfirmation(task)) {
        return {
            allowed: true,
            required: false,
            reason: '',
            eligiblePeerAgentIds: []
        };
    }

    const normalizedReviewAgentId = normalizeAgentId(reviewAgentId);
    const eligiblePeers = getEligiblePeerAgentsForTask({
        task,
        forAgentId: normalizedReviewAgentId,
        registryDoc
    });
    if (eligiblePeers.length === 0) {
        return {
            allowed: true,
            required: false,
            reason: '',
            eligiblePeerAgentIds: []
        };
    }

    const record = getPeerReviewConfirmationRecord(task);
    if (!record) {
        return {
            allowed: false,
            required: true,
            reason: (
                'Peer confirmation gate failed: an eligible second AI must confirm completion before mark-review. '
                + 'Run peer-confirm first.'
            ),
            eligiblePeerAgentIds: eligiblePeers.map((entry) => entry.agentId)
        };
    }

    const confirmedBy = normalizeAgentId(record.confirmedBy || '');
    const confirmedFor = normalizeAgentId(record.confirmedFor || '');
    const confirmedAtMs = Date.parse(String(record.confirmedAt || ''));
    const eligiblePeerAgentIds = eligiblePeers.map((entry) => entry.agentId);

    if (!confirmedBy) {
        return { allowed: false, required: true, reason: 'Peer confirmation gate failed: confirmedBy is missing.', eligiblePeerAgentIds };
    }
    if (confirmedBy === normalizedReviewAgentId) {
        return { allowed: false, required: true, reason: 'Peer confirmation gate failed: reviewer and confirmer must be different agents.', eligiblePeerAgentIds };
    }
    if (!eligiblePeerAgentIds.includes(confirmedBy)) {
        return {
            allowed: false,
            required: true,
            reason: (
                `Peer confirmation gate failed: "${confirmedBy}" is not an eligible online peer for this task `
                + `(eligible: ${eligiblePeerAgentIds.join(', ')}).`
            ),
            eligiblePeerAgentIds
        };
    }
    if (confirmedFor !== normalizedReviewAgentId) {
        return {
            allowed: false,
            required: true,
            reason: `Peer confirmation gate failed: confirmation is for "${confirmedFor || 'unknown'}", expected "${normalizedReviewAgentId}".`,
            eligiblePeerAgentIds
        };
    }
    if (!Number.isFinite(confirmedAtMs)) {
        return { allowed: false, required: true, reason: 'Peer confirmation gate failed: confirmedAt is missing or invalid.', eligiblePeerAgentIds };
    }

    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { value: reviewerRecord } = getContributionByNormalizedAgentId(contributions, normalizedReviewAgentId);
    const reviewerClaimedAtMs = Date.parse(String(reviewerRecord?.claimedAt || ''));
    if (Number.isFinite(reviewerClaimedAtMs) && confirmedAtMs < reviewerClaimedAtMs) {
        return {
            allowed: false,
            required: true,
            reason: 'Peer confirmation gate failed: confirmation must be recorded after the reviewer claim time.',
            eligiblePeerAgentIds
        };
    }

    if (taskRequiresRuntimeVerification(task)) {
        const runtimeVerifierId = getRuntimeVerifierAgentId(task);
        const runtimeRecord = getRuntimeVerificationRecord({
            task,
            agentId: runtimeVerifierId
        });
        const runtimeAtMs = Date.parse(String(runtimeRecord?.completedAt || ''));
        if (Number.isFinite(runtimeAtMs) && confirmedAtMs < runtimeAtMs) {
            return {
                allowed: false,
                required: true,
                reason: 'Peer confirmation gate failed: confirmation must be recorded after runtime verification.',
                eligiblePeerAgentIds
            };
        }
    }

    const evidenceGate = validatePeerConfirmationEvidence({
        task,
        evidence: record.evidence || ''
    });
    if (!evidenceGate.allowed) {
        return {
            allowed: false,
            required: true,
            reason: evidenceGate.reason,
            eligiblePeerAgentIds
        };
    }

    return {
        allowed: true,
        required: true,
        reason: '',
        eligiblePeerAgentIds
    };
};

const enforceVerificationCommandStrength = ({
    verifyCmd = '',
    task = {}
}) => {
    const normalized = String(verifyCmd || '').trim();
    if (!normalized) {
        return { allowed: false, reason: 'Verification command is required.' };
    }
    if (WEAK_VERIFY_COMMAND_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: `Verification command is too weak and can bypass quality gates: "${normalized}".`
        };
    }
    if (NON_EXECUTING_VERIFY_FLAG_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: 'Verification command must execute validation, not --version/-v/--help.'
        };
    }

    if (taskRequiresPeerConfirmation(task) && !STRONG_RUNTIME_VERIFY_COMMAND_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: (
                'High-risk/runtime task requires a strong verification command '
                + '(playwright/cypress/test:e2e/vitest/jest/curl/newman/explicit verify script).'
            )
        };
    }
    if (taskRequiresPeerConfirmation(task)) {
        const runtimeCmdGate = enforceBrowserRuntimeVerifyCommand(normalized);
        if (!runtimeCmdGate.allowed) {
            return runtimeCmdGate;
        }
    }

    return { allowed: true, reason: '' };
};

const enforceBrowserRuntimeVerifyCommand = (verifyCmd = '') => {
    const normalized = String(verifyCmd || '').trim();
    if (!normalized) {
        return {
            allowed: false,
            reason: 'Runtime verification command is required. Use --verify "<browser command>".'
        };
    }
    if (WEAK_VERIFY_COMMAND_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: `Runtime verification command is too weak and can bypass runtime checks: "${normalized}".`
        };
    }
    if (NON_EXECUTING_VERIFY_FLAG_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: 'Runtime verification command must execute real app checks, not --version/-v/--help.'
        };
    }
    if (BARE_BROWSER_BINARY_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: 'Runtime verification command must run an executable test/check flow (not bare browser tool invocation).'
        };
    }
    if (!BROWSER_VERIFY_COMMAND_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: (
                'Runtime verification command must execute a real browser-capable tool '
                + '(playwright/cypress/puppeteer/selenium/chrome/chromium/test:e2e).'
            )
        };
    }
    return { allowed: true, reason: '' };
};

const enforceTaskSpecificVerificationRelevance = ({
    task = {},
    verifyCmd = '',
    summary = ''
}) => {
    const taskText = getTaskTextForHints(task);
    const evidenceText = `${String(verifyCmd || '').trim()} ${String(summary || '').trim()}`.toLowerCase();
    if (!taskText || !evidenceText) {
        return {
            allowed: false,
            reason: 'Task-specific validation gate failed: missing task text or verification evidence context.'
        };
    }

    for (const rule of TASK_VERIFY_RELEVANCE_RULES) {
        if (!rule.taskPattern.test(taskText)) continue;
        if (!rule.evidencePattern.test(evidenceText)) {
            return {
                allowed: false,
                reason: (
                    `Task-specific validation gate failed: verification evidence is not aligned with ${rule.label} scope. `
                    + 'Use a command and summary that directly validate the reported user-facing issue.'
                )
            };
        }
    }

    return { allowed: true, reason: '' };
};

// enforceMinimumWorkTimeGate removed (deprecated by strict protocol)

const enforceWorkEvidenceGate = ({
    summary = '',
    taskText = '',
    protocol = REVIEW_PROTOCOLS.NONE
}) => {
    const normalized = String(summary || '').trim();

    if (normalized.length < WORK_EVIDENCE_MIN_LENGTH) {
        return {
            allowed: false,
            reason: (
                `Work evidence gate failed: summary must be at least ${WORK_EVIDENCE_MIN_LENGTH} characters `
                + `(got ${normalized.length}). Provide a detailed description of work performed, `
                + 'files changed, and validation evidence.'
            )
        };
    }

    if (isBoilerplateEvidence(normalized)) {
        return {
            allowed: false,
            reason: (
                'Work evidence gate failed: summary appears to be boilerplate/generic text. '
                + 'Provide specific details: files modified, errors fixed, commands run, test results.'
            )
        };
    }

    if (!WORK_EVIDENCE_SIGNAL_PATTERN.test(normalized)) {
        return {
            allowed: false,
            reason: (
                'Work evidence gate failed: summary must contain at least one specific technical reference '
                + '(file path, command, error message, URL, test name, or DOM element). '
                + 'Generic descriptions without concrete evidence are rejected.'
            )
        };
    }

    return { allowed: true, reason: '' };
};

const isAutoPlaceholderTask = (task = {}) => {
    const text = String(task.text || '').trim();
    return AUTO_PLACEHOLDER_TASK_PATTERN.test(text);
};

const enforceReviewValidationGovernance = (task = {}, previousTask = null, options = {}) => {
    if (!task || typeof task !== 'object') return task;
    if (!hasAiContributions(task)) return task;

    const currentStatus = normalizeStatus(task.status, task.completed);
    if (currentStatus !== 'for_review' && currentStatus !== 'review') {
        return task;
    }

    const previousStatus = normalizeStatus(previousTask?.status, previousTask?.completed);
    const isTransitionToReview = previousStatus !== 'for_review' && previousStatus !== 'review';
    const auditExistingReview = Boolean(options && options.auditExistingReview);
    if (!isTransitionToReview && !auditExistingReview) {
        return task;
    }

    const reviewValidation = getReviewValidationRecord(task);
    const reasons = [];
    if (!reviewValidation) {
        reasons.push('missing reviewValidation stamp');
    }

    const method = String(reviewValidation?.method || '').trim();
    const normalizedMethod = method.toLowerCase();
    if (normalizedMethod === REVIEW_VALIDATION_METHOD_AUTO_PLACEHOLDER && isAutoPlaceholderTask(task)) {
        return task;
    }

    const normalizedValidatorId = normalizeAgentId(reviewValidation?.validatedBy || '');
    const validatedAtMs = Date.parse(String(reviewValidation?.validatedAt || ''));
    if (!normalizedValidatorId && normalizedMethod !== REVIEW_VALIDATION_METHOD_HUMAN_UI) {
        reasons.push('reviewValidation.validatedBy is missing');
    }
    if (!Number.isFinite(validatedAtMs)) {
        reasons.push('reviewValidation.validatedAt is missing or invalid');
    }
    if (normalizedMethod !== REVIEW_VALIDATION_METHOD_HUMAN_UI) {
        const verificationEvidence = reviewValidation && typeof reviewValidation.verificationEvidence === 'object'
            ? reviewValidation.verificationEvidence
            : null;
        const verifyCmd = String(verificationEvidence?.command || '').trim();
        if (!verifyCmd) {
            reasons.push('reviewValidation.verificationEvidence.command is missing');
        } else {
            const verifyStrengthGate = enforceVerificationCommandStrength({
                verifyCmd,
                task
            });
            if (!verifyStrengthGate.allowed) {
                reasons.push(`reviewValidation verification command rejected: ${verifyStrengthGate.reason}`);
            }
        }
    }

    const activeContributors = getActiveContributorIds(task);
    const activeOthers = activeContributors.filter((id) => normalizeAgentId(id) !== normalizedValidatorId);
    if (activeOthers.length > 0) {
        reasons.push(`other contributors still in progress: ${activeOthers.join(', ')}`);
    }

    if (taskRequiresRuntimeVerification(task)) {
        const runtimeGateAgent = normalizedMethod === REVIEW_VALIDATION_METHOD_HUMAN_UI
            ? getRuntimeVerifierAgentId(task)
            : (normalizedValidatorId || getRuntimeVerifierAgentId(task));
        const runtimeGate = enforceRuntimeVerificationGate({
            task,
            agentId: runtimeGateAgent
        });
        if (!runtimeGate.allowed) {
            reasons.push(runtimeGate.reason);
        }
    }

    if (normalizedMethod !== REVIEW_VALIDATION_METHOD_HUMAN_UI) {
        const contributions = task.aiContributions && typeof task.aiContributions === 'object'
            ? task.aiContributions
            : {};
        const { value: validatorRecord } = getContributionByNormalizedAgentId(contributions, normalizedValidatorId);
        if (!validatorRecord) {
            reasons.push(`validator "${normalizedValidatorId || 'unknown'}" has no contribution record`);
        } else {
            const validatorClaimedAtMs = Date.parse(String(validatorRecord.claimedAt || ''));
            if (Number.isFinite(validatorClaimedAtMs) && Number.isFinite(validatedAtMs) && validatedAtMs < validatorClaimedAtMs) {
                reasons.push('review validation was recorded before the latest claim');
            }
        }
        const commentGate = enforceReviewCommentPresence({
            task,
            agentId: normalizedValidatorId
        });
        if (!commentGate.allowed) {
            reasons.push(commentGate.reason);
        }
    } else if (normalizedValidatorId !== 'human_ui') {
        reasons.push('human_ui_submit_review must be validated by human_ui');
    }

    if (reasons.length === 0) {
        let mutated = false;
        const nextTask = { ...task };
        if (nextTask.reviewValidationFailure) {
            delete nextTask.reviewValidationFailure;
            mutated = true;
        }
        if (typeof nextTask.aiComment === 'string' && /^Review blocked:/i.test(nextTask.aiComment.trim())) {
            delete nextTask.aiComment;
            mutated = true;
        }
        return mutated ? nextTask : task;
    }

    const nowIso = new Date().toISOString();
    const terminalStatus = currentStatus === 'review' ? 'review' : 'for_review';
    return {
        ...task,
        status: terminalStatus,
        completed: false,
        updatedAt: nowIso,
        aiComment: `Review blocked: ${reasons[0]} Human must reopen to continue AI work.`,
        reviewValidationFailure: {
            at: nowIso,
            reasons
        },
        reviewLock: 'human_reopen_required'
    };
};

const applyTaskGovernance = (task = {}, previousTask = null, options = {}) => {
    const routed = applyTaskCreationRouting(task);
    const aiStatusGuarded = enforceAiReviewOnlyStatus(routed, previousTask);
    const runtimeGuarded = enforceRuntimeOwnershipGovernance(aiStatusGuarded, previousTask);
    return enforceReviewValidationGovernance(runtimeGuarded, previousTask, options);
};

const ensureFileExists = async (filePath, initialContent = '') => {
    try {
        await fs.access(filePath);
    } catch {
        await fs.writeFile(filePath, initialContent, 'utf8');
    }
};

const ensureClaimLedgerStubForTask = async ({
    taskId,
    agentId,
    taskText = ''
}) => {
    if (!taskId) return { created: false, reason: 'missing_task_id' };

    const lockPath = `${BUG_REASON_LEDGER_PATH}.lock`;
    await acquireLocalLock(lockPath);
    try {
        await ensureFileExists(BUG_REASON_LEDGER_PATH, '# Bug Reason Ledger\n');
        const ledgerRaw = await fs.readFile(BUG_REASON_LEDGER_PATH, 'utf8');
        const taskIdPattern = new RegExp(`\\|\\s*${escapeRegExp(taskId)}\\s*\\|`);
        if (taskIdPattern.test(ledgerRaw)) {
            return { created: false, reason: 'existing_entry' };
        }

        const nowIso = new Date().toISOString();
        const title = String(taskText || '(no summary)').replace(/\s+/g, ' ').trim().slice(0, 120);
        const line = `  - \`${nowIso} | ${agentId} | ${taskId} | TBD | evidence: claim-time stub | repro: pending triage | validation: pending triage | status: open | title: ${title}\``;

        let nextLedger = ledgerRaw;
        if (!nextLedger.includes(CLAIM_LEDGER_STUB_CAUSE_HEADER)) {
            const section = [
                '',
                CLAIM_LEDGER_STUB_CAUSE_HEADER,
                '- Bugs caused:',
                line,
                '- Fixes implemented:',
                '  - `pending`'
            ].join('\n');
            nextLedger = `${nextLedger.replace(/\s*$/, '')}\n${section}\n`;
        } else {
            const sectionStart = nextLedger.indexOf(CLAIM_LEDGER_STUB_CAUSE_HEADER);
            const nextSectionStart = nextLedger.indexOf('\n## Cause:', sectionStart + CLAIM_LEDGER_STUB_CAUSE_HEADER.length);
            const sectionEnd = nextSectionStart >= 0 ? nextSectionStart : nextLedger.length;
            const section = nextLedger.slice(sectionStart, sectionEnd);
            const bugsMarker = '- Bugs caused:';
            if (section.includes(bugsMarker)) {
                const markerAbsolute = sectionStart + section.indexOf(bugsMarker) + bugsMarker.length;
                nextLedger = `${nextLedger.slice(0, markerAbsolute)}\n${line}${nextLedger.slice(markerAbsolute)}`;
            } else {
                const appended = `${section.replace(/\s*$/, '')}\n${bugsMarker}\n${line}\n- Fixes implemented:\n  - \`pending\`\n`;
                nextLedger = `${nextLedger.slice(0, sectionStart)}${appended}${nextLedger.slice(sectionEnd)}`;
            }
        }

        await fs.writeFile(BUG_REASON_LEDGER_PATH, nextLedger, 'utf8');
        return { created: true, reason: '' };
    } finally {
        await releaseLocalLock(lockPath);
    }
};

const buildCheckSummary = ({
    agentId = '',
    total = 0,
    active = [],
    pending = [],
    pendingVisibleToAi = [],
    review = [],
    completed = [],
    suspended = [],
    myInProgress = [],
    nextClaimable = null,
    swarmTasks = [],
    effectiveSwarmClaimable = 0,
    duplicateGroups = [],
    blockedRows = [],
    beads = null
}) => ({
    agentId: agentId || null,
    counts: {
        total,
        active: active.length,
        pending: pending.length,
        pendingAiVisible: pendingVisibleToAi.length,
        review: review.length,
        completed: completed.length,
        suspended: suspended.length,
        inProgressForAgent: myInProgress.length,
        swarmTotal: swarmTasks.length,
        swarmClaimable: effectiveSwarmClaimable
    },
    nextClaimableTaskId: nextClaimable ? nextClaimable.id : null,
    beads: beads && typeof beads === 'object'
        ? {
            available: Boolean(beads.available),
            claimable: typeof beads.claimable === 'boolean' ? beads.claimable : null,
            taskId: beads.taskId || null,
            preview: beads.preview || '',
            reason: beads.reason || ''
        }
        : null,
    blockedTaskIds: blockedRows.map((row) => row.task?.id).filter(Boolean),
    duplicateGroups: duplicateGroups.map((group) => ({
        hash: group.hash,
        taskIds: group.taskIds,
        canonicalTaskId: group.canonicalTaskId || null,
        suppressedTaskIds: group.suppressedTaskIds || []
    }))
});

const normalizeCommentMessage = (value = '') => String(value).replace(/\s+/g, ' ').trim();

const buildSummaryHash = (summary = '') => {
    const normalized = normalizeCommentMessage(summary);
    if (!normalized) return '';
    return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 12);
};

const getReviewValidationRecord = (task = {}) => (
    task && typeof task.reviewValidation === 'object' && task.reviewValidation
        ? task.reviewValidation
        : null
);

const buildReviewValidationStamp = ({
    taskId = '',
    agentId = '',
    summary = '',
    method = REVIEW_VALIDATION_METHOD_PROTOCOL,
    validatedAt = '',
    verificationEvidence = null
} = {}) => {
    const normalizedAgentId = String(agentId || '').trim();
    const normalizedTaskId = String(taskId || '').trim();
    const iso = toIsoOrNull(validatedAt) || new Date().toISOString();
    return {
        version: REVIEW_VALIDATION_VERSION,
        method: String(method || REVIEW_VALIDATION_METHOD_PROTOCOL),
        taskId: normalizedTaskId,
        validatedBy: normalizedAgentId,
        validatedAt: iso,
        summaryHash: buildSummaryHash(summary),
        verificationEvidence
    };
};

const countWords = (value = '') => {
    const text = normalizeCommentMessage(value);
    if (!text) return 0;
    return text.split(' ').length;
};

const getTaskAiItemComments = (task = {}) => (
    Array.isArray(task && task.aiItemComments) ? task.aiItemComments : []
);

const getAgentReviewCommentFromTask = (task = {}, agentId = '') => {
    const normalizedAgentId = normalizeAgentId(agentId);
    if (!normalizedAgentId) return '';
    const matches = getTaskAiItemComments(task)
        .filter((entry) => normalizeAgentId(entry?.from || '') === normalizedAgentId)
        .map((entry) => normalizeCommentMessage(entry?.message || ''))
        .filter(Boolean);
    if (matches.length === 0) return '';
    return matches[matches.length - 1];
};

const extractSummaryFieldText = (summary = '', fieldKey = '') => {
    const escaped = String(fieldKey || '').trim().replace(/[_\s]+/g, '[_ ]+');
    if (!escaped) return '';
    const pattern = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*:\\s*(.+)$`, 'im');
    const match = pattern.exec(String(summary || ''));
    return match ? normalizeCommentMessage(match[1] || '') : '';
};

const clampCommentToWordLimit = (comment = '', maxWords = AI_COMMENT_MAX_WORDS) => {
    const normalized = normalizeCommentMessage(comment);
    if (!normalized) return '';
    const words = normalized.split(' ');
    if (words.length <= maxWords) return normalized;
    return words.slice(0, maxWords).join(' ');
};

const deriveReviewCommentFromSummary = (summary = '') => {
    const normalizedSummary = String(summary || '').trim();
    if (!normalizedSummary) return '';
    const prioritizedFields = ['WORK_SUMMARY', 'FIX', 'INTENT', 'VALIDATION', 'NON_REGRESSION', 'ROOT_CAUSE'];
    let candidate = '';
    for (const fieldKey of prioritizedFields) {
        const value = extractSummaryFieldText(normalizedSummary, fieldKey);
        if (value) {
            candidate = value;
            break;
        }
    }

    if (!candidate) {
        const lines = normalizedSummary
            .split(/\r?\n/)
            .map((line) => normalizeCommentMessage(line))
            .filter(Boolean)
            .map((line) => line.replace(/^[A-Z_ ]+\s*:\s*/i, '').trim())
            .filter(Boolean);
        candidate = lines[0] || '';
    }

    let comment = clampCommentToWordLimit(candidate);
    if (!comment) return '';
    if (countWords(comment) < AI_COMMENT_MIN_WORDS) {
        comment = clampCommentToWordLimit(
            `${comment} review evidence validated and ready for human review`
        );
    }
    return countWords(comment) >= AI_COMMENT_MIN_WORDS ? comment : '';
};

const enforceReviewCommentPresence = ({
    task = {},
    agentId = ''
}) => {
    const normalizedAgentId = normalizeAgentId(agentId);
    if (!normalizedAgentId) {
        return {
            allowed: false,
            reason: 'Review comment gate failed: validator identity is missing.'
        };
    }
    const agentComment = getAgentReviewCommentFromTask(task, normalizedAgentId);
    if (countWords(agentComment) >= AI_COMMENT_MIN_WORDS) {
        return { allowed: true, reason: '', comment: agentComment };
    }
    const aiComment = normalizeCommentMessage(task.aiComment || '');
    if (aiComment && !/^review blocked:/i.test(aiComment) && countWords(aiComment) >= AI_COMMENT_MIN_WORDS) {
        return { allowed: true, reason: '', comment: aiComment };
    }
    return {
        allowed: false,
        reason: (
            'Review comment gate failed: missing mandatory AI comment for review handoff. '
            + `Add an agent comment (${AI_COMMENT_MIN_WORDS}-${AI_COMMENT_MAX_WORDS} words).`
        )
    };
};

const getActiveContributorIds = (task = {}) => {
    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    return Object.entries(contributions)
        .filter(([, value]) => value && typeof value.status === 'string' && value.status.toLowerCase() === 'in_progress')
        .map(([agentId]) => agentId);
};

const hasAiContributions = (task = {}) => (
    Boolean(task)
    && typeof task === 'object'
    && task.aiContributions
    && typeof task.aiContributions === 'object'
    && Object.keys(task.aiContributions).length > 0
);

const enforceAiReviewOnlyStatus = (task = {}, previousTask = null) => {
    if (!hasAiContributions(task)) return task;

    const status = normalizeStatus(task.status, task.completed);
    if (status === 'for_review' || status === 'open' || status === 'pending') {
        return task;
    }

    if (status === 'review') {
        return {
            ...task,
            status: 'for_review',
            completed: false
        };
    }

    if (status !== 'completed' && status !== 'done') {
        return task;
    }

    const previousStatus = normalizeStatus(previousTask?.status, previousTask?.completed);
    const reviewLocked = previousStatus === 'for_review' || previousStatus === 'review';
    return {
        ...task,
        status: 'for_review',
        completed: false,
        aiComment: task.aiComment || (
            reviewLocked
                ? 'AI completion lock keeps this in review.'
                : 'AI cannot complete tasks directly. Sent to review.'
        )
    };
};

const isTaskVisibleToAi = (task = {}) => task.aiEnabled !== false;

const isBrowserRuntimeTask = (task = {}) => getTaskRequiredCapabilities(task).includes(BROWSER_RUNTIME_CAPABILITY);

const getOrderedTasks = async () => {
    // console.log('Fetching tasks from vibe_todos...');
    const tasks = await dataProvider.getTasks();
    // console.log(`Found ${tasks.length} tasks`);
    /*
    const tasks = snapshot.docs.map((entry) => {
        const data = entry.data();
        console.log(`Task Found: ID=${entry.id}, Status=${data.status}, Completed=${data.completed}`);
        return { id: entry.id, ...data };
    });
    */
    // Manual sort by order if present, or createdAt
    return tasks.sort((a, b) => {
        if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
        if (a.createdAt && b.createdAt) return new Date(a.createdAt) - new Date(b.createdAt);
        return 0;
    });
};

const getProtocolHint = (task = {}) => {
    const mapping = getEffectiveMapping(task);
    const instructionFiles = Array.isArray(mapping.instructionFiles) ? mapping.instructionFiles : [];
    const preferredRoute = instructionFiles.find((path) => (
        typeof path === 'string'
        && (/debug-protocol\.json$/i.test(path)
            || /new-feature-protocol\.json$/i.test(path)
            || /doubt-protocol\.json$/i.test(path)
            || /automated_tests_rule\.json$/i.test(path))
    ));
    const routeFile = preferredRoute || instructionFiles.find((path) => (
        typeof path === 'string'
        && !path.endsWith('PROJECT-meta.json')
        && !path.endsWith('TASK_EXECUTION_FLOW.md')
    ));
    return routeFile || 'N/A';
};

const loadSwarmQueue = async () => {
    try {
        const raw = await fs.readFile(SWARM_QUEUE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : { updated_at: null, tasks: [] };
    } catch {
        return { updated_at: null, tasks: [] };
    }
};

const saveSwarmQueue = async (queueDoc) => {
    const lockPath = `${SWARM_QUEUE_PATH}.lock`;
    await acquireLocalLock(lockPath);
    try {
        const serialized = `${JSON.stringify(queueDoc, null, 2)}\n`;
        await fs.writeFile(SWARM_QUEUE_PATH, serialized, 'utf8');
    } finally {
        await releaseLocalLock(lockPath);
    }
};

const getSwarmTaskArray = (queueDoc = {}) => {
    if (Array.isArray(queueDoc.tasks)) return queueDoc.tasks;
    if (Array.isArray(queueDoc.items)) return queueDoc.items;
    return [];
};

const getSwarmTaskStatus = (task = {}) => String(task.status || 'pending').toLowerCase();
const getSwarmAssignedAgent = (task = {}) => (
    task.assignedAgent || task.assignee || task.owner || task.claimedBy || null
);

const isSwarmClaimable = (task = {}) => {
    const status = getSwarmTaskStatus(task);
    const assigned = getSwarmAssignedAgent(task);
    return SWARM_PENDING_STATUSES.has(status) && !assigned;
};

const formatSwarmTaskLine = (task = {}) => {
    const status = getSwarmTaskStatus(task).toUpperCase();
    const assigned = getSwarmAssignedAgent(task) || 'none';
    const title = task.title || task.taskText || task.parentTaskSummary || '(untitled)';
    const parent = task.parentTaskId || task.taskId || 'n/a';
    const requiredCapabilities = getTaskRequiredCapabilities(task);
    const dependencyIds = getTaskDependencies(task);
    const capabilitySuffix = requiredCapabilities.length > 0 ? ` | capabilities=${requiredCapabilities.join(',')}` : '';
    const dependencySuffix = dependencyIds.length > 0 ? ` | dependsOn=${dependencyIds.join(',')}` : '';
    return `[${status}] ${title} | subtask=${task.id || 'n/a'} | parent=${parent} | assigned=${assigned}${capabilitySuffix}${dependencySuffix}`;
};

const getEffectiveMapping = (task = {}) => {
    if (task.taskLane && Array.isArray(task.instructionFiles) && task.instructionFiles.length > 0) {
        return {
            taskLane: task.taskLane,
            instructionFiles: task.instructionFiles
        };
    }
    return buildInstructionMappingForTask(task.text || '', task.taskLane);
};

const applyTaskCreationRouting = (task = {}) => {
    if (!task || typeof task !== 'object') return task;
    const next = { ...task };
    const hasText = Boolean(String(next.text || '').trim());
    if (hasText && (!next.taskLane || !Array.isArray(next.instructionFiles) || next.instructionFiles.length === 0)) {
        const mapped = buildInstructionMappingForTask(next.text || '', next.taskLane);
        if (!next.taskLane && mapped.taskLane) next.taskLane = mapped.taskLane;
        if ((!Array.isArray(next.instructionFiles) || next.instructionFiles.length === 0) && Array.isArray(mapped.instructionFiles)) {
            next.instructionFiles = mapped.instructionFiles;
        }
    }

    const requiredCapabilities = getTaskRequiredCapabilities(next);
    if (requiredCapabilities.length > 0) {
        next.requiredCapabilities = requiredCapabilities;
    }

    if (requiredCapabilities.includes(BROWSER_RUNTIME_CAPABILITY)) {
        const runtime = next.runtimeRequirements && typeof next.runtimeRequirements === 'object'
            ? next.runtimeRequirements
            : {};
        next.runtimeRequirements = {
            ...runtime,
            browserRuntime: true,
            runtimeVerifierAgent: runtime.runtimeVerifierAgent || RUNTIME_VERIFIER_AGENT_ID,
            capabilities: normalizeCapabilityList([
                ...toArray(runtime.capabilities),
                BROWSER_RUNTIME_CAPABILITY
            ])
        };
        next.runtimeVerifierAgent = next.runtimeVerifierAgent || RUNTIME_VERIFIER_AGENT_ID;
        const swarmIntel = next.swarm_intel && typeof next.swarm_intel === 'object'
            ? next.swarm_intel
            : {};
        next.swarm_intel = {
            ...swarmIntel,
            runtimeVerifierAgent: swarmIntel.runtimeVerifierAgent || RUNTIME_VERIFIER_AGENT_ID,
            requiredCapabilities: normalizeCapabilityList([
                ...toArray(swarmIntel.requiredCapabilities),
                BROWSER_RUNTIME_CAPABILITY
            ])
        };
    }

    return next;
};

const formatTaskLine = (task = {}) => {
    const status = normalizeStatus(task.status, task.completed);
    const mapping = getEffectiveMapping(task);
    const activeContributors = getActiveContributorIds(task);
    const claimability = (status === 'open' || status === 'pending') && activeContributors.length === 0 ? 'claimable' : 'busy';
    const requiredCapabilities = getTaskRequiredCapabilities(task);
    const dependencyIds = getTaskDependencies(task);
    const capabilitySuffix = requiredCapabilities.length > 0 ? ` | capabilities=${requiredCapabilities.join(',')}` : '';
    const dependencySuffix = dependencyIds.length > 0 ? ` | dependsOn=${dependencyIds.join(',')}` : '';
    const aiVisibility = isTaskVisibleToAi(task) ? 'on' : 'off';
    return `[${status.toUpperCase()}][${claimability}] ${task.text || '(no text)'} | id=${task.id} | lane=${mapping.taskLane || 'doubt'} | route=${getProtocolHint(task)} | active=${activeContributors.join(',') || 'none'} | ai=${aiVisibility}${capabilitySuffix}${dependencySuffix}`;
};

const summarizeBlockedWork = (blockedRows = []) => {
    if (!Array.isArray(blockedRows) || blockedRows.length === 0) {
        return {
            byCapability: new Map(),
            byDependency: new Map(),
            byOwnership: new Map()
        };
    }
    const byCapability = new Map();
    const byDependency = new Map();
    const byOwnership = new Map();

    blockedRows.forEach((row) => {
        (row.missingCapabilities || []).forEach((capability) => {
            if (!byCapability.has(capability)) {
                byCapability.set(capability, []);
            }
            byCapability.get(capability).push(row.task);
        });
        (row.unresolvedDependencies || []).forEach((dependencyId) => {
            if (!byDependency.has(dependencyId)) {
                byDependency.set(dependencyId, []);
            }
            byDependency.get(dependencyId).push(row.task);
        });
        (row.ownershipBlockers || []).forEach((ownershipKey) => {
            if (!byOwnership.has(ownershipKey)) {
                byOwnership.set(ownershipKey, []);
            }
            byOwnership.get(ownershipKey).push(row.task);
        });
    });

    return { byCapability, byDependency, byOwnership };
};

const getOnlineCapabilityCoverage = (registryDoc = {}) => {
    const registry = ensureCapabilityRegistryShape(registryDoc);
    const coverage = new Map();
    const now = Date.now();
    Object.entries(registry.agents || {}).forEach(([agentId, entry]) => {
        if (!isPresenceFresh(entry, now)) return;
        normalizeCapabilityList(entry.capabilities || []).forEach((capability) => {
            if (!coverage.has(capability)) {
                coverage.set(capability, []);
            }
            coverage.get(capability).push(agentId);
        });
    });
    return coverage;
};

const buildTaskCandidateAnalysis = ({
    tasks = [],
    dependencyMap,
    agentCapabilities = [],
    allowCapabilityOverride = false,
    agentId = ''
}) => {
    const claimable = tasks.filter((task) => getActiveContributorIds(task).length === 0);
    const rows = claimable.map((task) => {
        const evaluation = evaluateTaskEligibility({
            task,
            dependencyMap,
            agentCapabilities,
            allowCapabilityOverride,
            agentId
        });
        return {
            task,
            ...evaluation
        };
    });
    return {
        claimable,
        eligible: rows.filter((row) => row.eligible),
        blocked: rows.filter((row) => !row.eligible)
    };
};

const commandCheck = async (
    agentId,
    autoClaim = false,
    allowPreferredOverride = false,
    allowClaimWrite = false,
    capabilitiesOption = '',
    presenceTtlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS,
    takeSuspended = false,
    outputJson = false,
    compactJson = false
) => {
    const tasks = await getOrderedTasks();
    const total = tasks.length;
    const completed = tasks.filter((task) => {
        const s = normalizeStatus(task.status, task.completed);
        return s === 'completed' || s === 'done';
    });
    const active = tasks.filter((task) => {
        const s = normalizeStatus(task.status, task.completed);
        return s !== 'completed' && s !== 'done';
    });
    const pending = active.filter((task) => normalizeStatus(task.status, task.completed) === 'open');

    const pendingVisibleToAi = pending.filter((task) => isTaskVisibleToAi(task));
    const pendingHiddenFromAi = pending.filter((task) => !isTaskVisibleToAi(task));

    const review = active.filter((task) => {
        const s = normalizeStatus(task.status, task.completed);
        return s === 'review' || s === 'for_review';
    });
    const suspended = active.filter((task) => normalizeStatus(task.status, task.completed) === 'suspended');
    const claimSourceStatuses = new Set(takeSuspended ? ['open', 'pending', 'suspended'] : ['open', 'pending']);
    const claimSourceTasks = active.filter((task) => (
        claimSourceStatuses.has(normalizeStatus(task.status, task.completed))
        && isTaskVisibleToAi(task)
    ));
    const coalescedCandidates = coalesceTaskCandidatesByHash(claimSourceTasks, claimSourceStatuses);
    const candidatePool = [...coalescedCandidates.tasks].sort(compareTaskSortPriority);

    const swarmQueue = await loadSwarmQueue();
    const swarmTasks = getSwarmTaskArray(swarmQueue);
    const dependencyMap = getDependencyMap({ vibeTasks: tasks, swarmTasks });

    const capabilityContext = agentId
        ? await resolveAgentCapabilities({
            agentId,
            capabilitiesOption,
            ttlSeconds: presenceTtlSeconds
        })
        : { capabilities: [] };
    const agentCapabilities = capabilityContext.capabilities || [];

    const vibeCandidateAnalysis = buildTaskCandidateAnalysis({
        tasks: candidatePool,
        dependencyMap,
        agentCapabilities,
        allowCapabilityOverride: allowPreferredOverride,
        agentId
    });
    const nextClaimable = agentId
        ? (vibeCandidateAnalysis.eligible[0]?.task || null)
        : candidatePool.find((task) => getActiveContributorIds(task).length === 0);
    const myInProgress = agentId
        ? active.filter((task) => getActiveContributorIds(task).includes(agentId))
        : [];
    const swarmClaimable = swarmTasks.filter((task) => isSwarmClaimable(task));
    const swarmCandidateAnalysis = buildTaskCandidateAnalysis({
        tasks: swarmClaimable,
        dependencyMap,
        agentCapabilities,
        allowCapabilityOverride: allowPreferredOverride,
        agentId
    });
    const swarmInProgressForAgent = agentId
        ? swarmTasks.filter((task) => SWARM_IN_PROGRESS_STATUSES.has(getSwarmTaskStatus(task)) && getSwarmAssignedAgent(task) === agentId)
        : [];
    const effectiveSwarmClaimable = agentId ? swarmCandidateAnalysis.eligible.length : swarmClaimable.length;
    let beadsFallback = null;
    if (!nextClaimable && effectiveSwarmClaimable === 0) {
        beadsFallback = await inspectBeadsNext();
    }
    let autoClaimResult = null;
    if (autoClaim && agentId && !outputJson) {
        autoClaimResult = await commandClaimNext({
            agentId,
            allowPreferredOverride,
            allowClaimWrite,
            capabilitiesOption,
            presenceTtlSeconds,
            takeSuspended
        });
    } else if (autoClaim && agentId && outputJson) {
        autoClaimResult = {
            claimed: false,
            source: 'skipped',
            reason: 'autoClaim is disabled when --json output is requested.'
        };
    }

    const checkSummary = buildCheckSummary({
        agentId,
        total,
        active,
        pending,
        pendingVisibleToAi,
        review,
        completed,
        suspended,
        myInProgress,
        nextClaimable,
        swarmTasks,
        effectiveSwarmClaimable,
        duplicateGroups: coalescedCandidates.groups,
        blockedRows: vibeCandidateAnalysis.blocked,
        beads: beadsFallback
    });

    if (outputJson) {
        const payload = {
            ...checkSummary,
            options: {
                autoClaim,
                allowPreferredOverride,
                allowClaimWrite,
                takeSuspended
            },
            autoClaimResult
        };
        console.log(JSON.stringify(payload, null, compactJson ? 0 : 2));
        return payload;
    }

    console.log('--- VIBE TASK CHECK ---');
    console.log(`Total: ${total} | Active: ${active.length} | Pending: ${pending.length} (AI visible: ${pendingVisibleToAi.length}) | Suspended: ${suspended.length} | Review: ${review.length} | Completed: ${completed.length}`);
    if (agentId) {
        console.log(`Agent: ${agentId} | In-progress for agent: ${myInProgress.length}`);
        console.log(`Capabilities: ${agentCapabilities.join(',') || 'none'}`);
        console.log(`Auto-claim: ${autoClaim ? 'enabled' : 'disabled'}`);
        console.log(`Take suspended fallback: ${takeSuspended ? 'enabled' : 'disabled'}`);
    }

    if (coalescedCandidates.groups.length > 0) {
        console.log('\nDuplicate coalescing (normalized text hash):');
        coalescedCandidates.groups.slice(0, 8).forEach((group) => {
            const duplicates = group.suppressedTaskIds.join(',') || 'none';
            console.log(`- hash=${group.hash} canonical=${group.canonicalTaskId || 'n/a'} suppressed=${duplicates}`);
        });
    }

    if (myInProgress.length > 0) {
        console.log('\nMy in-progress task(s):');
        myInProgress.forEach((task) => console.log(`- ${formatTaskLine(task)}`));
    }

    if (nextClaimable) {
        console.log('\nNext claimable task:');
        console.log(`- ${formatTaskLine(nextClaimable)}`);
    } else {
        console.log('\nNo claimable task found in vibe_todos.');
        if (pendingVisibleToAi.length === 0) {
            if (review.length > 0 || completed.length > 0) {
                console.log(`Queue state note: pending_ai_visible=0, review=${review.length}, completed=${completed.length}.`);
                console.log('AI can only claim tasks in pending status (or suspended with --take-suspended).');
            }
            if (pending.length > 0 && pendingHiddenFromAi.length === pending.length) {
                console.log(`Queue state note: all ${pending.length} pending tasks are hidden from AI (aiEnabled=false).`);
            }
        }
        if (agentId && vibeCandidateAnalysis.blocked.length > 0) {
            const blockedSummary = summarizeBlockedWork(vibeCandidateAnalysis.blocked);
            if (blockedSummary.byDependency.size > 0) {
                console.log('Dependency-blocked tasks:');
                [...blockedSummary.byDependency.entries()].slice(0, 5).forEach(([dependencyId, blockedTasks]) => {
                    const taskIds = blockedTasks.map((task) => task.id).join(',');
                    console.log(`- waiting_on=${dependencyId} blocks=${taskIds}`);
                });
            }
            if (blockedSummary.byCapability.size > 0) {
                const capabilityCoverage = getOnlineCapabilityCoverage(capabilityContext.registry);
                console.log('Capability-blocked tasks:');
                [...blockedSummary.byCapability.entries()].slice(0, 5).forEach(([capability, blockedTasks]) => {
                    const providers = capabilityCoverage.get(capability) || [];
                    const providerLabel = providers.length > 0 ? providers.join(',') : 'none_online';
                    const taskIds = blockedTasks.map((task) => task.id).join(',');
                    console.log(`- requires=${capability} providers=${providerLabel} blocks=${taskIds}`);
                });
            }
            if (blockedSummary.byOwnership.size > 0) {
                console.log('Ownership-blocked tasks:');
                [...blockedSummary.byOwnership.entries()].slice(0, 5).forEach(([ownershipKey, blockedTasks]) => {
                    const taskIds = blockedTasks.map((task) => task.id).join(',');
                    const owner = String(ownershipKey).split(':')[1] || RUNTIME_VERIFIER_AGENT_ID;
                    console.log(`- requires_runtime_verifier=${owner} blocks=${taskIds}`);
                });
            }
        }
        if (pendingHiddenFromAi.length > 0 && !agentId) {
            console.log('\nPending task(s) hidden from AI queue:');
            pendingHiddenFromAi.forEach((task) => console.log(`- ${formatTaskLine(task)}`));
        }
        if (agentId && swarmCandidateAnalysis.eligible.length > 0) {
            console.log('\nFallback claimable swarm subtask:');
            console.log(`- ${formatSwarmTaskLine(swarmCandidateAnalysis.eligible[0].task)}`);
        } else if (!agentId && swarmClaimable.length > 0) {
            console.log('\nFallback claimable swarm subtask:');
            console.log(`- ${formatSwarmTaskLine(swarmClaimable[0])}`);
        } else if (beadsFallback && beadsFallback.available && beadsFallback.claimable) {
            console.log('\nFallback claimable Beads task:');
            const beadsLabel = beadsFallback.taskId || 'next';
            const beadsPreview = beadsFallback.preview ? ` | ${beadsFallback.preview}` : '';
            console.log(`- ${beadsLabel}${beadsPreview}`);
        } else if (beadsFallback && !beadsFallback.available && beadsFallback.reason) {
            console.log(`\nBeads fallback unavailable: ${beadsFallback.reason}`);
        }
    }

    if (review.length > 0 && !agentId) {
        console.log('\nReview queue (human gate):');
        review.forEach((task) => console.log(`- ${formatTaskLine(task)}`));
    }

    if (suspended.length > 0 && !agentId) {
        console.log('\nSuspended (parked) tasks:');
        suspended.forEach((task) => console.log(`- ${formatTaskLine(task)}`));
    }

    console.log(`\nSwarm queue: total=${swarmTasks.length} | claimable=${effectiveSwarmClaimable}`);
    if (swarmInProgressForAgent.length > 0) {
        console.log('My in-progress swarm subtask(s):');
        swarmInProgressForAgent.forEach((task) => console.log(`- ${formatSwarmTaskLine(task)}`));
    }

    if (autoClaimResult) {
        console.log('\nAuto-claim action:');
        console.log(`- source=${autoClaimResult.source || 'unknown'} task=${autoClaimResult.taskId || 'none'} claimed=${Boolean(autoClaimResult.claimed)}`);
        console.log('Do not stop after check. Continue execution with claimed task protocol.');
    }
};

const buildStandbyReport = ({
    agentId,
    vibeBlockedRows = [],
    swarmBlockedRows = [],
    registry = {}
}) => {
    const vibeSummary = summarizeBlockedWork(vibeBlockedRows);
    const swarmSummary = summarizeBlockedWork(swarmBlockedRows);
    const capabilityCoverage = getOnlineCapabilityCoverage(registry);
    const lines = [
        `[STANDBY] No compatible claimable task is currently available for ${agentId}.`
    ];

    const combinedDependencyEntries = [
        ...vibeSummary.byDependency.entries(),
        ...swarmSummary.byDependency.entries()
    ];
    if (combinedDependencyEntries.length > 0) {
        lines.push('Dependency blockers:');
        combinedDependencyEntries.slice(0, 6).forEach(([dependencyId, tasks]) => {
            const taskIds = tasks.map((task) => task.id).filter(Boolean).join(',');
            lines.push(`- waiting_on=${dependencyId} blocks=${taskIds || 'unknown'}`);
        });
    }

    const combinedCapabilityEntries = [
        ...vibeSummary.byCapability.entries(),
        ...swarmSummary.byCapability.entries()
    ];
    if (combinedCapabilityEntries.length > 0) {
        lines.push('Capability blockers:');
        combinedCapabilityEntries.slice(0, 6).forEach(([capability, tasks]) => {
            const providers = capabilityCoverage.get(capability) || [];
            const providerLabel = providers.length > 0 ? providers.join(',') : 'none_online';
            const taskIds = tasks.map((task) => task.id).filter(Boolean).join(',');
            lines.push(`- requires=${capability} providers=${providerLabel} blocks=${taskIds || 'unknown'}`);
        });
    }

    const combinedOwnershipEntries = [
        ...vibeSummary.byOwnership.entries(),
        ...swarmSummary.byOwnership.entries()
    ];
    if (combinedOwnershipEntries.length > 0) {
        lines.push('Ownership blockers:');
        combinedOwnershipEntries.slice(0, 6).forEach(([ownershipKey, tasks]) => {
            const owner = String(ownershipKey).split(':')[1] || RUNTIME_VERIFIER_AGENT_ID;
            const taskIds = tasks.map((task) => task.id).filter(Boolean).join(',');
            lines.push(`- runtime_verifier=${owner} blocks=${taskIds || 'unknown'}`);
        });
    }

    if (
        combinedDependencyEntries.length === 0
        && combinedCapabilityEntries.length === 0
        && combinedOwnershipEntries.length === 0
    ) {
        lines.push('- Queue is empty or all tasks are already in progress.');
    }
    return lines;
};

const claimNextSwarmSubtask = async ({
    agentId,
    dependencyMap,
    agentCapabilities = [],
    allowCapabilityOverride = false
}) => {
    const queueDoc = await loadSwarmQueue();
    const swarmTasks = getSwarmTaskArray(queueDoc);
    if (swarmTasks.length === 0) {
        return { claimed: null, blocked: [] };
    }

    const existingInProgress = swarmTasks.find((task) => (
        SWARM_IN_PROGRESS_STATUSES.has(getSwarmTaskStatus(task)) && getSwarmAssignedAgent(task) === agentId
    ));
    if (existingInProgress) {
        return { claimed: existingInProgress, blocked: [] };
    }

    const claimable = swarmTasks.filter((task) => isSwarmClaimable(task));
    const candidateAnalysis = buildTaskCandidateAnalysis({
        tasks: claimable,
        dependencyMap,
        agentCapabilities,
        allowCapabilityOverride,
        agentId
    });
    const candidate = candidateAnalysis.eligible[0]?.task || null;
    if (!candidate) {
        return { claimed: null, blocked: candidateAnalysis.blocked };
    }

    const nowIso = new Date().toISOString();
    candidate.status = 'in_progress';
    candidate.assignedAgent = agentId;
    candidate.claimedBy = agentId;
    candidate.claimedAt = candidate.claimedAt || nowIso;
    candidate.updatedAt = nowIso;
    queueDoc.updated_at = nowIso;

    await saveSwarmQueue(queueDoc);
    return { claimed: candidate, blocked: candidateAnalysis.blocked };
};

const commandClaimNext = async ({
    agentId,
    allowPreferredOverride = false,
    allowClaimWrite = false,
    capabilitiesOption = '',
    presenceTtlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS,
    takeSuspended = false,
    runtimeOwnershipRepairAttempted = false
}) => {
    if (!agentId) {
        throw new Error('Missing --agent <agent-id>');
    }

    const capabilityContext = await resolveAgentCapabilities({
        agentId,
        capabilitiesOption,
        ttlSeconds: presenceTtlSeconds
    });
    const agentCapabilities = capabilityContext.capabilities || [];

    const tasks = await getOrderedTasks();
    const swarmQueue = await loadSwarmQueue();
    const swarmTasks = getSwarmTaskArray(swarmQueue);
    const dependencyMap = getDependencyMap({ vibeTasks: tasks, swarmTasks });
    // normalizeStatus maps legacy "pending" to "open", so allow both here.
    const claimSourceStatuses = new Set(takeSuspended ? ['open', 'pending', 'suspended'] : ['open', 'pending']);
    const claimSourceTasks = tasks.filter((task) => (
        claimSourceStatuses.has(normalizeStatus(task.status, task.completed))
        && isTaskVisibleToAi(task)
    ));
    const coalescedCandidates = coalesceTaskCandidatesByHash(claimSourceTasks, claimSourceStatuses);
    const orderedCandidates = [...coalescedCandidates.tasks].sort(compareTaskSortPriority);
    const blockedExistingInProgress = tasks.find((task) => (
        getActiveContributorIds(task).includes(agentId)
        && normalizeStatus(task.status, task.completed) !== 'completed'
        && !enforceRuntimeVerifierOwnershipGate({ task, agentId }).allowed
    ));
    if (blockedExistingInProgress) {
        const ownershipGate = enforceRuntimeVerifierOwnershipGate({ task: blockedExistingInProgress, agentId });
        if (!allowClaimWrite) {
            console.log(`[SWARM] Claim blocked for ${blockedExistingInProgress.id}: ${ownershipGate.reason}`);
            return {
                claimed: false,
                source: 'blocked_runtime_ownership',
                taskId: blockedExistingInProgress.id,
                reason: ownershipGate.reason
            };
        }
        if (runtimeOwnershipRepairAttempted) {
            console.log(`[SWARM] Runtime ownership auto-repair already attempted for ${blockedExistingInProgress.id}.`);
            return {
                claimed: false,
                source: 'blocked_runtime_ownership',
                taskId: blockedExistingInProgress.id,
                reason: ownershipGate.reason
            };
        }

        const nowIso = new Date().toISOString();
        const requiredAgentId = ownershipGate.requiredAgentId || RUNTIME_VERIFIER_AGENT_ID;
        const releaseUpdates = {
            status: 'open',
            completed: false,
            updatedAt: nowIso,
            [`aiContributions.${agentId}.status`]: 'handoff_required',
            [`aiContributions.${agentId}.updatedAt`]: nowIso,
            [`aiContributions.${agentId}.handoffTo`]: requiredAgentId,
            [`aiContributions.${agentId}.handoffReason`]: 'runtime_verification_reserved',
            'swarm_intel.activeContributor': null,
            aiCoordination: {
                nextAgent: requiredAgentId,
                lastMessage: `${agentId} released runtime ownership to ${requiredAgentId}`,
                updatedAt: nowIso
            }
        };

        if (dataProvider.useLocal) {
            const thread = Array.isArray(blockedExistingInProgress.aiThread) ? [...blockedExistingInProgress.aiThread] : [];
            thread.push({
                from: agentId,
                to: 'all_agents',
                message: `RUNTIME_HANDOFF: ${blockedExistingInProgress.id} reserved for ${requiredAgentId}; ownership released.`,
                event: 'runtime_handoff',
                createdAt: nowIso
            });
            releaseUpdates.aiThread = thread;
        } else {
            releaseUpdates.aiThread = arrayUnion({
                from: agentId,
                to: 'all_agents',
                message: `RUNTIME_HANDOFF: ${blockedExistingInProgress.id} reserved for ${requiredAgentId}; ownership released.`,
                event: 'runtime_handoff',
                createdAt: nowIso
            });
            releaseUpdates['aiCoordination.updatedAt'] = serverTimestamp();
        }

        await dataProvider.updateTask(blockedExistingInProgress.id, releaseUpdates);
        console.log(`[SWARM] Released runtime task ${blockedExistingInProgress.id} to ${requiredAgentId}. Re-evaluating claim queue.`);
        return commandClaimNext({
            agentId,
            allowPreferredOverride,
            allowClaimWrite,
            capabilitiesOption,
            presenceTtlSeconds,
            takeSuspended,
            runtimeOwnershipRepairAttempted: true
        });
    }

    const existingInProgress = tasks.find((task) => (
        getActiveContributorIds(task).includes(agentId)
        && normalizeStatus(task.status, task.completed) !== 'completed'
        && enforceRuntimeVerifierOwnershipGate({ task, agentId }).allowed
    ));
    const vibeCandidateAnalysis = buildTaskCandidateAnalysis({
        tasks: orderedCandidates,
        dependencyMap,
        agentCapabilities,
        allowCapabilityOverride: allowPreferredOverride,
        agentId
    });
    const nextClaimable = vibeCandidateAnalysis.eligible[0]?.task || null;
    const target = existingInProgress || nextClaimable;

    if (!target) {
        const reviewCount = tasks.filter((task) => normalizeStatus(task.status, task.completed) === 'review').length;
        const completedCount = tasks.filter((task) => normalizeStatus(task.status, task.completed) === 'completed').length;
        const suspendedVisibleCount = tasks.filter((task) => (
            normalizeStatus(task.status, task.completed) === 'suspended'
            && isTaskVisibleToAi(task)
        )).length;
        const swarmFallback = allowClaimWrite
            ? await claimNextSwarmSubtask({
                agentId,
                dependencyMap,
                agentCapabilities,
                allowCapabilityOverride: allowPreferredOverride
            })
            : null;
        if (swarmFallback && swarmFallback.claimed) {
            console.log('No claimable Vibe task. Claimed swarm fallback subtask:');
            console.log(`- ${formatSwarmTaskLine(swarmFallback.claimed)}`);
            return {
                claimed: true,
                source: 'swarm',
                taskId: swarmFallback.claimed.id
            };
        }
        const beadsFallback = await claimNextBeadsTask({
            allowClaimWrite
        });
        if (beadsFallback.claimed) {
            const outputLabel = beadsFallback.beadsOutput ? ` | ${beadsFallback.beadsOutput}` : '';
            console.log(`No claimable Vibe/Swarm task. Claimed Beads fallback task: ${beadsFallback.taskId || 'claimed'}${outputLabel}`);
            return {
                claimed: true,
                source: 'beads',
                taskId: beadsFallback.taskId || null,
                beadsOutput: beadsFallback.beadsOutput || ''
            };
        }
        if (!allowClaimWrite && beadsFallback.source === 'beads_candidate') {
            const preview = beadsFallback.beadsPreview ? ` | ${beadsFallback.beadsPreview}` : '';
            console.log(`No claimable Vibe/Swarm task. Claim-write disabled; next Beads fallback candidate: ${beadsFallback.taskId || 'next'}${preview}`);
            const hint = buildClaimWriteHint({
                agentId,
                capabilitiesOption,
                allowPreferredOverride,
                takeSuspended
            });
            console.log(`Remediation: ${hint}`);
            return {
                claimed: false,
                source: 'beads_candidate',
                taskId: beadsFallback.taskId || null
            };
        }
        if (!allowClaimWrite) {
            const swarmClaimable = swarmTasks.filter((task) => isSwarmClaimable(task));
            const simulatedSwarmAnalysis = buildTaskCandidateAnalysis({
                tasks: swarmClaimable,
                dependencyMap,
                agentCapabilities,
                allowCapabilityOverride: allowPreferredOverride,
                agentId
            });
            const simulatedSwarmTarget = simulatedSwarmAnalysis.eligible[0]?.task || null;
            if (simulatedSwarmTarget) {
                console.log('No claimable Vibe task. Claim-write disabled; next swarm fallback candidate:');
                console.log(`- ${formatSwarmTaskLine(simulatedSwarmTarget)}`);
                const hint = buildClaimWriteHint({
                    agentId,
                    capabilitiesOption,
                    allowPreferredOverride,
                    takeSuspended
                });
                console.log(`Remediation: ${hint}`);
                return {
                    claimed: false,
                    source: 'swarm_candidate',
                    taskId: simulatedSwarmTarget.id
                };
            }
        }
        const standbyLines = buildStandbyReport({
            agentId,
            vibeBlockedRows: vibeCandidateAnalysis.blocked,
            swarmBlockedRows: swarmFallback ? swarmFallback.blocked : [],
            registry: capabilityContext.registry
        });
        if (claimSourceTasks.length === 0 && vibeCandidateAnalysis.blocked.length === 0) {
            if (reviewCount > 0 || completedCount > 0 || suspendedVisibleCount > 0) {
                console.log(
                    `[STANDBY] No pending AI-visible tasks. review=${reviewCount}, completed=${completedCount}, suspended=${suspendedVisibleCount}.`
                );
                console.log('[STANDBY] Claimable source statuses are pending (and suspended only with --take-suspended).');
            }
        }
        standbyLines.forEach((line) => console.log(line));
        if (beadsFallback && beadsFallback.source === 'beads_unavailable' && beadsFallback.reason) {
            console.log(`[STANDBY] Beads fallback unavailable: ${beadsFallback.reason}`);
        }
        if (beadsFallback && beadsFallback.source === 'beads_none') {
            const detail = beadsFallback.reason || 'No claimable Beads task found.';
            console.log(`[STANDBY] Beads checked: ${detail}`);
        }
        if (beadsFallback && beadsFallback.source === 'beads_error' && beadsFallback.reason) {
            console.log(`[STANDBY] Beads fallback error: ${beadsFallback.reason}`);
        }
        return {
            claimed: false,
            source: 'standby',
            standbyLines,
            beadsFallback: {
                source: beadsFallback.source,
                reason: beadsFallback.reason || '',
                taskId: beadsFallback.taskId || null
            }
        };
    }

    const targetStatus = normalizeStatus(target.status, target.completed);
    if (targetStatus === 'in_progress' && getActiveContributorIds(target).includes(agentId)) {
        console.log(`[SWARM] Agent ${agentId} already has task in progress: ${target.id}`);
        console.log(`- ${formatTaskLine(target)}`);
        return {
            claimed: true,
            source: 'vibe_existing',
            taskId: target.id
        };
    }

    const claimRule = enforceClaimStatusRule({
        targetStatus,
        takeSuspended
    });
    if (!claimRule.allowed) {
        console.log(`[SWARM] Claim blocked for ${target.id}: ${claimRule.reason}`);
        return {
            claimed: false,
            source: 'blocked',
            taskId: target.id,
            reason: claimRule.reason
        };
    }

    console.log(`\x1b[32m[SWARM] Agent ${agentId} targeting task: ${target.id}\x1b[0m`);
    if (isBrowserRuntimeTask(target)) {
        console.log(`[SWARM] Runtime verification needed. Capability check passed for ${BROWSER_RUNTIME_CAPABILITY}.`);
    }
    if (coalescedCandidates.groups.length > 0) {
        const duplicateGroup = coalescedCandidates.groups.find((group) => group.canonicalTaskId === target.id);
        if (duplicateGroup && duplicateGroup.suppressedTaskIds.length > 0) {
            console.log(`[SWARM] Duplicate coalescing active: ${target.id} is canonical for ${duplicateGroup.suppressedTaskIds.join(',')}`);
        }
    }

    if (!allowClaimWrite) {
        console.log('Claim-write disabled by policy. Next task candidate (read-only):');
        console.log(`- ${formatTaskLine(target)}`);
        const hint = buildClaimWriteHint({
            agentId,
            capabilitiesOption,
            allowPreferredOverride,
            takeSuspended
        });
        console.log(`Remediation: ${hint}`);
        return {
            claimed: false,
            source: 'vibe_candidate',
            taskId: target.id
        };
    }

    const nowIso = new Date().toISOString();
    const existingContribution = target.aiContributions && target.aiContributions[agentId]
        ? target.aiContributions[agentId]
        : {};
    const contributionPayload = {
        ...existingContribution,
        status: 'in_progress',
        role: existingContribution.role || 'contributor',
        claimedAt: existingContribution.claimedAt || nowIso,
        updatedAt: nowIso
    };

    const mapping = getEffectiveMapping(target);
    const protocol = inferReviewProtocol({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (protocol === REVIEW_PROTOCOLS.DEBUG) {
        const ledgerStub = await ensureClaimLedgerStubForTask({
            taskId: target.id,
            agentId,
            taskText: target.text || ''
        });
        if (ledgerStub.created) {
            console.log(`[LEDGER] Created claim-time stub entry for task ${target.id} in bug_reason_ledger.md.`);
        }
    }

    // Standardized Swarm Environment Boost
    const swarmIntel = {
        protocol: 'swarm.md',
        protocolPath: '.agent/workflows/swarm.md',
        protocolAlias: 'SWARM_INSTRUCTIONS',
        protocolVersion: '2026-02-13',
        workspace: {
            basePath: '.agent/swarm',
            intelFile: '.agent/swarm/swarm-intel.json',
            queueFile: '.agent/swarm/swarm-queue.json',
            handoffTemplate: '.agent/swarm/handoff-template.md',
            reportTemplate: '.agent/swarm/report-template.md'
        },
        splitRule: 'estimate_minutes_gt_1',
        parentTaskId: target.id,
        parentTaskText: target.text || '',
        activeContributor: agentId,
        planningMode: 'collaborative_swarm',
        reportContract: [
            'summary_of_work',
            'files_or_artifacts_touched',
            'validation_evidence',
            'open_risks_or_blockers',
            'next_agent_handoff'
        ],
        updatedAt: nowIso
    };

    // Prepare updates for dataProvider
    const updates = {
        updatedAt: nowIso,
        taskLane: mapping.taskLane,
        instructionFiles: mapping.instructionFiles,
        [`aiContributions.${agentId}`]: contributionPayload,
        aiCoordination: {
            nextAgent: null,
            lastMessage: `${agentId} claimed task`,
            updatedAt: new Date().toISOString()
        },
        swarm_intel: swarmIntel
    };

    // Simulating arrayUnion for local file
    if (dataProvider.useLocal) {
        const tasks = await dataProvider.getTasks();
        const t = tasks.find(x => x.id === target.id);
        const thread = t.aiThread || [];
        thread.push({
            from: agentId,
            to: 'all_agents',
            message: `CLAIMED: ${target.id} (${target.text || ''}) - Swarm environment established.`,
            event: 'claimed',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'all_agents',
            message: `CLAIMED: ${target.id} (${target.text || ''}) - Swarm environment established.`,
            event: 'claimed',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(target.id, updates);

    console.log('Claimed task:');
    console.log(`- ${formatTaskLine(target)}`);
    return {
        claimed: true,
        source: 'vibe',
        taskId: target.id
    };
};

const executeVerificationCommand = async (command, cwd = process.cwd()) => {
    try {
        const { stdout, stderr } = await execAsync(command, { cwd, timeout: 45000 });
        return { success: true, stdout, stderr };
    } catch (error) {
        return {
            success: false,
            stdout: error.stdout || '',
            stderr: error.stderr || error.message || 'Unknown error'
        };
    }
};

const commandMarkReview = async (taskId, agentId, summary, options = {}) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');
    const summaryFilePath = String(options.summaryFilePath || '').trim();
    const verifyCmd = String(options.verify || '').trim();

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'run mark-review again'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const planReviewGate = enforceImplementationPlanReviewGate({
        task,
        agentId
    });
    if (!planReviewGate.allowed) {
        const hint = buildPlanReviewGateHints({
            taskId,
            agentId,
            task
        });
        throw new Error(appendProtocolRetryHint({
            message: `${planReviewGate.reason}\n\nRequired commands:\n${hint}`,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    // --- Anti-bypass gate: Verification Oracle ---
    if (!verifyCmd) {
        throw new Error([
            'Anti-Bypass Protocol Violation: You must provide a verification command via --verify "<cmd>".',
            'This command must exit with code 0 to prove your work.'
        ].join('\n'));
    }

    const verifyStrengthGate = enforceVerificationCommandStrength({
        verifyCmd,
        task
    });
    if (!verifyStrengthGate.allowed) {
        throw new Error(appendProtocolRetryHint({
            message: verifyStrengthGate.reason,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    let verificationEvidence = null;
    console.log(`\x1b[36m[ORACLE] Executing verification: ${verifyCmd}\x1b[0m`);
    const result = await executeVerificationCommand(verifyCmd);

    if (!result.success) {
        const errorMsg = [
            `Verification failed (Exit Code != 0).`,
            `Command: ${verifyCmd}`,
            `STDOUT:\n${result.stdout}`,
            `STDERR:\n${result.stderr}`
        ].join('\n');
        throw new Error(errorMsg);
    }
    console.log(`\x1b[32m[ORACLE] Verification passed.\x1b[0m`);
    verificationEvidence = {
        command: verifyCmd,
        verifiedAt: new Date().toISOString(),
        outputHash: crypto.createHash('sha256').update(result.stdout + result.stderr).digest('hex')
    };
    // ---------------------------------------------

    const reviewTransition = enforceReviewStatusRule({
        targetStatus: normalizeStatus(task.status, task.completed)
    });
    if (!reviewTransition.allowed) {
        throw new Error(appendProtocolRetryHint({
            message: `Status transition blocked for task ${taskId}: ${reviewTransition.reason}`,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const reviewHandoff = enforceReviewHandoffRule({
        task,
        agentId,
        requireActiveContribution: true
    });
    if (!reviewHandoff.allowed) {
        throw new Error(appendProtocolRetryHint({
            message: reviewHandoff.reason,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    // --- Anti-bypass gate: minimum work time ---
    // Minimum work time gate removed (deprecated by strict protocol)

    // --- Anti-bypass gate: work evidence quality ---
    const normalizedSummaryForEvidence = String(summary || '').trim();
    const workEvidenceGate = enforceWorkEvidenceGate({
        summary: normalizedSummaryForEvidence,
        taskText: getTaskTextForHints(task)
    });
    if (!workEvidenceGate.allowed) {
        throw new Error(appendProtocolRetryHint({
            message: workEvidenceGate.reason,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const runtimeGate = enforceRuntimeVerificationGate({
        task,
        agentId
    });
    if (!runtimeGate.allowed) {
        const runtimeHint = buildRuntimeVerifyHint({ taskId, agentId });
        const message = `${runtimeGate.reason}\n\nRun runtime verification command:\n${runtimeHint}`;
        throw new Error(appendProtocolRetryHint({
            message,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const capabilityRegistry = await loadAgentCapabilityRegistry();
    const peerConfirmationGate = enforcePeerReviewConfirmationGate({
        task,
        reviewAgentId: agentId,
        registryDoc: capabilityRegistry
    });
    if (!peerConfirmationGate.allowed) {
        const peers = peerConfirmationGate.eligiblePeerAgentIds || [];
        const peerHint = peers.length > 0
            ? (
                `node scripts/vibe-task-ops.js peer-confirm --task ${taskId} --agent <peer-agent-id> `
                + `--for-agent ${agentId} --evidence "<peer validation evidence>"`
            )
            : '';
        const message = [
            peerConfirmationGate.reason,
            peerHint ? `Eligible peers: ${peers.join(', ')}` : '',
            peerHint ? `Run peer confirmation:\n${peerHint}` : ''
        ].filter(Boolean).join('\n\n');
        throw new Error(appendProtocolRetryHint({
            message,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const mapping = getEffectiveMapping(task);
    const protocol = inferReviewProtocol({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    const normalizedSummary = String(summary || '').trim();
    const relevanceGate = enforceTaskSpecificVerificationRelevance({
        task,
        verifyCmd,
        summary: normalizedSummary
    });
    if (!relevanceGate.allowed) {
        throw new Error(appendProtocolRetryHint({
            message: relevanceGate.reason,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const summaryErrors = validateReviewSummary({
        protocol,
        summary: normalizedSummary
    });

    if (summaryErrors.length > 0) {
        const template = buildSummaryTemplate(protocol);
        const detail = summaryErrors.map((entry) => `- ${entry}`).join('\n');
        const message = `Protocol gate failed for task ${taskId} (${protocol}).\n${detail}${template ? `\n\nExpected summary template:\n${template}` : ''}`;
        throw new Error(appendProtocolRetryHint({
            message,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    if (protocol === REVIEW_PROTOCOLS.DEBUG) {
        const hasLedgerEntry = await hasLedgerEntryForTaskId(taskId);
        if (!hasLedgerEntry) {
            const message = (
                `Protocol gate failed for task ${taskId}: bug_reason_ledger.md has no entry for this task ID. `
                + 'Update ledger first (cause-centric grouping), then mark review.'
            );
            throw new Error(appendProtocolRetryHint({
                message,
                taskId,
                agentId,
                summaryFilePath
            }));
        }
    }

    if (protocol === REVIEW_PROTOCOLS.NEW_FEATURE) {
        const contribution = task.aiContributions && typeof task.aiContributions === 'object'
            ? task.aiContributions[agentId]
            : null;
        const precheck = contribution && typeof contribution.featurePrecheck === 'object'
            ? contribution.featurePrecheck
            : null;
        const precheckFiles = Array.isArray(precheck?.files) ? precheck.files : [];

        if (!precheck || !precheck.completedAt) {
            const message = (
                `Protocol gate failed for task ${taskId}: missing feature precheck. `
                + 'Run vibe:feature-precheck before implementation and review handoff.'
            );
            throw new Error(appendProtocolRetryHint({
                message,
                taskId,
                agentId,
                summaryFilePath
            }));
        }
        if (precheckFiles.length === 0 || !precheckFiles.some((entry) => isSourceOfTruthPath(entry))) {
            const message = (
                `Protocol gate failed for task ${taskId}: precheck must include at least one source-of-truth file `
                + '(app-identity, project structure, or meta JSON).'
            );
            throw new Error(appendProtocolRetryHint({
                message,
                taskId,
                agentId,
                summaryFilePath
            }));
        }
    }

    const reviewComment = deriveReviewCommentFromSummary(normalizedSummary);
    if (!reviewComment) {
        const message = (
            'Review comment gate failed: unable to derive a mandatory AI comment from summary. '
            + `Provide a concise ${AI_COMMENT_MIN_WORDS}-${AI_COMMENT_MAX_WORDS} word comment via comment command first.`
        );
        throw new Error(appendProtocolRetryHint({
            message,
            taskId,
            agentId,
            summaryFilePath
        }));
    }

    const nowIso = new Date().toISOString();
    const peerConfirmationRecord = getPeerReviewConfirmationRecord(task);
    const reviewValidation = buildReviewValidationStamp({
        taskId,
        agentId,
        summary: normalizedSummary,
        verificationEvidence,
        method: REVIEW_VALIDATION_METHOD_PROTOCOL,
        validatedAt: nowIso
    });

    // [SAFETY] AI agents are RESTRICTED to 'review' status only. 
    // Human is the final gate for 'completed'.
    const updates = {
        updatedAt: nowIso,
        status: 'review',
        completed: false,
        aiComment: reviewComment,
        reviewValidation,
        ...(peerConfirmationRecord ? {
            peerReviewConfirmation: {
                ...peerConfirmationRecord,
                required: Boolean(peerConfirmationGate.required),
                validatedAtReview: nowIso
            }
        } : {}),
        [`aiContributions.${agentId}.status`]: 'completed', // Contribution is done, but task is for review
        [`aiContributions.${agentId}.updatedAt`]: nowIso,
        [`aiContributions.${agentId}.completedAt`]: nowIso,
        aiCoordination: {
            nextAgent: null,
            lastMessage: `${agentId} moved task to review`,
            updatedAt: new Date().toISOString()
        },
        'swarm_intel.updatedAt': nowIso
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const itemComments = getTaskAiItemComments(t);
        itemComments.push({
            from: agentId,
            message: reviewComment,
            createdAt: nowIso,
            maxWords: AI_COMMENT_MAX_WORDS
        });
        updates.aiItemComments = itemComments;
        const thread = t.aiThread || [];
        thread.push({
            from: agentId,
            to: 'human',
            message: reviewComment,
            event: 'comment',
            createdAt: nowIso
        });
        thread.push({
            from: agentId,
            to: 'human',
            message: normalizedSummary || `READY_FOR_REVIEW: ${taskId}`,
            event: 'review',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiItemComments = arrayUnion({
            from: agentId,
            message: reviewComment,
            createdAt: nowIso,
            maxWords: AI_COMMENT_MAX_WORDS
        });
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'human',
            message: reviewComment,
            event: 'comment',
            createdAt: nowIso
        });
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'human',
            message: normalizedSummary || `READY_FOR_REVIEW: ${taskId}`,
            event: 'review',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);

    console.log(`Task moved to review: ${taskId}`);
};

const commandRuntimeVerify = async (taskId, agentId, evidence, options = {}) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');

    const normalizedEvidence = normalizeCommentMessage(evidence);
    const verifyCmd = String(options.verify || '').trim();
    const note = options.note || '';

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'run runtime verification'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const ownershipGate = enforceRuntimeVerifierOwnershipGate({
        task,
        agentId
    });
    if (!ownershipGate.allowed) {
        throw new Error(ownershipGate.reason);
    }

    const reviewHandoff = enforceReviewHandoffRule({
        task,
        agentId,
        requireActiveContribution: true
    });
    if (!reviewHandoff.allowed) {
        throw new Error(reviewHandoff.reason);
    }

    const planReviewGate = enforceImplementationPlanReviewGate({
        task,
        agentId
    });
    if (!planReviewGate.allowed) {
        const hint = buildPlanReviewGateHints({
            taskId,
            agentId,
            task
        });
        throw new Error(`${planReviewGate.reason}\n\nRequired commands:\n${hint}`);
    }

    // --- Anti-bypass gate: minimum work time before verification ---
    // Minimum work time gate removed (deprecated by strict protocol)

    const runtimeCmdGate = enforceBrowserRuntimeVerifyCommand(verifyCmd);
    if (!runtimeCmdGate.allowed) {
        throw new Error(runtimeCmdGate.reason);
    }
    console.log(`\x1b[36m[RUNTIME-ORACLE] Executing browser verification: ${verifyCmd}\x1b[0m`);
    const verifyResult = await executeVerificationCommand(verifyCmd);
    if (!verifyResult.success) {
        const errorMsg = [
            'Runtime verification command failed (Exit Code != 0).',
            `Command: ${verifyCmd}`,
            `STDOUT:\n${verifyResult.stdout}`,
            `STDERR:\n${verifyResult.stderr}`
        ].join('\n');
        throw new Error(errorMsg);
    }
    console.log('\x1b[32m[RUNTIME-ORACLE] Browser verification command passed.\x1b[0m');

    const runtimeShape = validateRuntimeEvidenceShape(normalizedEvidence);
    if (!runtimeShape.allowed) {
        throw new Error(runtimeShape.reason);
    }

    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { value: currentContribution } = getContributionByNormalizedAgentId(contributions, agentId);
    const claimedAt = String(currentContribution?.claimedAt || '');

    const artifactGate = await verifyRuntimeArtifactExists({
        rawArtifact: runtimeShape.fields.artifact,
        claimedAt
    });
    if (!artifactGate.allowed) {
        throw new Error(artifactGate.reason);
    }

    const nowIso = new Date().toISOString();
    const normalizedNote = normalizeCommentMessage(note);
    const runtimeVerificationRecord = {
        completedAt: nowIso,
        evidence: normalizedEvidence,
        evidenceFields: runtimeShape.fields,
        artifactPath: artifactGate.path,
        note: normalizedNote,
        verifiedBy: agentId,
        oracleEvidence: {
            command: verifyCmd,
            verifiedAt: nowIso,
            outputHash: crypto.createHash('sha256').update(verifyResult.stdout + verifyResult.stderr).digest('hex')
        }
    };

    const updates = {
        [`aiContributions.${agentId}.runtimeVerification`]: runtimeVerificationRecord,
        [`aiContributions.${agentId}.updatedAt`]: nowIso,
        aiCoordination: {
            nextAgent: null,
            lastMessage: `${agentId} recorded runtime verification`,
            updatedAt: new Date().toISOString()
        }
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = t.aiThread || [];
        thread.push({
            from: agentId,
            to: 'all_agents',
            message: `RUNTIME_VERIFIED: ${taskId} | evidence=${normalizedEvidence}`,
            event: 'runtime_verification',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'all_agents',
            message: `RUNTIME_VERIFIED: ${taskId} | evidence=${normalizedEvidence}`,
            event: 'runtime_verification',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);

    console.log(`Runtime verification recorded for task: ${taskId}`);
};

const commandPeerConfirm = async (taskId, agentId, forAgentId, evidence, note = '') => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');
    if (!forAgentId) throw new Error('Missing --for-agent <agent-id>');

    const normalizedAgentId = normalizeAgentId(agentId);
    const normalizedForAgentId = normalizeAgentId(forAgentId);
    if (!normalizedAgentId || !normalizedForAgentId) {
        throw new Error('peer-confirm requires non-empty --agent and --for-agent values.');
    }
    if (normalizedAgentId === normalizedForAgentId) {
        throw new Error('peer-confirm requires different agents: confirmer cannot equal --for-agent.');
    }

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'run peer confirmation'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const contributions = task.aiContributions && typeof task.aiContributions === 'object'
        ? task.aiContributions
        : {};
    const { value: reviewerContribution } = getContributionByNormalizedAgentId(contributions, normalizedForAgentId);
    if (!reviewerContribution) {
        throw new Error(`peer-confirm blocked: target reviewer "${normalizedForAgentId}" has no contribution record on task ${taskId}.`);
    }

    const registryDoc = await loadAgentCapabilityRegistry();
    const eligiblePeerAgents = getEligiblePeerAgentsForTask({
        task,
        forAgentId: normalizedForAgentId,
        registryDoc
    });
    const eligiblePeerAgentIds = eligiblePeerAgents.map((entry) => entry.agentId);
    if (eligiblePeerAgentIds.length === 0) {
        throw new Error(
            `peer-confirm is not required for task ${taskId}: no eligible online peer agent is currently available.`
        );
    }
    if (!eligiblePeerAgentIds.includes(normalizedAgentId)) {
        throw new Error(
            `peer-confirm blocked: agent "${normalizedAgentId}" is not eligible. `
            + `Eligible peer agents: ${eligiblePeerAgentIds.join(', ')}.`
        );
    }

    const normalizedEvidence = normalizeCommentMessage(evidence);
    const evidenceGate = validatePeerConfirmationEvidence({
        task,
        evidence: normalizedEvidence
    });
    if (!evidenceGate.allowed) {
        throw new Error(evidenceGate.reason);
    }

    let artifactPath = '';
    if (taskRequiresRuntimeVerification(task)) {
        const fields = extractRuntimeEvidenceFields(normalizedEvidence);
        const artifactGate = await verifyRuntimeArtifactExists({
            rawArtifact: fields.artifact,
            claimedAt: reviewerContribution?.claimedAt || ''
        });
        if (!artifactGate.allowed) {
            throw new Error(artifactGate.reason);
        }
        artifactPath = artifactGate.path || '';
    }

    const nowIso = new Date().toISOString();
    const normalizedNote = normalizeCommentMessage(note);
    const peerReviewConfirmation = {
        version: REVIEW_VALIDATION_VERSION,
        confirmedBy: normalizedAgentId,
        confirmedFor: normalizedForAgentId,
        confirmedAt: nowIso,
        evidence: normalizedEvidence,
        note: normalizedNote,
        onlineAgentCountAtConfirmation: getFreshOnlineAgentEntries(registryDoc).length,
        taskRequiresRuntimeVerification: taskRequiresRuntimeVerification(task),
        artifactPath
    };

    const existingPeerContribution = contributions[normalizedAgentId] && typeof contributions[normalizedAgentId] === 'object'
        ? contributions[normalizedAgentId]
        : {};

    const updates = {
        peerReviewConfirmation,
        [`aiContributions.${normalizedAgentId}`]: {
            ...existingPeerContribution,
            role: existingPeerContribution.role || 'peer_reviewer',
            status: 'completed',
            claimedAt: existingPeerContribution.claimedAt || nowIso,
            updatedAt: nowIso,
            peerReviewConfirmation
        },
        aiCoordination: {
            nextAgent: normalizedForAgentId,
            lastMessage: `${normalizedAgentId} confirmed task for ${normalizedForAgentId}`,
            updatedAt: new Date().toISOString()
        }
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = t.aiThread || [];
        thread.push({
            from: normalizedAgentId,
            to: normalizedForAgentId,
            message: `PEER_CONFIRMED: ${taskId} | for=${normalizedForAgentId} | evidence=${normalizedEvidence}`,
            event: 'peer_confirmation',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: normalizedAgentId,
            to: normalizedForAgentId,
            message: `PEER_CONFIRMED: ${taskId} | for=${normalizedForAgentId} | evidence=${normalizedEvidence}`,
            event: 'peer_confirmation',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);
    console.log(`Peer confirmation recorded for task: ${taskId} (by ${normalizedAgentId} for ${normalizedForAgentId})`);
};

const commandFeaturePrecheck = async (taskId, agentId, filesRaw = '', note = '') => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'run feature precheck'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const mapping = getEffectiveMapping(task);
    const protocol = inferReviewProtocol({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });

    if (protocol !== REVIEW_PROTOCOLS.NEW_FEATURE) {
        throw new Error(`feature-precheck is only valid for new_feature tasks (task protocol: ${protocol})`);
    }

    const files = parseCsvList(filesRaw).map((entry) => normalizeFilePath(entry));
    if (files.length === 0) {
        throw new Error(
            'Missing --files "<comma-separated source-of-truth files>". '
            + 'Include at least one app-identity/project structure/meta JSON file.'
        );
    }
    if (!files.some((entry) => isSourceOfTruthPath(entry))) {
        throw new Error(
            'feature-precheck requires at least one source-of-truth file: app-identity.md, PROJECT_STRUCTURE.md, WORKSPACE_IDENTITY.md, or *meta*.json'
        );
    }

    const nowIso = new Date().toISOString();
    const normalizedNote = String(note || '').trim();

    const updates = {
        [`aiContributions.${agentId}.featurePrecheck`]: {
            completedAt: nowIso,
            files,
            note: normalizedNote
        },
        [`aiContributions.${agentId}.updatedAt`]: nowIso,
        aiCoordination: {
            nextAgent: null,
            lastMessage: `${agentId} completed feature precheck`,
            updatedAt: new Date().toISOString()
        }
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = t.aiThread || [];
        thread.push({
            from: agentId,
            to: 'all_agents',
            message: `FEATURE_PRECHECK: ${taskId} | files=${files.join(', ')}`,
            event: 'feature_precheck',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'all_agents',
            message: `FEATURE_PRECHECK: ${taskId} | files=${files.join(', ')}`,
            event: 'feature_precheck',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);

    console.log(`Feature precheck recorded for task: ${taskId}`);
    console.log(`- Files: ${files.join(', ')}`);
};

const commandPlanReviewRequest = async (taskId, agentId, reviewerAgentId, plan, options = {}) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');
    if (!reviewerAgentId) throw new Error('Missing --reviewer <agent-id>');

    const normalizedOwnerAgentId = normalizeAgentId(agentId);
    const normalizedReviewerAgentId = normalizeAgentId(reviewerAgentId);
    if (!normalizedOwnerAgentId || !normalizedReviewerAgentId) {
        throw new Error('plan-review-request requires valid --agent and --reviewer values.');
    }
    if (normalizedOwnerAgentId === normalizedReviewerAgentId) {
        throw new Error('plan-review-request requires a different reviewer agent.');
    }

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'request plan review'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const reviewHandoff = enforceReviewHandoffRule({
        task,
        agentId: normalizedOwnerAgentId,
        requireActiveContribution: true
    });
    if (!reviewHandoff.allowed) {
        throw new Error(reviewHandoff.reason);
    }

    const mapping = getEffectiveMapping(task);
    const route = inferPlanReviewRoute({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (!PLAN_REVIEW_REQUIRED_ROUTES.has(route)) {
        throw new Error(`plan-review-request is only required for debug/new_feature/automated_tests routes (task route: ${route}).`);
    }

    const normalizedPlan = String(plan || '').trim();
    const planValidation = validateImplementationPlanText(normalizedPlan, route);
    if (!planValidation.allowed) {
        throw new Error(planValidation.reason);
    }

    const existingPlanReview = getPlanReviewStateFromTask(task) || {};
    const requestedPlanVersion = normalizePlanVersion(options.planVersion || '');
    const planVersion = requestedPlanVersion || getNextPlanVersion(existingPlanReview);
    if (!planVersion) {
        throw new Error('plan-review-request requires a valid plan version (example: p1).');
    }

    const queueDoc = await loadSwarmQueue();
    const swarmTasks = getSwarmTaskArray(queueDoc);
    const requestTaskId = buildPlanReviewRequestTaskId({
        taskId,
        ownerAgentId: normalizedOwnerAgentId,
        planVersion
    });
    const existingRequestIndex = swarmTasks.findIndex((entry) => String(entry.id || '') === requestTaskId);
    if (existingRequestIndex >= 0) {
        const existingStatus = getSwarmTaskStatus(swarmTasks[existingRequestIndex]);
        if (!DONE_STATUSES.has(existingStatus) && existingStatus !== 'review' && existingStatus !== 'for_review') {
            throw new Error(
                `plan-review-request already exists and is active (${requestTaskId}, status=${existingStatus}). `
                + 'Finish or resolve it before requesting a new cycle.'
            );
        }
    }

    const nowIso = new Date().toISOString();
    const requestTask = {
        id: requestTaskId,
        title: `${PLAN_REVIEW_TASK_TYPE_REQUEST}: ${taskId} ${planVersion}`,
        taskText: `${PLAN_REVIEW_TASK_TYPE_REQUEST} ${taskId} ${planVersion}`,
        status: 'in_progress',
        assignedAgent: normalizedReviewerAgentId,
        claimedBy: normalizedReviewerAgentId,
        claimedAt: nowIso,
        updatedAt: nowIso,
        taskType: PLAN_REVIEW_TASK_TYPE_REQUEST,
        parentTaskId: taskId,
        parentTaskSummary: getTaskTextForHints(task),
        planVersion,
        route,
        ownerAgent: normalizedOwnerAgentId,
        reviewerAgent: normalizedReviewerAgentId,
        taskLane: mapping.taskLane,
        instructionFiles: mapping.instructionFiles,
        planSummary: normalizedPlan
    };
    if (existingRequestIndex >= 0) {
        swarmTasks[existingRequestIndex] = {
            ...swarmTasks[existingRequestIndex],
            ...requestTask
        };
    } else {
        swarmTasks.push(requestTask);
    }
    queueDoc.updated_at = nowIso;
    await saveSwarmQueue(queueDoc);

    const existingSwarmIntel = task.swarm_intel && typeof task.swarm_intel === 'object'
        ? task.swarm_intel
        : {};
    const planReview = {
        version: PLAN_REVIEW_GATE_VERSION,
        required: true,
        route,
        state: 'review_requested',
        currentVersion: planVersion,
        requestedBy: normalizedOwnerAgentId,
        reviewerAgent: normalizedReviewerAgentId,
        requestedAt: nowIso,
        requestTaskId,
        reviewedTaskId: null,
        reviewedBy: null,
        reviewedAt: null,
        recommendation: null,
        approvedVersion: null,
        approvedBy: null,
        approvedAt: null,
        lockedToAgent: normalizedOwnerAgentId,
        planSummary: normalizedPlan
    };

    const updates = {
        status: 'suspended',
        completed: false,
        updatedAt: nowIso,
        [`aiContributions.${normalizedOwnerAgentId}.status`]: 'blocked_plan_review',
        [`aiContributions.${normalizedOwnerAgentId}.updatedAt`]: nowIso,
        aiCoordination: {
            nextAgent: normalizedReviewerAgentId,
            lastMessage: `${normalizedOwnerAgentId} requested plan review ${planVersion} from ${normalizedReviewerAgentId}`,
            updatedAt: new Date().toISOString()
        },
        swarm_intel: {
            ...existingSwarmIntel,
            activeContributor: null,
            planReview,
            updatedAt: nowIso
        }
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = Array.isArray(t?.aiThread) ? [...t.aiThread] : [];
        thread.push({
            from: normalizedOwnerAgentId,
            to: normalizedReviewerAgentId,
            message: `PLAN_REVIEW_REQUESTED: ${taskId} | version=${planVersion} | reviewer=${normalizedReviewerAgentId}`,
            event: 'plan_review_request',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: normalizedOwnerAgentId,
            to: normalizedReviewerAgentId,
            message: `PLAN_REVIEW_REQUESTED: ${taskId} | version=${planVersion} | reviewer=${normalizedReviewerAgentId}`,
            event: 'plan_review_request',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);
    console.log(`Plan review requested: task=${taskId} version=${planVersion} reviewer=${normalizedReviewerAgentId}`);
    console.log(`Swarm subtask: ${requestTaskId}`);
};

const commandPlanReviewSubmit = async (taskId, agentId, forAgentId, review, options = {}) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');
    if (!forAgentId) throw new Error('Missing --for-agent <owner-agent-id>');

    const normalizedReviewerAgentId = normalizeAgentId(agentId);
    const normalizedOwnerAgentId = normalizeAgentId(forAgentId);
    if (!normalizedReviewerAgentId || !normalizedOwnerAgentId) {
        throw new Error('plan-review-submit requires valid --agent and --for-agent values.');
    }
    if (normalizedReviewerAgentId === normalizedOwnerAgentId) {
        throw new Error('plan-review-submit requires reviewer and owner to be different agents.');
    }

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'submit reviewed implementation plan'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const mapping = getEffectiveMapping(task);
    const route = inferPlanReviewRoute({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (!PLAN_REVIEW_REQUIRED_ROUTES.has(route)) {
        throw new Error(`plan-review-submit is only valid for debug/new_feature/automated_tests routes (task route: ${route}).`);
    }

    const inferredProtocol = inferReviewProtocol({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (route === 'debug' && inferredProtocol !== REVIEW_PROTOCOLS.DEBUG) {
        throw new Error(`plan-review-submit protocol mismatch: expected debug route, got ${inferredProtocol}.`);
    }
    if (route === 'new_feature' && inferredProtocol !== REVIEW_PROTOCOLS.NEW_FEATURE) {
        throw new Error(`plan-review-submit protocol mismatch: expected new_feature route, got ${inferredProtocol}.`);
    }
    if (route === 'automated_tests' && !instructionFileMatches(mapping.instructionFiles, /automated_tests_rule\.json$/i)) {
        throw new Error('plan-review-submit protocol mismatch: automated_tests route file is missing.');
    }

    const normalizedReview = String(review || '').trim();
    const reviewValidation = validatePlanReviewSummaryText(normalizedReview);
    if (!reviewValidation.allowed) {
        throw new Error(reviewValidation.reason);
    }

    const planReview = getPlanReviewStateFromTask(task);
    if (!planReview || planReview.required !== true) {
        throw new Error('plan-review-submit blocked: parent task has no active plan-review request.');
    }
    if (String(planReview.state || '').toLowerCase() !== 'review_requested') {
        throw new Error(`plan-review-submit blocked: expected state=review_requested, got ${String(planReview.state || 'none')}.`);
    }

    const expectedOwnerAgentId = normalizeAgentId(planReview.requestedBy || '');
    const expectedReviewerAgentId = normalizeAgentId(planReview.reviewerAgent || '');
    if (expectedOwnerAgentId !== normalizedOwnerAgentId) {
        throw new Error(
            `plan-review-submit blocked: --for-agent (${normalizedOwnerAgentId}) does not match requestedBy (${expectedOwnerAgentId || 'none'}).`
        );
    }
    if (expectedReviewerAgentId && expectedReviewerAgentId !== normalizedReviewerAgentId) {
        throw new Error(
            `plan-review-submit blocked: reviewer mismatch. requested reviewer=${expectedReviewerAgentId}, actual=${normalizedReviewerAgentId}.`
        );
    }

    const requestedVersion = normalizePlanVersion(options.planVersion || '');
    const planVersion = requestedVersion || normalizePlanVersion(planReview.currentVersion || '');
    if (!planVersion) {
        throw new Error('plan-review-submit blocked: missing current plan version.');
    }
    if (planVersion !== normalizePlanVersion(planReview.currentVersion || '')) {
        throw new Error(
            `plan-review-submit blocked: version mismatch. current=${normalizePlanVersion(planReview.currentVersion || '')}, provided=${planVersion}.`
        );
    }

    const queueDoc = await loadSwarmQueue();
    const swarmTasks = getSwarmTaskArray(queueDoc);
    const requestTaskId = String(planReview.requestTaskId || buildPlanReviewRequestTaskId({
        taskId,
        ownerAgentId: normalizedOwnerAgentId,
        planVersion
    }));
    const requestTaskIndex = swarmTasks.findIndex((entry) => String(entry.id || '') === requestTaskId);
    if (requestTaskIndex >= 0) {
        swarmTasks[requestTaskIndex] = {
            ...swarmTasks[requestTaskIndex],
            status: 'review',
            updatedAt: new Date().toISOString(),
            recommendation: reviewValidation.recommendation,
            reviewSummary: normalizedReview
        };
    }

    const nowIso = new Date().toISOString();
    const reviewedTaskId = buildPlanReviewedTaskId({
        taskId,
        ownerAgentId: normalizedOwnerAgentId,
        planVersion
    });
    const reviewedTaskPayload = {
        id: reviewedTaskId,
        title: `${PLAN_REVIEW_TASK_TYPE_REVIEWED}: ${taskId} ${planVersion}`,
        taskText: `${PLAN_REVIEW_TASK_TYPE_REVIEWED} ${taskId} ${planVersion}`,
        status: 'review',
        assignedAgent: normalizedOwnerAgentId,
        claimedBy: normalizedReviewerAgentId,
        claimedAt: nowIso,
        updatedAt: nowIso,
        taskType: PLAN_REVIEW_TASK_TYPE_REVIEWED,
        parentTaskId: taskId,
        parentTaskSummary: getTaskTextForHints(task),
        planVersion,
        route,
        ownerAgent: normalizedOwnerAgentId,
        reviewerAgent: normalizedReviewerAgentId,
        recommendation: reviewValidation.recommendation,
        reviewSummary: normalizedReview
    };
    const reviewedTaskIndex = swarmTasks.findIndex((entry) => String(entry.id || '') === reviewedTaskId);
    if (reviewedTaskIndex >= 0) {
        swarmTasks[reviewedTaskIndex] = {
            ...swarmTasks[reviewedTaskIndex],
            ...reviewedTaskPayload
        };
    } else {
        swarmTasks.push(reviewedTaskPayload);
    }
    queueDoc.updated_at = nowIso;
    await saveSwarmQueue(queueDoc);

    const existingSwarmIntel = task.swarm_intel && typeof task.swarm_intel === 'object'
        ? task.swarm_intel
        : {};
    const nextPlanReview = {
        ...planReview,
        state: 'reviewed',
        reviewedBy: normalizedReviewerAgentId,
        reviewedAt: nowIso,
        reviewedTaskId,
        recommendation: reviewValidation.recommendation,
        reviewSummary: normalizedReview,
        lockedToAgent: normalizedOwnerAgentId
    };

    const updates = {
        status: 'suspended',
        completed: false,
        updatedAt: nowIso,
        [`aiContributions.${normalizedReviewerAgentId}.status`]: 'completed',
        [`aiContributions.${normalizedReviewerAgentId}.role`]: 'plan_reviewer',
        [`aiContributions.${normalizedReviewerAgentId}.updatedAt`]: nowIso,
        [`aiContributions.${normalizedReviewerAgentId}.completedAt`]: nowIso,
        aiCoordination: {
            nextAgent: normalizedOwnerAgentId,
            lastMessage: `${normalizedReviewerAgentId} submitted reviewed plan ${planVersion} for ${normalizedOwnerAgentId}`,
            updatedAt: new Date().toISOString()
        },
        swarm_intel: {
            ...existingSwarmIntel,
            activeContributor: null,
            planReview: nextPlanReview,
            updatedAt: nowIso
        }
    };

    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = Array.isArray(t?.aiThread) ? [...t.aiThread] : [];
        thread.push({
            from: normalizedReviewerAgentId,
            to: normalizedOwnerAgentId,
            message: `PLAN_REVIEWED: ${taskId} | version=${planVersion} | recommendation=${reviewValidation.recommendation}`,
            event: 'plan_reviewed',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: normalizedReviewerAgentId,
            to: normalizedOwnerAgentId,
            message: `PLAN_REVIEWED: ${taskId} | version=${planVersion} | recommendation=${reviewValidation.recommendation}`,
            event: 'plan_reviewed',
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);
    console.log(`Reviewed implementation plan submitted: task=${taskId} version=${planVersion}`);
    console.log(`Swarm task published: ${reviewedTaskId}`);
};

const commandPlanReviewAccept = async (taskId, agentId, decision, options = {}) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');

    const normalizedOwnerAgentId = normalizeAgentId(agentId);
    const normalizedDecision = normalizePlanReviewDecision(decision || '');
    if (!normalizedDecision) {
        throw new Error('plan-review-accept requires --decision approve|approve_with_changes|reject.');
    }

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'accept reviewed implementation plan'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const mapping = getEffectiveMapping(task);
    const route = inferPlanReviewRoute({
        instructionFiles: mapping.instructionFiles,
        taskLane: mapping.taskLane
    });
    if (!PLAN_REVIEW_REQUIRED_ROUTES.has(route)) {
        throw new Error(`plan-review-accept is only valid for debug/new_feature/automated_tests routes (task route: ${route}).`);
    }

    const planReview = getPlanReviewStateFromTask(task);
    if (!planReview || planReview.required !== true) {
        throw new Error('plan-review-accept blocked: no active plan-review cycle found.');
    }
    if (!['reviewed', 'approved'].includes(String(planReview.state || '').toLowerCase())) {
        throw new Error(
            `plan-review-accept blocked: expected state=reviewed (or approved for overwrite), got ${String(planReview.state || 'none')}.`
        );
    }

    const requestedBy = normalizeAgentId(planReview.requestedBy || '');
    if (!requestedBy || requestedBy !== normalizedOwnerAgentId) {
        throw new Error(
            `plan-review-accept blocked: task owner mismatch. requestedBy=${requestedBy || 'none'}, agent=${normalizedOwnerAgentId}.`
        );
    }

    const requestedVersion = normalizePlanVersion(options.planVersion || '');
    const currentVersion = normalizePlanVersion(planReview.currentVersion || '');
    const planVersion = requestedVersion || currentVersion;
    if (!planVersion || planVersion !== currentVersion) {
        throw new Error(
            `plan-review-accept blocked: version mismatch. current=${currentVersion || 'none'}, provided=${planVersion || 'none'}.`
        );
    }

    const nowIso = new Date().toISOString();
    const normalizedNotes = String(options.notes || '').trim();
    const nextState = normalizedDecision === 'reject' ? 'rejected' : 'approved';

    const existingSwarmIntel = task.swarm_intel && typeof task.swarm_intel === 'object'
        ? task.swarm_intel
        : {};
    const nextPlanReview = {
        ...planReview,
        state: nextState,
        approvedVersion: nextState === 'approved' ? planVersion : null,
        approvedBy: nextState === 'approved' ? normalizedOwnerAgentId : null,
        approvedAt: nextState === 'approved' ? nowIso : null,
        ownerDecision: normalizedDecision,
        ownerDecisionNotes: normalizedNotes,
        ownerDecisionAt: nowIso,
        lockedToAgent: normalizedOwnerAgentId
    };

    const updates = {
        status: nextState === 'approved' ? 'open' : 'suspended',
        completed: false,
        updatedAt: nowIso,
        [`aiContributions.${normalizedOwnerAgentId}.status`]: nextState === 'approved'
            ? 'plan_approved_waiting_claim'
            : 'blocked_plan_review',
        [`aiContributions.${normalizedOwnerAgentId}.updatedAt`]: nowIso,
        aiCoordination: {
            nextAgent: nextState === 'approved' ? normalizedOwnerAgentId : null,
            lastMessage: nextState === 'approved'
                ? `${normalizedOwnerAgentId} approved reviewed implementation plan ${planVersion}`
                : `${normalizedOwnerAgentId} rejected reviewed implementation plan ${planVersion}`,
            updatedAt: new Date().toISOString()
        },
        swarm_intel: {
            ...existingSwarmIntel,
            planReview: nextPlanReview,
            updatedAt: nowIso
        }
    };

    const event = nextState === 'approved' ? 'plan_review_accepted' : 'plan_review_rejected';
    const message = nextState === 'approved'
        ? `PLAN_REVIEW_ACCEPTED: ${taskId} | version=${planVersion} | decision=${normalizedDecision}`
        : `PLAN_REVIEW_REJECTED: ${taskId} | version=${planVersion} | decision=${normalizedDecision}`;
    if (dataProvider.useLocal) {
        const t = await dataProvider.getTask(taskId);
        const thread = Array.isArray(t?.aiThread) ? [...t.aiThread] : [];
        thread.push({
            from: normalizedOwnerAgentId,
            to: 'all_agents',
            message,
            event,
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiThread = arrayUnion({
            from: normalizedOwnerAgentId,
            to: 'all_agents',
            message,
            event,
            createdAt: nowIso
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
    }

    await dataProvider.updateTask(taskId, updates);
    console.log(
        `Plan review owner decision recorded: task=${taskId} version=${planVersion} decision=${normalizedDecision}`
    );
    if (nextState === 'approved') {
        console.log(`Task ${taskId} is reopened and can be reclaimed by owner ${normalizedOwnerAgentId}.`);
    } else {
        console.log(`Task ${taskId} remains suspended. Create a new plan-review-request cycle.`);
    }
};

const commandComment = async (taskId, agentId, message) => {
    if (!taskId) throw new Error('Missing --task <task-id>');
    if (!agentId) throw new Error('Missing --agent <agent-id>');

    const normalizedMessage = normalizeCommentMessage(message);
    if (!normalizedMessage) {
        throw new Error('Missing --message "<short layman comment>"');
    }

    const wordCount = countWords(normalizedMessage);
    if (wordCount < AI_COMMENT_MIN_WORDS) {
        throw new Error(`Comment must include at least ${AI_COMMENT_MIN_WORDS} words (${wordCount} provided).`);
    }
    if (wordCount > AI_COMMENT_MAX_WORDS) {
        throw new Error(`Comment exceeds ${AI_COMMENT_MAX_WORDS} words (${wordCount} provided).`);
    }

    const task = await dataProvider.getTask(taskId);
    if (!task) {
        throw new Error(`Task not found: ${taskId}`);
    }
    const terminalLock = enforceAiTerminalReviewLock({
        task,
        action: 'post AI comments'
    });
    if (!terminalLock.allowed) {
        throw new Error(terminalLock.reason);
    }

    const nowIso = new Date().toISOString();
    const updates = {
        aiCoordination: {
            nextAgent: null,
            lastMessage: `${agentId} posted an item comment`,
            updatedAt: new Date().toISOString()
        },
        [`aiContributions.${agentId}.updatedAt`]: nowIso
    };

    if (dataProvider.useLocal) {
        const comments = task.aiItemComments || [];
        comments.push({
            from: agentId,
            message: normalizedMessage,
            createdAt: nowIso,
            maxWords: AI_COMMENT_MAX_WORDS
        });
        updates.aiItemComments = comments;

        const thread = task.aiThread || [];
        thread.push({
            from: agentId,
            to: 'human',
            message: normalizedMessage,
            event: 'comment',
            createdAt: nowIso
        });
        updates.aiThread = thread;
    } else {
        updates.aiItemComments = arrayUnion({
            from: agentId,
            message: normalizedMessage,
            createdAt: nowIso,
            maxWords: AI_COMMENT_MAX_WORDS
        });
        updates['aiCoordination.updatedAt'] = serverTimestamp();
        updates.aiThread = arrayUnion({
            from: agentId,
            to: 'human',
            message: normalizedMessage,
            event: 'comment',
            createdAt: nowIso
        });
    }

    await dataProvider.updateTask(taskId, updates);

    console.log(`Comment added to task ${taskId}: "${normalizedMessage}"`);
};

const commandAgentPresence = async (
    agentId,
    status = 'online',
    capabilitiesOption = '',
    ttlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS
) => {
    const capabilities = parseCapabilitiesOption(capabilitiesOption);
    const result = await upsertAgentPresence({
        agentId,
        capabilities,
        status,
        ttlSeconds
    });
    const normalizedStatus = String(status || 'online').toLowerCase();
    console.log(`[PRESENCE] agent=${agentId} status=${normalizedStatus} ttlSeconds=${result.entry.ttlSeconds}`);
    console.log(`[PRESENCE] capabilities=${(result.entry.capabilities || []).join(',') || 'none'}`);
};

const commandClaimNextWithWait = async ({
    agentId,
    allowPreferredOverride = false,
    allowClaimWrite = false,
    capabilitiesOption = '',
    presenceTtlSeconds = DEFAULT_AGENT_PRESENCE_TTL_SECONDS,
    takeSuspended = false,
    waitSeconds = 0,
    pollSeconds = CLAIM_WAIT_POLL_SECONDS
}) => {
    const normalizedWait = Math.max(0, Number(waitSeconds) || 0);
    const normalizedPoll = Math.max(1, Number(pollSeconds) || CLAIM_WAIT_POLL_SECONDS);
    const startedAt = Date.now();

    let result = await commandClaimNext({
        agentId,
        allowPreferredOverride,
        allowClaimWrite,
        capabilitiesOption,
        presenceTtlSeconds,
        takeSuspended
    });

    if (normalizedWait <= 0 || !result || result.source !== 'standby') {
        return result;
    }

    const deadline = startedAt + normalizedWait * 1000;
    while (Date.now() < deadline) {
        const remainingSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        console.log(`[STANDBY] Waiting for compatible work. Rechecking in ${normalizedPoll}s (timeout in ${remainingSeconds}s).`);
        await sleep(normalizedPoll * 1000);
        result = await commandClaimNext({
            agentId,
            allowPreferredOverride,
            allowClaimWrite,
            capabilitiesOption,
            presenceTtlSeconds,
            takeSuspended
        });
        if (result && result.source !== 'standby') {
            return result;
        }
    }

    console.log(`[STANDBY] Wait timeout reached (${normalizedWait}s). No compatible work became claimable.`);
    return {
        claimed: false,
        source: 'standby_timeout'
    };
};

const commandServe = async ({ port = DEFAULT_SYNC_PORT } = {}) => {
    const normalizedPort = Number.isFinite(Number(port)) && Number(port) > 0
        ? Number(port)
        : DEFAULT_SYNC_PORT;
    console.log(`\x1b[36m[VIBE SYNC] Starting sync server on http://localhost:${normalizedPort}\x1b[0m`);
    const resolveHtmlPath = async () => {
        for (const candidate of VIBE_HTML_CANDIDATE_PATHS) {
            try {
                await fs.access(candidate);
                return candidate;
            } catch {
                // Check next candidate.
            }
        }
        return null;
    };

    const inferContentType = (filePath) => {
        const ext = path.extname(String(filePath || '')).toLowerCase();
        if (ext === '.png') return 'image/png';
        if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
        if (ext === '.gif') return 'image/gif';
        if (ext === '.webp') return 'image/webp';
        if (ext === '.svg') return 'image/svg+xml';
        if (ext === '.txt' || ext === '.log') return 'text/plain; charset=utf-8';
        if (ext === '.json') return 'application/json; charset=utf-8';
        if (ext === '.har') return 'application/json; charset=utf-8';
        return 'application/octet-stream';
    };

    const server = http.createServer(async (req, res) => {
        const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || `localhost:${normalizedPort}`}`);
        const pathname = parsedUrl.pathname;

        // Simple CORS
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        if (
            (pathname === '/' || pathname === '/vibe-to-do.html' || pathname === '/web/vibe-to-do.html')
            && (req.method === 'GET' || req.method === 'HEAD')
        ) {
            try {
                const htmlPath = await resolveHtmlPath();
                if (!htmlPath) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        error: 'vibe-to-do.html not found',
                        expectedPaths: VIBE_HTML_CANDIDATE_PATHS.map((p) => path.relative(SWARM_ROOT_PATH, p))
                    }));
                    return;
                }
                const html = await fs.readFile(htmlPath, 'utf8');
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                if (req.method !== 'HEAD') {
                    res.end(html);
                    return;
                }
                res.end();
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message || 'Failed to load HTML' }));
            }
            return;
        }

        if (pathname.startsWith('/.attachments/vibe-to-do/') && (req.method === 'GET' || req.method === 'HEAD')) {
            const attachmentName = decodeURIComponent(pathname.replace('/.attachments/vibe-to-do/', '')).trim();
            if (!attachmentName || attachmentName.includes('..') || attachmentName.includes('/') || attachmentName.includes('\\')) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid attachment path' }));
                return;
            }
            const filePath = path.join(ATTACHMENTS_DIR, attachmentName);
            try {
                const file = await fs.readFile(filePath);
                res.writeHead(200, { 'Content-Type': inferContentType(filePath) });
                if (req.method !== 'HEAD') {
                    res.end(file);
                    return;
                }
                res.end();
            } catch {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Attachment not found' }));
            }
            return;
        }

        if (pathname === '/tasks' && (req.method === 'GET' || req.method === 'HEAD')) {
            try {
                const tasks = await dataProvider.getTasks();
                const payload = {
                    version: '2026-02-14-offline-bridge',
                    exportedAt: new Date().toISOString(),
                    tasks: tasks
                };
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(payload));
            } catch (err) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: err.message }));
            }
            return;
        }

        if (pathname === '/swarm' && req.method === 'GET') {
            try {
                const queue = await loadSwarmQueue();
                const registry = await loadAgentCapabilityRegistry();
                const payload = {
                    ...queue,
                    agents: registry.agents || {},
                    agentsUpdatedAt: registry.updatedAt || null
                };
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(payload));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message || 'Failed to load swarm queue' }));
            }
            return;
        }

        if (pathname === '/upload' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', async () => {
                try {
                    const data = JSON.parse(body);
                    if (!data.image || !data.name) throw new Error('Missing image or name');

                    await fs.mkdir(ATTACHMENTS_DIR, { recursive: true });
                    const base64Data = data.image.replace(/^data:image\/\w+;base64,/, '');
                    const buffer = Buffer.from(base64Data, 'base64');
                    const fileName = `${Date.now()}-${data.name.replace(/[^a-z0-9.-]/gi, '_')}`;
                    const filePath = path.join(ATTACHMENTS_DIR, fileName);

                    await fs.writeFile(filePath, buffer);

                    const relativePath = `/.attachments/vibe-to-do/${fileName}`;
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ path: relativePath }));
                } catch (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ error: err.message }));
                }
            });
            return;
        }

        if (pathname === '/tasks' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', async () => {
                try {
                    const data = JSON.parse(body);
                    const tasks = Array.isArray(data.tasks) ? data.tasks : (Array.isArray(data) ? data : []);
                    const incomingTasks = tasks;
                    const allowPermanentDelete = Boolean(data && data.permanentDelete === true);

                    // Prevent brute-force overwrite from destroying concurrent AI updates
                    await acquireLocalLock(LOCAL_VIBE_LOCK);
                    try {
                        const diskDataRaw = await fs.readFile(LOCAL_VIBE_FILE, 'utf8').catch(() => '{}');
                        const diskData = JSON.parse(diskDataRaw);
                        const diskTasks = Array.isArray(diskData.tasks) ? diskData.tasks : [];
                        const diskMap = new Map(diskTasks.map(t => [t.id, t]));

                        const mergedTasks = [...diskTasks];
                        const incomingIds = new Set();

                        for (const incomingRaw of incomingTasks) {
                            const incoming = applyTaskCreationRouting(incomingRaw);
                            if (!incoming.id) continue;
                            incomingIds.add(incoming.id);
                            const existing = diskMap.get(incoming.id);

                            if (!existing) {
                                mergedTasks.push(applyTaskGovernance(incoming, null));
                            } else {
                                const diskUpdated = new Date(existing.updatedAt || 0);
                                const incomingUpdated = new Date(incoming.updatedAt || 0);

                                if (incomingUpdated >= diskUpdated) {
                                    const idx = mergedTasks.findIndex(t => t.id === incoming.id);
                                    const mergedCandidate = { ...existing, ...incoming };
                                    mergedTasks[idx] = applyTaskGovernance(mergedCandidate, existing);
                                }
                            }
                        }

                        // AI-Hygiene Law (2026): default browser sync cannot delete AI-managed tasks.
                        // Human-authorized permanent-delete operations can explicitly opt in.
                        const finalTasks = allowPermanentDelete
                            ? mergedTasks.filter((task) => incomingIds.has(task.id))
                            : mergedTasks.filter((task) => {
                                if (incomingIds.has(task.id)) return true;
                                return hasAiContributions(task);
                            });
                        const compactedTasks = finalTasks.filter((task) => !(task && task.deleted === true));

                        const payload = {
                            version: '2026-02-14-offline-bridge',
                            exportedAt: new Date().toISOString(),
                            tasks: compactedTasks
                        };

                        await fs.writeFile(LOCAL_VIBE_FILE, JSON.stringify(payload, null, 2), 'utf8');
                        console.log(`\x1b[32m[VIBE SYNC] MERGED ${compactedTasks.length} tasks from browser. Sync complete.\x1b[0m`);

                        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                        res.end(JSON.stringify({ success: true, count: compactedTasks.length }));
                    } finally {
                        await releaseLocalLock(LOCAL_VIBE_LOCK);
                    }
                } catch (err) {
                    res.writeHead(400, { 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ error: 'Invalid JSON or format' }));
                }
            });
            return;
        }
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Not Found' }));
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`\x1b[31m[VIBE SYNC] FAILED: Port ${normalizedPort} is already in use.\x1b[0m`);
            console.log(`\x1b[33m[TIP] Use 'netstat -ano | findstr :${normalizedPort}' to find the PID and 'taskkill /F /PID <PID>' to stop it.\x1b[0m`);
        } else {
            console.error(`\x1b[31m[VIBE SYNC] SERVER ERROR: ${err.message}\x1b[0m`);
        }
        process.exit(1);
    });

    server.listen({ port: normalizedPort, host: '::', ipv6Only: false }, () => {
        console.log(`\x1b[32m[VIBE SYNC] Ready. Listening for background sync from vibe-to-do.html on localhost/127.0.0.1/[::1]\x1b[0m`);
    });
};

const main = async () => {
    const { command, options, positionals } = parseArgs();
    const fromPositional = (index) => (typeof positionals[index] === 'string' ? positionals[index] : null);
    const agentId = typeof options.agent === 'string' ? options.agent : fromPositional(0);
    const allowPreferredOverride = Boolean(options['allow-preferred-override']);
    const allowClaimWrite = Boolean(options['allow-claim-write']);
    const takeSuspended = Boolean(options['take-suspended']);
    const autoClaim = Boolean(agentId) && Boolean(options.autoclaim);
    const outputJson = Boolean(options.json);
    const compactJson = Boolean(options.compact);
    const capabilitiesOption = typeof options.capabilities === 'string'
        ? options.capabilities
        : (command === 'agent-presence' ? (fromPositional(2) || '') : '');
    const presenceTtlSeconds = Number(options['presence-ttl-seconds']) > 0
        ? Number(options['presence-ttl-seconds'])
        : DEFAULT_AGENT_PRESENCE_TTL_SECONDS;
    const waitSeconds = Number(options['wait-seconds']) > 0 ? Number(options['wait-seconds']) : 0;
    const pollSeconds = Number(options['poll-seconds']) > 0 ? Number(options['poll-seconds']) : CLAIM_WAIT_POLL_SECONDS;
    const servePort = Number(options.port) > 0 ? Number(options.port) : DEFAULT_SYNC_PORT;

    // Initialize data provider
    await dataProvider.init({ silent: outputJson });

    if (command === 'check') {
        await commandCheck(
            agentId,
            autoClaim,
            allowPreferredOverride,
            allowClaimWrite,
            capabilitiesOption,
            presenceTtlSeconds,
            takeSuspended,
            outputJson,
            compactJson
        );
        return;
    }

    if (command === 'serve') {
        await commandServe({ port: servePort });
        return;
    }

    if (command === 'claim-next') {
        await commandClaimNextWithWait({
            agentId,
            allowPreferredOverride,
            allowClaimWrite,
            capabilitiesOption,
            presenceTtlSeconds,
            takeSuspended,
            waitSeconds,
            pollSeconds
        });
        return;
    }

    if (command === 'agent-presence') {
        const status = typeof options.status === 'string' ? options.status : (fromPositional(1) || 'online');
        await commandAgentPresence(agentId, status, capabilitiesOption, presenceTtlSeconds);
        return;
    }

    if (command === 'mark-review') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const reviewAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const summaryFilePath = typeof options['summary-file'] === 'string' ? options['summary-file'] : '';
        let summary = typeof options.summary === 'string' ? options.summary : positionals.slice(2).join(' ');
        if (!summary && summaryFilePath) {
            summary = await readSummaryFile(summaryFilePath);
        }
        const verify = typeof options.verify === 'string' ? options.verify : '';
        await commandMarkReview(taskId, reviewAgentId, summary, { summaryFilePath, verify });
        return;
    }

    if (command === 'feature-precheck') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const precheckAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const files = typeof options.files === 'string' ? options.files : '';
        const note = typeof options.note === 'string' ? options.note : '';
        await commandFeaturePrecheck(taskId, precheckAgentId, files, note);
        return;
    }

    if (command === 'plan-review-request') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const ownerAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const reviewerAgentId = typeof options.reviewer === 'string' ? options.reviewer : fromPositional(2);
        const planFilePath = typeof options['plan-file'] === 'string' ? options['plan-file'] : '';
        const positionalPlan = extractTrailingPlanVersion(positionals.slice(3));
        let plan = typeof options.plan === 'string' ? options.plan : positionalPlan.text;
        if (!plan && planFilePath) {
            plan = await readSummaryFile(planFilePath);
        }
        const planVersion = typeof options['plan-version'] === 'string'
            ? options['plan-version']
            : positionalPlan.planVersion;
        await commandPlanReviewRequest(taskId, ownerAgentId, reviewerAgentId, plan, { planVersion });
        return;
    }

    if (command === 'plan-review-submit') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const reviewerAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const ownerAgentId = typeof options['for-agent'] === 'string' ? options['for-agent'] : fromPositional(2);
        const reviewFilePath = typeof options['review-file'] === 'string' ? options['review-file'] : '';
        const positionalReview = extractTrailingPlanVersion(positionals.slice(3));
        let review = typeof options.review === 'string' ? options.review : positionalReview.text;
        if (!review && reviewFilePath) {
            review = await readSummaryFile(reviewFilePath);
        }
        const planVersion = typeof options['plan-version'] === 'string'
            ? options['plan-version']
            : positionalReview.planVersion;
        await commandPlanReviewSubmit(taskId, reviewerAgentId, ownerAgentId, review, { planVersion });
        return;
    }

    if (command === 'plan-review-accept') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const ownerAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const decision = typeof options.decision === 'string' ? options.decision : fromPositional(2);
        const positionalNotes = extractTrailingPlanVersion(positionals.slice(3));
        const notes = typeof options.notes === 'string' ? options.notes : positionalNotes.text;
        const planVersion = typeof options['plan-version'] === 'string'
            ? options['plan-version']
            : positionalNotes.planVersion;
        await commandPlanReviewAccept(taskId, ownerAgentId, decision, { notes, planVersion });
        return;
    }

    if (command === 'runtime-verify') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const verifyAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const evidence = typeof options.evidence === 'string' ? options.evidence : '';
        const verify = typeof options.verify === 'string' ? options.verify : '';
        const note = typeof options.note === 'string' ? options.note : '';
        await commandRuntimeVerify(taskId, verifyAgentId, evidence, { verify, note });
        return;
    }

    if (command === 'peer-confirm') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const confirmAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const forAgentId = typeof options['for-agent'] === 'string' ? options['for-agent'] : fromPositional(2);
        const evidence = typeof options.evidence === 'string' ? options.evidence : '';
        const note = typeof options.note === 'string' ? options.note : '';
        await commandPeerConfirm(taskId, confirmAgentId, forAgentId, evidence, note);
        return;
    }

    if (command === 'comment') {
        const taskId = typeof options.task === 'string' ? options.task : fromPositional(0);
        const commentAgentId = typeof options.agent === 'string' ? options.agent : fromPositional(1);
        const message = typeof options.message === 'string' ? options.message : positionals.slice(2).join(' ');
        await commandComment(taskId, commentAgentId, message);
        return;
    }

    console.log('Usage:');
    console.log('  node scripts/vibe-task-ops.js check [--agent <agent-id>] [--autoclaim] [--allow-preferred-override] [--allow-claim-write] [--take-suspended] [--capabilities "<csv>"] [--presence-ttl-seconds <n>] [--json] [--compact]');
    console.log('  node scripts/vibe-task-ops.js claim-next --agent <agent-id> [--allow-preferred-override] [--allow-claim-write] [--take-suspended] [--capabilities "<csv>"] [--wait-seconds <n>] [--poll-seconds <n>] [--presence-ttl-seconds <n>]');
    console.log('  node scripts/vibe-task-ops.js agent-presence --agent <agent-id> [--status online|offline] [--capabilities "<csv>"] [--presence-ttl-seconds <n>]');
    console.log('  node scripts/vibe-task-ops.js feature-precheck --task <task-id> --agent <agent-id> --files "<csv paths>" [--note "text"]');
    console.log('  node scripts/vibe-task-ops.js plan-review-request --task <task-id> --agent <owner-agent-id> --reviewer <reviewer-agent-id> --plan "<PLAN_V1 ...>" [--plan-file "<path>"] [--plan-version p<n>]');
    console.log('  node scripts/vibe-task-ops.js plan-review-submit --task <task-id> --agent <reviewer-agent-id> --for-agent <owner-agent-id> --review "<PLAN_REVIEW_V1 ...>" [--review-file "<path>"] [--plan-version p<n>]');
    console.log('  node scripts/vibe-task-ops.js plan-review-accept --task <task-id> --agent <owner-agent-id> --decision approve|approve_with_changes|reject [--notes "<accepted/rejected suggestions>"] [--plan-version p<n>]');
    console.log('  node scripts/vibe-task-ops.js runtime-verify --task <task-id> --agent <agent-id> --verify "<browser command>" --evidence "URL: ... ARTIFACT: ... CONSOLE|NETWORK: ..." [--note "<detail>"]');
    console.log('  node scripts/vibe-task-ops.js peer-confirm --task <task-id> --agent <peer-agent-id> --for-agent <owner-agent-id> --evidence "<peer validation evidence>" [--note "<detail>"]');
    console.log('  node scripts/vibe-task-ops.js mark-review --task <task-id> --agent <agent-id> --verify "<command>" [--summary "<protocol fields>"] [--summary-file "<path>"]');
    console.log('    Debug summary requires: FAILURE_LAYER, ROOT_CAUSE, FIX, VALIDATION, NON_REGRESSION, LEDGER');
    console.log('    New feature summary requires: FEATURE_NAME, IDENTITY_PRECHECK, INTENT, VALIDATION, NON_REGRESSION, APP_IDENTITY_UPDATES, PROJECT_STRUCTURE_UPDATES, META_UPDATES');
    console.log('  node scripts/vibe-task-ops.js comment --task <task-id> --agent <agent-id> --message "<layman terms, 5-20 words>"');
    console.log('  node scripts/vibe-task-ops.js serve [--port <number>]');
    process.exitCode = 1;
};

const isDirectExecution = (() => {
    const entry = process.argv[1];
    if (!entry) return false;
    return pathToFileURL(path.resolve(entry)).href === import.meta.url;
})();

if (isDirectExecution) {
    main().catch((error) => {
        console.error('vibe-task-ops failed:', error.message || error);
        process.exit(1);
    });
}

export {
    normalizeCapabilityList,
    parseCapabilitiesOption,
    normalizeAgentId,
    computeTaskTextHash,
    buildDuplicateTaskGroups,
    coalesceTaskCandidatesByHash,
    getTaskDependencies,
    getTaskRequiredCapabilities,
    getRuntimeVerifierAgentId,
    evaluateTaskEligibility,
    isStatusResolvedForDependency,
    buildTaskCandidateAnalysis,
    enforceClaimStatusRule,
    enforceRuntimeVerifierOwnershipGate,
    enforceRuntimeOwnershipGovernance,
    enforceRuntimeVerificationGate,
    enforcePeerReviewConfirmationGate,
    enforceVerificationCommandStrength,
    enforceTaskSpecificVerificationRelevance,
    enforceReviewValidationGovernance,
    enforceReviewHandoffRule,
    enforceReviewStatusRule,
    taskRequiresRuntimeVerification,
    taskRequiresPeerConfirmation,
    extractRuntimeEvidenceFields,
    validateRuntimeEvidenceShape,
    getFreshOnlineAgentEntries,
    getEligiblePeerAgentsForTask,
    applyTaskCreationRouting,
    applyTaskGovernance,
    buildReviewValidationStamp
};
