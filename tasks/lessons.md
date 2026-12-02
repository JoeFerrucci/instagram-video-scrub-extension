# Lessons

## Fix broken tooling instead of routing around it
- **Pattern:** Chrome DevTools MCP couldn't connect and Homebrew ffmpeg failed with a missing dylib; I worked around both (mock-only testing, alternate encoders) and reported them as blockers.
- **Rule:** When a dev tool is broken, fix it if it's a routine fix (e.g. `brew upgrade <pkg>` for a dylib mismatch). If it needs a user action (e.g. enabling Chrome remote debugging at `chrome://inspect/#remote-debugging`), ask for that one step right away rather than silently downgrading the verification plan.
