# Web changes

- [CreateRoom](src/components/CreateRoom.ts) coordinates [hosting forms](src/features/modes/hostForms.ts). [ModOptionsPanel](src/components/ModOptionsPanel.ts) coordinates edits. Reuse controls across both where possible, as with Siege. Read defaults and capabilities from `@within-reason/shared`.
- Keep lobby behavior in [feature modules](src/features/lobby/). Preserve user selections when switching tabs and release listeners when panels unmount. Use [design tokens](src/tokens.css) for styling.
- Follow the [Field guide refresh process](../docs/FIELD_GUIDE.md#refresh-the-catalog) for generated atlas data and the [cover checklist](../AGENTS.md#create-lobby-cover-art) for new modes.
- From the root run `npm test -- web/tests/roomBrowser web/tests/hostForms web/tests/customLobby web/tests/panelLifecycle` and the affected mode suite. Use [fakeDom](tests/fakeDom.ts) to exercise controls and inspect submitted payloads. Check visual changes in a browser at desktop and phone widths.
