// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unsubscribePush } from "@/lib/pushClient";
import { notifyAuthChanged, subscribeAuthChanged } from "@/lib/authEvents";

describe("unsubscribePush ordering & notifyAuthChanged cross-tab behavior (BUG-11, BUG-12)", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        vi.restoreAllMocks();
        window.localStorage.clear();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it("sends DELETE /api/push/subscribe BEFORE calling sub.unsubscribe() (BUG-11)", async () => {
        const order: string[] = [];

        globalThis.fetch = vi.fn(async () => {
            order.push("delete-api");
            return new Response(JSON.stringify({ success: true }), { status: 200 });
        }) as unknown as typeof fetch;

        const unsubscribe = vi.fn(async () => {
            order.push("browser-unsubscribe");
            return true;
        });

        Object.defineProperty(navigator, "serviceWorker", {
            configurable: true,
            value: {
                getRegistration: vi.fn(async () => ({
                    pushManager: {
                        getSubscription: vi.fn(async () => ({
                            endpoint: "https://push.example.test/sub-1",
                            unsubscribe,
                        })),
                    },
                })),
            },
        });

        await unsubscribePush(1000);
        expect(order).toEqual(["delete-api", "browser-unsubscribe"]);
        expect(globalThis.fetch).toHaveBeenCalledWith(
            "/api/push/subscribe",
            expect.objectContaining({
                method: "DELETE",
                credentials: "same-origin",
            })
        );
    });

    it("skips server DELETE when skipServerDelete is true (used after change-password) (BUG-12)", async () => {
        const fetchMock = vi.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        const unsubscribe = vi.fn(async () => true);

        Object.defineProperty(navigator, "serviceWorker", {
            configurable: true,
            value: {
                getRegistration: vi.fn(async () => ({
                    pushManager: {
                        getSubscription: vi.fn(async () => ({
                            endpoint: "https://push.example.test/sub-2",
                            unsubscribe,
                        })),
                    },
                })),
            },
        });

        await unsubscribePush(1000, { skipServerDelete: true });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(unsubscribe).toHaveBeenCalledOnce();
    });

    it("resolves within timeoutMs if serviceWorker.getRegistration hangs (BUG-11)", async () => {
        Object.defineProperty(navigator, "serviceWorker", {
            configurable: true,
            value: {
                getRegistration: vi.fn(() => new Promise(() => undefined)),
            },
        });

        const start = Date.now();
        await unsubscribePush(60);
        expect(Date.now() - start).toBeLessThan(500);
    });

    it("supports otherTabsOnly in notifyAuthChanged to log out other tabs immediately without unmounting active tab (BUG-12)", () => {
        const localEvents: string[] = [];
        const unsubscribe = subscribeAuthChanged((event) => {
            localEvents.push(event.reason);
        });

        notifyAuthChanged("logout", { otherTabsOnly: true });
        expect(localEvents).toEqual([]);
        expect(window.localStorage.getItem("wig:auth-changed")).toContain('"reason":"logout"');

        notifyAuthChanged("logout");
        expect(localEvents).toEqual(["logout"]);
        unsubscribe();
    });
});
