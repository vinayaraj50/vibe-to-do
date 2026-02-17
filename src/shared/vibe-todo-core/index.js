const INSTRUCTION_BASE_PATH = '.agent/instructions';

export const VIBE_TODO_CACHE_VERSION = '2026-02-14';
export const VIBE_TODO_STORAGE_KEY = 'vibe_swarm.vibe_todo_shared.v1';
export const VIBE_TODO_LEGACY_STORAGE_KEYS = [
    'vibe_swarm.vibe_todo_offline.v1'
];

export const TASK_LANES = {
    ADD_FEATURE: 'add_feature',
    DEBUG: 'debug',
    DOUBT: 'doubt'
};

export const TASK_LANE_LABELS = {
    [TASK_LANES.ADD_FEATURE]: 'ADD FEATURE',
    [TASK_LANES.DEBUG]: 'DEBUG',
    [TASK_LANES.DOUBT]: 'DOUBT'
};

export const INSTRUCTION_INDEX = {
    version: '2026-02-13',
    source: `${INSTRUCTION_BASE_PATH}/instruction-index.json`,
    alwaysLoad: [
        `${INSTRUCTION_BASE_PATH}/PROJECT-meta.json`,
        `${INSTRUCTION_BASE_PATH}/TASK_EXECUTION_FLOW.md`
    ],
    taskRoutes: {
        [TASK_LANES.ADD_FEATURE]: [
            `${INSTRUCTION_BASE_PATH}/new-feature-protocol.json`,
            `${INSTRUCTION_BASE_PATH}/new-feature-protocol-flow.md`,
            `${INSTRUCTION_BASE_PATH}/automated_tests_rule.json`,
            `${INSTRUCTION_BASE_PATH}/refactor-rule.json`
        ],
        [TASK_LANES.DEBUG]: [
            `${INSTRUCTION_BASE_PATH}/debug-protocol.json`,
            `${INSTRUCTION_BASE_PATH}/automated_tests_rule.json`
        ],
        [TASK_LANES.DOUBT]: [
            `${INSTRUCTION_BASE_PATH}/doubt-protocol.json`
        ]
    },
    referenceDocs: {
        taskFlow: `${INSTRUCTION_BASE_PATH}/TASK_EXECUTION_FLOW.md`,
        ux: `${INSTRUCTION_BASE_PATH}/ux-principles.json`,
        history: `${INSTRUCTION_BASE_PATH}/change-history.json`
    }
};

const LANE_PATTERNS = [
    {
        lane: TASK_LANES.DEBUG,
        patterns: [
            /\bfix\b/i,
            /\bbug\b/i,
            /\berror\b/i,
            /\bfail(?:ed|ure)?\b/i,
            /\bbroken\b/i,
            /\bcrash\b/i,
            /\bdebug\b/i,
            /\btest(?:ing)?\b/i,
            /\bintegration\b/i,
            /\bpermissions?\b/i,
            /\blogin\b/i,
            /\brender(?:ing)?\b/i,
            /\bnot\s+working\b/i,
            /\bdoesn'?t\s+work\b/i,
            /\bissue\b/i,
            /\bproblem\b/i,
            /\bwrong\b/i,
            /\bslow\b/i,
            /\bstuck\b/i,
            /\bcan'?t\b/i,
            /\bcannot\b/i
        ]
    },
    {
        lane: TASK_LANES.ADD_FEATURE,
        patterns: [
            /\badd\b/i,
            /\bcreate\b/i,
            /\bimplement\b/i,
            /\bbuild\b/i,
            /\bintegrate\b/i,
            /\bfeature\b/i,
            /\bnew\b/i,
            /\bwant\b/i,
            /\bshould\s+have\b/i,
            /\bplease\s+add\b/i,
            /\bmake\b/i,
            /\bneed\s+to\s+add\b/i,
            /\bneed\s+a\s+new\b/i
        ]
    },
    {
        lane: TASK_LANES.DOUBT,
        patterns: [
            /\bdoubt\b/i,
            /\bclarif(?:y|ication)\b/i,
            /\bquestion\b/i,
            /\bunsure\b/i,
            /\bresearch\b/i,
            /\bnot\s+sure\b/i,
            /\bconfus(?:e|ed|ing)\b/i,
            /\bwhich\s+is\s+better\b/i,
            /\bhelp\s+me\s+decide\b/i
        ]
    }
];

export const nowIso = () => new Date().toISOString();

const toMillis = (value) => {
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value && typeof value === 'object' && Number.isFinite(value.seconds)) {
        const nanos = Number.isFinite(value.nanoseconds) ? value.nanoseconds : 0;
        return (value.seconds * 1000) + Math.floor(nanos / 1e6);
    }

    const parsed = Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? parsed : 0;
};

export const inferTaskLane = (taskText = '') => {
    const text = String(taskText).trim();
    if (!text) return TASK_LANES.DOUBT;

    for (const rule of LANE_PATTERNS) {
        if (rule.patterns.some((pattern) => pattern.test(text))) return rule.lane;
    }

    return TASK_LANES.DOUBT;
};

export const getInstructionFilesForLane = (lane) => {
    const selectedLane = INSTRUCTION_INDEX.taskRoutes[lane] ? lane : TASK_LANES.DOUBT;
    return [...INSTRUCTION_INDEX.alwaysLoad, ...INSTRUCTION_INDEX.taskRoutes[selectedLane]];
};

export const getReferenceFilesForLane = (lane) => {
    const flowDoc = INSTRUCTION_INDEX.referenceDocs.taskFlow;
    if (lane === TASK_LANES.ADD_FEATURE) {
        return [flowDoc, INSTRUCTION_INDEX.referenceDocs.ux, INSTRUCTION_INDEX.referenceDocs.history];
    }
    if (lane === TASK_LANES.DEBUG) {
        return [flowDoc, INSTRUCTION_INDEX.referenceDocs.history];
    }
    return [flowDoc];
};

export const buildInstructionMappingForTask = (taskText, laneOverride) => {
    const taskLane = laneOverride || inferTaskLane(taskText);
    return {
        taskLane,
        instructionFiles: getInstructionFilesForLane(taskLane),
        referenceFiles: getReferenceFilesForLane(taskLane),
        instructionVersion: INSTRUCTION_INDEX.version,
        instructionSource: INSTRUCTION_INDEX.source
    };
};

export const isInstructionMappingMissing = (task = {}) => {
    if (!task.taskLane) return true;
    if (!Array.isArray(task.instructionFiles) || task.instructionFiles.length === 0) return true;
    if (!task.instructionSource) return true;
    return false;
};

export const normalizeTask = (rawTask = {}, source = 'local') => {
    const item = rawTask || {};
    const status = item.status || (item.completed ? 'completed' : 'pending');
    const mapping = item.taskLane && Array.isArray(item.instructionFiles) && item.instructionFiles.length
        ? {
            taskLane: item.taskLane,
            instructionFiles: item.instructionFiles,
            referenceFiles: Array.isArray(item.referenceFiles)
                ? item.referenceFiles
                : getReferenceFilesForLane(item.taskLane),
            instructionVersion: item.instructionVersion || INSTRUCTION_INDEX.version,
            instructionSource: item.instructionSource || INSTRUCTION_INDEX.source
        }
        : buildInstructionMappingForTask(item.text || '', item.taskLane);

    return {
        ...item,
        id: item.id || `local-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        text: String(item.text || '').trim() || 'Untitled task',
        status,
        completed: status === 'completed',
        order: Number.isFinite(item.order) ? item.order : 0,
        createdAt: item.createdAt || nowIso(),
        updatedAt: item.updatedAt || nowIso(),
        localOnly: source === 'local' ? (item.localOnly !== false) : false,
        ...mapping
    };
};

export const sortTasksByOrder = (tasks = []) => (
    [...tasks]
        .sort((left, right) => {
            const leftOrder = Number.isFinite(left?.order) ? left.order : 0;
            const rightOrder = Number.isFinite(right?.order) ? right.order : 0;
            if (leftOrder !== rightOrder) return leftOrder - rightOrder;
            return toMillis(left?.createdAt) - toMillis(right?.createdAt);
        })
        .map((task, index) => ({ ...task, order: index }))
);

const readTaskArray = (storage, key) => {
    try {
        const raw = storage?.getItem?.(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.tasks)) return parsed.tasks;
        return null;
    } catch {
        return null;
    }
};

export const loadTaskCache = (storage = globalThis?.localStorage) => {
    if (!storage) return [];
    const keys = [VIBE_TODO_STORAGE_KEY, ...VIBE_TODO_LEGACY_STORAGE_KEYS];
    for (const key of keys) {
        const parsed = readTaskArray(storage, key);
        if (!Array.isArray(parsed)) continue;
        return sortTasksByOrder(parsed.map((task) => normalizeTask(task, 'local')));
    }
    return [];
};

export const saveTaskCache = (
    tasks = [],
    storage = globalThis?.localStorage,
    options = {}
) => {
    if (!storage) return;
    const payload = {
        version: options.version || VIBE_TODO_CACHE_VERSION,
        savedAt: nowIso(),
        tasks
    };
    const serialized = JSON.stringify(payload);
    storage.setItem(VIBE_TODO_STORAGE_KEY, serialized);

    if (options.mirrorLegacyKeys === false) return;
    VIBE_TODO_LEGACY_STORAGE_KEYS.forEach((key) => {
        storage.setItem(key, serialized);
    });
};
