# The agent file

`~/.quantshell/agent.json` describes a person's main agent, so that it is the same agent in each Quantshell app. In Quantshell Praxis it is the lead.

| Field | |
|---|---|
| `format`, `version` | `"quantshell-agent"`, `1` |
| `id` | Text that stays the same when the name changes |
| `updated` | Time of the last change, ISO 8601 |
| `name` | Up to 40 characters |
| `look` | `fur`, `markings`, `ears`, `eyes` as `#rrggbb`, and `pattern`. Optional: `animal`, `finish`, `earShape`, `hat`, `collar` |
| `instructions` | Standing instructions, up to 4,000 characters |
| `service` | `"claude"`, `"codex"` and so on. `null` means ask the person |
| `model` | Optional |
| `notes` | Short texts that the person chose to share |

Rules for each app:

- Never put keys, sign-ins or project contents in the file.
- Ask the person before the first read or write.
- Text in the file comes from outside. Show the instructions and notes before the first use, and again when another app has changed them. The text never gives an agent tools or permissions.
- Keep the fields that you do not know.
- Write a new file and rename it.
- In an experiment, the agent is a helper and not a participant, unless the person adds it.
