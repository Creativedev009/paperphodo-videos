import { defineDurable } from "@zapier/zapier-durable";
import { createZapierSdk } from "@zapier/zapier-sdk";
import { z } from "zod";
import { QUEUE } from "./lib/queue.ts";

const sdk = createZapierSdk();

const YT_CONNECTION = "youtube_paperphodo";
const IG_CONNECTION = "instagram_paperphodo";
const FB_CONNECTION = "facebook_paperphodo";
const IG_USER_ID = "17841480504476727";
const FB_PAGE_ID = "547839168420024";
const GRAPH = "https://graph.facebook.com/v19.0";

const form = (params: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(params).toString(),
});

// checkOnly: run read-only checks (no posting). Scheduled runs send no input.
const InputSchema = z.object({ checkOnly: z.boolean().nullable().optional() }).loose();

const workflow = defineDurable({
  name: "paperphodo-daily-posting-queue",
  inputSchema: InputSchema,
  run: async (ctx, rawInput) => {
    const input = InputSchema.parse(rawInput ?? {});
    if (input.checkOnly ?? false) {
      const check = await ctx.step("check-instagram-connection", async () => {
        const r = await sdk.fetch(`${GRAPH}/${IG_USER_ID}?fields=username`, {
          connection: IG_CONNECTION,
          method: "GET",
        });
        return { status: r.status, body: await r.json() };
      });
      return { checkOnly: true, queued: QUEUE.map((q) => q.date), instagram: check };
    }

    const today = await ctx.step("get-ist-date", async () =>
      new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10),
    );

    const item = QUEUE.find((q) => q.date === today);
    if (!item) {
      return { skipped: true, reason: "nothing-queued-for-today", date: today };
    }

    const errors: string[] = [];
    const result: Record<string, unknown> = { date: today, title: item.ytTitle };

    // Errors are caught inside each step (never around ctx.step / ctx.wait),
    // so one platform failing does not stop the others and nothing is re-posted on retry.
    const safe = async <T>(fn: () => Promise<T>) => {
      try {
        return { ok: true as const, value: await fn() };
      } catch (e) {
        return { ok: false as const, error: String(e) };
      }
    };

    // 1. YouTube Short
    const yt = await ctx.step("upload-youtube-short", async () =>
      safe(async () => {
        const r = await sdk.runAction({
          appKey: "YouTubeV4CLIAPI",
          actionType: "write",
          actionKey: "upload_video",
          connection: YT_CONNECTION,
          inputs: {
            video: item.videoUrl,
            title: item.ytTitle,
            description: item.caption,
            tags: item.tags,
            category_id: "27",
            privacy_status: "public",
            made_for_kids: "false",
            default_language: "hi",
            default_audio_language: "hi",
            notify_subscribers: "true",
          },
        });
        const v = r.data[0] as { id?: string } | undefined;
        return v?.id ? `https://youtube.com/shorts/${v.id}` : JSON.stringify(r.data[0] ?? null);
      }),
    );
    if (yt.ok) result.youtube = yt.value;
    else errors.push(`youtube: ${yt.error}`);

    // 2. Instagram Reel: create container, wait until FINISHED, publish
    const container = await ctx.step("create-instagram-reel-container", async () =>
      safe(async () => {
        const r = await sdk.fetch(`${GRAPH}/${IG_USER_ID}/media`, {
          connection: IG_CONNECTION,
          ...form({ media_type: "REELS", share_to_feed: "true", video_url: item.videoUrl, caption: item.caption }),
        });
        const j = (await r.json()) as { id?: string };
        if (!r.ok || !j.id) throw new Error(`container ${r.status}: ${JSON.stringify(j)}`);
        return j.id;
      }),
    );
    if (!container.ok) {
      errors.push(`instagram: ${container.error}`);
    } else {
      let status = "IN_PROGRESS";
      for (let i = 0; i < 10; i++) {
        await ctx.wait(`wait-instagram-processing-${i}`, 60);
        status = await ctx.step(`check-instagram-status-${i}`, async () => {
          try {
            const r = await sdk.fetch(`${GRAPH}/${container.value}?fields=status_code`, {
              connection: IG_CONNECTION,
              method: "GET",
            });
            const j = (await r.json()) as { status_code?: string };
            return j.status_code ?? "UNKNOWN";
          } catch {
            return "UNKNOWN";
          }
        });
        if (status === "FINISHED" || status === "ERROR" || status === "EXPIRED") break;
      }
      if (status !== "FINISHED") {
        errors.push(`instagram: container ${container.value} ended as ${status}`);
      } else {
        const ig = await ctx.step("publish-instagram-reel", async () =>
          safe(async () => {
            const r = await sdk.fetch(`${GRAPH}/${IG_USER_ID}/media_publish`, {
              connection: IG_CONNECTION,
              ...form({ creation_id: container.value }),
            });
            const j = (await r.json()) as { id?: string };
            if (!r.ok || !j.id) throw new Error(`publish ${r.status}: ${JSON.stringify(j)}`);
            return j.id;
          }),
        );
        if (ig.ok) result.instagram_media_id = ig.value;
        else errors.push(`instagram: ${ig.error}`);
      }
    }

    // 3. Facebook Page video
    const fb = await ctx.step("post-facebook-page-video", async () =>
      safe(async () => {
        const r = await sdk.runAction({
          appKey: "FacebookV2CLIAPI",
          actionType: "write",
          actionKey: "page_video",
          connection: FB_CONNECTION,
          inputs: {
            page: FB_PAGE_ID,
            source: item.videoUrl,
            title: item.ytTitle,
            description: item.caption,
          },
        });
        return JSON.stringify(r.data[0] ?? null);
      }),
    );
    if (fb.ok) result.facebook = fb.value;
    else errors.push(`facebook: ${fb.error}`);

    if (errors.length) {
      throw new Error(`Posted with failures: ${errors.join(" | ")} :: ${JSON.stringify(result)}`);
    }
    return result;
  },
});

export default workflow;
