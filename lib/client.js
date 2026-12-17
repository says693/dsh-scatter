/**
 * dsh-prompt-scatter — browser half.
 *
 * Composer "auto-optimize prompt" trigger, compatible with DSH 0.2.0-rc.2
 * through 0.3.0-rc.2:
 *   - exposes `meta.stylesheets` for `dsh-client-ui-renderer` `DocumentStyles`
 *     (clean HMR/unload removal and native `@scope` style isolation), with a
 *     legacy `<style>` fallback for older hosts that ignore `meta`,
 *   - portals all fixed overlays (hover panel, preview card, multi-round panel)
 *     through `useDocumentPortal()` (falling back to `createPortal(..., document.body)`)
 *     so docked-composer containment and style/script isolation never trap or
 *     unstyle overlays,
 *   - reads viewport bounds through `useDocumentViewport()` when available so
 *     positioning works across script-isolated realms,
 *   - requires `@deepseek-ai/dsh-client-ui-primitives/client` with a fallback
 *     to the bare package name for pre-0.2.3 hosts,
 *   - resolves models by `(provider, model)` pair, supports continuable
 *     subagents, and respects `ModelDirectoryState.routable === false`.
 *
 * @license MIT
 * @author says693
 */
;(() => {
	const STYLE_ID = "dsh-prompt-scatter-styles";
	const STYLE_PATH = "lib/client.css";
	let metaStylesInstalled = false;
	const SHEET = `
.dsh-ps-root{position:relative;display:grid;place-items:center}
.dsh-ps-trigger{display:grid;place-items:center;width:28px;height:28px;padding:0;border:none;border-radius:14px;outline:none;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsh-ps-trigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}
.dsh-ps-trigger:disabled{opacity:.5;cursor:default}
.dsh-ps-busy{animation:dsh-ps-spin 1s linear infinite}
@keyframes dsh-ps-spin{to{transform:rotate(360deg)}}
/* 面板常驻渲染（不随 hover 卸载重挂），并通过 DocumentPortal 挂载到 document.body，
 * 避免被 docked composer 的 transform/will-change 包含块裁切，并在 style isolation
 * 下保留 [data-plugin="dsh-prompt-scatter"] 作用域。 */
.dsh-ps-panel{position:fixed;left:var(--po-left,auto);top:var(--po-top,auto);bottom:auto;right:auto;z-index:5000;width:max-content;min-width:236px;max-width:320px;padding:14px 16px;border:0;--dsw-elevation-stroke-color:var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-specific-menu);box-shadow:var(--dsw-elevation-panel,var(--dsw-shadow-lv3));color:var(--dsw-alias-label-primary);opacity:0;visibility:hidden;transform:translateY(6px) scale(.98);transition:opacity 140ms cubic-bezier(.2,.8,.2,1),transform 140ms cubic-bezier(.2,.8,.2,1),visibility 0s linear 140ms;pointer-events:none}
.dsh-ps-panel-open{opacity:1;visibility:visible;transform:none;transition:opacity 140ms cubic-bezier(.2,.8,.2,1),transform 140ms cubic-bezier(.2,.8,.2,1);pointer-events:auto}
/* 透明桥接：覆盖卡片与图标之间的间隙，鼠标移动时命中卡片不中断 hover。 */
.dsh-ps-panel::before{content:'';position:absolute;left:0;right:0;bottom:-10px;height:10px}
.dsh-ps-panel-title{font-size:14px;font-weight:600;line-height:20px;margin-bottom:4px}
.dsh-ps-caption{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);margin-bottom:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-ps-options{display:flex;flex-direction:column;gap:10px;margin-top:12px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2)}
.dsh-ps-option{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dsh-ps-option-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-ps-switch{position:relative;width:34px;height:18px;border-radius:9px;border:none;padding:0;cursor:pointer;flex:none;background:var(--dsw-alias-border-l2);transition:background .15s}
.dsh-ps-switch-on{background:var(--dsw-alias-state-business-primary)}
.dsh-ps-switch-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-tertiary);transition:left .15s,background .15s;box-shadow:0 1px 2px rgba(0,0,0,.15)}
.dsh-ps-switch-knob-on{left:18px;background:#fff}
.dsh-ps-status{display:flex;align-items:center;gap:6px;margin-top:12px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}
.dsh-ps-status-optimizing{color:var(--dsw-alias-state-business-primary)}
.dsh-ps-status-done{color:var(--dsw-alias-state-success-primary)}
.dsh-ps-status-error{color:var(--dsw-alias-state-error-primary)}
.dsh-ps-stop{display:flex;align-items:center;justify-content:center;width:100%;height:28px;margin-top:10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);font-size:12px;font-weight:600;cursor:pointer;transition:background .15s,color .15s}
/* 多轮浮层：滑出动画。 */
.dsh-ps-panel-closing{animation:dsh-ps-slide-out 140ms cubic-bezier(.4,0,.6,1) forwards!important}
@keyframes dsh-ps-slide-out{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(6px)}}
.dsh-ps-panel-multi{position:fixed;left:0;right:0;top:0;bottom:0;margin:auto;width:800px;max-width:calc(100vw - 32px);height:fit-content;max-height:82vh;padding:20px 24px;overflow-y:auto;z-index:5000}
.dsh-ps-source{margin-top:2px;padding:14px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsh-ps-source-label{font-size:13px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-secondary);margin-bottom:6px}
.dsh-ps-source-text{font-size:15px;line-height:24px;color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word}
.dsh-ps-close{display:flex;align-items:center;justify-content:center;width:100%;height:36px;margin-top:4px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,color .15s}
/* portal 浮层（预览卡 / 多轮面板）复用 .dsh-ps-panel 的外观，显式翻回可见。 */
.dsh-ps-float{opacity:1;visibility:visible;pointer-events:auto;transform:none}
/* 预览卡：位置由 placePanel() 写入的 --po-left/--po-top 决定（与 hover 面板同一套坐标）。 */
.dsh-ps-panel-preview{width:420px;max-width:min(560px,calc(100vw - 32px));padding:16px 18px}
.dsh-ps-preview-body{max-height:min(46vh,420px);margin-top:10px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;white-space:pre-wrap;overflow:auto;word-break:break-word}
.dsh-ps-preview-body::-webkit-scrollbar{width:8px}
.dsh-ps-preview-body::-webkit-scrollbar-thumb{border-radius:4px;background:var(--dsw-alias-border-l3)}
.dsh-ps-preview-actions{display:flex;gap:8px;margin-top:12px}
.dsh-ps-preview-primary{flex:1;height:34px;border:none;border-radius:8px;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:opacity .15s}
.dsh-ps-preview-secondary{height:34px;padding:0 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:600;cursor:pointer;transition:background .15s,color .15s}
.dsh-ps-probe-note{margin-top:8px;padding:6px 10px;border-radius:8px;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:12px;line-height:18px;opacity:.9}
/* ---- 多轮优化浮层 ---- */
.dsh-ps-round-bar{display:flex;align-items:center;gap:8px;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-ps-round-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-ps-rolled{font-size:11px;line-height:16px;padding:1px 7px;border-radius:6px;background:var(--dsw-alias-state-error-primary);color:#fff}
.dsh-ps-history-toggle{margin-left:auto;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
.dsh-ps-history-list{max-height:min(30vh,240px);overflow-y:auto;margin-bottom:12px;padding:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1))}
.dsh-ps-history-item{padding:6px 8px;border-radius:7px;border-left:3px solid transparent}
.dsh-ps-history-item-active{background:var(--dsw-alias-interactive-bg-hover);border-left-color:var(--dsw-alias-state-business-primary)}
.dsh-ps-history-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsh-ps-history-id{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-ps-history-branch,.dsh-ps-history-current{font-size:10px;line-height:14px;padding:0 5px;border-radius:4px}
.dsh-ps-history-branch{background:var(--dsw-alias-border-l3);color:var(--dsw-alias-label-secondary)}
.dsh-ps-history-current{background:var(--dsw-alias-state-business-primary);color:#fff}
.dsh-ps-history-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);margin-left:auto}
.dsh-ps-history-preview{margin-top:3px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-ps-history-rollback{margin-top:4px;height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;cursor:pointer}
.dsh-ps-history-rollback:disabled{opacity:.5;cursor:default}
.dsh-ps-multi-editor{display:block;width:100%;min-height:180px;max-height:50vh;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;font-family:inherit;resize:vertical;outline:none;box-sizing:border-box}
.dsh-ps-multi-editor:focus{border-color:var(--dsw-alias-state-business-primary)}
.dsh-ps-multi-hint{margin-top:4px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
/* 采纳后收起的横条：只报状态，点一下能展开继续改。 */
.dsh-ps-collapsed-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-ps-collapsed-expand{height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}
/* 自己写方向 */
.dsh-ps-custom{margin-top:8px}
.dsh-ps-custom-toggle{width:100%;padding:8px 10px;border:1px dashed var(--dsw-alias-border-l2);border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;text-align:left;cursor:pointer;transition:background .15s,border-color .15s,color .15s}
.dsh-ps-custom-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh-ps-custom-cancel{height:22px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;cursor:pointer}
.dsh-ps-custom-input{display:block;width:100%;min-height:64px;max-height:20vh;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-family:inherit;resize:vertical;outline:none;box-sizing:border-box}
.dsh-ps-custom-input:focus{border-color:var(--dsw-alias-state-business-primary)}
.dsh-ps-custom-submit{margin-top:6px;width:100%;height:32px;border:none;border-radius:8px;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:12px;font-weight:600;cursor:pointer;transition:opacity .15s}
.dsh-ps-custom-submit:disabled{opacity:.45;cursor:default}
.dsh-ps-multi-empty{padding:18px 0;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dsh-ps-multi-error{margin-top:8px;padding:6px 10px;border-radius:8px;background:var(--dsw-alias-state-error-primary);color:#fff;font-size:12px;line-height:18px}
.dsh-ps-round-divider{margin:14px 0 8px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh-ps-directions{display:flex;flex-direction:column;gap:6px}
.dsh-ps-direction{display:flex;align-items:flex-start;gap:8px;width:100%;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:transparent;color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;text-align:left;cursor:pointer;transition:background .15s,border-color .15s}
.dsh-ps-direction:disabled{opacity:.5;cursor:default}
.dsh-ps-direction-no{flex:0 0 auto;width:18px;height:18px;border-radius:9px;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:11px;line-height:18px;text-align:center}
.dsh-ps-direction-text{flex:1 1 auto;min-width:0}
.dsh-ps-multi-actions{display:flex;gap:8px;margin-top:12px}
@media (hover: hover){
.dsh-ps-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ps-stop:hover{background:var(--dsw-alias-state-error-primary);color:#fff}
.dsh-ps-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ps-preview-primary:hover{opacity:.9}
.dsh-ps-preview-secondary:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ps-history-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ps-history-rollback:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-ps-collapsed-expand:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ps-custom-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary)}
.dsh-ps-custom-cancel:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-ps-custom-submit:hover:not(:disabled){opacity:.9}
.dsh-ps-direction:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-state-business-primary)}
}
`;
	function loadPrimitives(require) {
		try {
			return require("@deepseek-ai/dsh-client-ui-primitives/client");
		} catch {
			return require("@deepseek-ai/dsh-client-ui-primitives");
		}
	}
	window.__ModuleLoader__.load({
		id: "dsh-prompt-scatter",
		factory: (require) => {
			var module = { exports: {} };
			var exports = module.exports;
			Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
			let react = require("react");
			let react_dom = require("react-dom");
			let primitives = loadPrimitives(require);
			let react_jsx_runtime = require("react/jsx-runtime");
			//#region src/client/prompt-optimize/styles.ts
			const css = {
				root: "dsh-ps-root",
				trigger: "dsh-ps-trigger",
				busy: "dsh-ps-busy",
				panel: "dsh-ps-panel",
				panelOpen: "dsh-ps-panel-open",
				panelTitle: "dsh-ps-panel-title",
				caption: "dsh-ps-caption",
				status: "dsh-ps-status",
				statusOptimizing: "dsh-ps-status-optimizing",
				statusDone: "dsh-ps-status-done",
				statusError: "dsh-ps-status-error",
				options: "dsh-ps-options",
				option: "dsh-ps-option",
				optionLabel: "dsh-ps-option-label",
				switch: "dsh-ps-switch",
				switchOn: "dsh-ps-switch-on",
				knob: "dsh-ps-switch-knob",
				knobOn: "dsh-ps-switch-knob-on",
				stop: "dsh-ps-stop",
				panelMulti: "dsh-ps-panel-multi",
				panelClosing: "dsh-ps-panel-closing",
				sourceBlock: "dsh-ps-source",
				sourceLabel: "dsh-ps-source-label",
				sourceText: "dsh-ps-source-text",
				closeCard: "dsh-ps-close",
				roundBar: "dsh-ps-round-bar",
				roundTitle: "dsh-ps-round-title",
				rolledBadge: "dsh-ps-rolled",
				historyToggle: "dsh-ps-history-toggle",
				historyList: "dsh-ps-history-list",
				historyItem: "dsh-ps-history-item",
				historyItemActive: "dsh-ps-history-item-active",
				historyHead: "dsh-ps-history-head",
				historyId: "dsh-ps-history-id",
				historyBranch: "dsh-ps-history-branch",
				historyCurrent: "dsh-ps-history-current",
				historyMeta: "dsh-ps-history-meta",
				historyPreview: "dsh-ps-history-preview",
				historyRollback: "dsh-ps-history-rollback",
				multiEmpty: "dsh-ps-multi-empty",
				multiEditor: "dsh-ps-multi-editor",
				collapsedBar: "dsh-ps-collapsed-bar",
				collapsedExpand: "dsh-ps-collapsed-expand",
				customDirection: "dsh-ps-custom",
				customToggle: "dsh-ps-custom-toggle",
				customHeader: "dsh-ps-custom-header",
				customCancel: "dsh-ps-custom-cancel",
				customInput: "dsh-ps-custom-input",
				customSubmit: "dsh-ps-custom-submit",
				multiHint: "dsh-ps-multi-hint",
				multiError: "dsh-ps-multi-error",
				multiActions: "dsh-ps-multi-actions",
				roundDivider: "dsh-ps-round-divider",
				directions: "dsh-ps-directions",
				direction: "dsh-ps-direction",
				directionNo: "dsh-ps-direction-no",
				directionText: "dsh-ps-direction-text",
				float: "dsh-ps-float",
				panelPreview: "dsh-ps-panel-preview",
				previewBody: "dsh-ps-preview-body",
				previewActions: "dsh-ps-preview-actions",
				previewPrimary: "dsh-ps-preview-primary",
				previewSecondary: "dsh-ps-preview-secondary",
				probeNote: "dsh-ps-probe-note"
			};
			/** 旧版宿主兜底样式注入（DSH >=0.2.2-rc.2 / 0.3.0 由 ui-renderer 读取 meta.stylesheets 统一托管）。 */
			function ensureStyles(doc) {
				if (metaStylesInstalled) return;
				const targetDoc = doc ?? (typeof document !== "undefined" ? document : null);
				if (targetDoc === null || targetDoc.head === null) return;
				if (targetDoc.querySelector(`style[data-plugin="dsh-prompt-scatter"][data-path]`) !== null) return;
				if (targetDoc.getElementById(STYLE_ID) !== null) return;
				const tag = targetDoc.createElement("style");
				tag.id = STYLE_ID;
				tag.dataset.plugin = "dsh-prompt-scatter";
				tag.dataset.pluginCss = "dsh-prompt-scatter/styles";
				tag.textContent = SHEET;
				targetDoc.head.appendChild(tag);
			}
			//#endregion
			//#region src/client/prompt-optimize/PromptOptimizeButton.tsx
			/** 旧版宿主缺少 useDocumentPortal 时的稳定 Portal 兜底。 */
			function FallbackPortal({ children }) {
				if (typeof document === "undefined" || document.body === null) return null;
				return (0, react_dom.createPortal)(children, document.body);
			}
			/** 获取节点所在的应用窗口（兼容 script isolation iframe realm）。 */
			function hostWindowOf(node) {
				return node?.ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
			}
			/** 通过宿主文档窗口发起同源 API 请求（兼容 script isolation 的 about:blank iframe）。 */
			function apiFetch(node, path, init) {
				const hostWin = hostWindowOf(node);
				const fetchFn = typeof hostWin?.fetch === "function" ? hostWin.fetch.bind(hostWin) : fetch;
				let url = path;
				const base = hostWin?.location?.href;
				if (typeof base === "string" && /^https?:/i.test(base)) {
					try {
						url = new URL(path, base).href;
					} catch {}
				}
				return fetchFn(url, { credentials: "same-origin", ...init });
			}
			/** 普通会话与可续聊子智能体会话均可选择模型（对齐 0.3.0 ui-model-selection modelSelectable）。 */
			function isModelSelectable(address) {
				return address === void 0 || address === null || address.mode === "continuable";
			}
			/** 按 (provider, model) 精确匹配展示名称，避免多供应商同名模型串台。 */
			function resolveModelName(state) {
				const current = state?.current;
				if (current === null || current === void 0) return "未选模型";
				const groups = Array.isArray(state?.groups) ? state.groups : [];
				const providerGroup =
					current.provider === void 0 ? void 0 : groups.find((group) => group?.id === current.provider);
				const exact = providerGroup?.models?.find((model) => model?.id === current.model);
				if (exact?.name) return exact.name;
				const fallback = groups.flatMap((group) => group?.models ?? []).find((model) => model?.id === current.model);
				return fallback?.name ?? current.model ?? "未选模型";
			}
		/**
		 * PromptOptimizeButton — 对话框「自动优化提示词」图标按钮。
		 *
		 * 注册在 `conversation.input.right`（order 5，位于模型座位控件左侧）。
		 * 点击后用当前会话选中的模型（ModelDirectory store 的 `current`）优化输入框
		 * 草稿：草稿与选中模型 → 插件 SSE 路由 → 边收 text 增量边写回草稿，
		 * 图标上方 popover 展示优化链路与实时进度。
		 *
		 * 草稿读取走会话标准 kit 的 `useInput` 快照钩子（0.2.0-rc.2 契约），
		 * 写回走 `inputActions.setDraft`（唯一公开写入路径），不碰 DOM。
		 */
		function classNames(...values) {
			return values.filter((value) => typeof value === "string" && value !== "").join(" ");
		}
		/** 把毫秒格式化为可读耗时。 */
		function formatMs(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "已完成";
			if (ms < 1e3) return `已完成 · ${String(Math.round(ms))}ms`;
			return `已完成 · ${(ms / 1e3).toFixed(1)}s`;
		}
		/** 「设定目标提示词」开关的 localStorage 键。 */
		const TARGET_KEY = "dsh-prompt-scatter:set-target";
		/** 「互动优化」开关的 localStorage 键。 */
		const HABITS_KEY = "dsh-prompt-scatter:habits";
		/** 「输出纪律」开关的 localStorage 键。 */
		const DISCIPLINE_KEY = "dsh-prompt-scatter:discipline";
		/** 「多轮优化」开关的 localStorage 键。 */
		const MULTI_KEY = "dsh-prompt-scatter:multi-round";
		/** 多轮会话状态在 sessionStorage 的键前缀（按会话隔离，不跨会话）。 */
		const SESSION_KEY_PREFIX = "dsh-prompt-scatter:multiround:";
		/** host 探测到的输出问题 → 中文说明。 */
		const PROBE_LABELS = {
			repetition: "复读循环",
			"useless-detail": "无用细节堆砌",
			filler: "填充词过多"
		};

		//#region 版本链模型（纯函数；与 lib/versions.js 逻辑一致，由 harness 校验同步）
		//
		// 不能 import 同包模块：client.js 由 window.__ModuleLoader__ 加载，
		// 只允许 require 宿主白名单里的那几个包。lib/versions.js 供宿主导入与测试。

		/** 取某个版本；不存在返回 null。 */
		function versionOf(state, id) {
			if (id === null || id === undefined) return null;
			return state.versions.find((version) => version.id === id) ?? null;
		}
		/** 当前基线版本。 */
		function cursorVersion(state) {
			return versionOf(state, state.cursorId);
		}
		/** 最新（数组末尾）版本。 */
		function latestVersion(state) {
			return state.versions.length === 0 ? null : state.versions[state.versions.length - 1];
		}
		/** 是否处于「回退中」——游标不在最新版。 */
		function isRolledBack(state) {
			const latest = latestVersion(state);
			if (latest === null) return false;
			return state.cursorId !== latest.id;
		}
		/** 追加一轮结果（只追加，不覆盖）。 */
		function appendRound(state, raw, direction) {
			const base = cursorVersion(state);
			const latest = latestVersion(state);
			const round = state.versions.length + 1;
			const rolledBackFrom = latest !== null && base !== null && latest.id !== base.id ? base.id : null;
			const version = {
				id: `v${round}`,
				round,
				baseId: base === null ? null : base.id,
				direction,
				raw,
				edited: raw,
				createdAt: Date.now(),
				rolledBackFrom
			};
			return {
				...state,
				versions: [...state.versions, version],
				cursorId: version.id,
				phase: "awaiting",
				error: null
			};
		}
		/** 编辑某一版内容（只动 edited，不动 raw）。 */
		function editVersion(state, id, text) {
			return {
				...state,
				versions: state.versions.map((version) => (version.id === id ? { ...version, edited: text } : version))
			};
		}
		/** 回退：只移动游标，不删任何版本。 */
		function rollbackTo(state, id) {
			if (versionOf(state, id) === null) return state;
			if (state.cursorId === id) return state;
			return { ...state, cursorId: id, error: null };
		}
		/**
		 * 版本树：按父子关系展开，分叉枝加深缩进。
		 * @returns {Array<{version: object, depth: number, branched: boolean}>}
		 */
		function versionTree(state) {
			const byId = new Map(state.versions.map((version) => [version.id, version]));
			const rootId = state.versions.find((version) => version.baseId === null)?.id ?? null;
			const children = new Map();
			for (const version of state.versions) {
				if (version.baseId === null) continue;
				if (!children.has(version.baseId)) children.set(version.baseId, []);
				children.get(version.baseId).push(version.id);
			}
			const out = [];
			const seen = new Set();
			const walk = (id, depth) => {
				if (id === null || seen.has(id) || !byId.has(id)) return;
				seen.add(id);
				const generated = children.get(id) ?? [];
				out.push({ version: byId.get(id), depth, branched: generated.length > 1 });
				generated.forEach((kid, index) => walk(kid, index === 0 ? depth : depth + 1));
			};
			walk(rootId, 0);
			for (const version of state.versions) {
				if (!seen.has(version.id)) out.push({ version, depth: 0, branched: false });
			}
			return out;
		}
		/** 序列化到 sessionStorage。 */
		function serializeState(state) {
			return JSON.stringify({
				versions: state.versions,
				cursorId: state.cursorId,
				directions: state.directions,
				historyOpen: state.historyOpen
			});
		}
		/** 反序列化；坏数据一律退回空状态。 */
		function deserializeState(raw) {
			const blank = { versions: [], cursorId: null, directions: [], historyOpen: false };
			if (typeof raw !== "string" || raw === "") return blank;
			try {
				const parsed = JSON.parse(raw);
				const versions = (Array.isArray(parsed?.versions) ? parsed.versions : []).filter(
					(version) =>
						version !== null &&
						typeof version === "object" &&
						typeof version.id === "string" &&
						typeof version.round === "number" &&
						typeof version.raw === "string" &&
						typeof version.edited === "string"
				);
				const cursorId =
					typeof parsed?.cursorId === "string" && versions.some((version) => version.id === parsed.cursorId)
						? parsed.cursorId
						: (versions[versions.length - 1]?.id ?? null);
				return {
					versions,
					cursorId,
					directions: Array.isArray(parsed?.directions)
						? parsed.directions.filter((item) => typeof item === "string")
						: [],
					historyOpen: parsed?.historyOpen === true
				};
			} catch {
				return blank;
			}
		}
		//#endregion

		/** 从 localStorage 读开关状态；缺省值在首次（从未点过）时生效。 */
		function readFlag(key, fallback) {
			try {
				const raw = window.localStorage.getItem(key);
				return raw === null ? fallback : raw !== "0";
			} catch {
				return fallback;
			}
		}
		/** 把开关状态写入 localStorage（选择过即持久化）。 */
		function writeFlag(key, value) {
			try {
				window.localStorage.setItem(key, value ? "1" : "0");
			} catch {}
		}
		/**
		 * 渲染「自动优化提示词」图标按钮。
		 * @param props - injected face + owner + session standard kit + renderer global hooks。
		 * @returns 图标按钮，或 null（非可续聊子智能体会话不渲染）。
		 */
		function PromptOptimizeButton({
			available,
			directory,
			useInput,
			useSession,
			inputActions,
			sessionId,
			useDocumentPortal,
			useDocumentViewport
		}) {
			const Portal = typeof useDocumentPortal === "function" ? useDocumentPortal() : FallbackPortal;
			const viewport = typeof useDocumentViewport === "function" ? useDocumentViewport() : null;
			// 草稿由会话标准 kit 的 useInput 快照钩子提供。
			const draft = useInput((state) => state.draft);
			// 会话是否在跑：用来判断「用户真的把提示词发出去了」，据此清掉多轮缓存。
			// 在 DSH 0.3.0-rc.2 中 useSession 仍由 ui-session 提供，SessionSnapshot.running 仍保留。
			const running = useSession?.((snapshot) => snapshot?.running);
			const state = (0, react.useSyncExternalStore)((fn) => directory.subscribe(fn), () => directory.getSnapshot());
			const [phase, setPhase] = (0, react.useState)("idle");
			const [detail, setDetail] = (0, react.useState)("");
			const [hovered, setHovered] = (0, react.useState)(false);
			const [setTarget, setSetTarget] = (0, react.useState)(() => readFlag(TARGET_KEY, true));
			/** 是否把互动优化片段带上（只对本次优化）。 */
			const [habits, setHabits] = (0, react.useState)(() => readFlag(HABITS_KEY, false));
			/** 是否把输出纪律片段带上（防过度细节与死循环）。 */
			const [discipline, setDiscipline] = (0, react.useState)(() => readFlag(DISCIPLINE_KEY, false));
			const [multiRound, setMultiRound] = (0, react.useState)(() => readFlag(MULTI_KEY, false));
			/** 单轮优化结果：先在这里预览，用户点「替换」才写回输入框。 */
			const [preview, setPreview] = (0, react.useState)("");
			/** 本次优化探测到的输出问题（复读 / 无用细节 / 填充词）。 */
			const [probeIssues, setProbeIssues] = (0, react.useState)([]);
			// ---- 多轮版本链 ----
			/** 版本数组（只追加）。 */
			const [versions, setVersions] = (0, react.useState)([]);
			/** 当前基线版本 id。回退改的就是它。 */
			const [cursorId, setCursorId] = (0, react.useState)(null);
			/** 本轮给出的 3 个继续方向。 */
			const [directions, setDirections] = (0, react.useState)([]);
			/** 历史面板是否展开。 */
			const [historyOpen, setHistoryOpen] = (0, react.useState)(false);
			/** 多轮浮层是否显示。 */
			const [multiOpen, setMultiOpen] = (0, react.useState)(false);
			/** 采纳后收起编辑区，只留方向列表。 */
			const [collapsed, setCollapsed] = (0, react.useState)(false);
			/** 是否展开「自己写方向」输入区。 */
			const [customOpen, setCustomOpen] = (0, react.useState)(false);
			/** 自定义方向文案。 */
			const [customText, setCustomText] = (0, react.useState)("");
			/** 此前轮次已经给过的维度，用于让模型换一批。 */
			const usedDimensionsRef = (0, react.useRef)([]);
			/** 上一次观测到的会话运行状态，用于判断是否刚发出消息。 */
			const lastRunningRef = (0, react.useRef)(undefined);
			/** 方向生成 / 继续优化中。 */
			const [multiBusy, setMultiBusy] = (0, react.useState)(false);
			const [multiError, setMultiError] = (0, react.useState)("");
			const [closing, setClosing] = (0, react.useState)(false);
			const closeTimer = (0, react.useRef)(null);
			const multiCloseTimer = (0, react.useRef)(null);
			const hoverLeaveTimer = (0, react.useRef)(null);
			const abortRef = (0, react.useRef)(null);
			const rootRef = (0, react.useRef)(null);
			const panelRef = (0, react.useRef)(null);
			const previewRef = (0, react.useRef)(null);
			const multiRef = (0, react.useRef)(null);
			const busy = phase === "optimizing";
			const viewportWidth = viewport?.width;
			const viewportHeight = viewport?.height;
			/** fixed 定位坐标：浮层底缘贴触发钮顶缘上方 10px，右缘对齐按钮右缘，两端 clamp 进视口。 */
			const placeFloating = (panelEl) => {
				const rootEl = rootRef.current;
				if (!rootEl || !panelEl) return;
				const hostWin = hostWindowOf(rootEl);
				const vw = viewportWidth ?? hostWin?.innerWidth ?? 0;
				const vh = viewportHeight ?? hostWin?.innerHeight ?? 0;
				const r = rootEl.getBoundingClientRect();
				const pr = panelEl.getBoundingClientRect();
				const margin = 8;
				let left = r.right - pr.width;
				if (left < margin) left = margin;
				if (vw > 0 && left + pr.width > vw - margin) left = Math.max(margin, vw - margin - pr.width);
				let top = r.top - pr.height - 10;
				if (top < margin) {
					top = vh > 0 ? Math.min(r.bottom + 10, vh - margin - pr.height) : r.bottom + 10;
					if (top < margin) top = margin;
				}
				panelEl.style.setProperty("--po-left", String(Math.round(left)) + "px");
				panelEl.style.setProperty("--po-top", String(Math.round(top)) + "px");
			};
			const placePanel = () => placeFloating(panelRef.current);
			const placePreview = () => placeFloating(previewRef.current);
			// 旧版宿主样式兜底（0.3.0 中 ui-renderer 已在挂载前通过 meta.stylesheets 安装，此处直接跳过）。
			(0, react.useEffect)(() => {
				if (!available) return;
				ensureStyles(rootRef.current?.ownerDocument);
			}, [available]);
			// 卸载清理：定时器要清，正在进行的优化请求也要中止——否则切走会话
			// 或插件被卸载后，迟到的 delta 会继续往已经不存在的草稿里写。
			(0, react.useEffect)(() => () => {
				if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
				if (multiCloseTimer.current !== null) window.clearTimeout(multiCloseTimer.current);
				if (hoverLeaveTimer.current !== null) window.clearTimeout(hoverLeaveTimer.current);
				abortRef.current?.abort();
				abortRef.current = null;
			}, []);
			// fixed 面板坐标跟随：内容变化（状态行文字增减）与视口缩放都会改变几何，
			// phase 非 idle 的常驻态也要重算（hover 打开路径已在 showPanel 里算过）。
			(0, react.useEffect)(() => {
				if (!available || (phase === "idle" && !hovered)) return;
				placePanel();
				placePreview();
				if (viewportWidth !== void 0 && viewportHeight !== void 0) return;
				const hostWin = hostWindowOf(rootRef.current);
				if (hostWin === null) return;
				const onResize = () => {
					placePanel();
					placePreview();
				};
				hostWin.addEventListener("resize", onResize, { passive: true });
				return () => hostWin.removeEventListener("resize", onResize);
			}, [available, phase, hovered, multiOpen, viewportWidth, viewportHeight]);
			const cancelHoverHide = () => {
				if (hoverLeaveTimer.current !== null) {
					window.clearTimeout(hoverLeaveTimer.current);
					hoverLeaveTimer.current = null;
				}
			};
			const showPanel = () => {
				const hostWin = hostWindowOf(rootRef.current);
				if (typeof hostWin?.matchMedia === "function" && hostWin.matchMedia("(hover: none) and (pointer: coarse)").matches) {
					return;
				}
				cancelHoverHide();
				placePanel();
				setHovered(true);
			};
			const scheduleHide = () => {
				// 多轮面板与预览卡是常驻浮层，不跟随 hover 收起。
				if (multiOpen || phase === "preview") return;
				cancelHoverHide();
				hoverLeaveTimer.current = window.setTimeout(() => {
					hoverLeaveTimer.current = null;
					setHovered(false);
				}, 80);
			};
			const finish = (next, text) => {
				setPhase(next);
				setDetail(text);
				if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
				closeTimer.current = window.setTimeout(() => {
					setPhase("idle");
					setDetail("");
				}, next === "done" ? 2400 : 3800);
			};
			const toggleTarget = () => {
				setSetTarget((prev) => {
					const next = !prev;
					writeFlag(TARGET_KEY, next);
					return next;
				});
			};
			const toggleHabits = () => {
				setHabits((prev) => {
					const next = !prev;
					writeFlag(HABITS_KEY, next);
					return next;
				});
			};
			const toggleDiscipline = () => {
				setDiscipline((prev) => {
					const next = !prev;
					writeFlag(DISCIPLINE_KEY, next);
					return next;
				});
			};
			const toggleMulti = () => {
				setMultiRound((prev) => {
					const next = !prev;
					writeFlag(MULTI_KEY, next);
					return next;
				});
			};
			/** 采纳预览结果：这一步才真正改动输入框。 */
			const acceptPreview = () => {
				if (preview === "") return;
				inputActions.setDraft(preview);
				setPreview("");
				setPhase("idle");
				setDetail("");
				setHovered(false);
			};
			/** 放弃预览：输入框本就没被动过，清空预览即可。 */
			const discardPreview = () => {
				setPreview("");
				setPhase("idle");
				setDetail("");
				setHovered(false);
			};
			/** 复制预览结果到剪贴板，方便先存着再决定。 */
			const copyPreview = () => {
				if (preview === "") return;
				const clipboard = hostWindowOf(rootRef.current)?.navigator?.clipboard ?? navigator.clipboard;
				void clipboard?.writeText(preview).then(
					() => setDetail("已复制到剪贴板"),
					() => setDetail("复制失败")
				);
			};
			/** 紧急停止：中止 fetch，并显式通知 host 中止模型调用（不依赖 TCP 断开检测）。 */
			const stop = () => {
				abortRef.current?.abort();
				apiFetch(rootRef.current, "/api/dsh-prompt-scatter/stop", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ sessionId })
				}).catch(() => {});
			};
			const current = state.current;
			/** 当前选中的 provider；未选为空串。 */
			const providerOf = (selection) => selection?.provider ?? "";
			/** 当前选中的 model；未选为空串。 */
			const modelOf = (selection) => selection?.model ?? "";
			const modelName = resolveModelName(state);
			const optimize = async () => {
				if (busy) return;
				if (draft.trim() === "") {
					finish("error", "请先输入要优化的提示词");
					return;
				}
				if (current === null || current.provider === void 0 || current.model === void 0) {
					finish("error", "请先选择模型");
					return;
				}
				if (state.routable === false) {
					finish("error", "当前模型不可用，请重新选择模型");
					return;
				}
				const provider = current.provider;
				const model = current.model;
				if (multiRound) {
					// 已有版本链时只重新打开浮层，接着上一轮继续；
					// 空链才开新会话（否则用户采纳后想再改一步，会被强制从头开始）。
					setMultiOpen(true);
					if (versions.length > 0) {
						const base = cursorVersionNow?.edited ?? "";
						// 用户可能在输入框里改过内容：那意味着要开新会话。
						if (draft.trim() !== "" && draft.trim() !== base.trim()) {
							commit([], null, [], false);
							usedDimensionsRef.current = [];
							await runRound(provider, model, null);
						} else if (directions.length === 0) {
							// 链还在但方向没了（例如刷新后恢复）：补拉一次。
							await fetchDirections(base, provider, model, usedDimensionsRef.current);
						}
					} else {
						commit([], null, [], false);
						usedDimensionsRef.current = [];
						await runRound(provider, model, null);
					}
				} else await optimizeSingle(provider, model);
			};
			/**
			 * 读取一条 SSE 响应，按 `\n\n` 切帧后逐帧回调。
			 *
			 * 单轮优化与多轮轮次用的是同一套协议，只是 onFrame 的处理不同，
			 * 所以把「读流 → 切帧 → 解析 data: 行」这段抽出来，避免写两遍。
			 * 坏帧直接跳过：模型偶发输出不合法 JSON 不应中断整轮。
			 *
			 * @param response - fetch 的响应。
			 * @param onFrame - 每帧解析后的回调（可能返回 Promise）。
			 */
			const readFrames = async (response, onFrame) => {
				if (response.body === null) throw new Error("无响应流");
				const reader = response.body.getReader();
				const decoder = new TextDecoder();
				let buffer = "";
				/** 解析一个完整帧里的所有 data: 行。 */
				const dispatch = async (frame) => {
					for (const line of frame.split("\n")) {
						if (!line.startsWith("data: ")) continue;
						const data = line.slice(6);
						if (data === "") continue;
						let payload;
						try {
							payload = JSON.parse(data);
						} catch {
							continue;
						}
						await onFrame(payload);
					}
				};
				try {
					while (true) {
						const { done, value } = await reader.read();
						if (done) break;
						buffer += decoder.decode(value, { stream: true });
						let cut;
						while ((cut = buffer.indexOf("\n\n")) !== -1) {
							const frame = buffer.slice(0, cut);
							buffer = buffer.slice(cut + 2);
							await dispatch(frame);
						}
					}
					buffer += decoder.decode();
					// 流被截断时最后一帧可能没有收尾的 \n\n；不补这一步会静默丢帧。
					if (buffer.trim() !== "") await dispatch(buffer);
				} finally {
					// 无论正常结束还是抛错，都要释放流锁。
					reader.cancel().catch(() => {});
				}
			};
			/** 单轮优化：流式收进预览区，用户确认后才写回草稿。 */
			const optimizeSingle = async (provider, model) => {
				const text = draft.trim();
				setPhase("optimizing");
				setPreview("");
				setDetail("正在调用模型…");
				const controller = new AbortController();
				abortRef.current = controller;
				try {
					const response = await apiFetch(rootRef.current, "/api/dsh-prompt-scatter", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							provider,
							model,
							text,
							setTarget,
							habits,
							discipline,
							sessionId
						}),
						signal: controller.signal
					});
					if (!response.ok) throw new Error(`优化请求失败（HTTP ${String(response.status)}）`);
					if (response.body === null) throw new Error("无响应流");
					let accumulated = "";
					let sawTerminal = false;
					const onFrame = (payload) => {
						if (payload.type === "delta" && typeof payload.text === "string") {
							accumulated += payload.text;
							// 只更新预览，不动输入框。
							setPreview(accumulated);
							setDetail(`正在生成 · ${String(accumulated.length)} 字`);
							return;
						}
						if (payload.type === "done") {
							sawTerminal = true;
							const objective = accumulated.trim();
							if (objective === "") {
								finish("done", formatMs(payload.elapsedMs));
								return;
							}
							// host 会把探测到的输出问题带回来，展示给用户看。
							setProbeIssues(Array.isArray(payload.probe?.applied) ? payload.probe.applied : []);
							setPreview(setTarget ? `/goal ${objective}` : objective);
							setPhase("preview");
							setDetail(formatMs(payload.elapsedMs));
							return;
						}
						if (payload.type === "error") {
							sawTerminal = true;
							throw new Error(payload.message ?? "优化失败");
						}
					};
					await readFrames(response, onFrame);
					if (!sawTerminal) {
						if (controller.signal.aborted) throw new Error("stopped");
						throw new Error("响应流意外结束");
					}
				} catch (error) {
					if (controller.signal.aborted) finish("error", "已停止优化");
					else
						finish(
							"error",
							`失败：${error instanceof Error ? error.message : String(error)}`
						);
				} finally {
					if (abortRef.current === controller) abortRef.current = null;
				}
			};
			//#region 多轮优化流程
			/** 把当前版本链存进 sessionStorage（按会话隔离）。 */
			const persist = (vers, cur, dirs, open) => {
				try {
					window.sessionStorage.setItem(
						SESSION_KEY_PREFIX + sessionId,
						serializeState({ versions: vers, cursorId: cur, directions: dirs, historyOpen: open })
					);
				} catch {
					/* 隐私模式或配额满：忽略，内存态照常工作 */
				}
			};
			/** 从 sessionStorage 恢复。 */
			(0, react.useEffect)(() => {
				if (!available) return;
				try {
					const raw = window.sessionStorage.getItem(SESSION_KEY_PREFIX + sessionId);
					const restored = deserializeState(raw);
					if (restored.versions.length === 0) return;
					setVersions(restored.versions);
					setCursorId(restored.cursorId);
					setDirections(restored.directions);
					setHistoryOpen(restored.historyOpen);
					setMultiOpen(true);
				} catch {
					/* 读不到就当没有 */
				}
			}, [available, sessionId]);
			/** 更新版本链并同步持久化。 */
			const commit = (vers, cur, dirs = directions, open = historyOpen) => {
				setVersions(vers);
				setCursorId(cur);
				setDirections(dirs);
				setHistoryOpen(open);
				persist(vers, cur, dirs, open);
			};
			const cursorVersionNow = versionOf({ versions, cursorId }, cursorId);
			const rolledBack = isRolledBack({ versions, cursorId });
			/** 当前编辑区的值：取基线版本的 edited。 */
			const editable = cursorVersionNow?.edited ?? "";
			/** 当前编辑内容的字数（渲染用，避免在 JSX 里重复计算）。 */
			const editedLength = editable.length;
			/** 修改编辑区 → 写回该版本的 edited。 */
			const onEditChange = (text) => {
				if (cursorVersionNow === null) return;
				const next = editVersion({ versions, cursorId }, cursorVersionNow.id, text);
				commit(next.versions, next.cursorId);
			};
			/** 回退到某一版：只移动游标，不删版本。 */
			const onRollback = (id) => {
				// rollbackTo 只换 cursorId，versions 的引用不变，所以不能拿 versions 判断有无变化。
				if (id === cursorId || versionOf({ versions, cursorId }, id) === null) return;
				commit(versions, id);
				setMultiError("");
			};
			/**
			 * 调 host 拉取 3 个继续方向。
			 * @param base - 本轮结果文本。
			 * @param provider - 模型供应商。
			 * @param model - 模型 id。
			 * @param used - 此前轮次已用过的维度，传给 host 让模型避开。
			 */
			const fetchDirections = async (base, provider, model, used = []) => {
				try {
					const response = await apiFetch(rootRef.current, "/api/dsh-prompt-scatter", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							provider,
							model,
							text: base,
							mode: "directions",
							usedDimensions: used,
							sessionId
						})
					});
					if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
					const raw = await response.text();
					let found = [];
					let dims = [];
					for (const chunk of raw.split("\n\n")) {
						if (!chunk.startsWith("data: ")) continue;
						try {
							const payload = JSON.parse(chunk.slice(6).trim());
							if (payload.type === "directions") {
								if (Array.isArray(payload.directions)) found = payload.directions;
								if (Array.isArray(payload.dimensions)) dims = payload.dimensions;
							}
						} catch {
							/* 跳过坏帧 */
						}
					}
					if (found.length === 3) setDirections(found);
					// 记下这一轮用掉的维度，下一轮让模型避开。
					if (dims.length > 0) {
						const merged = new Set([...usedDimensionsRef.current, ...dims]);
						usedDimensionsRef.current = [...merged];
					}
				} catch {
					// 方向拉取失败不影响本轮结果，host 端已有兜底方向。
				}
			};
			/**
			 * 发起一轮：首轮用草稿，续写用基线版本的 edited。
			 * @param provider - 模型供应商。
			 * @param model - 模型 id。
			 * @param direction - 所选方向；首轮传 null。
			 */
			const runRound = async (provider, model, direction) => {
				if (provider === "" || model === "" || state.routable === false) {
					setMultiError(state.routable === false ? "当前模型不可用，请重新选择模型" : "请先选择模型");
					return;
				}
				const base = direction === null ? draft.trim() : (cursorVersionNow?.edited ?? "").trim();
				if (base === "") {
					setMultiError("请先输入要优化的提示词");
					return;
				}
				setMultiBusy(true);
				setMultiError("");
				setDirections([]);
				const controller = new AbortController();
				abortRef.current = controller;
				try {
					const response = await apiFetch(rootRef.current, "/api/dsh-prompt-scatter", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							provider,
							model,
							text: base,
							mode: direction === null ? "optimize" : "continue",
							direction: direction ?? undefined,
							setTarget: direction === null && setTarget,
							habits,
							discipline,
							sessionId
						}),
						signal: controller.signal
					});
					if (!response.ok) throw new Error(`优化请求失败（HTTP ${String(response.status)}）`);
					let accumulated = "";
					let sawDone = false;
					await readFrames(response, (payload) => {
						if (payload.type === "delta" && typeof payload.text === "string") {
							accumulated += payload.text;
							setDetail(`正在生成 · ${String(accumulated.length)} 字`);
						} else if (payload.type === "done") {
							sawDone = true;
						} else if (payload.type === "error") {
							throw new Error(payload.message ?? "优化失败");
						}
					});
					if (!sawDone) throw new Error("响应流意外结束");
					const text = accumulated.trim();
					if (text === "") throw new Error("模型未返回优化结果");
					const next = appendRound(
						{ versions, cursorId, directions, historyOpen, phase: "awaiting", error: null },
						text,
						direction
					);
					commit(next.versions, next.cursorId, [], false);
					// 结果落地后再要方向：首轮与续写走同一条路。
					// 把历史上给过的维度带过去，让模型换一批不同维度的建议。
					await fetchDirections(text, provider, model, usedDimensionsRef.current);
				} catch (error) {
					if (controller.signal.aborted) setMultiError("已停止优化");
					else setMultiError(error instanceof Error ? error.message : String(error));
				} finally {
					if (abortRef.current === controller) abortRef.current = null;
					setMultiBusy(false);
				}
			};
			/** 关闭多轮浮层（保留状态，下次打开还在）。 */
			const closeMulti = () => {
				if (closing) return;
				setClosing(true);
				if (multiCloseTimer.current !== null) window.clearTimeout(multiCloseTimer.current);
				multiCloseTimer.current = window.setTimeout(() => {
					multiCloseTimer.current = null;
					setClosing(false);
					setMultiOpen(false);
				}, 150);
			};
			/**
			 * 加入输入框：以 edited 为准，不是 raw。
			 *
			 * 写入后不关面板，而是把编辑区收起、只留方向列表：
			 * 用户采纳后往往还想再点一个方向继续改，收成小窗口正好够用，
			 * 又不至于像大编辑区那样挡住对话框。
			 */
			const applyToInput = () => {
				const text = cursorVersionNow?.edited ?? "";
				if (text.trim() === "") return;
				inputActions.setDraft(text);
				setCollapsed(true);
			};
			/** 展开被收起的编辑区。 */
			const expandEditor = () => setCollapsed(false);			/** 结束多轮：清空版本链与持久化。 */
			const endMulti = () => {
				commit([], null, [], false);
				usedDimensionsRef.current = [];
				setMultiOpen(false);
				setMultiError("");
				try {
					window.sessionStorage.removeItem(SESSION_KEY_PREFIX + sessionId);
				} catch {
					/* 忽略 */
				}
			};
			/**
			 * 正式输出后清缓存。
			 *
			 * 「正式输出」的判定：会话从空闲变成运行中，且当前草稿已被清空——
			 * 说明这条提示词真的作为消息发出去了，而不是还在输入框里。
			 * 此时多轮缓存已完成使命，清掉既能省 sessionStorage，
			 * 也避免下次点星标时误接上一段已经用过的上下文。
			 */
			(0, react.useEffect)(() => {
				if (!available || typeof running !== "boolean") return;
				const wasRunning = lastRunningRef.current;
				lastRunningRef.current = running;
				// 只在「空闲 → 运行中」这个上升沿触发；首次拿到基线不触发。
				if (wasRunning === undefined || !running || wasRunning) return;
				if (draft.trim() !== "") return;
				if (versions.length === 0) return;
				commit([], null, [], false);
				usedDimensionsRef.current = [];
				setCollapsed(false);
				setMultiOpen(false);
				try {
					window.sessionStorage.removeItem(SESSION_KEY_PREFIX + sessionId);
				} catch {
					/* 忽略 */
				}
			}, [available, running, draft, versions.length, sessionId]);
			//#endregion
			if (!available) return null;
			// 多轮面板/预览卡打开时，hover 小面板让位，避免两层浮层叠在一起。
			const panelVisible = multiOpen || phase === "preview" ? false : hovered || phase !== "idle";
			const statusClass =
				phase === "optimizing"
					? css.statusOptimizing
					: phase === "done"
						? css.statusDone
						: phase === "error"
							? css.statusError
							: void 0;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: css.root,
				ref: rootRef,
				onMouseEnter: showPanel,
				onMouseLeave: scheduleHide,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: css.trigger,
						"aria-label": "自动优化提示词",
						title: "自动优化提示词",
						disabled: busy,
						onClick: () => {
							optimize();
						},
						children: busy
							? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(primitives.IconLoadingOutlineRegular, {
									className: css.busy
								})
							: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(primitives.IconSparkleRegular, {})
					}),
					!multiOpen &&
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Portal, {
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: panelVisible ? `${css.panel} ${css.panelOpen}` : css.panel,
								ref: panelRef,
								role: "group",
								"aria-label": "提示词优化面板",
								"aria-hidden": panelVisible ? void 0 : "true",
								onMouseEnter: showPanel,
								onMouseLeave: scheduleHide,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: css.panelTitle,
										children: "优化提示词"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: css.caption,
										children: ["用 ", modelName, " 优化当前草稿"]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: css.options,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: css.option,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: css.optionLabel,
														children: "多轮优化"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														role: "switch",
														"aria-checked": multiRound,
														"aria-label": "多轮优化",
														className: classNames(css.switch, multiRound && css.switchOn),
														onClick: toggleMulti,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: classNames(css.knob, multiRound && css.knobOn)
														})
													})
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: css.option,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: css.optionLabel,
														children: "设定目标"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														role: "switch",
														"aria-checked": setTarget,
														"aria-label": "设定目标提示词",
														className: classNames(css.switch, setTarget && css.switchOn),
														onClick: toggleTarget,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: classNames(css.knob, setTarget && css.knobOn)
														})
													})
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: css.option,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: css.optionLabel,
														children: "互动优化"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														role: "switch",
														"aria-checked": habits,
														"aria-label": "把互动优化写进提示词",
														title: "把「边做边说 / 需要人时开口 / 说人话」这段习惯写进改写结果",
														className: classNames(css.switch, habits && css.switchOn),
														onClick: toggleHabits,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: classNames(css.knob, habits && css.knobOn)
														})
													})
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: css.option,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: css.optionLabel,
														children: "输出纪律"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														role: "switch",
														"aria-checked": discipline,
														"aria-label": "防止过度细节与死循环",
														title:
															"把「不为细节而细节 / 深度要有预算 / 不复读绕圈 / 留出退出条件」写进改写结果",
														className: classNames(css.switch, discipline && css.switchOn),
														onClick: toggleDiscipline,
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: classNames(css.knob, discipline && css.knobOn)
														})
													})
												]
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: classNames(css.status, statusClass),
										children: [
											phase === "optimizing" &&
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(
													primitives.IconLoadingOutlineRegular,
													{ className: css.busy }
												),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												children:
													phase === "idle"
														? multiRound
															? "点击打开多轮优化"
															: "点击用当前模型优化"
														: detail
											})
										]
									}),
									busy &&
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: css.stop,
											onClick: stop,
											children: "停止优化"
										})
								]
							})
						}),
					phase === "preview" &&
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Portal, {
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: classNames(css.panel, css.float, css.panelPreview, "dsh-glass-anim-in"),
								role: "group",
								"aria-label": "优化结果预览",
								ref: previewRef,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: css.panelTitle,
										children: setTarget ? "优化结果 · 已生成 /goal" : "优化结果"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: css.caption,
										children: "确认无误再点「替换」，输入框在你点之前不会变。"
									}),
									probeIssues.length > 0 &&
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: css.probeNote,
											children: [
												"已针对这些输出问题加固提示词：",
												probeIssues
													.map((issue) => PROBE_LABELS[issue] ?? issue)
													.join("、")
											]
										}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: css.sourceBlock,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: css.sourceLabel,
												children: "原话"
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: css.sourceText,
												children: draft
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: css.previewBody,
										children: preview
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: css.previewActions,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: css.previewPrimary,
												onClick: acceptPreview,
												children: "替换输入框"
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: css.previewSecondary,
												onClick: copyPreview,
												children: "复制"
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: css.previewSecondary,
												onClick: discardPreview,
												children: "取消"
											})
										]
									})
								]
							})
						}),
					multiOpen &&
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Portal, {
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: classNames(
									css.panel,
									css.float,
									css.panelMulti,
									closing ? css.panelClosing : "dsh-glass-anim-in"
								),
								role: "group",
								"aria-label": "多轮优化",
								ref: multiRef,
								children: [
									// ---- 轮次条 ----
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: css.roundBar,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: css.roundTitle,
												children:
													cursorVersionNow === null
														? "多轮优化"
														: `第 ${String(cursorVersionNow.round)} 轮 · 基于 ${cursorVersionNow.baseId ?? "初始"}`
											}),
											rolledBack &&
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: css.rolledBadge,
													children: "回退中"
												}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
												type: "button",
												className: css.historyToggle,
												onClick: () => {
													const next = !historyOpen;
													setHistoryOpen(next);
													persist(versions, cursorId, directions, next);
												},
												"aria-expanded": historyOpen,
												children: ["历史 (", versions.length, ")"]
											})
										]
									}),
									// ---- 历史面板 ----
									historyOpen &&
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: css.historyList,
											children: versionTree({ versions, cursorId }).map((node) => {
												const isCursor = node.version.id === cursorId;
												const label = node.version.direction ?? "初始";
												return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(
													"div",
													{
														className: classNames(
															css.historyItem,
															isCursor && css.historyItemActive
														),
														style: { paddingLeft: `${String(8 + node.depth * 16)}px` },
														children: [
															/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
																className: css.historyHead,
																children: [
																	/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																		className: css.historyId,
																		children: node.version.id
																	}),
																	node.branched &&
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																			className: css.historyBranch,
																			children: "分叉"
																		}),
																	isCursor &&
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																			className: css.historyCurrent,
																			children: "当前"
																		}),
																	/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																		className: css.historyMeta,
																		children: `${label} · ${String(node.version.edited.length)}字`
																	})
																]
															}),
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																className: css.historyPreview,
																children: node.version.edited.slice(0, 80)
															}),
															!isCursor &&
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																	type: "button",
																	className: css.historyRollback,
																	disabled: multiBusy,
																	onClick: () => onRollback(node.version.id),
																	children: "回退到此版本"
																})
														]
													},
													node.version.id
												);
											})
										}),
									// ---- 编辑区 ----
									cursorVersionNow === null
										? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: css.multiEmpty,
												children: multiBusy ? "正在生成第 1 轮…" : "点右上角星标开始优化"
											})
										: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react.Fragment, {
												children: [
													// 采纳后收起编辑区，只留方向列表；点「展开」可以再改。
													collapsed
														? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
																className: css.collapsedBar,
																children: [
																	/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																		children: [
																			"已加入输入框 · ",
																			editedLength,
																			" 字"
																		]
																	}),
																	/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																		type: "button",
																		className: css.collapsedExpand,
																		onClick: expandEditor,
																		children: "展开编辑"
																	})
																]
															})
														: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react.Fragment, {
																children: [
																	/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
																		className: css.multiEditor,
																		value: editable,
																		spellCheck: false,
																		onChange: (event) => onEditChange(event.target.value),
																		"aria-label": "本轮优化结果（可编辑）"
																	}),
																	/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
																		className: css.multiHint,
																		children: [
																			cursorVersionNow.edited === cursorVersionNow.raw
																				? "可直接修改"
																				: "已编辑",
																			" · ",
																			editedLength,
																			" 字"
																		]
																	})
																]
															}),
													// ---- 继续方向 ----
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: css.roundDivider,
														children: "继续优化方向"
													}),
													multiBusy
														? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																className: css.multiEmpty,
																children: "正在优化…"
															})
														: directions.length === 0
															? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: css.multiEmpty,
																	children: "方向生成中…"
																})
															: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: css.directions,
																	children: directions.map((text, index) =>
																		/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(
																			"button",
																			{
																				type: "button",
																				className: css.direction,
																				disabled: multiBusy,
																				onClick: () => {
																					void runRound(providerOf(current), modelOf(current), text);
																				},
																				children: [
																					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(
																						"span",
																						{
																							className: css.directionNo,
																							children: index + 1
																						}
																					),
																					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(
																						"span",
																						{
																							className: css.directionText,
																							children: text
																						}
																					)
																				]
																			},
																			text
																		)
																	)
																}),
													// ---- 自己写方向 ----
													!multiBusy &&
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
															className: css.customDirection,
															children: customOpen
																? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react.Fragment, {
																		children: [
																			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
																				className: css.customHeader,
																				children: [
																					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																						children: "自定义优化方向"
																					}),
																					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																						type: "button",
																						className: css.customCancel,
																						onClick: () => {
																							setCustomOpen(false);
																							setCustomText("");
																						},
																						children: "取消"
																					})
																				]
																			}),
																			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
																				className: css.customInput,
																				value: customText,
																				placeholder:
																					"写你想让它怎么改，例如：把语气改成给投资人看的、突出风险与增长",
																				onChange: (event) => setCustomText(event.target.value),
																				"aria-label": "自定义优化方向"
																			}),
																			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																				type: "button",
																				className: css.customSubmit,
																				disabled: customText.trim() === "",
																				onClick: () => {
																					const text = customText.trim();
																					if (text === "") return;
																					setCustomOpen(false);
																					setCustomText("");
																					void runRound(providerOf(current), modelOf(current), text);
																				},
																				children: "按这个方向优化"
																			})
																		]
																	})
																: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																		type: "button",
																		className: css.customToggle,
																		onClick: () => setCustomOpen(true),
																		children: "✎ 自己写一个方向"
																	})
														}),
													multiError !== "" &&
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
															className: css.multiError,
															children: multiError
														}),
													// ---- 操作 ----
													/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
														className: css.multiActions,
														children: [
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																type: "button",
																className: css.previewPrimary,
																disabled: editable.trim() === "",
																onClick: applyToInput,
																children: "替换输入框"
															}),
															/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
																type: "button",
																className: css.previewSecondary,
																disabled: directions.length === 0 || multiBusy,
																onClick: () =>
																	void runRound(providerOf(current), modelOf(current), null),
																children: ["重新生成"]
															}),
															/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																type: "button",
																className: css.previewSecondary,
																onClick: endMulti,
																children: "结束多轮"
															})
														]
													})
												]
											}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: css.closeCard,
										onClick: closeMulti,
										children: multiBusy ? "收起（继续后台跑）" : "收起"
									})
								]
							})
						})
				]
			});
		}
		//#endregion
		//#region src/client/prompt-optimize/index.ts
		/**
		 * 挂载提示词优化图标入口。
		 * @param ctx - client root context。
		 */
		function applyPromptOptimize(ctx) {
			ctx.inject(["slots", "modelDirectories", "sessions"], (scope) => {
				const models = scope.modelDirectories;
				const sessions = scope.sessions;
				scope.slots.inject("conversation.input.right", () =>
					scope.slots.register(
						{
							name: "conversation.input.right",
							id: "dsh-prompt-scatter",
							order: 5,
							inject: (sessionId) => {
								const directory = models.directoryFor(sessionId);
								return {
									available: isModelSelectable(sessions.subagentAddress(sessionId)),
									directory: directory.store,
									sessionId
								};
							}
						},
						PromptOptimizeButton
					)
				);
			});
		}
		//#endregion
		//#region src/client/index.ts
		const name = "dsh-prompt-scatter-client";
		const inject = ["slots", "modelDirectories", "sessions"];
		function apply(ctx) {
			applyPromptOptimize(ctx);
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	},
	meta: () => {
		metaStylesInstalled = true;
		return {
			stylesheets: {
				[STYLE_PATH]: {
					text: () => SHEET
				}
			}
		};
	}
	});
})();
