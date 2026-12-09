import { getCalendarNewsItems } from "@/lib/services/newsService";
import type {
    CalendarEvent,
    CalendarEventProvider,
    CalendarProviderContext,
} from "@/lib/calendar/types";

const NEWS_CATEGORY_LABELS: Record<string, string> = {
    announcement: "Pengumuman",
    event: "Acara",
    policy: "Kebijakan",
    general: "Umum",
};

function getNewsCategoryLabel(category: string): string {
    return NEWS_CATEGORY_LABELS[category] ?? "Informasi";
}

async function fetchNewsCalendarEvents(ctx: CalendarProviderContext): Promise<CalendarEvent[]> {
    const includeAllForHr = ctx.scope === "hr" && ctx.isHr;
    const items = await getCalendarNewsItems(ctx.monthStartKey, ctx.monthEndKey, {
        viewerEmployeeId: ctx.viewerEmployeeId,
        includeAllForHr,
    });

    return items.map((item) => {
        const categoryLabel = getNewsCategoryLabel(item.category);
        const isPrivate = item.audience === "SELECTED";

        return {
            id: `news:${item.id}`,
            source: "news",
            title: item.title,
            startDate: item.eventStartDate,
            endDate: item.eventEndDate,
            tone: "primary",
            badge: isPrivate ? (includeAllForHr ? "Khusus" : "Khusus Anda") : categoryLabel,
            subtitle: isPrivate ? `${categoryLabel} · Berita khusus` : categoryLabel,
            href: includeAllForHr ? "/dashboard/news" : `/employee/news?id=${encodeURIComponent(item.id)}`,
            meta: {
                newsId: item.id,
                category: item.category,
                audience: item.audience,
                isPinned: item.isPinned,
            },
        };
    });
}

export const newsCalendarProvider: CalendarEventProvider = {
    source: "news",
    allowedScopes: ["employee", "hr"],
    fetchEvents: fetchNewsCalendarEvents,
};
