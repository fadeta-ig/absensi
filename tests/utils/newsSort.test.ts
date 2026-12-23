import { describe, expect, it } from "vitest";
import {
    MAX_PINNED_NEWS,
    partitionPinnedNews,
    sortNewsItems,
} from "@/lib/newsSort";

describe("newsSort (canonical WITS News ordering & pin partition)", () => {
    it("places pinned items above non-pinned items and orders both groups strictly newest-first", () => {
        const input = [
            { id: "reg-old", isPinned: false, createdAt: "2026-12-01T08:00:00.000Z" },
            { id: "reg-new", isPinned: false, createdAt: "2026-12-23T09:30:00.000Z" },
            { id: "pin-old", isPinned: true, createdAt: "2026-11-10T01:00:00.000Z" },
            { id: "reg-same-day-earlier", isPinned: false, createdAt: "2026-12-23T08:15:00.000Z" },
            { id: "pin-new", isPinned: true, createdAt: "2026-12-15T08:52:00.000Z" },
        ];

        const sorted = sortNewsItems(input);

        // Input must not be mutated
        expect(input.map((x) => x.id)).toEqual([
            "reg-old",
            "reg-new",
            "pin-old",
            "reg-same-day-earlier",
            "pin-new",
        ]);

        expect(sorted.map((x) => x.id)).toEqual([
            "pin-new",
            "pin-old",
            "reg-new",
            "reg-same-day-earlier",
            "reg-old",
        ]);
    });

    it("breaks equal timestamp ties deterministically by id DESC", () => {
        const sameTime = "2026-12-23T03:00:00.000Z";
        const sorted = sortNewsItems([
            { id: "a-001", isPinned: false, createdAt: sameTime },
            { id: "c-003", isPinned: false, createdAt: sameTime },
            { id: "b-002", isPinned: false, createdAt: sameTime },
        ]);
        expect(sorted.map((x) => x.id)).toEqual(["c-003", "b-002", "a-001"]);
    });

    it("partitions pinned and regular items while preserving canonical order", () => {
        const sorted = sortNewsItems([
            { id: "r1", isPinned: false, createdAt: "2026-12-23T05:00:00.000Z" },
            { id: "p1", isPinned: true, createdAt: "2026-11-01T05:00:00.000Z" },
            { id: "r2", isPinned: false, createdAt: "2026-12-20T05:00:00.000Z" },
        ]);

        const { pinned, regular } = partitionPinnedNews(sorted);
        expect(pinned.map((x) => x.id)).toEqual(["p1"]);
        expect(regular.map((x) => x.id)).toEqual(["r1", "r2"]);
        expect(MAX_PINNED_NEWS).toBe(3);
    });
});
