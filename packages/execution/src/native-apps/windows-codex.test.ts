import { beforeEach, expect, it, vi } from "vitest";
import { findWindowsStoreCodex } from "./windows-codex.ts";

const { query, realpath, stat } = vi.hoisted(() => ({
  query: vi.fn<() => string>(),
  realpath: vi.fn<(path: string) => Promise<string>>(),
  stat: vi.fn(async (_path: string) => ({ isFile: () => true })),
}));

vi.mock("node:child_process", () => ({
  execFile: (
    _program: string,
    _args: string[],
    _options: object,
    done: (error: Error | null, output: string) => void,
  ) => done(null, query()),
}));
vi.mock("node:fs/promises", () => ({ realpath, stat }));

const stale = "C:\\Program Files\\WindowsApps\\OpenAI.Codex_2.0.0.0_x64__2p2nqsd0c76g0";
const installed = "D:\\WindowsApps\\OpenAI.Codex_1.0.0.0_x64__2p2nqsd0c76g0";
const executable = `${installed}\\app\\resources\\codex.exe`;

beforeEach(() => {
  vi.clearAllMocks();
  realpath.mockImplementation(async (path) => path);
});

it("finds the bundled Codex CLI after a stale package registration", async () => {
  query.mockReturnValue(JSON.stringify([stale, installed]));
  realpath.mockRejectedValueOnce(new Error("package removed"));
  await expect(findWindowsStoreCodex({})).resolves.toBe(executable);
});

it("ignores non-absolute package metadata and a redirected executable", async () => {
  query.mockReturnValue(JSON.stringify([".\\OpenAI.Codex"]));
  await expect(findWindowsStoreCodex({})).resolves.toBeUndefined();
  expect(realpath).not.toHaveBeenCalled();

  query.mockReturnValue(JSON.stringify([installed]));
  realpath.mockImplementation(async (path) =>
    path === executable ? "D:\\elsewhere\\codex.exe" : path,
  );
  await expect(findWindowsStoreCodex({})).resolves.toBeUndefined();
  expect(stat).not.toHaveBeenCalled();
});
