import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm, { SourceTextModule, SyntheticModule } from "node:vm";

const ROOT = new URL("..", import.meta.url);
const pkg = JSON.parse(await readFile(new URL("package.json", ROOT), "utf8"));
const clientSource = await readFile(new URL("lib/client.js", ROOT), "utf8");

// Load host module without installing external DSH packages.
const schema = new Proxy(() => {}, { get: () => schema, apply: () => schema });
const hostExternals = new Map([
	["@deepseek-ai/dsh-llm", new SyntheticModule(["createUserMessage"], function () {
		this.setExport("createUserMessage", (message) => Object.freeze({ ...message, role: "user", id: "msg-1" }));
	})],
	["@deepseek-ai/schemastery", new SyntheticModule(["default"], function () {
		this.setExport("default", schema);
	})]
]);
const hostModules = new Map();
async function loadHostModule(url) {
	if (!hostModules.has(url.href)) {
		hostModules.set(url.href, readFile(url, "utf8").then((src) => new SourceTextModule(src, { identifier: url.href })));
	}
	return hostModules.get(url.href);
}
const hostMod = await loadHostModule(new URL("lib/index.js", ROOT));
await hostMod.link((specifier, parent) => {
	if (specifier.startsWith(".")) return loadHostModule(new URL(specifier, parent.identifier));
	const ext = hostExternals.get(specifier);
	if (ext === undefined) throw new Error(`Unexpected host dependency: ${specifier}`);
	return ext;
});
await hostMod.evaluate();
const { apply: applyHost, readSessionContext } = hostMod.namespace;

/** Minimal SemVer comparator supporting includePrerelease range bounds used by DSH app-boot. */
function parseSemver(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version.trim());
	if (!match) throw new Error(`Invalid semver: ${version}`);
	return {
		major: Number(match[1]),
		minor: Number(match[2]),
		patch: Number(match[3]),
		pre: match[4] ? match[4].split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : []
	};
}
function compareSemver(a, b) {
	const pa = parseSemver(a);
	const pb = parseSemver(b);
	for (const field of ["major", "minor", "patch"]) {
		if (pa[field] !== pb[field]) return pa[field] < pb[field] ? -1 : 1;
	}
	if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
	if (pa.pre.length === 0) return 1;
	if (pb.pre.length === 0) return -1;
	const len = Math.max(pa.pre.length, pb.pre.length);
	for (let i = 0; i < len; i++) {
		if (pa.pre[i] === undefined) return -1;
		if (pb.pre[i] === undefined) return 1;
		if (pa.pre[i] === pb.pre[i]) continue;
		if (typeof pa.pre[i] === "number" && typeof pb.pre[i] === "number") return pa.pre[i] < pb.pre[i] ? -1 : 1;
		if (typeof pa.pre[i] === "number") return -1;
		if (typeof pb.pre[i] === "number") return 1;
		return pa.pre[i] < pb.pre[i] ? -1 : 1;
	}
	return 0;
}
function satisfiesSimpleRange(version, range) {
	return range.split("||").some((branch) => {
		const tokens = branch.trim().split(/\s+/).filter(Boolean);
		return tokens.every((token) => {
			if (token.startsWith(">=")) return compareSemver(version, token.slice(2)) >= 0;
			if (token.startsWith("<")) return compareSemver(version, token.slice(1)) < 0;
			if (token.startsWith("^")) {
				const base = parseSemver(token.slice(1));
				const upper = base.major > 0 ? `${base.major + 1}.0.0-0` : `0.${base.minor + 1}.0-0`;
				return compareSemver(version, token.slice(1)) >= 0 && compareSemver(version, upper) < 0;
			}
			return compareSemver(version, token) === 0;
		});
	});
}

/** Load lib/client.js into a fresh VM realm mirroring DSH's window.__ModuleLoader__. */
function loadClientBundle({ primitivesSpecifiers = ["@deepseek-ai/dsh-client-ui-primitives/client"], reactOverrides = {}, windowOverrides = {} } = {}) {
	const registrations = [];
	const requiredSpecifiers = [];
	const storage = new Map();
	const sessionMap = new Map();
	const fakeStorage = (map) => ({
		getItem: (k) => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => map.set(k, String(v)),
		removeItem: (k) => map.delete(k)
	});
	const win = {
		__ModuleLoader__: {
			load(reg) {
				registrations.push(reg);
			}
		},
		localStorage: fakeStorage(storage),
		sessionStorage: fakeStorage(sessionMap),
		setTimeout,
		clearTimeout,
		addEventListener() {},
		removeEventListener() {},
		innerWidth: 1280,
		innerHeight: 800,
		...windowOverrides
	};
	const sandbox = {
		window: win,
		globalThis: win,
		document: windowOverrides.document,
		navigator: windowOverrides.navigator ?? { clipboard: { writeText: async () => {} } },
		fetch: windowOverrides.fetch ?? (async () => { throw new Error("unexpected bare fetch"); }),
		URL,
		AbortController,
		TextDecoder,
		setTimeout,
		clearTimeout,
		Map,
		Set,
		Promise,
		JSON,
		Math,
		Date,
		Object,
		Array,
		String,
		Number,
		Error
	};
	vm.runInNewContext(clientSource, sandbox, { filename: "lib/client.js" });
	assert.equal(registrations.length, 1, "bundle registers exactly one module");
	const registration = registrations[0];

	const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
	const modules = {
		react: {
			Fragment: Symbol.for("react.fragment"),
			useState: (init) => [typeof init === "function" ? init() : init, () => {}],
			useRef: (init) => ({ current: init }),
			useEffect: () => {},
			useSyncExternalStore: (_sub, getSnap) => getSnap(),
			...reactOverrides
		},
		"react-dom": {
			createPortal: (children, container) => ({ $$portal: true, children, container })
		},
		"react/jsx-runtime": { jsx, jsxs: jsx },
		primitives: {
			IconSparkleRegular: function IconSparkleRegular() { return null; },
			IconLoadingOutlineRegular: function IconLoadingOutlineRegular() { return null; }
		}
	};
	const req = (specifier) => {
		requiredSpecifiers.push(specifier);
		if (specifier in modules) return modules[specifier];
		if (primitivesSpecifiers.includes(specifier)) return modules.primitives;
		throw new Error(`Module not found: ${specifier}`);
	};
	return { registration, req, requiredSpecifiers, sandbox, win };
}

/** Walk a virtual JSX tree built by the stubbed jsx-runtime. */
function findElements(node, predicate, out = []) {
	if (node === null || node === undefined || typeof node !== "object") return out;
	if (Array.isArray(node)) {
		for (const item of node) findElements(item, predicate, out);
		return out;
	}
	if (predicate(node)) out.push(node);
	if (node.props?.children !== undefined) findElements(node.props.children, predicate, out);
	if (node.children !== undefined) findElements(node.children, predicate, out);
	return out;
}

/** Minimal synchronous React hook runner to test PromptOptimizeButton state transitions & hook counts. */
function createHookHarness() {
	let slots = [];
	let cursor = 0;
	let effects = [];
	let hookCount = 0;
	const react = {
		Fragment: Symbol.for("react.fragment"),
		useState(initial) {
			const idx = cursor++;
			hookCount++;
			if (!(idx in slots)) slots[idx] = typeof initial === "function" ? initial() : initial;
			const setState = (next) => {
				slots[idx] = typeof next === "function" ? next(slots[idx]) : next;
			};
			return [slots[idx], setState];
		},
		useRef(initial) {
			const idx = cursor++;
			hookCount++;
			if (!(idx in slots)) slots[idx] = { current: initial };
			return slots[idx];
		},
		useEffect(fn, deps) {
			const idx = cursor++;
			hookCount++;
			const prev = slots[idx];
			const changed = !prev || !deps || !prev.deps || deps.some((d, i) => !Object.is(d, prev.deps[i]));
			if (changed) {
				effects.push({ idx, fn, deps });
			}
		},
		useSyncExternalStore(_subscribe, getSnapshot) {
			cursor++;
			hookCount++;
			return getSnapshot();
		}
	};
	return {
		react,
		render(Component, props) {
			cursor = 0;
			hookCount = 0;
			effects = [];
			const tree = Component(props);
			const count = hookCount;
			const pending = effects;
			effects = [];
			for (const eff of pending) {
				slots[eff.idx]?.cleanup?.();
				const cleanup = eff.fn();
				slots[eff.idx] = { deps: eff.deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
			}
			return { tree, hookCount: count };
		},
		unmount() {
			for (const entry of slots) entry?.cleanup?.();
		}
	};
}

test("package.json declares DSH 0.3.0-rc.2 compatibility, React 19 peers, ui-renderer inject, and clean description", () => {
	assert.doesNotMatch(pkg.description, /candidate/i, "description must not reference removed candidate mode");
	assert.match(pkg.description, /preview/i);
	assert.match(pkg.description, /version chains?/i);

	// engines.dsh is evaluated first by DSH app-boot with includePrerelease: true.
	assert.equal(typeof pkg.engines?.dsh, "string");
	for (const supported of ["0.2.0-rc.2", "0.2.2-rc.5", "0.3.0-alpha.1", "0.3.0-rc.1", "0.3.0-rc.2", "0.3.0-rc.3", "0.3.0", "0.3.5"]) {
		assert.equal(satisfiesSimpleRange(supported, pkg.engines.dsh), true, `engines.dsh must accept ${supported}`);
	}
	for (const unsupported of ["0.1.7-rc.2", "0.2.0-rc.1", "0.4.0-alpha.1", "0.4.0"]) {
		assert.equal(satisfiesSimpleRange(unsupported, pkg.engines.dsh), false, `engines.dsh must reject ${unsupported}`);
	}

	assert.equal(satisfiesSimpleRange("19.3.1", pkg.peerDependencies.react), true, "react peer must accept React 19.3.1");
	assert.equal(satisfiesSimpleRange("18.2.0", pkg.peerDependencies.react), true, "react peer keeps React 18 compatibility");
	assert.equal(satisfiesSimpleRange("19.3.1", pkg.peerDependencies["react-dom"]), true);
	assert.equal(satisfiesSimpleRange("4.2.1", pkg.peerDependencies["@deepseek-ai/cordis"]), true);
	assert.equal(satisfiesSimpleRange("0.3.0-rc.2", pkg.peerDependencies["@deepseek-ai/dsh-llm"]), true);
	assert.equal(satisfiesSimpleRange("3.20.1", pkg.dependencies["@deepseek-ai/schemastery"]), true);

	assert.equal(pkg.dsh?.client?.platform, "web");
	assert.ok(pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-renderer"));
	assert.ok(pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-session"));
	assert.ok(!pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-session-status"));
});

test("client bundle exposes DSH 0.3.0 meta.stylesheets compatible with native @scope and leaks no globals", () => {
	const { registration, req, requiredSpecifiers, sandbox } = loadClientBundle();
	assert.equal(registration.id, "dsh-prompt-scatter");
	assert.equal(typeof registration.meta, "function");
	assert.equal("SHEET" in sandbox, false, "must not leak top-level globals into combo scripts");
	assert.equal("STYLE_ID" in sandbox, false);

	const meta = registration.meta();
	const sheets = meta?.stylesheets;
	assert.ok(sheets && typeof sheets === "object");
	const entries = Object.entries(sheets);
	assert.equal(entries.length, 1);
	const [stylePath, descriptor] = entries[0];
	assert.equal(stylePath, "lib/client.css");
	const cssText = descriptor.text({ asset: (ref) => ref });

	// Preflight rules enforced by DSH 0.3.0 DocumentStyles / scopeStylesheet():
	assert.doesNotMatch(cssText, /@(?:import|namespace)\b/i, "@scope forbids top-level @import and @namespace");
	assert.doesNotMatch(cssText, /--dsw-alias-bg-l2\b/, "removed/nonexistent --dsw-alias-bg-l2 token must not appear");
	assert.match(cssText, /--dsw-alias-bg-layer-2\b/, "must use valid 0.3.0 --dsw-alias-bg-layer-2 token");
	assert.match(cssText, /--dsw-elevation-panel\b/, "must use 0.3.0 elevation shadow token");
	assert.match(cssText, /@media\s*\(hover:\s*hover\)/, "hover styles must be gated behind @media (hover: hover)");
	assert.doesNotMatch(cssText, /html\[|body\[/, "must not depend on ancestors outside [data-plugin] @scope");

	const opens = (cssText.match(/\{/g) ?? []).length;
	const closes = (cssText.match(/\}/g) ?? []).length;
	assert.equal(opens, closes, "CSS braces must balance cleanly inside @scope");

	const exports = registration.factory(req);
	assert.equal(exports.name, "dsh-prompt-scatter-client");
	assert.deepEqual([...exports.inject], ["slots", "modelDirectories", "sessions"]);
	assert.ok(requiredSpecifiers.includes("@deepseek-ai/dsh-client-ui-primitives/client"));
});

test("legacy host without meta.stylesheets installs fallback <style> once without duplicating", () => {
	const harness = createHookHarness();
	const headNodes = [];
	const hostDoc = {
		head: { appendChild: (el) => headNodes.push(el) },
		querySelector: () => null,
		getElementById: (id) => headNodes.find((n) => n.id === id) ?? null,
		createElement: (tag) => ({ tag, id: "", dataset: {}, textContent: "" }),
		defaultView: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} }
	};
	const { registration, req } = loadClientBundle({
		reactOverrides: harness.react,
		windowOverrides: { document: hostDoc }
	});
	// Intentionally skip registration.meta() to simulate DSH < 0.2.2-rc.2.
	const exports = registration.factory(req);
	let Button;
	exports.apply({
		inject(_deps, cb) {
			cb({
				modelDirectories: { directoryFor: () => ({ store: {} }) },
				sessions: { subagentAddress: () => undefined },
				slots: { inject: (_n, fn) => fn(), register: (_m, C) => { Button = C; } }
			});
		}
	});
	const props = {
		available: true,
		directory: { subscribe: () => () => {}, getSnapshot: () => ({ current: null, groups: [] }) },
		useInput: (sel) => sel({ draft: "" }),
		useSession: (sel) => sel({ running: false }),
		inputActions: { setDraft() {} },
		sessionId: "legacy-s1"
	};
	harness.render(Button, props);
	harness.render(Button, props);
	assert.equal(headNodes.length, 1);
	assert.equal(headNodes[0].id, "dsh-prompt-scatter-styles");
	assert.equal(headNodes[0].dataset.plugin, "dsh-prompt-scatter");
	harness.unmount();
});

test("client bundle falls back to legacy bare ui-primitives specifier on pre-0.2.3 hosts", () => {
	const { registration, req, requiredSpecifiers } = loadClientBundle({
		primitivesSpecifiers: ["@deepseek-ai/dsh-client-ui-primitives"]
	});
	const exports = registration.factory(req);
	assert.equal(typeof exports.apply, "function");
	assert.deepEqual(
		requiredSpecifiers.filter((s) => s.includes("ui-primitives")),
		["@deepseek-ai/dsh-client-ui-primitives/client", "@deepseek-ai/dsh-client-ui-primitives"]
	);
});

test("client slot registration enables root and continuable subagent sessions, disables one-shot subagents", () => {
	const { registration, req } = loadClientBundle();
	const exports = registration.factory(req);

	let registeredMeta;
	let RegisteredComponent;
	const subagentModes = new Map([
		["root-1", undefined],
		["sub-cont", { parentSessionId: "root-1", mode: "continuable" }],
		["sub-one", { parentSessionId: "root-1", mode: "one-shot" }]
	]);
	const fakeStore = { subscribe: () => () => {}, getSnapshot: () => ({ current: null, groups: [], routable: null }) };
	const ctx = {
		inject(_deps, cb) {
			cb({
				modelDirectories: { directoryFor: () => ({ store: fakeStore }) },
				sessions: { subagentAddress: (id) => subagentModes.get(id) },
				slots: {
					inject(slotName, registerFn) {
						assert.equal(slotName, "conversation.input.right");
						registerFn();
					},
					register(meta, Component) {
						registeredMeta = meta;
						RegisteredComponent = Component;
					}
				}
			});
		}
	};

	exports.apply(ctx);
	assert.equal(registeredMeta.name, "conversation.input.right");
	assert.equal(registeredMeta.id, "dsh-prompt-scatter");
	assert.equal(registeredMeta.order, 5);
	assert.equal(typeof RegisteredComponent, "function");

	assert.equal(registeredMeta.inject("root-1").available, true);
	assert.equal(registeredMeta.inject("sub-cont").available, true);
	assert.equal(registeredMeta.inject("sub-one").available, false);
});

test("PromptOptimizeButton portals hover panel via useDocumentPortal, resolves (provider, model), guards unroutable models, and keeps hook counts stable", async () => {
	const harness = createHookHarness();
	const headAppends = [];
	const fetchCalls = [];
	const hostDoc = {
		head: { appendChild: (el) => headAppends.push(el) },
		querySelector: () => null,
		getElementById: () => null,
		createElement: (tag) => ({ tag, dataset: {}, style: {} }),
		defaultView: {
			location: { href: "http://127.0.0.1:4100/sessions/s1" },
			innerWidth: 1024,
			innerHeight: 768,
			addEventListener() {},
			removeEventListener() {},
			fetch: async (url, init) => {
				fetchCalls.push({ url, init });
				return { ok: false, status: 500, body: null };
			}
		}
	};

	// Simulate an about:blank script-isolated iframe realm (window.innerWidth === 0, bare fetch fails).
	const { registration, req } = loadClientBundle({
		reactOverrides: harness.react,
		windowOverrides: {
			innerWidth: 0,
			innerHeight: 0,
			document: {
				head: { appendChild: (el) => headAppends.push(el) },
				querySelector: () => null,
				getElementById: () => null,
				createElement: (tag) => ({ tag, dataset: {}, style: {} })
			}
		}
	});
	// DSH 0.3.0 DocumentStyles evaluates meta() before React mounts.
	registration.meta();
	const exports = registration.factory(req);
	let Button;
	exports.apply({
		inject(_deps, cb) {
			cb({
				modelDirectories: { directoryFor: () => ({ store: {} }) },
				sessions: { subagentAddress: () => undefined },
				slots: { inject: (_n, fn) => fn(), register: (_m, C) => { Button = C; } }
			});
		}
	});

	function DocumentPortal({ children }) {
		return { $$docPortal: true, children };
	}

	let snapshot = {
		current: { provider: "deepseek-official", model: "deepseek-chat" },
		routable: true,
		groups: [
			{ id: "deepseek-account", models: [{ id: "deepseek-chat", name: "Account Chat" }] },
			{ id: "deepseek-official", models: [{ id: "deepseek-chat", name: "API Chat" }] }
		]
	};
	const directory = { subscribe: () => () => {}, getSnapshot: () => snapshot };
	const baseProps = {
		available: true,
		directory,
		useInput: (sel) => sel({ draft: "rewrite this" }),
		useSession: (sel) => sel({ running: false }),
		inputActions: { setDraft() {} },
		sessionId: "s1",
		useDocumentPortal: () => DocumentPortal,
		useDocumentViewport: () => ({ width: 900, height: 600 })
	};

	// 1. Hook stability across available false -> true -> false (React 19 Rules of Hooks).
	const rOff = harness.render(Button, { ...baseProps, available: false });
	assert.equal(rOff.tree, null);
	const rOn = harness.render(Button, baseProps);
	assert.equal(rOn.hookCount, rOff.hookCount, "hook count must stay identical when available toggles");
	assert.equal(headAppends.length, 0, "must not inject legacy <style> once meta.stylesheets was read");

	// 2. Hover panel must be rendered through DocumentPortal (not inline inside composer).
	const portals = findElements(rOn.tree, (el) => el.type === DocumentPortal);
	assert.equal(portals.length, 1, "hover panel must portal through useDocumentPortal");

	// 3. Model caption must match the exact (provider, model) pair ("API Chat", not "Account Chat").
	const caption = findElements(portals[0], (el) => el.props?.className === "dsh-ps-caption")[0];
	assert.ok(caption);
	assert.equal(caption.props.children.join(""), "用 API Chat 优化当前草稿");

	// 4. Stale candidate copy must be gone when multi-round is toggled on.
	const multiSwitch = findElements(portals[0], (el) => el.props?.["aria-label"] === "多轮优化")[0];
	multiSwitch.props.onClick();
	const rMultiToggle = harness.render(Button, baseProps);
	const allText = JSON.stringify(rMultiToggle.tree);
	assert.doesNotMatch(allText, /点击生成多个候选/);
	assert.match(allText, /点击打开多轮优化/);
	// Toggle back off for single-round check.
	findElements(rMultiToggle.tree, (el) => el.props?.["aria-label"] === "多轮优化")[0].props.onClick();

	// 5. Unroutable model (0.3.0 ModelDirectoryState.routable === false) must abort before fetch.
	snapshot = { ...snapshot, routable: false };
	const rUnroutable = harness.render(Button, baseProps);
	const triggerUnroutable = findElements(rUnroutable.tree, (el) => el.props?.className === "dsh-ps-trigger")[0];
	await triggerUnroutable.props.onClick();
	assert.equal(fetchCalls.length, 0, "unroutable model must not fire a request");
	const rUnroutableErr = harness.render(Button, baseProps);
	assert.match(JSON.stringify(rUnroutableErr.tree), /当前模型不可用/);

	// 6. Hover positioning clamps against useDocumentViewport() (900x600) even when iframe window.innerWidth === 0.
	const cssVars = new Map();
	const hoverPanelDiv = findElements(portals[0], (el) => el.props?.["aria-label"] === "提示词优化面板")[0];
	rOn.tree.props.ref.current = {
		ownerDocument: hostDoc,
		getBoundingClientRect: () => ({ left: 860, right: 888, top: 540, bottom: 568, width: 28, height: 28 })
	};
	hoverPanelDiv.props.ref.current = {
		getBoundingClientRect: () => ({ left: 0, right: 260, top: 0, bottom: 200, width: 260, height: 200 }),
		style: { setProperty: (k, v) => cssVars.set(k, v) }
	};
	rOn.tree.props.onMouseEnter();
	assert.equal(cssVars.get("--po-left"), "628px");
	assert.equal(cssVars.get("--po-top"), "330px");

	// 7. Routable optimize resolves /api/dsh-prompt-scatter against hostDoc.defaultView (works in about:blank iframe!).
	snapshot = { ...snapshot, routable: true };
	const rRoutable = harness.render(Button, baseProps);
	rRoutable.tree.props.ref.current = {
		ownerDocument: hostDoc,
		getBoundingClientRect: () => ({ left: 820, right: 848, top: 540, bottom: 568, width: 28, height: 28 })
	};
	const triggerRoutable = findElements(rRoutable.tree, (el) => el.props?.className === "dsh-ps-trigger")[0];
	await triggerRoutable.props.onClick();
	assert.equal(fetchCalls.length, 1);
	assert.equal(fetchCalls[0].url, "http://127.0.0.1:4100/api/dsh-prompt-scatter");
	assert.equal(fetchCalls[0].init.credentials, "same-origin");

	harness.unmount();
});

test("host readSessionContext handles DSH 0.3.0 frozen deriveMessages() and missing sessions service", () => {
	const frozenMessages = Object.freeze([
		Object.freeze({ role: "system", content: Object.freeze([{ type: "text", text: "sys" }]) }),
		Object.freeze({
			role: "user",
			content: Object.freeze([
				Object.freeze({ type: "text", text: "First turn" }),
				Object.freeze({ type: "image", attachment: { id: "img1" } })
			])
		}),
		Object.freeze({
			role: "assistant",
			content: Object.freeze([
				Object.freeze({ type: "reasoning", text: "hidden thoughts" }),
				Object.freeze({ type: "tool-call", id: "tc1", name: "read", arguments: "{}" }),
				Object.freeze({ type: "text", text: "First reply" })
			])
		}),
		Object.freeze({ role: "tool", content: Object.freeze([{ type: "text", text: "tool output" }]) }),
		Object.freeze({ role: "user", content: Object.freeze([{ type: "text", text: "Second turn" }]) })
	]);
	const ctxWithSessions = {
		get(service) {
			if (service !== "sessions") return undefined;
			return { get: (id) => (id === "s1" ? { deriveMessages: () => [...frozenMessages] } : undefined) };
		}
	};
	const out = readSessionContext(ctxWithSessions, "s1", 3, 2000);
	assert.match(out, /User: First turn/);
	assert.match(out, /Assistant: First reply/);
	assert.match(out, /User: Second turn/);
	assert.doesNotMatch(out, /hidden thoughts|tool output|sys/);

	const ctxWithoutSessions = { get: () => undefined };
	assert.equal(readSessionContext(ctxWithoutSessions, "s1", 3, 2000), "");
});

test("host streamText tolerates aborted finish reason without failure object", { timeout: 2_000 }, async (t) => {
	const routes = new Map();
	let dispose;
	const llm = {
		async *stream() {
			yield { type: "finish", reason: { kind: "aborted" } };
		}
	};
	applyHost({
		effect(cb) { dispose = cb(); },
		webServer: { register(r) { routes.set(r.path, r); return () => routes.delete(r.path); } },
		get(s) { return s === "llm" ? llm : undefined; }
	}, { probe: { enabled: false }, context: { enabled: false } });
	t.after(() => dispose());

	const req = Object.assign(new EventEmitter(), {
		method: "POST",
		headers: { host: "127.0.0.1" },
		socket: { remoteAddress: "127.0.0.1" }
	});
	const ended = Promise.withResolvers();
	const res = Object.assign(new EventEmitter(), {
		writableEnded: false,
		destroyed: false,
		text: "",
		writeHead() {},
		flushHeaders() {},
		write(chunk) { this.text += chunk; },
		end(chunk = "") { this.text += chunk; this.writableEnded = true; ended.resolve(); }
	});
	const handled = Promise.resolve(routes.get("/api/dsh-prompt-scatter").handler(req, res));
	queueMicrotask(() => {
		req.emit("data", Buffer.from(JSON.stringify({ provider: "p", model: "m", text: "draft" })));
		req.emit("end");
	});
	await handled;
	await ended.promise;
	assert.match(res.text, /"type":"error"/);
	assert.match(res.text, /调用超时/);
});
