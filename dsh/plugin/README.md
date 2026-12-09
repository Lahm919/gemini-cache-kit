# DSH Gemini Cache Kit

A small DSH Desktop bundle for Gemini Neon and Hydrogen. It registers one static system-prompt section and makes no API, MCP, or tool calls. It does not replace tool results, prune history, alter signatures, manage cache TTL, or call billion-context internals. Keep your existing context and compaction plugin enabled as before.

Open **Plugin Manager → Add Plugin → Install third-party plugin** and select `dsh-gemini-cache-kit-0.3.0.tgz`. Verify the package appears under Installed and the policy component is enabled. Install while no agent turn is running and follow Desktop's restart prompt before measuring.

**This workstation has not installed this bundle yet.** Its Desktop currently reports a broken pending generation for `@deepseek-ai/dsh-experimental-agent-team-profile`. DSH's installer validates other enabled generations before adding a bundle. Repair that state through DSH's supported Plugin Manager before importing this tarball. Do not bypass generation projection or edit profile `node_modules`.

The package declares support for the DSH runtime shipped with Desktop 0.14.1 (`0.2.2-rc.5`).