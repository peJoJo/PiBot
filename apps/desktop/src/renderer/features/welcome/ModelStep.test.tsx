import { createTranslator } from "@pibot/i18n";
import type { Task } from "@pibot/models/ui";
import { CHATGPT_PLAN_PROVIDER, type ModelInfo, type Provider } from "@pibot/protocol";
import { SetupError } from "@pibot/renderer-kit";
import { parseHTML } from "linkedom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { assert, expect, it, vi } from "vitest";
import { WelcomeFlow } from "./index.tsx";
import { ModelStep, type ModelStepStatus } from "./ModelStep.tsx";

const t = createTranslator("en");
const botId = "7b5fbbe8-df14-4bc5-b2db-597937f29705";
const plan: Provider = {
  id: CHATGPT_PLAN_PROVIDER,
  name: "ChatGPT plan",
  group: "subscription",
  auth: "oauth",
  modelCount: 1,
  configured: true,
  envDetected: false,
  available: true,
  chatgpt: { available: true, state: "connected" },
};
const gateway: Provider = {
  ...plan,
  id: "openrouter",
  name: "OpenRouter",
  group: "gateway",
  auth: "apiKey",
  configured: false,
  chatgpt: undefined,
};
const model: ModelInfo = {
  provider: plan.id,
  id: "test-model",
  name: "Test model",
  contextWindow: 32_000,
  input: ["text"],
  reasoning: false,
  cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
};
const fixture = {
  peer: {
    call: vi.fn(async (method: string, _params?: unknown) => {
      if (method === "providers.list") return [gateway, plan];
      if (method === "models.list") return [model];
      if (method === "local.detectOllama") return { running: false, models: [] };
      if (method === "externalAgents.detect")
        return {
          isolation: "unconfirmed",
          agents: [
            {
              agentId: "codex",
              installed: true,
              program: "C:\\test\\codex.exe",
              version: null,
              adapter: { version: "test", bytes: 1024, installed: false },
              confirmedUnisolated: false,
            },
          ],
        };
      if (method === "externalAgents.list") return { bots: [] };
      if (method === "externalAgents.createBot") return { botId };
      if (
        method === "externalAgents.confirmUnisolated" ||
        method === "externalAgents.installAdapter"
      )
        return {};
      throw new Error(`Unexpected RPC: ${method}`);
    }),
  },
};

vi.mock("../../../../../../packages/renderer-kit/src/rpc/context.ts", async (original) => ({
  ...(await original<object>()),
  useRpc: () => ({ peer: fixture.peer }),
  useRpcEvent: () => {},
}));
vi.mock("../../../../../../packages/renderer-kit/src/settings/context.ts", async (original) => ({
  ...(await original<object>()),
  useSettings: () => ({ language: "en", t }),
  useT: () => t,
}));
vi.mock("../../../../../../packages/renderer-kit/src/navigation/context.ts", async (original) => ({
  ...(await original<object>()),
  useNavigation: () => ({ revisions: {} }),
}));
vi.mock("../../../../../../packages/renderer-kit/src/dialogs/Overlay.tsx", () => ({
  Overlay: ({ footer }: { footer: React.ReactNode }) => <div role="dialog">{footer}</div>,
}));
vi.mock("../settings/appearance.tsx", () => ({ AppearanceControls: () => null }));
vi.mock("@pibot/models/ui", async (original) => ({
  ...(await original<object>()),
  ProviderForm: ({ task }: { task: Task }) => (
    <button
      type="button"
      onClick={() =>
        void task.run(async () => {
          throw new SetupError("errors.provider_rejected");
        })
      }
    >
      Test provider
    </button>
  ),
  ChatGPTSignIn: () => null,
}));
vi.mock("@pibot/ui", async (original) => ({
  ...(await original<object>()),
  Combobox: (props: import("@pibot/ui").ComboboxProps) => (
    <button
      type="button"
      disabled={props.disabled}
      onClick={() => props.onValueChange(JSON.stringify([plan.id, model.id]))}
    >
      Select model
    </button>
  ),
}));

it("lets onboarding continue after switching away from a failed provider test", async () => {
  const { window, document } = parseHTML("<html><body><div></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.querySelector("div");
  assert(container);
  const root = createRoot(container);
  let status: ModelStepStatus | undefined;
  const error = t("errors.provider_rejected");
  const click = async (text: string) =>
    act(async () => {
      const button = [...container.querySelectorAll("button")].find(
        (element) => element.textContent === text,
      );
      assert(button);
      button.click();
    });

  try {
    await act(async () => {
      root.render(
        <ModelStep
          ref={null}
          onStatus={(value) => {
            status = value;
          }}
          onBack={() => {}}
          onContinue={() => {}}
          onAgentCreated={() => {}}
        />,
      );
    });
    await act(async () => {
      const recommended = container.querySelector<HTMLInputElement>('input[value="recommended"]');
      assert(recommended);
      recommended.checked = true;
      recommended.click();
    });
    await click("Test provider");
    expect(container.textContent).toContain(error);
    expect(status?.ready).toBe(false);

    await act(async () => {
      const radio = container.querySelector<HTMLInputElement>('input[value="chatgpt"]');
      assert(radio);
      radio.checked = true;
      radio.click();
    });
    await click("Select model");
    expect(container.textContent).not.toContain(error);
    expect(status?.ready).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("starts with Codex and reopens the created Bot if saving onboarding failed", async () => {
  const { window, document } = parseHTML("<html><body><div></div></body></html>");
  const storage = new Map<string, string>();
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("pibot", { platform: "win32" });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const scrollTo = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "scrollTo");
  Object.defineProperty(window.HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: () => {},
  });
  const container = document.body.querySelector("div");
  assert(container);
  const root = createRoot(container);
  const finish = vi
    .fn()
    .mockRejectedValueOnce(new Error("save failed"))
    .mockResolvedValue(undefined);
  fixture.peer.call.mockClear();
  const click = (label: string) =>
    act(async () => {
      const button = [...container.querySelectorAll("button")].find(
        (element) =>
          element.textContent === label || element.querySelector("b")?.textContent === label,
      );
      assert(button, label);
      button.click();
    });

  try {
    await act(async () => root.render(<WelcomeFlow key="first" onDone={finish} />));
    await click(t("common.getStarted"));
    await act(async () => {
      const external = container.querySelector<HTMLInputElement>('input[value="external"]');
      assert(external);
      external.checked = true;
      external.click();
    });
    expect(container.textContent).not.toContain(t("common.continue"));
    await click("Codex");
    expect(finish).not.toHaveBeenCalled();
    await click(t("externalAgents.create.confirmWindows"));
    expect(
      fixture.peer.call.mock.calls.filter(([method]) =>
        /^externalAgents\.(confirmUnisolated|installAdapter|createBot)$/.test(method),
      ),
    ).toEqual([
      ["externalAgents.confirmUnisolated", { agentId: "codex", confirmed: true }],
      ["externalAgents.installAdapter", { agentId: "codex" }, { timeoutMs: 600_000 }],
      ["externalAgents.createBot", { agentId: "codex" }, { timeoutMs: 60_000 }],
    ]);
    expect(finish).toHaveBeenCalledExactlyOnceWith(botId);
    expect(container.textContent).toContain(t("setup.failed"));

    await act(async () => root.render(<WelcomeFlow key="restarted" onDone={finish} />));
    await click(t("welcome.external.chat"));
    expect(finish.mock.calls).toEqual([[botId], [botId]]);
    expect(storage.has("pibot.welcome.resume")).toBe(false);
    expect(
      fixture.peer.call.mock.calls.filter(([method]) => method === "externalAgents.createBot"),
    ).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    if (scrollTo) Object.defineProperty(window.HTMLElement.prototype, "scrollTo", scrollTo);
    else Reflect.deleteProperty(window.HTMLElement.prototype, "scrollTo");
    vi.unstubAllGlobals();
  }
});
