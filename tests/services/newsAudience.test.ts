import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    newsFindMany: vi.fn(),
    newsCreate: vi.fn(),
    newsFindUnique: vi.fn(),
    newsUpdate: vi.fn(),
    newsCount: vi.fn(),
    employeeFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        newsItem: {
            findMany: mocks.newsFindMany,
            create: mocks.newsCreate,
            findUnique: mocks.newsFindUnique,
            update: mocks.newsUpdate,
            count: mocks.newsCount,
        },
        employee: { findMany: mocks.employeeFindMany },
    },
}));

import {
    createNews,
    getCalendarNewsItems,
    getNews,
    isNewsVisibleToEmployee,
    NewsValidationError,
    parseTargetEmployeeIds,
    updateNews,
} from "@/lib/services/newsService";
import { newsCreateSchema, newsUpdateSchema } from "@/lib/validations/validationSchemas";

function row(over: Record<string, unknown>) {
    return {
        id: "n1",
        title: "Judul",
        content: "Isi",
        category: "announcement",
        author: "HR",
        createdAt: new Date("2026-11-11T02:00:00.000Z"),
        isPinned: false,
        mediaName: null,
        mediaUrl: null,
        audience: "ALL",
        targetEmployeeIds: null,
        ...over,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("isNewsVisibleToEmployee", () => {
    it("berita ALL / legacy tampil untuk semua karyawan", () => {
        expect(isNewsVisibleToEmployee({ audience: "ALL" }, "EMP001")).toBe(true);
        expect(isNewsVisibleToEmployee({ audience: null }, "EMP001")).toBe(true);
        expect(isNewsVisibleToEmployee({}, null)).toBe(true);
    });

    it("berita SELECTED hanya tampil untuk penerima", () => {
        const news = { audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP002"] };
        expect(isNewsVisibleToEmployee(news, "EMP001")).toBe(true);
        expect(isNewsVisibleToEmployee(news, "EMP003")).toBe(false);
        expect(isNewsVisibleToEmployee(news, null)).toBe(false);
    });

    it("parseTargetEmployeeIds menerima array maupun string JSON", () => {
        expect(parseTargetEmployeeIds(["A", " A ", "B"])).toEqual(["A", "B"]);
        expect(parseTargetEmployeeIds('["X","Y"]')).toEqual(["X", "Y"]);
        expect(parseTargetEmployeeIds("rusak")).toEqual([]);
        expect(parseTargetEmployeeIds(null)).toEqual([]);
    });
});

describe("getNews", () => {
    it("karyawan hanya menerima berita umum + berita khusus untuk dirinya, tanpa daftar penerima", async () => {
        mocks.newsFindMany.mockResolvedValue([
            row({ id: "public" }),
            row({ id: "mine", audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP009"] }),
            row({ id: "other", audience: "SELECTED", targetEmployeeIds: ["EMP002"] }),
        ]);
        const out = await getNews({ viewerEmployeeId: "EMP001", includeAllForHr: false });
        expect(out.map((n) => n.id)).toEqual(["public", "mine"]);
        expect(out[1].audience).toBe("SELECTED");
        expect(out[1].targetEmployeeIds).toBeNull();
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });

    it("HR menerima semua berita lengkap dengan nama penerima", async () => {
        mocks.newsFindMany.mockResolvedValue([
            row({ id: "public" }),
            row({ id: "other", audience: "SELECTED", targetEmployeeIds: ["EMP002"] }),
        ]);
        mocks.employeeFindMany.mockResolvedValue([
            { employeeId: "EMP002", name: "Siti", departmentRel: { name: "Produksi" }, positionRel: null },
        ]);
        const out = await getNews({ includeAllForHr: true });
        expect(out).toHaveLength(2);
        expect(out[1].targetEmployees).toEqual([
            { employeeId: "EMP002", name: "Siti", department: "Produksi", position: "-" },
        ]);
        expect(mocks.newsFindMany).toHaveBeenCalledWith({
            orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        });
    });
});

describe("createNews", () => {
    const base = {
        title: "Info",
        content: "Isi",
        category: "announcement" as const,
        author: "HR",
        createdAt: "2026-11-11T02:00:00.000Z",
        isPinned: false,
    };

    it("menolak penerima nonaktif / tidak dikenal", async () => {
        mocks.employeeFindMany.mockResolvedValue([{ employeeId: "EMP001" }]);
        await expect(
            createNews({ ...base, audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP404"] })
        ).rejects.toBeInstanceOf(NewsValidationError);
        expect(mocks.newsCreate).not.toHaveBeenCalled();
    });

    it("menyimpan target penerima unik untuk berita khusus", async () => {
        mocks.employeeFindMany
            .mockResolvedValueOnce([{ employeeId: "EMP001" }, { employeeId: "EMP002" }])
            .mockResolvedValueOnce([
                { employeeId: "EMP001", name: "Budi", departmentRel: null, positionRel: null },
                { employeeId: "EMP002", name: "Siti", departmentRel: null, positionRel: null },
            ]);
        mocks.newsCreate.mockResolvedValue(row({ audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP002"] }));
        const out = await createNews({ ...base, audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP002", "EMP001"] });
        expect(mocks.newsCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ audience: "SELECTED", targetEmployeeIds: ["EMP001", "EMP002"] }),
            })
        );
        expect(out.targetEmployees).toHaveLength(2);
    });

    it("berita ALL tidak menyimpan daftar penerima", async () => {
        mocks.newsCreate.mockResolvedValue(row({}));
        const out = await createNews({ ...base, audience: "ALL", targetEmployeeIds: ["EMP001"] });
        expect(mocks.newsCreate).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ audience: "ALL" }) })
        );
        expect(out.audience).toBe("ALL");
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });

    it("menolak sematan baru saat batas maksimal 3 berita disematkan sudah tercapai", async () => {
        mocks.newsCount.mockResolvedValue(3);
        await expect(createNews({ ...base, isPinned: true })).rejects.toBeInstanceOf(NewsValidationError);
        expect(mocks.newsCreate).not.toHaveBeenCalled();
    });

    it("mengizinkan sematan baru saat jumlah disematkan masih di bawah batas maksimal", async () => {
        mocks.newsCount.mockResolvedValue(2);
        mocks.newsCreate.mockResolvedValue(row({ isPinned: true }));
        const out = await createNews({ ...base, isPinned: true });
        expect(out.isPinned).toBe(true);
        expect(mocks.newsCreate).toHaveBeenCalledTimes(1);
    });
});

describe("newsCreateSchema", () => {
    it("SELECTED tanpa penerima ditolak, ALL default diterima", () => {
        expect(newsCreateSchema.safeParse({ title: "A", content: "B", category: "general", audience: "SELECTED", targetEmployeeIds: [] }).success).toBe(false);
        const ok = newsCreateSchema.safeParse({ title: "A", content: "B", category: "general" });
        expect(ok.success).toBe(true);
        if (ok.success) expect(ok.data.audience).toBe("ALL");
    });

    it("memvalidasi rentang tanggal agenda kalender (eventStartDate / eventEndDate)", () => {
        expect(
            newsCreateSchema.safeParse({
                title: "Acara",
                content: "Detail",
                category: "event",
                eventStartDate: "2026-12-20",
                eventEndDate: "2026-12-19",
            }).success,
        ).toBe(false);

        expect(
            newsCreateSchema.safeParse({
                title: "Acara",
                content: "Detail",
                category: "event",
                eventEndDate: "2026-12-20",
            }).success,
        ).toBe(false);

        const valid = newsCreateSchema.safeParse({
            title: "Acara",
            content: "Detail",
            category: "event",
            eventStartDate: "2026-12-20",
            eventEndDate: "2026-12-22",
        });
        expect(valid.success).toBe(true);

        const clearEnd = newsUpdateSchema.safeParse({
            id: "n1",
            eventStartDate: null,
            eventEndDate: "2026-12-22",
        });
        expect(clearEnd.success).toBe(false);

        // Out-of-bounds calendar years (e.g. typo year 0026 or 2150) are rejected
        expect(
            newsCreateSchema.safeParse({
                title: "Acara",
                content: "Detail",
                category: "event",
                eventStartDate: "0026-12-20",
            }).success,
        ).toBe(false);
        expect(
            newsCreateSchema.safeParse({
                title: "Acara",
                content: "Detail",
                category: "event",
                eventStartDate: "2150-01-01",
            }).success,
        ).toBe(false);
    });
});

describe("updateNews single-day agenda shift", () => {
    it("menggeser eventEndDate secara otomatis bila agenda 1 hari hanya mengubah eventStartDate", async () => {
        mocks.newsFindUnique.mockResolvedValue({
            mediaUrl: null,
            audience: "ALL",
            targetEmployeeIds: null,
            eventStartDate: new Date("2026-12-10T00:00:00.000Z"),
            eventEndDate: new Date("2026-12-10T00:00:00.000Z"),
        });
        mocks.newsUpdate.mockResolvedValue(
            row({
                eventStartDate: new Date("2026-12-20T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-20T00:00:00.000Z"),
            }),
        );

        const updated = await updateNews("n1", { eventStartDate: "2026-12-20" });
        expect(updated?.eventStartDate).toBe("2026-12-20");
        expect(updated?.eventEndDate).toBe("2026-12-20");
    });

    it("menegakkan batas maksimal 3 sematan saat menyematkan berita biasa, tetapi tetap mengizinkan edit atau lepas sematan berita legacy", async () => {
        // 1. Berita biasa -> disematkan saat sudah 3 disematkan: ditolak
        mocks.newsFindUnique.mockResolvedValueOnce({
            isPinned: false,
            mediaUrl: null,
            audience: "ALL",
            targetEmployeeIds: null,
            eventStartDate: null,
            eventEndDate: null,
        });
        mocks.newsCount.mockResolvedValueOnce(3);
        await expect(updateNews("n-reg", { isPinned: true })).rejects.toBeInstanceOf(NewsValidationError);
        expect(mocks.newsUpdate).not.toHaveBeenCalled();

        // 2. Edit konten berita yang memang sudah disematkan (bahkan saat legacy > 3): tetap diizinkan
        mocks.newsFindUnique.mockResolvedValueOnce({
            isPinned: true,
            mediaUrl: null,
            audience: "ALL",
            targetEmployeeIds: null,
            eventStartDate: null,
            eventEndDate: null,
        });
        mocks.newsUpdate.mockResolvedValueOnce(row({ id: "n-legacy-pin", isPinned: true, title: "Judul Revisi" }));
        const edited = await updateNews("n-legacy-pin", { title: "Judul Revisi", isPinned: true });
        expect(edited?.title).toBe("Judul Revisi");
        expect(mocks.newsCount).toHaveBeenCalledTimes(1); // tidak dipanggil ulang saat sudah isPinned

        // 3. Melepas sematan (true -> false): selalu diizinkan
        mocks.newsFindUnique.mockResolvedValueOnce({
            isPinned: true,
            mediaUrl: null,
            audience: "ALL",
            targetEmployeeIds: null,
            eventStartDate: null,
            eventEndDate: null,
        });
        mocks.newsUpdate.mockResolvedValueOnce(row({ id: "n-legacy-pin", isPinned: false }));
        const unpinned = await updateNews("n-legacy-pin", { isPinned: false });
        expect(unpinned?.isPinned).toBe(false);
    });
});

describe("getCalendarNewsItems", () => {
    it("menyaring berita agenda sesuai audience ALL/SELECTED tanpa membocorkan target", async () => {
        mocks.newsFindMany.mockResolvedValue([
            row({
                id: "cal-public",
                title: "Rapat Umum",
                category: "event",
                eventStartDate: new Date("2026-12-15T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-16T00:00:00.000Z"),
            }),
            row({
                id: "cal-private-other",
                title: "Khusus Orang Lain",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP999"],
                eventStartDate: new Date("2026-12-15T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-15T00:00:00.000Z"),
            }),
        ]);

        const empItems = await getCalendarNewsItems("2026-12-01", "2026-12-31", {
            viewerEmployeeId: "EMP001",
            includeAllForHr: false,
        });
        expect(empItems).toHaveLength(1);
        expect(empItems[0]).toEqual({
            id: "cal-public",
            title: "Rapat Umum",
            category: "event",
            audience: "ALL",
            isPinned: false,
            eventStartDate: "2026-12-15",
            eventEndDate: "2026-12-16",
        });
    });
});
