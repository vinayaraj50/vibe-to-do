export const REVIEW_PROTOCOLS = {
    DEBUG: 'debug',
    NEW_FEATURE: 'new_feature',
    NONE: 'none'
};

const hasRoute = (instructionFiles = [], routePattern) => (
    Array.isArray(instructionFiles)
    && instructionFiles.some((entry) => typeof entry === 'string' && routePattern.test(entry))
);

const extractFieldValue = (summary = '', fieldKey = '') => {
    const escapedKey = fieldKey.replace(/_/g, '[_ ]');
    const pattern = new RegExp(`(?:^|\\n)\\s*${escapedKey}\\s*:\\s*(.+)$`, 'im');
    const match = pattern.exec(summary);
    return match ? match[1].trim() : '';
};

const hasField = (summary = '', fieldKey = '') => extractFieldValue(summary, fieldKey).length > 0;

export const inferReviewProtocol = ({ instructionFiles = [], taskLane = '' } = {}) => {
    if (hasRoute(instructionFiles, /debug-protocol\.json$/i)) return REVIEW_PROTOCOLS.DEBUG;
    if (hasRoute(instructionFiles, /new-feature-protocol\.json$/i)) return REVIEW_PROTOCOLS.NEW_FEATURE;
    if (hasRoute(instructionFiles, /automated_tests_rule\.json$/i) && String(taskLane).toLowerCase() === 'debug') {
        return REVIEW_PROTOCOLS.DEBUG;
    }
    return REVIEW_PROTOCOLS.NONE;
};

export const validateReviewSummary = ({ protocol = REVIEW_PROTOCOLS.NONE, summary = '' } = {}) => {
    const errors = [];



    const commonRequiredFields = [
        'ROOT_CAUSE',
        'REPRODUCIBILITY_COUNT',
        'SOLUTION_CONFIRMED',
        'DOCS_UPDATED',
        'REGRESSION_RATIONALE',
        'REQUIREMENTS_MET',
        'SNAPPY_CONFIRMED'
    ];

    const requiredByProtocol = {
        [REVIEW_PROTOCOLS.DEBUG]: [
            'FAILURE_LAYER',
            // ROOT_CAUSE is now common
            'FIX',
            'VALIDATION',
            'NON_REGRESSION',
            'LEDGER'
        ],
        [REVIEW_PROTOCOLS.NEW_FEATURE]: [
            'FEATURE_NAME',
            'IDENTITY_PRECHECK',
            'INTENT',
            'VALIDATION',
            'NON_REGRESSION',
            'APP_IDENTITY_UPDATES',
            'PROJECT_STRUCTURE_UPDATES',
            'META_UPDATES'
        ],
        [REVIEW_PROTOCOLS.NONE]: [
            'WORK_SUMMARY',
            'VALIDATION'
        ]
    };

    // 1. Check Common Fields for ALL protocols
    commonRequiredFields.forEach((fieldKey) => {
        if (!hasField(summary, fieldKey)) {
            errors.push(`Missing mandatory 7-point validation field: ${fieldKey}`);
        }
    });

    // 2. Check Protocol-Specific Fields
    const specificFields = requiredByProtocol[protocol] || [];
    specificFields.forEach((fieldKey) => {
        if (!hasField(summary, fieldKey)) {
            errors.push(`Missing protocol-specific field: ${fieldKey}`);
        }
    });

    if (protocol === REVIEW_PROTOCOLS.DEBUG && hasField(summary, 'FAILURE_LAYER')) {
        const value = extractFieldValue(summary, 'FAILURE_LAYER').toUpperCase();
        const allowed = new Set(['UI', 'NETWORK', 'API', 'BACKEND', 'AUTH', 'DATABASE', 'EXTERNAL']);
        if (!allowed.has(value)) {
            errors.push(`FAILURE_LAYER must be one of: UI, NETWORK, API, BACKEND, AUTH, DATABASE, EXTERNAL (got "${value}")`);
        }
    }

    if (protocol === REVIEW_PROTOCOLS.DEBUG && hasField(summary, 'LEDGER')) {
        const ledgerValue = extractFieldValue(summary, 'LEDGER').toLowerCase();
        const acceptable = /(?:created|updated|incremented)/i.test(ledgerValue);
        if (!acceptable) {
            errors.push('LEDGER must state one of: created, updated, incremented');
        }
    }

    if (protocol === REVIEW_PROTOCOLS.NEW_FEATURE) {
        const fields = ['APP_IDENTITY_UPDATES', 'PROJECT_STRUCTURE_UPDATES', 'META_UPDATES'];
        const noChangePattern = /^(?:none|n\/a|na|not required|no change|unchanged)$/i;
        const allNoChange = fields.every((fieldKey) => {
            const value = extractFieldValue(summary, fieldKey);
            return noChangePattern.test(value);
        });

        if (allNoChange) {
            errors.push('New feature review must update at least one source-of-truth file: app-identity, project structure, or meta JSON');
        }
    }

    return errors;
};
