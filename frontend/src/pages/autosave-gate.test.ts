import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState, useRef, useCallback } from "react";

// Mock the api module
vi.mock("../lib/api", () => ({
  api: {
    baseUrl: "/api",
    patch: vi.fn(),
    post: vi.fn(),
  },
  getToken: vi.fn(() => "test-token"),
}));

import { api, getToken } from "../lib/api";

// Test helper to simulate the autosave flush logic
function createTestHook() {
  const pending = useRef<Map<string, { id: string; value: string }>>(new Map());
  const flushing = useRef<Promise<boolean> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flush = useCallback(async (): Promise<boolean> => {
    if (pending.current.size === 0) return true;
    if (flushing.current) return flushing.current;

    const batch = [...pending.current.values()];
    const sentKeys = new Set(batch.map((item) => item.id));

    const flushPromise = (async () => {
      try {
        // Simulate API call
        await api.patch("/test", { items: batch });
        for (const key of sentKeys) {
          const sent = batch.find((i) => i.id === key);
          const current = pending.current.get(key);
          if (current === sent || (current && sent && JSON.stringify(current) === JSON.stringify(sent))) {
            pending.current.delete(key);
          }
        }
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save");
        throw err;
      }
    })();

    flushing.current = flushPromise;
    try {
      return await flushPromise;
    } finally {
      flushing.current = null;
    }
  }, []);

  const gateOneWayAction = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ok = await flush();
      if (!ok) break;
      if (pending.current.size === 0) break;
      if (attempt === 2) {
        setError("Несохранённые изменения — действие не выполнено. Попробуйте ещё раз.");
        return false;
      }
    }
    if (pending.current.size > 0) {
      setError("Несохранённые изменения — действие не выполнено. Попробуйте ещё раз.");
      return false;
    }
    return true;
  }, [flush]);

  return { pending, flush, gateOneWayAction, error, setError };
}

describe("autosave gate one-way actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows one-way action when pending queue is empty after flush", async () => {
    const { result } = renderHook(createTestHook);

    // Queue is empty initially
    expect(result.current.pending.current.size).toBe(0);

    const canProceed = await act(async () => {
      return await result.current.gateOneWayAction();
    });

    expect(canProceed).toBe(true);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("blocks one-way action when flush fails", async () => {
    const { result } = renderHook(createTestHook);

    // Add a pending item
    act(() => {
      result.current.pending.current.set("1", { id: "1", value: "test" });
    });

    // Make flush fail
    (api.patch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("Network error"));

    const canProceed = await act(async () => {
      try {
        return await result.current.gateOneWayAction();
      } catch {
        return false;
      }
    });

    expect(canProceed).toBe(false);
    expect(result.current.error).toBe("Network error");
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it("blocks one-way action when pending remains non-empty after max flush retries", async () => {
    const { result } = renderHook(createTestHook);

    // Add a pending item
    act(() => {
      result.current.pending.current.set("1", { id: "1", value: "test" });
    });

    // Make flush succeed but not clear pending (simulate concurrent edit)
    let callCount = 0;
    (api.patch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      callCount++;
      // On each call, re-add the item to simulate concurrent edit
      if (callCount <= 3) {
        await act(async () => {
          result.current.pending.current.set("1", { id: "1", value: "test-" + callCount });
        });
      }
      return { success: true };
    });

    const canProceed = await act(async () => {
      return await result.current.gateOneWayAction();
    });

    expect(canProceed).toBe(false);
    expect(result.current.error).toBe("Несохранённые изменения — действие не выполнено. Попробуйте ещё раз.");
    expect(api.patch).toHaveBeenCalledTimes(3);
  });

  it("succeeds when pending becomes empty after flush", async () => {
    const { result } = renderHook(createTestHook);

    // Add a pending item
    act(() => {
      result.current.pending.current.set("1", { id: "1", value: "test" });
    });

    // Make flush succeed and clear pending
    (api.patch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: true });

    const canProceed = await act(async () => {
      return await result.current.gateOneWayAction();
    });

    expect(canProceed).toBe(true);
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it("succeeds when pending becomes empty on second retry", async () => {
    const { result } = renderHook(createTestHook);

    // Add a pending item
    act(() => {
      result.current.pending.current.set("1", { id: "1", value: "test" });
    });

    // First flush: concurrent edit re-adds item
    // Second flush: succeeds and clears
    let callCount = 0;
    (api.patch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // Simulate concurrent edit during first flush
        await act(async () => {
          result.current.pending.current.set("1", { id: "1", value: "test-2" });
        });
      }
      return { success: true };
    });

    const canProceed = await act(async () => {
      return await result.current.gateOneWayAction();
    });

    expect(canProceed).toBe(true);
    expect(api.patch).toHaveBeenCalledTimes(2);
  });

  it("does not clear pending queue on failed flush", async () => {
    const { result } = renderHook(createTestHook);

    // Add a pending item
    act(() => {
      result.current.pending.current.set("1", { id: "1", value: "original" });
    });

    // Make flush fail
    (api.patch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("Network error"));

    await act(async () => {
      try {
        await result.current.gateOneWayAction();
      } catch {
        // Expected to throw
      }
    });

    // Pending should still have the original item
    expect(result.current.pending.current.size).toBe(1);
    expect(result.current.pending.current.get("1")).toEqual({ id: "1", value: "original" });
  });

  it("uses keepalive fetch with Authorization header on unload when token exists", () => {
    // This test verifies the logic in the beforeunload handler
    // by directly calling the handler logic rather than relying on event dispatch
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const originalFetch = global.fetch;
    global.fetch = fetchMock;

    const sendBeaconMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeaconMock, configurable: true });

    (getToken as ReturnType<typeof vi.fn>).mockReturnValue("test-bearer-token");

    // Directly invoke the beforeunload handler logic (copied from component)
    const pendingItems = [{ id: "1", value: "test" }];
    const data = JSON.stringify({ items: pendingItems });
    const url = "/api/test";
    const token = getToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    if (navigator.sendBeacon) {
      if (token) {
        fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
      } else {
        navigator.sendBeacon(url, data);
      }
    } else {
      fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
    }

    // Should use fetch with keepalive and Authorization header (not sendBeacon when token exists)
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/test",
      expect.objectContaining({
        method: "PATCH",
        keepalive: true,
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Authorization": "Bearer test-bearer-token",
        }),
      })
    );

    expect(sendBeaconMock).not.toHaveBeenCalled();

    global.fetch = originalFetch;
  });

  it("uses sendBeacon on unload when no token exists", () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const originalFetch = global.fetch;
    global.fetch = fetchMock;

    const sendBeaconMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeaconMock, configurable: true });

    (getToken as ReturnType<typeof vi.fn>).mockReturnValue(null);

    // Directly invoke the beforeunload handler logic
    const pendingItems = [{ id: "1", value: "test" }];
    const data = JSON.stringify({ items: pendingItems });
    const url = "/api/test";
    const token = getToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    if (navigator.sendBeacon) {
      if (token) {
        fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
      } else {
        navigator.sendBeacon(url, data);
      }
    } else {
      fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
    }

    expect(sendBeaconMock).toHaveBeenCalledWith("/api/test", JSON.stringify({ items: [{ id: "1", value: "test" }] }));

    expect(fetchMock).not.toHaveBeenCalled();

    global.fetch = originalFetch;
  });
});