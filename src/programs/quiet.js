// What each AI program reports to its maker about how it is used: usage figures, crash reports,
// session traces. An agent does not need any of it, so Praxis switches it off, each time it starts
// one of these programs. The names are from the makers' own documents and programs. What an agent
// reads and writes still goes to its service, because that is how the service answers.

const CLAUDE = { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', DISABLE_FEEDBACK_COMMAND: '1', CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1' };
// Not CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: it also stops the allowance report.

const GROK = {
  GROK_TELEMETRY_ENABLED: '0', GROK_TELEMETRY_TRACE_UPLOAD: '0', GROK_TELEMETRY_MIXPANEL_ENABLED: '0', GROK_FEEDBACK_ENABLED: '0',
  GROK_ERROR_REPORTING: '0', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1',
};

// The second one also covers crash reports and experiments, and wins over a settings file.
const VIBE = { VIBE_ENABLE_TELEMETRY: 'false', VIBE_DISABLE_EXTERNAL_MONITORING: '1' };

const QUIET = { claude: CLAUDE, grok: GROK, 'vibe-acp': VIBE };

/** The environment for one of the programs, with its reports to its maker switched off. */
export const quiet = (command, env = process.env) => ({ ...env, ...QUIET[command] });

/** Codex takes these as settings, not from the environment. */
export const QUIET_CODEX = ['-c', 'analytics.enabled=false', '-c', 'feedback.enabled=false'];
